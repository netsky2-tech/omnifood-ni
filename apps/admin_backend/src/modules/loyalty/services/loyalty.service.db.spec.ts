import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { LoyaltyService } from './loyalty.service';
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
import { CustomerLoyaltyAccountProjection } from '../entities/customer-loyalty-account-projection.entity';
import { CustomerPointTransaction } from '../../customers/entities/customer-point-transaction.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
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

// Migrated columns are uuid: literal tenant ids become real UUIDs, keeping
// the same semantic identity across the suite (seeding, seeding-adjacent
// assertions, and the cross-tenant isolation cases).
const TENANT_ID = randomUUID();
const TENANT_ID_2 = randomUUID();
const TENANT_ID_OTHER = randomUUID();
const TENANT_ID_GUARD = randomUUID();

async function createTestHarness() {
  // Schema comes from the real migration set (issue #955): no hand-copied
  // CREATE TABLE. The suite names the tables it depends on and the helper
  // fails in setup if a migration stops creating them.
  const fixture = await createMigrationBuiltSchemaFixture({
    requiredTables: [
      'tenants',
      'customers',
      'loyalty_programs',
      'loyalty_rewards',
      'customer_point_transactions',
      'customer_loyalty_account_projection',
    ],
  });
  const schema = fixture.schema;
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

  // Seed tenant (migrated tenants: id uuid, name UNIQUE, slug NOT NULL UNIQUE)
  await bootstrap.query(
    `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
    [TENANT_ID, 'Test Tenant', 'test-tenant'],
  );
  // The migrated loyalty_programs carries fk_loyalty_programs_tenant: the
  // tenant-binding guard test needs a real second tenant row to insert its
  // program under (the isolation tests only query, so their synthetic ids
  // need no row).
  await bootstrap.query(
    `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
    [TENANT_ID_GUARD, 'Guard Tenant', 'guard-tenant'],
  );

  const dataSource = new DataSource({
    type: 'postgres',
    ...postgresConnection,
    schema,
    extra: {
      max: 2,
      allowExitOnIdle: true,
      options: `-c search_path=${schema},public`,
    },
    entities: [
      LoyaltyProgram,
      RewardDefinition,
      CustomerLoyaltyAccountProjection,
      CustomerPointTransaction,
      Customer,
      Tenant,
    ],
    synchronize: false,
  });
  await dataSource.initialize();

  const service = new LoyaltyService(
    dataSource.getRepository(LoyaltyProgram),
    dataSource.getRepository(RewardDefinition),
    dataSource.getRepository(CustomerLoyaltyAccountProjection),
    dataSource.getRepository(Customer),
    dataSource,
  );

  return {
    service,
    dataSource,
    bootstrap,
    schema,
    destroy: async () => {
      await dataSource.destroy();
      await bootstrap.destroy();
      await fixture.close();
    },
  };
}

