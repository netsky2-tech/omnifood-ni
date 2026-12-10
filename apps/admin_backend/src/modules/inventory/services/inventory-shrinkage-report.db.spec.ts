import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { Insumo } from '../entities/insumo.entity';
import {
  InventoryMovement,
  MovementType,
} from '../entities/inventory-movement.entity';
import { Shrinkage } from '../entities/shrinkage.entity';
import { UomConversion } from '../entities/uom-conversion.entity';
import { MERMA_REASONS } from '../merma-taxonomy';
import { InventoryReportsService } from './inventory-reports.service';

/**
 * Issue #1022 — Real PostgreSQL integration test for `getShrinkageSummaryReport`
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

describe('InventoryReportsService.getShrinkageSummaryReport (Real PostgreSQL DB, migration-built schema)', () => {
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
         (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, costo_promedio_nio, is_active)
       VALUES ($1, $2, $3, $4, $4, 50, 100, true)`,
      [id, input.tenantId, input.name, input.uom],
    );
    return id;
  };

  const seedShrinkageDoc = async (input: {
    id: string;
    tenantId: string;
    shrinkageType: string;
    observation?: string;
  }): Promise<void> => {
    await admin.query(
      `INSERT INTO shrinkages (id, tenant_id, shrinkage_type, observation)
       VALUES ($1, $2, $3, $4)`,
      [
        input.id,
        input.tenantId,
        input.shrinkageType,
        input.observation ?? 'Test shrinkage observation',
      ],
    );
  };

  const runningBalance = new Map<string, number>();

  const seedMovement = async (input: {
    tenantId: string;
    insumoId: string;
    type: MovementType;
    quantity: number;
    unitCostNio: number;
    totalCostNio: number;
    sourceDocumentId: string;
    occurredAt: string;
  }): Promise<void> => {
    const key = `${input.tenantId}:${input.insumoId}`;
    const stockBefore = runningBalance.get(key) ?? 0;
    const stockAfter = Number((stockBefore + input.quantity).toFixed(4));
    runningBalance.set(key, stockAfter);

    await admin.query(
      `INSERT INTO inventory_kardex
         (tenant_id, insumo_id, movement_type, quantity, stock_before, stock_after,
          unit_cost_nio, total_cost_nio, source_document_type, source_document_id, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SHRINKAGE', $9, $10)`,
      [
        input.tenantId,
        input.insumoId,
        input.type,
        input.quantity,
        stockBefore,
        stockAfter,
        input.unitCostNio,
        input.totalCostNio,
        input.sourceDocumentId,
        input.occurredAt,
      ],
    );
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
      entities: [Tenant, Insumo, UomConversion, InventoryMovement, Shrinkage],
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

  it('aggregates shrinkage by reason and insumo with RLS isolation, date filtering, BOM deduplication, and non-UUID safety', async () => {
    const tenantA = await seedTenant('Tenant A');
    const tenantB = await seedTenant('Tenant B');

    const quesoA = await seedInsumo({
      tenantId: tenantA,
      name: 'Queso Mozzarella',
      uom: 'kg',
    });
    const panA = await seedInsumo({
      tenantId: tenantA,
      name: 'Pan Brioche',
      uom: 'pz',
    });
    const carneB = await seedInsumo({
      tenantId: tenantB,
      name: 'Carne Tenant B',
      uom: 'kg',
    });

    const docVencidoA = randomUUID();
    const docBomCocinaA = randomUUID();
    const docOutOfRangeA = randomUUID();
    const docTenantB = randomUUID();

    await seedShrinkageDoc({
      id: docVencidoA,
      tenantId: tenantA,
      shrinkageType: MERMA_REASONS.VENCIDO,
    });
    await seedShrinkageDoc({
      id: docBomCocinaA,
      tenantId: tenantA,
      shrinkageType: MERMA_REASONS.DESECHO_COCINA,
    });
    await seedShrinkageDoc({
      id: docOutOfRangeA,
      tenantId: tenantA,
      shrinkageType: MERMA_REASONS.DETERIORO_BODEGA,
    });
    await seedShrinkageDoc({
      id: docTenantB,
      tenantId: tenantB,
      shrinkageType: MERMA_REASONS.VENCIDO,
    });

    // In-range VENCIDO on Queso (200 NIO)
    await seedMovement({
      tenantId: tenantA,
      insumoId: quesoA,
      type: MovementType.SHRINKAGE,
      quantity: -2,
      unitCostNio: 100,
      totalCostNio: 200,
      sourceDocumentId: docVencidoA,
      occurredAt: '2026-10-15T18:00:00Z',
    });

    // In-range BOM-exploded DESECHO_COCINA sharing docBomCocinaA (150 + 50 = 200 NIO, 1 event)
    await seedMovement({
      tenantId: tenantA,
      insumoId: quesoA,
      type: MovementType.SHRINKAGE,
      quantity: -1.5,
      unitCostNio: 100,
      totalCostNio: 150,
      sourceDocumentId: docBomCocinaA,
      occurredAt: '2026-10-16T18:00:00Z',
    });
    await seedMovement({
      tenantId: tenantA,
      insumoId: panA,
      type: MovementType.SHRINKAGE,
      quantity: -5,
      unitCostNio: 10,
      totalCostNio: 50,
      sourceDocumentId: docBomCocinaA,
      occurredAt: '2026-10-16T18:00:00Z',
    });

    // Legacy non-UUID source_document_id (must not trigger 22P02 invalid UUID error)
    await seedMovement({
      tenantId: tenantA,
      insumoId: panA,
      type: MovementType.SHRINKAGE,
      quantity: -10,
      unitCostNio: 10,
      totalCostNio: 100,
      sourceDocumentId: 'ROTO',
      occurredAt: '2026-10-17T18:00:00Z',
    });

    // Non-SHRINKAGE movement (SALE) must be excluded
    await seedMovement({
      tenantId: tenantA,
      insumoId: quesoA,
      type: MovementType.SALE,
      quantity: -5,
      unitCostNio: 100,
      totalCostNio: 500,
      sourceDocumentId: randomUUID(),
      occurredAt: '2026-10-17T18:00:00Z',
    });

    // Out-of-range movement must be excluded
    await seedMovement({
      tenantId: tenantA,
      insumoId: quesoA,
      type: MovementType.SHRINKAGE,
      quantity: -4,
      unitCostNio: 100,
      totalCostNio: 400,
      sourceDocumentId: docOutOfRangeA,
      occurredAt: '2026-09-15T18:00:00Z',
    });

    // Tenant B movement must be isolated by RLS
    await seedMovement({
      tenantId: tenantB,
      insumoId: carneB,
      type: MovementType.SHRINKAGE,
      quantity: -10,
      unitCostNio: 250,
      totalCostNio: 2500,
      sourceDocumentId: docTenantB,
      occurredAt: '2026-10-15T18:00:00Z',
    });

    const reportA = await service.getShrinkageSummaryReport(
      tenantA,
      '2026-10-01',
      '2026-10-31',
    );

    expect(reportA.totalEventsCount).toBe(3);
    expect(reportA.totalMovementsCount).toBe(4);
    expect(reportA.totalCostNio).toBe(500);

    expect(reportA.byReason).toEqual([
      {
        reason: MERMA_REASONS.VENCIDO,
        eventCount: 1,
        movementCount: 1,
        totalQuantity: 2,
        totalCostNio: 200,
        costPercentage: 40,
      },
      {
        reason: MERMA_REASONS.DESECHO_COCINA,
        eventCount: 1,
        movementCount: 2,
        totalQuantity: 6.5,
        totalCostNio: 200,
        costPercentage: 40,
      },
      {
        reason: MERMA_REASONS.DETERIORO_BODEGA,
        eventCount: 1,
        movementCount: 1,
        totalQuantity: 10,
        totalCostNio: 100,
        costPercentage: 20,
      },
    ]);

    expect(reportA.byInsumo).toEqual([
      {
        insumoId: quesoA,
        insumoName: 'Queso Mozzarella',
        consumptionUom: 'kg',
        eventCount: 2,
        totalQuantity: 3.5,
        totalCostNio: 350,
        costPercentage: 70,
        primaryReason: MERMA_REASONS.VENCIDO,
        reasonBreakdown: [
          { reason: MERMA_REASONS.VENCIDO, quantity: 2, costNio: 200 },
          { reason: MERMA_REASONS.DESECHO_COCINA, quantity: 1.5, costNio: 150 },
        ],
      },
      {
        insumoId: panA,
        insumoName: 'Pan Brioche',
        consumptionUom: 'pz',
        eventCount: 2,
        totalQuantity: 15,
        totalCostNio: 150,
        costPercentage: 30,
        primaryReason: MERMA_REASONS.DETERIORO_BODEGA,
        reasonBreakdown: [
          {
            reason: MERMA_REASONS.DETERIORO_BODEGA,
            quantity: 10,
            costNio: 100,
          },
          { reason: MERMA_REASONS.DESECHO_COCINA, quantity: 5, costNio: 50 },
        ],
      },
    ]);

    // Verify Tenant B sees only its own data
    const reportB = await service.getShrinkageSummaryReport(
      tenantB,
      '2026-10-01',
      '2026-10-31',
    );
    expect(reportB.totalCostNio).toBe(2500);
    expect(reportB.byInsumo).toHaveLength(1);
    expect(reportB.byInsumo[0]?.insumoId).toBe(carneB);
  });
});
