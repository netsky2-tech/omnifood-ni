export interface ValuationItem {
  id: string;
  name: string;
  consumptionUom: string;
  warehouseId?: string;
  isPerishable: boolean;
  stock: number;
  averageCostNio: number;
  totalValuationNio: number;
  stockMin?: number;
  stockMax?: number;
  parLevel?: number;
  isLowStock: boolean;
  isNegativeStock: boolean;
}

export interface ValuationReport {
  totalValuationNio: number;
  totalItemsCount: number;
  itemsWithStockCount: number;
  itemsLowStockCount: number;
  itemsNegativeStockCount: number;
  generatedAt: string;
  items: ValuationItem[];
}

export interface CogsItem {
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  salesQuantity: number;
  salesCostNio: number;
  shrinkageQuantity: number;
  shrinkageCostNio: number;
  totalQuantity: number;
  totalCostNio: number;
  costPercentage: number;
}

export interface CogsReport {
  fromDate: string;
  toDate: string;
  totalCogsNio: number;
  salesCogsNio: number;
  shrinkageCogsNio: number;
  generatedAt: string;
  items: CogsItem[];
}

export const MovementType = {
  SALE: "SALE",
  SALE_CANCEL: "SALE_CANCEL",
  PURCHASE: "PURCHASE",
  ENTRADA_COMPRA: "ENTRADA_COMPRA",
  SHRINKAGE: "SHRINKAGE",
  PRODUCTION: "PRODUCTION",
  CREDIT_NOTE_RESTOCK: "CREDIT_NOTE_RESTOCK",
  ADJUSTMENT: "ADJUSTMENT",
  REVERSAL: "REVERSAL",
  VALUATION_WRITEDOWN: "VALUATION_WRITEDOWN",
  INITIAL_STOCK: "INITIAL_STOCK",
} as const;

export type MovementType = (typeof MovementType)[keyof typeof MovementType];

export interface KardexMovement {
  id: string;
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  type: MovementType;
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  unitCostNio?: number;
  totalCostNio?: number;
  averageCostAfterNio?: number;
  reason?: string;
  sourceDocumentType?: string;
  sourceDocumentId?: string;
  createdAt: string;
}

/**
 * One entry of the platform units-of-measure catalog (with the anchor
 * factor). `factorToAnchor` is null for the container/serving families,
 * which carry no universal factor: their content is declared per insumo.
 */
export interface PlatformUomEntry {
  code: string;
  name: string;
  dimension: "mass" | "volume" | "count" | "container" | "serving";
  factorToAnchor: number | null;
  aliases: string[];
}

export interface KardexReport {
  totalCount: number;
  filters: {
    from?: string;
    to?: string;
    insumoId?: string;
    type?: MovementType;
    warehouseId?: string;
  };
  generatedAt: string;
  movements: KardexMovement[];
}

export type AlertSeverity = "CRITICAL" | "WARNING" | "NEGATIVE_STOCK";

export interface InventoryAlert {
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  warehouseId?: string;
  isPerishable: boolean;
  stock: number;
  minStock?: number;
  parLevel?: number;
  severity: AlertSeverity;
  message: string;
  suggestedReorderQuantity: number;
  unitCostNio: number | null;
  estimatedReplenishmentCostNio: number | null;
}

export interface AlertsSummary {
  totalAlertsCount: number;
  criticalCount: number;
  warningCount: number;
  negativeCount: number;
  totalEstimatedReplenishmentCostNio: number | null;
  itemsWithoutCostCount: number;
  generatedAt: string;
  alerts: InventoryAlert[];
}

export interface KardexFilters {
  from?: string;
  to?: string;
  insumoId?: string;
  type?: MovementType;
  warehouseId?: string;
  limit?: number;
  offset?: number;
}

// --- Purchase history (owner dashboard oversight read) ---

export interface PurchaseDocumentItem {
  id: string;
  tenant_id: string;
  insumo_id: string;
  supplier_id: string;
  invoice_number: string;
  document_type: string;
  correction_reason: string | null;
  correction_for_purchase_document_id: string | null;
  fiscal_authorization_code: string | null;
  invoice_date: string;
  entry_date: string;
  entry_timestamp: string;
  quantity: number;
  unit_cost: number;
  currency: string;
  bcn_rate: number;
  unit_cost_nio: number;
  projected_cpp_nio: number;
  lot_code: string | null;
  received_date: string | null;
  expiration_date: string | null;
  created_at: string;
  insumo?: { id: string; name: string; consumptionUom?: string } | null;
  supplier?: { id: string; name: string } | null;
}

export interface PurchaseFilters {
  startDate?: string;
  endDate?: string;
  supplierId?: string;
  insumoId?: string;
  limit?: number;
}

// --- SOHO purchases: manual web entry (human transport) ---

export interface SupplierItem {
  id: string;
  name: string;
  phone: string | null;
  contact_person: string | null;
  credit_terms: string | null;
  is_active: boolean;
}

export interface ManualPurchaseInput {
  insumoId: string;
  supplierId: string;
  invoiceNumber: string;
  fiscalAuthorizationCode?: string;
  quantity: number;
  unitCost: number;
  currency: 'NIO' | 'USD';
  invoiceDate: string;
  entryTimestamp: string;
  fxRateMode?: 'explicit' | 'official';
  bcnRate?: number;
  lotCode?: string;
  receivedDate?: string;
  expirationDate?: string;
  costIncludesIva?: boolean;
}

