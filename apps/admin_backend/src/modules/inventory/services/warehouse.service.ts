import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import {
  CreateWarehouseDto,
  CreateWarehouseTransferDto,
  ListWarehouseTransfersQueryDto,
  UpdateWarehouseDto,
} from '../dto/warehouse.dto';
import { Insumo } from '../entities/insumo.entity';
import {
  InventoryMovement,
  MovementType,
} from '../entities/inventory-movement.entity';
import { Warehouse } from '../entities/warehouse.entity';
import { WarehouseInsumoBalance } from '../entities/warehouse-insumo-balance.entity';
import { WarehouseTransfer } from '../entities/warehouse-transfer.entity';

const round4 = (value: number): number => Number(value.toFixed(4));

export interface WarehouseResponse {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseBalanceResponse {
  id: string;
  warehouseId: string;
  warehouseName: string;
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  stock: number;
  updatedAt: string;
}

export interface WarehouseTransferResponse {
  id: string;
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  quantity: number;
  unitCostNio: number;
  totalCostNio: number;
  notes: string | null;
  performedBy: string | null;
  occurredAt: string;
}

export interface WarehouseTransferResult {
  transfer: WarehouseTransferResponse;
  fromBalanceStock: number;
  toBalanceStock: number;
  outMovementId: string;
  inMovementId: string;
}

@Injectable()
export class WarehouseService {
  constructor(private readonly dataSource: DataSource) {}

  private toWarehouseResponse(warehouse: Warehouse): WarehouseResponse {
    return {
      id: warehouse.id,
      name: warehouse.name,
      description: warehouse.description ?? null,
      isActive: warehouse.is_active,
      createdAt: warehouse.created_at.toISOString(),
      updatedAt: warehouse.updated_at.toISOString(),
    };
  }

