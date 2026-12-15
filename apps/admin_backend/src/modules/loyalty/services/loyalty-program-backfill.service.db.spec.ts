import { randomUUID } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { LoyaltyProgramBackfillService } from './loyalty-program-backfill.service';
import { LoyaltyLedgerService } from './loyalty-ledger.service';
import { LoyaltySyncIngestionService } from './loyalty-sync-ingestion.service';
import { LoyaltyProgram } from '../entities/loyalty-program.entity';
import { RewardDefinition } from '../entities/reward-definition.entity';
import { CustomerLoyaltyAccountProjection } from '../entities/customer-loyalty-account-projection.entity';
import { CustomerPointTransaction } from '../../customers/entities/customer-point-transaction.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { User } from '../../identity/entities/user.entity';
import { SecurityProfile } from '../../identity/entities/security-profile.entity';
import { AuditLog } from '../../identity/entities/audit-log.entity';

const postgresConnection = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? '5432'),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'omnifood',
};

interface TenantFixtureOptions {
  tenantId: string;
  activeProgramCount: number;
  customers: Array<{
    customerId: string;
    txs: Array<{ units: number; points: number }>;
    /** Optional pre-existing projection row used to disambiguate programs. */
    projectionProgramId?: string;
  }>;
}

interface TenantFixture {
  tenantId: string;
  customers: Array<{ customerId: string; programIds: string[] }>;
}

async function createTestHarness(actorUserId: string) {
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
      'users',
      'audit_logs',
      'security_profiles',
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

  // The migrated audit_logs carries a real FK to users (user_id NOT NULL),
  // so the backfill actor needs a persisted user row; the user in turn needs
  // its tenant row (users.tenant_id FK).
  const actorTenantId = randomUUID();
  await bootstrap.query(
    `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
    [actorTenantId, 'Backfill Actor Tenant', 'backfill-actor-tenant'],
  );
  await bootstrap.query(
    `INSERT INTO "${schema}".users (id, tenant_id, name, role) VALUES ($1, $2, $3, 'OWNER')`,
    [actorUserId, actorTenantId, 'Backfill Actor'],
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
      User,
      SecurityProfile,
      AuditLog,
    ],
    synchronize: false,
  });
  await dataSource.initialize();

  const ledgerService = new LoyaltyLedgerService(
    dataSource.getRepository(CustomerPointTransaction),
    dataSource.getRepository(CustomerLoyaltyAccountProjection),
    dataSource,
  );
  const ingestionService = new LoyaltySyncIngestionService(
    ledgerService,
    dataSource,
  );
  const service = new LoyaltyProgramBackfillService(
    dataSource,
    ingestionService,
    ledgerService,
  );

  const setupTenant = async (
    options: TenantFixtureOptions,
  ): Promise<TenantFixture> => {
    const { tenantId } = options;
    await bootstrap.query(
      `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [tenantId, `Tenant ${tenantId}`, `t-${tenantId}`],
    );

    const programIds: string[] = [];
    for (let i = 0; i < options.activeProgramCount; i += 1) {
      // earning_rule/eligibility_rule are jsonb NOT NULL with no DB default
      // in the migrated schema, so the raw fixture insert supplies them.
      const inserted = await bootstrap.query(
        `INSERT INTO "${schema}".loyalty_programs
         (tenant_id, name, program_type, status, earning_rule, eligibility_rule)
         VALUES ($1, $2, 'SPEND_POINTS', 'ACTIVE', '{}', '{}')
         RETURNING id`,
        [tenantId, `Program ${i + 1} (${tenantId})`],
      );
      programIds.push(inserted[0].id as string);
    }

    const customers: TenantFixture['customers'] = [];
    for (const customerFixture of options.customers) {
      const { customerId, txs } = customerFixture;
      await bootstrap.query(
        `INSERT INTO "${schema}".customers (id, tenant_id, name, points_balance)
         VALUES ($1, $2, $3, 0.0)`,
        [customerId, tenantId, `Customer ${customerId}`],
      );
      for (let i = 0; i < txs.length; i += 1) {
        const tx = txs[i];
        // The migrated ledger CHECKs (1809650000000 / 1809750000000) forbid a
        // program-less EARN: every row needs a non-null idempotency_key and
        // EARN rows must carry loyalty_program_id. The rows under test must
        // keep loyalty_program_id NULL (they are the rows being backfilled),
        // so the unassigned legacy movements are seeded as legacy ADJUST rows
        // ('adjust' is the only transaction_type whose migrated semantics
        // allow a NULL loyalty_program_id), each with the units/points the
        // backfill assertions expect.
        await bootstrap.query(
          `INSERT INTO "${schema}".customer_point_transactions
           (tenant_id, customer_id, type, transaction_type, units, points, reason,
            actor_user_id, idempotency_key, created_at)
           VALUES ($1, $2, 'adjust', 'adjust', $3, $4, 'Legacy import',
                   gen_random_uuid(), $5, now())`,
          [
            tenantId,
            customerId,
            tx.units,
            tx.points,
            `legacy-backfill:${tenantId}:${customerId}:${i}`,
          ],
        );
      }
      if (customerFixture.projectionProgramId) {
        // recomputed_at is NOT NULL with no DB default in the migrated schema.
        await bootstrap.query(
          `INSERT INTO "${schema}".customer_loyalty_account_projection
           (tenant_id, customer_id, loyalty_program_id, balance_units, recomputed_at)
           VALUES ($1, $2, $3, 0, now())`,
          [tenantId, customerId, customerFixture.projectionProgramId],
        );
      }
      customers.push({ customerId, programIds });
    }

    return { tenantId, customers };
  };

  return {
    service,
    txRepo: dataSource.getRepository(CustomerPointTransaction),
    programRepo: dataSource.getRepository(LoyaltyProgram),
    projectionRepo: dataSource.getRepository(CustomerLoyaltyAccountProjection),
    customerRepo: dataSource.getRepository(Customer),
    auditRepo: dataSource.getRepository(AuditLog),
    setupTenant,
    destroy: async () => {
      await dataSource.destroy();
      await bootstrap.destroy();
      await fixture.close();
    },
  };
}