export interface ManualPurchaseBatchLineInput {
  insumoId: string;
  quantity: number;
  unitCost: number;
  costIncludesIva?: boolean;
  lotCode?: string;
  receivedDate?: string;
  expirationDate?: string;
}

export interface ManualPurchaseBatchInput {
  supplierId: string;
  invoiceNumber: string;
  fiscalAuthorizationCode?: string;
  currency: 'NIO' | 'USD';
  invoiceDate: string;
  entryTimestamp: string;
  fxRateMode?: 'explicit' | 'official';
  bcnRate?: number;
  costIncludesIva?: boolean;
  lines: ManualPurchaseBatchLineInput[];
}

export interface PurchaseCorrectionInput {
  reason: string;
}

export interface CreateSupplierInput {
  name: string;
  phone?: string;
  contactPerson?: string;
  creditTerms?: string;
}

export interface UpdateSupplierInput {
  name?: string;
  phone?: string;
  contactPerson?: string;
  creditTerms?: string;
  isActive?: boolean;
}

export interface SupplierFilters {
  includeInactive?: boolean;
}

/** Mirrors InventoryPurchaseService.PurchasePreview (backend). */
export interface PurchasePreviewResult {
  invoiceDate: string;
  currency: string;
  bcnRate: number;
  bcnRateSource: string;
  unitCostNio: number;
  previousCppNio: number;
  projectedCppNio: number;
  previousStock: number;
  projectedStock: number;
  requiresBatchTracking: boolean;
}

export interface CountSessionSummary {
  id: string;
  warehouseId: string;
  warehouseName: string;
  status: string;
  notes: string | null;
  cutoffAt: string;
  postedAt: string | null;
  createdAt: string;
  entryCount: number;
  lineCount: number;
  disputedCount: number;
}

export interface CountSessionFilters {
  from?: string;
  to?: string;
  limit?: number;
}

export type ShrinkageReasonCode =
  | "VENCIDO"
  | "DESECHO_COCINA"
  | "DETERIORO_BODEGA"
  | "CORTESIA_DEGUSTACION"
  | "SIN_MOTIVO";

export interface ShrinkageByReasonItem {
  reason: ShrinkageReasonCode;
  eventCount: number;
  movementCount: number;
  totalQuantity: number;
  totalCostNio: number;
  costPercentage: number;
}

export interface ShrinkageByInsumoReasonBreakdown {
  reason: ShrinkageReasonCode;
  quantity: number;
  costNio: number;
}

export interface ShrinkageByInsumoItem {
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  eventCount: number;
  totalQuantity: number;
  totalCostNio: number;
  costPercentage: number;
  primaryReason: ShrinkageReasonCode;
  reasonBreakdown: ShrinkageByInsumoReasonBreakdown[];
}

export interface ShrinkageSummaryReport {
  fromDate: string;
  toDate: string;
  totalEventsCount: number;
  totalMovementsCount: number;
  totalCostNio: number;
  byReason: ShrinkageByReasonItem[];
  byInsumo: ShrinkageByInsumoItem[];
  generatedAt: string;
}

export type LotExpirationStatus = "EXPIRED" | "EXPIRING_SOON";

export interface LotExpirationAlertItem {
  batchId: string;
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  batchNumber: string;
  receivedDate: string;
  expirationDate: string;
  daysRemaining: number;
  status: LotExpirationStatus;
  remainingStock: number;
  unitCostNio: number;
  estimatedValueNio: number;
}

export interface LotExpirationAlertsReport {
  asOfDate: string;
  windowDays: number;
  totalLotsCount: number;
  expiredCount: number;
  expiringSoonCount: number;
  expiredValueNio: number;
  expiringSoonValueNio: number;
  generatedAt: string;
  lots: LotExpirationAlertItem[];
}

export interface ManualShrinkageInput {
  targetType?: "INSUMO" | "PRODUCT";
  insumoId?: string;
  productId?: string;
  quantity: number;
  reason: string;
  observation: string;
}

export interface ManualCountSessionEntryInput {
  insumoId: string;
  physicalQuantity: number;
  notes?: string;
}

export interface CreateManualCountSessionInput {
  countedBy?: string;
  notes?: string;
  warehouseName?: string;
  entries: ManualCountSessionEntryInput[];
}

export type ManualAdjustmentType = "INITIAL_STOCK" | "MANUAL_IN" | "MANUAL_OUT";

export interface ManualInventoryAdjustmentInput {
  insumoId: string;
  adjustmentType: ManualAdjustmentType;
  quantity: number;
  unitCostNio?: number;
  observation?: string;
  lotCode?: string;
  receivedDate?: string;
  expirationDate?: string;
}

export interface WarehouseItem {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWarehouseInput {
  name: string;
  description?: string;
}

export interface WarehouseBalanceItem {
  id: string;
  warehouseId: string;
  warehouseName: string;
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  stock: number;
  updatedAt: string;
}

export interface WarehouseTransferItem {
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

export interface CreateWarehouseTransferInput {
  insumoId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  notes?: string;
}

export interface WarehouseTransferResult {
  transfer: WarehouseTransferItem;
  fromBalanceStock: number;
  toBalanceStock: number;
  outMovementId: string;
  inMovementId: string;
}
