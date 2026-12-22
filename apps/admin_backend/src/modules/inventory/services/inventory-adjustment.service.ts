import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { todayCalendarDay } from '../../../core/database/calendar-day';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { drawBatchOutflow } from '../batch-allocation';
import { CreateManualInventoryAdjustmentDto } from '../dto/create-manual-inventory-adjustment.dto';
import { Batch } from '../entities/batch.entity';
import { Insumo } from '../entities/insumo.entity';
import {
  InventoryMovement,
  MovementType,
} from '../entities/inventory-movement.entity';
import { mirrorManagedResaleProductStock } from './product-resale-stock-mirror';

const SCALE_4 = 4;
const round4 = (value: number): number => Number(value.toFixed(SCALE_4));

export interface ManualAdjustmentResult {
  movementId: string;
  sourceDocumentId: string;
  sourceDocumentType: 'INITIAL_STOCK' | 'MANUAL_IN' | 'MANUAL_OUT';
  insumoId: string;
  previousStock: number;
  newStock: number;
  unitCostNio: number;
  totalCostNio: number;
  averageCostAfterNio: number;
  batchId: string | null;
}

@Injectable()
export class InventoryAdjustmentService {
  constructor(private readonly dataSource: DataSource) {}

  async recordManualAdjustment(
    tenantId: string,
    dto: CreateManualInventoryAdjustmentDto,
    actorLabel = 'WEB_ADMIN',
  ): Promise<ManualAdjustmentResult> {
    const qty = round4(dto.quantity);
    if (!(qty > 0)) {
      throw new BadRequestException('La cantidad debe ser mayor a cero.');
    }

    const observation = dto.observation?.trim() ?? '';
    if (dto.adjustmentType === 'INITIAL_STOCK') {
      if (dto.unitCostNio === undefined || dto.unitCostNio < 0) {
        throw new BadRequestException(
          'El costo unitario (unitCostNio >= 0) es obligatorio para carga de inventario inicial.',
        );
      }
    } else if (observation.length === 0) {
      throw new BadRequestException(
        'La observación es obligatoria para ajustes manuales de entrada o salida.',
      );
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        // Lock the insumo row directly without joins to avoid PG 0A000.
        const insumo = await manager
          .getRepository(Insumo)
          .createQueryBuilder('insumo')
          .setLock('pessimistic_write')
          .where('insumo.id = :id', { id: dto.insumoId })
          .andWhere('insumo.tenant_id = :tenantId', { tenantId })
          .getOne();

        if (!insumo) {
          throw new NotFoundException(`Insumo ${dto.insumoId} not found`);
        }

        const previousStock = round4(Number(insumo.stock));
        const previousCpp = round4(Number(insumo.averageCost ?? 0));
        const documentId = randomUUID();
        const isInflow =
          dto.adjustmentType === 'INITIAL_STOCK' ||
          dto.adjustmentType === 'MANUAL_IN';

        let newStock: number;
        let effectiveUnitCost: number;
        let averageCostAfterNio: number;
        let movementType: MovementType;
        let signedQuantity: number;
        let batchId: string | null = null;

        if (isInflow) {
          effectiveUnitCost = round4(dto.unitCostNio ?? previousCpp);
          newStock = round4(previousStock + qty);
          signedQuantity = qty;
          movementType =
            dto.adjustmentType === 'INITIAL_STOCK'
              ? MovementType.INITIAL_STOCK
              : MovementType.ADJUSTMENT;

          // P0-3 safe CPP rule: never divide by zero or average negative debt.
          if (previousStock <= 0 || newStock <= 0) {
            averageCostAfterNio = effectiveUnitCost;
          } else {
            averageCostAfterNio = round4(
              (previousStock * previousCpp + qty * effectiveUnitCost) /
                newStock,
            );
          }

          if (insumo.is_perishable) {
            const lotCode = dto.lotCode?.trim() ?? '';
            const expirationDate = dto.expirationDate?.trim() ?? '';
            if (!lotCode || !expirationDate) {
              throw new BadRequestException(
                `El insumo perecedero '${insumo.name}' requiere código de lote (lotCode) y fecha de vencimiento (expirationDate).`,
              );
            }
            const batchRepo = manager.getRepository(Batch);
            const batch = batchRepo.create({
              tenant_id: tenantId,
              insumo_id: insumo.id,
              batch_number: lotCode,
              received_date: dto.receivedDate?.trim() || todayCalendarDay(),
              expiration_date: expirationDate,
              remaining_stock: qty,
              cost: effectiveUnitCost,
            });
            const savedBatch = await batchRepo.save(batch);
            batchId = savedBatch.id;
          }
        } else {
          effectiveUnitCost = previousCpp;
          newStock = round4(previousStock - qty);
          signedQuantity = -qty;
          movementType = MovementType.ADJUSTMENT;
          averageCostAfterNio = previousCpp;
        }

        insumo.stock = newStock;
        insumo.existenciaActual = newStock;
        insumo.averageCost = averageCostAfterNio;
        const updatedInsumo = await manager.getRepository(Insumo).save(insumo);
        await mirrorManagedResaleProductStock(manager, tenantId, updatedInsumo);

        if (!isInflow) {
          await drawBatchOutflow({
            manager,
            tenantId,
            insumoId: insumo.id,
            quantity: qty,
            operationDay: todayCalendarDay(),
          });
        }

        const totalCostNio = round4(qty * effectiveUnitCost);
        const movementRepo = manager.getRepository(InventoryMovement);
        const movement = movementRepo.create({
          tenant_id: tenantId,
          insumoId: insumo.id,
          type: movementType,
          quantity: signedQuantity,
          previousStock,
          newStock,
          unitCostNio: effectiveUnitCost,
          totalCostNio,
          averageCostAfterNio,
          sourceDocumentType: dto.adjustmentType,
          sourceDocumentId: documentId,
          sourceDeviceId: actorLabel.slice(0, 128),
        });
        const savedMovement = await movementRepo.save(movement);

        return {
          movementId: savedMovement.id,
          sourceDocumentId: documentId,
          sourceDocumentType: dto.adjustmentType,
          insumoId: insumo.id,
          previousStock,
          newStock,
          unitCostNio: effectiveUnitCost,
          totalCostNio,
          averageCostAfterNio,
          batchId,
        };
      },
    );
  }
}
