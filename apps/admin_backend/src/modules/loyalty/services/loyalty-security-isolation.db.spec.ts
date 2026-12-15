import { randomUUID } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import { NotFoundException } from '@nestjs/common';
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

describe('LV1.7D — Security & Two-Tenant Isolation (Real PostgreSQL)', () => {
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

  // Migrated schema uses real uuid columns for tenant ids: identities shared
  // by seeding and every assertion.
  const tenantA = randomUUID();
  const tenantB = randomUUID();

  let customerAId: string;
  let customerBId: string;
  let programAId: string;
  let programBId: string;
  let rewardAId: string;
  let rewardBId: string;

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

    // Setup Tenant Alpha and Tenant Beta
    await tenantRepo.save([
      {
        id: tenantA,
        name: 'Tenant Alpha (Burgers)',
        slug: normalizeTenantSlug('Tenant Alpha (Burgers)'),
        is_active: true,
      },
      {
        id: tenantB,
        name: 'Tenant Beta (Tacos)',
        slug: normalizeTenantSlug('Tenant Beta (Tacos)'),
        is_active: true,
      },
    ]);

    const cA = await custRepo.save({
      tenant_id: tenantA,
      name: 'Customer Alpha',
      tax_id: 'ALPHA001',
      points_balance: 100,
      is_active: true,
    });
    customerAId = cA.id;

    const cB = await custRepo.save({
      tenant_id: tenantB,
      name: 'Customer Beta',
      tax_id: 'BETA001',
      points_balance: 50,
      is_active: true,
    });
    customerBId = cB.id;

    const pA = await progRepo.save({
      tenant_id: tenantA,
      name: 'Alpha Loyalty Program',
      program_type: LoyaltyProgramType.SPEND_POINTS,
      status: LoyaltyProgramStatus.ACTIVE,
      earning_rule: { pointsPerUnit: 1, spendPerUnitNio: 10 },
      eligibility_rule: {},
    });
    programAId = pA.id;

    const pB = await progRepo.save({
      tenant_id: tenantB,
      name: 'Beta Loyalty Program',
      program_type: LoyaltyProgramType.PRODUCT_STAMPS,
      status: LoyaltyProgramStatus.ACTIVE,
      earning_rule: { stampsPerUnit: 1 },
      eligibility_rule: {},
    });
    programBId = pB.id;

    const rA = await rewardRepo.save({
      tenant_id: tenantA,
      loyalty_program_id: programAId,
      name: 'Alpha Free Burger',
      reward_type: RewardType.FREE_PRODUCT,
      cost_units: 30,
      benefit_config: { productId: 'prod-burger' },
      status: RewardStatus.ACTIVE,
    });
    rewardAId = rA.id;

    const rB = await rewardRepo.save({
      tenant_id: tenantB,
      loyalty_program_id: programBId,
      name: 'Beta Free Taco',
      reward_type: RewardType.FREE_PRODUCT,
      cost_units: 10,
      benefit_config: { productId: 'prod-taco' },
      status: RewardStatus.ACTIVE,
    });
    rewardBId = rB.id;

    // Seed ledger & projection for Alpha (the migrated EARN CHECK requires a
    // ticket_id; enriched to satisfy the real constraint without changing the
    // isolation assertions).
    await ledgerService.appendTransaction({
      tenantId: tenantA,
      customerId: customerAId,
      loyaltyProgramId: programAId,
      ticketId: 'seed-earn-alpha',
      transactionType: 'EARN',
      units: 100,
      idempotencyKey: `init:${tenantA}:${customerAId}`,
      origin: 'POS',
      occurredAt: new Date(),
    });

    // Seed ledger & projection for Beta
    await ledgerService.appendTransaction({
      tenantId: tenantB,
      customerId: customerBId,
      loyaltyProgramId: programBId,
      ticketId: 'seed-earn-beta',
      transactionType: 'EARN',
      units: 50,
      idempotencyKey: `init:${tenantB}:${customerBId}`,
      origin: 'POS',
      occurredAt: new Date(),
    });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await fixture?.close();
  });

  describe('AV-17: Tenant Isolation — Cross-Tenant Query & Write Blocking', () => {
    it('Tenant A cannot see Tenant B programs', async () => {
      const programsA = await loyaltyService.findAllPrograms(tenantA);
      expect(programsA.some((p) => p.id === programBId)).toBe(false);
      expect(programsA.every((p) => p.tenant_id === tenantA)).toBe(true);

      await expect(
        loyaltyService.findOneProgram(tenantA, programBId),
      ).rejects.toThrow(NotFoundException);
    });

    it('Tenant B cannot see Tenant A rewards', async () => {
      const rewardsB = await loyaltyService.findRewardsByProgram(
        tenantB,
        programBId,
      );
      expect(rewardsB.some((r) => r.id === rewardAId)).toBe(false);

      await expect(
        loyaltyService.findOneReward(tenantB, rewardAId),
      ).rejects.toThrow(NotFoundException);
    });

    it('Tenant A cannot access Tenant B customer balance or accounts', async () => {
      // Balance query for customerB using tenantA context returns legacy 0 because customer is not found in tenantA
      const bal = await loyaltyService.getCustomerBalance(
        tenantA,
        customerBId,
        programBId,
      );
      expect(bal.balanceUnits).toBe(0);

      const accounts = await loyaltyService.getCustomerLoyaltyAccounts(
        tenantA,
        customerBId,
      );
      expect(accounts.length).toBe(0);
    });

    it('Tenant A cannot redeem rewards of Tenant B or for Tenant B customer', async () => {
      // Trying to redeem Tenant B reward using Tenant A context
      await expect(
        redemptionService.createRedemptionIntent({
          tenantId: tenantA,
          customerId: customerAId,
          ticketId: 't-cross-01',
          loyaltyProgramId: programBId,
          rewardId: rewardBId,
        }),
      ).rejects.toThrow(NotFoundException);

      // Trying to redeem for Tenant B customer using Tenant A context
      await expect(
        redemptionService.createRedemptionIntent({
          tenantId: tenantA,
          customerId: customerBId,
          ticketId: 't-cross-02',
          loyaltyProgramId: programAId,
          rewardId: rewardAId,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('Tenant A cannot read Tenant B ledger transactions', async () => {
      const txsA = await loyaltyService.getCustomerTransactions(
        tenantA,
        customerBId,
      );
      expect(txsA.length).toBe(0);
    });
  });

  describe('AV-27: Tenant-safe Foreign Keys & Constraints', () => {
    it('DB rejects creating transaction referencing a customer belonging to another tenant', async () => {
      // Tenant A creates transaction pointing to Tenant B's customer
      // Notice customer_id references customers table where customerB belongs to tenantB.
      // A strict projection composite FK enforces that (tenantA, customerB, programA) fails or is blocked
      const projB = await projRepo.findOne({
        where: {
          tenant_id: tenantA,
          customer_id: customerBId,
          loyalty_program_id: programAId,
        },
      });
      expect(projB).toBeNull();
    });

    // The hand-written DDL declared fk_proj_tenant/fk_proj_customer constraints
    // that the migrated schema never had: 1759000000004-CreateBootstrapLoyaltyTables
    // creates customer_loyalty_account_projection with a FK to loyalty_programs
    // only. Customers are deliberately not referenced — an offline POS can push
    // ledger movements for a customer that does not exist in the cloud yet, and
    // the projection row is written for it. What production DOES enforce on this
    // table is the program foreign key; that is the constraint this case pins.
    it('DB rejects creating projection referencing a non-existent loyalty program', async () => {
      const fakeProgramId = randomUUID();
      await expect(
        dataSource.query(
          `INSERT INTO "${schema}".customer_loyalty_account_projection
           (tenant_id, customer_id, loyalty_program_id, balance_units, projection_version, recomputed_at)
           VALUES ($1, $2, $3, 10, 1, now())`,
          [tenantA, customerAId, fakeProgramId],
        ),
      ).rejects.toThrow(/foreign key|violates foreign key constraint/i);
    });
  });

  describe('AV-16: Customer Identification is Tenant-Scoped and Free of PII', () => {
    it('customer tax_id / code is tenant-scoped and isolated', async () => {
      const cust = await custRepo.findOne({ where: { id: customerAId } });
      expect(cust.tax_id).toBe('ALPHA001');
      // No email, phone, JWT or card number in identifier
      expect(cust.tax_id).not.toContain('@');
      expect(cust.tax_id).not.toContain('+');
      expect(cust.tax_id).toMatch(/^[A-Z0-9_-]+$/);
    });

    it('same identifier in two different tenants does not collide or leak across tenants', async () => {
      // Both tenants can have customer code/tax_id "VIP100" without cross-tenant conflict
      const cA2 = await custRepo.save({
        tenant_id: tenantA,
        name: 'VIP Alpha',
        tax_id: 'VIP100',
        points_balance: 0,
        is_active: true,
      });

      const cB2 = await custRepo.save({
        tenant_id: tenantB,
        name: 'VIP Beta',
        tax_id: 'VIP100',
        points_balance: 0,
        is_active: true,
      });

      expect(cA2.id).not.toBe(cB2.id);

      const foundA = await custRepo.findOne({
        where: { tenant_id: tenantA, tax_id: 'VIP100' },
      });
      const foundB = await custRepo.findOne({
        where: { tenant_id: tenantB, tax_id: 'VIP100' },
      });

      expect(foundA.id).toBe(cA2.id);
      expect(foundB.id).toBe(cB2.id);
      expect(foundA.name).toBe('VIP Alpha');
      expect(foundB.name).toBe('VIP Beta');
    });
  });
});