describe('LoyaltyProgramBackfillService (db)', () => {
  jest.setTimeout(180000);

  let harness: Awaited<ReturnType<typeof createTestHarness>>;
  const actorUserId = randomUUID();

  // TypeORM's `count({ where: { col: null } })` silently drops the IS NULL
  // condition, so NULL-row counts go through an explicit query builder.
  const countNullProgramRows = async (tenantId: string): Promise<number> =>
    harness.txRepo
      .createQueryBuilder('tx')
      .where('tx.tenant_id = :tenantId', { tenantId })
      .andWhere('tx.loyalty_program_id IS NULL')
      .getCount();

  beforeAll(async () => {
    harness = await createTestHarness(actorUserId);
  });

  afterAll(async () => {
    await harness?.destroy();
  });

  describe('commitBackfill', () => {
    it('attributes NULL rows to the single ACTIVE program and rebuilds the projection and balance', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      const fixture = await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [
          {
            customerId,
            txs: [
              { units: 50, points: 50 },
              { units: 50, points: 50 },
              { units: 50, points: 40 },
            ],
          },
        ],
      });
      const programId = fixture.customers[0].programIds[0];

      const report = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );

      expect(report.dryRun).toBe(false);
      expect(report.customersScanned).toBe(1);
      expect(report.customersAttributed).toBe(1);
      expect(report.transactionsAttributed).toBe(3);
      expect(report.unresolved).toEqual([]);

      const nullRows = await countNullProgramRows(tenantId);
      expect(nullRows).toBe(0);

      const attributed = await harness.txRepo.count({
        where: { tenant_id: tenantId, loyalty_program_id: programId },
      });
      expect(attributed).toBe(3);

      // Projection rebuilt from the ledger: SUM(units) for the customer+program.
      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: tenantId,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(projection).not.toBeNull();
      expect(projection?.balance_units).toBe(150);

      // Global balance column: ledger-authoritative SUM(points) = 140.
      const customer = await harness.customerRepo.findOne({
        where: { id: customerId, tenant_id: tenantId },
      });
      expect(Number(customer?.points_balance)).toBe(140);
    });

    it('with 2 ACTIVE programs and no disambiguating projection: rows untouched, customer reported PROGRAM_UNRESOLVED', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 2,
        customers: [
          {
            customerId,
            txs: [
              { units: 30, points: 30 },
              { units: 20, points: 20 },
            ],
          },
        ],
      });

      const report = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );

      expect(report.dryRun).toBe(false);
      expect(report.customersScanned).toBe(1);
      expect(report.customersAttributed).toBe(0);
      expect(report.transactionsAttributed).toBe(0);
      expect(report.unresolved).toEqual([
        { customerId, outcome: 'PROGRAM_UNRESOLVED' },
      ]);

      const nullRows = await countNullProgramRows(tenantId);
      expect(nullRows).toBe(2);

      const projections = await harness.projectionRepo.count({
        where: { tenant_id: tenantId },
      });
      expect(projections).toBe(0);
    });

    it('with 2 ACTIVE programs but an existing customer projection: resolves to the projected program', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      const fixture = await harness.setupTenant({
        tenantId,
        activeProgramCount: 2,
        customers: [
          {
            customerId,
            txs: [{ units: 70, points: 70 }],
          },
        ],
      });
      const projectedProgramId = fixture.customers[0].programIds[0];
      // Give the customer a projection pointing at the first ACTIVE program.
      await harness.projectionRepo.save(
        harness.projectionRepo.create({
          tenant_id: tenantId,
          customer_id: customerId,
          loyalty_program_id: projectedProgramId,
          balance_units: 0,
          projection_version: 1,
          recomputed_at: new Date(),
        }),
      );

      const report = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );

      expect(report.customersAttributed).toBe(1);
      expect(report.transactionsAttributed).toBe(1);
      expect(report.unresolved).toEqual([]);

      const attributed = await harness.txRepo.find({
        where: { tenant_id: tenantId, loyalty_program_id: projectedProgramId },
      });
      expect(attributed).toHaveLength(1);

      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: tenantId,
          customer_id: customerId,
          loyalty_program_id: projectedProgramId,
        },
      });
      expect(projection?.balance_units).toBe(70);
    });

    it('with 0 ACTIVE programs: rows untouched, outcome none (not a failure)', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 0,
        customers: [{ customerId, txs: [{ units: 10, points: 10 }] }],
      });

      const report = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );

      expect(report.customersScanned).toBe(1);
      expect(report.customersAttributed).toBe(0);
      expect(report.transactionsAttributed).toBe(0);
      expect(report.unresolved).toEqual([{ customerId, outcome: 'none' }]);

      const nullRows = await countNullProgramRows(tenantId);
      expect(nullRows).toBe(1);

      const projections = await harness.projectionRepo.count({
        where: { tenant_id: tenantId },
      });
      expect(projections).toBe(0);
    });

    it('is idempotent: a second commit attributes 0 and leaves balances unchanged', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      const fixture = await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [{ customerId, txs: [{ units: 45, points: 45 }] }],
      });
      const programId = fixture.customers[0].programIds[0];

      const first = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );
      expect(first.transactionsAttributed).toBe(1);

      const second = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );

      expect(second.dryRun).toBe(false);
      expect(second.customersScanned).toBe(0);
      expect(second.transactionsAttributed).toBe(0);
      expect(second.customersAttributed).toBe(0);
      expect(second.unresolved).toEqual([]);

      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: tenantId,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(projection?.balance_units).toBe(45);

      const customer = await harness.customerRepo.findOne({
        where: { id: customerId, tenant_id: tenantId },
      });
      expect(Number(customer?.points_balance)).toBe(45);
    });

    it('respects batchSize, scanning customers in deterministic customer_id order', async () => {
      const tenantId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [
          { customerId: randomUUID(), txs: [{ units: 1, points: 1 }] },
          { customerId: randomUUID(), txs: [{ units: 2, points: 2 }] },
          { customerId: randomUUID(), txs: [{ units: 3, points: 3 }] },
        ],
      });

      const report = await harness.service.commitBackfill(
        tenantId,
        2,
        actorUserId,
      );

      expect(report.customersScanned).toBe(2);
      expect(report.transactionsAttributed).toBe(2);
      expect(report.customersAttributed).toBe(2);
    });

    it('writes exactly one AuditLog row for the whole commit with the counts', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [
          {
            customerId,
            txs: [
              { units: 10, points: 10 },
              { units: 5, points: 5 },
            ],
          },
        ],
      });

      await harness.service.commitBackfill(tenantId, 200, actorUserId);

      const auditRows = await harness.auditRepo.find({
        where: { tenant_id: tenantId },
      });
      expect(auditRows).toHaveLength(1);
      expect(auditRows[0].action).toBe('LOYALTY_PROGRAM_BACKFILL_COMMITTED');
      expect(auditRows[0].user_id).toBe(actorUserId);
      expect(auditRows[0].device_id).toBe('BACKOFFICE');
      expect(auditRows[0].metadata).toMatchObject({
        attributedCustomers: 1,
        attributedTransactions: 2,
        unresolvedCustomers: 0,
      });
    });

    it('advances the audit stream sequence: a second commit by the same actor does not collide', async () => {
      // uq_audit_stream_sequence_active is unique on
      // (tenant_id, device_id, user_id, sequence_no) where ACTIVE; rows
      // written with the sequence default (0) collide on the SECOND commit
      // by the same owner actor. The writer must allocate the next sequence
      // like audit-trail.service does.
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [{ customerId, txs: [{ units: 10, points: 10 }] }],
      });

      await harness.service.commitBackfill(tenantId, 200, actorUserId);

      // Second commit attributes 0 rows but still writes its audit row; it
      // must not violate the stream's unique index.
      const second = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );
      expect(second.dryRun).toBe(false);

      const rows = await harness.auditRepo.find({
        where: { tenant_id: tenantId },
      });
      const sequences = rows
        .map((row) => Number(row.sequence_no))
        .sort((a, b) => a - b);
      expect(sequences).toEqual([1, 2]);
    });

    it('fails closed without writing anything when the actor user id is missing', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [{ customerId, txs: [{ units: 10, points: 10 }] }],
      });

      await expect(
        harness.service.commitBackfill(tenantId, 200),
      ).rejects.toThrow(UnauthorizedException);

      const nullRows = await countNullProgramRows(tenantId);
      expect(nullRows).toBe(1);
      const auditRows = await harness.auditRepo.count({
        where: { tenant_id: tenantId },
      });
      expect(auditRows).toBe(0);
    });
  });

  describe('previewBackfill', () => {
    it('reports the plan without writing anything', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [{ customerId, txs: [{ units: 25, points: 25 }] }],
      });

      const report = await harness.service.previewBackfill(tenantId, 200);

      expect(report.dryRun).toBe(true);
      expect(report.customersScanned).toBe(1);
      expect(report.transactionsAttributed).toBe(0);
      expect(report.customersAttributed).toBe(0);
      expect(report.unresolved).toEqual([]);

      // No writes happened.
      const nullRows = await countNullProgramRows(tenantId);
      expect(nullRows).toBe(1);
      const projections = await harness.projectionRepo.count({
        where: { tenant_id: tenantId },
      });
      expect(projections).toBe(0);
      const customer = await harness.customerRepo.findOne({
        where: { id: customerId, tenant_id: tenantId },
      });
      expect(Number(customer?.points_balance)).toBe(0);
      const auditRows = await harness.auditRepo.count({
        where: { tenant_id: tenantId },
      });
      expect(auditRows).toBe(0);
    });

    it('reports ambiguous and none outcomes without writing', async () => {
      const ambiguousTenant = randomUUID();
      const ambiguousCustomer = randomUUID();
      await harness.setupTenant({
        tenantId: ambiguousTenant,
        activeProgramCount: 2,
        customers: [
          { customerId: ambiguousCustomer, txs: [{ units: 5, points: 5 }] },
        ],
      });
      const noneTenant = randomUUID();
      const noneCustomer = randomUUID();
      await harness.setupTenant({
        tenantId: noneTenant,
        activeProgramCount: 0,
        customers: [
          { customerId: noneCustomer, txs: [{ units: 5, points: 5 }] },
        ],
      });

      const ambiguousReport = await harness.service.previewBackfill(
        ambiguousTenant,
        200,
      );
      expect(ambiguousReport.dryRun).toBe(true);
      expect(ambiguousReport.unresolved).toEqual([
        { customerId: ambiguousCustomer, outcome: 'PROGRAM_UNRESOLVED' },
      ]);

      const noneReport = await harness.service.previewBackfill(noneTenant, 200);
      expect(noneReport.unresolved).toEqual([
        { customerId: noneCustomer, outcome: 'none' },
      ]);

      const ambiguousNullRows = await countNullProgramRows(ambiguousTenant);
      expect(ambiguousNullRows).toBe(1);
      const noneNullRows = await countNullProgramRows(noneTenant);
      expect(noneNullRows).toBe(1);
    });

    it('exposes per-customer unassigned row counts in the report', async () => {
      // Two customers: one with 3 NULL rows, one with 1. The operator needs
      // the per-customer impact before committing, not just the aggregate.
      const tenantId = randomUUID();
      const heavyCustomer = randomUUID();
      const lightCustomer = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [
          {
            customerId: heavyCustomer,
            txs: [
              { units: 10, points: 10 },
              { units: 20, points: 20 },
              { units: 30, points: 30 },
            ],
          },
          { customerId: lightCustomer, txs: [{ units: 5, points: 5 }] },
        ],
      });

      const report = await harness.service.previewBackfill(tenantId, 200);

      // The scan orders by customer_id ASC; UUIDs are random, so derive the
      // expected order from the IDs themselves.
      const expectedOrder = [heavyCustomer, lightCustomer].sort();
      expect(report.customers).toEqual([
        {
          customerId: expectedOrder[0],
          unassignedRowCount: expectedOrder[0] === heavyCustomer ? 3 : 1,
        },
        {
          customerId: expectedOrder[1],
          unassignedRowCount: expectedOrder[1] === heavyCustomer ? 3 : 1,
        },
      ]);
      // Entries stay aligned with the scan bound and the aggregate.
      expect(report.customersScanned).toBe(report.customers.length);
      const totalRows = report.customers.reduce(
        (sum, entry) => sum + entry.unassignedRowCount,
        0,
      );
      expect(totalRows).toBe(4);
      expect(await countNullProgramRows(tenantId)).toBe(4);
    });

    it('commitBackfill also reports the scanned customers with their counts', async () => {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      await harness.setupTenant({
        tenantId,
        activeProgramCount: 1,
        customers: [
          {
            customerId,
            txs: [
              { units: 10, points: 10 },
              { units: 15, points: 15 },
            ],
          },
        ],
      });

      const report = await harness.service.commitBackfill(
        tenantId,
        200,
        actorUserId,
      );

      expect(report.customers).toEqual([{ customerId, unassignedRowCount: 2 }]);
      expect(report.transactionsAttributed).toBe(2);
    });
  });
});
