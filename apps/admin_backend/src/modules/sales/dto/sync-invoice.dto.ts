import {
  IsEnum,
  IsIn,
  IsString,
  IsNumber,
  IsBoolean,
  IsDateString,
  IsNotEmptyObject,
  IsObject,
  IsOptional,
  IsArray,
  IsInt,
  IsPositive,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { MODIFIER_INVENTORY_EFFECTS } from '../../modifiers/modifier-inventory-effect';
import {
  MODIFIER_EFFECT_QUANTITY_SOURCES,
  MODIFIER_EFFECT_SKIP_REASONS,
  MODIFIER_EFFECT_STATUSES,
} from '../../modifiers/modifier-effect-outcome';

export class InventorySnapshotBindingDto {
  @IsNumber()
  bindingOrdinal: number;

  @IsString()
  insumoId: string;

  @IsString()
  @IsOptional()
  recipeComponentId?: string;

  @IsNumber()
  quantityPerSaleUnit: number;

  @IsString()
  saleCorrelationId: string;
}

export class InventorySnapshotDto {
  [key: string]: any;

  @IsString()
  classification: string;

  @IsString()
  disposition: string;

  @IsString()
  @IsOptional()
  reasonCode?: string | null;

  @IsString()
  catalogRevision: string;

  @IsString()
  @IsOptional()
  mappingVersionId?: string | null;

  @IsString()
  @IsOptional()
  recipeVersionId?: string | null;

  @IsString()
  @IsOptional()
  acceptedAt?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InventorySnapshotBindingDto)
  bindings: InventorySnapshotBindingDto[];
}

/// D-A2 (amounts breakdown): WHY and HOW MUCH a line's discount exists —
/// e.g. { manual: 5, promotion: 10 }. One line can be discounted by MORE
/// THAN ONE origin at once, so members are optional and only non-zero
/// origins travel. The keys mirror the DiscountOrigin enum, which is the
/// source of the keys enforced by the database CHECK constraint
/// chk_invoice_items_discount_origin_breakdown. Members are POSITIVE
/// numbers on purpose: IsPositive (value > 0) mirrors the CHECK's
/// `@.value <= 0` rejection exactly, so an operator mistake is a clean 400
/// here instead of the same row surviving validation and dying at
/// persistence with SQLSTATE 23514 (a 500).
export class DiscountOriginBreakdownDto {
  @IsNumber()
  @IsPositive()
  @IsOptional()
  manual?: number;

  @IsNumber()
  @IsPositive()
  @IsOptional()
  promotion?: number;

  @IsNumber()
  @IsPositive()
  @IsOptional()
  loyalty?: number;
}

export class CreateInvoiceItemDto {
  @IsString()
  id: string;

  @IsString()
  productId: string;

  @IsString()
  productName: string;

  @IsNumber()
  quantity: number;

  @IsNumber()
  unitPrice: number;

  @IsNumber()
  originalTaxRate: number;

  @IsNumber()
  appliedTaxRate: number;

  @IsNumber()
  taxAmount: number;

  @IsNumber()
  total: number;

  @IsNumber()
  discount: number;

  @IsObject()
  @IsNotEmptyObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountOriginBreakdownDto)
  // D-A2 (amounts breakdown): WHY and HOW MUCH this line has a discount —
  // e.g. {"manual": 5, "promotion": 10}. One line can be discounted by more
  // than one origin at once, so this replaced the single categorical
  // discountOrigin. OPTIONAL on purpose — every deployed terminal omits it
  // today, and a payload that omits it must stay valid — forbidNonWhitelisted
  // rejects the WHOLE batch on an unknown property, so the field must be
  // whitelisted BEFORE any terminal starts sending it, and an unknown KEY
  // inside the object is likewise rejected rather than silently stored or
  // stripped. IsNotEmptyObject keeps the state space at exactly TWO legal
  // values: NULL (absent — legacy/undiscounted lines; the backend never
  // fabricates an origin and there is no backfill for historical rows) and a
  // POPULATED breakdown with at least one origin. An empty object is neither
  // "nothing recorded" nor a breakdown, so a PRESENT breakdown must name at
  // least one origin. Absence (or null) persists as NULL.
  discountOrigin?: DiscountOriginBreakdownDto | null;

  @IsOptional()
  @IsUUID('4')
  // Issue #949 (S5/D5): WHICH promotion produced this line's positive
  // `promotion` discount portion. OPTIONAL — every deployed terminal omits
  // it, and forbidNonWhitelisted rejects the WHOLE batch on an unknown
  // property, so the key is whitelisted BEFORE any terminal starts sending
  // it (same pre-widening as discountOrigin). Absence (or explicit null)
  // persists NULL — no attribution is ever fabricated. The DB FK is
  // composite (tenant_id, promotion_id) -> promotions(tenant_id, id), so a
  // cross-tenant id is rejected at persistence, not smuggled through
  // validation.
  promotionId?: string | null;

  @IsString()
  @IsOptional()
  variantId?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  recipeVersionId?: string;

  @IsString()
  @IsOptional()
  // Credit notes preserve fiscal provenance by pointing each refunded line back
  // to the original invoice item; backend validation rejects invalid origins.
  originInvoiceItemId?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CreateModifierDto)
  modifiers?: CreateModifierDto[];

  @IsString()
  @IsOptional()
  inventorySnapshotVersion?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => InventorySnapshotDto)
  inventorySnapshot?: InventorySnapshotDto;
}

