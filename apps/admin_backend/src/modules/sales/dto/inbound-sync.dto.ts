import { IsOptional, IsString, Matches } from 'class-validator';
import { FiscalConfigSnapshot } from '../../onboarding/dto/fiscal-config-version.dto';
import { ProductInventoryPolicy } from '../../inventory/entities/product.entity';

export class InboundSyncQueryDto {
  @IsOptional()
  @IsString()
  sinceVersion?: string;

  @IsOptional()
  @IsString()
  since?: string;

  @IsOptional()
  @IsString()
  terminalId?: string;

  @IsOptional()
  @IsString()
  types?: string;

  /**
   * OHAC delivery negotiation (design §11.4 decision 25). All four are
   * optional, and a client that sends none of them keeps exactly its previous
   * behaviour: the authorization member is simply absent from the response.
   * An absent build means the client did not opt in; a present but empty one
   * means it opted in and cannot be served, which is answered explicitly.
   */
  @IsOptional()
  @IsString()
  ohacPosBuild?: string;

  @IsOptional()
  @IsString()
  ohacPolicySchemas?: string;

  @IsOptional()
  @IsString()
  ohacAssertionSchemas?: string;

  @IsOptional()
  @IsString()
  ohacFloorSequence?: string;

  /**
   * Forensic-alert continuation cursor (issue #489 D4). Optional: ABSENT
   * keeps the legacy `created_at >= sinceVersion` alerts behaviour for
   * not-yet-updated POS builds, while a PRESENT value switches the alerts
   * projection to the durable `change_seq` cursor. The decimal-string shape
   * (`^\d{1,19}$`) covers every bigint value the sequence can assign; the
   * global ValidationPipe (forbidNonWhitelisted) answers 400 for a
   * malformed or unknown query parameter, and the service re-validates the
   * shape for direct (non-pipe) callers.
   */
  @IsOptional()
  @Matches(/^\d{1,19}$/, {
    message:
      'alertCursor must be a decimal sequence watermark (0 to 19 digits)',
  })
  @IsString()
  alertCursor?: string;
}

export interface InboundSyncSecurityProfileDto {
  isPinEnabled: boolean;
  isTotpEnabled: boolean;
  pinHash?: string | null;
}

export interface InboundSyncUserDto {
  id: string;
  name: string;
  email: string | null;
  role: string;
  /** The row's own tenant binding; non-optional because the read is tenant-scoped. */
  tenantId: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  securityProfile?: InboundSyncSecurityProfileDto | null;
}

export interface InboundSyncProductDto {
  id: string;
  name: string;
  uom: string;
  stock: number;
  averageCost: number;
  sellPrice: number;
  /**
   * Product fiscal fields, part of the inbound contract: the POS's invoice
   * fiscal calculator trusts the emitted rate as its source of truth, so a
   * Régimen General tenant must never receive an omitted (POS-defaulted 0.0)
   * rate. Non-optional: the row always carries them.
   */
  taxRate: number;
  isTaxExempt: boolean;
  isActive: boolean;
  isPerishable: boolean;
  /**
   * Resolved `catalog_values.id` for the product's canonical `category_code`
   * within the same tenant (`catalog_type = 'SALES_PRODUCT_CATEGORY'`). Null
   * when the product has no category code or the code has no catalog row:
   * the POS matches promotions by this identity, never by free-text names.
   */
  categoryId: string | null;
  /**
   * Display name of the resolved category (`catalog_values.name`), shipped so
   * the terminal can label the category without resolving the opaque id: the
   * POS renders it in its catalog filter and uses it for the glyph fallback of
   * the terminal experience standard §12.6. Null under the same conditions as
   * `categoryId`.
   */
  category: string | null;
  warehouseId?: string | null;
  productType?: string;
  inventoryPolicy?: ProductInventoryPolicy;
  mappingVersionId?: string | null;
  insumoId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  tenantId?: string;
  imageUrl?: string | null;
  /**
   * Pull origin metadata (issue #899, BOH read-only catalog). Origin contract
   * (review R3-001): the backend stamps 'DASHBOARD' on web-originated rows —
   * which today is every storable catalog row, since terminal catalog writes
   * are rejected upstream (#899 gate) and the sync/batch ingestion carries no
   * catalog rows. The type is a plain string so a future backend that stores
   * terminal-originated rows can stamp the originating device id truthfully;
   * POS terminals skip any non-DASHBOARD source (dashboard-only persistence).
   * Absence means the row applies unconditionally (legacy consumers /
   * non-stamped row types).
   */
  source?: string;
}

