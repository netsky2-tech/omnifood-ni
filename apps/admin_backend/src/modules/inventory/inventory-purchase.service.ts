import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { Batch } from './entities/batch.entity';
import { Insumo } from './entities/insumo.entity';
import {
  InventoryMovement,
  MovementType,
} from './entities/inventory-movement.entity';
import {
  PurchaseCurrency,
  type PurchaseFxRateMode,
  PURCHASE_FX_RATE_MODE,
  resolvePurchaseFxRateMode,
} from './dto/purchase-document.dto';
import { Supplier } from './entities/supplier.entity';
import type { SyncSupplierItemDto } from './dto/supplier.dto';
import { PurchaseDocument } from './entities/purchase-document.entity';
import { CostCalculatorService } from './cost-calculator.service';
import { mirrorManagedResaleProductStock } from './services/product-resale-stock-mirror';
import {
  bindTenantContext,
  runInTenantTransaction,
} from '../../core/database/tenant-transaction';
import {
  toCalendarDay,
  todayCalendarDay,
} from '../../core/database/calendar-day';

export const CURRENCY = {
  NIO: 'NIO',
  USD: 'USD',
} as const;

type Currency = PurchaseCurrency;

const SCALE_4 = 4;
const POSTGRES_UNIQUE_VIOLATION = '23505';
const PURCHASE_CORRECTION_UNIQUE_INDEX =
  'idx_inventory_purchase_documents_one_correction_per_origin';
const PURCHASE_DOCUMENT_TYPE = {
  PURCHASE: 'PURCHASE',
  CORRECTION: 'PURCHASE_CORRECTION',
} as const;
const BCN_RATE_SOURCE = {
  NIO: 'NIO document rate',
  EXPLICIT: 'Document-provided BCN rate',
  OFFICIAL: 'Official BCN rate by invoice date',
} as const;
const round4 = (value: number): number => Number(value.toFixed(SCALE_4));

interface QueryFailedDriverError {
  code?: string;
  constraint?: string;
}

export interface FxRateResolver {
  resolveBcnRateByDate(invoiceDate: string): Promise<number>;
}

export const FX_RATE_RESOLVER = Symbol('FX_RATE_RESOLVER');

/**
 * Message locale for user-reachable conflict/not-found errors raised while
 * recording a purchase. The device sync path keeps the historical English
 * contract messages (pinned by the e2e device-transport suite); the human
 * manual-entry route (`POST /inventory/purchases/manual`) requests Spanish
 * business copy that never exposes raw entity UUIDs (backoffice experience
 * standard §22/§39.1). The duplicate-invoice domain rule itself keeps ONE
 * source of truth here — only its message rendering is parameterized.
 */
export type PurchaseMessageLocale = 'en' | 'es';

export interface PurchasePreview {
  invoiceDate: string;
  currency: Currency;
  bcnRate: number;
  bcnRateSource: string;
  unitCostNio: number;
  /** NIO per INVOICE unit — the value the purchase document freezes. */
  invoiceUnitCostNio: number;
  /** Quantity added to stock, expressed in the insumo's CONSUMPTION unit. */
  entryQuantityConsumption: number;
  previousCppNio: number;
  projectedCppNio: number;
  previousStock: number;
  projectedStock: number;
  requiresBatchTracking: boolean;
}

