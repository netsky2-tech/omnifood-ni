import { api, type ApiClientMethodOptions } from "@/lib/api";
import { downloadBinaryFile } from "@/lib/download";
import type { Insumo } from "@/features/recipes/types";
import type {
  ValuationReport,
  CogsReport,
  KardexReport,
  AlertsSummary,
  KardexFilters,
  PurchaseDocumentItem,
  PurchaseFilters,
  SupplierItem,
  SupplierFilters,
  ManualPurchaseInput,
  ManualPurchaseBatchInput,
  PurchaseCorrectionInput,
  CreateSupplierInput,
  UpdateSupplierInput,
  PurchasePreviewResult,
  PlatformUomEntry,
  CountSessionSummary,
  CountSessionFilters,
  ShrinkageSummaryReport,
  LotExpirationAlertsReport,
  ManualShrinkageInput,
  CreateManualCountSessionInput,
  ManualInventoryAdjustmentInput,
  WarehouseItem,
  CreateWarehouseInput,
  WarehouseBalanceItem,
  WarehouseTransferItem,
  CreateWarehouseTransferInput,
  WarehouseTransferResult,
} from "./types";
import {
  normalizeInventoryCoverage,
  type InventoryCoverage,
} from "./inventory-types";

function toQueryParams(
  params: Record<string, string | number | undefined> | KardexFilters,
): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== "",
  );
  if (entries.length === 0) return "";
  return "?" + new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
}

export function fetchValuation(opts?: ApiClientMethodOptions) {
  return opts ? api.get<ValuationReport>("/inventory/reports/valuation", opts) : api.get<ValuationReport>("/inventory/reports/valuation");
}

/**
 * COGS read model with the WU2 `inventoryCoverage` trust evidence appended.
 * The base CogsReport shape lives in ./types (shared with the inventory
 * page); coverage is additive. Optional on the type so producers that do not
 * know the field (older wires, test fixtures) stay assignable — the gate
 * treats undefined exactly like null: fail closed.
 */
export interface CogsReportWithCoverage extends CogsReport {
  inventoryCoverage?: InventoryCoverage | null;
}

export async function fetchCogs(
  from?: string,
  to?: string,
  opts?: ApiClientMethodOptions,
): Promise<CogsReportWithCoverage> {
  const url = `/inventory/reports/cogs${toQueryParams({ from, to })}`;
  const raw = opts ? await api.get<unknown>(url, opts) : await api.get<unknown>(url);
  const report = raw as CogsReport;
  return {
    ...report,
    inventoryCoverage: normalizeInventoryCoverage(
      (raw as Record<string, unknown> | null)?.inventoryCoverage ?? null,
    ),
  };
}

export function fetchKardex(filters: KardexFilters = {}, opts?: ApiClientMethodOptions) {
  const url = `/inventory/reports/kardex${toQueryParams(filters)}`;
  return opts ? api.get<KardexReport>(url, opts) : api.get<KardexReport>(url);
}

export function fetchAlerts(opts?: ApiClientMethodOptions) {
  return opts ? api.get<AlertsSummary>("/inventory/reports/alerts", opts) : api.get<AlertsSummary>("/inventory/reports/alerts");
}

export function fetchShrinkageSummary(
  from?: string,
  to?: string,
  opts?: ApiClientMethodOptions,
) {
  const url = `/inventory/reports/shrinkage-summary${toQueryParams({ from, to })}`;
  return opts
    ? api.get<ShrinkageSummaryReport>(url, opts)
    : api.get<ShrinkageSummaryReport>(url);
}

export function fetchLotExpirations(
  windowDays?: number,
  opts?: ApiClientMethodOptions,
) {
  const url = `/inventory/reports/lot-expirations${toQueryParams({ windowDays })}`;
  return opts
    ? api.get<LotExpirationAlertsReport>(url, opts)
    : api.get<LotExpirationAlertsReport>(url);
}

