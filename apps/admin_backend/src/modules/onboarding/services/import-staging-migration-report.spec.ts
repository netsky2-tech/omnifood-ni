import { DataSource } from 'typeorm';
import { ImportStagingService } from './import-staging.service';
import {
  ImportStaging,
  ImportStagingStatus,
} from '../entities/import-staging.entity';
import { Product } from '../../inventory/entities/product.entity';
import {
  ProductImportSession,
  ProductImportSessionStatus,
} from '../entities/product-import-session.entity';
import { CanonicalCsvParserService } from './canonical-csv-parser.service';

describe('ImportStagingService Migration Report & Dry-Run (#1039)', () => {
  const tenantId = 'tenant-mig-1';
  const sessionToken = '11111111-1111-4111-8111-111111111111';

  const makeStagedRows = (): ImportStaging[] =>
    [
      {
        id: 'r1',
        tenant_id: tenantId,
        token_sesion_importacion: sessionToken,
        row_ordinal: 1,
        raw_nombre: 'Café Americano',
        raw_sku: 'CAF-01',
        raw_precio_venta: '85',
        raw_costo_insumo: '25',
        raw_categoria: 'Bebidas',
        raw_stock_inicial: '0',
        parsed_nombre: 'Café Americano',
        parsed_sku: 'CAF-01',
        parsed_precio_venta: 85,
        parsed_categoria: 'Bebidas',
        parsed_uom: 'VASO',
        estado_fila: ImportStagingStatus.VALIDO,
      },
      {
        id: 'r2',
        tenant_id: tenantId,
        token_sesion_importacion: sessionToken,
        row_ordinal: 2,
        raw_nombre: 'Galleta Sin Costo',
        raw_sku: 'GAL-01',
        raw_precio_venta: '40',
        raw_costo_insumo: '',
        raw_categoria: '',
        raw_stock_inicial: '15',
        parsed_nombre: 'Galleta Sin Costo',
        parsed_sku: 'GAL-01',
        parsed_precio_venta: 40,
        parsed_categoria: null,
        parsed_uom: 'UNIDAD',
        estado_fila: ImportStagingStatus.VALIDO,
      },
      {
        id: 'r3',
        tenant_id: tenantId,
        token_sesion_importacion: sessionToken,
        row_ordinal: 3,
        raw_nombre: 'Café Americano',
        raw_sku: 'CAF-01',
        raw_precio_venta: '90',
        raw_costo_insumo: '25',
        raw_categoria: 'Bebidas',
        raw_stock_inicial: null,
        parsed_nombre: 'Café Americano',
        parsed_sku: 'CAF-01',
        parsed_precio_venta: 90,
        parsed_categoria: 'Bebidas',
        parsed_uom: 'VASO',
        matched_by: 'NORMALIZED_NAME',
        target_product_id: 'existing-prod-1',
        estado_fila: ImportStagingStatus.VALIDO,
      },
      {
        id: 'r4',
        tenant_id: tenantId,
        token_sesion_importacion: sessionToken,
        row_ordinal: 4,
        raw_nombre: 'Producto Inválido',
        raw_sku: 'ERR-01',
        raw_precio_venta: '-10',
        estado_fila: ImportStagingStatus.ERROR,
        mensaje_error_detalle: 'El precio de venta debe ser mayor o igual a 0',
      },
    ] as ImportStaging[];

  const createService = (
    stagedRows: ImportStaging[],
    existingProducts: Product[],
    sessionStatus = ProductImportSessionStatus.READY,
  ) => {
    const saveMock = jest.fn(
      async (_entity: unknown, payload: unknown) => payload,
    );
    const createMock = jest.fn((_entity: unknown, payload: unknown) => payload);

    const manager = {
      query: jest.fn().mockResolvedValue([]),
      find: jest.fn(async (entity: unknown) => {
        if (entity === ImportStaging) return stagedRows;
        if (entity === Product) return existingProducts;
        return [];
      }),
      findOne: jest.fn(async (entity: unknown) => {
        if (entity === ProductImportSession) {
          return {
            id: sessionToken,
            tenant_id: tenantId,
            status: sessionStatus,
          };
        }
        return null;
      }),
      save: saveMock,
      create: createMock,
    };

    const dataSource = {
      transaction: jest.fn(
        async (cb: (m: typeof manager) => Promise<unknown>) => cb(manager),
      ),
    } as unknown as DataSource;

    const emptyRepo = { find: jest.fn(), findOne: jest.fn() };
    const service = new ImportStagingService(
      emptyRepo as never,
      emptyRepo as never,
      dataSource,
      emptyRepo as never,
      emptyRepo as never,
      new CanonicalCsvParserService(),
    );

    return { service, saveMock, manager };
  };

  it('runs dryRun=true without mutating DB and returns complete MigrationReport', async () => {
    const rows = makeStagedRows();
    const existing = [
      {
        id: 'existing-prod-1',
        name: 'Café Americano',
        sellPrice: 80,
        uom: 'VASO',
      } as Product,
    ];
    const { service, saveMock } = createService(rows, existing);

    const res = await service.commitImport(
      tenantId,
      {
        sessionToken,
        mode: 'VALID_ONLY',
        duplicateResolution: 'REPLACE',
        dryRun: true,
      },
      'owner@cafe.ni',
    );

    expect(saveMock).not.toHaveBeenCalled();
    expect(res.executionType).toBe('dry_run');
    expect(res.productsCreated).toBe(1);
    expect(res.productsUpdated).toBe(2);
    expect(res.totalCommitted).toBe(3);

    const report = res.migrationReport;
    expect(report.executionType).toBe('dry_run');
    expect(report.executedBy).toBe('owner@cafe.ni');
    expect(report.totalReceived).toBe(4);
    expect(report.totalImported).toBe(3);
    expect(report.totalRejected).toBe(1);
    expect(report.duplicatesDetectedCount).toBe(1);
    expect(report.itemsWithoutCostCount).toBe(1);
    expect(report.itemsWithoutCost[0].productName).toBe('Galleta Sin Costo');
    expect(report.itemsWithoutCategoryCount).toBe(1);
    expect(report.stockDiscrepanciesCount).toBe(1);
    expect(report.rowErrors[0]).toMatchObject({
      rowNumber: 4,
      field: 'precioVenta',
      rawNombre: 'Producto Inválido',
    });
  });

  it('commits valid rows and returns executionType=committed in getMigrationReport', async () => {
    const rows = makeStagedRows().map((r) =>
      r.estado_fila === ImportStagingStatus.VALIDO
        ? { ...r, estado_fila: ImportStagingStatus.COMMITTED }
        : r,
    );

    const { service } = createService(
      rows,
      [],
      ProductImportSessionStatus.PARTIALLY_COMMITTED,
    );

    const report = await service.getMigrationReport(
      tenantId,
      sessionToken,
      'manager@cafe.ni',
    );
    expect(report.executionType).toBe('committed');
    expect(report.executedBy).toBe('manager@cafe.ni');
    expect(report.totalImported).toBe(3);
    expect(report.totalRejected).toBe(1);
  });
});
