import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { LoyaltyProfitAwareService } from './loyalty-profit-aware.service';
import { TypeOrmInventoryCostQueryAdapter } from './inventory-cost-query.adapter';
import {
  LoyaltyProgram,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
} from '../entities/loyalty-program.entity';
import {
  RewardDefinition,
  RewardStatus,
  RewardType,
} from '../entities/reward-definition.entity';
import {
  CustomerPointTransaction,
  PointTransactionType,
} from '../../customers/entities/customer-point-transaction.entity';
import { Product } from '../../inventory/entities/product.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../../core/database/tenant-transaction';

/**
 * Issue #512 slice 4: passthrough spy over `dataSource.transaction` that
 * records the tenant-context binding SQL issued on each unit manager, without
 * changing any observable behavior.
 */
function captureTenantBinding(source: DataSource): unknown[][] {
  const actual = source.transaction.bind(source);
  const bindingCalls: unknown[][] = [];
  jest.spyOn(source, 'transaction').mockImplementation(((
    ...args: unknown[]
  ) => {
    const cb = args[args.length - 1] as (
      manager: EntityManager,
    ) => Promise<unknown>;
    return actual(async (manager: EntityManager) => {
      const rawQuery = manager.query.bind(manager);
      jest
        .spyOn(manager, 'query')
        .mockImplementation(async (sql: string, params?: unknown[]) => {
          if (sql === TENANT_CONTEXT_SET_CONFIG_SQL) {
            bindingCalls.push(params);
          }
          return rawQuery(sql, params);
        });
      return cb(manager);
    });
  }) as never);
  return bindingCalls;
}

const postgresConnection = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? '5432'),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'omnifood',
};