export const REFUND_REASON_POLICY = {
  RESTOCK_ORIGINAL_BOM: 'RESTOCK_ORIGINAL_BOM',
  FINANCIAL_ONLY: 'FINANCIAL_ONLY',
  WASTE_NO_RESTOCK: 'WASTE_NO_RESTOCK',
  MANAGER_REVIEW_HOLD: 'MANAGER_REVIEW_HOLD',
} as const;

export type RefundReasonPolicy =
  (typeof REFUND_REASON_POLICY)[keyof typeof REFUND_REASON_POLICY];

export const CREDIT_NOTE_AUTH_ROLE = {
  MANAGER: 'manager',
  OWNER: 'owner',
} as const;

export type CreditNoteAuthRole =
  (typeof CREDIT_NOTE_AUTH_ROLE)[keyof typeof CREDIT_NOTE_AUTH_ROLE];

export class CreateModifierDto {
  @IsString()
  name: string;

  @IsNumber()
  extraPrice: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  // SOHO P3 (modifier quantity): how many units of this option the line
  // includes. OPTIONAL on purpose — deployed terminals ALREADY send it
  // (the POS wire map is {name, extraPrice, quantity}, sales_mapper.dart:
  // 713-718) while older ones omit it, and with the production pipe config
  // (whitelist + forbidNonWhitelisted) requiring it would 400-reject every
  // legacy terminal's whole batch. Min(1) is the honest floor, not just
  // non-zero: a modifier line without a quantity IS one unit — the POS's
  // own local default (invoice_item_modifier_entity.dart:30) — so 0 or a
  // negative is a payload corruption, rejected here with a named error
  // (min / IsInt) instead of surviving validation and persisting as a 0.
  // Absence persists as 1 (the database column default, migration
  // 1809640000000), never as a fabricated business value.
  quantity?: number;

  // --- R28: the IDENTITY of the option and its INVENTORY effect ----------
  // Until R28 the line carried only the modifier's NAME (free text, and the
  // POS built it as "Grupo: Opción"), so neither the cloud nor the audit
  // could tell WHICH option was sold. These fields are OPTIONAL: a
  // terminal that predates R28 keeps working, and its lines simply carry no
  // deviation (the effect is NONE, exactly as before).

  /** The backend's option id — the option this line actually is. */
  @IsOptional()
  @IsString()
  optionId?: string;

  /** The group the option belongs to. */
  @IsOptional()
  @IsString()
  groupId?: string;

  /**
   * The option's inventory effect (NONE / ADD / REMOVE / SWAP / SCALE).
   * Absent or 'NONE' means the option is price-only.
   */
  @IsOptional()
  @IsIn(MODIFIER_INVENTORY_EFFECTS)
  inventoryEffect?: string;

  /** The insumo the effect acts ON: added (ADD) or substituted in (SWAP). */
  @IsOptional()
  @IsString()
  effectInsumoId?: string;

  /** The insumo of the recipe component the effect affects. */
  @IsOptional()
  @IsString()
  effectTargetInsumoId?: string;

  /** The quantity to apply per sold unit (NULL/absent = inherited). */
  @IsOptional()
  @IsNumber()
  effectQuantity?: number;

  /** The multiplier of a SCALE. */
  @IsOptional()
  @IsNumber()
  effectFactor?: number;