  async listWarehouses(
    tenantId: string,
    includeInactive = false,
  ): Promise<WarehouseResponse[]> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const where: { tenant_id: string; is_active?: boolean } = {
          tenant_id: tenantId,
        };
        if (!includeInactive) {
          where.is_active = true;
        }
        const rows = await manager.find(Warehouse, {
          where,
          order: { name: 'ASC' },
        });
        return rows.map((row) => this.toWarehouseResponse(row));
      },
    );
  }

  async createWarehouse(
    tenantId: string,
    dto: CreateWarehouseDto,
  ): Promise<WarehouseResponse> {
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('El nombre de la bodega es obligatorio.');
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const repo = manager.getRepository(Warehouse);
        const warehouse = repo.create({
          tenant_id: tenantId,
          name,
          description: dto.description?.trim() || null,
          is_active: true,
        });
        const saved = await repo.save(warehouse);
        return this.toWarehouseResponse(saved);
      },
    );
  }

  async updateWarehouse(
    tenantId: string,
    id: string,
    dto: UpdateWarehouseDto,
  ): Promise<WarehouseResponse> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const repo = manager.getRepository(Warehouse);
        const warehouse = await repo.findOne({
          where: { id, tenant_id: tenantId },
        });
        if (!warehouse) {
          throw new NotFoundException('Bodega no encontrada.');
        }

        if (dto.name !== undefined) {
          const trimmed = dto.name.trim();
          if (!trimmed) {
            throw new BadRequestException(
              'El nombre de la bodega es obligatorio.',
            );
          }
          warehouse.name = trimmed;
        }
        if (dto.description !== undefined) {
          warehouse.description = dto.description?.trim() || null;
        }
        if (dto.isActive !== undefined) {
          warehouse.is_active = dto.isActive;
        }

        const saved = await repo.save(warehouse);
        return this.toWarehouseResponse(saved);
      },
    );
  }

  async listBalances(
    tenantId: string,
    warehouseId?: string,
  ): Promise<WarehouseBalanceResponse[]> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const where: { tenant_id: string; warehouse_id?: string } = {
          tenant_id: tenantId,
        };
        if (warehouseId) {
          where.warehouse_id = warehouseId;
        }
        const balances = await manager.find(WarehouseInsumoBalance, {
          where,
          order: { updated_at: 'DESC' },
        });
        if (balances.length === 0) {
          return [];
        }

        const warehouseIds = Array.from(
          new Set(balances.map((b) => b.warehouse_id)),
        );
        const insumoIds = Array.from(new Set(balances.map((b) => b.insumo_id)));

        const [warehouses, insumos] = await Promise.all([
          manager.find(Warehouse, {
            where: { tenant_id: tenantId, id: In(warehouseIds) },
          }),
          manager.find(Insumo, {
            where: { tenant_id: tenantId, id: In(insumoIds) },
          }),
        ]);

        const warehouseMap = new Map(warehouses.map((w) => [w.id, w.name]));
        const insumoMap = new Map(
          insumos.map((i) => [i.id, { name: i.name, uom: i.consumptionUom }]),
        );

        return balances.map((b) => {
          const insumo = insumoMap.get(b.insumo_id);
          return {
            id: b.id,
            warehouseId: b.warehouse_id,
            warehouseName: warehouseMap.get(b.warehouse_id) ?? b.warehouse_id,
            insumoId: b.insumo_id,
            insumoName: insumo?.name ?? b.insumo_id,
            consumptionUom: insumo?.uom ?? 'UND',
            stock: round4(Number(b.stock)),
            updatedAt: b.updated_at.toISOString(),
          };
        });
      },
    );
  }

  async listTransfers(
    tenantId: string,
    query: ListWarehouseTransfersQueryDto,
  ): Promise<WarehouseTransferResponse[]> {
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 500);
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const qb = manager
          .getRepository(WarehouseTransfer)
          .createQueryBuilder('wt')
          .where('wt.tenant_id = :tenantId', { tenantId })
          .orderBy('wt.occurred_at', 'DESC')
          .addOrderBy('wt.created_at', 'DESC')
          .limit(limit);

        if (query.insumoId) {
          qb.andWhere('wt.insumo_id = :insumoId', {
            insumoId: query.insumoId,
          });
        }
        if (query.warehouseId) {
          qb.andWhere(
            '(wt.from_warehouse_id = :warehouseId OR wt.to_warehouse_id = :warehouseId)',
            { warehouseId: query.warehouseId },
          );
        }

        const transfers = await qb.getMany();
        if (transfers.length === 0) {
          return [];
        }

        const warehouseIds = Array.from(
          new Set(
            transfers.flatMap((t) => [t.from_warehouse_id, t.to_warehouse_id]),
          ),
        );
        const insumoIds = Array.from(
          new Set(transfers.map((t) => t.insumo_id)),
        );

        const [warehouses, insumos] = await Promise.all([
          manager.find(Warehouse, {
            where: { tenant_id: tenantId, id: In(warehouseIds) },
          }),
          manager.find(Insumo, {
            where: { tenant_id: tenantId, id: In(insumoIds) },
          }),
        ]);

        const warehouseMap = new Map(warehouses.map((w) => [w.id, w.name]));
        const insumoMap = new Map(
          insumos.map((i) => [i.id, { name: i.name, uom: i.consumptionUom }]),
        );

        return transfers.map((t) => {
          const insumo = insumoMap.get(t.insumo_id);
          return {
            id: t.id,
            insumoId: t.insumo_id,
            insumoName: insumo?.name ?? t.insumo_id,
            consumptionUom: insumo?.uom ?? 'UND',
            fromWarehouseId: t.from_warehouse_id,
            fromWarehouseName:
              warehouseMap.get(t.from_warehouse_id) ?? t.from_warehouse_id,
            toWarehouseId: t.to_warehouse_id,
            toWarehouseName:
              warehouseMap.get(t.to_warehouse_id) ?? t.to_warehouse_id,
            quantity: round4(Number(t.quantity)),
            unitCostNio: round4(Number(t.unit_cost_nio)),
            totalCostNio: round4(Number(t.total_cost_nio)),
            notes: t.notes ?? null,
            performedBy: t.performed_by ?? null,
            occurredAt: t.occurred_at.toISOString(),
          };
        });
      },
    );
  }

  async transferStock(
    tenantId: string,
    dto: CreateWarehouseTransferDto,
    actorLabel = 'WEB_ADMIN',
  ): Promise<WarehouseTransferResult> {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException(
        'La bodega de origen y destino deben ser distintas.',
      );
    }

    const qty = round4(dto.quantity);
    if (!(qty > 0)) {
      throw new BadRequestException(
        'La cantidad a trasladar debe ser mayor a cero.',
      );
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const warehouseRepo = manager.getRepository(Warehouse);
        const [fromWarehouse, toWarehouse] = await Promise.all([
          warehouseRepo.findOne({
            where: { id: dto.fromWarehouseId, tenant_id: tenantId },
          }),
          warehouseRepo.findOne({
            where: { id: dto.toWarehouseId, tenant_id: tenantId },
          }),
        ]);

        if (!fromWarehouse) {
          throw new NotFoundException('La bodega de origen no existe.');
        }
        if (!toWarehouse) {
          throw new NotFoundException('La bodega de destino no existe.');
        }
        if (!fromWarehouse.is_active) {
          throw new BadRequestException(
            `La bodega de origen '${fromWarehouse.name}' está inactiva.`,
          );
        }
        if (!toWarehouse.is_active) {
          throw new BadRequestException(
            `La bodega de destino '${toWarehouse.name}' está inactiva.`,
          );
        }

        // Lock the insumo row directly without joins to avoid PG 0A000.
        const insumo = await manager
          .getRepository(Insumo)
          .createQueryBuilder('insumo')
          .setLock('pessimistic_write')
          .where('insumo.id = :id', { id: dto.insumoId })
          .andWhere('insumo.tenant_id = :tenantId', { tenantId })
          .getOne();

        if (!insumo) {
          throw new NotFoundException('Insumo no encontrado.');
        }

        const balanceRepo = manager.getRepository(WarehouseInsumoBalance);

        // Lock existing balances for this insumo in deterministic warehouse order.
        const existingBalances = await balanceRepo
          .createQueryBuilder('bal')
          .setLock('pessimistic_write')
          .where('bal.tenant_id = :tenantId', { tenantId })
          .andWhere('bal.insumo_id = :insumoId', { insumoId: insumo.id })
          .orderBy('bal.warehouse_id', 'ASC')
          .getMany();

        const balanceByWarehouse = new Map(
          existingBalances.map((b) => [b.warehouse_id, b]),
        );

        let fromBalance = balanceByWarehouse.get(fromWarehouse.id);
        let toBalance = balanceByWarehouse.get(toWarehouse.id);

        if (!fromBalance) {
          const seedStock =
            existingBalances.length === 0 ||
            insumo.warehouse_id === fromWarehouse.id
              ? round4(Number(insumo.stock))
              : 0;
          fromBalance = balanceRepo.create({
            tenant_id: tenantId,
            warehouse_id: fromWarehouse.id,
            insumo_id: insumo.id,
            stock: seedStock,
          });
        }

        if (!toBalance) {
          toBalance = balanceRepo.create({
            tenant_id: tenantId,
            warehouse_id: toWarehouse.id,
            insumo_id: insumo.id,
            stock: 0,
          });
        }

        const currentFromStock = round4(Number(fromBalance.stock));
        if (
          currentFromStock < qty &&
          insumo.negativeStockPolicy === 'RESTRICT'
        ) {
          throw new BadRequestException(
            `Stock insuficiente en '${fromWarehouse.name}'. Disponible: ${currentFromStock} ${insumo.consumptionUom}.`,
          );
        }

        fromBalance.stock = round4(currentFromStock - qty);
        toBalance.stock = round4(Number(toBalance.stock) + qty);

        await balanceRepo.save([fromBalance, toBalance]);

        const unitCostNio = round4(Number(insumo.averageCost ?? 0));
        const totalCostNio = round4(qty * unitCostNio);
        const now = new Date();
        const trimmedNotes = dto.notes?.trim() || null;

        const transferRepo = manager.getRepository(WarehouseTransfer);
        const savedTransfer = await transferRepo.save(
          transferRepo.create({
            tenant_id: tenantId,
            insumo_id: insumo.id,
            from_warehouse_id: fromWarehouse.id,
            to_warehouse_id: toWarehouse.id,
            quantity: qty,
            unit_cost_nio: unitCostNio,
            total_cost_nio: totalCostNio,
            notes: trimmedNotes,
            performed_by: actorLabel.slice(0, 128),
            occurred_at: now,
          }),
        );

        // Paired kardex movements conserve total insumo.stock and averageCost (R-01 / R-06).
        const currentTotalStock = round4(Number(insumo.stock));
        const intermediateStock = round4(currentTotalStock - qty);
        const movementRepo = manager.getRepository(InventoryMovement);

        const outMovement = await movementRepo.save(
          movementRepo.create({
            tenant_id: tenantId,
            insumoId: insumo.id,
            type: MovementType.ADJUSTMENT,
            quantity: -qty,
            previousStock: currentTotalStock,
            newStock: intermediateStock,
            unitCostNio,
            totalCostNio,
            averageCostAfterNio: unitCostNio,
            sourceDocumentType: 'WAREHOUSE_TRANSFER_OUT',
            sourceDocumentId: savedTransfer.id,
            sourceDeviceId: actorLabel.slice(0, 128),
          }),
        );

        const inMovement = await movementRepo.save(
          movementRepo.create({
            tenant_id: tenantId,
            insumoId: insumo.id,
            type: MovementType.ADJUSTMENT,
            quantity: qty,
            previousStock: intermediateStock,
            newStock: currentTotalStock,
            unitCostNio,
            totalCostNio,
            averageCostAfterNio: unitCostNio,
            sourceDocumentType: 'WAREHOUSE_TRANSFER_IN',
            sourceDocumentId: savedTransfer.id,
            sourceDeviceId: actorLabel.slice(0, 128),
          }),
        );

        return {
          transfer: {
            id: savedTransfer.id,
            insumoId: insumo.id,
            insumoName: insumo.name,
            consumptionUom: insumo.consumptionUom,
            fromWarehouseId: fromWarehouse.id,
            fromWarehouseName: fromWarehouse.name,
            toWarehouseId: toWarehouse.id,
            toWarehouseName: toWarehouse.name,
            quantity: qty,
            unitCostNio,
            totalCostNio,
            notes: trimmedNotes,
            performedBy: savedTransfer.performed_by,
            occurredAt: savedTransfer.occurred_at.toISOString(),
          },
          fromBalanceStock: round4(Number(fromBalance.stock)),
          toBalanceStock: round4(Number(toBalance.stock)),
          outMovementId: outMovement.id,
          inMovementId: inMovement.id,
        };
      },
    );
  }
}