describe('LoyaltyService (db)', () => {
  jest.setTimeout(180000);

  let harness: Awaited<ReturnType<typeof createTestHarness>>;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness?.destroy();
  });

  describe('Program CRUD', () => {
    it('creates a DRAFT program with typed earning rule', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Smash Burger Club',
        program_type: LoyaltyProgramType.PRODUCT_STAMPS,
        earning_rule: {
          eligibleProductIds: ['prod-1'],
          unitsPerPurchasedUnit: 1,
        },
        eligibility_rule: {},
      });

      expect(program.id).toBeDefined();
      expect(program.name).toBe('Smash Burger Club');
      expect(program.program_type).toBe(LoyaltyProgramType.PRODUCT_STAMPS);
      expect(program.status).toBe(LoyaltyProgramStatus.DRAFT);
      expect(program.config_version).toBe(1);
      expect(program.tenant_id).toBe(TENANT_ID);
    });

    it('lists programs filtered by tenant', async () => {
      await harness.service.createProgram(TENANT_ID, {
        name: 'Puntos NIO',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      const programs = await harness.service.findAllPrograms(TENANT_ID);
      expect(programs.length).toBeGreaterThanOrEqual(2);
      expect(programs.every((p) => p.tenant_id === TENANT_ID)).toBe(true);
    });

    it('activates a DRAFT program', async () => {
      const created = await harness.service.createProgram(TENANT_ID, {
        name: 'Visitas Cafe',
        program_type: LoyaltyProgramType.VISIT_STAMPS,
        earning_rule: { unitsPerVisit: 1 },
        eligibility_rule: {},
      });

      const activated = await harness.service.activateProgram(
        TENANT_ID,
        created.id,
      );
      expect(activated.status).toBe(LoyaltyProgramStatus.ACTIVE);
      expect(activated.config_version).toBe(2);
    });

    it('prevents activating an already ACTIVE program', async () => {
      const created = await harness.service.createProgram(TENANT_ID, {
        name: 'Double Active',
        program_type: LoyaltyProgramType.VISIT_STAMPS,
        earning_rule: { unitsPerVisit: 1 },
        eligibility_rule: {},
      });
      await harness.service.activateProgram(TENANT_ID, created.id);

      await expect(
        harness.service.activateProgram(TENANT_ID, created.id),
      ).rejects.toThrow('already active');
    });

    it('deactivates an ACTIVE program', async () => {
      const created = await harness.service.createProgram(TENANT_ID, {
        name: 'To Deactivate',
        program_type: LoyaltyProgramType.VISIT_STAMPS,
        earning_rule: { unitsPerVisit: 1 },
        eligibility_rule: {},
      });
      await harness.service.activateProgram(TENANT_ID, created.id);
      const deactivated = await harness.service.deactivateProgram(
        TENANT_ID,
        created.id,
      );
      expect(deactivated.status).toBe(LoyaltyProgramStatus.INACTIVE);
    });

    it('updates program and bumps config_version', async () => {
      const created = await harness.service.createProgram(TENANT_ID, {
        name: 'Old Name',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      const updated = await harness.service.updateProgram(
        TENANT_ID,
        created.id,
        { name: 'New Name' },
      );
      expect(updated.name).toBe('New Name');
      expect(updated.config_version).toBe(2);
    });

    it('rejects starts_at >= ends_at', async () => {
      await expect(
        harness.service.createProgram(TENANT_ID, {
          name: 'Bad Dates',
          program_type: LoyaltyProgramType.VISIT_STAMPS,
          starts_at: '2026-12-31T00:00:00Z',
          ends_at: '2026-01-01T00:00:00Z',
          earning_rule: { unitsPerVisit: 1 },
          eligibility_rule: {},
        }),
      ).rejects.toThrow('starts_at must be before ends_at');
    });

    it('does not leak programs across tenants', async () => {
      await harness.service.createProgram(TENANT_ID, {
        name: 'Tenant 1 Only',
        program_type: LoyaltyProgramType.VISIT_STAMPS,
        earning_rule: { unitsPerVisit: 1 },
        eligibility_rule: {},
      });

      const otherTenantPrograms =
        await harness.service.findAllPrograms(TENANT_ID_OTHER);
      expect(otherTenantPrograms.length).toBe(0);
    });
  });

  describe('Reward CRUD', () => {
    it('creates a DISCOUNT_AMOUNT reward with amountNio validation', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Reward Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      const reward = await harness.service.createReward(TENANT_ID, program.id, {
        name: 'C$50 Descuento',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 100,
        benefit_config: { amountNio: 50 },
      });

      expect(reward.id).toBeDefined();
      expect(reward.name).toBe('C$50 Descuento');
      expect(reward.cost_units).toBe(100);
      expect(reward.status).toBe(RewardStatus.INACTIVE);
    });

    it('rejects DISCOUNT_AMOUNT without amountNio', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Reject Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      await expect(
        harness.service.createReward(TENANT_ID, program.id, {
          name: 'Bad Reward',
          reward_type: RewardType.DISCOUNT_AMOUNT,
          cost_units: 100,
          benefit_config: {},
        }),
      ).rejects.toThrow('amountNio > 0');
    });

    it('creates a FREE_PRODUCT reward with productId', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Free Product Program',
        program_type: LoyaltyProgramType.PRODUCT_STAMPS,
        earning_rule: {
          eligibleProductIds: ['prod-1'],
          unitsPerPurchasedUnit: 1,
        },
        eligibility_rule: {},
      });

      const reward = await harness.service.createReward(TENANT_ID, program.id, {
        name: 'Cappuccino Gratis',
        reward_type: RewardType.FREE_PRODUCT,
        cost_units: 10,
        benefit_config: { productId: 'prod-cappuccino', quantity: 1 },
      });

      expect(reward.reward_type).toBe(RewardType.FREE_PRODUCT);
      expect((reward.benefit_config as any).productId).toBe('prod-cappuccino');
    });

    it('rejects FREE_PRODUCT without productId', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Bad Free Product',
        program_type: LoyaltyProgramType.PRODUCT_STAMPS,
        earning_rule: { eligibleProductIds: [], unitsPerPurchasedUnit: 1 },
        eligibility_rule: {},
      });

      await expect(
        harness.service.createReward(TENANT_ID, program.id, {
          name: 'No Product',
          reward_type: RewardType.FREE_PRODUCT,
          cost_units: 10,
          benefit_config: {},
        }),
      ).rejects.toThrow('productId');
    });

    it('activates and deactivates a reward', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Activation Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      const reward = await harness.service.createReward(TENANT_ID, program.id, {
        name: 'Toggle Reward',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 50,
        benefit_config: { amountNio: 25 },
      });

      const activated = await harness.service.activateReward(
        TENANT_ID,
        reward.id,
      );
      expect(activated.status).toBe(RewardStatus.ACTIVE);

      const deactivated = await harness.service.deactivateReward(
        TENANT_ID,
        reward.id,
      );
      expect(deactivated.status).toBe(RewardStatus.INACTIVE);
    });

    it('bumps program config_version when reward is created', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Version Bump',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      expect(program.config_version).toBe(1);

      await harness.service.createReward(TENANT_ID, program.id, {
        name: 'Versioned Reward',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 10,
        benefit_config: { amountNio: 5 },
      });

      const refreshed = await harness.service.findOneProgram(
        TENANT_ID,
        program.id,
      );
      expect(refreshed.config_version).toBe(2);
    });

    it('lists rewards ordered by presentation_order', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Order Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      await harness.service.createReward(TENANT_ID, program.id, {
        name: 'Second',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 20,
        benefit_config: { amountNio: 10 },
        presentation_order: 2,
      });
      await harness.service.createReward(TENANT_ID, program.id, {
        name: 'First',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 10,
        benefit_config: { amountNio: 5 },
        presentation_order: 1,
      });

      const rewards = await harness.service.findRewardsByProgram(
        TENANT_ID,
        program.id,
      );
      expect(rewards[0].name).toBe('First');
      expect(rewards[1].name).toBe('Second');
    });

    it('does not allow creating reward under another tenant program', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Tenant 1 Program for Cross Test',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      await expect(
        harness.service.createReward(TENANT_ID_2, program.id, {
          name: 'Cross Tenant Reward',
          reward_type: RewardType.DISCOUNT_AMOUNT,
          cost_units: 10,
          benefit_config: { amountNio: 5 },
        }),
      ).rejects.toThrow();
    });

    it('does not leak rewards across tenants', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Tenant 1 Program for Leak Test',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      await harness.service.createReward(TENANT_ID, program.id, {
        name: 'Tenant 1 Reward',
        reward_type: RewardType.DISCOUNT_AMOUNT,
        cost_units: 10,
        benefit_config: { amountNio: 5 },
      });

      await expect(
        harness.service.findRewardsByProgram(TENANT_ID_2, program.id),
      ).rejects.toThrow();
    });
  });

  describe('Program type immutability hint', () => {
    it('stores program_type as configured and allows read-back', async () => {
      const program = await harness.service.createProgram(TENANT_ID, {
        name: 'Spend Points',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      const found = await harness.service.findOneProgram(TENANT_ID, program.id);
      expect(found.program_type).toBe(LoyaltyProgramType.SPEND_POINTS);
    });
  });

  describe('Edge cases', () => {
    it('throws NotFoundException for non-existent program', async () => {
      await expect(
        harness.service.findOneProgram(TENANT_ID, randomUUID()),
      ).rejects.toThrow('not found');
    });

    it('throws NotFoundException for non-existent reward', async () => {
      await harness.service.createProgram(TENANT_ID, {
        name: 'Empty Reward',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      await expect(
        harness.service.findOneReward(TENANT_ID, randomUUID()),
      ).rejects.toThrow('not found');
    });
  });

  describe('Tenant binding (issue #512 slice 4)', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('binds the createProgram access through the tenant transaction (issue #512 slice 4)', async () => {
      const bindingCalls = captureTenantBinding(harness.dataSource);
      const pooledProgramRepo =
        harness.dataSource.getRepository(LoyaltyProgram);
      const pooledSaveSpy = jest.spyOn(pooledProgramRepo, 'save');

      const program = await harness.service.createProgram(TENANT_ID_GUARD, {
        name: 'Guarded Program',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
      });

      expect(program.id).toBeDefined();
      // A tenant transaction must be opened for the access...
      expect(harness.dataSource.transaction).toHaveBeenCalled();
      // ...with the transaction-local binding SQL issued on the unit manager
      // with the trimmed tenant id before any protected access.
      expect(bindingCalls).toContainEqual([TENANT_ID_GUARD]);
      // The pooled repository property must not be used.
      expect(pooledSaveSpy).not.toHaveBeenCalled();
    });
  });
});
