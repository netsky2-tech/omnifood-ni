import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { LegacyClassificationService } from './legacy-classification.service';
import {
  LoyaltyProgram,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
} from '../entities/loyalty-program.entity';
import { CustomerLoyaltyAccountProjection } from '../entities/customer-loyalty-account-projection.entity';
import { CustomerPointTransaction } from '../../customers/entities/customer-point-transaction.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { RewardDefinition } from '../entities/reward-definition.entity';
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

// Migrated schema uses real uuid columns for tenant ids: one identity shared
// by seeding and every assertion.
const TENANT_ID = randomUUID();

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

  const customerId = randomUUID();
  await bootstrap.query(
    `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
    [TENANT_ID, 'Test Tenant', 'test-tenant'],
  );
  await bootstrap.query(
    `INSERT INTO "${schema}".customers (id, tenant_id, name, points_balance) VALUES ($1, $2, $3, $4)`,
    [customerId, TENANT_ID, 'Legacy Customer', 150.5],
  );

  // Insert legacy transactions (no loyalty_program_id — the rows the legacy
  // classifier attributes). The migrated CHECKs (1809650000000 /
  // 1809750000000) forbid a program-less EARN: every row needs a non-null
  // idempotency_key and EARN rows must carry loyalty_program_id. The only
  // transaction_type whose migrated semantics allow a NULL loyalty_program_id
  // is 'adjust' (requires non-zero units, an actor and a non-blank reason),
  // so the unclassified legacy movements are seeded as legacy ADJUST rows
  // with the same +50 units each the classification assertions expect.
  const legacyTxIds = [randomUUID(), randomUUID(), randomUUID()];
  for (let i = 0; i < legacyTxIds.length; i += 1) {
    await bootstrap.query(
      `INSERT INTO "${schema}".customer_point_transactions
       (id, tenant_id, customer_id, type, transaction_type, units, points, balance_after,
        conversion_rate, reason, actor_user_id, idempotency_key, created_at)
       VALUES ($1, $2, $3, 'adjust', 'adjust', 50, 50.0, 100.0, 0.1, 'Legacy import', $4, $5, now())`,
      [
        legacyTxIds[i],
        TENANT_ID,
        customerId,
        randomUUID(),
        `legacy-classification:${TENANT_ID}:${i}`,
      ],
    );
  }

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

  const service = new LegacyClassificationService(
    dataSource.getRepository(LoyaltyProgram),
    dataSource.getRepository(CustomerPointTransaction),
    dataSource.getRepository(CustomerLoyaltyAccountProjection),
    dataSource.getRepository(Customer),
    dataSource,
  );

  return {
    service,
    customerId,
    txRepo: dataSource.getRepository(CustomerPointTransaction),
    programRepo: dataSource.getRepository(LoyaltyProgram),
    projectionRepo: dataSource.getRepository(CustomerLoyaltyAccountProjection),
    customerRepo: dataSource.getRepository(Customer),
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

describe('LegacyClassificationService (db)', () => {
  jest.setTimeout(180000);

  let harness: Awaited<ReturnType<typeof createTestHarness>>;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness?.destroy();
  });

  describe('ensureLegacyProgram', () => {
    it('creates a "Puntos Legacy" program with SPEND_POINTS type', async () => {
      const program = await harness.service.ensureLegacyProgram(TENANT_ID);

      expect(program.id).toBeDefined();
      expect(program.name).toBe('Puntos Legacy');
      expect(program.program_type).toBe(LoyaltyProgramType.SPEND_POINTS);
      expect(program.status).toBe(LoyaltyProgramStatus.ACTIVE);
      expect(program.tenant_id).toBe(TENANT_ID);
    });

    it('is idempotent: second call returns same program', async () => {
      const first = await harness.service.ensureLegacyProgram(TENANT_ID);
      const second = await harness.service.ensureLegacyProgram(TENANT_ID);

      expect(second.id).toBe(first.id);
      expect(second.name).toBe('Puntos Legacy');

      const allPrograms = await harness.programRepo.find({
        where: { tenant_id: TENANT_ID, name: 'Puntos Legacy' },
      });
      expect(allPrograms).toHaveLength(1);
    });
  });

  describe('classifyLegacyTransactions', () => {
    it('classifies unclassified transactions to the legacy program', async () => {
      const program = await harness.service.ensureLegacyProgram(TENANT_ID);
      const result =
        await harness.service.classifyLegacyTransactions(TENANT_ID);

      expect(result.classified).toBe(3);

      const txsWithProgram = await harness.txRepo.count({
        where: {
          tenant_id: TENANT_ID,
          loyalty_program_id: program.id,
          legacy_imported: true,
        },
      });
      expect(txsWithProgram).toBe(3);
    });

    it('does not re-classify already classified transactions', async () => {
      const result =
        await harness.service.classifyLegacyTransactions(TENANT_ID);
      expect(result.classified).toBe(0);
    });
  });

  describe('reconcileProjection', () => {
    it('creates projection from SUM(units) of classified transactions', async () => {
      const program = await harness.service.ensureLegacyProgram(TENANT_ID);
      const projection = await harness.service.reconcileProjection(
        TENANT_ID,
        harness.customerId,
        program.id,
      );

      expect(projection).toBeDefined();
      expect(projection.balance_units).toBe(150);
      expect(projection.projection_version).toBeGreaterThanOrEqual(1);
    });

    it('returns existing projection on second call (idempotent)', async () => {
      const program = await harness.service.ensureLegacyProgram(TENANT_ID);
      const first = await harness.service.reconcileProjection(
        TENANT_ID,
        harness.customerId,
        program.id,
      );
      const second = await harness.service.reconcileProjection(
        TENANT_ID,
        harness.customerId,
        program.id,
      );

      expect(second.projection_version).toBe(first.projection_version + 1);
      expect(second.balance_units).toBe(first.balance_units);
    });
  });

  describe('Tenant binding (issue #512 slice 4)', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('binds the classifyLegacyTransactions access through the tenant transaction (issue #512 slice 4)', async () => {
      const bindingCalls = captureTenantBinding(harness.dataSource);
      const pooledQbSpy = jest.spyOn(harness.txRepo, 'createQueryBuilder');

      await harness.service.classifyLegacyTransactions(TENANT_ID);

      // A tenant transaction must be opened for the access...
      expect(harness.dataSource.transaction).toHaveBeenCalled();
      // ...with the transaction-local binding SQL issued on the unit manager
      // with the trimmed tenant id before any protected access.
      expect(bindingCalls).toContainEqual([TENANT_ID]);
      // The pooled repository property must not be used for the bulk update.
      expect(pooledQbSpy).not.toHaveBeenCalled();
    });
  });
});