describe('LoyaltyProfitAwareService (Real PostgreSQL DB)', () => {
  jest.setTimeout(180000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let dataSource: DataSource;
  let schema: string;
  let profitAwareService: LoyaltyProfitAwareService;
  let tenant1Id: string;
  let tenant2Id: string;
  let customer1Id: string;

  beforeAll(async () => {
    // Migrated schema uses real uuid columns for tenant ids: identities shared
    // by seeding and every assertion.
    tenant1Id = randomUUID();
    tenant2Id = randomUUID();

    // Schema comes from the real migration set (issue #955): no hand-copied
    // CREATE TABLE. The suite names the tables it depends on and the helper
    // fails in setup if a migration stops creating them.
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'tenants',
        'customers',
        'products',
        'loyalty_programs',
        'loyalty_rewards',
        'customer_point_transactions',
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

    await bootstrap.query(
      `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [tenant1Id, 'Tenant 1', 'tenant-1'],
    );
    await bootstrap.query(
      `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [tenant2Id, 'Tenant 2', 'tenant-2'],
    );

    customer1Id = randomUUID();
    await bootstrap.query(
      `INSERT INTO "${schema}".customers (id, tenant_id, name) VALUES ($1, $2, $3)`,
      [customer1Id, tenant1Id, 'John Doe'],
    );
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
        Product,
        LoyaltyProgram,
        RewardDefinition,
        CustomerPointTransaction,
        Customer,
        Tenant,
      ],
      synchronize: false,
    });
    await dataSource.initialize();

    const costAdapter = new TypeOrmInventoryCostQueryAdapter(dataSource);
    profitAwareService = new LoyaltyProfitAwareService(
      dataSource.getRepository(RewardDefinition),
      dataSource.getRepository(LoyaltyProgram),
      dataSource.getRepository(CustomerPointTransaction),
      costAdapter,
      dataSource,
    );
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    await fixture?.close();
  });

  describe('Zero-write invariant (Read-only guarantee)', () => {
    it('does NOT modify product stock, averageCost or sellPrice when computing metrics', async () => {
      // Create product (uom is NOT NULL with no DB default in the migrated
      // schema — enriched to satisfy the real constraint).
      const product = await dataSource.getRepository(Product).save({
        tenant_id: tenant1Id,
        name: 'Burger Classic',
        uom: 'UND',
        stock: 50.0,
        averageCost: 40.0,
        sellPrice: 120.0,
      });

      // Create program and reward
      const program = await dataSource.getRepository(LoyaltyProgram).save({
        tenant_id: tenant1Id,
        name: 'Puntos Burger',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: {},
        eligibility_rule: {},
      });

      const reward = await dataSource.getRepository(RewardDefinition).save({
        tenant_id: tenant1Id,
        loyalty_program_id: program.id,
        name: 'Free Burger',
        reward_type: RewardType.FREE_PRODUCT,
        cost_units: 100,
        benefit_config: { productId: product.id, quantity: 1 },
        status: RewardStatus.ACTIVE,
      });

      const before = await dataSource
        .getRepository(Product)
        .findOneBy({ id: product.id });
      expect(Number(before.stock)).toBe(50.0);

      // Call profit-aware metrics service
      const metrics = await profitAwareService.getRewardProfitAwareMetrics(
        tenant1Id,
        reward.id,
      );
      expect(metrics).toBeDefined();
      expect(metrics.retailPriceNio.status).toBe('AVAILABLE');
      expect(metrics.retailPriceNio.value).toBe(120.0);
      expect(metrics.estimatedCppNio.status).toBe('AVAILABLE');
      expect(metrics.estimatedCppNio.value).toBe(40.0);
      expect(metrics.estimatedRewardCostNio.value).toBe(40.0);

      const after = await dataSource
        .getRepository(Product)
        .findOneBy({ id: product.id });
      expect(Number(after.stock)).toBe(50.0);
      expect(Number(after.averageCost)).toBe(40.0);
      expect(Number(after.sellPrice)).toBe(120.0);
    });
  });

  describe('Two-tenant isolation', () => {
    it('prevents tenant B from reading tenant A reward profit-aware metrics', async () => {
      const program = await dataSource.getRepository(LoyaltyProgram).save({
        tenant_id: tenant1Id,
        name: 'Tenant 1 Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: {},
        eligibility_rule: {},
      });

      const reward = await dataSource.getRepository(RewardDefinition).save({
        tenant_id: tenant1Id,
        loyalty_program_id: program.id,
        name: 'Discount T1',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 50,
        benefit_config: { amountNio: 25 },
        status: RewardStatus.ACTIVE,
      });

      // Tenant 1 can read
      const t1Metrics = await profitAwareService.getRewardProfitAwareMetrics(
        tenant1Id,
        reward.id,
      );
      expect(t1Metrics.rewardId).toBe(reward.id);

      // Tenant 2 must receive NotFoundException
      await expect(
        profitAwareService.getRewardProfitAwareMetrics(tenant2Id, reward.id),
      ).rejects.toThrow(/not found/i);
    });
  });

  describe('MC-01 .. MC-10 Acceptance with real DB records', () => {
    it('computes qualified sales, incentive cost, and effective rate with 30-day window and reversals in real DB', async () => {
      const asOf = new Date('2026-09-02T12:00:00.000Z');

      const program = await dataSource.getRepository(LoyaltyProgram).save({
        tenant_id: tenant1Id,
        name: 'Commercial Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: {},
        eligibility_rule: {},
      });

      const reward = await dataSource.getRepository(RewardDefinition).save({
        tenant_id: tenant1Id,
        loyalty_program_id: program.id,
        name: 'C$120 Descuento',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 100,
        benefit_config: { amountNio: 120 },
        status: RewardStatus.ACTIVE,
      });

      // 1. Insert EARN transactions. The migrated ledger CHECKs (migrations
      // 1809650000000 / 1809750000000) require every row to carry an
      // idempotency key and EARN/REDEEM rows to carry a ticket_id; the
      // fixture rows are enriched to satisfy those real constraints without
      // changing any assertion.
      // Earn 1: 10 days ago -> C$12,000
      await dataSource.getRepository(CustomerPointTransaction).save({
        tenant_id: tenant1Id,
        customer_id: customer1Id,
        loyalty_program_id: program.id,
        ticket_id: 'mc01-earn-1',
        idempotency_key: `mc01:earn:1:${customer1Id}`,
        transaction_type: PointTransactionType.EARN,
        units: 1200,
        occurred_at: new Date('2026-08-23T12:00:00Z'),
        commercial_snapshot: { earningBaseNio: 12000 },
      });

      // Earn 2: 20 days ago -> C$8,000
      await dataSource.getRepository(CustomerPointTransaction).save({
        tenant_id: tenant1Id,
        customer_id: customer1Id,
        loyalty_program_id: program.id,
        ticket_id: 'mc01-earn-2',
        idempotency_key: `mc01:earn:2:${customer1Id}`,
        transaction_type: PointTransactionType.EARN,
        units: 800,
        occurred_at: new Date('2026-08-13T12:00:00Z'),
        commercial_snapshot: { earningBaseNio: 8000 },
      });

      // Earn 3: 15 days ago -> C$5,000 but reversed!
      const earn3 = await dataSource
        .getRepository(CustomerPointTransaction)
        .save({
          tenant_id: tenant1Id,
          customer_id: customer1Id,
          loyalty_program_id: program.id,
          ticket_id: 'mc01-earn-3',
          idempotency_key: `mc01:earn:3:${customer1Id}`,
          transaction_type: PointTransactionType.EARN,
          units: 500,
          occurred_at: new Date('2026-08-18T12:00:00Z'),
          commercial_snapshot: { earningBaseNio: 5000 },
        });

      await dataSource.getRepository(CustomerPointTransaction).save({
        tenant_id: tenant1Id,
        customer_id: customer1Id,
        loyalty_program_id: program.id,
        idempotency_key: `mc01:reversal:earn3:${customer1Id}`,
        transaction_type: PointTransactionType.REVERSAL,
        units: -500,
        reversal_of_transaction_id: earn3.id,
        occurred_at: new Date('2026-08-19T12:00:00Z'),
      });

      // Earn 4: 35 days ago (outside window) -> C$10,000
      await dataSource.getRepository(CustomerPointTransaction).save({
        tenant_id: tenant1Id,
        customer_id: customer1Id,
        loyalty_program_id: program.id,
        ticket_id: 'mc01-earn-4',
        idempotency_key: `mc01:earn:4:${customer1Id}`,
        transaction_type: PointTransactionType.EARN,
        units: 1000,
        occurred_at: new Date('2026-07-25T12:00:00Z'),
        commercial_snapshot: { earningBaseNio: 10000 },
      });

      // Total qualifiedSalesNio inside window = Earn 1 (12,000) + Earn 2 (8,000) = 20,000!

      // 2. Insert REDEEM transactions for reward:
      // Redeem 1: 5 days ago -> appliedBenefitNio C$120
      await dataSource.getRepository(CustomerPointTransaction).save({
        tenant_id: tenant1Id,
        customer_id: customer1Id,
        loyalty_program_id: program.id,
        reward_id: reward.id,
        ticket_id: 'mc01-redeem-1',
        idempotency_key: `mc01:redeem:1:${customer1Id}`,
        transaction_type: PointTransactionType.REDEEM,
        units: -100,
        occurred_at: new Date('2026-08-28T12:00:00Z'),
        commercial_snapshot: {
          rewardType: 'DISCOUNT_AMOUNT',
          appliedBenefitNio: 120,
        },
      });

      // Call profit-aware service with asOf
      const metrics = await profitAwareService.getRewardProfitAwareMetrics(
        tenant1Id,
        reward.id,
        asOf,
      );

      // Verify qualified sales
      expect(metrics.qualifiedSalesNio.status).toBe('AVAILABLE');
      expect(metrics.qualifiedSalesNio.value).toBe(20000);

      // Verify incentive cost
      expect(metrics.estimatedIncentiveCostInWindowNio.status).toBe(
        'AVAILABLE',
      );
      expect(metrics.estimatedIncentiveCostInWindowNio.value).toBe(120);

      // Verify rate MC-07: 120 / 20,000 = 0.60%
      expect(metrics.effectiveIncentiveRatePct.status).toBe('AVAILABLE');
      expect(metrics.effectiveIncentiveRatePct.value).toBe(0.6);
    });

    it('returns 0.00% rate when qualified sales exist and zero redemptions (MC-08)', async () => {
      const asOf = new Date('2026-09-02T12:00:00.000Z');

      const program = await dataSource.getRepository(LoyaltyProgram).save({
        tenant_id: tenant1Id,
        name: 'Zero Redemption Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: {},
        eligibility_rule: {},
      });

      const reward = await dataSource.getRepository(RewardDefinition).save({
        tenant_id: tenant1Id,
        loyalty_program_id: program.id,
        name: 'Unclaimed Reward',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 100,
        benefit_config: { amountNio: 50 },
        status: RewardStatus.ACTIVE,
      });

      await dataSource.getRepository(CustomerPointTransaction).save({
        tenant_id: tenant1Id,
        customer_id: customer1Id,
        loyalty_program_id: program.id,
        ticket_id: 'mc08-earn-1',
        idempotency_key: `mc08:earn:1:${customer1Id}`,
        transaction_type: PointTransactionType.EARN,
        units: 500,
        occurred_at: new Date('2026-08-20T12:00:00Z'),
        commercial_snapshot: { earningBaseNio: 5000 },
      });

      const metrics = await profitAwareService.getRewardProfitAwareMetrics(
        tenant1Id,
        reward.id,
        asOf,
      );

      expect(metrics.qualifiedSalesNio.value).toBe(5000);
      expect(metrics.estimatedIncentiveCostInWindowNio.value).toBe(0);
      expect(metrics.effectiveIncentiveRatePct.status).toBe('AVAILABLE');
      expect(metrics.effectiveIncentiveRatePct.value).toBe(0);
    });

    it('returns NOT_AVAILABLE(NO_QUALIFIED_SALES) when qualified sales is zero (MC-09)', async () => {
      const asOf = new Date('2026-09-02T12:00:00.000Z');

      const program = await dataSource.getRepository(LoyaltyProgram).save({
        tenant_id: tenant1Id,
        name: 'No Sales Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: {},
        eligibility_rule: {},
      });

      const reward = await dataSource.getRepository(RewardDefinition).save({
        tenant_id: tenant1Id,
        loyalty_program_id: program.id,
        name: 'No Sales Reward',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 50,
        benefit_config: { amountNio: 25 },
        status: RewardStatus.ACTIVE,
      });

      const metrics = await profitAwareService.getRewardProfitAwareMetrics(
        tenant1Id,
        reward.id,
        asOf,
      );

      expect(metrics.qualifiedSalesNio.value).toBe(0);
      expect(metrics.effectiveIncentiveRatePct.status).toBe('NOT_AVAILABLE');
      expect(metrics.effectiveIncentiveRatePct.reason).toBe(
        'NO_QUALIFIED_SALES',
      );
    });
  });

  describe('Tenant binding (issue #512 slice 4)', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('binds the getRewardProfitAwareMetrics access through the tenant transaction (issue #512 slice 4)', async () => {
      const program = await dataSource.getRepository(LoyaltyProgram).save({
        tenant_id: tenant1Id,
        name: 'Binding Guard Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: {},
        eligibility_rule: {},
      });
      const reward = await dataSource.getRepository(RewardDefinition).save({
        tenant_id: tenant1Id,
        loyalty_program_id: program.id,
        name: 'Binding Guard Reward',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 10,
        benefit_config: { amountNio: 5 },
        status: RewardStatus.ACTIVE,
      });

      const bindingCalls = captureTenantBinding(dataSource);
      const pooledRewardRepo = dataSource.getRepository(RewardDefinition);
      const pooledFindOneSpy = jest.spyOn(pooledRewardRepo, 'findOne');

      const metrics = await profitAwareService.getRewardProfitAwareMetrics(
        tenant1Id,
        reward.id,
      );

      expect(metrics.rewardId).toBe(reward.id);
      // A tenant transaction must be opened for the reward/program reads...
      expect(dataSource.transaction).toHaveBeenCalled();
      // ...with the transaction-local binding SQL issued on the unit manager
      // with the trimmed tenant id before any protected access.
      expect(bindingCalls).toContainEqual([tenant1Id]);
      // The pooled repository property must not be used for the reads.
      expect(pooledFindOneSpy).not.toHaveBeenCalled();
    });
  });
});
