import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { WarehouseService } from './warehouse.service';
import { Warehouse } from '../entities/warehouse.entity';
import { WarehouseInsumoBalance } from '../entities/warehouse-insumo-balance.entity';
import { WarehouseTransfer } from '../entities/warehouse-transfer.entity';
import { Insumo } from '../entities/insumo.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';

describe('WarehouseService', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const whFrom = {
    id: '22222222-2222-4222-8222-222222222222',
    tenant_id: tenantId,
    name: 'Bodega Central',
    description: null,
    is_active: true,
    created_at: new Date('2026-12-22T00:00:00Z'),
    updated_at: new Date('2026-12-22T00:00:00Z'),
  } as Warehouse;
  const whTo = {
    id: '33333333-3333-4333-8333-333333333333',
    tenant_id: tenantId,
    name: 'Barra',
    description: null,
    is_active: true,
    created_at: new Date('2026-12-22T00:00:00Z'),
    updated_at: new Date('2026-12-22T00:00:00Z'),
  } as Warehouse;

  const makeMockManager = (options: {
    warehouses?: Record<string, Warehouse | null>;
    insumo?: Partial<Insumo> | null;
    balances?: WarehouseInsumoBalance[];
  }) => {
    const savedBalances: WarehouseInsumoBalance[] = [];
    const savedMovements: Array<Record<string, unknown>> = [];
    let savedTransfer: WarehouseTransfer | null = null;

    const manager = {
      query: jest.fn().mockResolvedValue(undefined),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Warehouse) {
          return {
            findOne: jest.fn(({ where }: { where: { id: string } }) =>
              Promise.resolve(options.warehouses?.[where.id] ?? null),
            ),
          };
        }
        if (entity === Insumo) {
          return {
            createQueryBuilder: () => ({
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(options.insumo ?? null),
            }),
          };
        }
        if (entity === WarehouseInsumoBalance) {
          return {
            createQueryBuilder: () => ({
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              getMany: jest.fn().mockResolvedValue(options.balances ?? []),
            }),
            create: jest.fn((v: Partial<WarehouseInsumoBalance>) => v),
            save: jest.fn((rows: WarehouseInsumoBalance[]) => {
              savedBalances.push(...rows);
              return Promise.resolve(rows);
            }),
          };
        }
        if (entity === WarehouseTransfer) {
          return {
            create: jest.fn((v: Partial<WarehouseTransfer>) => v),
            save: jest.fn((row: WarehouseTransfer) => {
              savedTransfer = { ...row, id: 'transfer-uuid-1' };
              return Promise.resolve(savedTransfer);
            }),
          };
        }
        if (entity === InventoryMovement) {
          return {
            create: jest.fn((v: Record<string, unknown>) => v),
            save: jest.fn((row: Record<string, unknown>) => {
              const saved = {
                ...row,
                id: String(savedMovements.length + 100),
              };
              savedMovements.push(saved);
              return Promise.resolve(saved);
            }),
          };
        }
        throw new Error(
          `Unexpected repo: ${typeof entity === 'function' ? entity.name : typeof entity}`,
        );
      }),
    } as unknown as EntityManager;

    return {
      manager,
      savedBalances,
      savedMovements,
      getSavedTransfer: () => savedTransfer,
    };
  };

  const makeService = (manager: EntityManager) => {
    const dataSource = {
      transaction: jest.fn((...args: unknown[]) => {
        const fn = args.find((a) => typeof a === 'function') as (
          m: EntityManager,
        ) => Promise<unknown>;
        return fn(manager);
      }),
    } as unknown as DataSource;
    return new WarehouseService(dataSource);
  };

  it('rejects transferring to the same warehouse', async () => {
    const { manager } = makeMockManager({});
    const service = makeService(manager);
    await expect(
      service.transferStock(tenantId, {
        insumoId: '44444444-4444-4444-8444-444444444444',
        fromWarehouseId: whFrom.id,
        toWarehouseId: whFrom.id,
        quantity: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects missing destination warehouse', async () => {
    const { manager } = makeMockManager({
      warehouses: { [whFrom.id]: whFrom, [whTo.id]: null },
    });
    const service = makeService(manager);
    await expect(
      service.transferStock(tenantId, {
        insumoId: '44444444-4444-4444-8444-444444444444',
        fromWarehouseId: whFrom.id,
        toWarehouseId: whTo.id,
        quantity: 10,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('seeds origin balance from insumo.stock on first transfer and emits paired kardex entries', async () => {
    const insumoId = '44444444-4444-4444-8444-444444444444';
    const mock = makeMockManager({
      warehouses: { [whFrom.id]: whFrom, [whTo.id]: whTo },
      insumo: {
        id: insumoId,
        tenant_id: tenantId,
        name: 'Café en grano',
        consumptionUom: 'g',
        stock: 1000,
        averageCost: 0.75,
        negativeStockPolicy: 'RESTRICT',
      },
      balances: [],
    });
    const service = makeService(mock.manager);

    const result = await service.transferStock(tenantId, {
      insumoId,
      fromWarehouseId: whFrom.id,
      toWarehouseId: whTo.id,
      quantity: 250,
      notes: 'Reposición barra',
    });

    expect(result.fromBalanceStock).toBe(750);
    expect(result.toBalanceStock).toBe(250);
    expect(result.transfer.totalCostNio).toBe(187.5);
    expect(mock.savedMovements).toHaveLength(2);
    expect(mock.savedMovements[0].sourceDocumentType).toBe(
      'WAREHOUSE_TRANSFER_OUT',
    );
    expect(mock.savedMovements[0].quantity).toBe(-250);
    expect(mock.savedMovements[1].sourceDocumentType).toBe(
      'WAREHOUSE_TRANSFER_IN',
    );
    expect(mock.savedMovements[1].quantity).toBe(250);
    expect(mock.savedMovements[1].newStock).toBe(1000);
  });

  it('blocks transfer when origin balance is insufficient and policy is RESTRICT', async () => {
    const insumoId = '44444444-4444-4444-8444-444444444444';
    const mock = makeMockManager({
      warehouses: { [whFrom.id]: whFrom, [whTo.id]: whTo },
      insumo: {
        id: insumoId,
        tenant_id: tenantId,
        name: 'Leche entera',
        consumptionUom: 'ml',
        stock: 500,
        averageCost: 0.05,
        negativeStockPolicy: 'RESTRICT',
      },
      balances: [
        {
          id: 'bal-1',
          tenant_id: tenantId,
          warehouse_id: whFrom.id,
          insumo_id: insumoId,
          stock: 100,
          updated_at: new Date(),
        } as WarehouseInsumoBalance,
      ],
    });
    const service = makeService(mock.manager);

    await expect(
      service.transferStock(tenantId, {
        insumoId,
        fromWarehouseId: whFrom.id,
        toWarehouseId: whTo.id,
        quantity: 200,
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