  // --- ME-04: the TRUTH of the effect, as the sale resolved it ----------
  // A line whose effect did not touch the stock is a SALE THAT HAPPENED
  // WITH A MISSING INVENTORY MOVEMENT. Without these fields the cloud
  // cannot tell that case from a line that never declared an effect, so
  // the pending sale is invisible until somebody reconciles it by hand.
  //
  // Every field is OPTIONAL: a terminal that predates ME-04 sends nothing,
  // and its lines keep the exact shape they had.

  /** APPLIED (the stock moved) or PENDING (the sale went through, the effect did not). */
  @IsOptional()
  @IsIn(MODIFIER_EFFECT_STATUSES)
  effectStatus?: string;

  /** Why the effect did not apply (INCOMPLETE, UNIT_MISMATCH, …). */
  @IsOptional()
  @IsIn(MODIFIER_EFFECT_SKIP_REASONS)
  effectSkipReason?: string;

  /** Where the applied quantity came from: DECLARED, INHERITED or OVERRIDE. */
  @IsOptional()
  @IsIn(MODIFIER_EFFECT_QUANTITY_SOURCES)
  effectQuantitySource?: string;

  /** The supervisor who authorized a quantity override, when one did. */
  @IsOptional()
  @IsString()
  effectAuthorizedBy?: string;

  /** The credential used for that authorization: PIN or TOTP. */
  @IsOptional()
  @IsString()
  effectAuthorizationMethod?: string;

  /** The reason given for that override. */
  @IsOptional()
  @IsString()
  effectAuthorizationReason?: string;
}

export class CreatePaymentDto {
  @IsString()
  id: string;

  @IsString()
  method: string;

  @IsNumber()
  amount: number;

  @IsString()
  currency: string;

  @IsNumber()
  exchangeRate: number;

  @IsNumber()
  @IsOptional()
  amountNio?: number;

  @IsNumber()
  @IsOptional()
  changeGiven?: number;

  @IsString()
  @IsOptional()
  changeCurrency?: string;

  @IsString()
  @IsOptional()
  voucherCode?: string;

  @IsString()
  @IsOptional()
  cardBrand?: string;

  @IsString()
  @IsOptional()
  cardType?: string;

  @IsString()
  @IsOptional()
  bankPos?: string;

  @IsString()
  @IsOptional()
  reconciliationStatus?: string;

  @IsString()
  @IsOptional()
  last4?: string;

  @IsString()
  @IsOptional()
  batchNumber?: string;

  @IsDateString()
  @IsOptional()
  reconciledAt?: string;

  @IsString()
  @IsOptional()
  reconciledByUserId?: string;
}

export class SyncInvoiceDto {
  @IsString()
  id: string;

  @IsString()
  number: string;

  @IsDateString()
  createdAt: string;

  @IsString()
  userId: string;

  @IsNumber()
  subtotal: number;

  @IsNumber()
  totalTax: number;

  @IsNumber()
  total: number;

  @IsNumber()
  @IsOptional()
  bcnOfficialRate?: number;

  @IsNumber()
  @IsOptional()
  commercialRate?: number;

  @IsNumber()
  @IsOptional()
  totalUsd?: number;

  @IsString()
  @IsOptional()
  syncStatus?: string;

  @IsString()
  @IsOptional()
  terminalId?: string;

  @IsString()
  @IsOptional()
  documentType?: string;

  @IsNumber()
  @IsOptional()
  sourceSequence?: number;

  @IsString()
  @IsOptional()
  idempotencyKey?: string;

  @IsString()
  @IsOptional()
  payloadHash?: string;

  @IsBoolean()
  @IsOptional()
  isCanceled?: boolean;

  @IsString()
  @IsOptional()
  voidReason?: string;

  @IsString()
  paymentStatus: string;

  // #539 S4 (DT 09-2007 1.7/1.8): persisted fiscal payment condition.
  // Optional on the wire so legacy CONTADO payloads keep identical hashes;
  // DB column defaults to 'CONTADO'.
  @IsOptional()
  @IsIn(['CONTADO', 'CREDITO'])
  paymentCondition?: 'CONTADO' | 'CREDITO';

  @IsString()
  @IsOptional()
  customerId?: string;

