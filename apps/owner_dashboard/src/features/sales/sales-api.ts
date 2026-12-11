import { api, type ApiClientMethodOptions } from "@/lib/api";
import { downloadBinaryFile } from "@/lib/download";
import type {
  SalesDashboardReport,
  HourlySalesReport,
  TopProductsReport,
  CashierPerformanceReport,
  LowRotationReport,
  LowRotationSegment,
} from "./types";

function toQueryParams(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== "",
  );
  if (entries.length === 0) return "";
  return "?" + new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
}

export function fetchSalesDashboard(startDate?: string, endDate?: string, opts?: ApiClientMethodOptions) {
  const url = `/sales/reports/dashboard${toQueryParams({ startDate, endDate })}`;
  return opts ? api.get<SalesDashboardReport>(url, opts) : api.get<SalesDashboardReport>(url);
}

export function fetchHourlySales(
  startDateOrDate?: string,
  endDate?: string,
  opts?: ApiClientMethodOptions,
) {
  const isRange = Boolean(startDateOrDate && endDate && startDateOrDate !== endDate);
  const params = isRange
    ? { startDate: startDateOrDate, endDate }
    : { date: startDateOrDate };
  const url = `/sales/reports/hourly-sales${toQueryParams(params)}`;
  return opts ? api.get<HourlySalesReport>(url, opts) : api.get<HourlySalesReport>(url);
}

export function fetchTopProducts(startDate?: string, endDate?: string, limit?: number, opts?: ApiClientMethodOptions) {
  const url = `/sales/reports/top-products${toQueryParams({ startDate, endDate, limit })}`;
  return opts ? api.get<TopProductsReport>(url, opts) : api.get<TopProductsReport>(url);
}

export function fetchCashierPerformance(startDate?: string, endDate?: string, opts?: ApiClientMethodOptions) {
  const url = `/sales/reports/cashier-performance${toQueryParams({ startDate, endDate })}`;
  return opts ? api.get<CashierPerformanceReport>(url, opts) : api.get<CashierPerformanceReport>(url);
}

export async function downloadCashierPerformanceExport(
  startDate: string | undefined,
  endDate: string | undefined,
  format: "csv" | "xlsx",
): Promise<void> {
  const query = toQueryParams({ startDate, endDate, format });
  await downloadBinaryFile(
    `/sales/reports/export/cashier-performance${query}`,
    `desempeno-cajeros.${format}`,
  );
}

export interface FetchLowRotationParams {
  startDate?: string;
  endDate?: string;
  limit?: number;
  categoryCode?: string;
}

export function fetchLowRotationReport(
  params?: FetchLowRotationParams,
  opts?: ApiClientMethodOptions,
) {
  const url = `/sales/reports/low-rotation${toQueryParams({
    startDate: params?.startDate,
    endDate: params?.endDate,
    limit: params?.limit,
    categoryCode: params?.categoryCode,
  })}`;
  return opts ? api.get<LowRotationReport>(url, opts) : api.get<LowRotationReport>(url);
}

export async function downloadLowRotationExport(
  params: {
    startDate?: string;
    endDate?: string;
    segment?: LowRotationSegment;
    categoryCode?: string;
  },
  format: "csv" | "xlsx",
): Promise<void> {
  const query = toQueryParams({
    startDate: params.startDate,
    endDate: params.endDate,
    segment: params.segment,
    categoryCode: params.categoryCode,
    format,
  });
  await downloadBinaryFile(
    `/sales/reports/export/low-rotation${query}`,
    `baja-rotacion-sin-ventas.${format}`,
  );
}
