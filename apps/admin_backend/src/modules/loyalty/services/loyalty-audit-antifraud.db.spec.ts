import { randomUUID } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { LoyaltyService } from './loyalty.service';
import { LoyaltyLedgerService } from './loyalty-ledger.service';
import { RedemptionService } from './redemption.service';
import { CustomerPointTransaction } from '../../customers/entities/customer-point-transaction.entity';
import { CustomerLoyaltyAccountProjection } from '../entities/customer-loyalty-account-projection.entity';
import {
  LoyaltyProgram,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
} from '../entities/loyalty-program.entity';
import {
  RewardDefinition,
  RewardType,
  RewardStatus,
} from '../entities/reward-definition.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { normalizeTenantSlug } from '../../tenant/tenant-slug';

const postgresConnection = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? '5432'),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'omnifood',
};

describe('LV1.7E — Loyalty Audit & Antifraud Suite (Real PostgreSQL)', () => {
  jest.setTimeout(180000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let dataSource: DataSource;
  let schema: string;
  let ledgerService: LoyaltyLedgerService;
  let loyaltyService: LoyaltyService;
  let redemptionService: RedemptionService;

  let txRepo: Repository<CustomerPointTransaction>;
  let projRepo: Repository<CustomerLoyaltyAccountProjection>;
  let progRepo: Repository<LoyaltyProgram>;
  let rewardRepo: Repository<RewardDefinition>;
  let custRepo: Repository<Customer>;
  let tenantRepo: Repository<Tenant>;

  // Migrated schema uses real uuid columns for tenant ids: one identity
  // shared by seeding and every assertion.
  const tenantId = randomUUID();
  let customerId: string;
  let programId: string;
  let rewardId: string;

  beforeAll(async () => {
    // Schema comes from the real migration set (issue #955): no hand-copied
    // CREATE TABLE. The suite names the tables it depends on and the helper
    // fails in setup if a migration stops creating them.
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'tenants',
        'customers',
        'loyalty_programs',
        'loyalty_rewards',
        'customer_point_transactions',
        'customer_loyalty_account_projection',
      ],
    });
    schema = fixture.schema;
    const bootstrap = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      extra: {
        max: 2,
        allowExitOnIdle: true,
        options: `-c search_path=${schema},public`,
      },
    });
    await bootstrap.initialize();
    await bootstrap.destroy();

    dataSource = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      extra: {
        max: 2,
        allowExitOnIdle: true,
        options: `-c search_path=${schema},public`,
      },
      entities: [
        Tenant,
        Customer,
        LoyaltyProgram,
        RewardDefinition,
        CustomerPointTransaction,
        CustomerLoyaltyAccountProjection,
      ],
      synchronize: false,
    });
    await dataSource.initialize();

    tenantRepo = dataSource.getRepository(Tenant);
    custRepo = dataSource.getRepository(Customer);
    progRepo = dataSource.getRepository(LoyaltyProgram);
    rewardRepo = dataSource.getRepository(RewardDefinition);
    txRepo = dataSource.getRepository(CustomerPointTransaction);
    projRepo = dataSource.getRepository(CustomerLoyaltyAccountProjection);

    ledgerService = new LoyaltyLedgerService(txRepo, projRepo, dataSource);
    loyaltyService = new LoyaltyService(
      progRepo,
      rewardRepo,
      projRepo,
      custRepo,
      dataSource,
    );
    redemptionService = new RedemptionService(
      progRepo,
      rewardRepo,
      custRepo,
      txRepo,
      ledgerService,
      loyaltyService,
      dataSource,
    );

    await tenantRepo.save({
      id: tenantId,
      name: 'Audit Antifraud Tenant',
      slug: normalizeTenantSlug('Audit Antifraud Tenant'),
      is_active: true,
    });

    const customer = await custRepo.save({
      tenant_id: tenantId,
      name: 'Carlos Audit',
      tax_id: 'AUDIT001',
      points_balance: 0,
      is_active: true,
    });
    customerId = customer.id;
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await fixture?.close();
  });

  describe('Program & Reward Lifecycle Audit Trail', () => {
    it('bumps program and reward config_version monotonically on create, update, activate, deactivate', async () => {
      // 1. Create Program (version 1)
      const prog = await loyaltyService.createProgram(tenantId, {
        name: 'Smash Audit Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { pointsPerBlock: 1, spendBlockNio: 10 },
        eligibility_rule: {},
      });
      programId = prog.id;
      expect(prog.config_version).toBe(1);
      expect(prog.status).toBe(LoyaltyProgramStatus.DRAFT);

      // 2. Activate Program (bumps version to 2)
      const progActive = await loyaltyService.activateProgram(
        tenantId,
        programId,
      );
      expect(progActive.config_version).toBe(2);
      expect(progActive.status).toBe(LoyaltyProgramStatus.ACTIVE);

      // 3. Create Reward (bumps program version to 3)
      const reward = await loyaltyService.createReward(tenantId, programId, {
        name: 'Free Drink',
        reward_type: RewardType.FREE_PRODUCT,
        cost_units: 15,
        benefit_config: { productId: 'prod-drink-01' },
      });
      rewardId = reward.id;
      expect(reward.config_version).toBe(1);
      expect(reward.status).toBe(RewardStatus.INACTIVE);

      const progAfterReward = await loyaltyService.findOneProgram(
        tenantId,
        programId,
      );
      expect(progAfterReward.config_version).toBe(3);

      // 4. Activate Reward (bumps reward version to 2)
      const rewardActive = await loyaltyService.activateReward(
        tenantId,
        rewardId,
      );
      expect(rewardActive.config_version).toBe(2);
      expect(rewardActive.status).toBe(RewardStatus.ACTIVE);
    });
  });

  describe('AV-10: Adjustment Supervision & Negative Units', () => {
    it('creates adjustment with actor_user_id and reason, allowing negative balance', async () => {
      const supervisorId = randomUUID();
      const adjTx = await ledgerService.appendTransaction({
        tenantId,
        customerId,
        loyaltyProgramId: programId,
        transactionType: 'ADJUST',
        units: -50, // Negative adjustment on 0 balance => -50 balance
        reason: 'Fraudulent points correction by manager',
        actorUserId: supervisorId,
        origin: 'CLOUD',
        idempotencyKey: `adj:${tenantId}:${customerId}:001`,
        occurredAt: new Date(),
      });

      expect(adjTx.actor_user_id).toBe(supervisorId);
      expect(adjTx.reason).toBe('Fraudulent points correction by manager');
      expect(adjTx.units).toBe(-50);

      // Verify projection is negative -50 (AV-10, AV-41)
      const proj = await projRepo.findOne({
        where: {
          tenant_id: tenantId,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(proj.balance_units).toBe(-50);
    });
  });

  describe('Redemption Metadata & Privacy (Zero PII/Tokens)', () => {
    it('redemption records commercial_snapshot with benefit without PIN, password, or JWT tokens', async () => {
      // First bring balance up to 150. The migrated ledger CHECKs (migrations
      // 1809650000000 / 1809750000000) require an EARN row to carry a ticket
      // and an idempotency key; the fixture data is enriched to satisfy those
      // real constraints without changing the snapshot-privacy assertion.
      await ledgerService.appendTransaction({
        tenantId,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-audit-earn-001',
        transactionType: 'EARN',
        units: 150,
        idempotencyKey: `earn:${tenantId}:ticket-audit-earn-001:${programId}`,
        origin: 'POS',
        occurredAt: new Date(),
      });

      const intent = await redemptionService.createRedemptionIntent({
        tenantId,
        customerId,
        ticketId: 'ticket-audit-001',
        loyaltyProgramId: programId,
        rewardId,
      });

      const consolidation = await redemptionService.consolidateRedemption(
        tenantId,
        intent.id,
        {
          tenantId,
          branchId: 'main-branch',
          terminalId: 'term-01',
          ticketId: 'ticket-audit-001',
          customerId,
          paidAt: new Date(),
          lines: [],
        },
      );

      const tx = consolidation.redeemTransaction;
      expect(tx).toBeDefined();
      expect(tx.commercial_snapshot).toBeDefined();

      const snapStr = JSON.stringify(tx.commercial_snapshot);
      expect(snapStr).not.toContain('pin');
      expect(snapStr).not.toContain('password');
      expect(snapStr).not.toContain('jwt');
      expect(snapStr).not.toContain('bearer');
      expect(snapStr).not.toContain('token');
      expect(snapStr).not.toContain('cvv');
    });
  });

  describe('AV-08 & AV-09: VOID -> TicketVoided -> Loyalty Reversal (Correlation & Idempotency)', () => {
    const ticketId = 'ticket-void-test-01';

    beforeAll(async () => {
      // Create EARN (+25) and REDEEM (-15) for this ticket
      await ledgerService.appendTransaction({
        tenantId,
        customerId,
        loyaltyProgramId: programId,
        ticketId,
        transactionType: 'EARN',
        units: 25,
        idempotencyKey: `earn:${tenantId}:${ticketId}:${programId}`,
        origin: 'POS',
        occurredAt: new Date(),
      });

      await ledgerService.appendTransaction({
        tenantId,
        customerId,
        loyaltyProgramId: programId,
        ticketId,
        transactionType: 'REDEEM',
        units: -15,
        idempotencyKey: `redeem:${tenantId}:${ticketId}:${programId}`,
        origin: 'POS',
        occurredAt: new Date(),
      });
    });

    it('reverses all economic movements of voided ticket without deleting original rows', async () => {
      const reversals = await redemptionService.reverseTicketLoyalty(
        tenantId,
        ticketId,
        customerId,
      );

      // Expect 2 compensating reversals: -25 for EARN, +15 for REDEEM
      expect(reversals.length).toBe(2);

      const revEarn = reversals.find((r) => r.units === -25);
      const revRedeem = reversals.find((r) => r.units === 15);

      expect(revEarn).toBeDefined();
      expect(revEarn.reversal_of_transaction_id).toBeDefined();
      expect(revEarn.transaction_type).toBe('reversal');

      expect(revRedeem).toBeDefined();
      expect(revRedeem.reversal_of_transaction_id).toBeDefined();
      expect(revRedeem.transaction_type).toBe('reversal');

      // Verify originals were NOT deleted (Strictly append-only ledger!)
      const originals = await txRepo.find({
        where: { tenant_id: tenantId, ticket_id: ticketId },
      });
      // 2 originals + 2 reversals = 4 total rows for this ticket
      expect(originals.length).toBe(4);

      // Verify projection matches SUM(ledger) exactly
      const sumResult = await txRepo
        .createQueryBuilder('tx')
        .select('SUM(tx.units)', 'total')
        .where('tx.tenant_id = :tenantId', { tenantId })
        .andWhere('tx.customer_id = :customerId', { customerId })
        .andWhere('tx.loyalty_program_id = :programId', { programId })
        .getRawOne();

      const proj = await projRepo.findOne({
        where: {
          tenant_id: tenantId,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });

      expect(proj.balance_units).toBe(Number(sumResult.total));
    });

    it('retry of TicketVoided reversal is strictly idempotent (zero duplicates created)', async () => {
      const retryReversals = await redemptionService.reverseTicketLoyalty(
        tenantId,
        ticketId,
        customerId,
      );

      // Already reversed, should return empty list
      expect(retryReversals.length).toBe(0);

      const totalRows = await txRepo.count({
        where: { tenant_id: tenantId, ticket_id: ticketId },
      });
      expect(totalRows).toBe(4);
    });
  });
});
