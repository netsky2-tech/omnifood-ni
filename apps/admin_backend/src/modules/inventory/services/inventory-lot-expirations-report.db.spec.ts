import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { Batch } from '../entities/batch.entity';
import { Insumo } from '../entities/insumo.entity';
import { UomConversion } from '../entities/uom-conversion.entity';
import { InventoryReportsService } from './inventory-reports.service';

/**
 * Issue #1026 — Real PostgreSQL integration test for `getLotExpirationAlertsReport`
 * against a migration-built schema and a NOSUPERUSER NOBYPASSRLS runtime role.
 */
const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const poolCleanupExtra = {
  extra: { max: 2, allowExitOnIdle: true },
} as const;

describe('InventoryReportsService.getLotExpirationAlertsReport (Real PostgreSQL DB, migration-built schema)', () => {
  jest.setTimeout(180000);

  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let service: InventoryReportsService;

  const seedTenant = async (label: string): Promise<string> => {
    const tenantId = randomUUID();
    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [
        tenantId,
        label,
        `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${tenantId.slice(0, 8)}`,
      ],
    );
    return tenantId;
  };

  const seedInsumo = async (input: {
    tenantId: string;
    name: string;
    uom: string;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, costo_promedio_nio, is_active, is_perishable)
       VALUES ($1, $2, $3, $4, $4, 20, 100, true, true)`,
      [id, input.tenantId, input.name, input.uom],
    );
    return id;
  };

  const seedBatch = async (input: {
    tenantId: string;
    insumoId: string;
    batchNumber: string;
    receivedDate: string;
    expirationDate: string;
    remainingStock: number;
    cost: number;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO batches
         (id, tenant_id, insumo_id, batch_number, received_date, expiration_date, remaining_stock, cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        input.tenantId,
        input.insumoId,
        input.batchNumber,
        input.receivedDate,
        input.expirationDate,
        input.remainingStock,
        input.cost,
      ],
    );
    return id;
  };

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();
    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      ...poolCleanupExtra,
      extra: {
        ...poolCleanupExtra.extra,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await admin.initialize();

    runtime = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      schema: fixture.schema,
      entities: [Tenant, Insumo, UomConversion, Batch],
      ...poolCleanupExtra,
    });
    await runtime.initialize();
    service = new InventoryReportsService(runtime);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('returns expired and expiring-soon lots with RLS isolation and excludes depleted or outside-window lots', async () => {
    const tenantA = await seedTenant('Tenant A');
    const tenantB = await seedTenant('Tenant B');

    const lecheA = await seedInsumo({
      tenantId: tenantA,
      name: 'Leche Entera',
      uom: 'lt',
    });
    const cremaA = await seedInsumo({
      tenantId: tenantA,
      name: 'Crema Dulce',
      uom: 'lt',
    });
    const quesoB = await seedInsumo({
      tenantId: tenantB,
      name: 'Queso B',
      uom: 'kg',
    });

    const expId = await seedBatch({
      tenantId: tenantA,
      insumoId: lecheA,
      batchNumber: 'LOT-EXP',
      receivedDate: '2026-11-01',
      expirationDate: '2026-12-06',
      remainingStock: 5,
      cost: 40,
    });
    const soonId = await seedBatch({
      tenantId: tenantA,
      insumoId: cremaA,
      batchNumber: 'LOT-SOON',
      receivedDate: '2026-11-25',
      expirationDate: '2026-12-20',
      remainingStock: 2.5,
      cost: 80,
    });
    // Depleted lot (must be excluded)
    await seedBatch({
      tenantId: tenantA,
      insumoId: lecheA,
      batchNumber: 'LOT-EMPTY',
      receivedDate: '2026-10-01',
      expirationDate: '2026-12-01',
      remainingStock: 0,
      cost: 40,
    });
    // Far-future lot (outside 15-day window)
    await seedBatch({
      tenantId: tenantA,
      insumoId: cremaA,
      batchNumber: 'LOT-HEALTHY',
      receivedDate: '2026-12-01',
      expirationDate: '2027-03-01',
      remainingStock: 10,
      cost: 80,
    });
    // Tenant B expired lot (must be isolated by RLS)
    const tenantBBatchId = await seedBatch({
      tenantId: tenantB,
      insumoId: quesoB,
      batchNumber: 'LOT-B',
      receivedDate: '2026-11-01',
      expirationDate: '2026-12-01',
      remainingStock: 8,
      cost: 150,
    });

    const reportA = await service.getLotExpirationAlertsReport(tenantA, {
      windowDays: 15,
      asOfDate: '2026-12-10',
    });

    expect(reportA.totalLotsCount).toBe(2);
    expect(reportA.expiredCount).toBe(1);
    expect(reportA.expiringSoonCount).toBe(1);
    expect(reportA.expiredValueNio).toBe(200);
    expect(reportA.expiringSoonValueNio).toBe(200);
    expect(reportA.lots.map((l) => l.batchId)).toEqual([expId, soonId]);
    expect(reportA.lots[0]?.daysRemaining).toBe(-4);
    expect(reportA.lots[1]?.daysRemaining).toBe(10);

    const reportB = await service.getLotExpirationAlertsReport(tenantB, {
      windowDays: 15,
      asOfDate: '2026-12-10',
    });
    expect(reportB.totalLotsCount).toBe(1);
    expect(reportB.lots[0]?.batchId).toBe(tenantBBatchId);
  });
});
