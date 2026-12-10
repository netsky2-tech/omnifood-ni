import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { Insumo } from '../entities/insumo.entity';
import { UomConversion } from '../entities/uom-conversion.entity';
import { InventoryReportsService } from './inventory-reports.service';

/**
 * Issue #1021 — Real PostgreSQL integration test for `getAlertsSummaryReport`
 * against a migration-built schema and a NOSUPERUSER NOBYPASSRLS runtime role.
 *
 * Verifies:
 * - Real SQL decimal columns (`stock`, `min_stock`, `parLevel`, `costo_promedio_nio`)
 *   and `insumos` RLS isolation across tenants.
 * - Registered CPP (`costo_promedio_nio > 0`) computes `unitCostNio`,
 *   `estimatedReplenishmentCostNio`, and `totalEstimatedReplenishmentCostNio`.
 * - Missing/zero CPP (`costo_promedio_nio = 0`) returns `null` (never `0`) and
 *   increments `itemsWithoutCostCount`.
 * - Inactive insumos and healthy insumos above `min_stock` are excluded.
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

describe('InventoryReportsService.getAlertsSummaryReport (Real PostgreSQL DB, migration-built schema)', () => {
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
    stock: number;
    minStock: number | null;
    parLevel: number | null;
    averageCostNio: number;
    isActive?: boolean;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, min_stock, "parLevel", costo_promedio_nio, is_active)
       VALUES ($1, $2, $3, 'kg', 'kg', $4, $5, $6, $7, $8)`,
      [
        id,
        input.tenantId,
        input.name,
        input.stock,
        input.minStock,
        input.parLevel,
        input.averageCostNio,
        input.isActive ?? true,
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
      entities: [Tenant, Insumo, UomConversion],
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

  it('computes estimated replenishment cost from real Postgres decimals, isolates tenants via RLS, and flags missing CPP as null', async () => {
    const tenantA = await seedTenant('Tenant A');
    const tenantB = await seedTenant('Tenant B');

    // Tenant A:
    // 1) Healthy -> excluded
    await seedInsumo({
      tenantId: tenantA,
      name: 'Arroz Sano',
      stock: 50,
      minStock: 10,
      parLevel: 60,
      averageCostNio: 100,
    });
    // 2) WARNING costed -> reorder = 20 - 4 = 16; est = 16 * 150.25 = 2404
    const coffeeId = await seedInsumo({
      tenantId: tenantA,
      name: 'Café Grano',
      stock: 4,
      minStock: 5,
      parLevel: 20,
      averageCostNio: 150.25,
    });
    // 3) CRITICAL costed -> reorder = 200 - 0 = 200; est = 200 * 2.5 = 500
    const cupsId = await seedInsumo({
      tenantId: tenantA,
      name: 'Vasos 8oz',
      stock: 0,
      minStock: 50,
      parLevel: 200,
      averageCostNio: 2.5,
    });
    // 4) NEGATIVE_STOCK uncosted (costo_promedio_nio = 0) -> null costs, counted in itemsWithoutCostCount
    const milkId = await seedInsumo({
      tenantId: tenantA,
      name: 'Leche Sin Costo',
      stock: -2,
      minStock: 5,
      parLevel: 10,
      averageCostNio: 0,
    });
    // 5) Inactive -> excluded even with stock = 0
    await seedInsumo({
      tenantId: tenantA,
      name: 'Insumo Inactivo',
      stock: 0,
      minStock: 10,
      parLevel: 20,
      averageCostNio: 50,
      isActive: false,
    });

    // Tenant B: only 1 CRITICAL uncosted insumo -> consolidated total must be null (never 0)
    const tenantBInsumoId = await seedInsumo({
      tenantId: tenantB,
      name: 'Azúcar Tenant B',
      stock: 0,
      minStock: 5,
      parLevel: 10,
      averageCostNio: 0,
    });

    const reportA = await service.getAlertsSummaryReport(tenantA);
    expect(reportA.totalAlertsCount).toBe(3);
    expect(reportA.warningCount).toBe(1);
    expect(reportA.criticalCount).toBe(1);
    expect(reportA.negativeCount).toBe(1);
    expect(reportA.itemsWithoutCostCount).toBe(1);
    expect(reportA.totalEstimatedReplenishmentCostNio).toBe(2904);
    expect(reportA.alerts.some((a) => a.insumoId === tenantBInsumoId)).toBe(
      false,
    );

    const coffee = reportA.alerts.find((a) => a.insumoId === coffeeId);
    expect(coffee?.unitCostNio).toBe(150.25);
    expect(coffee?.estimatedReplenishmentCostNio).toBe(2404);

    const cups = reportA.alerts.find((a) => a.insumoId === cupsId);
    expect(cups?.unitCostNio).toBe(2.5);
    expect(cups?.estimatedReplenishmentCostNio).toBe(500);

    const milk = reportA.alerts.find((a) => a.insumoId === milkId);
    expect(milk?.unitCostNio).toBeNull();
    expect(milk?.estimatedReplenishmentCostNio).toBeNull();

    const reportB = await service.getAlertsSummaryReport(tenantB);
    expect(reportB.totalAlertsCount).toBe(1);
    expect(reportB.itemsWithoutCostCount).toBe(1);
    expect(reportB.totalEstimatedReplenishmentCostNio).toBeNull();
    expect(reportB.alerts[0].insumoId).toBe(tenantBInsumoId);
    expect(reportB.alerts[0].unitCostNio).toBeNull();
    expect(reportB.alerts[0].estimatedReplenishmentCostNio).toBeNull();
  });
});
