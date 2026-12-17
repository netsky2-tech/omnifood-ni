import { formatDisplayDate } from '@/lib/utils';
import type { IssueVouchersResponse, VoucherTemplate } from '@/types/vouchers';

/**
 * Issue #924 (T7, S11, D11): the printable codes sheet and its CSV export.
 *
 * The sheet is a plain DOM element (#voucher-print-sheet) rendered next to
 * the batch result. The `@media print` block below hides everything else so
 * a single window.print() prints ONLY the sheet: campaign/template name,
 * prefix, expiry and the codes in a grid. No QR in MVP (D10): the codes are
 * printed as alphanumerics with their dash groups for human reading.
 */

/** Escape a value for a CSV cell (quotes, separators and newlines). */
export function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/** The CSV of one emitted batch: one row per code. */
export function buildBatchCodesCsv(
  batch: IssueVouchersResponse,
  template: Pick<VoucherTemplate, 'name' | 'value_type' | 'value'>,
): string {
  const rows: string[] = [];
  rows.push(['Código', 'Estado', 'Plantilla', 'Vence el'].map(csvCell).join(','));
  for (const voucher of batch.vouchers) {
    rows.push(
      [
        voucher.code,
        'Activo',
        template.name,
        voucher.expires_at ? formatDisplayDate(voucher.expires_at) : '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return rows.join('\r\n');
}

/** File name of the CSV export: vales_<plantilla>_<prefijo>_<fecha>.csv */
export function buildBatchCodesFilename(
  templateName: string,
  prefix?: string | null,
): string {
  const clean = (text: string) => text.replace(/[^a-zA-Z0-9]/g, '_');
  const namePart = clean(templateName) || 'vales';
  const prefixPart = prefix ? `_${clean(prefix)}` : '';
  const date = new Date().toISOString().slice(0, 10);
  return `vales_${namePart}${prefixPart}_${date}.csv`;
}

/** Downloads the CSV of the batch via the blob/anchor pattern. */
export function downloadBatchCodesCsv(
  batch: IssueVouchersResponse,
  template: Pick<VoucherTemplate, 'name' | 'value_type' | 'value'>,
  prefix?: string | null,
): void {
  const csv = buildBatchCodesCsv(batch, template);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = buildBatchCodesFilename(template.name, prefix);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoking in the same tick cancels the download in some browsers; the
  // anchor is already detached, so a deferred revoke is safe.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const VOUCHER_PRINT_SHEET_ID = 'voucher-print-sheet';

/** Print CSS: only the codes sheet reaches the paper. */
export const VOUCHER_PRINT_CSS = `
@media print {
  body * { visibility: hidden; }
  #${VOUCHER_PRINT_SHEET_ID}, #${VOUCHER_PRINT_SHEET_ID} * { visibility: visible; }
  #${VOUCHER_PRINT_SHEET_ID} { position: absolute; left: 0; top: 0; width: 100%; padding: 0; }
}
`;