@Injectable()
export class InventoryPurchaseService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly costCalculator: CostCalculatorService,
    @Inject(FX_RATE_RESOLVER)
    private readonly fxRateResolver: FxRateResolver,
  ) {}

  /**
   * Owner-dashboard purchase history read (SOHO readiness). Returns the
   * tenant's purchase documents, newest first, with insumo and supplier
   * denormalized for direct rendering. Rides one tenant-bound transaction so
   * FORCE RLS policies authorize the read via `app.tenant_id` (issue #512).
   */
  async listPurchases(input: {
    tenantId: string;
    startDate?: string;
    endDate?: string;
    supplierId?: string;
    insumoId?: string;
    limit?: number;
  }): Promise<PurchaseDocument[]> {
    const tenantId = this.requireTenantId(input.tenantId);
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);

    return runInTenantTransaction(this.dataSource, tenantId, (manager) => {
      const qb = manager
        .createQueryBuilder(PurchaseDocument, 'doc')
        .leftJoinAndSelect('doc.insumo', 'insumo')
        .leftJoinAndSelect('doc.supplier', 'supplier')
        .where('doc.tenant_id = :tenantId', { tenantId })
        .orderBy('doc.invoice_date', 'DESC')
        .addOrderBy('doc.entry_timestamp', 'DESC')
        .take(limit);

      if (input.startDate) {
        qb.andWhere('doc.invoice_date >= :startDate', {
          startDate: input.startDate,
        });
      }
      if (input.endDate) {
        qb.andWhere('doc.invoice_date <= :endDate', { endDate: input.endDate });
      }
      if (input.supplierId) {
        qb.andWhere('doc.supplier_id = :supplierId', {
          supplierId: input.supplierId,
        });
      }
      if (input.insumoId) {
        qb.andWhere('doc.insumo_id = :insumoId', { insumoId: input.insumoId });
      }

      return qb.getMany();
    });
  }

  /**
   * Owner-dashboard supplier catalog (SOHO purchases). Human oversight read
   * of the suppliers for the tenant, riding one tenant-bound transaction so
   * FORCE RLS authorizes the read via `app.tenant_id`. By default returns
   * active suppliers only; `includeInactive: true` returns the full roster.
   *
   * Known limitation (documented in the slice task): suppliers seeded on the
   * POS (database_seeder.dart) stay POS-local — there is no POS→cloud
   * supplier sync yet, so those rows do not appear here until the web-side
   * supplier management creates cloud rows (separate sync work).
   */
  async listSuppliers(input: {
    tenantId: string;
    includeInactive?: boolean;
  }): Promise<Supplier[]> {
    const tenantId = this.requireTenantId(input.tenantId);
    const where: { tenant_id: string; is_active?: boolean } = {
      tenant_id: tenantId,
    };
    if (!input.includeInactive) {
      where.is_active = true;
    }

    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      manager.find(Supplier, {
        where,
        order: { name: 'ASC' },
      }),
    );
  }

  /**
   * Human supplier creation from the owner dashboard. Tenant-bound write:
   * the tenant always comes from the authenticated human session, and the
   * insert runs inside a tenant-bound transaction so FORCE RLS authorizes
   * it. Name is the only required field (mirrors the `Supplier` entity).
   */
  async createSupplier(input: {
    tenantId: string;
    name: string;
    phone?: string;
    contactPerson?: string;
    creditTerms?: string;
  }): Promise<Supplier> {
    const tenantId = this.requireTenantId(input.tenantId);
    const name = input.name?.trim();

    if (!name) {
      // Only reachable through the human `POST /inventory/suppliers` route.
      throw new BadRequestException('El nombre del proveedor es obligatorio.');
    }

    return runInTenantTransaction(this.dataSource, tenantId, (manager) => {
      const supplier = manager.create(Supplier, {
        tenant_id: tenantId,
        name,
        phone: input.phone?.trim() || null,
        contact_person: input.contactPerson?.trim() || null,
        credit_terms: input.creditTerms?.trim() || null,
      });

      return manager.save(Supplier, supplier);
    });
  }

  /**
   * Idempotent POS→cloud supplier sync. Preserves the POS-generated UUID `id`
   * so subsequent purchase documents referencing `supplierId` resolve cleanly.
   */
  async syncSuppliersFromPos(
    tenantId: string,
    suppliers: SyncSupplierItemDto[],
  ): Promise<{ acceptedIds: string[]; syncedCount: number }> {
    const boundTenantId = this.requireTenantId(tenantId);
    if (!suppliers || suppliers.length === 0) {
      return { acceptedIds: [], syncedCount: 0 };
    }

    return runInTenantTransaction(
      this.dataSource,
      boundTenantId,
      async (manager) => {
        const repo = manager.getRepository(Supplier);
        const acceptedIds: string[] = [];

        for (const item of suppliers) {
          const name = item.name?.trim();
          if (!item.id?.trim() || !name) {
            continue;
          }

          const existing = await repo.findOne({
            where: { id: item.id, tenant_id: boundTenantId },
          });

          if (existing) {
            existing.name = name;
            existing.phone = item.phone?.trim() || existing.phone || null;
            existing.contact_person =
              item.contactPerson?.trim() || existing.contact_person || null;
            existing.credit_terms =
              item.creditTerms?.trim() || existing.credit_terms || null;
            if (item.isActive !== undefined) {
              existing.is_active = item.isActive;
            }
            await repo.save(existing);
          } else {
            const created = repo.create({
              id: item.id,
              tenant_id: boundTenantId,
              name,
              phone: item.phone?.trim() || null,
              contact_person: item.contactPerson?.trim() || null,
              credit_terms: item.creditTerms?.trim() || null,
              is_active: item.isActive ?? true,
            });
            await repo.save(created);
          }

          acceptedIds.push(item.id);
        }

        return { acceptedIds, syncedCount: acceptedIds.length };
      },
    );
  }

  /**
   * Human supplier update from the owner dashboard. Tenant-bound write:
   * verifies existence within the caller's tenant context, prevents
   * duplicate names, and supports updating contact info or toggling active status.
   */
  async updateSupplier(input: {
    id: string;
    tenantId: string;
    name?: string;
    phone?: string;
    contactPerson?: string;
    creditTerms?: string;
    isActive?: boolean;
  }): Promise<Supplier> {
    const tenantId = this.requireTenantId(input.tenantId);
    const id = input.id?.trim();

    if (!id) {
      throw new BadRequestException('El ID del proveedor es obligatorio.');
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const supplier = await manager.findOne(Supplier, {
          where: { id, tenant_id: tenantId },
        });

        if (!supplier) {
          throw new NotFoundException('Proveedor no encontrado.');
        }

        if (input.name !== undefined) {
          const rawName = input.name as unknown;
          const trimmedName = typeof rawName === 'string' ? rawName.trim() : '';
          if (!trimmedName) {
            throw new BadRequestException(
              'El nombre del proveedor no puede estar vacío.',
            );
          }

          if (trimmedName !== supplier.name) {
            const duplicate = await manager.findOne(Supplier, {
              where: { tenant_id: tenantId, name: trimmedName },
            });
            if (duplicate && duplicate.id !== supplier.id) {
              throw new ConflictException(
                `Ya existe otro proveedor con el nombre '${trimmedName}'.`,
              );
            }
          }
          supplier.name = trimmedName;
        }

        if (input.phone !== undefined) {
          supplier.phone =
            typeof input.phone === 'string' ? input.phone.trim() || null : null;
        }

        if (input.contactPerson !== undefined) {
          supplier.contact_person =
            typeof input.contactPerson === 'string'
              ? input.contactPerson.trim() || null
              : null;
        }

        if (input.creditTerms !== undefined) {
          supplier.credit_terms =
            typeof input.creditTerms === 'string'
              ? input.creditTerms.trim() || null
              : null;
        }

        if (input.isActive !== undefined) {
          supplier.is_active = input.isActive;
        }

        return manager.save(Supplier, supplier);
      },
    );
  }

  async previewPurchase(input: {
    id: string;
    tenantId: string;
    insumoId: string;
    supplierId: string;
    invoiceNumber: string;
    fiscalAuthorizationCode?: string;
    quantity: number;
    unitCost: number;
    currency: Currency;
    invoiceDate: string;
    entryTimestamp: string;
    fxRateMode?: PurchaseFxRateMode;
    bcnRate?: number;
  }): Promise<PurchasePreview> {
    const tenantId = this.requireTenantId(input.tenantId);
    this.requireInvoiceNumber(input.invoiceNumber);

    // Issue #512 slice 1 part A: the preview read of `insumos` rides one
    // tenant-bound transaction and resolves the entity from that exact
    // manager — the pooled `dataSource.getRepository` path is gone.
    //
    // #938: the lot requirement is not `is_perishable` alone. The outflow
    // guard (`batch-allocation.ts`) reads every batch row of the insumo, so an
    // insumo that already has lots is tracked by lot whether or not it is
    // perishable — and a purchase that raises `insumos.stock` without creating
    // a lot leaves the aggregate above the batch balances. The count rides the
    // same transaction as the insumo read, so both answer for one snapshot.
    const { insumo, existingBatchCount } = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => ({
        insumo: await this.loadInsumo(manager, tenantId, input.insumoId),
        existingBatchCount: await this.countExistingBatches(
          manager,
          tenantId,
          input.insumoId,
        ),
      }),
    );
    return this.buildPreview(input, insumo, existingBatchCount);
  }

  async recordPurchase(input: {
    id: string;
    tenantId: string;
    insumoId: string;
    supplierId: string;
    invoiceNumber: string;
    fiscalAuthorizationCode?: string;
    quantity: number;
    unitCost: number;
    currency: Currency;
    invoiceDate: string;
    entryTimestamp: string;
    fxRateMode?: PurchaseFxRateMode;
    bcnRate?: number;
    lotCode?: string;
    receivedDate?: string;
    expirationDate?: string;
    /**
     * Defaults to `'en'` (device sync contract). The human manual-entry
     * controller passes `'es'` so conflict/not-found copy reaches the owner
     * in business Spanish without raw UUIDs.
     */
    messageLocale?: PurchaseMessageLocale;
    /**
     * R9 (S11): the operator's declaration of whether `unitCost` carries IVA.
     * Mandatory and false-only when the insumo declares a rate; ignored
     * otherwise (see the guard below).
     */
    costIncludesIva?: boolean;
  }) {
    const tenantId = this.requireTenantId(input.tenantId);
    const invoiceNumber = this.requireInvoiceNumber(input.invoiceNumber);
    const messagesInSpanish = input.messageLocale === 'es';

    try {
      return await this.dataSource.transaction(
        'SERIALIZABLE',
        async (manager) => {
          await bindTenantContext(manager, tenantId);

          const insumo = await manager
            .createQueryBuilder(Insumo, 'insumo')
            .setLock('pessimistic_write')
            .where('insumo.id = :insumoId', { insumoId: input.insumoId })
            .andWhere('insumo.tenant_id = :tenantId', { tenantId })
            .getOne();

          // R9 (S11): the owner decided the purchase cost is loaded NET and
          // the system guarantees it. When the insumo declares an IVA rate,
          // the load requires the explicit net/gross declaration and REJECTS
          // a gross cost — a gross cost would overvalue the inventory (NIC 2
          // §23-25 excludes recoverable taxes). With no declared rate the
          // declaration is not required and the guard is inert.
          const ivaRatePct = Number(insumo?.ivaRatePct ?? 0);
          if (ivaRatePct > 0) {
            if (input.costIncludesIva === undefined) {
              throw messagesInSpanish
                ? new BadRequestException(
                    `El insumo declara IVA ${ivaRatePct}%. Debe declarar si el costo que carga es neto (sin IVA) o con IVA incluido.`,
                  )
                : new BadRequestException(
                    `Insumo declares IVA ${ivaRatePct}%. Declare whether the loaded cost is net (without IVA) or IVA-inclusive.`,
                  );
            }
            if (input.costIncludesIva) {
              throw messagesInSpanish
                ? new BadRequestException(
                    `El costo cargado trae IVA incluido. Cargue el costo NETO (sin IVA): divida el precio de factura entre ${(1 + ivaRatePct / 100).toFixed(4)} para este insumo con IVA ${ivaRatePct}%.`,
                  )
                : new BadRequestException(
                    `The loaded cost carries IVA. Load the NET cost (without IVA): divide the invoice price by ${(1 + ivaRatePct / 100).toFixed(4)} for this insumo with IVA ${ivaRatePct}%.`,
                  );
            }
          }

          if (!insumo) {
            throw messagesInSpanish
              ? new NotFoundException('El insumo seleccionado no existe.')
              : new NotFoundException(`Insumo ${input.insumoId} not found`);
          }

          const supplier = await manager.findOne(Supplier, {
            where: {
              id: input.supplierId,
              tenant_id: tenantId,
            },
          });

          if (!supplier) {
            // Supplier identity beyond the raw UUID is not in scope here —
            // say so in business language instead of exposing the id.
            throw messagesInSpanish
              ? new NotFoundException('El proveedor seleccionado no existe.')
              : new NotFoundException(`Supplier ${input.supplierId} not found`);
          }

          const existingDocument = await manager.findOne(PurchaseDocument, {
            where: {
              tenant_id: tenantId,
              supplier_id: input.supplierId,
              invoice_number: invoiceNumber,
              insumo_id: insumo.id,
              document_type: 'PURCHASE',
            },
          });

          if (existingDocument) {
            // The supplier row is loaded above, so the Spanish message can
            // name the supplier by NAME instead of leaking its UUID.
            const insumoLabel = insumo.name
              ? ` y el insumo '${insumo.name}'`
              : '';
            throw messagesInSpanish
              ? new ConflictException(
                  `Ya existe una compra registrada con la factura '${invoiceNumber}' para el proveedor '${supplier.name}'${insumoLabel}.`,
                )
              : new ConflictException(
                  `Purchase invoice ${invoiceNumber} for insumo ${insumo.id} is already registered for supplier ${input.supplierId}`,
                );
          }

          const preview = await this.buildPreview(
            input,
            insumo,
            await this.countExistingBatches(manager, tenantId, input.insumoId),
          );

          if (preview.requiresBatchTracking) {
            this.assertBatchMetadata(input, {
              // #938: name the REAL cause. "Batch-managed" would send the
              // operator looking for a perishable flag when the actual reason
              // is that the insumo already carries lots.
              becauseExistingBatches: !insumo.is_perishable,
            });
          }

          const entryTimestamp = new Date(input.entryTimestamp);
          const entryDate = toCalendarDay(input.entryTimestamp);
          const purchaseDocument = manager.create(PurchaseDocument, {
            id: input.id,
            tenant_id: tenantId,
            insumo_id: input.insumoId,
            supplier_id: input.supplierId,
            invoice_number: invoiceNumber,
            fiscal_authorization_code:
              input.fiscalAuthorizationCode?.trim() || null,
            invoice_date: toCalendarDay(input.invoiceDate),
            entry_date: entryDate,
            entry_timestamp: entryTimestamp,
            quantity: round4(input.quantity),
            unit_cost: round4(input.unitCost),
            currency: input.currency,
            bcn_rate: preview.bcnRate,
            unit_cost_nio: preview.invoiceUnitCostNio,
            projected_cpp_nio: preview.projectedCppNio,
            lot_code: input.lotCode ?? null,
            received_date: input.receivedDate
              ? toCalendarDay(input.receivedDate)
              : null,
            expiration_date: input.expirationDate
              ? toCalendarDay(input.expirationDate)
              : null,
          });
          await manager.save(PurchaseDocument, purchaseDocument);

          insumo.stock = preview.projectedStock;
          insumo.existenciaActual = preview.projectedStock;
          insumo.averageCost = preview.projectedCppNio;
          const savedInsumo = await manager.save(Insumo, insumo);
          await mirrorManagedResaleProductStock(manager, tenantId, savedInsumo);

          const movement = manager.create(InventoryMovement, {
            tenant_id: tenantId,
            insumoId: insumo.id,
            type: MovementType.ENTRADA_COMPRA,
            quantity: preview.entryQuantityConsumption,
            previousStock: preview.previousStock,
            newStock: preview.projectedStock,
            averageCostAfterNio: preview.projectedCppNio,
            unitCostNio: preview.unitCostNio,
            totalCostNio: round4(
              preview.entryQuantityConsumption * preview.unitCostNio,
            ),
            sourceDocumentId: purchaseDocument.id,
            sourceDocumentType: 'PURCHASE',
          });

          await manager.save(InventoryMovement, movement);

          if (preview.requiresBatchTracking) {
            const batch = manager.create(Batch, {
              tenant_id: tenantId,
              insumo_id: insumo.id,
              batch_number: input.lotCode?.trim(),
              received_date: toCalendarDay(input.receivedDate),
              expiration_date: toCalendarDay(input.expirationDate),
              remaining_stock: preview.entryQuantityConsumption,
              cost: preview.unitCostNio,
            });
            await manager.save(Batch, batch);
          }

          return {
            purchaseDocument,
            insumo: savedInsumo,
            preview,
          };
        },
      );
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as QueryFailedDriverError | undefined)?.code ===
          POSTGRES_UNIQUE_VIOLATION
      ) {
        // Race loser of the supplier+invoice unique guard: the supplier row
        // is out of scope here, so the Spanish message omits the supplier
        // clause entirely rather than falling back to the raw UUID.
        throw messagesInSpanish
          ? new ConflictException(
              `Ya existe una compra registrada con la factura '${invoiceNumber}'.`,
            )
          : new ConflictException(
              `Purchase invoice ${invoiceNumber} is already registered for supplier ${input.supplierId}`,
            );
      }

      throw error;
    }
  }

  /**
   * P1-5: record multiple distinct insumo lines under a single supplier
   * invoice inside ONE SERIALIZABLE transaction. Insumo rows are locked in
   * deterministic sorted UUID order to prevent deadlocks.
   */
  async recordManualPurchaseBatch(input: {
    tenantId: string;
    supplierId: string;
    invoiceNumber: string;
    fiscalAuthorizationCode?: string;
    currency: Currency;
    invoiceDate: string;
    entryTimestamp: string;
    fxRateMode?: PurchaseFxRateMode;
    bcnRate?: number;
    costIncludesIva?: boolean;
    lines: Array<{
      insumoId: string;
      quantity: number;
      unitCost: number;
      costIncludesIva?: boolean;
      lotCode?: string;
      receivedDate?: string;
      expirationDate?: string;
    }>;
    messageLocale?: PurchaseMessageLocale;
  }) {
    const tenantId = this.requireTenantId(input.tenantId);
    const invoiceNumber = this.requireInvoiceNumber(input.invoiceNumber);
    const messagesInSpanish = input.messageLocale === 'es';

    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException(
        messagesInSpanish
          ? 'La factura debe incluir al menos una línea.'
          : 'Purchase invoice must contain at least one line.',
      );
    }

    const seenInsumoIds = new Set<string>();
    for (const line of input.lines) {
      const normalizedId = line.insumoId.trim();
      if (seenInsumoIds.has(normalizedId)) {
        throw new BadRequestException(
          messagesInSpanish
            ? 'Un mismo insumo no puede repetirse en la misma factura. Consolidá la cantidad en una sola línea.'
            : `Duplicate insumo ${normalizedId} in purchase invoice lines.`,
        );
      }
      seenInsumoIds.add(normalizedId);
    }

    try {
      return await this.dataSource.transaction(
        'SERIALIZABLE',
        async (manager) => {
          await bindTenantContext(manager, tenantId);

          const supplier = await manager.findOne(Supplier, {
            where: {
              id: input.supplierId,
              tenant_id: tenantId,
            },
          });

          if (!supplier) {
            throw messagesInSpanish
              ? new NotFoundException('El proveedor seleccionado no existe.')
              : new NotFoundException(`Supplier ${input.supplierId} not found`);
          }

          // Deterministic lock order to prevent deadlocks across concurrent multi-line invoices.
          const sortedInsumoIds = Array.from(seenInsumoIds).sort((a, b) =>
            a.localeCompare(b),
          );
          const lockedInsumos = new Map<string, Insumo>();
          for (const insumoId of sortedInsumoIds) {
            const insumo = await manager
              .createQueryBuilder(Insumo, 'insumo')
              .setLock('pessimistic_write')
              .where('insumo.id = :insumoId', { insumoId })
              .andWhere('insumo.tenant_id = :tenantId', { tenantId })
              .getOne();
            if (!insumo) {
              throw messagesInSpanish
                ? new NotFoundException('El insumo seleccionado no existe.')
                : new NotFoundException(`Insumo ${insumoId} not found`);
            }
            lockedInsumos.set(insumoId, insumo);
          }

          const entryTimestamp = new Date(input.entryTimestamp);
          const entryDate = toCalendarDay(input.entryTimestamp);
          const invoiceDate = toCalendarDay(input.invoiceDate);

          const results: Array<{
            purchaseDocument: PurchaseDocument;
            insumo: Insumo;
            preview: Awaited<
              ReturnType<InventoryPurchaseService['buildPreview']>
            >;
          }> = [];

          for (const line of input.lines) {
            const insumoId = line.insumoId.trim();
            const insumo = lockedInsumos.get(insumoId);
            if (!insumo) {
              throw messagesInSpanish
                ? new NotFoundException('El insumo seleccionado no existe.')
                : new NotFoundException(`Insumo ${insumoId} not found`);
            }
            const effectiveCostIncludesIva =
              line.costIncludesIva ?? input.costIncludesIva;

            const ivaRatePct = Number(insumo.ivaRatePct ?? 0);
            if (ivaRatePct > 0) {
              if (effectiveCostIncludesIva === undefined) {
                throw messagesInSpanish
                  ? new BadRequestException(
                      `El insumo '${insumo.name}' declara IVA ${ivaRatePct}%. Debe declarar si el costo que carga es neto (sin IVA) o con IVA incluido.`,
                    )
                  : new BadRequestException(
                      `Insumo declares IVA ${ivaRatePct}%. Declare whether the loaded cost is net (without IVA) or IVA-inclusive.`,
                    );
              }
              if (effectiveCostIncludesIva) {
                throw messagesInSpanish
                  ? new BadRequestException(
                      `El costo cargado para '${insumo.name}' trae IVA incluido. Cargue el costo NETO (sin IVA): divida el precio de factura entre ${(1 + ivaRatePct / 100).toFixed(4)} para este insumo con IVA ${ivaRatePct}%.`,
                    )
                  : new BadRequestException(
                      `The loaded cost carries IVA. Load the NET cost (without IVA): divide the invoice price by ${(1 + ivaRatePct / 100).toFixed(4)} for this insumo with IVA ${ivaRatePct}%.`,
                    );
              }
            }

            const existingDocument = await manager.findOne(PurchaseDocument, {
              where: {
                tenant_id: tenantId,
                supplier_id: input.supplierId,
                invoice_number: invoiceNumber,
                insumo_id: insumo.id,
                document_type: 'PURCHASE',
              },
            });

            if (existingDocument) {
              throw messagesInSpanish
                ? new ConflictException(
                    `Ya existe una compra registrada con la factura '${invoiceNumber}' para el proveedor '${supplier.name}' y el insumo '${insumo.name}'.`,
                  )
                : new ConflictException(
                    `Purchase invoice ${invoiceNumber} for insumo ${insumo.id} is already registered for supplier ${input.supplierId}`,
                  );
            }

            const previewInput = {
              tenantId,
              insumoId: insumo.id,
              quantity: line.quantity,
              unitCost: line.unitCost,
              currency: input.currency,
              invoiceDate: input.invoiceDate,
              fxRateMode: input.fxRateMode,
              bcnRate: input.bcnRate,
              lotCode: line.lotCode,
              receivedDate: line.receivedDate,
              expirationDate: line.expirationDate,
            };

            const preview = await this.buildPreview(
              previewInput,
              insumo,
              await this.countExistingBatches(manager, tenantId, insumo.id),
            );

            if (preview.requiresBatchTracking) {
              this.assertBatchMetadata(previewInput, {
                becauseExistingBatches: !insumo.is_perishable,
              });
            }

            const purchaseDocument = manager.create(PurchaseDocument, {
              id: randomUUID(),
              tenant_id: tenantId,
              insumo_id: insumo.id,
              supplier_id: input.supplierId,
              invoice_number: invoiceNumber,
              fiscal_authorization_code:
                input.fiscalAuthorizationCode?.trim() || null,
              invoice_date: invoiceDate,
              entry_date: entryDate,
              entry_timestamp: entryTimestamp,
              quantity: round4(line.quantity),
              unit_cost: round4(line.unitCost),
              currency: input.currency,
              bcn_rate: preview.bcnRate,
              unit_cost_nio: preview.invoiceUnitCostNio,
              projected_cpp_nio: preview.projectedCppNio,
              lot_code: line.lotCode ?? null,
              received_date: line.receivedDate
                ? toCalendarDay(line.receivedDate)
                : null,
              expiration_date: line.expirationDate
                ? toCalendarDay(line.expirationDate)
                : null,
            });
            await manager.save(PurchaseDocument, purchaseDocument);

            insumo.stock = preview.projectedStock;
            insumo.existenciaActual = preview.projectedStock;
            insumo.averageCost = preview.projectedCppNio;
            const savedInsumo = await manager.save(Insumo, insumo);
            await mirrorManagedResaleProductStock(
              manager,
              tenantId,
              savedInsumo,
            );

            const movement = manager.create(InventoryMovement, {
              tenant_id: tenantId,
              insumoId: insumo.id,
              type: MovementType.ENTRADA_COMPRA,
              quantity: preview.entryQuantityConsumption,
              previousStock: preview.previousStock,
              newStock: preview.projectedStock,
              averageCostAfterNio: preview.projectedCppNio,
              unitCostNio: preview.unitCostNio,
              totalCostNio: round4(
                preview.entryQuantityConsumption * preview.unitCostNio,
              ),
              sourceDocumentId: purchaseDocument.id,
              sourceDocumentType: 'PURCHASE',
            });
            await manager.save(InventoryMovement, movement);

            if (preview.requiresBatchTracking) {
              const batch = manager.create(Batch, {
                tenant_id: tenantId,
                insumo_id: insumo.id,
                batch_number: line.lotCode?.trim(),
                received_date: toCalendarDay(line.receivedDate),
                expiration_date: toCalendarDay(line.expirationDate),
                remaining_stock: preview.entryQuantityConsumption,
                cost: preview.unitCostNio,
              });
              await manager.save(Batch, batch);
            }

            results.push({
              purchaseDocument,
              insumo: savedInsumo,
              preview,
            });
          }

          return {
            invoiceNumber,
            supplierId: input.supplierId,
            lineCount: results.length,
            lines: results,
          };
        },
      );
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as QueryFailedDriverError | undefined)?.code ===
          POSTGRES_UNIQUE_VIOLATION
      ) {
        throw messagesInSpanish
          ? new ConflictException(
              `Ya existe una compra registrada con la factura '${invoiceNumber}'.`,
            )
          : new ConflictException(
              `Purchase invoice ${invoiceNumber} is already registered for supplier ${input.supplierId}`,
            );
      }

      throw error;
    }
  }

  async correctPurchase(input: {
    tenantId: string;
    purchaseDocumentId: string;
    reason: string;
    actorUserId?: string;
  }) {
    const tenantId = this.requireTenantId(input.tenantId);
    const reason = this.requireCorrectionReason(input.reason);

    try {
      return await this.dataSource.transaction(
        'SERIALIZABLE',
        async (manager) => {
          await bindTenantContext(manager, tenantId);

          const originalDocument = await manager.findOne(PurchaseDocument, {
            where: {
              id: input.purchaseDocumentId,
              tenant_id: tenantId,
            },
          });

          if (!originalDocument) {
            throw new NotFoundException(
              `Purchase document ${input.purchaseDocumentId} not found`,
            );
          }

          const existingCorrection = await manager.findOne(PurchaseDocument, {
            where: {
              tenant_id: tenantId,
              correction_for_purchase_document_id: originalDocument.id,
            },
          });

          if (existingCorrection) {
            throw new ConflictException(
              `Purchase document ${originalDocument.id} has already been corrected`,
            );
          }

          const originalMovement = await manager.findOne(InventoryMovement, {
            where: {
              tenant_id: tenantId,
              sourceDocumentId: originalDocument.id,
              sourceDocumentType: PURCHASE_DOCUMENT_TYPE.PURCHASE,
            },
          });

          if (!originalMovement) {
            throw new NotFoundException(
              `Purchase movement for document ${originalDocument.id} not found`,
            );
          }

          const insumo = await manager
            .createQueryBuilder(Insumo, 'insumo')
            .setLock('pessimistic_write')
            .where('insumo.id = :insumoId', {
              insumoId: originalDocument.insumo_id,
            })
            .andWhere('insumo.tenant_id = :tenantId', { tenantId })
            .getOne();

          if (!insumo) {
            throw new NotFoundException(
              `Insumo ${originalDocument.insumo_id} not found`,
            );
          }

          const previousStock = round4(Number(insumo.stock));
          const previousCppNio = round4(Number(insumo.averageCost));
          // R10: the valued movement is in CONSUMPTION units while the purchase
          // document is an invoice record in INVOICE units. They only coincide
          // when the insumo's conversion factor is 1.
          const correctedQuantity = round4(-Number(originalMovement.quantity));
          const correctedDocumentQuantity = round4(
            -Number(originalDocument.quantity),
          );
          const correctedTotalCostNio = round4(
            -Number(originalMovement.totalCostNio),
          );
          const newStock = round4(previousStock + correctedQuantity);
          // P0-3: never produce a negative CPP from negative/zero remaining stock.
          const projectedCppNio = (() => {
            if (newStock === 0) return 0;
            if (newStock < 0) return previousCppNio;
            const raw = round4(
              (previousStock * previousCppNio + correctedTotalCostNio) /
                newStock,
            );
            return raw < 0 ? previousCppNio : raw;
          })();

          const correctionDocumentId = randomUUID();
          const correctionDocument = manager.create(PurchaseDocument, {
            id: correctionDocumentId,
            tenant_id: tenantId,
            insumo_id: originalDocument.insumo_id,
            supplier_id: originalDocument.supplier_id,
            invoice_number: `${originalDocument.invoice_number}#CORRECTION-${correctionDocumentId}`,
            document_type: PURCHASE_DOCUMENT_TYPE.CORRECTION,
            correction_reason: reason,
            correction_for_purchase_document_id: originalDocument.id,
            fiscal_authorization_code:
              originalDocument.fiscal_authorization_code,
            invoice_date: originalDocument.invoice_date,
            entry_date: todayCalendarDay(),
            entry_timestamp: new Date(),
            quantity: correctedDocumentQuantity,
            unit_cost: Number(originalDocument.unit_cost),
            currency: originalDocument.currency,
            bcn_rate: Number(originalDocument.bcn_rate),
            unit_cost_nio: Number(originalDocument.unit_cost_nio),
            projected_cpp_nio: projectedCppNio,
            lot_code: originalDocument.lot_code,
            received_date: originalDocument.received_date,
            expiration_date: originalDocument.expiration_date,
          });
          await manager.save(PurchaseDocument, correctionDocument);

          insumo.stock = newStock;
          insumo.existenciaActual = newStock;
          insumo.averageCost = projectedCppNio;
          const savedInsumo = await manager.save(Insumo, insumo);
          await mirrorManagedResaleProductStock(manager, tenantId, savedInsumo);

          const compensatingMovement = manager.create(InventoryMovement, {
            tenant_id: tenantId,
            insumoId: originalMovement.insumoId,
            type: MovementType.ADJUSTMENT,
            quantity: correctedQuantity,
            previousStock,
            newStock,
            averageCostAfterNio: projectedCppNio,
            unitCostNio: Number(originalMovement.unitCostNio),
            totalCostNio: correctedTotalCostNio,
            sourceDocumentId: correctionDocument.id,
            sourceDocumentType: PURCHASE_DOCUMENT_TYPE.CORRECTION,
            compensationForKardexId: originalMovement.id,
            user_id: input.actorUserId,
          });

          const movement = await manager.save(
            InventoryMovement,
            compensatingMovement,
          );

          // P0-2: keep batches.remaining_stock in parity with insumo.stock
          // when reversing a lot-tracked purchase. Clamp each batch at 0 so
          // partially-consumed batches never go negative.
          if (
            originalDocument.lot_code &&
            originalDocument.received_date &&
            originalDocument.expiration_date
          ) {
            const matchingBatches = await manager
              .createQueryBuilder(Batch, 'batch')
              .setLock('pessimistic_write')
              .where('batch.tenant_id = :tenantId', { tenantId })
              .andWhere('batch.insumo_id = :insumoId', {
                insumoId: originalDocument.insumo_id,
              })
              .andWhere('batch.batch_number = :batchNumber', {
                batchNumber: originalDocument.lot_code.trim(),
              })
              .andWhere('batch.received_date = :receivedDate', {
                receivedDate: originalDocument.received_date,
              })
              .andWhere('batch.expiration_date = :expirationDate', {
                expirationDate: originalDocument.expiration_date,
              })
              .orderBy('batch.created_at', 'DESC')
              .getMany();

            let remainingToDeduct = round4(Number(originalMovement.quantity));
            for (const batch of matchingBatches) {
              if (remainingToDeduct <= 0) break;
              const available = Number(batch.remaining_stock);
              if (available <= 0) continue;
              const deduct = Math.min(available, remainingToDeduct);
              batch.remaining_stock = round4(available - deduct);
              remainingToDeduct = round4(remainingToDeduct - deduct);
              await manager.save(Batch, batch);
            }
          }

          return {
            correctionDocument,
            movement,
            insumo: savedInsumo,
          };
        },
      );
    } catch (error) {
      if (
        this.isPostgresUniqueViolation(error, PURCHASE_CORRECTION_UNIQUE_INDEX)
      ) {
        throw new ConflictException(
          `Purchase document ${input.purchaseDocumentId} has already been corrected`,
        );
      }

      throw error;
    }
  }

  private isPostgresUniqueViolation(
    error: unknown,
    constraint?: string,
  ): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }

    const driverError = error.driverError as QueryFailedDriverError | undefined;

    return (
      driverError?.code === POSTGRES_UNIQUE_VIOLATION &&
      (!constraint || driverError.constraint === constraint)
    );
  }

  private requireTenantId(tenantId: string): string {
    const normalizedTenantId = tenantId.trim();

    if (!normalizedTenantId) {
      throw new BadRequestException('tenantId is required');
    }

    return normalizedTenantId;
  }

  private requireInvoiceNumber(invoiceNumber: string): string {
    const normalizedInvoiceNumber = invoiceNumber.trim();

    if (!normalizedInvoiceNumber) {
      throw new BadRequestException('invoiceNumber is required');
    }

    return normalizedInvoiceNumber;
  }

  private requireCorrectionReason(reason: string): string {
    const normalizedReason = reason.trim();

    if (!normalizedReason) {
      throw new BadRequestException('correction reason is required');
    }

    return normalizedReason;
  }

  private async buildPreview(
    input: {
      quantity: number;
      unitCost: number;
      currency: Currency;
      invoiceDate: string;
      fxRateMode?: PurchaseFxRateMode;
      bcnRate?: number;
    },
    insumo: Insumo,
    existingBatchCount: number,
  ): Promise<PurchasePreview> {
    const rateResolution = await this.resolveBcnRate({
      currency: input.currency,
      invoiceDate: input.invoiceDate,
      fxRateMode: input.fxRateMode,
      bcnRate: input.bcnRate,
    });

    // S4 (H1): the insumo declares how many CONSUMPTION units one PURCHASE
    // unit yields. Stock and CPP live in the consumption unit, so both the
    // quantity and the unit cost are converted before they reach the cost
    // calculator — the invoice keeps its own unit and NIO cost untouched.
    const conversionFactor = Number(insumo.conversionFactor ?? 1);
    if (!(conversionFactor > 0)) {
      throw new BadRequestException(
        `Insumo ${insumo.id} has an invalid conversion factor (${insumo.conversionFactor}); expected a positive number of consumption units per purchase unit`,
      );
    }
    const entryQuantityConsumption = round4(input.quantity * conversionFactor);
    const entryUnitCostConsumption = input.unitCost / conversionFactor;
    const invoiceUnitCostNio = round4(
      input.currency === CURRENCY.NIO
        ? input.unitCost
        : input.unitCost * rateResolution.bcnRate,
    );
    const cpp = this.costCalculator.calculatePurchaseCpp({
      currentStock: Number(insumo.stock),
      currentCppNio: Number(insumo.averageCost),
      entryQuantity: entryQuantityConsumption,
      entryUnitCost: entryUnitCostConsumption,
      currency: input.currency,
      bcnRateNio: rateResolution.bcnRate,
    });

    return {
      invoiceDate: input.invoiceDate,
      currency: input.currency,
      bcnRate: rateResolution.bcnRate,
      bcnRateSource: rateResolution.bcnRateSource,
      unitCostNio: cpp.unitCostNio,
      invoiceUnitCostNio,
      entryQuantityConsumption,
      previousCppNio: cpp.previousCppNio,
      projectedCppNio: cpp.projectedCppNio,
      previousStock: cpp.previousStock,
      projectedStock: cpp.projectedStock,
      requiresBatchTracking:
        Boolean(insumo.is_perishable) || existingBatchCount > 0,
    };
  }

  /**
   * Every batch row of the insumo, consumed lots included: a lot whose
   * `remaining_stock` reached 0 is still proof the insumo is tracked by lot,
   * and the outflow guard keeps reading it.
   */
  private countExistingBatches(
    manager: EntityManager,
    tenantId: string,
    insumoId: string,
  ): Promise<number> {
    return manager.count(Batch, {
      where: { tenant_id: tenantId, insumo_id: insumoId },
    });
  }

  private async resolveBcnRate(input: {
    currency: Currency;
    invoiceDate: string;
    fxRateMode?: PurchaseFxRateMode;
    bcnRate?: number;
  }): Promise<{
    bcnRate: number;
    bcnRateSource: string;
  }> {
    if (input.currency === CURRENCY.NIO) {
      return {
        bcnRate: 1,
        bcnRateSource: BCN_RATE_SOURCE.NIO,
      };
    }

    if (
      resolvePurchaseFxRateMode(input.fxRateMode) ===
      PURCHASE_FX_RATE_MODE.OFFICIAL
    ) {
      return {
        bcnRate: round4(
          await this.fxRateResolver.resolveBcnRateByDate(
            this.normalizeOfficialFxInvoiceDate(input.invoiceDate),
          ),
        ),
        bcnRateSource: BCN_RATE_SOURCE.OFFICIAL,
      };
    }

    return {
      bcnRate: this.resolveExplicitBcnRate(input.bcnRate),
      bcnRateSource: BCN_RATE_SOURCE.EXPLICIT,
    };
  }

  private resolveExplicitBcnRate(bcnRate?: number): number {
    if (bcnRate == null || bcnRate <= 0) {
      throw new BadRequestException(
        'USD purchases require an explicit BCN exchange rate',
      );
    }

    return round4(bcnRate);
  }

  private normalizeOfficialFxInvoiceDate(invoiceDate: string): string {
    const trimmedInvoiceDate = invoiceDate.trim();
    const isoDate = trimmedInvoiceDate.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);

    return isoDate ? isoDate[1] : trimmedInvoiceDate;
  }

  private assertBatchMetadata(
    input: {
      lotCode?: string;
      receivedDate?: string;
      expirationDate?: string;
    },
    options: { becauseExistingBatches: boolean } = {
      becauseExistingBatches: false,
    },
  ): void {
    // A lot code of only whitespace is NO lot: it would pass a truthiness check
    // while storing a batch number nobody can read back (#938).
    const lotCode = input.lotCode?.trim();
    if (!lotCode || !input.receivedDate || !input.expirationDate) {
      // #938: two different causes, two different messages. The second one is
      // the case that used to be silent: nothing stopped a purchase from
      // raising the aggregate of an insumo that already carried lots.
      throw new BadRequestException(
        options.becauseExistingBatches
          ? 'This item is already tracked by lot: lotCode, receivedDate, and expirationDate are required so the batch balances do not fall behind the aggregate stock'
          : 'Batch-managed purchases require lotCode, receivedDate, and expirationDate',
      );
    }
  }

  private async loadInsumo(
    manager: EntityManager,
    tenantId: string,
    insumoId: string,
  ): Promise<Insumo> {
    const insumo = await manager.findOne(Insumo, {
      where: { id: insumoId, tenant_id: tenantId },
    });

    if (!insumo) {
      throw new NotFoundException(`Insumo ${insumoId} not found`);
    }

    return insumo;
  }
}
