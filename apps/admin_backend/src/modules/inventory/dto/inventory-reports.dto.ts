import { MovementType } from '../entities/inventory-movement.entity';
import { MermaReason } from '../merma-taxonomy';

export interface InventoryValuationItemDto {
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

export interface InventoryValuationReportDto {
  totalValuationNio: number;
  totalItemsCount: number;
  itemsWithStockCount: number;
  itemsLowStockCount: number;
  itemsNegativeStockCount: number;
  generatedAt: string;
  items: InventoryValuationItemDto[];
}

export interface CogsReportItemDto {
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

export type InventoryCoverageStatus = 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE';

export type InventoryCoverageReasonCode =
  | 'MISSING_INVENTORY_IMPACT'
  | 'NO_EXPLICIT_INSUMO_MAPPING'
  | 'MISSING_COST_BASIS'
  | 'ZERO_COST_BASIS'
  | 'UNRESOLVED_SOURCE_DOCUMENT'
  | 'INCOMPLETE_SYNC';

/**
 * Trust evidence for the COGS figure. NOT freshness and NOT derived from
 * `salesCogsNio`: coverage answers "can we establish the authoritative cost
 * for every relevant sale of the period". A tenant can be sync COMPLETE and
 * still be coverage PARTIAL.
 */
export interface InventoryCoverageDto {
  status: InventoryCoverageStatus;
  costedSalesCount: number;
  uncostedSalesCount: number;
  reasonCodes?: InventoryCoverageReasonCode[];
}

export interface CogsReportDto {
  fromDate: string;
  toDate: string;
  totalCogsNio: number;
  salesCogsNio: number;
  shrinkageCogsNio: number;
  inventoryCoverage: InventoryCoverageDto;
  generatedAt: string;
  items: CogsReportItemDto[];
}

export interface KardexFilterQueryDto {
  from?: string;
  to?: string;
  insumoId?: string;
  type?: MovementType;
  warehouseId?: string;
  limit?: number;
  offset?: number;
}

export interface KardexReportItemDto {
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

export interface KardexReportDto {
  totalCount: number;
  filters: {
    from?: string;
    to?: string;
    insumoId?: string;
    type?: MovementType;
    warehouseId?: string;
  };
  generatedAt: string;
  movements: KardexReportItemDto[];
}

export type InventoryAlertSeverity = 'CRITICAL' | 'WARNING' | 'NEGATIVE_STOCK';

export interface InventoryAlertItemDto {
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  warehouseId?: string;
  isPerishable: boolean;
  stock: number;
  minStock?: number;
  parLevel?: number;
  severity: InventoryAlertSeverity;
  message: string;
  suggestedReorderQuantity: number;
  unitCostNio: number | null;
  estimatedReplenishmentCostNio: number | null;
}

export interface InventoryAlertsSummaryDto {
  totalAlertsCount: number;
  criticalCount: number;
  warningCount: number;
  negativeCount: number;
  totalEstimatedReplenishmentCostNio: number | null;
  itemsWithoutCostCount: number;
  generatedAt: string;
  alerts: InventoryAlertItemDto[];
}

export type ShrinkageReasonCode = MermaReason | 'SIN_MOTIVO';

export interface ShrinkageByReasonItemDto {
  reason: ShrinkageReasonCode;
  eventCount: number;
  movementCount: number;
  totalQuantity: number;
  totalCostNio: number;
  costPercentage: number;
}

export interface ShrinkageByInsumoReasonBreakdownDto {
  reason: ShrinkageReasonCode;
  quantity: number;
  costNio: number;
}

export interface ShrinkageByInsumoItemDto {
  insumoId: string;
  insumoName: string;
  consumptionUom: string;
  eventCount: number;
  totalQuantity: number;
  totalCostNio: number;
  costPercentage: number;
  primaryReason: ShrinkageReasonCode;
  reasonBreakdown: ShrinkageByInsumoReasonBreakdownDto[];
}

export interface ShrinkageSummaryReportDto {
  fromDate: string;
  toDate: string;
  totalEventsCount: number;
  totalMovementsCount: number;
  totalCostNio: number;
  byReason: ShrinkageByReasonItemDto[];
  byInsumo: ShrinkageByInsumoItemDto[];
  generatedAt: string;
}

export type LotExpirationStatus = 'EXPIRED' | 'EXPIRING_SOON';

export interface LotExpirationAlertItemDto {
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

export interface LotExpirationAlertsReportDto {
  asOfDate: string;
  windowDays: number;
  totalLotsCount: number;
  expiredCount: number;
  expiringSoonCount: number;
  expiredValueNio: number;
  expiringSoonValueNio: number;
  generatedAt: string;
  lots: LotExpirationAlertItemDto[];
}
