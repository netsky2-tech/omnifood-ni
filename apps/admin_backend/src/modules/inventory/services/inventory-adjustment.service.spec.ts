import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InventoryAdjustmentService } from './inventory-adjustment.service';
import { Batch } from '../entities/batch.entity';
import { Insumo } from '../entities/insumo.entity';
import {
  InventoryMovement,
  MovementType,
} from '../entities/inventory-movement.entity';
import { Product } from '../entities/product.entity';

describe('InventoryAdjustmentService', () => {
  let service: InventoryAdjustmentService;
  let insumoQb: {
    setLock: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    getOne: jest.Mock;
  };
  let insumoRepo: { createQueryBuilder: jest.Mock; save: jest.Mock };
  let batchRepo: { create: jest.Mock; save: jest.Mock; find: jest.Mock };
  let movementRepo: { create: jest.Mock; save: jest.Mock };
  let productRepo: { findOne: jest.Mock; save: jest.Mock };
  let manager: {
    query: jest.Mock;
    getRepository: jest.Mock;
  };

  beforeEach(() => {
    insumoQb = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };
    insumoRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(insumoQb),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    };
    batchRepo = {
      create: jest.fn((entity: Record<string, unknown>) => ({
        id: 'batch-1',
        ...entity,
      })),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
      find: jest.fn().mockResolvedValue([]),
    };
    movementRepo = {
      create: jest.fn((entity: Record<string, unknown>) => ({
        id: 'mov-1',
        ...entity,
      })),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    };
    productRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    };
    manager = {
      query: jest.fn().mockResolvedValue([]),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Insumo) return insumoRepo;
        if (entity === Batch) return batchRepo;
        if (entity === InventoryMovement) return movementRepo;
        if (entity === Product) return productRepo;
        return { find: jest.fn().mockResolvedValue([]), save: jest.fn() };
      }),
    };
    const dataSource = {
      transaction: jest.fn(async (cb: (m: unknown) => Promise<unknown>) =>
        cb(manager),
      ),
    } as unknown as DataSource;

    service = new InventoryAdjustmentService(dataSource);
  });

  it('requires unitCostNio for INITIAL_STOCK', async () => {
    await expect(
      service.recordManualAdjustment('tenant-1', {
        insumoId: '11111111-1111-1111-1111-111111111111',
        adjustmentType: 'INITIAL_STOCK',
        quantity: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('requires observation for MANUAL_IN and MANUAL_OUT', async () => {
    await expect(
      service.recordManualAdjustment('tenant-1', {
        insumoId: '11111111-1111-1111-1111-111111111111',
        adjustmentType: 'MANUAL_OUT',
        quantity: 5,
        observation: '   ',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('records INITIAL_STOCK with safe CPP and creates a batch for perishable insumos', async () => {
    insumoQb.getOne.mockResolvedValue({
      id: 'insumo-1',
      tenant_id: 'tenant-1',
      name: 'Leche entera',
      stock: -2,
      existenciaActual: -2,
      averageCost: 100,
      is_perishable: true,
      managedProductId: null,
    });

    const result = await service.recordManualAdjustment('tenant-1', {
      insumoId: 'insumo-1',
      adjustmentType: 'INITIAL_STOCK',
      quantity: 10,
      unitCostNio: 0.05,
      lotCode: 'L-INIT-1',
      expirationDate: '2027-01-15',
    });

    expect(result.previousStock).toBe(-2);
    expect(result.newStock).toBe(8);
    // P0-3: previousStock <= 0 -> averageCostAfterNio equals unitCostNio
    expect(result.averageCostAfterNio).toBe(0.05);
    expect(result.batchId).toBe('batch-1');
    expect(batchRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        batch_number: 'L-INIT-1',
        expiration_date: '2027-01-15',
        remaining_stock: 10,
        cost: 0.05,
      }),
    );
    expect(movementRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MovementType.INITIAL_STOCK,
        quantity: 10,
        unitCostNio: 0.05,
        totalCostNio: 0.5,
        averageCostAfterNio: 0.05,
        sourceDocumentType: 'INITIAL_STOCK',
      }),
    );
  });

  it('throws NotFoundException when insumo does not exist under tenant', async () => {
    insumoQb.getOne.mockResolvedValue(null);

    await expect(
      service.recordManualAdjustment('tenant-1', {
        insumoId: '11111111-1111-1111-1111-111111111111',
        adjustmentType: 'MANUAL_IN',
        quantity: 3,
        observation: 'Hallazgo en estante',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
