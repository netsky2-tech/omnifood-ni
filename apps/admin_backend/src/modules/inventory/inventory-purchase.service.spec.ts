import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../core/database/tenant-transaction';
import {
  CURRENCY,
  FX_RATE_RESOLVER,
  InventoryPurchaseService,
} from './inventory-purchase.service';
import { Batch } from './entities/batch.entity';
import { Insumo } from './entities/insumo.entity';
import {
  InventoryMovement,
  MovementType,
} from './entities/inventory-movement.entity';
import { Supplier } from './entities/supplier.entity';
import { PurchaseDocument } from './entities/purchase-document.entity';
import { CostCalculatorService } from './cost-calculator.service';

describe('InventoryPurchaseService', () => {
  let service: InventoryPurchaseService;
  let costCalculator: CostCalculatorService;
  const resolveBcnRateByDate = jest.fn();
  const transaction = jest.fn();
  const findOne = jest.fn();

  const manager = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
    query: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };

  const queryBuilder = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
  };

  const dataSource = {
    transaction,
    getRepository: jest.fn().mockReturnValue({ findOne }),
  };

  const perishableInsumo: Partial<Insumo> = {
    id: 'ins-1',
    tenant_id: 'tenant-A',
    stock: 10,
    averageCost: 50,
    existenciaActual: 10,
    is_perishable: true,
  };
  const supplier = {
    id: 'sup-1',
    tenant_id: 'tenant-A',
    name: 'Proveedor X',
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    manager.createQueryBuilder.mockReturnValue(queryBuilder);
    // #938: the lot requirement also asks how many batches the insumo already
    // has. Zero keeps every pre-existing case on its old path.
    manager.count.mockResolvedValue(0);
    transaction.mockImplementation(
      (
        a: string | ((entityManager: typeof manager) => unknown),
        b?: (entityManager: typeof manager) => unknown,
      ) => (typeof a === 'string' ? b(manager) : a(manager)),
    );
    findOne.mockResolvedValue(perishableInsumo);
    queryBuilder.getOne.mockResolvedValue({ ...perishableInsumo });
    queryBuilder.getMany.mockResolvedValue([]);
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) {
        return Promise.resolve(supplier);
      }

      if (entity === PurchaseDocument) {
        return Promise.resolve(null);
      }

      // Issue #512: previewPurchase now loads the insumo through the
      // tenant-bound transaction manager.
      if (entity === Insumo) {
        return Promise.resolve(perishableInsumo);
      }

      return Promise.resolve(null);
    });
    manager.create.mockImplementation(
      (_entity: unknown, payload: Record<string, unknown>) => payload,
    );
    manager.query.mockResolvedValue(undefined);
    manager.save.mockImplementation(
      (_entity: unknown, payload: Record<string, unknown>) => payload,
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryPurchaseService,
        CostCalculatorService,
        {
          provide: DataSource,
          useValue: dataSource,
        },
        {
          provide: FX_RATE_RESOLVER,
          useValue: { resolveBcnRateByDate },
        },
      ],
    }).compile();

    service = module.get<InventoryPurchaseService>(InventoryPurchaseService);
    costCalculator = module.get<CostCalculatorService>(CostCalculatorService);
  });

  it('uses the explicit USD document rate without resolver fallback', async () => {
    const preview = await service.previewPurchase({
      id: 'preview-doc-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-1',
      quantity: 10,
      unitCost: 2,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-01',
      entryTimestamp: '2026-01-01T08:00:00.000Z',
      bcnRate: 36.5,
    });

    expect(resolveBcnRateByDate).not.toHaveBeenCalled();
    expect(preview.bcnRate).toBe(36.5);
    expect(preview.unitCostNio).toBe(73);
    expect(preview.projectedCppNio).toBe(61.5);
    expect(preview.requiresBatchTracking).toBe(true);
  });

  it('delegates purchase CPP calculation to the official calculator API', async () => {
    const calculatePurchaseCpp = jest.spyOn(
      costCalculator,
      'calculatePurchaseCpp',
    );

    await service.previewPurchase({
      id: 'preview-doc-calculator-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-CALCULATOR-1',
      quantity: 3,
      unitCost: 20,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-02',
      entryTimestamp: '2026-01-10T08:00:00.000Z',
    });

    expect(calculatePurchaseCpp).toHaveBeenCalledWith({
      currentStock: 10,
      currentCppNio: 50,
      entryQuantity: 3,
      entryUnitCost: 20,
      currency: CURRENCY.NIO,
      bcnRateNio: 1,
    });
  });

  it('resolves the official USD rate by invoice date when official mode is requested', async () => {
    resolveBcnRateByDate.mockResolvedValue(36.7123);

    const preview = await service.previewPurchase({
      id: 'preview-doc-official-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-OFFICIAL-1',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-06',
      entryTimestamp: '2026-01-06T08:00:00.000Z',
      fxRateMode: 'official',
    });

    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-06');
    expect(preview.bcnRate).toBe(36.7123);
    expect(preview.bcnRateSource).toBe('Official BCN rate by invoice date');
    expect(preview.unitCostNio).toBe(367.123);
    expect(preview.projectedCppNio).toBe(102.8538);
  });

  it('normalizes full ISO invoice datetimes before official USD rate lookup', async () => {
    resolveBcnRateByDate.mockResolvedValue(36.8123);

    const preview = await service.previewPurchase({
      id: 'preview-doc-official-datetime-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-OFFICIAL-DATETIME-1',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-06T23:59:59.000Z',
      entryTimestamp: '2026-01-06T23:59:59.000Z',
      fxRateMode: 'official',
    });

    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-06');
    expect(preview.bcnRate).toBe(36.8123);
    expect(preview.bcnRateSource).toBe('Official BCN rate by invoice date');
  });

  it('uses the retroactive invoice date, not the capture timestamp, for official USD rates', async () => {
    resolveBcnRateByDate.mockResolvedValue(36.42);

    const preview = await service.previewPurchase({
      id: 'preview-doc-retroactive-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-RETROACTIVE-1',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-05',
      entryTimestamp: '2026-01-10T23:45:00.000Z',
      fxRateMode: 'official',
    });

    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-05');
    expect(resolveBcnRateByDate).not.toHaveBeenCalledWith('2026-01-10');
    expect(preview.bcnRate).toBe(36.42);
    expect(preview.unitCostNio).toBe(364.2);
  });

  it('keeps NIO purchases in NIO-only CPP input rounded to 4 decimals', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });
    findOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });

    const preview = await service.previewPurchase({
      id: 'preview-doc-2',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-2',
      quantity: 1,
      unitCost: 10.123456,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-02',
      entryTimestamp: '2026-01-02T08:00:00.000Z',
    });

    expect(resolveBcnRateByDate).not.toHaveBeenCalled();
    expect(preview.bcnRate).toBe(1);
    expect(preview.unitCostNio).toBe(10.1235);
  });

  // S4 (H1): the conversion factor was ignored, so a purchase measured the
  // purchase UOM as if it were the consumption UOM. 10 lb at C$100/lb is
  // 4.5360 kg at C$220.4586/kg, not 10 kg at C$100.
  it('converts the purchase quantity and unit cost by the insumo factor (H1)', async () => {
    const conversionInsumo = {
      ...perishableInsumo,
      purchaseUom: 'lb',
      consumptionUom: 'kg',
      conversionFactor: 0.4536,
      stock: 0,
      averageCost: 0,
      is_perishable: false,
    };
    manager.findOne.mockImplementation((entity: unknown) =>
      entity === Insumo
        ? Promise.resolve(conversionInsumo)
        : Promise.resolve(null),
    );

    const preview = await service.previewPurchase({
      id: 'preview-conv-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-CONV-1',
      quantity: 10,
      unitCost: 100,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-02',
      entryTimestamp: '2026-01-02T08:00:00.000Z',
    });

    expect(preview.projectedStock).toBe(4.536);
    expect(preview.unitCostNio).toBe(220.4586);
    expect(preview.projectedCppNio).toBe(220.4586);
    expect(preview.entryQuantityConsumption).toBe(4.536);
    // The purchase document stays an invoice record: NIO per INVOICE unit.
    expect(preview.invoiceUnitCostNio).toBe(100);
  });

  it('records the converted consumption quantity on the movement and the batch (H1)', async () => {
    const conversionInsumo = {
      ...perishableInsumo,
      purchaseUom: 'lb',
      consumptionUom: 'kg',
      conversionFactor: 0.4536,
      stock: 0,
      averageCost: 0,
      is_perishable: true,
    };
    queryBuilder.getOne.mockResolvedValue(conversionInsumo);
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) return Promise.resolve(supplier);
      if (entity === PurchaseDocument) return Promise.resolve(null);
      if (entity === Insumo) return Promise.resolve(conversionInsumo);
      return Promise.resolve(null);
    });

    await service.recordPurchase({
      id: 'purchase-conv-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-CONV-2',
      quantity: 10,
      unitCost: 100,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T08:00:00.000Z',
      lotCode: 'LOT-CONV',
      receivedDate: '2026-01-03',
      expirationDate: '2026-02-03',
    });

    expect(manager.save).toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({
        quantity: 4.536,
        unitCostNio: 220.4586,
      }),
    );
    expect(manager.save).toHaveBeenCalledWith(
      Batch,
      expect.objectContaining({
        batch_number: 'LOT-CONV',
        remaining_stock: 4.536,
        cost: 220.4586,
      }),
    );
    // The document keeps the invoice unit and its NIO cost per invoice unit.
    expect(manager.save).toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        quantity: 10,
        unit_cost: 100,
        unit_cost_nio: 100,
      }),
    );
  });

  // R9 (S11): the owner decided the purchase cost is loaded NET, guaranteed
  // by the system. An insumo with a declared IVA rate makes the declaration
  // mandatory: a gross cost is rejected, and so is a missing declaration
  // (fail closed — nobody loads gross silently).
  it('rejects a purchase cost declared WITH IVA on an insumo with a rate (R9)', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: 15,
    });
    findOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: 15,
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-iva-1',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-IVA-1',
        quantity: 10,
        unitCost: 115,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-02',
        entryTimestamp: '2026-01-02T08:00:00.000Z',
        costIncludesIva: true,
        messageLocale: 'es',
      }),
    ).rejects.toThrow(/costo NETO/i);
  });

  it('rejects an undeclared cost on an insumo with a rate (R9, fail closed)', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: 15,
    });
    findOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: 15,
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-iva-2',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-IVA-2',
        quantity: 10,
        unitCost: 100,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-02',
        entryTimestamp: '2026-01-02T08:00:00.000Z',
        messageLocale: 'es',
      }),
    ).rejects.toThrow(/Debe declarar/i);
  });

  it('accepts a declared NET cost on an insumo with a rate (R9)', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: 15,
    });
    findOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: 15,
    });

    const result = await service.recordPurchase({
      id: 'purchase-iva-3',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-IVA-3',
      quantity: 10,
      unitCost: 100,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-02',
      entryTimestamp: '2026-01-02T08:00:00.000Z',
      costIncludesIva: false,
    });

    // Net cost: previous 10 @ 50 plus entry 10 @ 100 => (500 + 1000) / 20.
    expect(result.preview.projectedCppNio).toBe(75);
  });

  it('accepts any cost on an insumo without a declared rate (R9)', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: null,
    });
    findOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
      ivaRatePct: null,
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-iva-4',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-IVA-4',
        quantity: 10,
        unitCost: 115,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-02',
        entryTimestamp: '2026-01-02T08:00:00.000Z',
      }),
    ).resolves.toBeDefined();
  });

  it('persists a batch for perishable purchases during posting', async () => {
    const result = await service.recordPurchase({
      id: 'purchase-doc-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-1001',
      quantity: 5,
      unitCost: 2,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T08:15:00.000Z',
      bcnRate: 36.5,
      lotCode: 'LOT-9',
      receivedDate: '2026-01-03',
      expirationDate: '2026-02-03',
    });

    expect(resolveBcnRateByDate).not.toHaveBeenCalled();

    const savedEntities = manager.save.mock.calls.map(
      ([entity]: [unknown, ...unknown[]]) => entity,
    );
    expect(savedEntities.indexOf(PurchaseDocument)).toBeLessThan(
      savedEntities.indexOf(InventoryMovement),
    );
    expect(manager.save).toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        id: 'purchase-doc-1',
        supplier_id: 'sup-1',
        invoice_number: 'INV-1001',
        fiscal_authorization_code: null,
        invoice_date: '2026-01-03',
        entry_date: '2026-01-03',
        entry_timestamp: new Date('2026-01-03T08:15:00.000Z'),
      }),
    );

    expect(manager.save).toHaveBeenCalledWith(
      Batch,
      expect.objectContaining({
        batch_number: 'LOT-9',
        received_date: '2026-01-03',
        expiration_date: '2026-02-03',
        remaining_stock: 5,
        cost: 73,
      }),
    );
    expect(manager.save).toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({
        type: MovementType.ENTRADA_COMPRA,
        sourceDocumentType: 'PURCHASE',
        sourceDocumentId: 'purchase-doc-1',
        unitCostNio: 73,
        averageCostAfterNio: 57.6667,
      }),
    );
    expect(result.purchaseDocument.id).toBe('purchase-doc-1');
  });

  it('automatically appends one ENTRADA_COMPRA Kardex line for the current single-detail purchase document', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });

    await service.recordPurchase({
      id: 'purchase-doc-kardex-entry-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-KARDEX-ENTRY-1',
      quantity: 3,
      unitCost: 20,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-08',
      entryTimestamp: '2026-01-08T08:15:00.000Z',
    });

    const inventoryMovementSaves = manager.save.mock.calls.filter(
      ([entity]: [unknown, ...unknown[]]) => entity === InventoryMovement,
    ) as Array<[unknown, Partial<InventoryMovement>]>;

    expect(inventoryMovementSaves).toHaveLength(1);
    const savedMovement = inventoryMovementSaves[0]?.[1];

    expect(savedMovement).toEqual(
      expect.objectContaining({
        tenant_id: 'tenant-A',
        insumoId: 'ins-1',
        type: MovementType.ENTRADA_COMPRA,
        quantity: 3,
        previousStock: 10,
        newStock: 13,
        unitCostNio: 20,
        totalCostNio: 60,
        sourceDocumentId: 'purchase-doc-kardex-entry-1',
        sourceDocumentType: 'PURCHASE',
      }),
    );
  });

  it('persists optional fiscal authorization code while keeping invoice and capture dates independent', async () => {
    resolveBcnRateByDate.mockResolvedValue(36.95);
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });

    await service.recordPurchase({
      id: 'purchase-doc-fiscal-identity-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-FISCAL-1001',
      fiscalAuthorizationCode: '  CAE-ABC-123  ',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-07',
      entryTimestamp: '2026-01-09T23:45:00.000Z',
      fxRateMode: 'official',
    });

    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-07');
    expect(manager.save).toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        fiscal_authorization_code: 'CAE-ABC-123',
        invoice_date: '2026-01-07',
        entry_date: '2026-01-09',
        entry_timestamp: new Date('2026-01-09T23:45:00.000Z'),
        bcn_rate: 36.95,
      }),
    );
  });

  it('persists the resolved official USD rate during purchase posting when official mode is requested', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });
    resolveBcnRateByDate.mockResolvedValue(36.95);

    await service.recordPurchase({
      id: 'purchase-doc-official-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-OFFICIAL-1001',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.USD,
      invoiceDate: '2026-01-07',
      entryTimestamp: '2026-01-07T08:15:00.000Z',
      fxRateMode: 'official',
    });

    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-07');
    expect(manager.save).toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        invoice_number: 'INV-OFFICIAL-1001',
        bcn_rate: 36.95,
        unit_cost_nio: 369.5,
        projected_cpp_nio: 103.25,
      }),
    );
  });

  it('binds the tenant RLS context before reading or saving purchase documents', async () => {
    await service.recordPurchase({
      id: 'purchase-doc-rls-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-RLS-1',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T08:15:00.000Z',
      lotCode: 'LOT-9',
      receivedDate: '2026-01-03',
      expirationDate: '2026-02-03',
    });

    expect(manager.query).toHaveBeenCalledWith(
      "SELECT set_config('app.tenant_id', $1, true)",
      ['tenant-A'],
    );
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      manager.findOne.mock.invocationCallOrder[0],
    );
  });

  it('keeps earlier purchase snapshots frozen when a later entry recalculates the current average cost', async () => {
    resolveBcnRateByDate.mockResolvedValue(1);

    const state = {
      stock: 10,
      averageCost: 50,
      existenciaActual: 10,
    };
    const movementSnapshots: Array<Record<string, unknown>> = [];

    queryBuilder.getOne.mockImplementation(() =>
      Promise.resolve({
        ...perishableInsumo,
        ...state,
        is_perishable: false,
      }),
    );
    manager.create.mockImplementation((_entity: unknown, payload: unknown) => {
      const created = payload as Record<string, unknown>;
      if (_entity === InventoryMovement) {
        movementSnapshots.push({ ...created });
      }
      return payload;
    });
    manager.save.mockImplementation((entity: unknown, payload: unknown) => {
      if (entity === Insumo) {
        const updated = payload as Partial<Insumo>;
        state.stock = Number(updated.stock);
        state.averageCost = Number(updated.averageCost);
        state.existenciaActual = Number(updated.existenciaActual);
      }

      return payload;
    });

    await service.recordPurchase({
      id: 'purchase-doc-2',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-1002',
      quantity: 2,
      unitCost: 40,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T09:00:00.000Z',
    });
    await service.recordPurchase({
      id: 'purchase-doc-3',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-1003',
      quantity: 4,
      unitCost: 30,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-04',
      entryTimestamp: '2026-01-04T09:00:00.000Z',
    });

    expect(movementSnapshots).toEqual([
      expect.objectContaining({
        unitCostNio: 40,
        averageCostAfterNio: 48.3333,
      }),
      expect.objectContaining({
        unitCostNio: 30,
        averageCostAfterNio: 43.75,
      }),
    ]);
  });

  it('rejects perishable purchases without batch metadata', async () => {
    await expect(
      service.recordPurchase({
        id: 'purchase-doc-4',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-1004',
        quantity: 5,
        unitCost: 20,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-03',
        entryTimestamp: '2026-01-03T10:00:00.000Z',
      }),
    ).rejects.toThrow(
      'Batch-managed purchases require lotCode, receivedDate, and expirationDate',
    );
  });

  // #938 (Bloque 4): the lot requirement is not `is_perishable` alone. The
  // outflow guard reads every batch row of the insumo, so an insumo that
  // already has lots is tracked by lot whatever its perishable flag says —
  // and a purchase that raised the aggregate without a lot left the two
  // balances apart, blocking the next sale with a batch error.
  it('requires lot metadata on a NON-perishable insumo that already has batches', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) return Promise.resolve(supplier);
      if (entity === PurchaseDocument) return Promise.resolve(null);
      if (entity === Insumo) {
        return Promise.resolve({ ...perishableInsumo, is_perishable: false });
      }
      return Promise.resolve(null);
    });
    manager.count.mockResolvedValue(1);

    const preview = await service.previewPurchase({
      id: 'preview-doc-938',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-938-PREVIEW',
      quantity: 5,
      unitCost: 20,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T10:00:00.000Z',
    });

    expect(preview.requiresBatchTracking).toBe(true);
  });

  it('does not require lot metadata on a NON-perishable insumo with no batches', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) return Promise.resolve(supplier);
      if (entity === PurchaseDocument) return Promise.resolve(null);
      if (entity === Insumo) {
        return Promise.resolve({ ...perishableInsumo, is_perishable: false });
      }
      return Promise.resolve(null);
    });
    manager.count.mockResolvedValue(0);

    const preview = await service.previewPurchase({
      id: 'preview-doc-938b',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-938-PREVIEW-2',
      quantity: 5,
      unitCost: 20,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T10:00:00.000Z',
    });

    expect(preview.requiresBatchTracking).toBe(false);
  });

  it('refuses a purchase without lot on a NON-perishable insumo that already has batches, without touching the aggregate', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });
    manager.count.mockResolvedValue(1);

    await expect(
      service.recordPurchase({
        id: 'purchase-doc-938',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-938-1',
        quantity: 5,
        unitCost: 20,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-03',
        entryTimestamp: '2026-01-03T10:00:00.000Z',
      }),
    ).rejects.toThrow(
      'This item is already tracked by lot: lotCode, receivedDate, and expirationDate are required so the batch balances do not fall behind the aggregate stock',
    );

    // The refusal has to land BEFORE the stock moves: a purchase document or
    // a movement saved here would BE the divergence this guard prevents.
    expect(manager.save).not.toHaveBeenCalledWith(
      PurchaseDocument,
      expect.anything(),
    );
    expect(manager.save).not.toHaveBeenCalledWith(
      InventoryMovement,
      expect.anything(),
    );
  });

  it('records the lot of a non-perishable insumo that already has batches', async () => {
    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      is_perishable: false,
    });
    manager.count.mockResolvedValue(1);

    await service.recordPurchase({
      id: 'purchase-doc-938b',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-938-2',
      quantity: 5,
      unitCost: 20,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T10:00:00.000Z',
      lotCode: 'LOT-938',
      receivedDate: '2026-01-03',
      expirationDate: '2026-06-03',
    });

    expect(manager.save).toHaveBeenCalledWith(
      Batch,
      expect.objectContaining({
        batch_number: 'LOT-938',
        remaining_stock: 5,
      }),
    );
  });

  it('rejects USD purchases without an explicit bcnRate', async () => {
    await expect(
      service.previewPurchase({
        id: 'preview-doc-3',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-PREVIEW-3',
        quantity: 5,
        unitCost: 2,
        currency: CURRENCY.USD,
        invoiceDate: '2026-01-03',
        entryTimestamp: '2026-01-03T08:00:00.000Z',
      }),
    ).rejects.toThrow('USD purchases require an explicit BCN exchange rate');
    expect(resolveBcnRateByDate).not.toHaveBeenCalled();
  });

  it('surfaces the official-rate error when official mode cannot resolve the invoice date', async () => {
    resolveBcnRateByDate.mockRejectedValueOnce(
      new Error('No official BCN FX rate found for invoiceDate 2026-01-08'),
    );

    await expect(
      service.previewPurchase({
        id: 'preview-doc-official-missing-1',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-PREVIEW-OFFICIAL-MISSING-1',
        quantity: 1,
        unitCost: 10,
        currency: CURRENCY.USD,
        invoiceDate: '2026-01-08',
        entryTimestamp: '2026-01-08T08:00:00.000Z',
        fxRateMode: 'official',
      }),
    ).rejects.toThrow(
      'No official BCN FX rate found for invoiceDate 2026-01-08',
    );
  });

  it('rejects whitespace-only invoice identifiers at the service boundary', async () => {
    await expect(
      service.recordPurchase({
        id: 'purchase-doc-whitespace-1',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: '   ',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
      }),
    ).rejects.toThrow('invoiceNumber is required');
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('rejects duplicate invoice numbers for the same tenant and supplier', async () => {
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) {
        return Promise.resolve(supplier);
      }

      if (entity === PurchaseDocument) {
        return Promise.resolve({
          id: 'purchase-doc-existing',
          tenant_id: 'tenant-A',
          supplier_id: 'sup-1',
          invoice_number: 'INV-1005',
        });
      }

      return Promise.resolve(null);
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-doc-5',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-1005',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
      }),
    ).rejects.toThrow(
      'Purchase invoice INV-1005 for insumo ins-1 is already registered for supplier sup-1',
    );
  });

  it('reports duplicate invoices in Spanish business copy naming the supplier by NAME (never the UUID) on the human manual path', async () => {
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) {
        return Promise.resolve(supplier);
      }

      if (entity === PurchaseDocument) {
        return Promise.resolve({
          id: 'purchase-doc-existing',
          tenant_id: 'tenant-A',
          supplier_id: 'sup-1',
          invoice_number: 'INV-1005',
          insumo_id: 'ins-1',
          document_type: 'PURCHASE',
        });
      }

      return Promise.resolve(null);
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-doc-5',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-1005',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
        messageLocale: 'es',
      }),
    ).rejects.toThrow(
      "Ya existe una compra registrada con la factura 'INV-1005' para el proveedor 'Proveedor X'",
    );
  });

  it('reports the unique-violation race loser in Spanish without a supplier identity clause on the human manual path', async () => {
    const duplicateInvoiceError = new QueryFailedError(
      'INSERT INTO inventory_purchase_documents ...',
      [],
      Object.assign(new Error('duplicate invoice'), { code: '23505' }),
    );

    manager.save.mockImplementation((entity: unknown, payload: unknown) => {
      if (entity === PurchaseDocument) {
        return Promise.reject(duplicateInvoiceError);
      }

      return Promise.resolve(payload);
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-doc-race-1',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-RACE-1',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
        lotCode: 'L-1',
        receivedDate: '2026-01-05',
        expirationDate: '2026-02-05',
        messageLocale: 'es',
      }),
    ).rejects.toThrow(
      "Ya existe una compra registrada con la factura 'INV-RACE-1'.",
    );
  });

  it('reports a missing supplier in Spanish business language without the raw UUID on the human manual path', async () => {
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === Supplier) {
        return Promise.resolve(null);
      }

      return Promise.resolve(null);
    });

    await expect(
      service.recordPurchase({
        id: 'purchase-doc-6',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-missing',
        invoiceNumber: 'INV-1006',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
        messageLocale: 'es',
      }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.recordPurchase({
        id: 'purchase-doc-6',
        tenantId: 'tenant-A',
        insumoId: 'ins-1',
        supplierId: 'sup-missing',
        invoiceNumber: 'INV-1006',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
        messageLocale: 'es',
      }),
    ).rejects.toThrow('El proveedor seleccionado no existe.');
  });

  it('reports a missing insumo in Spanish business language without the raw UUID on the human manual path', async () => {
    queryBuilder.getOne.mockResolvedValue(null);

    await expect(
      service.recordPurchase({
        id: 'purchase-doc-7',
        tenantId: 'tenant-A',
        insumoId: 'ins-missing',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-1007',
        quantity: 1,
        unitCost: 2,
        currency: CURRENCY.NIO,
        invoiceDate: '2026-01-05',
        entryTimestamp: '2026-01-05T10:00:00.000Z',
        messageLocale: 'es',
      }),
    ).rejects.toThrow('El insumo seleccionado no existe.');
  });

  it('corrects a purchase append-only with a compensating movement while leaving the original records intact', async () => {
    const originalDocument: Partial<PurchaseDocument> = {
      id: 'purchase-doc-original-1',
      tenant_id: 'tenant-A',
      insumo_id: 'ins-1',
      supplier_id: 'sup-1',
      invoice_number: 'INV-ORIGINAL-1',
      fiscal_authorization_code: 'CAE-001',
      invoice_date: '2026-01-03',
      entry_date: '2026-01-03',
      entry_timestamp: new Date('2026-01-03T08:15:00.000Z'),
      quantity: 5,
      unit_cost: 2,
      currency: CURRENCY.USD,
      bcn_rate: 36.5,
      unit_cost_nio: 73,
      projected_cpp_nio: 57.6667,
      lot_code: 'LOT-9',
      received_date: '2026-01-03',
      expiration_date: '2026-02-03',
    };
    const originalMovement: Partial<InventoryMovement> = {
      id: '9001',
      tenant_id: 'tenant-A',
      insumoId: 'ins-1',
      type: 'PURCHASE' as InventoryMovement['type'],
      quantity: 5,
      previousStock: 10,
      newStock: 15,
      averageCostAfterNio: 57.6667,
      unitCostNio: 73,
      totalCostNio: 365,
      sourceDocumentId: 'purchase-doc-original-1',
      sourceDocumentType: 'PURCHASE',
      compensationForKardexId: null,
    };
    const originalDocumentSnapshot = { ...originalDocument };
    const originalMovementSnapshot = { ...originalMovement };

    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      stock: 15,
      existenciaActual: 15,
      averageCost: 57.6667,
      is_perishable: false,
    });
    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === PurchaseDocument) {
        const where = (options as { where?: Record<string, unknown> })?.where;

        if (where?.id === 'purchase-doc-original-1') {
          return Promise.resolve(originalDocument);
        }

        if (
          where?.correction_for_purchase_document_id ===
          'purchase-doc-original-1'
        ) {
          return Promise.resolve(null);
        }
      }

      if (entity === InventoryMovement) {
        return Promise.resolve(originalMovement);
      }

      return Promise.resolve(null);
    });

    const result = await service.correctPurchase({
      tenantId: 'tenant-A',
      purchaseDocumentId: 'purchase-doc-original-1',
      reason: 'Wrong invoice entered',
    });

    expect(originalDocument).toEqual(originalDocumentSnapshot);
    expect(originalMovement).toEqual(originalMovementSnapshot);
    expect(manager.save).not.toHaveBeenCalledWith(
      PurchaseDocument,
      originalDocument,
    );
    expect(manager.save).not.toHaveBeenCalledWith(
      InventoryMovement,
      originalMovement,
    );
    const saveCalls = manager.save.mock.calls as Array<[unknown, unknown]>;
    const savedCorrectionDocument = saveCalls.find(
      ([entity]) => entity === PurchaseDocument,
    )?.[1] as Partial<PurchaseDocument> | undefined;

    expect(savedCorrectionDocument).toEqual(
      expect.objectContaining({
        tenant_id: 'tenant-A',
        document_type: 'PURCHASE_CORRECTION',
        correction_reason: 'Wrong invoice entered',
        correction_for_purchase_document_id: 'purchase-doc-original-1',
        quantity: -5,
      }),
    );
    expect(savedCorrectionDocument?.invoice_number).toContain(
      'INV-ORIGINAL-1#CORRECTION-',
    );
    expect(manager.save).toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({
        tenant_id: 'tenant-A',
        type: 'ADJUSTMENT',
        quantity: -5,
        previousStock: 15,
        newStock: 10,
        unitCostNio: 73,
        totalCostNio: -365,
        sourceDocumentId: savedCorrectionDocument?.id,
        sourceDocumentType: 'PURCHASE_CORRECTION',
        compensationForKardexId: '9001',
      }),
    );
    const savedCompensatingMovement = saveCalls.find(
      ([entity]) => entity === InventoryMovement,
    )?.[1] as Partial<InventoryMovement> & { reason?: string };
    expect(savedCompensatingMovement?.reason).toBeUndefined();
    expect(result.correctionDocument).toEqual(
      expect.objectContaining({
        document_type: 'PURCHASE_CORRECTION',
        correction_for_purchase_document_id: 'purchase-doc-original-1',
      }),
    );
  });

  it('keeps the correction document in INVOICE units and the movement in CONSUMPTION units (R10)', async () => {
    const originalDocument: Partial<PurchaseDocument> = {
      id: 'purchase-doc-units-1',
      tenant_id: 'tenant-A',
      insumo_id: 'ins-1',
      supplier_id: 'sup-1',
      invoice_number: 'INV-UNITS-1',
      fiscal_authorization_code: null,
      invoice_date: '2026-01-03',
      entry_date: '2026-01-03',
      entry_timestamp: new Date('2026-01-03T08:15:00.000Z'),
      // The invoice line is 10 lb …
      quantity: 10,
      unit_cost: 100,
      currency: CURRENCY.NIO,
      bcn_rate: 1,
      unit_cost_nio: 100,
      projected_cpp_nio: 220.4586,
      lot_code: 'LOT-UNITS',
      received_date: '2026-01-03',
      expiration_date: '2026-02-03',
    };
    const originalMovement: Partial<InventoryMovement> = {
      id: '9101',
      tenant_id: 'tenant-A',
      insumoId: 'ins-1',
      type: 'ENTRADA_COMPRA' as InventoryMovement['type'],
      // … but the valued movement is 4.5360 kg of consumption.
      quantity: 4.536,
      previousStock: 0,
      newStock: 4.536,
      averageCostAfterNio: 220.4586,
      unitCostNio: 220.4586,
      totalCostNio: 1000,
      sourceDocumentId: 'purchase-doc-units-1',
      sourceDocumentType: 'PURCHASE',
      compensationForKardexId: null,
    };

    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      stock: 4.536,
      existenciaActual: 4.536,
      averageCost: 220.4586,
      is_perishable: false,
    });
    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === PurchaseDocument) {
        const where = (options as { where?: Record<string, unknown> })?.where;
        if (where?.id === 'purchase-doc-units-1') {
          return Promise.resolve(originalDocument);
        }
        if (
          where?.correction_for_purchase_document_id === 'purchase-doc-units-1'
        ) {
          return Promise.resolve(null);
        }
      }
      if (entity === InventoryMovement) {
        return Promise.resolve(originalMovement);
      }
      return Promise.resolve(null);
    });

    await service.correctPurchase({
      tenantId: 'tenant-A',
      purchaseDocumentId: 'purchase-doc-units-1',
      reason: 'Wrong invoice entered',
    });

    const saveCalls = manager.save.mock.calls as Array<[unknown, unknown]>;
    const savedCorrectionDocument = saveCalls.find(
      ([entity]) => entity === PurchaseDocument,
    )?.[1] as Partial<PurchaseDocument> | undefined;
    const savedMovement = saveCalls.find(
      ([entity]) => entity === InventoryMovement,
    )?.[1] as Partial<InventoryMovement> | undefined;

    // The document stays an invoice record (-10 lb); the movement reverses the
    // valued stock (-4.5360 kg).
    expect(savedCorrectionDocument?.quantity).toBe(-10);
    expect(savedMovement?.quantity).toBe(-4.536);
  });

  it('deducts matching batch remaining_stock when correcting a lot-tracked purchase (P0-2)', async () => {
    const originalDocument: Partial<PurchaseDocument> = {
      id: 'purchase-doc-lot-1',
      tenant_id: 'tenant-A',
      insumo_id: 'ins-1',
      supplier_id: 'sup-1',
      invoice_number: 'INV-LOT-1',
      fiscal_authorization_code: null,
      invoice_date: '2026-01-03',
      entry_date: '2026-01-03',
      entry_timestamp: new Date('2026-01-03T08:15:00.000Z'),
      quantity: 10,
      unit_cost: 50,
      currency: CURRENCY.NIO,
      bcn_rate: 1,
      unit_cost_nio: 50,
      projected_cpp_nio: 50,
      lot_code: 'LOT-A',
      received_date: '2026-01-03',
      expiration_date: '2026-02-03',
    };
    const originalMovement: Partial<InventoryMovement> = {
      id: '9201',
      tenant_id: 'tenant-A',
      insumoId: 'ins-1',
      type: 'ENTRADA_COMPRA' as InventoryMovement['type'],
      quantity: 10,
      previousStock: 0,
      newStock: 10,
      averageCostAfterNio: 50,
      unitCostNio: 50,
      totalCostNio: 500,
      sourceDocumentId: 'purchase-doc-lot-1',
      sourceDocumentType: 'PURCHASE',
      compensationForKardexId: null,
    };
    const batch = {
      id: 'batch-a',
      tenant_id: 'tenant-A',
      insumo_id: 'ins-1',
      batch_number: 'LOT-A',
      received_date: '2026-01-03',
      expiration_date: '2026-02-03',
      remaining_stock: 6,
      cost: 50,
    };

    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      stock: 6,
      existenciaActual: 6,
      averageCost: 50,
      is_perishable: true,
    });
    queryBuilder.getMany.mockResolvedValue([batch]);
    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === PurchaseDocument) {
        const where = (options as { where?: Record<string, unknown> })?.where;
        if (where?.id === 'purchase-doc-lot-1') {
          return Promise.resolve(originalDocument);
        }
        if (
          where?.correction_for_purchase_document_id === 'purchase-doc-lot-1'
        ) {
          return Promise.resolve(null);
        }
      }
      if (entity === InventoryMovement) {
        return Promise.resolve(originalMovement);
      }
      return Promise.resolve(null);
    });

    await service.correctPurchase({
      tenantId: 'tenant-A',
      purchaseDocumentId: 'purchase-doc-lot-1',
      reason: 'Lot reversal check',
    });

    // Partially consumed batch (6 remaining vs 10 original) clamps at 0.
    expect(batch.remaining_stock).toBe(0);
    // Negative resulting stock keeps previous CPP instead of corrupting it (P0-3).
    expect(manager.save).toHaveBeenCalledWith(
      Insumo,
      expect.objectContaining({
        stock: -4,
        averageCost: 50,
      }),
    );
  });

  it('does not correct a purchase document outside the requested tenant scope', async () => {
    manager.findOne.mockImplementation((entity: unknown) => {
      if (entity === PurchaseDocument) {
        return Promise.resolve(null);
      }

      return Promise.resolve(null);
    });

    await expect(
      service.correctPurchase({
        tenantId: 'tenant-B',
        purchaseDocumentId: 'purchase-doc-original-1',
        reason: 'Wrong invoice entered',
      }),
    ).rejects.toThrow('Purchase document purchase-doc-original-1 not found');

    expect(manager.save).not.toHaveBeenCalled();
  });

  it('rejects an already corrected purchase without appending another correction document or movement', async () => {
    const originalDocument: Partial<PurchaseDocument> = {
      id: 'purchase-doc-original-1',
      tenant_id: 'tenant-A',
      insumo_id: 'ins-1',
      supplier_id: 'sup-1',
      invoice_number: 'INV-ORIGINAL-1',
    };
    const existingCorrection: Partial<PurchaseDocument> = {
      id: 'purchase-doc-correction-1',
      tenant_id: 'tenant-A',
      correction_for_purchase_document_id: 'purchase-doc-original-1',
    };

    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === PurchaseDocument) {
        const where = (options as { where?: Record<string, unknown> })?.where;

        if (where?.id === 'purchase-doc-original-1') {
          return Promise.resolve(originalDocument);
        }

        if (
          where?.correction_for_purchase_document_id ===
          'purchase-doc-original-1'
        ) {
          return Promise.resolve(existingCorrection);
        }
      }

      return Promise.resolve(null);
    });

    await expect(
      service.correctPurchase({
        tenantId: 'tenant-A',
        purchaseDocumentId: 'purchase-doc-original-1',
        reason: 'Wrong invoice entered',
      }),
    ).rejects.toThrow(
      'Purchase document purchase-doc-original-1 has already been corrected',
    );

    expect(manager.save).not.toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        document_type: 'PURCHASE_CORRECTION',
      }),
    );
    expect(manager.save).not.toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({
        sourceDocumentType: 'PURCHASE_CORRECTION',
      }),
    );
  });

  it('maps duplicate correction unique-index failures to ConflictException without appending another movement', async () => {
    const originalDocument: Partial<PurchaseDocument> = {
      id: 'purchase-doc-original-1',
      tenant_id: 'tenant-A',
      insumo_id: 'ins-1',
      supplier_id: 'sup-1',
      invoice_number: 'INV-ORIGINAL-1',
      fiscal_authorization_code: null,
      invoice_date: '2026-01-01',
      unit_cost: 73,
      currency: CURRENCY.NIO,
      bcn_rate: 1,
      unit_cost_nio: 73,
      lot_code: null,
      received_date: null,
      expiration_date: null,
    };
    const originalMovement: Partial<InventoryMovement> = {
      id: '9001',
      tenant_id: 'tenant-A',
      insumoId: 'ins-1',
      type: 'PURCHASE' as InventoryMovement['type'],
      quantity: 5,
      previousStock: 10,
      newStock: 15,
      averageCostAfterNio: 57.6667,
      unitCostNio: 73,
      totalCostNio: 365,
      sourceDocumentId: 'purchase-doc-original-1',
      sourceDocumentType: 'PURCHASE',
      compensationForKardexId: null,
    };
    const duplicateCorrectionError = new QueryFailedError(
      'INSERT INTO inventory_purchase_documents ...',
      [],
      Object.assign(new Error('duplicate correction'), {
        code: '23505',
        constraint:
          'idx_inventory_purchase_documents_one_correction_per_origin',
      }),
    );

    queryBuilder.getOne.mockResolvedValue({
      ...perishableInsumo,
      stock: 15,
      existenciaActual: 15,
      averageCost: 57.6667,
      is_perishable: false,
    });
    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === PurchaseDocument) {
        const where = (options as { where?: Record<string, unknown> })?.where;

        if (where?.id === 'purchase-doc-original-1') {
          return Promise.resolve(originalDocument);
        }

        if (
          where?.correction_for_purchase_document_id ===
          'purchase-doc-original-1'
        ) {
          return Promise.resolve(null);
        }
      }

      if (entity === InventoryMovement) {
        return Promise.resolve(originalMovement);
      }

      return Promise.resolve(null);
    });
    manager.save.mockImplementation((entity: unknown, payload: unknown) => {
      if (entity === PurchaseDocument) {
        return Promise.reject(duplicateCorrectionError);
      }

      return Promise.resolve(payload);
    });

    const promise = service.correctPurchase({
      tenantId: 'tenant-A',
      purchaseDocumentId: 'purchase-doc-original-1',
      reason: 'Wrong invoice entered',
    });

    await expect(promise).rejects.toThrow(ConflictException);
    await expect(promise).rejects.toMatchObject({
      response: {
        message:
          'Purchase document purchase-doc-original-1 has already been corrected',
      },
      status: 409,
    });
    expect(manager.save).toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        document_type: 'PURCHASE_CORRECTION',
      }),
    );
    expect(manager.save).not.toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({
        sourceDocumentType: 'PURCHASE_CORRECTION',
      }),
    );
  });

  it('rejects a blank tenant id (Unit 0b-3) before any transaction and issues no set_config SQL', async () => {
    for (const blankTenantId of ['', '   ']) {
      await expect(
        service.recordPurchase({
          id: 'purchase-doc-blank-tenant',
          tenantId: blankTenantId,
          insumoId: 'ins-1',
          supplierId: 'sup-1',
          invoiceNumber: 'INV-BLANK-1',
          quantity: 2,
          unitCost: 10,
          currency: CURRENCY.NIO,
          invoiceDate: '2026-01-03',
          entryTimestamp: '2026-01-03T08:15:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.correctPurchase({
          tenantId: blankTenantId,
          purchaseDocumentId: 'purchase-doc-original-1',
          reason: 'blank tenant',
        }),
      ).rejects.toThrow(BadRequestException);

      // Absence of SQL, not just the rejection: a blank tenant id must
      // never reach set_config on the transaction manager.
      expect(manager.query).not.toHaveBeenCalled();
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('binds the tenant context on the manager before the preview insumos read (issue #512)', async () => {
    await service.previewPurchase({
      id: 'preview-doc-1',
      tenantId: 'tenant-A',
      insumoId: 'ins-1',
      supplierId: 'sup-1',
      invoiceNumber: 'INV-PREVIEW-1',
      quantity: 2,
      unitCost: 10,
      currency: CURRENCY.NIO,
      invoiceDate: '2026-01-03',
      entryTimestamp: '2026-01-03T08:15:00.000Z',
    });

    expect(manager.query).toHaveBeenCalledWith(TENANT_CONTEXT_SET_CONFIG_SQL, [
      'tenant-A',
    ]);
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      manager.findOne.mock.invocationCallOrder[0],
    );
    // The pooled getRepository path must not be used for insumo reads.
    expect(dataSource.getRepository).not.toHaveBeenCalled();
  });
  describe('listPurchases (owner dashboard history read)', () => {
    const listQueryBuilder = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn(),
    };

    beforeEach(() => {
      listQueryBuilder.getMany.mockResolvedValue([
        { id: 'doc-1', tenant_id: 'tenant-A', invoice_date: '2026-01-05' },
      ]);
      // listPurchases builds its own query builder on the bound manager.
      manager.createQueryBuilder.mockImplementation((entity: unknown) => {
        if (entity === PurchaseDocument) return listQueryBuilder;
        return queryBuilder;
      });
    });

    it('runs the history read inside a tenant-bound transaction with the tenant predicate', async () => {
      const result = await service.listPurchases({ tenantId: 'tenant-A' });

      expect(result).toHaveLength(1);
      expect(manager.query).toHaveBeenCalledWith(
        TENANT_CONTEXT_SET_CONFIG_SQL,
        ['tenant-A'],
      );
      // Tenant predicate is declared on the query builder before any filter.
      expect(listQueryBuilder.where).toHaveBeenCalledWith(
        'doc.tenant_id = :tenantId',
        { tenantId: 'tenant-A' },
      );
      // Newest-first ordering for the office view.
      expect(listQueryBuilder.orderBy).toHaveBeenCalledWith(
        'doc.invoice_date',
        'DESC',
      );
      // Default limit and joined denormalized relations for direct render.
      expect(listQueryBuilder.take).toHaveBeenCalledWith(100);
      expect(listQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'doc.insumo',
        'insumo',
      );
      expect(listQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'doc.supplier',
        'supplier',
      );
      // The pooled repository path must never serve this read.
      expect(dataSource.getRepository).not.toHaveBeenCalled();
    });

    it('applies date, supplier and insumo filters when supplied', async () => {
      await service.listPurchases({
        tenantId: 'tenant-A',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        supplierId: 'sup-1',
        insumoId: 'ins-1',
        limit: 25,
      });

      expect(listQueryBuilder.andWhere).toHaveBeenCalledWith(
        'doc.invoice_date >= :startDate',
        { startDate: '2026-01-01' },
      );
      expect(listQueryBuilder.andWhere).toHaveBeenCalledWith(
        'doc.invoice_date <= :endDate',
        { endDate: '2026-01-31' },
      );
      expect(listQueryBuilder.andWhere).toHaveBeenCalledWith(
        'doc.supplier_id = :supplierId',
        { supplierId: 'sup-1' },
      );
      expect(listQueryBuilder.andWhere).toHaveBeenCalledWith(
        'doc.insumo_id = :insumoId',
        { insumoId: 'ins-1' },
      );
      expect(listQueryBuilder.take).toHaveBeenCalledWith(25);
    });

    it('clamps the requested limit to the documented 1..500 window', async () => {
      await service.listPurchases({ tenantId: 'tenant-A', limit: 5000 });
      expect(listQueryBuilder.take).toHaveBeenCalledWith(500);

      await service.listPurchases({ tenantId: 'tenant-A', limit: 0 });
      expect(listQueryBuilder.take).toHaveBeenCalledWith(1);
    });

    it('rejects a blank tenant id before borrowing a connection', async () => {
      await expect(service.listPurchases({ tenantId: '   ' })).rejects.toThrow(
        BadRequestException,
      );
      expect(transaction).not.toHaveBeenCalled();
      expect(manager.query).not.toHaveBeenCalled();
    });
  });

  describe('supplier management (SOHO purchases, web-side)', () => {
    it('lists only active suppliers for the tenant inside a tenant-bound transaction', async () => {
      manager.find.mockResolvedValue([
        { id: 'sup-1', name: 'Proveedor X', is_active: true },
      ]);

      const result = await service.listSuppliers({ tenantId: 'tenant-A' });

      expect(result).toHaveLength(1);
      expect(manager.query).toHaveBeenCalledWith(
        TENANT_CONTEXT_SET_CONFIG_SQL,
        ['tenant-A'],
      );
      expect(manager.find).toHaveBeenCalledWith(Supplier, {
        where: { tenant_id: 'tenant-A', is_active: true },
        order: { name: 'ASC' },
      });
      // The pooled repository path must never serve this read.
      expect(dataSource.getRepository).not.toHaveBeenCalled();
    });

    it('lists all suppliers including inactive when includeInactive is true', async () => {
      manager.find.mockResolvedValue([
        { id: 'sup-1', name: 'Proveedor Activo', is_active: true },
        { id: 'sup-2', name: 'Proveedor Inactivo', is_active: false },
      ]);

      const result = await service.listSuppliers({
        tenantId: 'tenant-A',
        includeInactive: true,
      });

      expect(result).toHaveLength(2);
      expect(manager.find).toHaveBeenCalledWith(Supplier, {
        where: { tenant_id: 'tenant-A' },
        order: { name: 'ASC' },
      });
    });

    it('creates a supplier bound to the requesting tenant with only the name required', async () => {
      manager.create = jest.fn(
        (_entity: unknown, payload: Record<string, unknown>) => payload,
      );
      manager.save = jest.fn(
        (_entity: unknown, payload: Record<string, unknown>) => ({
          ...payload,
          id: 'sup-9',
        }),
      );

      const result = await service.createSupplier({
        tenantId: 'tenant-A',
        name: '  Distribuidora Nica  ',
        phone: ' 5555-1234 ',
      });

      expect(result).toMatchObject({
        id: 'sup-9',
        tenant_id: 'tenant-A',
        name: 'Distribuidora Nica',
        phone: '5555-1234',
        contact_person: null,
        credit_terms: null,
      });
      expect(manager.save).toHaveBeenCalledWith(
        Supplier,
        expect.objectContaining({ tenant_id: 'tenant-A' }),
      );
    });

    it('rejects a blank supplier name before any transaction', async () => {
      await expect(
        service.createSupplier({ tenantId: 'tenant-A', name: '   ' }),
      ).rejects.toThrow(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('rejects a blank tenant id before borrowing a connection', async () => {
      await expect(
        service.createSupplier({ tenantId: '  ', name: 'Proveedor' }),
      ).rejects.toThrow(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('updates supplier fields and status within tenant transaction', async () => {
      const existingSupplier = {
        id: 'sup-1',
        tenant_id: 'tenant-A',
        name: 'Proveedor Original',
        phone: '1111-2222',
        contact_person: 'Carlos',
        credit_terms: '15 dias',
        is_active: true,
      };

      manager.findOne.mockImplementation(
        (entity: unknown, options: { where: Record<string, unknown> }) => {
          if (entity === Supplier) {
            if (
              options.where.id === 'sup-1' &&
              options.where.tenant_id === 'tenant-A'
            ) {
              return Promise.resolve({ ...existingSupplier });
            }
            if (
              options.where.name === 'Proveedor Nuevo' &&
              options.where.tenant_id === 'tenant-A'
            ) {
              return Promise.resolve(null);
            }
          }
          return Promise.resolve(null);
        },
      );

      manager.save = jest.fn(
        (_entity: unknown, payload: Record<string, unknown>) =>
          Promise.resolve(payload),
      );

      const updated = await service.updateSupplier({
        id: 'sup-1',
        tenantId: 'tenant-A',
        name: 'Proveedor Nuevo',
        phone: '9999-8888',
        contactPerson: 'Maria',
        creditTerms: '30 dias',
        isActive: false,
      });

      expect(updated).toMatchObject({
        id: 'sup-1',
        name: 'Proveedor Nuevo',
        phone: '9999-8888',
        contact_person: 'Maria',
        credit_terms: '30 dias',
        is_active: false,
      });
      expect(manager.save).toHaveBeenCalledWith(
        Supplier,
        expect.objectContaining({
          id: 'sup-1',
          name: 'Proveedor Nuevo',
          is_active: false,
        }),
      );
    });

    it('throws NotFoundException when updating a non-existent supplier or other tenant', async () => {
      manager.findOne.mockResolvedValue(null);

      await expect(
        service.updateSupplier({
          id: 'sup-missing',
          tenantId: 'tenant-A',
          name: 'Otro Nombre',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ConflictException when renaming to a name that already belongs to another supplier', async () => {
      const existingSupplier = {
        id: 'sup-1',
        tenant_id: 'tenant-A',
        name: 'Proveedor Uno',
      };
      const duplicateSupplier = {
        id: 'sup-2',
        tenant_id: 'tenant-A',
        name: 'Proveedor Dos',
      };

      manager.findOne.mockImplementation(
        (entity: unknown, options: { where: Record<string, unknown> }) => {
          if (entity === Supplier) {
            if (options.where.id === 'sup-1')
              return Promise.resolve(existingSupplier);
            if (options.where.name === 'Proveedor Dos')
              return Promise.resolve(duplicateSupplier);
          }
          return Promise.resolve(null);
        },
      );

      await expect(
        service.updateSupplier({
          id: 'sup-1',
          tenantId: 'tenant-A',
          name: 'Proveedor Dos',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });
});