export interface InboundSyncCatalogValueDto {
  id: string;
  catalogType: string;
  code: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  /** Pull origin metadata; see InboundSyncProductDto.source (issue #899). */
  source?: string;
}

export interface InboundSyncBatchDto {
  id: string;
  insumoId: string;
  batchNumber: string;
  receivedDate: string | null;
  expirationDate: string;
  remainingStock: number;
  cost: number;
}

export interface InboundSyncInsumoDto {
  id: string;
  tenantId: string;
  name: string;
  purchaseUom: string;
  consumptionUom: string;
  conversionFactor: number;
  stock: number;
  averageCost: number;
  isActive: boolean;
  isPerishable: boolean;
  negativeStockPolicy: string;
  /**
   * FD-02: the sum of the remaining stock of this insumo's LOTS — the number
   * the cloud will actually draw from. Null when the insumo has no lots, and
   * then the aggregate `stock` is the only truth.
   */
  lotAvailableStock: number | null;
  /** FD-02: whether this insumo is managed by lots. */
  isBatchManaged: boolean;
  /** Stock alert thresholds (issue #521 S1); null when not configured. */
  parLevel: number | null;
  minStock: number | null;
  maxStock: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InboundSyncRecipeDto {
  id: string;
  tenantId: string;
  productId: string;
  ingredientId: string;
  ingredientType: string;
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
  /** Pull origin metadata; see InboundSyncProductDto.source (issue #899). */
  source?: string;
}

export interface InboundSyncRecipeVersionComponentDto {
  id: string;
  tenantId: string;
  /** Immutable parent link; consumers must not resolve through mutable recipes. */
  recipeVersionId: string;
  componentOrdinal: number;
  insumoId: string;
  quantityPerSaleUnit: number;
  grossQuantity: number;
  technicalShrinkPct: number;
  ingredientName: string | null;
  ingredientType: string;
  /** Null means the published component did not declare a UOM. */
  componentUom: string | null;
  referenceVersionId: string | null;
}

/**
 * Authority fact of one insumo referenced by a recipe version's own
 * components. Identity only: stock, averageCost and par levels stay in the
 * incremental `insumos` delta.
 */
export interface InboundSyncRecipeVersionInsumoDto {
  id: string;
  tenantId: string;
  name: string;
  /** The insumo's consumption UOM, stated by the backend. */
  uom: string;
}

export interface InboundSyncRecipeVersionDto {
  /** The immutable version identity, repeated explicitly for safe linkage. */
  id: string;
  recipeVersionId: string;
  tenantId: string;
  productId: string;
  /** Immutable POS document identity when the version originated from POS. */
  recipeDocumentId: string | null;
  productName: string | null;
  versionNumber: number;
  isActive: boolean;
  publicationState: 'PUBLISHED';
  effectiveAt: Date;
  effectiveUntil: Date | null;
  yieldQuantity: number;
  technicalShrinkPct: number;
  versionNote: string | null;
  publishedAt: Date | null;
  posCreatedAt: Date | null;
  origin: string;
  suggestionState: string;
  createdAt: Date;
  components: InboundSyncRecipeVersionComponentDto[];
  /**
   * Authority facts of the insumos this version's own components reference
   * (issue #519 U1). Deliberately per-version rather than a sibling delta
   * key: a version must never arrive at the POS with a component whose
   * insumo fact is missing, independently of what the incremental `insumos`
   * cursor returned in this page. The duplication across versions is the
   * fail-closed property; the closure may be `[]` for a version with no
   * components.
   */
  insumos: InboundSyncRecipeVersionInsumoDto[];
}

/**
 * One-way cloud-to-POS projection of one backend `forensic_alerts` row
 * (ST-05). The terminal derives lifecycle state from `resolvedAt`; the
 * backend deliberately does not fabricate acknowledged/note metadata it
 * does not have. Issue #489: the cursor for alerts is the top-level
 * `alertCursor` response member backed by the durable `change_seq`
 * assignment sequence — `createdAt` is informational delivery metadata, no
 * longer the continuation field (a backfilled alert with an older
 * `created_at` must not become invisible).
 */
export interface InboundSyncForensicAlertDto {
  id: string;
  alertType: string;
  severity: string;
  message: string;
  actorRole: string | null;
  status?: string;
  acknowledgedAt?: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

export interface InboundSyncLoyaltyRewardDto {
  id: string;
  tenantId: string;
  loyaltyProgramId: string;
  name: string;
  description: string | null;
  rewardType: string;
  costUnits: number;
  benefitConfig: Record<string, unknown>;
  status: string;
  startsAt: Date | null;
  endsAt: Date | null;
  presentationOrder: number;
  configVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface InboundSyncLoyaltyProgramDto {
  id: string;
  tenantId: string;
  name: string;
  programType: string;
  status: string;
  startsAt: Date | null;
  endsAt: Date | null;
  earningRule: Record<string, unknown>;
  eligibilityRule: Record<string, unknown>;
  configVersion: number;
  createdAt: Date;
  updatedAt: Date;
  /**
   * Full reward set of the returned program, not a delta of rewards: the
   * POS upserts rewards with conflict-replace, so re-delivering unchanged
   * rewards is idempotent, while delivering a program without its reward
   * closure would leave the terminal applying a partially known program.
   */
  rewards: InboundSyncLoyaltyRewardDto[];
}

/**
 * Arch §13.5 record kinds of the inbound Loyalty configuration stream.
 * `LOYALTY_TRANSACTION_APPEND` is a LEDGER append, not configuration, and
 * travels the outbound LOYALTY_LEDGER flow instead (§13.4).
 */
export type InboundSyncLoyaltyConfigRecord =
  | { type: 'PROGRAM_UPSERT'; payload: InboundSyncLoyaltyProgramDto }
  | { type: 'REWARD_UPSERT'; payload: InboundSyncLoyaltyRewardDto };

export interface InboundSyncPromotionDto {
  id: string;
  tenantId: string;
  name: string;
  type: string;
  targetProductId: string | null;
  targetCategoryId: string | null;
  // Convenio comercial: the customer the agreement is bound to. The POS
  // cannot evaluate a convenio without it, so it must travel with the delta
  // (otherwise the device stores a promotion that never matches a sale).
  targetCustomerId: string | null;
  code: string | null;
  restrictionType: string | null;
  usedCount: number;
  // Cupo máximo del convenio (issue #947): null = ilimitado. Sin esto el
  // POS no puede bloquear la aplicación del código al agotarse el cupo;
  // la autoridad del tope sigue siendo el UPDATE condicional del backend.
  maxUses: number | null;
  /**
   * Ventana del cupo (issue #1136, S8/T5): null = tope acumulado de
   * #947/#1132 (D3); 'day'/'month' = el tope cuenta los canjes DENTRO de la
   * ventana de calendario vigente (evaluada en America/Managua, D7).
   * Opcional en el contrato de lectura: un payload antiguo sin el campo se
   * sigue parseando — el POS trata campo ausente/null como acumulado.
   */
  maxUsesPeriod?: 'day' | 'month' | null;
  /**
   * Inicio de la ventana vigente (renovación auditable renew-window,
   * T3), ISO-8601. Null = la ventana de calendario misma. Opcional igual
   * que `maxUsesPeriod`; el POS calcula `windowStart =
   * max(truncado calendario del período, este instante)` (D7).
   */
  maxUsesWindowStartedAt?: string | null;
  buyQuantity: number;
  getQuantity: number;
  discountValue: number;
  minOrderAmount: number;
  daysOfWeek: string[] | null;
  startTime: string | null;
  endTime: string | null;
  startDate: number | null;
  endDate: number | null;
  priority: number;
  isStackable: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface InboundSyncCustomerDto {
  id: string;
  tenantId: string;
  name: string;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  /** PERSONA (default) or EMPRESA; EMPRESA never accumulates loyalty. */
  customerType: 'PERSONA' | 'EMPRESA' | null;
  pointsBalance: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * One selectable option inside a modifier group, projected for the POS
 * mirror. Inactive rows are shipped too: the terminal mirrors soft-deletes
 * from tombstones instead of guessing.
 */
export interface InboundSyncModifierOptionDto {
  id: string;
  groupId: string;
  name: string;
  /** Amount added to the product base price; may be negative (discounts). */
  priceDelta: number;
  isDefault: boolean;
  sortOrder: number;
  isActive: boolean;
  /**
   * R28 — the option's INVENTORY effect, so the POS can resolve the demand
   * of the line (an extra shot adds coffee; almond milk replaces the recipe's
   * whole milk). `NONE` is the default and means "price only", which is what
   * every option that never declared an effect does.
   */
  inventoryEffect: string;
  /** The insumo the effect acts ON: added (ADD) or substituted in (SWAP). */
  effectInsumoId: string | null;
  /** The insumo of the recipe component the effect affects. */
  effectTargetInsumoId: string | null;
  /**
   * The quantity to apply per sold unit, in the affected insumo's own
   * consumption unit. NULL means INHERIT it from the target component.
   */
  effectQuantity: number | null;
  /** The multiplier of a SCALE (2 = double). */
  effectFactor: number | null;
}

/** One reusable modifier group with its FULL option closure. */
export interface InboundSyncModifierGroupDto {
  id: string;
  name: string;
  minSelected: number;
  maxSelected: number;
  allowQuantities: boolean;
  sortOrder: number;
  isActive: boolean;
  /** Always present; `[]` for a group with no options. */
  options: InboundSyncModifierOptionDto[];
}

/**
 * Attaches a modifier group to a product CATEGORY. `catalogCode` embeds the
 * resolved `catalog_values.code` so the POS never resolves codes itself.
 */
export interface InboundSyncCategoryModifierGroupDto {
  id: string;
  catalogValueId: string;
  catalogCode: string;
  groupId: string;
  sortOrder: number;
}

/** Attaches a modifier group to a single PRODUCT (per-product exception). */
export interface InboundSyncProductModifierGroupDto {
  id: string;
  productId: string;
  groupId: string;
  sortOrder: number;
}

/** The supplier directory the terminal needs to register a purchase receipt. */
export interface InboundSyncSupplierDto {
  id: string;
  name: string;
  phone: string | null;
  contactPerson: string | null;
  creditTerms: string | null;
  isActive: boolean;
  updatedAt: Date;
}

export interface InboundSyncDeltasDto {
  products: InboundSyncProductDto[];
  catalogValues: InboundSyncCatalogValueDto[];
  insumos: InboundSyncInsumoDto[];
  /**
   * Supplier directory. The purchase form on the terminal needs a supplier to
   * register a receipt, and the cloud never sent one: a freshly linked device
   * opened `Registro de Compras` with an empty dropdown and had to create the
   * supplier by hand. Always populated by the service (empty when not
   * requested), like the other required keys.
   */
  suppliers: InboundSyncSupplierDto[];
  recipes: InboundSyncRecipeDto[];
  recipeVersions: InboundSyncRecipeVersionDto[];
  users: InboundSyncUserDto[];
  /**
   * One-way cloud-to-POS forensic alert projection (ST-05). Optional in the
   * type like `fiscalConfig` — older envelope literals and consumers predate
   * it — but the service always populates it (empty when not requested).
   */
  alerts?: InboundSyncForensicAlertDto[];
  /**
   * Loyalty programs with their embedded reward closure (slice 5d, finding
   * M1). Always populated by the service (empty when not requested), like
   * the other required keys.
   */
  loyaltyPrograms: InboundSyncLoyaltyProgramDto[];
  /**
   * T7 (arch §13.5): the same configuration stream as kind-tagged records —
   * the documented PROGRAM_UPSERT / REWARD_UPSERT stream, derived from the
   * same real rows as `loyaltyPrograms` (never fabricated). The legacy
   * camelCase channel stays untouched for existing POS mappers; the tagged
   * records are the normative §13.5 stream and are always populated (empty
   * when not requested, the documented `alerts` precedent).
   */
  loyaltyConfigRecords?: InboundSyncLoyaltyConfigRecord[];
  /** Promotions delta (slice 5d, finding M2). */
  promotions: InboundSyncPromotionDto[];
  /** Customers delta (slice 5d, finding M3). */
  customers: InboundSyncCustomerDto[];
  /**
   * Modifier-groups delta (groups with their option closure) plus the two
   * attachment tables. Optional in the type like `alerts` — older envelope
   * literals and consumers predate them — but the service always populates
   * them (empty when not requested), which is the documented `alerts`
   * precedent.
   */
  modifierGroups?: InboundSyncModifierGroupDto[];
  categoryModifierGroups?: InboundSyncCategoryModifierGroupDto[];
  productModifierGroups?: InboundSyncProductModifierGroupDto[];
  /**
   * #553 part 2 T3a: backoffice-issued credit notes as stored facts. Optional
   * in the type like `alerts` — older envelope literals predate it — but the
   * service always populates it (empty when not requested).
   */
  creditNotes?: InboundSyncCreditNoteDto[];
  /**
   * #937 T3: regular invoices voided administratively in the Backoffice.
   * Optional in the type like `alerts` — older envelope literals predate it — but the
   * service always populates it (empty when not requested).
   */
  voidedInvoices?: InboundSyncVoidedInvoiceDto[];
  batches?: InboundSyncBatchDto[];
  fiscalConfig?: FiscalConfigSnapshot | null;
  restaurantAreas?: InboundRestaurantAreaDeltaDto[];
  restaurantTables?: InboundRestaurantTableDeltaDto[];
  bcnOfficialExchangeRate?: number | null;
  bcnOfficialExchangeRateDate?: string | null;
  highestSequenceNumber?: number | null;
}

export interface InboundRestaurantAreaDeltaDto {
  id: string;
  name: string;
  displayOrder: number;
  isActive: boolean;
}

export interface InboundRestaurantTableDeltaDto {
  id: string;
  areaId: string;
  tableNumber: string;
  capacity: number;
}

/**
 * A credit note the POS receives as a document. Every field is read from the
 * invoices row — nothing is recomputed (issue #553 S9) — and the origin
 * invoice is referenced by id: the POS resolves its number from its own
 * local records. POS-issued notes never reach the backend (DEC-3 outbound
 * filter), so this channel carries backoffice-issued rows only, numbered in
 * CREDIT_NOTE_SERIES — a distinct format from the POS cursor (DEC-1).
 */
export interface InboundSyncCreditNoteDto {
  id: string;
  number: string;
  originInvoiceId: string | null;
  subtotal: number;
  totalTax: number;
  total: number;
  refundReasonCode: string | null;
  refundReasonPolicy: string | null;
  authorizedByUserId: string | null;
  authorizedByRole: string | null;
  isCanceled: boolean;
  paymentStatus: string;
  globalTaxOverride: boolean;
  bcnOfficialRate: number;
  commercialRate: number;
  totalUsd: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * #937 T3: regular invoices voided administratively in the Backoffice.
 * The POS receives these stored facts to mark its local SQLite rows as
 * canceled and apply compensating inventory movements without altering cash shift.
 */
export interface InboundSyncVoidedInvoiceDto {
  id: string;
  number: string;
  isCanceled: boolean;
  voidReason: string | null;
  updatedAt: string;
}

/** Statuses the negotiation answers an opted-in client with (design §12). */
export type HumanAuthorizationDeliveryStatus =
  | 'DISABLED'
  | 'UPGRADE_REQUIRED'
  | 'RECOVERY_REQUIRED';

export interface HumanAuthorizationDeliveryDto {
  /**
   * `DELIVER` carries the next epoch this terminal is missing. The three
   * status values carry no epoch, because none of them is a policy to apply.
   */
  status: 'DELIVER' | HumanAuthorizationDeliveryStatus;
  epoch?: Record<string, unknown>;
  sequence?: string;
  digest?: string;
}

export interface InboundSyncResponseDto {
  status: 'success';
  serverTime: string;
  currentVersion: number;
  /**
   * Forensic-alert continuation cursor (issue #489 D4), always present as a
   * decimal string next to `currentVersion`. Cursor mode (the terminal sent
   * `alertCursor`): the last returned `change_seq`, or the request cursor
   * echoed when the page is empty. Legacy mode (no `alertCursor` sent):
   * "0", so the client's next cursor pull replays the tenant's alert
   * history once, losslessly — the POS applies each alert insert-if-absent
   * with its lifecycle guards, making that replay idempotent. Independent
   * of `currentVersion`: the shared inbound timestamp cursor used by every
   * other delta is untouched (S5).
   */
  alertCursor: string;
  deltas: InboundSyncDeltasDto;
  fiscalConfig?: FiscalConfigSnapshot | null;
  bcnOfficialExchangeRate?: number | null;
  bcnOfficialExchangeRateDate?: string | null;
  highestSequenceNumber?: number | null;
  /**
   * Present only when the terminal negotiated OHAC delivery and there is
   * something to answer: an epoch to apply, or an explicit non-delivery
   * status. Absent for a client that never opted in — and absent while the
   * terminal is already current, so absence never means `DISABLED`.
   */
  humanAuthorization?: HumanAuthorizationDeliveryDto;
}
