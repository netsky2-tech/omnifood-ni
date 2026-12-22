import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  Not,
  Repository,
} from 'typeorm';
import { createHash, randomUUID } from 'crypto';
import { LoyaltyLedgerService } from '../../loyalty/services/loyalty-ledger.service';
import { LoyaltyProgram } from '../../loyalty/entities/loyalty-program.entity';
import { CustomerLoyaltyAccountProjection } from '../../loyalty/entities/customer-loyalty-account-projection.entity';
import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { InvoiceItemModifier } from '../entities/invoice-item-modifier.entity';
import { Payment } from '../entities/payment.entity';
import { SyncInvoiceDto, CreateInvoiceItemDto } from '../dto/sync-invoice.dto';
import {
  InventoryMovement,
  MovementType,
} from '../../inventory/entities/inventory-movement.entity';
import { mirrorManagedResaleProductStock } from '../../inventory/services/product-resale-stock-mirror';
import { InventorySyncReceipt } from '../../inventory/entities/inventory-sync-receipt.entity';
import { InventorySyncOutbox } from '../../inventory/entities/inventory-sync-outbox.entity';
import { SyncBatchRecordDto } from '../dto/sync-batch.dto';
import { Promotion } from '../../promotions/entities/promotion.entity';
import { buildPromotionWindowRedemptionCountSql } from '../../promotions/helpers/promotion-eligibility.helper';
import { RecipeService } from '../../inventory/recipe.service';
import {
  BomExplosionService,
  hasSubRecipeComponent,
} from '../../inventory/bom-explosion.service';
import {
  BatchAllocationConflictException,
  drawBatchOutflow,
  drawBatchOutflowPartial,
  restoreBatchInflow,
} from '../../inventory/batch-allocation';
import {
  toCalendarDay,
  todayCalendarDay,
} from '../../../core/database/calendar-day';
import {
  currentLocalDateKey,
  formatLocalDateKey,
  isValidLocalDateKey,
} from '../../../core/reporting/reporting-period';
import { RecipePublicationState } from '../../inventory/entities/recipe-version.entity';
import {
  Insumo,
  NEGATIVE_STOCK_POLICY,
  type NegativeStockPolicy,
} from '../../inventory/entities/insumo.entity';
import { User, UserRole } from '../../identity/entities/user.entity';
import {
  SaleInventoryOutcomeService,
  SaleInventoryDivergenceDetail,
  ValidatedBindingToApply,
  SaleTimeSnapshotValidationResult,
} from './sale-inventory-outcome.service';
import { InventoryDivergence } from '../../inventory/entities/inventory-divergence.entity';
import { TenantFulfillmentRecord } from '../../fulfillment/entities/tenant-fulfillment-record.entity';
import { bindTenantContext } from '../../../core/database/tenant-transaction';
import {
  SystemParametersConfig,
  SystemParametersConfigActiveView,
} from '../../inventory/entities/system-parameters-config.entity';
import {
  CREDIT_NOTE_SERIES_PARAM_KEY,
  FiscalCreditNoteSeriesError,
  parseCreditNoteSeries,
} from '../../onboarding/services/fiscal-config-version.service';
import { CreateAdminCreditNoteDto } from '../dto/admin-credit-note.dto';
import { VoidAdminInvoiceDto } from '../dto/admin-void-invoice.dto';
import { AuditLog } from '../../identity/entities/audit-log.entity';
import { SequenceGapPolicyService } from '../sync-health/sequence-gap-policy.service';

const SCALE_4 = 4;
const CREDIT_NOTE_NO_STOCK_POLICIES = new Set([
  'FINANCIAL_ONLY',
  'WASTE_NO_RESTOCK',
  'MANAGER_REVIEW_HOLD',
]);
const CREDIT_NOTE_RESTOCK_POLICY = 'RESTOCK_ORIGINAL_BOM';
const INVOICE_SOURCE_DOCUMENT_PREFIX = 'invoice:';

const CREDIT_NOTE_AUTH_ROLE_TO_USER_ROLE = {
  manager: UserRole.MANAGER,
  owner: UserRole.OWNER,
} as const satisfies Record<
  NonNullable<SyncInvoiceDto['authorizedByRole']>,
  UserRole
>;

const round4 = (value: number): number => Number(value.toFixed(SCALE_4));

const SYNC_RESULT_STATUS = {
  ACCEPTED: 'ACCEPTED',
  DUPLICATE: 'DUPLICATE',
  STAGED_FUTURE: 'STAGED_FUTURE',
  REJECTED: 'REJECTED',
  BLOCKED_BY_PRIOR_FAILURE: 'BLOCKED_BY_PRIOR_FAILURE',
  IDEMPOTENCY_MISMATCH: 'IDEMPOTENCY_MISMATCH',
} as const;

type SyncResultStatus =
  (typeof SYNC_RESULT_STATUS)[keyof typeof SYNC_RESULT_STATUS];

interface InvoiceItemForPersistence extends Omit<
  CreateInvoiceItemDto,
  'originInvoiceItemId'
> {
  originInvoiceItemId?: string | null;
}

interface InvoiceForPersistence extends Omit<
  SyncInvoiceDto,
  | 'originInvoiceId'
  | 'refundReasonCode'
  | 'refundReasonPolicy'
  | 'authorizedByUserId'
  | 'authorizedByRole'
  | 'items'
> {
  originInvoiceId?: string | null;
  refundReasonCode?: string | null;
  refundReasonPolicy?: SyncInvoiceDto['refundReasonPolicy'] | null;
  authorizedByUserId?: string | null;
  authorizedByRole?: SyncInvoiceDto['authorizedByRole'] | null;
  items: InvoiceItemForPersistence[];
}

export interface SyncBatchResultItem {
  idempotencyKey: string;
  terminalId: string;
  flowType: string;
  sourceSequence: number;
  status: SyncResultStatus;
  retryable: boolean;
  code?: string;
  message?: string;
  inventoryOutcome?: string;
  inventoryOutcomeReason?: Record<string, any> | string | null;
  acknowledgedMovementCorrelationIds?: string[];
  policyVersion?: string;
}

export interface SyncBatchResult {
  received: number;
  processed: number;
  duplicates: number;
  results?: SyncBatchResultItem[];
}

