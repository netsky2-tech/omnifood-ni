import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SalesReportsService } from './sales-reports.service';
import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import {
  Product,
  ProductInventoryPolicy,
  ProductType,
} from '../../inventory/entities/product.entity';
import { ProductInventoryMappingVersion } from '../../inventory/entities/product-inventory-mapping-version.entity';
import { CatalogValue } from '../../catalog/entities/catalog-value.entity';

interface MockRepos {
  products: Product[];
  catalogValues: CatalogValue[];
  mappings: ProductInventoryMappingVersion[];
  invoices: Invoice[];
  lastSaleRows: Array<{ productId: string; lastSoldAt: Date | string | null }>;
}

describe('SalesReportsService.getLowRotationReport (#1028)', () => {
  const tenantId = 'tenant-low-rot-1';

  const makeService = (repos: MockRepos) => {
    const queryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue(repos.lastSaleRows),
    };

    const manager = {
      query: jest.fn().mockResolvedValue([]),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Product) {
          return {
            find: jest
              .fn()
              .mockImplementation(
                (opts?: { where?: { category_code?: string } }) => {
                  const cat = opts?.where?.category_code;
                  return Promise.resolve(
                    repos.products.filter(
                      (p) =>
                        p.tenant_id === tenantId &&
                        p.is_active &&
                        (!cat || p.category_code === cat),
                    ),
                  );
                },
              ),
          };
        }
        if (entity === CatalogValue) {
          return {
            find: jest.fn().mockResolvedValue(repos.catalogValues),
          };
        }
        if (entity === ProductInventoryMappingVersion) {
          return {
            find: jest.fn().mockResolvedValue(repos.mappings),
          };
        }
        if (entity === Invoice) {
          return {
            find: jest
              .fn()
              .mockResolvedValue(
                repos.invoices.filter((inv) => !inv.isCanceled),
              ),
          };
        }
        return { find: jest.fn().mockResolvedValue([]) };
      }),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    const dataSource = {
      transaction: jest.fn(
        async (cb: (m: typeof manager) => Promise<unknown>) => cb(manager),
      ),
    } as unknown as DataSource;

    const emptyRepo = { find: jest.fn() };
    const service = new SalesReportsService(
      emptyRepo as never,
      emptyRepo as never,
      emptyRepo as never,
      emptyRepo as never,
      dataSource,
    );

    return { service, manager };
  };

  it('separates zero-sales and low-rotation active products, excludes inactive, and avoids fabricated zeros', async () => {
    const pZeroDirectWithHistory = {
      id: 'prod-1',
      tenant_id: tenantId,
      name: 'Café Molido 500g',
      uom: 'BOLSA',
      product_type: ProductType.SIMPLE,
      inventory_policy: ProductInventoryPolicy.DIRECT_STOCK,
      category_code: 'CAFE',
      sellPrice: 280,
      is_active: true,
    } as Product;

    const pZeroNeverSold = {
      id: 'prod-2',
      tenant_id: tenantId,
      name: 'Taza Cerámica Edición Especial',
      uom: 'UNIDAD',
      product_type: ProductType.SIMPLE,
      inventory_policy: ProductInventoryPolicy.DIRECT_STOCK,
      category_code: 'MERCH',
      sellPrice: 350,
      is_active: true,
    } as Product;

    const pZeroPreparedNotTracked = {
      id: 'prod-3',
      tenant_id: tenantId,
      name: 'Smoothie Mango',
      uom: 'VASO',
      product_type: ProductType.PREPARED,
      inventory_policy: ProductInventoryPolicy.NOT_TRACKED,
      category_code: 'BEBIDAS',
      sellPrice: 110,
      is_active: true,
    } as Product;

    const pLow1 = {
      id: 'prod-4',
      tenant_id: tenantId,
      name: 'Croissant Almendras',
      uom: 'UNIDAD',
      product_type: ProductType.PREPARED,
      inventory_policy: ProductInventoryPolicy.NOT_TRACKED,
      category_code: 'PAN',
      sellPrice: 95,
      is_active: true,
    } as Product;

    const pLow2 = {
      id: 'prod-5',
      tenant_id: tenantId,
      name: 'Americano Grande',
      uom: 'VASO',
      product_type: ProductType.PREPARED,
      inventory_policy: ProductInventoryPolicy.NOT_TRACKED,
      category_code: 'CAFE',
      sellPrice: 80,
      is_active: true,
    } as Product;

    const pInactive = {
      id: 'prod-inactive',
      tenant_id: tenantId,
      name: 'Descontinuado',
      uom: 'UNIDAD',
      product_type: ProductType.SIMPLE,
      inventory_policy: ProductInventoryPolicy.NOT_TRACKED,
      category_code: 'CAFE',
      sellPrice: 50,
      is_active: false,
    } as Product;

    const mappings = [
      {
        tenant_id: tenantId,
        product_id: 'prod-1',
        insumo_id: 'ins-1',
        superseded_at: null,
        insumo: { tenant_id: tenantId, stock: 10, averageCost: 120 },
      },
      {
        tenant_id: tenantId,
        product_id: 'prod-2',
        insumo_id: 'ins-2',
        superseded_at: null,
        insumo: { tenant_id: tenantId, stock: 4, averageCost: 150 },
      },
    ] as unknown as ProductInventoryMappingVersion[];

    const catalogValues = [
      { code: 'CAFE', name: 'Café' },
      { code: 'MERCH', name: 'Mercancía' },
    ] as CatalogValue[];

    const validInvoice = {
      id: 'inv-1',
      tenant_id: tenantId,
      isCanceled: false,
      subtotal: 495,
      total: 495,
      items: [
        { productId: 'prod-4', quantity: 1, total: 95, taxAmount: 0 },
        { productId: 'prod-5', quantity: 5, total: 400, taxAmount: 0 },
      ] as InvoiceItem[],
    } as Invoice;

    const canceledInvoice = {
      id: 'inv-canceled',
      tenant_id: tenantId,
      isCanceled: true,
      subtotal: 280,
      total: 280,
      items: [
        { productId: 'prod-1', quantity: 1, total: 280, taxAmount: 0 },
      ] as InvoiceItem[],
    } as Invoice;

    const { service } = makeService({
      products: [
        pZeroDirectWithHistory,
        pZeroNeverSold,
        pZeroPreparedNotTracked,
        pLow1,
        pLow2,
        pInactive,
      ],
      catalogValues,
      mappings,
      invoices: [validInvoice, canceledInvoice],
      lastSaleRows: [
        {
          productId: 'prod-1',
          lastSoldAt: new Date('2026-10-01T15:00:00.000Z'),
        },
        {
          productId: 'prod-4',
          lastSoldAt: new Date('2026-12-05T15:00:00.000Z'),
        },
        {
          productId: 'prod-5',
          lastSoldAt: new Date('2026-12-06T15:00:00.000Z'),
        },
      ],
    });

    const report = await service.getLowRotationReport(tenantId, {
      startDate: '2026-11-11',
      endDate: '2026-12-10',
      limit: 1,
    });

    expect(report.startDate).toBe('2026-11-11');
    expect(report.endDate).toBe('2026-12-10');
    expect(report.periodDays).toBe(30);
    expect(report.summary).toEqual({
      totalActiveProducts: 5,
      zeroSalesCount: 3,
      withSalesCount: 2,
      zeroSalesWithStockCount: 2,
      zeroSalesImmobilizedCapitalNio: 1800,
      trackedDirectStockCount: 2,
    });

    // Sorted by immobilizedCapitalNio DESC: prod-1 (1200) -> prod-2 (600) -> prod-3 (null)
    expect(report.zeroSalesProducts.map((p) => p.productId)).toEqual([
      'prod-1',
      'prod-2',
      'prod-3',
    ]);
    expect(report.zeroSalesProducts[0]).toMatchObject({
      productId: 'prod-1',
      categoryLabel: 'Café',
      unitsSold: 0,
      tracksDirectStock: true,
      currentStock: 10,
      unitCostNio: 120,
      immobilizedCapitalNio: 1200,
      rotationStatus: 'ZERO_SALES',
    });
    expect(
      report.zeroSalesProducts[0].daysSinceLastSale,
    ).toBeGreaterThanOrEqual(60);

    // Never sold => null lastSoldAt & null daysSinceLastSale (never 0)
    expect(report.zeroSalesProducts[1].lastSoldAt).toBeNull();
    expect(report.zeroSalesProducts[1].daysSinceLastSale).toBeNull();

    // NOT_TRACKED => null stock/cost/capital (never 0)
    expect(report.zeroSalesProducts[2]).toMatchObject({
      tracksDirectStock: false,
      currentStock: null,
      unitCostNio: null,
      immobilizedCapitalNio: null,
    });

    // Low rotation sorted ASC by unitsSold and capped by limit=1
    expect(report.lowRotationProducts).toHaveLength(1);
    expect(report.lowRotationProducts[0]).toMatchObject({
      productId: 'prod-4',
      unitsSold: 1,
      netRevenueNio: 95,
      rotationStatus: 'LOW_ROTATION',
    });
  });

  it('defaults to last 30 days when no dates are provided and rejects inverted range', async () => {
    const { service } = makeService({
      products: [],
      catalogValues: [],
      mappings: [],
      invoices: [],
      lastSaleRows: [],
    });

    const defaultReport = await service.getLowRotationReport(tenantId);
    expect(defaultReport.periodDays).toBe(30);
    expect(defaultReport.zeroSalesProducts).toEqual([]);
    expect(defaultReport.lowRotationProducts).toEqual([]);

    await expect(
      service.getLowRotationReport(tenantId, {
        startDate: '2026-12-10',
        endDate: '2026-11-01',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