/**
 * The PLATFORM units-of-measure catalog with its anchor factors.
 *
 * The insumo form used to carry a hardcoded list of "common factors"
 * (LB→G 454, KG→G 1000, DOCENA→UN 12) that had drifted from the platform
 * catalog: the platform anchor for a pound is 453.59237 g, so the suggested
 * 454 was REJECTED by the server on save. The factors are now derived from
 * the platform anchors, so the form can never offer a value the guard
 * refuses.
 */
export function fetchPlatformUomCatalog(opts?: ApiClientMethodOptions) {
  return opts
    ? api.get<PlatformUomEntry[]>("/inventory/uom-catalog", opts)
    : api.get<PlatformUomEntry[]>("/inventory/uom-catalog");
}

export function fetchPurchases(filters: PurchaseFilters = {}, opts?: ApiClientMethodOptions) {
  const url = `/inventory/purchases${toQueryParams({
    startDate: filters.startDate,
    endDate: filters.endDate,
    supplierId: filters.supplierId,
    insumoId: filters.insumoId,
    limit: filters.limit,
  })}`;
  return opts ? api.get<PurchaseDocumentItem[]>(url, opts) : api.get<PurchaseDocumentItem[]>(url);
}

// --- SOHO purchases: manual web entry (human transport routes) ---

export function fetchSuppliers(
  filters: SupplierFilters = {},
  opts?: ApiClientMethodOptions,
) {
  const query = filters.includeInactive ? "?includeInactive=true" : "";
  const url = `/inventory/suppliers${query}`;
  return opts
    ? api.get<SupplierItem[]>(url, opts)
    : api.get<SupplierItem[]>(url);
}

export function createSupplier(input: CreateSupplierInput) {
  return api.post<SupplierItem>("/inventory/suppliers", input);
}

export function updateSupplier(id: string, input: UpdateSupplierInput) {
  return api.put<SupplierItem>(`/inventory/suppliers/${id}`, input);
}

/**
 * Live CPP preview via the existing human route `POST /inventory/purchase`.
 * Same field contract as the manual purchase; the preview runs no write
 * (no kardex line, no document).
 */
export function fetchPurchasePreview(input: ManualPurchaseInput) {
  return api.post<PurchasePreviewResult>("/inventory/purchase", input);
}

export function fetchResaleInsumos(opts?: ApiClientMethodOptions) {
  return api.get<Insumo[]>("/insumos?catalogKind=PRODUCT_RESALE", opts);
}

/** Manual purchase registration — human route, reuses backend recordPurchase. */
export function createManualPurchase(input: ManualPurchaseInput) {
  return api.post<{ purchaseDocument: PurchaseDocumentItem }>(
    "/inventory/purchases/manual",
    input,
  );
}

/** P1-5: Atomic multi-line manual purchase registration under one invoice. */
export function createManualPurchaseBatch(input: ManualPurchaseBatchInput) {
  return api.post<{
    invoiceNumber: string;
    supplierId: string;
    lineCount: number;
    lines: Array<{ purchaseDocument: PurchaseDocumentItem }>;
  }>("/inventory/purchases/manual/batch", input);
}

/** P1-5: Full purchase reversal via POST /inventory/purchases/:id/correction. */
export function correctPurchase(id: string, input: PurchaseCorrectionInput) {
  return api.post<{ correctionDocument: PurchaseDocumentItem }>(
    `/inventory/purchases/${encodeURIComponent(id)}/correction`,
    input,
  );
}

/** Batch 3A (P2-9): Web-authored shrinkage registration. */
export function recordManualShrinkage(input: ManualShrinkageInput) {
  return api.post<Record<string, unknown>>("/inventory/shrinkage/manual", input);
}

/** Batch 3A (P2-9): Web-authored physical count session (R-05/R-06). */
export function createManualCountSession(input: CreateManualCountSessionInput) {
  return api.post<{
    sessionId: string;
    movementsCreated: number;
    skippedExisting: boolean;
  }>("/inventory/count-sessions/manual", input);
}

/** Batch 3A (P2-9): Initial stock or manual inventory adjustment. */
export function recordManualAdjustment(input: ManualInventoryAdjustmentInput) {
  return api.post<{
    movementId: string;
    sourceDocumentId: string;
    sourceDocumentType: string;
    insumoId: string;
    previousStock: number;
    newStock: number;
    unitCostNio: number;
    totalCostNio: number;
    averageCostAfterNio: number;
    batchId: string | null;
  }>("/inventory/adjustments/manual", input);
}