interface SyncStreamKey {
  tenantId: string;
  sourceDeviceId: string;
  flowType: string;
}

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, nestedValue]) => nestedValue !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(
        ([key, nestedValue]) =>
          `${JSON.stringify(key)}:${stableStringify(nestedValue)}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

/**
 * Issue #1124: a copy of the record whose invoice — and each of its items —
 * are fresh objects. The apply path stamps the resolved inventory snapshot
 * onto the items and persists it; doing that on the CALLER's object made its
 * payload hash drift away from the receipt's, so re-syncing the same record
 * in-process answered IDEMPOTENCY_MISMATCH. The apply path only writes those
 * two item fields, so one level of copying is enough.
 */
function withCopiedInvoice(record: SyncBatchRecordDto): SyncBatchRecordDto {
  if (!record.invoice) return record;
  return {
    ...record,
    invoice: {
      ...record.invoice,
      items: record.invoice.items.map((item) => ({ ...item })),
    },
  };
}

export const calculateSyncPayloadHash = (record: SyncBatchRecordDto): string =>
  createHash('sha256')
    .update(
      stableStringify({
        aggregateId: record.aggregateId,
        aggregateType: record.aggregateType,
        documentType: record.documentType,
        eventId: record.eventId,
        flowType: record.flowType,
        fulfillment: record.fulfillment,
        invoice: record.invoice,
        movements: record.movements,
        events: record.events,
        recipeVersionId: record.recipeVersionId,
        topologyRevision: record.topologyRevision,
      }),
    )
    .digest('hex');

/**
 * Normalizes sync timestamps to UTC Date.
 * If candidate already carries a timezone indicator ('Z' or [+-]HH:mm), it is parsed as-is.
 * If candidate lacks a timezone indicator (legacy POS payload emitting local time),
 * it is normalized to America/Managua canonical offset (-06:00), preventing the 6h
 * drift that occurs when UTC servers interpret bare ISO timestamps as UTC.
 */
export function parseFiscalTimestamp(candidate: string | Date | number): Date {
  if (candidate instanceof Date) return candidate;
  if (typeof candidate === 'number') return new Date(candidate);
  const trimmed = String(candidate).trim();
  if (/([Zz]|[+-]\d{2}:?\d{2})$/.test(trimmed)) {
    return new Date(trimmed);
  }
  return new Date(`${trimmed}-06:00`);
}

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  private readonly outcomeService: SaleInventoryOutcomeService;

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Invoice)
    private readonly invoiceRepository: Repository<Invoice>,
    @InjectRepository(InvoiceItem)
    private readonly itemRepository: Repository<InvoiceItem>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepository: Repository<InventoryMovement>,
    @InjectRepository(InventorySyncReceipt)
    private readonly receiptRepository: Repository<InventorySyncReceipt>,
    @InjectRepository(InventorySyncOutbox)
    private readonly outboxRepository: Repository<InventorySyncOutbox>,
    private readonly recipeService: RecipeService,
    private readonly bomExplosionService: BomExplosionService,
    @Optional()
    private readonly saleInventoryOutcomeService?: SaleInventoryOutcomeService,
    // Optional so standalone constructions (tests, replay scripts) keep the
    // pre-policy behaviour: without the policy the stream stays blocked on
    // a lost sequence exactly as before. SalesModule wires it via
    // SyncHealthModule.
    @Optional()
    private readonly sequenceGapPolicy?: SequenceGapPolicyService,
    // T6 (arch §13.4): LOYALTY_LEDGER dispatch rides the ledger service so
    // sync-batch never forks ledger semantics. Optional so standalone
    // constructions (tests, replay scripts) keep booting; without it a
    // LOYALTY_LEDGER record fails closed with a named rejection.
    @Optional()
    private readonly loyaltyLedgerService?: LoyaltyLedgerService,
  ) {
    this.outcomeService =
      this.saleInventoryOutcomeService ??
      new SaleInventoryOutcomeService(this.bomExplosionService);
  }

  async syncInvoices(
    tenantId: string,
    dtos: SyncInvoiceDto[],
    manager?: EntityManager,
    options: { allowCreditNotes?: boolean } = {},
  ): Promise<void> {
    this.assertDirectCreditNoteBoundary(
      dtos,
      options.allowCreditNotes ?? false,
    );
    if (!manager) {
      await this.dataSource.transaction('SERIALIZABLE', async (txManager) => {
        await bindTenantContext(txManager, tenantId);
        await this.syncInvoices(tenantId, dtos, txManager, options);
      });
      return;
    }

    for (const dto of dtos) {
      const persistenceDto = this.normalizeInvoiceProvenanceForPersistence(
        dto,
        options.allowCreditNotes ?? false,
      );
      this.assertCreditNoteReasonAndAuthorization(dto);
      await this.assertCreditNoteAuthorizingActor(tenantId, dto, manager);
      await this.assertContingencyManualReferenceValid(tenantId, dto, manager);
      await this.validateInvoiceRecipeVersions(tenantId, dto);
      const handledDuplicate = await this.skipMatchingCreditNoteReplay(
        tenantId,
        dto,
        manager,
      );
      if (handledDuplicate) continue;
      await this.assertCreditNoteOriginInvoiceIsRegularSale(
        tenantId,
        dto,
        manager,
      );
      await this.assertCreditNoteOriginItemsBelongToOriginInvoice(
        tenantId,
        dto,
        manager,
      );
      // Tenant isolation for items: the POS controls the item `id`
      // (client UUID) and the upsert conflict target is `['id']`. Before
      // persisting, reject any item id that already belongs to another
      // tenant so a colliding id cannot overwrite cross-tenant data.
      await this.assertItemTenantOwnership(tenantId, dto.items ?? [], manager);

      const invoicePayload = {
        ...persistenceDto,
        tenant_id: tenantId,
        created_at: parseFiscalTimestamp(dto.createdAt),
      };

      await this.invoiceRepoFor(manager).upsert(invoicePayload, ['id']);
      if (persistenceDto.items?.length) {
        // SOHO P3 (modifier quantity): the item payload carries a
        // `modifiers` array the item upsert cannot write (no such column,
        // and the @OneToMany cascade only applies to `save`, not `upsert`)
        // — before this change the array was silently ignored and the
        // modifier lines never landed in the cloud. Strip it from the item
        // payload and persist the modifier lines EXPLICITLY, inside THIS
        // SAME SERIALIZABLE transaction: a sale and its modifier rows must
        // commit or roll back together.
        const itemPayloads = persistenceDto.items.map(
          ({ modifiers, ...item }) => ({
            ...item,
            invoiceId: dto.id,
            tenant_id: tenantId,
          }),
        );
        await this.itemRepoFor(manager).upsert(itemPayloads, ['id']);

        const itemIds = persistenceDto.items.map((item) => item.id);
        const modifierRepo = manager.getRepository(InvoiceItemModifier);
        // Deterministic mirror, not append: a re-sync of the same item id
        // (legacy path without an idempotency receipt, or an operator
        // retry) replaces the stored modifier lines with the payload's —
        // so the table can never accumulate duplicates for one item. The
        // DELETE is scoped to THIS invoice's item ids and runs inside the
        // same transaction, so a rollback restores the previous state
        // exactly.
        await modifierRepo.delete({ invoiceItemId: In(itemIds) });
        const modifierRows = persistenceDto.items.flatMap((item) =>
          (item.modifiers ?? []).map((modifier) => ({
            invoiceItemId: item.id,
            name: modifier.name,
            extraPrice: modifier.extraPrice,
            // Absence persists as 1 — the honest default: a modifier line
            // without a quantity IS one unit (the POS's own local default,
            // invoice_item_modifier_entity.dart:30). 0/negative can never
            // reach this code: the DTO rejects them with a named error.
            quantity: modifier.quantity ?? 1,
            // R28: the line's DEVIATION RECORD — which option it carries
            // and what it did to the stock. Absent for a price-only line
            // and for every line written by a terminal that predates R28,
            // so the historical records stay exactly as they are.
            optionId: modifier.optionId ?? null,
            groupId: modifier.groupId ?? null,
            inventoryEffect:
              modifier.inventoryEffect && modifier.inventoryEffect !== 'NONE'
                ? modifier.inventoryEffect
                : null,
            effectInsumoId: modifier.effectInsumoId ?? null,
            effectTargetInsumoId: modifier.effectTargetInsumoId ?? null,
            effectQuantity:
              modifier.effectQuantity === undefined
                ? null
                : modifier.effectQuantity,
            effectFactor:
              modifier.effectFactor === undefined
                ? null
                : modifier.effectFactor,
            // ME-04: the TRUTH of the effect, as the sale resolved it. A
            // pending effect is a sale that happened WITHOUT the inventory
            // movement it announced: the cloud has to be able to see it to
            // reconcile it. Absent for every line whose terminal says
            // nothing (a terminal that predates ME-04), so the historical
            // records stay exactly as they are.
            effectStatus: modifier.effectStatus ?? null,
            effectSkipReason: modifier.effectSkipReason ?? null,
            effectQuantitySource: modifier.effectQuantitySource ?? null,
            effectAuthorizedBy: modifier.effectAuthorizedBy ?? null,
            effectAuthorizationMethod:
              modifier.effectAuthorizationMethod ?? null,
            effectAuthorizationReason:
              modifier.effectAuthorizationReason ?? null,
          })),
        );
        if (modifierRows.length) {
          await modifierRepo.insert(modifierRows);
        }
      }
      if (dto.payments?.length) {
        const paymentPayloads = dto.payments.map((payment) => ({
          ...payment,
          id:
            payment.id && payment.id.trim() !== '' ? payment.id : randomUUID(),
          invoiceId: dto.id,
        }));
        await this.paymentRepoFor(manager).upsert(paymentPayloads, ['id']);
      }
    }
  }

  /**
   * B1c-2 slice A (D-14, #553 part 2): server-side credit-note issuance for
   * the Backoffice. Human JWT transport — the authorizer comes from the
   * principal, never from the body (the DTO rejects spoofed fields with a
   * named 400).
   *
   * Atomicity: ONE SERIALIZABLE transaction binds the tenant context, runs
   * the five credit-note asserts, allocates the next number from the
   * configured series, and INSERTs the document and its items. A failure at
   * any point rolls the whole unit back, so a crash can never burn a series
   * number without committing its credit note (and vice versa).
   *
   * Append-only: INSERT only. The origin invoice is never touched.
   */
  // #519: this endpoint registers the fiscal correction ONLY — it does not
  // execute inventory compensation (appendCreditNoteCompensation is the
  // device sync path). The dashboard hints are fiscal-only accordingly.
  async createAdminCreditNote(
    tenantId: string,
    dto: CreateAdminCreditNoteDto,
    authorizer: { userId: string; role: UserRole },
  ): Promise<{
    id: string;
    number: string;
    originInvoiceId: string;
    originInvoiceNumber: string;
    total: number;
  }> {
    const authorizedByRole =
      authorizer.role === UserRole.MANAGER ? 'manager' : 'owner';

    return this.dataSource.transaction('SERIALIZABLE', async (manager) => {
      await bindTenantContext(manager, tenantId);

      // The assert helpers read the device-sync DTO shape; the admin request
      // is adapted onto it. The authorizer fields are principal-derived.
      const assertTarget = {
        type: 'creditNote',
        originInvoiceId: dto.originInvoiceId,
        refundReasonCode: dto.refundReasonCode,
        items: dto.items.map((item) => ({
          originInvoiceItemId: item.originInvoiceItemId,
          quantity: item.quantity,
        })),
        authorizedByUserId: authorizer.userId,
        authorizedByRole,
      } as unknown as SyncInvoiceDto;

      this.assertCreditNoteReasonAndAuthorization(assertTarget);
      await this.assertCreditNoteAuthorizingActor(
        tenantId,
        assertTarget,
        manager,
      );
      await this.assertCreditNoteOriginInvoiceIsRegularSale(
        tenantId,
        assertTarget,
        manager,
      );
      await this.assertCreditNoteOriginItemsBelongToOriginInvoice(
        tenantId,
        assertTarget,
        manager,
      );

      const origin = await this.invoiceRepoFor(manager).findOne({
        where: { id: dto.originInvoiceId, tenant_id: tenantId },
      });
      if (!origin) {
        throw new BadRequestException(
          'credit-note origin invoice was not found',
        );
      }
      const originItems = await this.itemRepoFor(manager).find({
        where: { invoiceId: dto.originInvoiceId, tenant_id: tenantId },
      });
      const originItemsById = new Map(
        originItems.map((item) => [item.id, item]),
      );

      // Number allocation: fail-closed against the configured series, inside
      // this same transaction (see allocateCreditNoteNumber for the race
      // argument). No series, exhausted series, or malformed config: named
      // error, zero rows written.
      const allocated = await this.allocateCreditNoteNumber(
        manager,
        tenantId,
        authorizer.userId,
      );

      const items = dto.items.map((requested) => {
        const originItem = originItemsById.get(requested.originInvoiceItemId);
        if (!originItem) {
          throw new BadRequestException(
            'credit-note origin invoice item was not found for this tenant',
          );
        }
        const originQuantity = Math.abs(Number(originItem.quantity));
        const refundQuantity = Math.abs(Number(requested.quantity));
        const ratio =
          originQuantity === 0 ? 0 : refundQuantity / originQuantity;
        const total = round4(-Number(originItem.total) * ratio);
        const taxAmount = round4(-Number(originItem.taxAmount) * ratio);
        return {
          tenant_id: tenantId,
          productId: originItem.productId,
          productName: originItem.productName,
          quantity: -refundQuantity,
          unitPrice: originItem.unitPrice,
          originalTaxRate: originItem.originalTaxRate,
          appliedTaxRate: originItem.appliedTaxRate,
          taxAmount,
          total,
          // discount is forced to 0 on a credit-note line: there is no
          // discount amount here, so there is nothing to attribute and
          // discount_origin stays NULL (copying the origin line's discount
          // origin would attribute a discount to a line that has none —
          // NULL, not a fabricated value, is the honest encoding).
          discount: 0,
          notes: dto.notes ?? null,
          originInvoiceItemId: requested.originInvoiceItemId,
        };
      });
      const total = round4(items.reduce((sum, item) => sum + item.total, 0));
      const totalTax = round4(
        items.reduce((sum, item) => sum + item.taxAmount, 0),
      );

      try {
        const creditNoteCreatedAt = new Date();
        const invoiceRepo = manager.getRepository(Invoice);
        const inserted = await invoiceRepo.insert(
          invoiceRepo.create({
            tenant_id: tenantId,
            number: allocated.number,
            created_at: creditNoteCreatedAt,
            userId: authorizer.userId,
            subtotal: round4(total - totalTax),
            totalTax,
            total,
            isCanceled: false,
            paymentStatus: 'pending',
            customerId: origin.customerId ?? null,
            customerName: origin.customerName ?? null,
            customerTaxId: origin.customerTaxId ?? null,
            type: 'creditNote',
            originInvoiceId: dto.originInvoiceId,
            refundReasonCode: dto.refundReasonCode,
            refundReasonPolicy: dto.refundReasonPolicy,
            authorizedByUserId: authorizer.userId,
            authorizedByRole,
            bcnOfficialRate: origin.bcnOfficialRate,
            commercialRate: origin.commercialRate,
            totalUsd:
              origin.commercialRate > 0
                ? round4(total / origin.commercialRate)
                : 0,
          }),
        );
        const creditNoteId = String(inserted.identifiers[0]?.id);

        if (items.length) {
          await manager
            .getRepository(InvoiceItem)
            .insert(
              items.map((item) => ({ ...item, invoiceId: creditNoteId })),
            );
        }

        if (dto.refundReasonPolicy === CREDIT_NOTE_RESTOCK_POLICY) {
          await this.appendAdminCreditNoteInventoryReversal({
            tenantId,
            creditNoteId,
            creditNoteCreatedAt,
            originInvoiceId: dto.originInvoiceId,
            originItemsById,
            requestedItems: dto.items,
            refundReasonPolicy: dto.refundReasonPolicy,
            userId: authorizer.userId,
            manager,
          });
        }

        return {
          id: creditNoteId,
          number: allocated.number,
          originInvoiceId: dto.originInvoiceId,
          originInvoiceNumber: origin.number,
          total,
        };
      } catch (error: unknown) {
        // B0.4 backstop: the (tenant_id, invoice_number) unique constraint
        // makes a duplicate number impossible through the allocator; if it
        // ever fires, surface a named conflict instead of a raw 500.
        if (this.isUniqueViolation(error)) {
          throw new ConflictException(
            'CREDIT_NOTE_NUMBER_CONFLICT: the allocated credit-note number already exists for this tenant',
          );
        }
        throw error;
      }
    });
  }

  /**
   * D-14 / Issue #937: Administrative void of terminal invoices from the Backoffice.
   * Gated to OWNER / MANAGER with SALES_VOID_INVOICE permission.
   *
   * Executes in ONE SERIALIZABLE tenant-bound transaction:
   * 1. Finds the invoice and asserts it is regular, active, and not already canceled.
   * 2. Sets isCanceled = true and records the mandatory voidReason.
   * 3. Reverses inventory in Kardex if prior SALE movements exist for this invoice,
   *    restoring insumo stock and batch inflow without creating phantom stock.
   * 4. Appends a hash-chained audit log entry under WEB_ADMIN device with action ADMIN_INVOICE_VOIDED.
   */
  async voidAdminInvoice(
    tenantId: string,
    invoiceId: string,
    dto: VoidAdminInvoiceDto,
    authorizer: { userId: string; role: UserRole },
  ): Promise<{
    id: string;
    number: string;
    isCanceled: boolean;
    voidReason: string;
  }> {
    return this.dataSource.transaction('SERIALIZABLE', async (manager) => {
      await bindTenantContext(manager, tenantId);

      const invoice = await this.invoiceRepoFor(manager).findOne({
        where: { id: invoiceId, tenant_id: tenantId },
      });
      if (!invoice) {
        throw new NotFoundException(`Invoice '${invoiceId}' was not found`);
      }
      if (invoice.type === 'creditNote') {
        throw new BadRequestException('Cannot void a credit note document');
      }
      if (invoice.isCanceled) {
        throw new ConflictException(
          `Invoice '${invoiceId}' is already canceled`,
        );
      }
      this.assertSameDayManaguaVoid(invoice);

      const effectiveReason = dto.reasonDetail?.trim()
        ? `${dto.reason.trim()} \u2014 ${dto.reasonDetail.trim()}`
        : dto.reason.trim();

      invoice.isCanceled = true;
      invoice.voidReason = effectiveReason;
      await this.invoiceRepoFor(manager).save(invoice);

      // Issue #1136 (S17/D10): the administrative void is the OTHER entry path
      // that transitions an invoice to canceled (the sync SALE_CANCEL is the
      // first one), so it must release the usage quota the same way: period
      // mode re-derives `used_count` from the live (non-canceled) ledger
      // count and accumulated mode decrements by this invoice's own ledger
      // rows. The book stays append-only and untouched; a promotion this
      // invoice never redeemed is a clean no-op.
      await this.rewindPromotionQuotaForVoidedInvoice(
        tenantId,
        invoice.id,
        manager,
      );

      // Inventory compensation: if sale movements exist in Kardex, reverse them
      const movRepo = manager.getRepository(InventoryMovement);
      const existingMovements = await movRepo.find({
        where: {
          tenant_id: tenantId,
          sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${invoice.id}`,
          type: MovementType.SALE,
        },
      });

      for (const mov of existingMovements) {
        const insumo = await manager
          .createQueryBuilder(Insumo, 'insumo')
          .setLock('pessimistic_write')
          .where('insumo.id = :insumoId', { insumoId: mov.insumoId })
          .andWhere('insumo.tenant_id = :tenantId', { tenantId })
          .getOne();

        if (insumo) {
          const returnedQty = Math.abs(Number(mov.quantity));
          const previousStock = Number(insumo.stock);
          const newStock = Number((previousStock + returnedQty).toFixed(4));
          insumo.stock = newStock;
          insumo.existenciaActual = newStock;
          await manager.save(Insumo, insumo);
          await mirrorManagedResaleProductStock(manager, tenantId, insumo);

          const unitCostNio = Number(
            mov.unitCostNio ?? insumo.averageCost ?? 0,
          );
          await movRepo.save(
            movRepo.create({
              tenant_id: tenantId,
              insumoId: mov.insumoId,
              type: MovementType.SALE_CANCEL,
              quantity: returnedQty,
              previousStock,
              newStock,
              averageCostAfterNio: Number(insumo.averageCost ?? 0),
              unitCostNio,
              totalCostNio: Number((returnedQty * unitCostNio).toFixed(4)),
              idempotencyKey: `admin-void:${invoice.id}:${mov.id}`,
              sourceDeviceId: 'WEB_ADMIN',
              sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${invoice.id}`,
              sourceDocumentType: MovementType.SALE_CANCEL,
              compensationForKardexId: mov.id,
              timestamp: new Date(),
              user_id: authorizer.userId,
            }),
          );

          await restoreBatchInflow({
            manager,
            tenantId,
            movementId: String(mov.id),
          });
        }
      }

      // Hash-chained audit trail
      const auditRepo = manager.getRepository(AuditLog);
      const lastLog =
        typeof auditRepo.findOne === 'function'
          ? await auditRepo.findOne({
              where: {
                tenant_id: tenantId,
                device_id: 'WEB_ADMIN',
                user_id: authorizer.userId,
                forensic_status: 'ACTIVE',
              },
              order: { sequence_no: 'DESC' },
            })
          : null;

      const sequenceNo = lastLog ? Number(lastLog.sequence_no) + 1 : 1;
      const prevHash = lastLog?.entry_hash ? lastLog.entry_hash : 'GENESIS';
      const timestamp = new Date();
      const metadata: Record<string, unknown> = {
        invoice_id: invoice.id,
        invoice_number: invoice.number,
        reason: effectiveReason,
        authorized_by_user_id: authorizer.userId,
        authorized_by_role: authorizer.role,
        timestamp: timestamp.toISOString(),
      };

      const action = 'ADMIN_INVOICE_VOIDED';
      const canonicalPayload = `${authorizer.userId}|${action}|WEB_ADMIN|${timestamp.toISOString()}|${sequenceNo}|${prevHash}|null|null|${JSON.stringify(metadata)}`;
      const entryHash = createHash('sha256')
        .update(canonicalPayload)
        .digest('hex');

      const auditEntry = auditRepo.create({
        tenant_id: tenantId,
        user_id: authorizer.userId,
        action,
        target_type: 'invoice',
        target_id: invoice.id,
        device_id: 'WEB_ADMIN',
        sequence_no: sequenceNo,
        prev_hash: prevHash,
        entry_hash: entryHash,
        metodo_autorizacion: 'JWT_ROLE_PERMISSION',
        usuario_autorizador_id: authorizer.userId,
        timestamp,
        metadata,
        forensic_status: 'ACTIVE',
      });
      await auditRepo.save(auditEntry);

      return {
        id: invoice.id,
        number: invoice.number,
        isCanceled: invoice.isCanceled,
        voidReason: invoice.voidReason,
      };
    });
  }

  /**
   * Allocates the next credit-note number from the tenant's configured
   * series (system_parameters, CREDIT_NOTE_SERIES param row). Fail-closed:
   * UNCONFIGURED when the row is absent, INVALID when the stored jsonb is
   * malformed, EXHAUSTED when nextNumber passed endNumber. Never fabricates
   * a default and never falls back to a guessed range (D-16/D-18).
   *
   * Race safety: the sys_parametros_config table is APPEND-ONLY (the
   * trg_sys_parametros_config_immutable trigger rejects UPDATE/DELETE), so
   * an atomic UPDATE ... RETURNING is impossible and supersession is an
   * INSERT of the next version. SELECT ... FOR UPDATE on the governing row
   * does NOT serialize supersession either (a blocked second reader still
   * sees the old row and would compute the same number). The race is
   * resolved by the SERIALIZABLE isolation of the surrounding transaction:
   * two concurrent allocators read the same governing version and both try
   * to supersede it; one commits, the other aborts with 40001 and rolls
   * back allocation AND document together (no number burned).
   */
  private async allocateCreditNoteNumber(
    manager: EntityManager,
    tenantId: string,
    createdBy: string,
  ): Promise<{ number: string; nextNumber: number }> {
    const active = await manager
      .getRepository(SystemParametersConfigActiveView)
      .findOne({
        where: { tenant_id: tenantId, paramKey: CREDIT_NOTE_SERIES_PARAM_KEY },
      });
    if (!active) {
      throw new FiscalCreditNoteSeriesError(
        'FISCAL_CREDIT_NOTE_SERIES_UNCONFIGURED',
        'no CREDIT_NOTE_SERIES row is configured for this tenant; ask the owner to provision it from the Backoffice',
      );
    }
    const parsed = parseCreditNoteSeries(active.paramValue);
    if (parsed.ok === false) {
      throw new FiscalCreditNoteSeriesError(
        parsed.reason as 'FISCAL_CREDIT_NOTE_SERIES_INVALID',
        parsed.detail,
      );
    }
    const series = parsed.series;

    const tableRepo = manager.getRepository(SystemParametersConfig);
    await tableRepo.insert(
      tableRepo.create({
        tenant_id: tenantId,
        paramKey: CREDIT_NOTE_SERIES_PARAM_KEY,
        paramValue: {
          ...(series.prefix !== undefined ? { prefix: series.prefix } : {}),
          nextNumber: series.nextNumber + 1,
          ...(series.endNumber !== undefined
            ? { endNumber: series.endNumber }
            : {}),
        } as Record<string, unknown>,
        version: active.version + 1,
        effectiveFrom: new Date(),
        isActive: true,
        createdBy,
      }),
    );

    return {
      number: series.prefix
        ? `${series.prefix}${series.nextNumber}`
        : String(series.nextNumber),
      nextNumber: series.nextNumber,
    };
  }

  private async assertContingencyManualReferenceValid(
    tenantId: string,
    dto: SyncInvoiceDto,
    manager: EntityManager,
  ): Promise<void> {
    const rawSeries = dto.contingencyManualSeries;
    const rawNumber = dto.contingencyManualNumber;
    const rawIssuedAt = dto.contingencyManualIssuedAt;

    const anyProvided =
      (rawSeries !== undefined && rawSeries !== null) ||
      (rawNumber !== undefined && rawNumber !== null) ||
      (rawIssuedAt !== undefined && rawIssuedAt !== null);

    if (!anyProvided) {
      return;
    }

    const series = typeof rawSeries === 'string' ? rawSeries.trim() : '';
    const manualNumber = typeof rawNumber === 'string' ? rawNumber.trim() : '';
    const issuedAt = typeof rawIssuedAt === 'string' ? rawIssuedAt.trim() : '';

    if (!series || !manualNumber || !issuedAt) {
      throw new BadRequestException(
        'CONTINGENCY_REF_INCOMPLETE: contingencyManualSeries, contingencyManualNumber, and contingencyManualIssuedAt must all be non-blank when any contingency reference field is provided.',
      );
    }

    if (!isValidLocalDateKey(issuedAt)) {
      throw new BadRequestException(
        'CONTINGENCY_REF_INCOMPLETE: contingencyManualIssuedAt must be a valid YYYY-MM-DD date.',
      );
    }

    const invoiceNumber = (dto.number ?? '').trim();
    const lastDash = invoiceNumber.lastIndexOf('-');
    const invoicePrefix =
      lastDash > 0 ? invoiceNumber.slice(0, lastDash).trim() : null;

    if (
      (invoicePrefix && series.toUpperCase() === invoicePrefix.toUpperCase()) ||
      manualNumber.toUpperCase() === invoiceNumber.toUpperCase() ||
      `${series}-${manualNumber}`.toUpperCase() === invoiceNumber.toUpperCase()
    ) {
      throw new BadRequestException(
        'CONTINGENCY_SERIES_COLLISION: Manual contingency series/number must be distinct from the computerized DGI invoice series and number (DT 09-2007 3.3.a).',
      );
    }

    const paramRepo = manager.getRepository(SystemParametersConfigActiveView);
    if (paramRepo && typeof paramRepo.findOne === 'function') {
      const dgiPrefixParam = await paramRepo.findOne({
        where: {
          tenant_id: tenantId,
          paramKey: In(['dgi_prefix', 'DGI_PREFIX']),
        },
      });
      const rawParamValue = dgiPrefixParam?.paramValue;
      let configuredPrefix: string | null = null;
      if (typeof rawParamValue === 'string') {
        configuredPrefix = rawParamValue.trim();
      } else if (
        rawParamValue &&
        typeof rawParamValue === 'object' &&
        !Array.isArray(rawParamValue)
      ) {
        const obj = rawParamValue;
        const candidate = obj.prefix ?? obj.value ?? obj.dgi_prefix;
        if (typeof candidate === 'string') {
          configuredPrefix = candidate.trim();
        }
      }
      if (
        configuredPrefix &&
        series.toUpperCase() === configuredPrefix.toUpperCase()
      ) {
        throw new BadRequestException(
          'CONTINGENCY_SERIES_COLLISION: Manual contingency series cannot match the tenant configured DGI prefix (DT 09-2007 3.3.a).',
        );
      }
    }
  }

  async findAll(
    tenantId: string,
    options?: { contingencyOnly?: boolean },
  ): Promise<Invoice[]> {
    return this.withTenantBoundTransaction(tenantId, async (manager) =>
      this.invoiceRepoFor(manager).find({
        where: options?.contingencyOnly
          ? { tenant_id: tenantId, contingencyManualSeries: Not(IsNull()) }
          : { tenant_id: tenantId },
        relations: ['items', 'items.modifiers', 'payments'],
        order: { created_at: 'DESC' },
      }),
    );
  }

  async findOne(tenantId: string, id: string): Promise<Invoice | null> {
    return this.withTenantBoundTransaction(tenantId, async (manager) =>
      this.invoiceRepoFor(manager).findOne({
        where: { id, tenant_id: tenantId },
        relations: ['items', 'items.modifiers', 'payments'],
      }),
    );
  }

  async syncBatch(
    tenantId: string,
    records: SyncBatchRecordDto[],
  ): Promise<SyncBatchResult> {
    const creditNoteFlowTypeErrors =
      this.rejectCreditNotesMissingFlowType(records);
    if (creditNoteFlowTypeErrors.length === records.length) {
      return {
        received: records.length,
        processed: 0,
        duplicates: 0,
        results: creditNoteFlowTypeErrors,
      };
    }

    if (!records.some((record) => record.flowType)) {
      return this.syncLegacyBatch(tenantId, records);
    }

    const ordered = [...records].sort(
      (a, b) => a.sourceSequence - b.sourceSequence,
    );
    let processed = 0;
    let duplicates = 0;
    const results: SyncBatchResultItem[] = [];
    const blockedStreams = new Set<string>();

    for (const record of ordered) {
      const flowType = record.flowType ?? 'inventory';
      const streamKey = this.buildStreamKey({
        tenantId,
        sourceDeviceId: record.sourceDeviceId,
        flowType,
      });
      const payloadHash = calculateSyncPayloadHash(record);

      if (record.documentType === 'CREDIT_NOTE' && !record.flowType) {
        results.push(
          this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CREDIT_NOTE_FLOW_TYPE_REQUIRED',
            retryable: false,
            message:
              'CREDIT_NOTE records require deterministic flowType until backend replay is implemented',
          }),
        );
        blockedStreams.add(streamKey);
        continue;
      }

      const creditNoteBoundaryError =
        this.resolveRecordCreditNoteBoundaryError(record);
      if (creditNoteBoundaryError) {
        results.push(
          this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: creditNoteBoundaryError.code,
            retryable: false,
            message: creditNoteBoundaryError.message,
          }),
        );
        blockedStreams.add(streamKey);
        continue;
      }

      const unsupportedCreditNoteError =
        this.resolveUnsupportedCreditNoteStockBehavior(record);
      if (unsupportedCreditNoteError) {
        results.push(
          this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: unsupportedCreditNoteError.code,
            retryable: false,
            message: unsupportedCreditNoteError.message,
          }),
        );
        blockedStreams.add(streamKey);
        continue;
      }

      const existingByKey = await this.withTenantBoundTransaction(
        tenantId,
        async (manager) =>
          this.receiptRepoFor(manager).findOne({
            where: {
              tenant_id: tenantId,
              idempotency_key: record.idempotencyKey,
            },
          }),
      );
      if (existingByKey) {
        if (existingByKey.payload_hash !== payloadHash) {
          results.push(
            this.buildResult(record, SYNC_RESULT_STATUS.IDEMPOTENCY_MISMATCH, {
              code: 'CRITICAL_PAYLOAD_MISMATCH',
              message:
                'Idempotency key was reused with a different payload hash.',
              retryable: false,
            }),
          );
          continue;
        }
        duplicates += 1;
        results.push(
          this.replayDuplicate(existingByKey, record, 'DUPLICATE_REPLAY'),
        );
        this.logger.log(
          `[SYNC-DUPLICATE] tenant=${tenantId} device=${record.sourceDeviceId} flow=${flowType} seq=${record.sourceSequence} idempotencyKey=${record.idempotencyKey} code=DUPLICATE_REPLAY`,
        );
        continue;
      }
      const existingBySequence = await this.withTenantBoundTransaction(
        tenantId,
        async (manager) =>
          this.receiptRepoFor(manager).findOne({
            where: {
              tenant_id: tenantId,
              source_device_id: record.sourceDeviceId,
              flow_type: flowType,
              source_sequence: String(record.sourceSequence),
            },
          }),
      );
      if (existingBySequence) {
        if (existingBySequence.payload_hash !== payloadHash) {
          results.push(
            this.buildResult(record, SYNC_RESULT_STATUS.IDEMPOTENCY_MISMATCH, {
              code: 'CRITICAL_SEQUENCE_PAYLOAD_MISMATCH',
              retryable: false,
            }),
          );
          continue;
        }
        duplicates += 1;
        results.push(
          this.replayDuplicate(
            existingBySequence,
            record,
            'DUPLICATE_SEQUENCE_REPLAY',
          ),
        );
        this.logger.log(
          `[SYNC-DUPLICATE] tenant=${tenantId} device=${record.sourceDeviceId} flow=${flowType} seq=${record.sourceSequence} idempotencyKey=${record.idempotencyKey} code=DUPLICATE_SEQUENCE_REPLAY`,
        );
        continue;
      }

      if (blockedStreams.has(streamKey)) {
        results.push(
          this.buildResult(
            record,
            SYNC_RESULT_STATUS.BLOCKED_BY_PRIOR_FAILURE,
            {
              code: `WAITING_FOR_SEQUENCE_${record.sourceSequence - 1}`,
              retryable: true,
            },
          ),
        );
        continue;
      }

      const expectedSequence = await this.resolveExpectedSequence(
        tenantId,
        record.sourceDeviceId,
        flowType,
      );

      if (record.sourceSequence > expectedSequence) {
        // Sequence-gap policy: before staging forever, check whether the
        // block (age of the oldest staged row above the watermark) is old
        // enough to declare the missing sequences unrecoverable. A declared
        // gap advances the watermark to this record's sequence, so the
        // record is applied instead of staged.
        const gapDeclared = this.sequenceGapPolicy
          ? await this.sequenceGapPolicy.declareGapIfBlocked({
              tenantId,
              sourceDeviceId: record.sourceDeviceId,
              flowType,
              expectedSequence,
              incomingSequence: record.sourceSequence,
            })
          : false;
        if (gapDeclared) {
          // Fall through to the apply path below: the fill receipts make
          // this record the new watermark and the device's own retry loop
          // drains the staged rows above it.
        } else {
          const lag = record.sourceSequence - expectedSequence;
          this.logger.warn(
            `[SYNC-LAG] tenant=${tenantId} device=${record.sourceDeviceId} flow=${flowType} expected=${expectedSequence} received=${record.sourceSequence} lag=${lag}`,
          );
          const stagedConflict = await this.stageFutureRecord(
            tenantId,
            record,
            payloadHash,
          );
          if (stagedConflict) {
            results.push(stagedConflict);
            continue;
          }
          results.push(
            this.buildResult(record, SYNC_RESULT_STATUS.STAGED_FUTURE, {
              code: `WAITING_FOR_SEQUENCE_${expectedSequence}`,
              retryable: true,
            }),
          );
          continue;
        }
      }

      if (record.sourceSequence < expectedSequence) {
        results.push(
          this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: `SEQUENCE_BEHIND_EXPECTED_${expectedSequence}`,
            retryable: true,
          }),
        );
        continue;
      }

      const applied = await this.applyExpectedRecord(
        tenantId,
        record,
        payloadHash,
      );
      results.push(applied.result);
      if (!applied.accepted) {
        blockedStreams.add(streamKey);
        continue;
      }
      processed += 1;
      const drained = await this.drainStagedFutureRecords(
        tenantId,
        record.sourceDeviceId,
        flowType,
        record.sourceSequence + 1,
      );
      if (drained.length > 0) {
        this.logger.log(
          `[SYNC-DRAIN] tenant=${tenantId} device=${record.sourceDeviceId} flow=${flowType} drainedCount=${drained.length}`,
        );
      }
      processed += drained.filter(
        (item) => item.status === SYNC_RESULT_STATUS.ACCEPTED,
      ).length;
      results.push(...drained);
    }
    return { received: records.length, processed, duplicates, results };
  }

  private async syncLegacyBatch(
    tenantId: string,
    records: SyncBatchRecordDto[],
  ): Promise<SyncBatchResult> {
    const ordered = [...records].sort(
      (a, b) => a.sourceSequence - b.sourceSequence,
    );
    let processed = 0;
    let duplicates = 0;
    const results: SyncBatchResultItem[] = [];
    for (const record of ordered) {
      const creditNoteBoundaryError =
        this.resolveRecordCreditNoteBoundaryError(record);
      if (creditNoteBoundaryError) {
        results.push(
          this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: creditNoteBoundaryError.code,
            retryable: false,
            message: creditNoteBoundaryError.message,
          }),
        );
        continue;
      }

      const unsupportedCreditNoteError =
        this.resolveUnsupportedLegacyCreditNoteRecord(record) ??
        this.resolveUnsupportedCreditNoteStockBehavior(record);
      if (unsupportedCreditNoteError) {
        results.push(
          this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: unsupportedCreditNoteError.code,
            retryable: false,
            message: unsupportedCreditNoteError.message,
          }),
        );
        continue;
      }

      const existingByKey = await this.withTenantBoundTransaction(
        tenantId,
        async (manager) =>
          this.receiptRepoFor(manager).findOne({
            where: {
              tenant_id: tenantId,
              idempotency_key: record.idempotencyKey,
            },
          }),
      );
      if (existingByKey) {
        const payloadHash = calculateSyncPayloadHash(record);
        if (existingByKey.payload_hash !== payloadHash) {
          results.push(
            this.buildResult(record, SYNC_RESULT_STATUS.IDEMPOTENCY_MISMATCH, {
              code: 'CRITICAL_PAYLOAD_MISMATCH',
              message:
                'Idempotency key was reused with a different payload hash.',
              retryable: false,
            }),
          );
          continue;
        }
        duplicates += 1;
        continue;
      }
      const existingBySequence = await this.withTenantBoundTransaction(
        tenantId,
        async (manager) =>
          this.receiptRepoFor(manager).findOne({
            where: {
              tenant_id: tenantId,
              source_device_id: record.sourceDeviceId,
              source_sequence: String(record.sourceSequence),
            },
          }),
      );
      if (existingBySequence) {
        const payloadHash = calculateSyncPayloadHash(record);
        if (existingBySequence.payload_hash !== payloadHash) {
          results.push(
            this.buildResult(record, SYNC_RESULT_STATUS.IDEMPOTENCY_MISMATCH, {
              code: 'CRITICAL_SEQUENCE_PAYLOAD_MISMATCH',
              retryable: false,
            }),
          );
          continue;
        }
        duplicates += 1;
        continue;
      }

      await this.dataSource.transaction('SERIALIZABLE', async (manager) => {
        await bindTenantContext(manager, tenantId);
        if (record.documentType === 'SALE_CANCEL' && record.invoice?.id) {
          const existingForCancel = await this.invoiceRepoFor(manager).findOne({
            where: { id: record.invoice.id, tenant_id: tenantId },
          });
          if (existingForCancel && !existingForCancel.isCanceled) {
            this.assertSameDayManaguaVoid(existingForCancel);
          }
        }
        if (record.invoice) {
          await this.validateInvoiceRecipeVersions(
            tenantId,
            record.invoice,
            record.recipeVersionId,
          );
          await this.syncInvoices(tenantId, [record.invoice], manager, {
            allowCreditNotes: record.documentType === 'CREDIT_NOTE',
          });
        }
        const declaredDivergences = await this.appendInventoryDeltas(
          tenantId,
          record,
          manager,
        );
        // FD-01: the divergence does not make the record a failure, it says
        // what did not add up — and it travels with the receipt.
        const effectiveReason =
          declaredDivergences.length > 0
            ? {
                code: 'INVENTORY_DIVERGENCE_DECLARED',
                lines: declaredDivergences.map((d) => d.insumoId),
                divergences: declaredDivergences,
              }
            : null;
        const effectiveOutcome = effectiveReason
          ? 'APPLIED_WITH_DIVERGENCE'
          : 'APPLIED';
        const inventoryOutcome = effectiveReason
          ? 'APPLIED_WITH_DIVERGENCE'
          : null;

        await manager.save(
          this.receiptRepository.create({
            tenant_id: tenantId,
            idempotency_key: record.idempotencyKey,
            source_device_id: record.sourceDeviceId,
            flow_type: record.flowType ?? 'inventory',
            source_sequence: String(record.sourceSequence),
            payload_hash: calculateSyncPayloadHash(record),
            result_status: SYNC_RESULT_STATUS.ACCEPTED,
            result_code: effectiveOutcome,
            inventoryOutcome,
            inventoryOutcomeReason: effectiveReason as unknown as Record<
              string,
              any
            > | null,
          }),
        );
      });
      processed += 1;
    }
    return {
      received: records.length,
      processed,
      duplicates,
      ...(results.length ? { results } : {}),
    };
  }

  /**
   * T6 (arch §13.4): dispatches a LOYALTY_LEDGER record's events[] through
   * the shared ledger append core on the CALLER'S tenant-bound SERIALIZABLE
   * manager, so the movements and the batch receipt commit atomically.
   * Ledger-level dedupe (event idempotency_key) and integrity conflicts keep
   * their existing semantics. A payload claiming another tenant fails closed.
   */
  private async appendLoyaltyLedgerRecord(
    tenantId: string,
    record: SyncBatchRecordDto,
    manager: EntityManager,
  ): Promise<void> {
    if (record.documentType !== 'LOYALTY_LEDGER') return;
    if (!this.loyaltyLedgerService) {
      throw new Error(
        'LOYALTY_LEDGER dispatch requires the loyalty ledger service: SalesModule must wire LoyaltyModule',
      );
    }
    for (const event of record.events ?? []) {
      if (event.transaction.tenantId !== tenantId) {
        throw new BadRequestException(
          'LOYALTY_LEDGER event payload tenant does not match the authenticated tenant',
        );
      }

      let programId = event.transaction.loyaltyProgramId;
      const txTypeUpper = event.transaction.transactionType
        ?.trim()
        .toUpperCase();

      // Resolve loyaltyProgramId when missing (same resolution pattern as LoyaltySyncIngestionService)
      if (!programId?.trim()) {
        const activePrograms = await manager
          .getRepository(LoyaltyProgram)
          .find({
            where: { tenant_id: tenantId, status: 'ACTIVE' as never },
            select: { id: true },
          });

        if (activePrograms.length === 1) {
          programId = activePrograms[0].id;
        } else if (activePrograms.length > 1) {
          const projectionRows = await manager
            .getRepository(CustomerLoyaltyAccountProjection)
            .find({
              where: {
                tenant_id: tenantId,
                customer_id: event.transaction.customerId,
              },
              select: { loyalty_program_id: true },
            });
          const customerPrograms = [
            ...new Set(projectionRows.map((r) => r.loyalty_program_id)),
          ];
          if (customerPrograms.length === 1) {
            programId = customerPrograms[0];
          }
        }
      }

      // Check constraint ck_loyalty_tx_type_semantics requires loyalty_program_id when transaction_type = 'earn'.
      // If there is no active loyalty program for this tenant (e.g. corporate B2B clients or no programs created),
      // an earn transaction cannot be attributed to any program. We safely skip the ledger insert so the sync
      // batch is not rejected and does not block the terminal outbox queue.
      if (!programId?.trim() && txTypeUpper === 'EARN') {
        this.logger.log(
          `[SYNC-BATCH] Skipping unattributable EARN event for customer ${event.transaction.customerId}: no active loyalty program in tenant`,
        );
        continue;
      }

      await this.loyaltyLedgerService.appendTransactionInManager(
        {
          tenantId,
          customerId: event.transaction.customerId,
          loyaltyProgramId: programId ?? undefined,
          ticketId: event.transaction.ticketId ?? undefined,
          transactionType: txTypeUpper ?? event.transaction.transactionType,
          units: event.transaction.units,
          origin: event.transaction.origin,
          idempotencyKey: event.idempotency_key,
          sourceEventId: event.event_id,
          actorUserId: event.transaction.actorUserId ?? undefined,
          branchId: event.transaction.branchId ?? undefined,
          terminalId:
            event.transaction.terminalId ??
            record.terminalId ??
            record.sourceDeviceId,
          programVersion: event.transaction.programVersion ?? undefined,
          rewardVersion: event.transaction.rewardVersion ?? undefined,
          commercialSnapshot: event.transaction.commercialSnapshot ?? undefined,
          rewardId: event.transaction.rewardId ?? undefined,
          reason: event.transaction.reason ?? undefined,
          reversalOfTransactionId:
            event.transaction.reversalOfTransactionId ?? undefined,
          occurredAt: new Date(event.transaction.occurredAt),
        },
        manager,
      );
    }
  }

  private buildResult(
    record: SyncBatchRecordDto,
    status: SyncResultStatus,
    options: {
      retryable: boolean;
      code?: string;
      message?: string;
      inventoryOutcome?: string;
      inventoryOutcomeReason?: Record<string, any> | string | null;
      acknowledgedMovementCorrelationIds?: string[];
      policyVersion?: string;
    },
  ): SyncBatchResultItem {
    return {
      idempotencyKey: record.idempotencyKey,
      terminalId: record.sourceDeviceId,
      flowType: record.flowType ?? 'inventory',
      sourceSequence: record.sourceSequence,
      status,
      retryable: options.retryable,
      code: options.code,
      message: options.message,
      inventoryOutcome: options.inventoryOutcome,
      inventoryOutcomeReason: options.inventoryOutcomeReason,
      acknowledgedMovementCorrelationIds:
        options.acknowledgedMovementCorrelationIds,
      policyVersion: options.policyVersion,
    };
  }

  private replayDuplicate(
    r: InventorySyncReceipt,
    rec: SyncBatchRecordDto,
    defCode: string,
  ): SyncBatchResultItem {
    return this.buildResult(rec, SYNC_RESULT_STATUS.DUPLICATE, {
      code: r.inventoryOutcome ?? defCode,
      retryable: false,
      inventoryOutcome: r.inventoryOutcome ?? undefined,
      inventoryOutcomeReason: r.inventoryOutcomeReason ?? undefined,
      acknowledgedMovementCorrelationIds:
        r.acknowledgedCorrelationIds ?? (r.inventoryOutcome ? [] : undefined),
      policyVersion: r.inventoryPolicyVersion ?? undefined,
    });
  }

  private buildStreamKey(key: SyncStreamKey): string {
    return `${key.tenantId}:${key.sourceDeviceId}:${key.flowType}`;
  }

  private rejectCreditNotesMissingFlowType(
    records: SyncBatchRecordDto[],
  ): SyncBatchResultItem[] {
    return records
      .filter(
        (record) => record.documentType === 'CREDIT_NOTE' && !record.flowType,
      )
      .map((record) =>
        this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
          code: 'CREDIT_NOTE_FLOW_TYPE_REQUIRED',
          retryable: false,
          message:
            'CREDIT_NOTE records require deterministic flowType until backend replay is implemented',
        }),
      );
  }

  private async resolveExpectedSequence(
    tenantId: string,
    sourceDeviceId: string,
    flowType: string,
  ): Promise<number> {
    const lastReceipt = await this.withTenantBoundTransaction(
      tenantId,
      async (manager) =>
        this.receiptRepoFor(manager).findOne({
          where: {
            tenant_id: tenantId,
            source_device_id: sourceDeviceId,
            flow_type: flowType,
            result_status: SYNC_RESULT_STATUS.ACCEPTED,
          },
          order: { source_sequence: 'DESC' },
        }),
    );
    return Number(lastReceipt?.source_sequence ?? 0) + 1;
  }

  private async stageFutureRecord(
    tenantId: string,
    record: SyncBatchRecordDto,
    payloadHash: string,
    resultCode = `WAITING_FOR_SEQUENCE_${record.sourceSequence - 1}`,
  ): Promise<SyncBatchResultItem | null> {
    return this.withTenantBoundTransaction(tenantId, async (manager) => {
      const outboxRepository = this.outboxRepoFor(manager);
      const existing = await outboxRepository.findOne({
        where: { tenant_id: tenantId, idempotency_key: record.idempotencyKey },
      });
      if (existing) {
        return this.resolveStagedConflictResult(
          record,
          existing.payload_hash,
          payloadHash,
          'CRITICAL_STAGED_PAYLOAD_MISMATCH',
        );
      }

      const existingBySequence = await this.findStagedStreamSequence(
        tenantId,
        record,
        manager,
      );
      if (existingBySequence) {
        return this.resolveStagedConflictResult(
          record,
          existingBySequence.payload_hash,
          payloadHash,
          'CRITICAL_STAGED_SEQUENCE_PAYLOAD_MISMATCH',
        );
      }

      try {
        await outboxRepository.save(
          outboxRepository.create({
            tenant_id: tenantId,
            idempotency_key: record.idempotencyKey,
            source_device_id: record.sourceDeviceId,
            flow_type: record.flowType ?? 'inventory',
            source_sequence: String(record.sourceSequence),
            document_type: record.documentType,
            payload_hash: payloadHash,
            payload: record as unknown as Record<string, unknown>,
            status: SYNC_RESULT_STATUS.STAGED_FUTURE,
            result_code: resultCode,
          }),
        );
        return null;
      } catch (error: unknown) {
        if (!this.isUniqueViolation(error)) throw error;
        const racedExisting = await outboxRepository.findOne({
          where: {
            tenant_id: tenantId,
            idempotency_key: record.idempotencyKey,
          },
        });
        if (racedExisting) {
          return this.resolveStagedConflictResult(
            record,
            racedExisting.payload_hash,
            payloadHash,
            'CRITICAL_STAGED_PAYLOAD_MISMATCH',
          );
        }
        const racedSequence = await this.findStagedStreamSequence(
          tenantId,
          record,
          manager,
        );
        if (racedSequence) {
          return this.resolveStagedConflictResult(
            record,
            racedSequence.payload_hash,
            payloadHash,
            'CRITICAL_STAGED_SEQUENCE_PAYLOAD_MISMATCH',
          );
        }
        throw error;
      }
    });
  }

  private async findStagedStreamSequence(
    tenantId: string,
    record: SyncBatchRecordDto,
    manager?: EntityManager,
  ): Promise<InventorySyncOutbox | null> {
    return this.outboxRepoFor(manager).findOne({
      where: {
        tenant_id: tenantId,
        source_device_id: record.sourceDeviceId,
        flow_type: record.flowType ?? 'inventory',
        source_sequence: String(record.sourceSequence),
        status: SYNC_RESULT_STATUS.STAGED_FUTURE,
      },
    });
  }

  private resolveStagedConflictResult(
    record: SyncBatchRecordDto,
    existingPayloadHash: string,
    payloadHash: string,
    mismatchCode: string,
  ): SyncBatchResultItem | null {
    if (existingPayloadHash === payloadHash) return null;
    return this.buildResult(record, SYNC_RESULT_STATUS.IDEMPOTENCY_MISMATCH, {
      code: mismatchCode,
      message: 'Staged future record conflicts with a different payload hash.',
      retryable: false,
    });
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === '23505'
    );
  }

  private isCrossTenantItemCollisionError(
    error: unknown,
    message: string,
  ): boolean {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    const table =
      typeof error === 'object' && error !== null && 'table' in error
        ? (error as { table?: unknown }).table
        : undefined;
    const constraint =
      typeof error === 'object' && error !== null && 'constraint' in error
        ? (error as { constraint?: unknown }).constraint
        : undefined;

    return (
      (code === '23505' && constraint === 'PK_invoice_items_id') ||
      (code === '23505' && message.includes('invoice_items')) ||
      (code === '42501' && table === 'invoice_items') ||
      (code === '42501' && message.includes('invoice_items'))
    );
  }

  /**
   * Issue #1136 (S1/S6): per-invoice promotion redemption ledger.
   *
   * Replaces the two aggregate-only `used_count` UPDATEs of #946/#947 (codes)
   * and #1132 (`appliedPromotionIds`) with one flow that writes
   * `promotion_redemptions` AND keeps the counter in lockstep, DENTRO de la
   * misma transacción SERIALIZABLE que aplica la factura (los duplicados y
   * replays salen antes, por idempotency key o por secuencia).
   *
   * Matching contract, unchanged where #946/#947/#1132 already decided it:
   *  - bearer promotions by `code` with `restriction_type = 'bearer'`;
   *  - everything else by `appliedPromotionIds` (UUID-shaped only — junk ids
   *    are dropped with a warning so they never poison an already-receipted
   *    sale), tenant-scoped, no restriction_type filter, and excluding any
   *    promotion the bearer path of the SAME invoice already counts
   *    (anti-double-count D1 of #1132).
   *
   * Cap gate: `(max_uses IS NULL OR used_count < max_uses)` sits inside the
   * INSERT and again inside the UPDATE. A promotion at its cap records NO
   * redemption and NO increment and the sale is still accepted (offline-first,
   * S12 of #1136: "aplicado en terminal pero rechazado en backend por cupo"
   * is simply not counted).
   *
   * Issue #1136 (S8, T3) — cap windows: the gate now has three shapes.
   *  - `max_uses IS NULL` → sin tope (unchanged).
   *  - `max_uses_period IS NULL` → EXACTLY the #947/#1132 accumulated cap:
   *    `used_count < max_uses` (the e2e suites of #947/#1132 seed
   *    `used_count` without redemption rows, so the accumulated shape MUST
   *    NOT switch to the table-derived count).
   *  - `max_uses_period` = 'day' / 'month' → the count of redemptions of
   *    that promotion INSIDE the current window: the calendar window
   *    truncated at Managua local time (America/Managua, the fiscal
   *    timezone), tightened by `max_uses_window_started_at` when an explicit
   *    renewal moved it forward. The ledger (promotion_redemptions) is the
   *    source of truth of that count (D1/S7), so the window self-corrects on
   *    a rollover without a reset job.
   *
   * Issue #1136 follow-up (S17/D10, T10) — "el cupo se consume por canjes de
   * facturas vigentes": the period window count (gate AND re-derived
   * `used_count`) JOINs `invoices` and counts only redemptions of NON-canceled
   * invoices (`is_canceled = false`); the INSERT's invoice EXISTS also rejects
   * an already-canceled invoice, so a voided sale never mints a new ledger
   * row. The book stays append-only: NOTHING here updates or deletes a
   * `promotion_redemptions` row. A `SALE_CANCEL` that transitions the invoice
   * from vigente to anulada IN THIS apply takes the rewind path
   * (rewindPromotionQuotaForVoidedInvoice) instead of the insert path — the
   * promotion ids come from the BOOK, never from the cancel payload; a
   * cancel applied over an ALREADY-canceled invoice is a no-op (idempotent),
   * and in accumulated mode (period NULL) the #947 gate stays
   * `used_count < max_uses` — the void decrements the counter by the
   * invoice's own ledger count, GREATEST(..., 0). Offline semantics (S12/D5,
   * updated by D10/S17): the POS mirror now filters `is_canceled = 0` too,
   * so a terminal never counts a voided sale against its local window.
   *
   * Ordering (S6): the ledger row is inserted first with
   * `INSERT ... ON CONFLICT DO NOTHING RETURNING promotion_id` — the two
   * UNIQUE constraints `(tenant_id, invoice_id, promotion_id)` and
   * `(tenant_id, idempotency_key, promotion_id)` make a replay or a second
   * path over the same promotion a clean no-op — and ONLY the ids the INSERT
   * actually inserted are incremented in `used_count`:
   *   inserted row  <-> used_count + 1
   *   conflict / at cap / unknown id  <-> nothing.
   * The INSERT requires the invoice row to exist for this tenant, so a record
   * that does not persist an invoice (e.g. a void touching only the original
   * invoice) never trips the composite FK and never records a redemption.
   *
   * Observability never throws, same as before: unknown codes/ids, excluded
   * duplicates and cap-reached promotions only log a warning.
   */
  private async recordPromotionRedemptions(
    tenantId: string,
    record: SyncBatchRecordDto,
    invoice: SyncInvoiceDto,
    manager: EntityManager,
    options: { invoiceWasCanceledBeforeApply?: boolean } = {},
  ): Promise<void> {
    // Issue #1136 follow-up (S17/D10): a SALE_CANCEL whose invoice lands
    // canceled never INSERTS new redemptions. If the invoice was already
    // canceled before this apply (a re-applied cancel with a fresh
    // idempotency key), the transition already happened once — a no-op keeps
    // the rewind idempotent (no double decrement). Otherwise this apply IS
    // the vigente→anulada transition: rewind the affected promotions
    // according to the BOOK. The promotion ids come from
    // `promotion_redemptions` (the append-only book), never from the cancel
    // payload, and no ledger row is touched — the cap just stops listening
    // to the voided invoice's canjes.
    if (
      record.documentType === 'SALE_CANCEL' &&
      (invoice.isCanceled ?? false) === true
    ) {
      if (options.invoiceWasCanceledBeforeApply === true) {
        this.logger.debug(
          `Voided invoice already canceled before this apply; promotion ` +
            `quota rewind skipped (tenant ${tenantId})`,
        );
        return;
      }
      await this.rewindPromotionQuotaForVoidedInvoice(
        tenantId,
        invoice.id,
        manager,
      );
      return;
    }

    const codes = (invoice.appliedPromotionCodes ?? [])
      .map((code) => (typeof code === 'string' ? code.trim() : ''))
      .filter((code) => code.length > 0);
    const rawIds = (invoice.appliedPromotionIds ?? [])
      .map((id) => (typeof id === 'string' ? id.trim() : ''))
      .filter((id) => id.length > 0);
    // Promotion ids are backend-generated UUIDs (Promotion.id is
    // `@PrimaryGeneratedColumn('uuid')`). A junk id from an old/buggy client
    // must NOT poison the sale sync: casting a non-uuid to the uuid column
    // throws and would leave the already-receipted sale stuck in a retryable
    // rejection forever, so junk ids are dropped with a warning.
    const uuidShape =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids = rawIds.filter((id) => uuidShape.test(id));
    if (rawIds.length > 0 && ids.length === 0) {
      this.logger.warn(
        `Ignoring ${rawIds.length} appliedPromotionIds value(s) that are not ` +
          `promotion UUIDs (tenant ${tenantId})`,
      );
    }
    if (codes.length === 0 && ids.length === 0) {
      return;
    }

    const invoiceId = typeof invoice.id === 'string' ? invoice.id.trim() : '';
    if (!uuidShape.test(invoiceId)) {
      this.logger.warn(
        `Skipping promotion redemption recording: invoice id is not a UUID ` +
          `(tenant ${tenantId})`,
      );
      return;
    }

    // Resolve which promotions this invoice actually consumed. Two queries
    // mirror the two historical paths, so the matching stays identical.
    const appliedIds = new Set<string>();
    if (codes.length > 0) {
      const bearerRows = await manager
        .createQueryBuilder(Promotion, 'p')
        .select('p.id', 'id')
        .where('p.tenant_id = :tenantId', { tenantId })
        .andWhere('p.code IN (:...codes)', { codes })
        .andWhere("p.restriction_type = 'bearer'")
        .getRawMany<{ id: string }>();
      for (const row of bearerRows) {
        appliedIds.add(row.id);
      }
    }
    if (ids.length > 0) {
      let byId = manager
        .createQueryBuilder(Promotion, 'p')
        .select('p.id', 'id')
        .where('p.tenant_id = :tenantId', { tenantId })
        .andWhere('p.id IN (:...ids)', { ids });
      if (codes.length > 0) {
        // D1 (#1132 verifier advisory): exclude only bearer promotions from
        // the id path; a customer/global convenio whose operational `code`
        // also travelled in appliedPromotionCodes was NOT counted by the
        // bearer path and must count here.
        byId = byId.andWhere(
          "(p.restriction_type IS DISTINCT FROM 'bearer' OR p.code IS NULL OR p.code NOT IN (:...codes))",
          { codes },
        );
      }
      const idRows = await byId.getRawMany<{ id: string }>();
      for (const row of idRows) {
        appliedIds.add(row.id);
      }
    }

    if (appliedIds.size === 0) {
      this.logger.warn(
        `Promotion redemption did not match any promotion ` +
          `(tenant ${tenantId}` +
          `${codes.length > 0 ? `, codes: ${codes.join(', ')}` : ''}` +
          `${ids.length > 0 ? `, ids: ${ids.join(', ')}` : ''}): unknown ` +
          `code/id or non-bearer scope`,
      );
      return;
    }

    const idempotencyKey =
      (typeof record.idempotencyKey === 'string' &&
        record.idempotencyKey.trim()) ||
      `${record.sourceDeviceId}:${record.sourceSequence}`;
    const deviceId =
      typeof record.sourceDeviceId === 'string' &&
      record.sourceDeviceId.trim().length > 0
        ? record.sourceDeviceId.trim()
        : null;
    const sourceSequence =
      typeof record.sourceSequence === 'number' &&
      Number.isFinite(record.sourceSequence)
        ? record.sourceSequence
        : null;

    // One gated INSERT for every resolved promotion, in the same SERIALIZABLE
    // transaction. `ON CONFLICT DO NOTHING` absorbs replay and the two-path
    // overlap; the `EXISTS` on the invoice keeps the composite FK from ever
    // throwing mid-sync — and (S17/D10) rejects an ALREADY-canceled invoice:
    // a voided sale never mints a new ledger row, because its canje must not
    // consume quota in ANY mode (period or accumulated).
    // The cap gate (issue #1136, S8): accumulated (period NULL) keeps the
    // #947 counter shape; 'day'/'month' counts the ledger INSIDE the current
    // window (Managua calendar window tightened by an explicit renewal)
    // restricted to NON-canceled invoices (S17/D10). An unknown period value
    // matches NO branch, so the gate fails closed.
    // Offline semantics (S12/D5): a sale applied on the terminal but rejected
    // here by the cap is still an ACCEPTED sale — no redemption row and no
    // counter move; the difference surfaces in the consumption report, not
    // as a sync failure.
    const windowRedemptionCountSql = buildPromotionWindowRedemptionCountSql(
      'p.tenant_id',
      'p.id',
      'p.max_uses_period',
      'p.max_uses_window_started_at',
    );
    const insertedRows: unknown = await manager.query(
      `INSERT INTO promotion_redemptions
         (tenant_id, promotion_id, invoice_id, source_device_id,
          source_sequence, idempotency_key)
       SELECT p.tenant_id, p.id, $2::uuid, $3::varchar, $4::bigint, $5::varchar
         FROM promotions p
        WHERE p.tenant_id = $1
          AND p.id = ANY($6::uuid[])
          AND (
            p.max_uses IS NULL
            OR (p.max_uses_period IS NULL AND p.used_count < p.max_uses)
            OR (
              p.max_uses_period IN ('day','month')
              AND ${windowRedemptionCountSql} < p.max_uses
            )
          )
          AND EXISTS (
            SELECT 1 FROM invoices i
             WHERE i.id = $2::uuid AND i.tenant_id = $1
               AND i.is_canceled = false
          )
       ON CONFLICT DO NOTHING
       RETURNING promotion_id`,
      [
        tenantId,
        invoiceId,
        deviceId,
        sourceSequence,
        idempotencyKey,
        [...appliedIds],
      ],
    );
    const inserted: Array<{ promotion_id: string }> = Array.isArray(
      insertedRows,
    )
      ? (insertedRows as Array<{ promotion_id: string }>)
      : [];

    const insertedIds = inserted.map((row) => row.promotion_id);
    if (insertedIds.length === 0) {
      this.logger.warn(
        `Promotion redemption inserted no row (tenant ${tenantId}, ids: ` +
          `${[...appliedIds].join(', ')}): replay, already counted, or ` +
          `max_uses cap reached`,
      );
      return;
    }

    // S6: used_count moves ONLY for the promotions whose ledger row was
    // actually inserted, and the atomic cap gate stays inside the UPDATE.
    // Issue #1136 (S8): accumulated mode keeps the #947 `used_count + 1`
    // with its atomic gate; period mode re-derives the counter FROM the
    // ledger (S7 — the table is the source of truth), so the mirror
    // self-corrects on a rollover instead of drifting against it.
    // S17/D10: the period re-derivation counts only NON-canceled invoices,
    // exactly like the gate above.
    await manager.query(
      `UPDATE promotions p
         SET used_count = CASE
               WHEN p.max_uses_period IN ('day','month') THEN ${windowRedemptionCountSql}
               ELSE p.used_count + 1
             END
       WHERE p.tenant_id = $1
         AND p.id = ANY($2::uuid[])
         AND (
           (p.max_uses_period IS NULL
             AND (p.max_uses IS NULL OR p.used_count < p.max_uses))
           OR p.max_uses_period IN ('day','month')
         )`,
      [tenantId, insertedIds],
    );
  }

  /**
   * Issue #1136 follow-up (S17/D10, T10): the cap stops listening to a
   * VOIDED invoice. This runs ONLY when a `SALE_CANCEL` apply transitions
   * the invoice from vigente to anulada (the caller captured the pre-apply
   * `is_canceled` state), inside the SAME SERIALIZABLE transaction that
   * applied the void — so the counter never observes a half-applied void.
   *
   * The book `promotion_redemptions` is append-only and is NEVER touched:
   * the voided invoice's ledger rows stay put as history (the usage report
   * keeps listing them with `invoice_is_canceled = true`). What moves is the
   * materialized `used_count` of the promotions the BOOK says this invoice
   * redeemed (never the cancel payload's codes/ids):
   *  - period mode ('day'/'month'): `used_count` is re-derived from the
   *    ledger counting only NON-canceled invoices inside the current window
   *    (the exact formula the gate uses — S17);
   *  - accumulated mode (period NULL, #947): `used_count` decrements by the
   *    count of the voided invoice's own ledger rows for that promotion,
   *    clamped with GREATEST(..., 0) — the counter is the mirror, the book
   *    stays the truth.
   *
   * A promotion the voided invoice never redeemed (empty book lookup) is a
   * clean no-op. The promotion ids come ONLY from the ledger, so a cancel
   * payload that mentions codes/ids can never mint or move anything here.
   */
  private async rewindPromotionQuotaForVoidedInvoice(
    tenantId: string,
    invoiceId: string | undefined,
    manager: EntityManager,
  ): Promise<void> {
    const trimmed = typeof invoiceId === 'string' ? invoiceId.trim() : '';
    const uuidShape =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidShape.test(trimmed)) {
      this.logger.warn(
        `Skipping promotion quota rewind: voided invoice id is not a UUID ` +
          `(tenant ${tenantId})`,
      );
      return;
    }
    const updatedRows: unknown = await manager.query(
      `UPDATE promotions p
         SET used_count = CASE
               WHEN p.max_uses_period IN ('day','month') THEN (
                 SELECT count(*) FROM promotion_redemptions r
                   JOIN invoices i
                     ON i.id = r.invoice_id
                    AND i.tenant_id = r.tenant_id
                  WHERE r.tenant_id = p.tenant_id
                    AND r.promotion_id = p.id
                    AND i.is_canceled = false
                    AND r.created_at >= GREATEST(
                          (date_trunc(p.max_uses_period,
                             now() AT TIME ZONE 'America/Managua')
                            AT TIME ZONE 'America/Managua'),
                          COALESCE(p.max_uses_window_started_at,
                             '-infinity'::timestamptz))
               )
               ELSE GREATEST(
                      p.used_count
                      - (SELECT count(*) FROM promotion_redemptions r2
                          WHERE r2.tenant_id = p.tenant_id
                            AND r2.promotion_id = p.id
                            AND r2.invoice_id = $2::uuid),
                      0)
             END
       WHERE p.tenant_id = $1
         AND p.id IN (
               SELECT r3.promotion_id FROM promotion_redemptions r3
                WHERE r3.tenant_id = $1 AND r3.invoice_id = $2::uuid
             )
       RETURNING p.id`,
      [tenantId, trimmed],
    );
    const rewound = Array.isArray(updatedRows)
      ? (updatedRows as Array<{ id: string }>)
      : [];
    if (rewound.length === 0) {
      this.logger.log(
        `Voided invoice had no promotion redemptions in the book; nothing ` +
          `to rewind (tenant ${tenantId})`,
      );
      return;
    }
    this.logger.log(
      `Promotion quota rewound for voided invoice (tenant ${tenantId}, ` +
        `promotions: ${rewound.map((row) => row.id).join(', ')})`,
    );
  }

  private async applyExpectedRecord(
    tenantId: string,
    receivedRecord: SyncBatchRecordDto,
    payloadHash: string,
  ): Promise<{ accepted: boolean; result: SyncBatchResultItem }> {
    // Issue #1124: the legacy classifier stamps the resolved inventory
    // snapshot onto `invoice.items` so that the snapshot is PERSISTED, but
    // stamping the CALLER's object left it different from the payload the
    // receipt hashed (`payloadHash`), so an in-process re-sync of the same
    // record answered IDEMPOTENCY_MISMATCH instead of DUPLICATE_REPLAY. From
    // here on the apply path works on a copy of the invoice and of each
    // item: the caller's record stays byte-identical to what it sent.
    const record = withCopiedInvoice(receivedRecord);
    try {
      let v1Outcome: SaleTimeSnapshotValidationResult | null = null;
      // FD-01: the differences declared while applying the inventory. They
      // are declared INSIDE the transaction (with the invoice and the
      // movement) and travel OUT with the result, so the terminal sees them.
      let declaredDivergences: SaleInventoryDivergenceDetail[] = [];
      await this.dataSource.transaction('SERIALIZABLE', async (manager) => {
        await bindTenantContext(manager, tenantId);
        this.assertRecordCreditNoteBoundary(record);
        this.assertSupportedCreditNoteStockBehavior(record);
        // T6 (arch §13.4): ledger movements AND the batch receipt commit in
        // THIS same SERIALIZABLE transaction via the shared ledger append
        // core — never a parallel transport or a split write.
        await this.appendLoyaltyLedgerRecord(tenantId, record, manager);
        const acceptedAt = new Date();
        let invoiceWasCanceledBeforeApply = false;
        if (record.documentType === 'SALE_CANCEL' && record.invoice?.id) {
          const existingForCancel = await this.invoiceRepoFor(manager).findOne({
            where: { id: record.invoice.id, tenant_id: tenantId },
          });
          if (existingForCancel && !existingForCancel.isCanceled) {
            this.assertSameDayManaguaVoid(existingForCancel);
          }
          // Issue #1136 follow-up (S17/D10): capture the PRE-apply cancel
          // state so recordPromotionRedemptions can tell a REAL
          // vigente→anulada transition (rewind the quota once) from a
          // re-applied cancel over an already-canceled invoice (no-op,
          // idempotent). An invoice that does not exist yet is born canceled
          // in this apply — there is nothing in the book to rewind, and the
          // insert path is closed to it (canceled invoices never mint
          // redemptions).
          invoiceWasCanceledBeforeApply =
            existingForCancel?.isCanceled ?? false;
        }
        if (record.invoice) {
          v1Outcome = await this.outcomeService.validateSaleTimeSnapshot(
            tenantId,
            record.invoice,
            manager,
          );

          if (!v1Outcome && record.documentType !== 'CREDIT_NOTE') {
            v1Outcome = await this.outcomeService.classifyLegacySyncTime(
              tenantId,
              record,
              manager,
              acceptedAt,
            );
          }

          // FD-01 (openspec/changes/fiscal-no-se-congela-por-inventario): the
          // negative-stock policy is NO LONGER a pre-check that degrades the
          // outcome. R22 degraded it to APPLIED_INVENTORY_PENDING so the
          // invoice would land — but that left the CLOUD's stock frozen while
          // the TERMINAL's stock had already moved, so the two drifted apart
          // and the drift spread to the whole catalog.
          //
          // Now the movement applies (the goods left the business) and the
          // shortfall is DECLARED as a divergence, in the same transaction as
          // the invoice. The invoice is applied, the stock mirrors the
          // terminal, and the difference is on the tenant's desk.

          const invoiceToSync: SyncInvoiceDto = {
            ...record.invoice,
            ...(v1Outcome
              ? {
                  inventoryPolicyVersion: v1Outcome.policyVersion,
                  inventoryOutcome: v1Outcome.outcome,
                  inventoryOutcomeReason: v1Outcome.reason,
                }
              : {}),
          };

          if (!v1Outcome) {
            await this.validateInvoiceRecipeVersions(
              tenantId,
              record.invoice,
              record.recipeVersionId,
            );
          }

          await this.syncInvoices(tenantId, [invoiceToSync], manager, {
            allowCreditNotes: record.documentType === 'CREDIT_NOTE',
          });
          await this.recordPromotionRedemptions(
            tenantId,
            record,
            invoiceToSync,
            manager,
            { invoiceWasCanceledBeforeApply },
          );
        }
        // FD-01: the differences declared while applying the inventory of
        // this sale. They are collected HERE (the movements are applied after
        // the invoice is persisted) and turned into the outcome.
        declaredDivergences = [];
        if (v1Outcome) {
          // P1-7: apply resolved bindings even when another line on the same
          // ticket is APPLIED_INVENTORY_PENDING.
          if (v1Outcome.bindingsToApply.length > 0) {
            const nextSourceSequence = this.recordSequenceAllocator(record);
            for (const b of v1Outcome.bindingsToApply) {
              const declared = await this.appendV1Movement(
                tenantId,
                record,
                b,
                manager,
                nextSourceSequence,
              );
              declaredDivergences.push(...declared);
            }
          }
        } else {
          const declared = await this.appendInventoryDeltas(
            tenantId,
            record,
            manager,
          );
          declaredDivergences.push(...declared);
        }

        // FD-01: the divergence reason travels with the result AND with the
        // receipt, so the terminal sees it and the audit trail keeps it.
        const divergenceReason =
          declaredDivergences.length > 0
            ? {
                code: 'INVENTORY_DIVERGENCE_DECLARED',
                lines: declaredDivergences.map((d) => d.insumoId),
                divergences: declaredDivergences,
              }
            : null;

        if (divergenceReason && v1Outcome) {
          // P1-7: never overwrite APPLIED_INVENTORY_PENDING with
          // APPLIED_WITH_DIVERGENCE — losing MISSING_PUBLISHED_RECIPE would
          // block retroactive recipe remediation on the pending line(s).
          const isPending = v1Outcome.outcome === 'APPLIED_INVENTORY_PENDING';
          const nextOutcome = isPending
            ? 'APPLIED_INVENTORY_PENDING'
            : 'APPLIED_WITH_DIVERGENCE';
          const nextReason = isPending
            ? {
                ...(v1Outcome.reason ?? {
                  code: 'MISSING_PUBLISHED_RECIPE',
                  lines: [],
                }),
                divergences: declaredDivergences,
              }
            : divergenceReason;
          v1Outcome = {
            ...v1Outcome,
            outcome: nextOutcome,
            reason: nextReason,
          };
          // The invoice is the fiscal record: it carries the truth about its
          // own inventory, so the amendment reaches the invoice too (not only
          // the sync receipt).
          await manager.update(
            Invoice,
            { id: record.invoice.id, tenant_id: tenantId },
            {
              inventoryOutcome: nextOutcome,
              inventoryOutcomeReason: nextReason as unknown as Record<
                string,
                any
              >,
            },
          );
        }

        if (
          record.fulfillment &&
          manager.connection.hasMetadata(TenantFulfillmentRecord)
        ) {
          const parsedLines: Record<string, unknown>[] =
            record.fulfillment.linesPayload != null
              ? typeof record.fulfillment.linesPayload === 'string'
                ? (JSON.parse(record.fulfillment.linesPayload) as Record<
                    string,
                    unknown
                  >[])
                : (record.fulfillment.linesPayload as Record<string, unknown>[])
              : (record.fulfillment.lines ?? []);
          await manager.getRepository(TenantFulfillmentRecord).upsert(
            {
              id: record.fulfillment.id,
              tenant_id: tenantId,
              sale_id: record.fulfillment.saleId ?? record.aggregateId,
              topology_snapshot_id: record.fulfillment.topologySnapshotId,
              topology_revision: record.fulfillment.topologyRevision,
              channel: record.fulfillment.channel,
              route_state: record.fulfillment.routeState,
              delivery_state: record.fulfillment.deliveryState ?? 'PENDING',
              lines_payload: parsedLines,
              synced_at: new Date(),
            },
            ['id'],
          );
        }
        // The effective outcome: the divergence does not make the record a
        // failure, it says what did not add up.
        const effectiveOutcome: string = divergenceReason
          ? 'APPLIED_WITH_DIVERGENCE'
          : v1Outcome
            ? v1Outcome.outcome
            : 'APPLIED';
        const effectiveReason = divergenceReason
          ? divergenceReason
          : v1Outcome
            ? v1Outcome.reason
            : null;
        const inventoryOutcome = divergenceReason
          ? 'APPLIED_WITH_DIVERGENCE'
          : v1Outcome
            ? v1Outcome.outcome
            : null;

        await manager.save(
          this.receiptRepository.create({
            tenant_id: tenantId,
            idempotency_key: record.idempotencyKey,
            source_device_id: record.sourceDeviceId,
            flow_type: record.flowType ?? 'inventory',
            source_sequence: String(record.sourceSequence),
            payload_hash: payloadHash,
            result_status: SYNC_RESULT_STATUS.ACCEPTED,
            result_code: effectiveOutcome,
            inventoryPolicyVersion: v1Outcome ? v1Outcome.policyVersion : null,
            inventoryOutcome,
            inventoryOutcomeReason: effectiveReason as unknown as Record<
              string,
              any
            > | null,
            acknowledgedCorrelationIds: v1Outcome
              ? v1Outcome.acknowledgedMovementCorrelationIds
              : null,
            acceptedAt: v1Outcome ? acceptedAt : null,
          }),
        );
        await this.clearAcceptedHeldCreditNoteRecord(
          tenantId,
          record,
          payloadHash,
          manager,
        );
      });
      // FD-01: the result carries the divergence. The record is ACCEPTED —
      // a difference in the inventory is not a failure of the sale, and it
      // must never read as one to the terminal.
      const effectiveReason =
        declaredDivergences.length > 0
          ? {
              code: 'INVENTORY_DIVERGENCE_DECLARED',
              lines: declaredDivergences.map((d) => d.insumoId),
              divergences: declaredDivergences,
            }
          : (v1Outcome?.reason ?? null);
      const effectiveOutcome =
        declaredDivergences.length > 0
          ? 'APPLIED_WITH_DIVERGENCE'
          : (v1Outcome?.outcome ?? 'APPLIED');

      return {
        accepted: true,
        result: this.buildResult(record, SYNC_RESULT_STATUS.ACCEPTED, {
          code: effectiveOutcome,
          retryable: false,
          inventoryOutcome: effectiveOutcome,
          inventoryOutcomeReason: effectiveReason,
          acknowledgedMovementCorrelationIds:
            v1Outcome?.acknowledgedMovementCorrelationIds,
          policyVersion: v1Outcome?.policyVersion,
        }),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Sync failed';
      const dbErr = error as { code?: string; constraint?: string };
      // The conflicts each get their OWN code. A catch-all used to report
      // every one of them as `LOYALTY_IDEMPOTENCY_CONFLICT` — a LOYALTY
      // code for an INVENTORY conflict — which sent the triage (and the
      // owner) to the points ledger instead of to the batches. The code is
      // what a terminal, a dashboard and a support ticket group by, so it
      // has to name the cause it actually is.
      if (error instanceof BatchAllocationConflictException) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code:
              error.reason === 'BALANCE_INSUFFICIENT'
                ? 'INVENTORY_BATCH_BALANCE_INSUFFICIENT'
                : 'INVENTORY_BATCH_UNKNOWN_SOURCE',
            // NOT retryable: it needs a reconciliation (the batches have to
            // cover the movement), not another attempt.
            retryable: false,
            message,
          }),
        };
      }
      if (
        error instanceof ConflictException &&
        message.includes('CREDIT_NOTE_NUMBER_CONFLICT')
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CREDIT_NOTE_NUMBER_CONFLICT',
            retryable: false,
            message,
          }),
        };
      }
      if (
        error instanceof ConflictException &&
        message.includes('Integrity conflict: idempotency key')
      ) {
        // The loyalty ledger's own conflict: the one case the old catch-all
        // was written for, and the only one it named correctly.
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'LOYALTY_IDEMPOTENCY_CONFLICT',
            retryable: false,
            message,
          }),
        };
      }
      if (error instanceof ConflictException) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            // An unnamed conflict is reported as such: a code that claims
            // a cause we cannot prove is worse than a generic one.
            code: 'SYNC_CONFLICT',
            retryable: false,
            message,
          }),
        };
      }
      if (
        error instanceof BadRequestException &&
        message.includes('CROSS_DAY_VOID_PROHIBITED')
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CROSS_DAY_VOID_PROHIBITED',
            retryable: false,
            message,
          }),
        };
      }
      if (
        error instanceof BadRequestException &&
        message.includes('CONTINGENCY_REF_INCOMPLETE')
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CONTINGENCY_REF_INCOMPLETE',
            retryable: false,
            message,
          }),
        };
      }
      if (
        error instanceof BadRequestException &&
        message.includes('CONTINGENCY_SERIES_COLLISION')
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CONTINGENCY_SERIES_COLLISION',
            retryable: false,
            message,
          }),
        };
      }
      if (
        dbErr?.code === '23505' &&
        (dbErr?.constraint === 'uq_invoices_tenant_contingency_manual_ref' ||
          message.includes('uq_invoices_tenant_contingency_manual_ref'))
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CONTINGENCY_MANUAL_REF_DUPLICATE',
            retryable: false,
            message:
              'Manual contingency invoice reference has already been back-entered for this tenant.',
          }),
        };
      }
      if (
        dbErr?.code === '23514' &&
        (dbErr?.constraint ===
          'chk_invoices_contingency_not_same_as_system_number' ||
          message.includes(
            'chk_invoices_contingency_not_same_as_system_number',
          ))
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CONTINGENCY_SERIES_COLLISION',
            retryable: false,
            message:
              'Manual contingency reference collides with computerized invoice number.',
          }),
        };
      }
      if (
        dbErr?.code === '23514' &&
        (dbErr?.constraint === 'chk_invoices_contingency_manual_ref_complete' ||
          message.includes('chk_invoices_contingency_manual_ref_complete'))
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CONTINGENCY_REF_INCOMPLETE',
            retryable: false,
            message:
              'Manual contingency reference fields must all be non-blank.',
          }),
        };
      }
      if (
        error instanceof BadRequestException &&
        message.includes(
          'LOYALTY_LEDGER event payload tenant does not match the authenticated tenant',
        )
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CROSS_TENANT_LOYALTY_EVENT',
            retryable: false,
            message,
          }),
        };
      }
      if (
        (dbErr?.code === '23505' &&
          (dbErr?.constraint === 'uq_inventory_kardex_sale_correlation' ||
            message.includes('uq_inventory_kardex_sale_correlation'))) ||
        message.includes('Duplicate sale correlation ID')
      ) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'DUPLICATE_SALE_CORRELATION',
            retryable: false,
            message: `Duplicate sale correlation ID: ${message}`,
          }),
        };
      }
      if (this.isCrossTenantItemCollisionError(error, message)) {
        return {
          accepted: false,
          result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
            code: 'CROSS_TENANT_ITEM_ID_COLLISION',
            retryable: false,
            message:
              'Invoice item id already belongs to another tenant; cross-tenant item overwrite is not allowed.',
          }),
        };
      }
      const isCreditNoteBoundaryError =
        error instanceof BadRequestException &&
        message.includes('creditNote invoice type is only valid');
      const isCreditNotePayloadMismatch =
        error instanceof BadRequestException &&
        message.includes(
          'conflicts with an existing credit-note invoice payload',
        );
      const unsupportedCreditNoteError =
        error instanceof BadRequestException
          ? this.resolveCreditNoteUnsupportedErrorFromMessage(message)
          : null;
      const creditNoteOriginError =
        error instanceof BadRequestException
          ? this.resolveCreditNoteOriginErrorFromMessage(message)
          : null;
      const creditNoteAuthorizationError =
        error instanceof BadRequestException
          ? this.resolveCreditNoteAuthorizationErrorFromMessage(message)
          : null;
      if (creditNoteOriginError?.code === 'CREDIT_NOTE_ORIGIN_MISSING') {
        const stagedConflict = await this.stageFutureRecord(
          tenantId,
          record,
          payloadHash,
          'HELD_ORIGIN_MISSING',
        );
        return {
          accepted: false,
          result:
            stagedConflict ??
            this.buildResult(record, SYNC_RESULT_STATUS.STAGED_FUTURE, {
              code: 'HELD_ORIGIN_MISSING',
              retryable: true,
              message,
            }),
        };
      }
      return {
        accepted: false,
        result: this.buildResult(record, SYNC_RESULT_STATUS.REJECTED, {
          code:
            unsupportedCreditNoteError?.code ??
            creditNoteAuthorizationError?.code ??
            creditNoteOriginError?.code ??
            (isCreditNotePayloadMismatch
              ? 'CREDIT_NOTE_PAYLOAD_MISMATCH'
              : isCreditNoteBoundaryError
                ? 'CREDIT_NOTE_DOCUMENT_TYPE_MISMATCH'
                : 'BUSINESS_RULE_VALIDATION'),
          retryable:
            unsupportedCreditNoteError?.retryable ??
            creditNoteAuthorizationError?.retryable ??
            creditNoteOriginError?.retryable ??
            !(isCreditNoteBoundaryError || isCreditNotePayloadMismatch),
          message,
        }),
      };
    }
  }

  private async clearAcceptedHeldCreditNoteRecord(
    tenantId: string,
    record: SyncBatchRecordDto,
    payloadHash: string,
    manager: EntityManager,
  ): Promise<void> {
    if (record.documentType !== 'CREDIT_NOTE') return;

    await this.outboxRepoFor(manager).delete({
      tenant_id: tenantId,
      idempotency_key: record.idempotencyKey,
      document_type: 'CREDIT_NOTE',
      payload_hash: payloadHash,
      status: SYNC_RESULT_STATUS.STAGED_FUTURE,
    });
  }

  private async drainStagedFutureRecords(
    tenantId: string,
    sourceDeviceId: string,
    flowType: string,
    nextSequence: number,
  ): Promise<SyncBatchResultItem[]> {
    const drained: SyncBatchResultItem[] = [];
    let expectedSequence = nextSequence;
    while (true) {
      const staged = await this.withTenantBoundTransaction(
        tenantId,
        async (manager) =>
          this.outboxRepoFor(manager).findOne({
            where: {
              tenant_id: tenantId,
              source_device_id: sourceDeviceId,
              flow_type: flowType,
              source_sequence: String(expectedSequence),
              status: SYNC_RESULT_STATUS.STAGED_FUTURE,
            },
          }),
      );
      if (!staged) return drained;
      const record = staged.payload as unknown as SyncBatchRecordDto;
      const applied = await this.applyExpectedRecord(
        tenantId,
        record,
        staged.payload_hash,
      );
      drained.push(applied.result);
      if (!applied.accepted) return drained;
      await this.withTenantBoundTransaction(tenantId, async (manager) => {
        await this.outboxRepoFor(manager).delete({ id: staged.id });
      });
      expectedSequence += 1;
    }
  }

  private async withTenantBoundTransaction<T>(
    tenantId: string,
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction('SERIALIZABLE', async (manager) => {
      await bindTenantContext(manager, tenantId);
      return operation(manager);
    });
  }

  private assertDirectCreditNoteBoundary(
    dtos: SyncInvoiceDto[],
    allowCreditNotes: boolean,
  ): void {
    if (allowCreditNotes) return;
    if (dtos.some((dto) => this.isCreditNoteInvoice(dto))) {
      throw new BadRequestException(
        'Credit-note invoices must use the batch CREDIT_NOTE sync boundary',
      );
    }
  }

  private assertRecordCreditNoteBoundary(record: SyncBatchRecordDto): void {
    const error = this.resolveRecordCreditNoteBoundaryError(record);
    if (error) throw new BadRequestException(error.message);
  }

  private resolveRecordCreditNoteBoundaryError(
    record: SyncBatchRecordDto,
  ): { code: string; message: string } | null {
    if (record.documentType === 'CREDIT_NOTE') {
      if (!record.invoice) {
        return {
          code: 'CREDIT_NOTE_INVOICE_REQUIRED',
          message: 'CREDIT_NOTE documentType requires an invoice payload',
        };
      }
      if (record.invoice.type !== 'creditNote') {
        return {
          code: 'CREDIT_NOTE_DOCUMENT_TYPE_MISMATCH',
          message: 'CREDIT_NOTE documentType requires invoice.type=creditNote',
        };
      }
      return null;
    }
    if (!record.invoice) return null;
    if (record.invoice.type === 'creditNote') {
      return {
        code: 'CREDIT_NOTE_DOCUMENT_TYPE_MISMATCH',
        message:
          'creditNote invoice type is only valid with CREDIT_NOTE documentType',
      };
    }
    return null;
  }

  private resolveUnsupportedLegacyCreditNoteRecord(
    record: SyncBatchRecordDto,
  ): { code: string; message: string } | null {
    if (record.documentType !== 'CREDIT_NOTE' || record.flowType) return null;
    return {
      code: 'CREDIT_NOTE_FLOW_TYPE_REQUIRED',
      message:
        'CREDIT_NOTE records require deterministic flowType until backend replay is implemented',
    };
  }

  private assertSupportedCreditNoteStockBehavior(
    record: SyncBatchRecordDto,
  ): void {
    const error = this.resolveUnsupportedCreditNoteStockBehavior(record);
    if (error) throw new BadRequestException(error.message);
  }

  private resolveUnsupportedCreditNoteStockBehavior(
    record: SyncBatchRecordDto,
  ): { code: string; message: string } | null {
    if (record.documentType !== 'CREDIT_NOTE') return null;
    if (record.movements?.length) {
      return {
        code: 'CREDIT_NOTE_STOCK_REPLAY_UNSUPPORTED',
        message:
          'CREDIT_NOTE inventory movement deltas are not supported until backend Kardex replay is implemented',
      };
    }
    return null;
  }

  private resolveCreditNoteUnsupportedErrorFromMessage(
    message: string,
  ): { code: string; retryable: boolean } | null {
    if (message.includes('inventory movement deltas are not supported')) {
      return { code: 'CREDIT_NOTE_STOCK_REPLAY_UNSUPPORTED', retryable: false };
    }
    if (message.includes('requires Kardex compensation')) {
      return {
        code: 'CREDIT_NOTE_KARDEX_COMPENSATION_UNSUPPORTED',
        retryable: false,
      };
    }
    return null;
  }

  private resolveCreditNoteOriginErrorFromMessage(
    message: string,
  ): { code: string; retryable: boolean } | null {
    if (message.includes('credit-note origin invoice item')) {
      return { code: 'CREDIT_NOTE_ORIGIN_ITEM_INVALID', retryable: false };
    }
    if (message.includes('duplicate credit-note origin invoice item')) {
      return { code: 'CREDIT_NOTE_ORIGIN_ITEM_INVALID', retryable: false };
    }
    if (message.includes('credit-note origin invoice was not found')) {
      return { code: 'CREDIT_NOTE_ORIGIN_MISSING', retryable: false };
    }
    if (message.includes('requires origin sale Kardex movement snapshots')) {
      return { code: 'CREDIT_NOTE_ORIGIN_MOVEMENT_MISSING', retryable: false };
    }
    if (message.includes('credit-note refund quantity')) {
      return { code: 'CREDIT_NOTE_REFUND_QUANTITY_INVALID', retryable: false };
    }
    if (message.includes('credit-note restock quantity exceeds')) {
      return {
        code: 'CREDIT_NOTE_RESTOCK_QUANTITY_EXCEEDED',
        retryable: false,
      };
    }
    if (message.includes('collides with an existing non-credit invoice')) {
      return { code: 'CREDIT_NOTE_INVOICE_ID_COLLISION', retryable: false };
    }
    return null;
  }

  private resolveCreditNoteAuthorizationErrorFromMessage(
    message: string,
  ): { code: string; retryable: boolean } | null {
    if (message.includes('credit-note authorizing actor')) {
      return { code: 'CREDIT_NOTE_AUTHORIZATION_INVALID', retryable: false };
    }
    if (message.includes('credit-note authorization metadata')) {
      return { code: 'CREDIT_NOTE_AUTHORIZATION_INVALID', retryable: false };
    }
    return null;
  }

  /**
   * `uq_inventory_kardex_source_sequence` allows exactly ONE kardex row per
   * (tenant, device, sales|inventory family, source_sequence), but a single
   * sync record legitimately produces MULTIPLE rows: V1 snapshot replay emits
   * one row per binding, multi-movement deltas one per movement, and credit
   * notes one per compensated origin movement. Stamping the record-level
   * sequence on every row made any multi-row record violate the index and
   * roll back forever (retryable REJECTED loop on the terminal). Only the
   * FIRST kardex row of a record carries the record sequence; the rest carry
   * NULL, which the partial index ignores. Whole-record idempotency stays
   * with the receipt row + transaction, and V1 rows keep the per-binding
   * `uq_inventory_kardex_sale_correlation` guard.
   */
  private recordSequenceAllocator(
    record: SyncBatchRecordDto,
  ): () => string | null {
    let allocated = false;
    return () => {
      if (allocated) return null;
      allocated = true;
      return String(record.sourceSequence);
    };
  }

  private async appendFohMovements(
    tenantId: string,
    record: SyncBatchRecordDto,
    manager: EntityManager,
  ): Promise<SaleInventoryDivergenceDetail[]> {
    const nextSourceSequence = this.recordSequenceAllocator(record);
    const movementType =
      record.documentType === 'SALE_CANCEL'
        ? MovementType.SALE_CANCEL
        : MovementType.SALE;
    const invoice = record.invoice;
    if (!invoice?.items?.length) return [];
    // FD-01: the differences declared while applying this sale.
    const declaredDivergences: SaleInventoryDivergenceDetail[] = [];

    for (const item of invoice.items) {
      const exploded = await this.resolveExplodedMovements(
        tenantId,
        item.productId,
        Math.abs(Number(item.quantity)),
        item.recipeVersionId ?? record.recipeVersionId,
      );
      for (const [insumoId, explodedQuantity] of exploded.entries()) {
        const insumo = await manager
          .createQueryBuilder(Insumo, 'insumo')
          .setLock('pessimistic_write')
          .where('insumo.id = :insumoId', { insumoId })
          .andWhere('insumo.tenant_id = :tenantId', { tenantId })
          .getOne();
        if (!insumo) {
          this.logger.warn(
            `Skipping FOH movement due to unresolved insumo ${insumoId} (policy: reject/log+skip)`,
          );
          continue;
        }

        const compensationForKardexId =
          movementType === MovementType.SALE_CANCEL
            ? await this.resolveCompensatedMovementId(
                manager,
                tenantId,
                insumoId,
                invoice.id,
              )
            : null;

        // Issue #937 / S8: if SALE_CANCEL compensates a sale that never existed in the cloud Kardex,
        // do NOT add phantom stock. Keep quantity = 0 for stock adjustments.
        const isUncompensatedCancel =
          movementType === MovementType.SALE_CANCEL && !compensationForKardexId;

        const normalizedQuantity = isUncompensatedCancel
          ? 0
          : movementType === MovementType.SALE_CANCEL
            ? Math.abs(explodedQuantity)
            : -Math.abs(explodedQuantity);
        const previousStock = Number(insumo.stock);
        const newStock = Number(
          (previousStock + normalizedQuantity).toFixed(4),
        );
        // FD-01: the legacy branch follows the same rule as the live one — in
        // a SALE the policy declares the shortfall instead of rejecting it.
        const declaredShortfall =
          movementType === MovementType.SALE
            ? this.evaluateDeclaredStockShortfall(
                insumo.negativeStockPolicy,
                newStock,
              )
            : 0;
        if (movementType !== MovementType.SALE) {
          this.assertNegativeStockPolicy(
            insumo.negativeStockPolicy,
            newStock,
            insumoId,
            movementType,
          );
        }
        const unitCostNio = round4(Number(insumo.averageCost ?? 0));
        const averageCostAfterNio = round4(Number(insumo.averageCost ?? 0));
        insumo.stock = newStock;
        insumo.existenciaActual = newStock;
        await manager.save(Insumo, insumo);
        await mirrorManagedResaleProductStock(manager, tenantId, insumo);

        const savedMovement = await manager.save(
          this.movementRepository.create({
            tenant_id: tenantId,
            insumoId,
            type: movementType,
            quantity: normalizedQuantity,
            previousStock,
            newStock,
            averageCostAfterNio,
            unitCostNio,
            totalCostNio: Number(
              (Math.abs(normalizedQuantity) * unitCostNio).toFixed(4),
            ),
            idempotencyKey: `${record.idempotencyKey}:${item.id}:${insumoId}`,
            sourceDeviceId: record.sourceDeviceId,
            sourceSequence: nextSourceSequence(),
            sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${invoice.id}`,
            sourceDocumentType: movementType,
            compensationForKardexId,
            originInvoiceItemId:
              movementType === MovementType.SALE ? item.id : null,
            // AG-02: anchor the movement to the sale's business timestamp so
            // COGS attribution aligns with the sale's business date even for
            // delayed offline syncs (spec AP-04 / AC-06 prerequisite).
            timestamp: parseFiscalTimestamp(invoice.createdAt),
            user_id: invoice.userId,
          }),
        );

        // R3 (S6): the legacy no-flowType branch gets the same batch
        // discipline as the live branch, so both keep the aggregate and the
        // batch balances in step.
        if (movementType === MovementType.SALE) {
          // FD-01: the PARTIAL draw (the lots back what they can; the rest is
          // declared). See the live branch for the full rationale.
          const plan = await drawBatchOutflowPartial({
            manager,
            tenantId,
            insumoId,
            quantity: Math.abs(normalizedQuantity),
            operationDay: toCalendarDay(invoice.createdAt),
            movementId: String(savedMovement.id),
          });
          const divergence = await this.declareSaleDivergence({
            tenantId,
            record,
            invoice,
            manager,
            insumoId,
            insumoName: insumo.name ?? insumoId,
            requiredQuantity: Math.abs(normalizedQuantity),
            declaredShortfall,
            lotShortfall: plan.uncovered,
            hasLots: plan.hasLots,
            unitCostNio,
          });
          if (divergence) {
            declaredDivergences.push(divergence);
          }
        } else if (compensationForKardexId) {
          await restoreBatchInflow({
            manager,
            tenantId,
            movementId: String(compensationForKardexId),
          });
        }
      }
    }

    return declaredDivergences;
  }

  private async appendInventoryDeltas(
    tenantId: string,
    record: SyncBatchRecordDto,
    manager: EntityManager,
  ): Promise<SaleInventoryDivergenceDetail[]> {
    if (record.documentType === 'CREDIT_NOTE') {
      await this.appendCreditNoteCompensation(tenantId, record, manager);
      return [];
    }
    if (
      record.documentType === 'SALE' ||
      record.documentType === 'SALE_CANCEL'
    ) {
      return this.appendFohMovements(tenantId, record, manager);
    }
    if (!record.movements?.length) return [];
    const declaredDivergences: SaleInventoryDivergenceDetail[] = [];

    const nextSourceSequence = this.recordSequenceAllocator(record);

    for (const movement of record.movements) {
      const insumo = await manager
        .createQueryBuilder(Insumo, 'insumo')
        .setLock('pessimistic_write')
        .where('insumo.id = :insumoId', { insumoId: movement.insumoId })
        .andWhere('insumo.tenant_id = :tenantId', { tenantId })
        .getOne();
      if (!insumo) {
        this.logger.warn(
          `Skipping delta movement due to unresolved insumo ${movement.insumoId} (policy: reject/log+skip)`,
        );
        continue;
      }

      const previousStock = Number(insumo.stock);
      const delta = Number(movement.quantity);
      const newStock = round4(previousStock + delta);
      this.assertNegativeStockPolicy(
        insumo.negativeStockPolicy,
        newStock,
        movement.insumoId,
        record.documentType as MovementType,
      );
      const previousAverageCostNio = round4(Number(insumo.averageCost ?? 0));
      const unitCostNio = this.resolveDeltaUnitCostNio(
        movement.unitCostNio,
        previousAverageCostNio,
        delta,
      );
      const averageCostAfterNio = this.calculateAverageCostAfterDelta(
        previousStock,
        previousAverageCostNio,
        delta,
        unitCostNio,
      );
      insumo.stock = newStock;
      insumo.existenciaActual = newStock;
      insumo.averageCost = averageCostAfterNio;
      await manager.save(Insumo, insumo);
      await mirrorManagedResaleProductStock(manager, tenantId, insumo);

      if (delta < 0) {
        // R13: an OUTFLOW leaves the aggregate, so the BATCH balances have to
        // leave with it or FEFO keeps reading a balance that is no longer real.
        // A POSITIVE delta means stock appearing with no known lot, and
        // `batches.expiration_date` is NOT NULL, so there is no batch to draw
        // from: that case is open and documented, never approximated here.
        await drawBatchOutflow({
          manager,
          tenantId,
          insumoId: movement.insumoId,
          quantity: Math.abs(delta),
          operationDay: record.invoice
            ? toCalendarDay(record.invoice.createdAt)
            : todayCalendarDay(),
        });
      }

      await manager.save(
        this.movementRepository.create({
          tenant_id: tenantId,
          insumoId: movement.insumoId,
          type: record.documentType as MovementType,
          quantity: delta,
          previousStock,
          newStock,
          averageCostAfterNio,
          unitCostNio,
          totalCostNio: Number((Math.abs(delta) * unitCostNio).toFixed(4)),
          idempotencyKey: `${record.idempotencyKey}:${movement.insumoId}`,
          sourceDeviceId: record.sourceDeviceId,
          sourceSequence: nextSourceSequence(),
          reason: record.invoice?.id ?? record.idempotencyKey,
          sourceDocumentType: record.documentType,
          // The kardex `source_document_id` column is NOT NULL and this insert
          // used to omit it, so EVERY sync batch carrying `movements[]` was
          // rejected with a NOT NULL violation and no delta ever reached the
          // ledger. The document identity is the one this code already treats
          // as the source reference: the invoice it belongs to, prefixed with
          // the house convention (see INVOICE_SOURCE_DOCUMENT_PREFIX), or the
          // sync record's own idempotency key when the delta carries no
          // invoice.
          sourceDocumentId: record.invoice
            ? `${INVOICE_SOURCE_DOCUMENT_PREFIX}${record.invoice.id}`
            : record.idempotencyKey,
          // AG-02: when the sync record carries an invoice, anchor the
          // movement to its business timestamp. Inventory-flow records
          // without an invoice have no business timestamp available; they
          // keep the ingestion-time fallback (CreateInventoryMovementDto
          // deltas carry no timestamp field).
          ...(record.invoice
            ? { timestamp: parseFiscalTimestamp(record.invoice.createdAt) }
            : {}),
          user_id: record.invoice?.userId,
        }),
      );
    }

    return declaredDivergences;
  }

  private async resolveCompensatedMovementId(
    manager: EntityManager,
    tenantId: string,
    insumoId: string,
    invoiceId: string,
  ): Promise<string | null> {
    const original = await manager.findOne(InventoryMovement, {
      where: {
        tenant_id: tenantId,
        insumoId,
        type: MovementType.SALE,
        // The entity exposes `reason` as a getter over `sourceDocumentId`,
        // NOT as a column, so querying `reason` makes TypeORM throw
        // "Property 'reason' was not found in 'InventoryMovement'". The
        // legacy compensation path never reached this line, which is why the
        // defect stayed hidden until the flowType path called it for real.
        sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${invoiceId}`,
      },
      order: { id: 'DESC' },
    });
    return original?.id ?? null;
  }

  private resolveDeltaUnitCostNio(
    unitCostNio: number | undefined,
    previousAverageCostNio: number,
    delta: number,
  ): number {
    if (typeof unitCostNio === 'number') {
      return round4(unitCostNio);
    }

    if (delta > 0) {
      throw new BadRequestException(
        'Inbound synced inventory deltas must include unitCostNio to freeze a valid cost snapshot',
      );
    }

    return previousAverageCostNio;
  }

  private calculateAverageCostAfterDelta(
    previousStock: number,
    previousAverageCostNio: number,
    delta: number,
    unitCostNio: number,
  ): number {
    if (delta <= 0) {
      return previousAverageCostNio;
    }

    const resultingStock = previousStock + delta;
    if (resultingStock === 0) {
      return 0;
    }

    return round4(
      (previousStock * previousAverageCostNio + delta * unitCostNio) /
        resultingStock,
    );
  }

  private async resolveExplodedMovements(
    tenantId: string,
    productId: string,
    orderQuantity: number,
    recipeVersionId?: string,
  ): Promise<Map<string, number>> {
    const resolvedRecipeVersionId = await this.resolveRecipeVersionId(
      tenantId,
      productId,
      recipeVersionId,
    );
    if (!resolvedRecipeVersionId) return new Map([[productId, orderQuantity]]);
    try {
      const snapshot = await this.recipeService.getSnapshot(
        resolvedRecipeVersionId,
        tenantId,
        productId,
      );
      if (!hasSubRecipeComponent(snapshot.components)) {
        return this.bomExplosionService.explode({
          snapshotComponents: snapshot.components,
          orderQuantity,
        });
      }

      return this.bomExplosionService.explodeWithSubRecipes({
        rootProductId: productId,
        rootComponents: snapshot.components,
        orderQuantity,
        resolveSubRecipeComponents: (subRecipeProductId) =>
          this.recipeService.getComponentsForActiveProduct(
            tenantId,
            subRecipeProductId,
          ),
      });
    } catch (error) {
      if (error instanceof NotFoundException) {
        this.logger.warn(
          `[BOM-SKIP] recipeVersionId=${resolvedRecipeVersionId} productId=${productId} — not found; falling back to direct product movement`,
        );
        return new Map([[productId, orderQuantity]]);
      }
      throw error;
    }
  }

  private async resolveRecipeVersionId(
    tenantId: string,
    productId: string,
    recipeVersionId?: string,
  ): Promise<string | null> {
    if (recipeVersionId) {
      const snapshot = await this.recipeService.getSnapshot(
        recipeVersionId,
        tenantId,
        productId,
      );
      if (
        snapshot.recipeVersion?.publication_state ===
        RecipePublicationState.DRAFT
      ) {
        return null;
      }
      return recipeVersionId;
    }

    const activeRecipe = await this.recipeService.findActiveVersion(
      tenantId,
      productId,
    );
    return activeRecipe?.id ?? null;
  }

  private async validateInvoiceRecipeVersions(
    tenantId: string,
    invoice: SyncInvoiceDto,
    recordRecipeVersionId?: string,
  ): Promise<void> {
    for (const item of invoice.items ?? []) {
      if (item.inventorySnapshotVersion === 'SALE_TIME_V1') continue;
      const recipeVersionId = item.recipeVersionId ?? recordRecipeVersionId;
      if (!recipeVersionId) continue;
      try {
        await this.recipeService.getSnapshot(
          recipeVersionId,
          tenantId,
          item.productId,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          this.logger.warn(
            `[RECIPE-SKIP] recipeVersionId=${recipeVersionId} productId=${item.productId} — not found in backend; sale will sync without BOM validation`,
          );
          continue;
        }
        throw error;
      }
    }
  }

  private async appendV1Movement(
    tenantId: string,
    record: SyncBatchRecordDto,
    validatedBinding: ValidatedBindingToApply,
    manager: EntityManager,
    nextSourceSequence: () => string | null,
  ): Promise<SaleInventoryDivergenceDetail[]> {
    // FD-01: the differences declared while applying this binding.
    const declaredDivergences: SaleInventoryDivergenceDetail[] = [];
    const { item, binding, explodedQuantity } = validatedBinding;
    const invoice = record.invoice;
    const movementType =
      record.documentType === 'SALE_CANCEL'
        ? MovementType.SALE_CANCEL
        : MovementType.SALE;

    const insumo = await manager
      .createQueryBuilder(Insumo, 'insumo')
      .setLock('pessimistic_write')
      .where('insumo.id = :insumoId', { insumoId: binding.insumoId })
      .andWhere('insumo.tenant_id = :tenantId', { tenantId })
      .getOne();

    if (!insumo) {
      this.logger.warn(
        `Skipping V1 movement due to unresolved insumo ${binding.insumoId}`,
      );
      return declaredDivergences;
    }

    const compensationForKardexId =
      movementType === MovementType.SALE_CANCEL
        ? await this.resolveCompensatedMovementId(
            manager,
            tenantId,
            binding.insumoId,
            invoice.id,
          )
        : null;

    // Issue #937 / S8: if SALE_CANCEL compensates a sale that never existed in the cloud Kardex,
    // do NOT add phantom stock. Keep quantity = 0 for stock adjustments.
    const isUncompensatedCancel =
      movementType === MovementType.SALE_CANCEL && !compensationForKardexId;

    const normalizedQuantity = isUncompensatedCancel
      ? 0
      : movementType === MovementType.SALE_CANCEL
        ? Math.abs(explodedQuantity)
        : -Math.abs(explodedQuantity);
    const previousStock = Number(insumo.stock);
    const newStock = Number((previousStock + normalizedQuantity).toFixed(4));
    // FD-01: in the SALE path the negative-stock policy no longer REJECTS.
    // The sale happened and the goods left, so the movement applies and the
    // shortfall is declared (a divergence). A cancellation still has to be
    // exact: it restores stock, and a restore that does not fit is a data
    // problem, not a business one.
    const declaredShortfall =
      movementType === MovementType.SALE
        ? this.evaluateDeclaredStockShortfall(
            insumo.negativeStockPolicy,
            newStock,
          )
        : 0;
    if (movementType !== MovementType.SALE) {
      this.assertNegativeStockPolicy(
        insumo.negativeStockPolicy,
        newStock,
        binding.insumoId,
        movementType,
      );
    }
    const unitCostNio = round4(Number(insumo.averageCost ?? 0));
    const averageCostAfterNio = round4(Number(insumo.averageCost ?? 0));

    if (binding.saleCorrelationId) {
      const movRepo = manager.getRepository?.(InventoryMovement);
      const existing = await movRepo?.findOne?.({
        where: {
          tenant_id: tenantId,
          saleCorrelationId: binding.saleCorrelationId,
        },
      });
      if (existing) {
        throw new BadRequestException(
          `Duplicate sale correlation ID '${binding.saleCorrelationId}' in Kardex for tenant '${tenantId}'`,
        );
      }
    }

    insumo.stock = newStock;
    insumo.existenciaActual = newStock;
    await manager.save(Insumo, insumo);
    await mirrorManagedResaleProductStock(manager, tenantId, insumo);

    const savedMovement = await manager.save(
      this.movementRepository.create({
        tenant_id: tenantId,
        insumoId: binding.insumoId,
        type: movementType,
        quantity: normalizedQuantity,
        previousStock,
        newStock,
        averageCostAfterNio,
        unitCostNio,
        totalCostNio: Number(
          (Math.abs(normalizedQuantity) * unitCostNio).toFixed(4),
        ),
        idempotencyKey: binding.saleCorrelationId,
        saleCorrelationId: binding.saleCorrelationId,
        sourceDeviceId: record.sourceDeviceId,
        sourceSequence: nextSourceSequence(),
        sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${invoice.id}`,
        sourceDocumentType: movementType,
        compensationForKardexId,
        originInvoiceItemId:
          movementType === MovementType.SALE ? item.id : null,
        // AG-02: business timestamp of the originating sale invoice.
        timestamp: parseFiscalTimestamp(invoice.createdAt),
        user_id: invoice.userId,
      }),
    );

    // R3 (S6): keep `insumos.stock` and the batch balances in step. A SALE
    // draws the outflow by FEFO and records the trace; a SALE_CANCEL restores
    // the SAME lots from the trace of the movement it compensates.
    if (movementType === MovementType.SALE) {
      // FD-01: the PARTIAL draw. The lots back what they can and the rest is
      // declared, instead of the whole outflow being rejected — a rejection
      // here blocked the fiscal stream and froze the terminal's sequence.
      const plan = await drawBatchOutflowPartial({
        manager,
        tenantId,
        insumoId: binding.insumoId,
        quantity: Math.abs(normalizedQuantity),
        operationDay: toCalendarDay(invoice.createdAt),
        movementId: String(savedMovement.id),
      });
      const divergence = await this.declareSaleDivergence({
        tenantId,
        record,
        invoice,
        manager,
        insumoId: binding.insumoId,
        insumoName: insumo.name ?? binding.insumoId,
        requiredQuantity: Math.abs(normalizedQuantity),
        declaredShortfall,
        lotShortfall: plan.uncovered,
        hasLots: plan.hasLots,
        unitCostNio,
      });
      if (divergence) {
        declaredDivergences.push(divergence);
      }
    } else if (compensationForKardexId) {
      await restoreBatchInflow({
        manager,
        tenantId,
        movementId: String(compensationForKardexId),
      });
    }

    return declaredDivergences;
  }

  /**
   * FD-01: how much of the sale the tenant's own stock declaration could not
   * cover.
   *
   * `ALLOW_TEMPORARY` is the tenant's DECLARED permission to sell beyond the
   * stock it declared, so it is not a shortfall — it is the policy working as
   * configured. Under `RESTRICT` the shortfall IS a breach of the tenant's own
   * rule, and it has to be visible.
   */
  private evaluateDeclaredStockShortfall(
    policy: NegativeStockPolicy,
    newStock: number,
  ): number {
    if (policy === NEGATIVE_STOCK_POLICY.ALLOW_TEMPORARY) {
      return 0;
    }
    if (newStock >= 0) {
      return 0;
    }
    return round4(Math.abs(newStock));
  }

  /**
   * FD-01: DECLARES the difference of a sale, in the same transaction as the
   * invoice and the movement.
   *
   * The units that nothing backed:
   * - with lots: the units the lots did not cover (`lotShortfall`);
   * - without lots: the units the declared stock did not cover.
   *
   * When both happen, the units are the SAME units counted from two angles,
   * so the row carries the bigger number and the detail carries both — the
   * tenant's work list must not count the same 100 ml twice.
   *
   * The value is the CPP (the last purchase cost on the kardex) as a DECLARED
   * approximation — the same one §5 of `docs/inventario_marco_normativo.md`
   * declares — and the row carries the flag, so the missing identification
   * stays visible instead of dissolving into an average (R-01, R-04).
   */
  private async declareSaleDivergence(params: {
    tenantId: string;
    record: SyncBatchRecordDto;
    invoice: SyncInvoiceDto;
    manager: EntityManager;
    insumoId: string;
    insumoName: string;
    requiredQuantity: number;
    declaredShortfall: number;
    lotShortfall: number;
    hasLots: boolean;
    unitCostNio: number;
  }): Promise<SaleInventoryDivergenceDetail | null> {
    const quantity = round4(
      Math.max(params.declaredShortfall, params.lotShortfall),
    );
    if (!(quantity > 0)) {
      return null;
    }

    const cause: SaleInventoryDivergenceDetail['cause'] =
      params.hasLots && params.lotShortfall > 0
        ? 'LOT_COVERAGE_INSUFFICIENT'
        : 'DECLARED_STOCK_INSUFFICIENT';

    const amountNio = round4(quantity * params.unitCostNio);

    const repository = params.manager.getRepository(InventoryDivergence);
    const existing = await repository.findOne({
      where: {
        tenant_id: params.tenantId,
        invoice_id: params.invoice.id,
        insumo_id: params.insumoId,
        cause,
      },
    });
    if (!existing) {
      await repository.save(
        repository.create({
          tenant_id: params.tenantId,
          invoice_id: params.invoice.id,
          invoice_number: params.invoice.number ?? params.invoice.id,
          insumo_id: params.insumoId,
          quantity,
          unit_cost_nio: params.unitCostNio,
          amount_nio: amountNio,
          cause,
          status: 'OPEN',
          source_device_id: params.record.sourceDeviceId ?? null,
          source_sequence:
            params.record.sourceSequence != null
              ? String(params.record.sourceSequence)
              : null,
          detail: {
            requiredQuantity: round4(params.requiredQuantity),
            declaredShortfall: round4(params.declaredShortfall),
            lotShortfall: round4(params.lotShortfall),
            unitCostNio: params.unitCostNio,
          },
        }),
      );

      this.logger.warn(
        `[INVENTORY-DIVERGENCE] tenant=${params.tenantId} ` +
          `invoice=${params.invoice.number ?? params.invoice.id} ` +
          `insumo=${params.insumoName} (${params.insumoId}) ` +
          `quantity=${quantity} amount=${amountNio} cause=${cause}`,
      );
    }

    return {
      insumoId: params.insumoId,
      insumoName: params.insumoName,
      quantity,
      amountNio,
      cause,
    };
  }

  /// Resolves the Invoice repository bound to [manager] when running
  /// inside a transaction, otherwise falls back to the injected default
  /// repository. Centralizing this keeps persistence calls transactional
  /// in `syncBatch` while the standalone `syncInvoices` path stays
  /// unchanged.
  private invoiceRepoFor(manager?: EntityManager): Repository<Invoice> {
    return manager ? manager.getRepository(Invoice) : this.invoiceRepository;
  }

  private async skipMatchingCreditNoteReplay(
    tenantId: string,
    dto: SyncInvoiceDto,
    manager?: EntityManager,
  ): Promise<boolean> {
    if (!this.isCreditNoteInvoice(dto)) return false;

    const existing = await this.invoiceRepoFor(manager).findOne({
      where: { id: dto.id, tenant_id: tenantId },
      relations: ['items', 'payments'],
    });
    if (!existing) return false;

    if (existing.type !== 'creditNote') {
      throw new BadRequestException(
        `Incoming credit-note invoice ${dto.id} collides with an existing non-credit invoice id.`,
      );
    }

    const incomingHash = this.calculateCreditNoteInvoiceHash(dto);
    const existingHash = this.calculateCreditNoteInvoiceHash({
      id: existing.id,
      number: existing.number,
      createdAt: existing.created_at.toISOString(),
      userId: existing.userId,
      subtotal: Number(existing.subtotal),
      totalTax: Number(existing.totalTax),
      total: Number(existing.total),
      isCanceled: existing.isCanceled,
      voidReason: existing.voidReason,
      paymentStatus: existing.paymentStatus,
      customerId: existing.customerId,
      customerName: existing.customerName ?? null,
      customerTaxId: existing.customerTaxId ?? null,
      globalTaxOverride: existing.globalTaxOverride,
      type: existing.type,
      relatedInvoiceId: existing.relatedInvoiceId,
      originInvoiceId: existing.originInvoiceId,
      refundReasonCode: existing.refundReasonCode,
      refundReasonPolicy:
        existing.refundReasonPolicy as SyncInvoiceDto['refundReasonPolicy'],
      authorizedByUserId: existing.authorizedByUserId,
      authorizedByRole:
        existing.authorizedByRole as SyncInvoiceDto['authorizedByRole'],
      items: (existing.items ?? []).map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        originalTaxRate: Number(item.originalTaxRate),
        appliedTaxRate: Number(item.appliedTaxRate),
        taxAmount: Number(item.taxAmount),
        total: Number(item.total),
        discount: Number(item.discount),
        // D-A2: provenance is part of the payload identity. A replay that
        // differs only in discount origin is a materially different payload
        // and must conflict, not silently rewrite provenance.
        discountOrigin: item.discountOrigin ?? null,
        // Issue #949 (S5/D5): per-line promotion traceability is part of the
        // payload identity too. `?? null` keeps this mapping symmetric with
        // the incoming-side mapping in calculateCreditNoteInvoiceHash: a
        // stored NULL row and a payload without the key hash identically,
        // while a rewritten promotionId conflicts instead of silently
        // rewriting the attribution.
        promotionId: item.promotionId ?? null,
        variantId: item.variantId,
        notes: item.notes,
        recipeVersionId: item.recipeVersionId,
        originInvoiceItemId: item.originInvoiceItemId,
      })),
      payments: (existing.payments ?? []).map((payment) => ({
        id: payment.id,
        method: payment.method,
        amount: Number(payment.amount),
        currency: payment.currency,
        exchangeRate: Number(payment.exchangeRate),
      })),
    });

    if (incomingHash !== existingHash) {
      throw new BadRequestException(
        `Incoming credit-note invoice ${dto.id} conflicts with an existing credit-note invoice payload.`,
      );
    }

    return true;
  }

  private async assertCreditNoteOriginInvoiceIsRegularSale(
    tenantId: string,
    dto: SyncInvoiceDto,
    manager?: EntityManager,
  ): Promise<void> {
    if (!this.isCreditNoteInvoice(dto)) return;
    if (!dto.originInvoiceId) return;

    const origin = await this.invoiceRepoFor(manager).findOne({
      where: { id: dto.originInvoiceId, tenant_id: tenantId },
    });
    if (!origin) {
      throw new BadRequestException('credit-note origin invoice was not found');
    }
    if (origin.type !== 'regular' || origin.isCanceled === true) {
      throw new BadRequestException(
        'credit-note origin invoice must be a regular sale invoice and must not be canceled',
      );
    }
  }

  private assertCreditNoteReasonAndAuthorization(dto: SyncInvoiceDto): void {
    if (!this.isCreditNoteInvoice(dto)) return;

    if (!dto.refundReasonCode?.trim()) {
      throw new BadRequestException(
        'credit-note requires a nonblank refund reason code',
      );
    }

    const authorizedByUserId = dto.authorizedByUserId?.trim();
    const authorizedByRole = dto.authorizedByRole;
    if (
      !authorizedByUserId ||
      (authorizedByRole !== 'manager' && authorizedByRole !== 'owner')
    ) {
      throw new BadRequestException(
        'credit-note requires manager or owner authorization metadata',
      );
    }
  }

  private async assertCreditNoteAuthorizingActor(
    tenantId: string,
    dto: SyncInvoiceDto,
    manager?: EntityManager,
  ): Promise<void> {
    if (!this.isCreditNoteInvoice(dto)) return;

    const authorizedByUserId = dto.authorizedByUserId?.trim();
    const authorizedByRole = dto.authorizedByRole;
    if (!authorizedByUserId || !authorizedByRole) return;

    const actor = await this.userRepoFor(manager).findOne({
      where: {
        id: authorizedByUserId,
        tenant_id: tenantId,
        is_active: true,
      },
    });
    if (!actor || actor.tenant_id !== tenantId || actor.is_active !== true) {
      throw new BadRequestException(
        'credit-note authorizing actor must be an active same-tenant manager or owner',
      );
    }

    const expectedRole = CREDIT_NOTE_AUTH_ROLE_TO_USER_ROLE[authorizedByRole];
    if (actor.role !== expectedRole) {
      throw new BadRequestException(
        'credit-note authorization metadata does not match backend actor role',
      );
    }
  }

  private async assertCreditNoteOriginItemsBelongToOriginInvoice(
    tenantId: string,
    dto: SyncInvoiceDto,
    manager?: EntityManager,
  ): Promise<void> {
    if (!this.isCreditNoteInvoice(dto)) return;
    if (!dto.originInvoiceId) return;

    const originItemIds = (dto.items ?? [])
      .map((item) => item.originInvoiceItemId)
      .filter((originItemId): originItemId is string => Boolean(originItemId));
    if (!originItemIds.length) return;

    const uniqueOriginItemIds = new Set(originItemIds);
    if (uniqueOriginItemIds.size !== originItemIds.length) {
      throw new BadRequestException(
        'duplicate credit-note origin invoice item references are not allowed',
      );
    }

    const originItems = await this.itemRepoFor(manager).find({
      where: {
        id: In([...uniqueOriginItemIds]),
        invoiceId: dto.originInvoiceId,
        tenant_id: tenantId,
      },
    });
    const originItemsById = new Map(originItems.map((item) => [item.id, item]));

    const missingOriginItemIds = [...uniqueOriginItemIds].filter(
      (originItemId) => !originItemsById.has(originItemId),
    );
    const sameTenantItemsOutsideOriginInvoice = missingOriginItemIds.length
      ? await this.itemRepoFor(manager).find({
          where: {
            id: In(missingOriginItemIds),
            tenant_id: tenantId,
          },
        })
      : [];
    if (sameTenantItemsOutsideOriginInvoice.length) {
      throw new BadRequestException(
        'credit-note origin invoice item must belong to the credit-note origin invoice',
      );
    }

    for (const originItemId of uniqueOriginItemIds) {
      const originItem = originItemsById.get(originItemId);
      if (!originItem) {
        throw new BadRequestException(
          'credit-note origin invoice item was not found for this tenant',
        );
      }
      if (originItem.invoiceId !== dto.originInvoiceId) {
        throw new BadRequestException(
          'credit-note origin invoice item must belong to the credit-note origin invoice',
        );
      }
      if (originItem.tenant_id !== tenantId) {
        throw new BadRequestException(
          'credit-note origin invoice item belongs to another tenant',
        );
      }
    }

    await this.assertCreditNoteRefundQuantitiesWithinOriginLimits(
      tenantId,
      dto,
      manager,
      originItemsById,
      [...uniqueOriginItemIds],
    );
  }

  private async assertCreditNoteRefundQuantitiesWithinOriginLimits(
    tenantId: string,
    dto: SyncInvoiceDto,
    manager: EntityManager | undefined,
    originItemsById: Map<string, InvoiceItem>,
    originItemIds: string[],
  ): Promise<void> {
    const requestedByOriginItemId = new Map<string, number>();
    for (const item of dto.items ?? []) {
      const originItemId = item.originInvoiceItemId;
      if (!originItemId) continue;
      const refundQuantity = Math.abs(Number(item.quantity));
      if (refundQuantity <= 0) {
        throw new BadRequestException(
          'credit-note refund quantity must be greater than zero',
        );
      }
      const originQuantity = Math.abs(
        Number(originItemsById.get(originItemId)?.quantity ?? 0),
      );
      if (originQuantity === 0) {
        throw new BadRequestException(
          'credit-note origin invoice item quantity must be greater than zero',
        );
      }
      if (refundQuantity > originQuantity) {
        throw new BadRequestException(
          'credit-note refund quantity exceeds the origin item quantity',
        );
      }
      requestedByOriginItemId.set(
        originItemId,
        round4(
          (requestedByOriginItemId.get(originItemId) ?? 0) + refundQuantity,
        ),
      );
    }

    const existingCreditItems = await this.itemRepoFor(manager).find({
      where: {
        originInvoiceItemId: In(originItemIds),
        tenant_id: tenantId,
      },
    });

    const existingByOriginItemId = new Map<string, number>();
    for (const item of existingCreditItems) {
      if (!item.originInvoiceItemId || item.invoiceId === dto.id) continue;
      existingByOriginItemId.set(
        item.originInvoiceItemId,
        round4(
          (existingByOriginItemId.get(item.originInvoiceItemId) ?? 0) +
            Math.abs(Number(item.quantity)),
        ),
      );
    }

    for (const originItemId of originItemIds) {
      const originQuantity = round4(
        Math.abs(Number(originItemsById.get(originItemId)?.quantity ?? 0)),
      );
      const requestedQuantity = requestedByOriginItemId.get(originItemId) ?? 0;
      const existingQuantity = existingByOriginItemId.get(originItemId) ?? 0;
      if (round4(existingQuantity + requestedQuantity) > originQuantity) {
        throw new BadRequestException(
          'credit-note cumulative refund quantity exceeds the origin item quantity',
        );
      }
    }
  }

  private async appendCreditNoteCompensation(
    tenantId: string,
    record: SyncBatchRecordDto,
    manager: EntityManager,
  ): Promise<void> {
    const invoice = record.invoice;
    if (!invoice) return;
    const policy = invoice.refundReasonPolicy;
    if (!policy || CREDIT_NOTE_NO_STOCK_POLICIES.has(policy)) return;
    if (policy !== CREDIT_NOTE_RESTOCK_POLICY) {
      throw new BadRequestException(
        `Unsupported credit-note refund reason policy ${policy}`,
      );
    }

    const originItemIds = (invoice.items ?? [])
      .map((item) => item.originInvoiceItemId)
      .filter((originItemId): originItemId is string => Boolean(originItemId));
    if (!originItemIds.length) return;

    const originItems = await this.itemRepoFor(manager).find({
      where: {
        id: In(originItemIds),
        invoiceId: invoice.originInvoiceId,
        tenant_id: tenantId,
      },
    });
    const originItemsById = new Map(
      originItems.map((originItem) => [originItem.id, originItem]),
    );
    const originMovements = await manager.find(InventoryMovement, {
      where: {
        tenant_id: tenantId,
        sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${invoice.originInvoiceId}`,
        sourceDocumentType: MovementType.SALE,
      },
    });
    const existingCompensations = originMovements.length
      ? await manager.find(InventoryMovement, {
          where: {
            tenant_id: tenantId,
            sourceDocumentType: 'CREDIT_NOTE',
            originMovementId: In(
              originMovements.map((movement) => movement.id),
            ),
          },
        })
      : [];

    const nextSourceSequence = this.recordSequenceAllocator(record);

    for (const creditItem of invoice.items ?? []) {
      const originItemId = creditItem.originInvoiceItemId;
      if (!originItemId) continue;
      const originItem = originItemsById.get(originItemId);
      if (!originItem) {
        throw new BadRequestException(
          'credit-note origin invoice item was not found for this tenant',
        );
      }
      const originQuantity = Math.abs(Number(originItem.quantity));
      if (originQuantity === 0) {
        throw new BadRequestException(
          'credit-note origin invoice item quantity must be greater than zero',
        );
      }
      const refundQuantity = Math.abs(Number(creditItem.quantity));
      if (refundQuantity <= 0) {
        throw new BadRequestException(
          'credit-note refund quantity must be greater than zero',
        );
      }
      if (refundQuantity > originQuantity) {
        throw new BadRequestException(
          'credit-note refund quantity exceeds the origin item quantity',
        );
      }
      const refundRatio = refundQuantity / originQuantity;
      const movementsForLine = originMovements.filter((movement) =>
        this.isMovementBoundToOriginInvoiceItem(movement, originItemId),
      );
      if (!movementsForLine.length) {
        throw new BadRequestException(
          'credit-note restock requires origin sale Kardex movement snapshots',
        );
      }

      for (const originMovement of movementsForLine) {
        await this.appendCreditNoteMovementFromOrigin({
          tenantId,
          record,
          manager,
          originMovement,
          originInvoiceItemId: originItemId,
          refundRatio,
          refundReasonPolicy: policy,
          existingCompensations,
          nextSourceSequence,
        });
      }
    }
  }

  private isMovementBoundToOriginInvoiceItem(
    movement: InventoryMovement,
    originInvoiceItemId: string,
  ): boolean {
    return movement.originInvoiceItemId === originInvoiceItemId;
  }

  private async appendCreditNoteMovementFromOrigin(input: {
    tenantId: string;
    record: SyncBatchRecordDto;
    manager: EntityManager;
    originMovement: InventoryMovement;
    originInvoiceItemId: string;
    refundRatio: number;
    refundReasonPolicy: string;
    existingCompensations: InventoryMovement[];
    nextSourceSequence: () => string | null;
  }): Promise<void> {
    const { tenantId, record, manager, originMovement } = input;
    const invoice = record.invoice;
    if (!invoice) return;

    const existingForOriginMovement = input.existingCompensations.filter(
      (movement) =>
        movement.originMovementId === originMovement.id &&
        movement.originInvoiceItemId === input.originInvoiceItemId,
    );
    const existingForSameCreditNote = existingForOriginMovement.find(
      (movement) => movement.sourceDocumentId === invoice.id,
    );
    if (existingForSameCreditNote) return;

    const quantity = round4(
      Math.abs(Number(originMovement.quantity)) * input.refundRatio,
    );
    const priorCompensatedQuantity = round4(
      existingForOriginMovement.reduce(
        (total, movement) => total + Math.abs(Number(movement.quantity)),
        0,
      ),
    );
    const originMovementQuantity = round4(
      Math.abs(Number(originMovement.quantity)),
    );
    if (round4(priorCompensatedQuantity + quantity) > originMovementQuantity) {
      throw new BadRequestException(
        'credit-note restock quantity exceeds the remaining origin movement quantity',
      );
    }

    const insumo = await manager
      .createQueryBuilder(Insumo, 'insumo')
      .setLock('pessimistic_write')
      .where('insumo.id = :insumoId', { insumoId: originMovement.insumoId })
      .andWhere('insumo.tenant_id = :tenantId', { tenantId })
      .getOne();
    if (!insumo) {
      this.logger.warn(
        `Skipping credit-note compensation due to unresolved insumo ${originMovement.insumoId}`,
      );
      return;
    }

    const previousStock = Number(insumo.stock);
    const newStock = round4(previousStock + quantity);
    const unitCostNio = round4(Number(originMovement.unitCostNio));
    const averageCostAfterNio = round4(Number(insumo.averageCost ?? 0));
    insumo.stock = newStock;
    insumo.existenciaActual = newStock;
    await manager.save(Insumo, insumo);
    await mirrorManagedResaleProductStock(manager, tenantId, insumo);

    await manager.save(
      this.movementRepository.create({
        tenant_id: tenantId,
        insumoId: originMovement.insumoId,
        type: MovementType.CREDIT_NOTE_RESTOCK,
        quantity,
        previousStock,
        newStock,
        averageCostAfterNio,
        unitCostNio,
        totalCostNio: round4(quantity * unitCostNio),
        idempotencyKey: `${record.idempotencyKey}:${input.originInvoiceItemId}:${originMovement.id}`,
        sourceDeviceId: record.sourceDeviceId,
        sourceSequence: input.nextSourceSequence(),
        sourceDocumentId: invoice.id,
        sourceDocumentType: 'CREDIT_NOTE',
        compensationForKardexId: originMovement.id,
        originMovementId: originMovement.id,
        originInvoiceItemId: input.originInvoiceItemId,
        refundReasonPolicy: input.refundReasonPolicy,
        // AG-02: anchor the restock to the credit note's business timestamp.
        timestamp: parseFiscalTimestamp(invoice.createdAt),
        user_id: invoice.userId,
      }),
    );

    // P0-2: keep batches.remaining_stock in parity with insumo.stock.
    await restoreBatchInflow({
      manager,
      tenantId,
      movementId: originMovement.id,
      quantity,
    });
  }

  private resolveManaguaIssueDate(
    localIssueDate?: string | null,
    createdAt?: Date | string | null,
  ): string | null {
    if (localIssueDate && isValidLocalDateKey(localIssueDate)) {
      return localIssueDate;
    }
    if (createdAt != null) {
      const instant =
        createdAt instanceof Date ? createdAt : new Date(createdAt);
      if (!Number.isNaN(instant.getTime())) {
        return formatLocalDateKey(instant);
      }
    }
    return null;
  }

  private assertSameDayManaguaVoid(
    invoice: Pick<Invoice, 'localIssueDate' | 'created_at'>,
  ): void {
    const issueDay = this.resolveManaguaIssueDate(
      invoice.localIssueDate,
      invoice.created_at,
    );
    const todayManagua = currentLocalDateKey();
    if (issueDay && issueDay !== todayManagua) {
      throw new BadRequestException(
        `CROSS_DAY_VOID_PROHIBITED: Cross-day invoice cancellation is prohibited under DGI DT 09-2007 3.4.b (issued ${issueDay}, current Managua date ${todayManagua}). Issue a Credit Note (Nota de Crédito) instead.`,
      );
    }
  }

  private async appendAdminCreditNoteInventoryReversal(input: {
    tenantId: string;
    creditNoteId: string;
    creditNoteCreatedAt: Date;
    originInvoiceId: string;
    originItemsById: Map<string, InvoiceItem>;
    requestedItems: Array<{ originInvoiceItemId: string; quantity: number }>;
    refundReasonPolicy: string;
    userId: string;
    manager: EntityManager;
  }): Promise<void> {
    const {
      tenantId,
      creditNoteId,
      creditNoteCreatedAt,
      originInvoiceId,
      originItemsById,
      requestedItems,
      refundReasonPolicy,
      userId,
      manager,
    } = input;

    const originMovements = await manager.find(InventoryMovement, {
      where: {
        tenant_id: tenantId,
        sourceDocumentId: `${INVOICE_SOURCE_DOCUMENT_PREFIX}${originInvoiceId}`,
        type: MovementType.SALE,
      },
    });
    if (!originMovements.length) {
      return;
    }

    const existingCompensations = await manager.find(InventoryMovement, {
      where: {
        tenant_id: tenantId,
        sourceDocumentType: 'CREDIT_NOTE',
        originMovementId: In(originMovements.map((m) => m.id)),
      },
    });

    const maxSeqRow = await manager
      .createQueryBuilder(InventoryMovement, 'mov')
      .select('COALESCE(MAX(mov.source_sequence), 0)', 'maxSeq')
      .where('mov.tenant_id = :tenantId', { tenantId })
      .andWhere('mov.source_device_id = :deviceId', { deviceId: 'WEB_ADMIN' })
      .andWhere(
        "mov.source_document_type IN ('SALE', 'SALE_CANCEL', 'CREDIT_NOTE')",
      )
      .getRawOne<{ maxSeq?: string | number }>();
    let nextSeq = Number(maxSeqRow?.maxSeq ?? 0) + 1;

    const movRepo = manager.getRepository(InventoryMovement);

    for (const requested of requestedItems) {
      const originItem = originItemsById.get(requested.originInvoiceItemId);
      if (!originItem) continue;

      const originQuantity = Math.abs(Number(originItem.quantity));
      if (originQuantity === 0) continue;
      const refundQuantity = Math.abs(Number(requested.quantity));
      const refundRatio = refundQuantity / originQuantity;

      const movementsForLine = originMovements.filter((m) =>
        this.isMovementBoundToOriginInvoiceItem(
          m,
          requested.originInvoiceItemId,
        ),
      );
      if (!movementsForLine.length) {
        continue;
      }

      for (const originMovement of movementsForLine) {
        const quantity = round4(
          Math.abs(Number(originMovement.quantity)) * refundRatio,
        );
        if (quantity <= 0) continue;

        const existingForOriginMovement = existingCompensations.filter(
          (m) =>
            m.originMovementId === originMovement.id &&
            m.originInvoiceItemId === requested.originInvoiceItemId,
        );
        const priorCompensatedQuantity = round4(
          existingForOriginMovement.reduce(
            (sum, m) => sum + Math.abs(Number(m.quantity)),
            0,
          ),
        );
        const originMovementQuantity = round4(
          Math.abs(Number(originMovement.quantity)),
        );
        if (
          round4(priorCompensatedQuantity + quantity) > originMovementQuantity
        ) {
          throw new BadRequestException(
            'credit-note restock quantity exceeds the remaining origin movement quantity',
          );
        }

        const insumo = await manager
          .createQueryBuilder(Insumo, 'insumo')
          .setLock('pessimistic_write')
          .where('insumo.id = :insumoId', { insumoId: originMovement.insumoId })
          .andWhere('insumo.tenant_id = :tenantId', { tenantId })
          .getOne();
        if (!insumo) {
          this.logger.warn(
            `Skipping admin credit-note restock due to unresolved insumo ${originMovement.insumoId}`,
          );
          continue;
        }

        const previousStock = Number(insumo.stock);
        const newStock = round4(previousStock + quantity);
        const unitCostNio = round4(
          Number(originMovement.unitCostNio ?? insumo.averageCost ?? 0),
        );
        const averageCostAfterNio = round4(Number(insumo.averageCost ?? 0));
        insumo.stock = newStock;
        insumo.existenciaActual = newStock;
        await manager.save(Insumo, insumo);
        await mirrorManagedResaleProductStock(manager, tenantId, insumo);

        await manager.save(
          movRepo.create({
            tenant_id: tenantId,
            insumoId: originMovement.insumoId,
            type: MovementType.CREDIT_NOTE_RESTOCK,
            quantity,
            previousStock,
            newStock,
            averageCostAfterNio,
            unitCostNio,
            totalCostNio: round4(quantity * unitCostNio),
            idempotencyKey: `admin-credit-note:${creditNoteId}:${requested.originInvoiceItemId}:${originMovement.id}`,
            sourceDeviceId: 'WEB_ADMIN',
            sourceSequence: String(nextSeq++),
            sourceDocumentId: creditNoteId,
            sourceDocumentType: 'CREDIT_NOTE',
            compensationForKardexId: originMovement.id,
            originMovementId: originMovement.id,
            originInvoiceItemId: requested.originInvoiceItemId,
            refundReasonPolicy,
            timestamp: creditNoteCreatedAt,
            user_id: userId,
          }),
        );

        // P0-2: keep batches.remaining_stock in parity with insumo.stock.
        await restoreBatchInflow({
          manager,
          tenantId,
          movementId: originMovement.id,
          quantity,
        });
      }
    }
  }

  private isCreditNoteInvoice(dto: SyncInvoiceDto): boolean {
    return dto.type === 'creditNote';
  }

  /**
   * Remediation (ITEM 4): normalize a customer-snapshot string for
   * persistence — trim, and treat blank/whitespace-only as null. The
   * reconciled model rule is that an anonymous sale stores
   * `customer_name IS NULL`, so a blank string must never reach the row or
   * the DGI report. Defense in depth alongside the DTO-level @Transform:
   * direct service callers (replay scripts, tests) bypass plainToInstance.
   */
  private normalizeCustomerSnapshotField(value?: string | null): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }

  private normalizeInvoiceProvenanceForPersistence(
    dto: SyncInvoiceDto,
    allowCreditNotes: boolean,
  ): InvoiceForPersistence {
    const customerSnapshot = {
      customerName: this.normalizeCustomerSnapshotField(dto.customerName),
      customerTaxId: this.normalizeCustomerSnapshotField(dto.customerTaxId),
    };

    if (allowCreditNotes && this.isCreditNoteInvoice(dto)) {
      return {
        ...dto,
        ...customerSnapshot,
        items: dto.items ?? [],
      };
    }

    return {
      ...dto,
      ...customerSnapshot,
      originInvoiceId: null,
      refundReasonCode: null,
      refundReasonPolicy: null,
      authorizedByUserId: null,
      authorizedByRole: null,
      items: (dto.items ?? []).map((item) => ({
        ...item,
        originInvoiceItemId: null,
      })),
    };
  }

  private calculateCreditNoteInvoiceHash(dto: SyncInvoiceDto): string {
    return createHash('sha256')
      .update(
        stableStringify({
          id: dto.id,
          number: dto.number,
          createdAt: parseFiscalTimestamp(dto.createdAt).toISOString(),
          userId: dto.userId,
          subtotal: Number(dto.subtotal),
          totalTax: Number(dto.totalTax),
          total: Number(dto.total),
          isCanceled: dto.isCanceled ?? false,
          voidReason: dto.voidReason ?? null,
          paymentStatus: dto.paymentStatus,
          customerId: dto.customerId ?? null,
          customerName: dto.customerName ?? null,
          customerTaxId: dto.customerTaxId ?? null,
          globalTaxOverride: dto.globalTaxOverride ?? false,
          type: dto.type ?? 'regular',
          relatedInvoiceId: dto.relatedInvoiceId ?? null,
          originInvoiceId: dto.originInvoiceId ?? null,
          refundReasonCode: dto.refundReasonCode ?? null,
          refundReasonPolicy: dto.refundReasonPolicy ?? null,
          authorizedByUserId: dto.authorizedByUserId ?? null,
          authorizedByRole: dto.authorizedByRole ?? null,
          items: [...(dto.items ?? [])]
            .map((item) => ({
              id: item.id,
              productId: item.productId,
              productName: item.productName,
              quantity: Number(item.quantity),
              unitPrice: Number(item.unitPrice),
              originalTaxRate: Number(item.originalTaxRate),
              appliedTaxRate: Number(item.appliedTaxRate),
              taxAmount: Number(item.taxAmount),
              total: Number(item.total),
              discount: Number(item.discount),
              // D-A2: keep the hash symmetric with the stored-side mapping in
              // skipMatchingCreditNoteReplay; `?? null` makes legacy payloads
              // (field absent) hash identically to their stored NULL rows.
              discountOrigin: item.discountOrigin ?? null,
              // Issue #949 (S5/D5): symmetric with the stored-side mapping in
              // skipMatchingCreditNoteReplay; a legacy payload without the key
              // hashes identically to its stored NULL rows, and a replay whose
              // promotionId was rewritten conflicts instead of silently
              // rewriting the attribution.
              promotionId: item.promotionId ?? null,
              variantId: item.variantId ?? null,
              notes: item.notes ?? null,
              recipeVersionId: item.recipeVersionId ?? null,
              originInvoiceItemId: item.originInvoiceItemId ?? null,
            }))
            .sort((left, right) => left.id.localeCompare(right.id)),
          payments: [...(dto.payments ?? [])]
            .map((payment) => ({
              id: payment.id,
              method: payment.method,
              amount: Number(payment.amount),
              currency: payment.currency,
              exchangeRate: Number(payment.exchangeRate),
            }))
            .sort((left, right) => left.id.localeCompare(right.id)),
        }),
      )
      .digest('hex');
  }

  private itemRepoFor(manager?: EntityManager): Repository<InvoiceItem> {
    return manager ? manager.getRepository(InvoiceItem) : this.itemRepository;
  }

  private paymentRepoFor(manager?: EntityManager): Repository<Payment> {
    return manager ? manager.getRepository(Payment) : this.paymentRepository;
  }

  private userRepoFor(manager?: EntityManager): Repository<User> {
    if (manager?.connection?.hasMetadata(User)) {
      return manager.getRepository(User);
    }
    return this.userRepository;
  }

  private receiptRepoFor(
    manager?: EntityManager,
  ): Repository<InventorySyncReceipt> {
    return manager
      ? (manager.getRepository(InventorySyncReceipt) ?? this.receiptRepository)
      : this.receiptRepository;
  }

  private outboxRepoFor(
    manager?: EntityManager,
  ): Repository<InventorySyncOutbox> {
    return manager
      ? (manager.getRepository(InventorySyncOutbox) ?? this.outboxRepository)
      : this.outboxRepository;
  }

  /// Rejects item ids that already belong to a different tenant. The POS
  /// controls the item `id` (client UUID) and `syncInvoices` upserts on
  /// `['id']`; without this ownership check a colliding id from another
  /// tenant would overwrite an existing line. The check is performed
  /// inside the provided [manager] so it participates in the same
  /// transaction when called from `syncBatch`.
  private async assertItemTenantOwnership(
    tenantId: string,
    items: CreateInvoiceItemDto[],
    manager?: EntityManager,
  ): Promise<void> {
    if (!items.length) return;
    const itemIds = items.map((item) => item.id);
    const repo = this.itemRepoFor(manager);
    // Look for any existing item with one of these ids whose tenant_id
    // differs from the current tenant — evidence of a collision.
    const conflicting = await repo.find({
      where: { id: In(itemIds) },
    });
    const crossTenant = conflicting.find(
      (existing) => existing.tenant_id !== tenantId,
    );
    if (crossTenant) {
      throw new BadRequestException(
        `Invoice item id ${crossTenant.id} already belongs to another tenant; cross-tenant item overwrite is not allowed.`,
      );
    }
  }

  private assertNegativeStockPolicy(
    policy: NegativeStockPolicy | null | undefined,
    resultingStock: number,
    insumoId: string,
    movementType: MovementType,
  ): void {
    if (resultingStock >= 0) return;
    if (policy === NEGATIVE_STOCK_POLICY.ALLOW_TEMPORARY) return;

    throw new BadRequestException(
      `Negative stock blocked by policy for insumo ${insumoId} on ${movementType}`,
    );
  }
}
