import { api, type ApiClientMethodOptions } from "@/lib/api";
import { downloadBinaryFile } from "@/lib/download";
import type {
  MonthlyFiscalSummary,
  VoidedInvoicesReport,
  SequenceAuditReport,
  SalesBookExport,
  ZReportsExport,
} from "./types";

function toQueryParams(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== "",
  );
  if (entries.length === 0) return "";
  return "?" + new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
}

export function fetchMonthlyFiscalSummary(year?: number, month?: number, opts?: ApiClientMethodOptions) {
  return api.get<MonthlyFiscalSummary>(
    `/sales/reports/fiscal/monthly-summary${toQueryParams({ year, month })}`,
    opts,
  );
}

export function fetchVoidedInvoices(startDate?: string, endDate?: string, opts?: ApiClientMethodOptions) {
  return api.get<VoidedInvoicesReport>(
    `/sales/reports/fiscal/voided-invoices${toQueryParams({ startDate, endDate })}`,
    opts,
  );
}

export function fetchSequenceAudit(startDate?: string, endDate?: string, terminalId?: string, opts?: ApiClientMethodOptions) {
  return api.get<SequenceAuditReport>(
    `/sales/reports/fiscal/sequence-audit${toQueryParams({ startDate, endDate, terminalId })}`,
    opts,
  );
}

export function fetchSalesBookExport(startDate?: string, endDate?: string, format?: string, opts?: ApiClientMethodOptions) {
  return api.get<SalesBookExport>(
    `/sales/reports/export/sales-book${toQueryParams({ startDate, endDate, format })}`,
    opts,
  );
}

export function fetchZReportsExport(startDate?: string, endDate?: string, format?: string, opts?: ApiClientMethodOptions) {
  return api.get<ZReportsExport>(
    `/sales/reports/export/z-reports${toQueryParams({ startDate, endDate, format })}`,
    opts,
  );
}

export async function downloadSalesBookFile(params: {
  startDate?: string;
  endDate?: string;
  format: "xlsx" | "pdf";
}): Promise<void> {
  const query = toQueryParams({
    startDate: params.startDate,
    endDate: params.endDate,
    format: params.format,
  });
  const fileSuffix = `${params.startDate ?? "inicio"}_${params.endDate ?? "fin"}`;
  await downloadBinaryFile(
    `/sales/reports/export/sales-book${query}`,
    `libro_ventas_${fileSuffix}.${params.format}`,
  );
}

export async function downloadZReportsFile(params: {
  startDate?: string;
  endDate?: string;
  format: "xlsx" | "pdf";
}): Promise<void> {
  const query = toQueryParams({
    startDate: params.startDate,
    endDate: params.endDate,
    format: params.format,
  });
  const fileSuffix = `${params.startDate ?? "inicio"}_${params.endDate ?? "fin"}`;
  await downloadBinaryFile(
    `/sales/reports/export/z-reports${query}`,
    `reportes_z_${fileSuffix}.${params.format}`,
  );
}

export async function downloadVetExonerationReport(params: {
  startDate: string;
  endDate: string;
  format: "csv" | "xlsx";
}): Promise<void> {
  const query = toQueryParams({
    startDate: params.startDate,
    endDate: params.endDate,
    format: params.format,
  });
  await downloadBinaryFile(
    `/sales/reports/vet-exoneration${query}`,
    `reporte-vet-exoneracion-${params.startDate}-a-${params.endDate}.${params.format}`,
  );
}