export function fetchCountSessions(
  filters: CountSessionFilters = {},
  opts?: ApiClientMethodOptions,
): Promise<CountSessionSummary[]> {
  const query = toQueryParams({
    from: filters.from,
    to: filters.to,
    limit: filters.limit,
  });
  const url = `/inventory/reports/count-sessions${query}`;
  return opts
    ? api.get<CountSessionSummary[]>(url, opts)
    : api.get<CountSessionSummary[]>(url);
}

export async function downloadCountSessionPrintablePdf(
  sessionId: string,
): Promise<void> {
  const sanitized =
    sessionId
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "sesion";
  await downloadBinaryFile(
    `/inventory/reports/count-sessions/${encodeURIComponent(sessionId)}/printable-list`,
    `conteo-fisico-${sanitized}.pdf`,
  );
}

export async function downloadValuationExport(
  format: "csv" | "xlsx",
): Promise<void> {
  await downloadBinaryFile(
    `/inventory/reports/valuation/export?format=${format}`,
    `valoracion-inventario.${format}`,
  );
}

export async function downloadKardexExport(
  filters: KardexFilters = {},
  format: "csv" | "xlsx",
): Promise<void> {
  const query = toQueryParams({
    from: filters.from,
    to: filters.to,
    insumoId: filters.insumoId,
    type: filters.type,
    warehouseId: filters.warehouseId,
    format,
  });
  await downloadBinaryFile(
    `/inventory/reports/kardex/export${query}`,
    `kardex-movimientos.${format}`,
  );
}

export async function downloadPurchasesExport(
  filters: PurchaseFilters = {},
  format: "csv" | "xlsx",
): Promise<void> {
  const query = toQueryParams({
    startDate: filters.startDate,
    endDate: filters.endDate,
    supplierId: filters.supplierId,
    insumoId: filters.insumoId,
    limit: filters.limit,
    format,
  });
  await downloadBinaryFile(
    `/inventory/purchases/export${query}`,
    `historial-compras.${format}`,
  );
}

export async function downloadDishMarginsExport(
  from: string | undefined,
  to: string | undefined,
  format: "csv" | "xlsx",
): Promise<void> {
  const query = toQueryParams({ from, to, format });
  await downloadBinaryFile(
    `/inventory/reports/dish-margins/export${query}`,
    `margen-por-plato.${format}`,
  );
}

/** Batch 3B (P2-9): Warehouses and inter-warehouse stock transfers. */
export function fetchWarehouses(
  includeInactive = false,
  opts?: ApiClientMethodOptions,
) {
  const query = includeInactive ? "?includeInactive=true" : "";
  const url = `/inventory/warehouses${query}`;
  return opts ? api.get<WarehouseItem[]>(url, opts) : api.get<WarehouseItem[]>(url);
}

export function createWarehouse(input: CreateWarehouseInput) {
  return api.post<WarehouseItem>("/inventory/warehouses", input);
}

export function fetchWarehouseBalances(
  warehouseId?: string,
  opts?: ApiClientMethodOptions,
) {
  const url = `/inventory/warehouses/balances${toQueryParams({ warehouseId })}`;
  return opts
    ? api.get<WarehouseBalanceItem[]>(url, opts)
    : api.get<WarehouseBalanceItem[]>(url);
}

export function fetchWarehouseTransfers(
  filters: { insumoId?: string; warehouseId?: string; limit?: number } = {},
  opts?: ApiClientMethodOptions,
) {
  const url = `/inventory/warehouses/transfers${toQueryParams(filters)}`;
  return opts
    ? api.get<WarehouseTransferItem[]>(url, opts)
    : api.get<WarehouseTransferItem[]>(url);
}

export function createWarehouseTransfer(input: CreateWarehouseTransferInput) {
  return api.post<WarehouseTransferResult>(
    "/inventory/warehouses/transfers",
    input,
  );
}