  // Remediation (ITEM 4): the customer snapshot is NORMALIZED at the
  // ingestion boundary — trimmed, and blank/whitespace-only becomes null —
  // so the anonymous-sale invariant (anonymous sales store customer_name IS
  // NULL) can never be defeated by an empty string. The payload is never
  // rejected: a fiscal sale must not be blocked over a blank optional field
  // (explicit product rule).
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  @IsString()
  @IsOptional()
  customerName?: string | null;

  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  @IsString()
  @IsOptional()
  customerTaxId?: string | null;

  @IsBoolean()
  @IsOptional()
  globalTaxOverride?: boolean;

  @IsString()
  @IsOptional()
  type?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsString()
  @IsOptional()
  relatedInvoiceId?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsString()
  @IsOptional()
  originInvoiceId?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsString()
  @IsOptional()
  // Audit label only. The allowed taxonomy is implementation-defined until the
  // refund reason policy is formalized in product requirements.
  refundReasonCode?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsEnum(REFUND_REASON_POLICY)
  @IsOptional()
  refundReasonPolicy?: RefundReasonPolicy;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsString()
  @IsOptional()
  authorizedByUserId?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsEnum(CREDIT_NOTE_AUTH_ROLE)
  @IsOptional()
  // POS metadata is not trusted by itself; CREDIT_NOTE sync also requires an
  // authenticated active same-tenant manager/owner request context.
  authorizedByRole?: CreditNoteAuthRole;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateInvoiceItemDto)
  items: CreateInvoiceItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePaymentDto)
  payments: CreatePaymentDto[];

  @IsString()
  @IsOptional()
  inventoryPolicyVersion?: string;

  @IsString()
  @IsOptional()
  inventoryOutcome?: string;

  @IsOptional()
  inventoryOutcomeReason?: Record<string, any> | string;

  @IsString()
  @IsOptional()
  // #551: cashier session UUID from the POS payload. Null travels as null
  // for invoices issued before the field existed (D-9: no backfill).
  shiftId?: string | null;

  @IsDateString()
  @IsOptional()
  // #551: local calendar date (ISO YYYY-MM-DD) fixed at issuance on-device.
  // Null travels as null for legacy invoices (D-9: no backfill).
  localIssueDate?: string | null;

  // Batch 7 Slice 1: POS-captured tips (PRD §21, Architecture Spec §25.2 /
  // §33.4, AD-10). All optional; absence (or null) means "unknown / legacy
  // pre-remediation" — the backend never fabricates a zero tip.
  @IsNumber()
  @IsOptional()
  tipAmountNio?: number;

  @IsNumber()
  @IsOptional()
  tipAmountUsd?: number;

  @IsNumber()
  @IsOptional()
  tipPercentage?: number;

  @IsNumber()
  @IsOptional()
  tipEligibleBaseNio?: number;

  // #539 S3 (DT 09-2007 3.3.a/3.3.b): optional manual contingency invoice
  // back-entry reference. Absent on legacy/regular sales so payload hashes
  // stay identical.
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  @IsString()
  @MaxLength(32)
  @IsOptional()
  contingencyManualSeries?: string | null;

  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  @IsString()
  @MaxLength(32)
  @IsOptional()
  contingencyManualNumber?: string | null;

  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'contingencyManualIssuedAt must be a YYYY-MM-DD date string',
  })
  @IsDateString()
  @IsOptional()
  contingencyManualIssuedAt?: string | null;

  // Issue #946: códigos portadores (bearer) que la venta canjeó. Opcional y
  // omitido por el POS cuando no canjeó ninguno, así que los payloads ya
  // receipted conservan su hash. Es la única trazabilidad de un código sin
  // customer vinculado: el backend suma `used_count` del código.
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  appliedPromotionCodes?: string[];

  // Issue #1132 (opción B): ids de las promociones aplicadas cuya
  // trazabilidad de uso NO pasa por un código portador (convenios
  // `customer` y promociones `global`). Opcional y omitido por el POS
  // cuando no aplicó ninguna — MISMA regla que `appliedPromotionCodes` —
  // así que los payloads ya receipted conservan su hash: una clave
  // ausente no cambia el `stableStringify` del payload completo. El
  // backend incrementa `used_count` con un UPDATE condicional
  // tenant-scoped por `id IN (…)`, sin filtro de `restriction_type`, con
  // el mismo gate atómico de `max_uses`. Igual que en los códigos, no se
  // añade validación uuid más estricta: la ausencia o un id desconocido
  // no pueden hacer fallar la venta ya receipted (offline-first).
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  appliedPromotionIds?: string[];
}
