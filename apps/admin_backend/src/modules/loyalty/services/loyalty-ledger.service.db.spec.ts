import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import {
  LoyaltyLedgerService,
  AppendLoyaltyTxDto,
} from './loyalty-ledger.service';
import { CustomerPointTransaction } from '../../customers/entities/customer-point-transaction.entity';
import { CustomerLoyaltyAccountProjection } from '../entities/customer-loyalty-account-projection.entity';
import {
  LoyaltyProgram,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
} from '../entities/loyalty-program.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { RewardDefinition } from '../entities/reward-definition.entity';
import { CustomersService } from '../../customers/services/customers.service';

const postgresConnection = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? '5432'),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'omnifood',
};

const TENANT_ID = randomUUID();

async function createTestHarness() {
  // Schema comes from the real migration set (issue #955): no hand-copied
  // CREATE TABLE. The suite names the tables it depends on and the helper fails
  // in setup if a migration stops creating them.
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

  await bootstrap.query(
    `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3)`,
    [TENANT_ID, 'Test Tenant', 'test-tenant'],
  );

  await bootstrap.query(
    `INSERT INTO "${schema}".customers (id, tenant_id, name, points_balance) VALUES ($1, $2, $3, $4)`,
    [randomUUID(), TENANT_ID, 'Test Customer', 0],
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
      CustomerPointTransaction,
      CustomerLoyaltyAccountProjection,
      LoyaltyProgram,
      RewardDefinition,
      Customer,
      Tenant,
    ],
    synchronize: false,
  });
  await dataSource.initialize();

  const ledgerService = new LoyaltyLedgerService(
    dataSource.getRepository(CustomerPointTransaction),
    dataSource.getRepository(CustomerLoyaltyAccountProjection),
    dataSource,
  );

  // Batch 11a: the real backoffice adjust path is exercised so both balance
  // ingestion paths are proven to share one ledger-authoritative semantic.
  const customersService = new CustomersService(
    dataSource.getRepository(Customer),
    dataSource.getRepository(CustomerPointTransaction),
    dataSource,
  );

  return {
    ledgerService,
    customersService,
    txRepo: dataSource.getRepository(CustomerPointTransaction),
    projectionRepo: dataSource.getRepository(CustomerLoyaltyAccountProjection),
    programRepo: dataSource.getRepository(LoyaltyProgram),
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

describe('LoyaltyLedgerService (db)', () => {
  jest.setTimeout(180000);

  let harness: Awaited<ReturnType<typeof createTestHarness>>;
  let customerId: string;
  let programId: string;

  beforeAll(async () => {
    harness = await createTestHarness();

    const customer = await harness.customerRepo.findOne({
      where: { tenant_id: TENANT_ID },
    });
    customerId = customer.id;

    const program = await harness.programRepo.save(
      harness.programRepo.create({
        tenant_id: TENANT_ID,
        name: 'Puntos NIO',
        program_type: LoyaltyProgramType.SPEND_POINTS,
        status: LoyaltyProgramStatus.ACTIVE,
        earning_rule: { spendBlockNio: 10, pointsPerBlock: 1 },
        eligibility_rule: {},
        config_version: 1,
      }),
    );
    programId = program.id;
  });

  afterAll(async () => {
    await harness?.destroy();
  });

  describe('appendTransaction', () => {
    it('creates a loyalty transaction and updates projection', async () => {
      const dto: AppendLoyaltyTxDto = {
        tenantId: TENANT_ID,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-001',
        transactionType: 'EARN',
        units: 10,
        idempotencyKey: 'loyalty:earn:tenant-1:ticket-001:' + programId,
        origin: 'POS',
        occurredAt: new Date(),
      };

      const tx = await harness.ledgerService.appendTransaction(dto);

      expect(tx.id).toBeDefined();
      expect(tx.loyalty_program_id).toBe(programId);
      expect(tx.units).toBe(10);
      expect(tx.transaction_type).toBe('earn');
      expect(tx.idempotency_key).toBe(dto.idempotencyKey);
      expect(tx.legacy_imported).toBe(false);

      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: TENANT_ID,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(projection).toBeDefined();
      expect(projection.balance_units).toBe(10);
      expect(projection.projection_version).toBe(1);
    });

    it('accumulates units across multiple transactions', async () => {
      await harness.ledgerService.appendTransaction({
        tenantId: TENANT_ID,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-002',
        transactionType: 'EARN',
        units: 5,
        idempotencyKey: 'loyalty:earn:tenant-1:ticket-002:' + programId,
        origin: 'POS',
        occurredAt: new Date(),
      });

      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: TENANT_ID,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(projection.balance_units).toBe(15);
      expect(projection.projection_version).toBe(2);
    });

    it('is idempotent: same idempotency key returns existing transaction', async () => {
      const dto: AppendLoyaltyTxDto = {
        tenantId: TENANT_ID,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-003',
        transactionType: 'EARN',
        units: 8,
        idempotencyKey: 'loyalty:earn:tenant-1:ticket-003:' + programId,
        origin: 'POS',
        occurredAt: new Date(),
      };

      const first = await harness.ledgerService.appendTransaction(dto);
      const second = await harness.ledgerService.appendTransaction(dto);

      expect(second.id).toBe(first.id);
      expect(second.units).toBe(first.units);

      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: TENANT_ID,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(projection.balance_units).toBe(23);
    });

    it('duplicate insert does not alter balance or increment projection_version', async () => {
      const before = await harness.projectionRepo.findOne({
        where: {
          tenant_id: TENANT_ID,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      const dto: AppendLoyaltyTxDto = {
        tenantId: TENANT_ID,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-001',
        transactionType: 'EARN',
        units: 10,
        idempotencyKey: 'loyalty:earn:tenant-1:ticket-001:' + programId,
        origin: 'POS',
        occurredAt: new Date(),
      };
      const duplicate = await harness.ledgerService.appendTransaction(dto);
      expect(duplicate).toBeDefined();

      const after = await harness.projectionRepo.findOne({
        where: {
          tenant_id: TENANT_ID,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(after.balance_units).toBe(before.balance_units);
      expect(after.projection_version).toBe(before.projection_version);
    });

    it('same idempotencyKey + different payload throws ConflictException (AV-13 integrity conflict)', async () => {
      const conflictDto: AppendLoyaltyTxDto = {
        tenantId: TENANT_ID,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-001',
        transactionType: 'EARN',
        units: 999,
        idempotencyKey: 'loyalty:earn:tenant-1:ticket-001:' + programId,
        origin: 'POS',
        occurredAt: new Date(),
      };

      await expect(
        harness.ledgerService.appendTransaction(conflictDto),
      ).rejects.toThrow(/Integrity conflict/i);
    });

    it('handles negative units for REVERSAL', async () => {
      // The migrated schema requires a REVERSAL row to name the transaction it
      // reverses (ck_loyalty_tx_type_semantics).
      const original = await harness.txRepo.findOne({
        where: { tenant_id: TENANT_ID, ticket_id: 'ticket-001' },
      });
      expect(original).toBeDefined();

      await harness.ledgerService.appendTransaction({
        tenantId: TENANT_ID,
        customerId,
        loyaltyProgramId: programId,
        ticketId: 'ticket-004',
        transactionType: 'REVERSAL',
        units: -5,
        reversalOfTransactionId: original.id,
        idempotencyKey: 'loyalty:reversal:tenant-1:ticket-004:' + programId,
        origin: 'POS',
        occurredAt: new Date(),
      });

      const projection = await harness.projectionRepo.findOne({
        where: {
          tenant_id: TENANT_ID,
          customer_id: customerId,
          loyalty_program_id: programId,
        },
      });
      expect(projection.balance_units).toBe(18);
    });

    // The migrated schema rejects a program-less EARN by design
    // (ck_loyalty_tx_type_semantics, migration 1809650000000: an earn row needs
    // ticket_id AND loyalty_program_id). The ledger fails closed on the same
    // contract instead of letting the row reach the database.
    it('rejects a program-less EARN instead of writing a row the schema forbids', async () => {
      await expect(
        harness.ledgerService.appendTransaction({
          tenantId: TENANT_ID,
          customerId,
          loyaltyProgramId: undefined,
          ticketId: 'ticket-901',
          transactionType: 'EARN',
          units: 12,
          idempotencyKey: 'loyalty:sync:tenant-1:legacy-row-901',
          origin: 'POS',
          occurredAt: new Date(),
        }),
      ).rejects.toThrow(/LOYALTY_EARN_REQUIRES_PROGRAM/);

      const stored = await harness.txRepo.findOne({
        where: { idempotency_key: 'loyalty:sync:tenant-1:legacy-row-901' },
      });
      expect(stored).toBeNull();

      const projections = await harness.projectionRepo.find({
        where: { customer_id: customerId },
      });
      expect(projections).toHaveLength(1);
      expect(projections[0].loyalty_program_id).toBe(programId);
    });
  });

  describe('rebuildProjection', () => {
    it('recomputes projection from ledger SUM(units)', async () => {
      const projection = await harness.ledgerService.rebuildProjection(
        TENANT_ID,
        customerId,
        programId,
      );

      expect(projection.balance_units).toBe(18);
      expect(projection.projection_version).toBeGreaterThan(0);
    });
  });

  describe('customer balance writeback (Batch 11a: ledger-authoritative cloud balance)', () => {
    const balanceOf = async (id: string): Promise<number> => {
      const customer = await harness.customerRepo.findOne({ where: { id } });
      return Number(customer.points_balance);
    };

    const createCustomer = async (name: string): Promise<string> => {
      const customer = await harness.customerRepo.save(
        harness.customerRepo.create({
          tenant_id: TENANT_ID,
          name,
          points_balance: 0,
          is_active: true,
        }),
      );
      return customer.id;
    };

    it('writes customers.points_balance = SUM(points) after a POS-origin append', async () => {
      const id = await createCustomer('Balance Writeback Earn');

      await harness.ledgerService.appendTransaction({
        tenantId: TENANT_ID,
        customerId: id,
        loyaltyProgramId: programId,
        ticketId: 'ticket-b11a-1',
        transactionType: 'EARN',
        units: 10,
        idempotencyKey: `b11a:earn:1:${id}`,
        origin: 'POS',
        occurredAt: new Date(),
      });

      await expect(balanceOf(id)).resolves.toBe(10);
    });

    it('does not double-count the balance when the idempotency key repeats', async () => {
      const id = await createCustomer('Balance Writeback Duplicate');
      const dto = {
        tenantId: TENANT_ID,
        customerId: id,
        loyaltyProgramId: programId,
        ticketId: 'ticket-b11a-2',
        transactionType: 'EARN' as const,
        units: 10,
        idempotencyKey: `b11a:earn:2:${id}`,
        origin: 'POS',
        occurredAt: new Date(),
      };

      await harness.ledgerService.appendTransaction(dto);
      await expect(balanceOf(id)).resolves.toBe(10);

      await harness.ledgerService.appendTransaction(dto);
      await expect(balanceOf(id)).resolves.toBe(10);
    });

    it('accumulates a second different transaction into the same balance', async () => {
      const id = await createCustomer('Balance Writeback Accumulate');
      const base = {
        tenantId: TENANT_ID,
        customerId: id,
        loyaltyProgramId: programId,
        origin: 'POS',
        occurredAt: new Date(),
      };

      await harness.ledgerService.appendTransaction({
        ...base,
        ticketId: 'ticket-b11a-3a',
        transactionType: 'EARN',
        units: 10,
        idempotencyKey: `b11a:earn:3a:${id}`,
      });
      await harness.ledgerService.appendTransaction({
        ...base,
        ticketId: 'ticket-b11a-3b',
        transactionType: 'EARN',
        units: 5,
        idempotencyKey: `b11a:earn:3b:${id}`,
      });

      await expect(balanceOf(id)).resolves.toBe(15);
    });

    it('decreases the balance for negative units (REVERSAL)', async () => {
      const id = await createCustomer('Balance Writeback Reversal');
      const base = {
        tenantId: TENANT_ID,
        customerId: id,
        loyaltyProgramId: programId,
        origin: 'POS',
        occurredAt: new Date(),
      };

      const earn = await harness.ledgerService.appendTransaction({
        ...base,
        ticketId: 'ticket-b11a-4a',
        transactionType: 'EARN',
        units: 10,
        idempotencyKey: `b11a:earn:4a:${id}`,
      });
      await harness.ledgerService.appendTransaction({
        ...base,
        ticketId: 'ticket-b11a-4b',
        transactionType: 'REVERSAL',
        units: -4,
        reversalOfTransactionId: earn.id,
        idempotencyKey: `b11a:reversal:4b:${id}`,
      });

      await expect(balanceOf(id)).resolves.toBe(6);
    });

    it('keeps a cloud ADJUST and a POS append consistent on one SUM(points) semantic', async () => {
      const id = await createCustomer('Balance Writeback Coexistence');

      // Backoffice path: inserts the ADJUST ledger row and recomputes. The
      // migrated schema requires the acting user on every ADJUST row
      // (ck_loyalty_tx_v1_shape_residual), exactly as the controller sends it.
      const adjust = await harness.customersService.adjustPoints(
        TENANT_ID,
        id,
        { points_delta: -6, reason: 'Batch 11a cloud adjust' },
        randomUUID(),
      );
      await expect(balanceOf(id)).resolves.toBe(-6);
      expect(adjust.transaction.type).toBe('adjust');

      // POS path: appends through the idempotent ledger ingestion point.
      await harness.ledgerService.appendTransaction({
        tenantId: TENANT_ID,
        customerId: id,
        loyaltyProgramId: programId,
        ticketId: 'ticket-b11a-5',
        transactionType: 'EARN',
        units: 4,
        idempotencyKey: `b11a:earn:5:${id}`,
        origin: 'POS',
        occurredAt: new Date(),
      });

      await expect(balanceOf(id)).resolves.toBe(-2);
    });
  });

  // Durable schema contract (issue #955/T6, spec S6): the schema is built by
  // the real migration set, so the migration — not the entity's nullable
  // mapping — must keep creating this column. Deleting `customer_type` from
  // migration 1810200000000 makes the migrated schema lack it, and this guard
  // fails in-suite (the equivalent entity-side deletion is invisible to the
  // schema because the column is nullable and TypeORM omits it).
  describe('migration-built schema contract', () => {
    it('the migrated customers table carries customer_type (migration 1810200000000)', async () => {
      const columns = await harness.bootstrap.query<
        Array<{ column_name: string }>
      >(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = $1
            AND table_name = 'customers'
            AND column_name = 'customer_type'`,
        [harness.schema],
      );

      expect(columns).toHaveLength(1);
      expect(columns[0].column_name).toBe('customer_type');
    });
  });
});
