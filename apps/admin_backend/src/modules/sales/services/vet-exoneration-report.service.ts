import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as ExcelJS from 'exceljs';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import {
  formatLocalDateKey,
  ReportingPeriodValidationError,
  ResolvedReportingBounds,
  resolveReportingBounds,
} from '../../../core/reporting/reporting-period';
import {
  parseTabularExportFormat,
  TabularExportPayload,
} from '../../../core/reporting/tabular-export';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { FiscalConfigVersionService } from '../../onboarding/services/fiscal-config-version.service';
import { Invoice } from '../entities/invoice.entity';
import { VetExonerationReportQueryDto } from '../dto/vet-exoneration-report.dto';

export interface VetExonerationInvoiceSummary {
  invoiceNumber: string;
  issuedAtManagua: string;
  total: number;
}

export interface VetExonerationInvoiceRow {
  invoiceNumber: string;
  issuedAtManagua: string;
  customerName: string;
  customerTaxId: string | null;
  subtotal: number;
  total: number;
  exoneratedVatNio: number;
}

export interface VetExonerationReportData {
  tenantName: string;
  tenantRuc: string | null;
  acuerdoMinisterial: string | null;
  startDate: string;
  endDate: string;
  generatedAtManagua: string;
  taxRate: number;
  pricesIncludeTax: boolean;
  lastInvoiceBeforeRange: VetExonerationInvoiceSummary | null;
  firstExoneratedInvoice: VetExonerationInvoiceSummary | null;
  lastExoneratedInvoice: VetExonerationInvoiceSummary | null;
  exoneratedInvoices: VetExonerationInvoiceRow[];
  totalExoneratedVatNio: number;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes the exonerated VAT amount in NIO for a single invoice with
 * `global_tax_override = true`, matching POS `InvoiceFiscalCalculator`:
 *
 * - `pricesIncludeTax = false`: `subtotal` is pre-tax, so `round2(subtotal * taxRate)`.
 * - `pricesIncludeTax = true`: `total` equals the tax-inclusive catalog price
 *   (no extraction occurred when `globalTaxOverride = true`), so we extract the
 *   implied VAT via `impliedBase = round2(total / (1 + taxRate))` and return
 *   `round2(total - impliedBase)`.
 * - `taxRate <= 0`: `0`.
 */
export function computeExoneratedVatNio(
  subtotal: number,
  total: number,
  taxRate: number,
  pricesIncludeTax: boolean,
): number {
  if (!Number.isFinite(taxRate) || taxRate <= 0) {
    return 0;
  }
  if (pricesIncludeTax) {
    const impliedBase = round2(total / (1 + taxRate));
    return round2(total - impliedBase);
  }
  return round2(subtotal * taxRate);
}

interface ExonerationLineInput {
  lineTotal: number;
  originalTaxRate: number;
}

/**
 * Computes the exonerated VAT of ONE exempt invoice mirroring POS
 * `InvoiceFiscalCalculator` line by line (issue #1042 A1):
 *
 * - `pricesIncludeTax = true`: without `global_tax_override` the calculator
 *   extracts the IVA from EACH charged line individually —
 *   `lineTaxableBase = round(lineTotal / (1 + lineRate))`,
 *   `lineTax = round(lineTotal - lineTaxableBase)` (see
 *   `apps/pos_app/lib/domain/services/sales/invoice_fiscal_calculator.dart`,
 *   Régimen General + pricesIncludeTax branch). Document-level extraction
 *   drifts once one document carries several taxed lines
 *   (2 x C$10.00: per line round2(10/1.15) = 8.70 -> 1.30 + 1.30 = 2.60;
 *   document level round2(20/1.15) = 17.39 -> 2.61). The per-line rate is
 *   the stored `invoice_items.original_tax_rate` (the product's nominal
 *   rate at sale time); a line without a positive rate never carried IVA,
 *   so it contributes 0.
 * - `pricesIncludeTax = false`: the line's stored `total` is pre-tax, so
 *   the legacy document-level formula `round2(subtotal * taxRate)` is kept
 *   (the aggregation is exact there — no per-line extraction rounding).
 * - Legacy invoices without item rows fall back to the document-level
 *   formula; item rows exist for every invoice the POS syncs today.
 */
export function computeInvoiceExoneratedVatNio(
  subtotal: number,
  total: number,
  lines: ExonerationLineInput[],
  taxRate: number,
  pricesIncludeTax: boolean,
): number {
  const documentLevel = computeExoneratedVatNio(
    subtotal,
    total,
    taxRate,
    pricesIncludeTax,
  );
  if (!pricesIncludeTax || lines.length === 0) {
    return documentLevel;
  }
  let sum = 0;
  for (const line of lines) {
    const lineTotal = Number(line.lineTotal);
    const rate = Number(line.originalTaxRate);
    if (!Number.isFinite(lineTotal) || !Number.isFinite(rate) || rate <= 0) {
      continue;
    }
    const impliedBase = round2(lineTotal / (1 + rate));
    sum = round2(sum + round2(lineTotal - impliedBase));
  }
  return sum;
}

function formatManaguaDateTime(date: Date): string {
  const managuaMs = date.getTime() - 6 * 60 * 60 * 1000;
  const local = new Date(managuaMs);
  const y = String(local.getUTCFullYear()).padStart(4, '0');
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  const d = String(local.getUTCDate()).padStart(2, '0');
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  const ss = String(local.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '""';
  }
  const str = typeof value === 'number' ? value.toFixed(2) : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

@Injectable()
export class VetExonerationReportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly fiscalConfigVersionService: FiscalConfigVersionService,
  ) {}

  /**
   * Date parsing is consolidated behind the shared ReportingPeriod resolver
   * (spec §6.1/§6.2): inverted or invalid calendar dates are rejected with
   * 400 — the same contract as sales-reports.service.ts — never a 500 and
   * never a silently unbounded report.
   */
  private resolveBounds(
    query: VetExonerationReportQueryDto,
  ): ResolvedReportingBounds {
    try {
      return resolveReportingBounds(query.startDate, query.endDate);
    } catch (error) {
      if (error instanceof ReportingPeriodValidationError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  async buildReportData(
    tenantId: string,
    query: VetExonerationReportQueryDto,
  ): Promise<VetExonerationReportData> {
    const bounds = this.resolveBounds(query);

    return runInTenantTransaction(this.dataSource, tenantId, async (mgr) => {
      const fiscalPayload =
        await this.fiscalConfigVersionService.getEffectiveFiscalPayload(
          tenantId,
          mgr,
        );
      const tenant = await mgr.getRepository(Tenant).findOne({
        where: { id: tenantId },
      });

      const campaignRows: unknown = await mgr.query(
        `SELECT acuerdo_ministerial
         FROM vat_exoneration_campaigns
         WHERE tenant_id = $1
           AND is_active = true
           AND starts_at < $2
           AND ends_at > $3
         ORDER BY starts_at ASC
         LIMIT 1`,
        [tenantId, bounds.endExclusiveUtc, bounds.startInclusiveUtc],
      );

      const acuerdoMinisterial =
        Array.isArray(campaignRows) && campaignRows.length > 0
          ? String(
              (campaignRows[0] as { acuerdo_ministerial: string })
                .acuerdo_ministerial,
            )
          : null;

      const invoiceRepo = mgr.getRepository(Invoice);

      const lastBefore = await invoiceRepo
        .createQueryBuilder('inv')
        .where('inv.tenant_id = :tenantId', { tenantId })
        .andWhere('inv.is_canceled = false')
        .andWhere("inv.type = 'regular'")
        .andWhere('inv.created_at < :startInclusive', {
          startInclusive: bounds.startInclusiveUtc,
        })
        .orderBy('inv.created_at', 'DESC')
        .addOrderBy('inv.number', 'DESC')
        .limit(1)
        .getOne();

      const exoneratedEntities = await invoiceRepo
        .createQueryBuilder('inv')
        .where('inv.tenant_id = :tenantId', { tenantId })
        .andWhere('inv.is_canceled = false')
        .andWhere("inv.type = 'regular'")
        .andWhere('inv.global_tax_override = true')
        .andWhere('inv.created_at >= :startInclusive', {
          startInclusive: bounds.startInclusiveUtc,
        })
        .andWhere('inv.created_at < :endExclusive', {
          endExclusive: bounds.endExclusiveUtc,
        })
        .orderBy('inv.created_at', 'ASC')
        .addOrderBy('inv.number', 'ASC')
        .getMany();

      const taxRate = fiscalPayload.taxRate;
      const pricesIncludeTax = fiscalPayload.pricesIncludeTax;

      // #1042 A1: per-line exonerated VAT for pricesIncludeTax=true comes
      // from the `invoice_items` rows of each exempt invoice so the total
      // matches InvoiceFiscalCalculator's per-line IVA extraction exactly.
      const itemsByInvoiceId = new Map<string, ExonerationLineInput[]>();
      if (exoneratedEntities.length > 0) {
        const itemRows: Array<{
          invoice_id: string;
          total: string | number;
          original_tax_rate: string | number;
        }> = await mgr.query(
          `SELECT invoice_id, total, original_tax_rate
           FROM invoice_items
           WHERE tenant_id = $1
             AND invoice_id = ANY($2::uuid[])`,
          [tenantId, exoneratedEntities.map((inv) => inv.id)],
        );
        for (const row of itemRows) {
          const lines = itemsByInvoiceId.get(String(row.invoice_id)) ?? [];
          lines.push({
            lineTotal: Number(row.total),
            originalTaxRate: Number(row.original_tax_rate),
          });
          itemsByInvoiceId.set(String(row.invoice_id), lines);
        }
      }

      let totalExoneratedVatNio = 0;
      const exoneratedInvoices: VetExonerationInvoiceRow[] =
        exoneratedEntities.map((inv) => {
          const subtotal = Number(inv.subtotal);
          const total = Number(inv.total);
          const exoneratedVatNio = computeInvoiceExoneratedVatNio(
            subtotal,
            total,
            itemsByInvoiceId.get(String(inv.id)) ?? [],
            taxRate,
            pricesIncludeTax,
          );
          totalExoneratedVatNio = round2(
            totalExoneratedVatNio + exoneratedVatNio,
          );

          return {
            invoiceNumber: inv.number,
            issuedAtManagua: formatManaguaDateTime(new Date(inv.created_at)),
            customerName: inv.customerName?.trim() || 'CONSUMIDOR FINAL',
            customerTaxId: inv.customerTaxId?.trim() || null,
            subtotal: round2(subtotal),
            total: round2(total),
            exoneratedVatNio,
          };
        });

      const firstExonerated =
        exoneratedInvoices.length > 0
          ? {
              invoiceNumber: exoneratedInvoices[0].invoiceNumber,
              issuedAtManagua: exoneratedInvoices[0].issuedAtManagua,
              total: exoneratedInvoices[0].total,
            }
          : null;

      const lastExonerated =
        exoneratedInvoices.length > 0
          ? {
              invoiceNumber:
                exoneratedInvoices[exoneratedInvoices.length - 1].invoiceNumber,
              issuedAtManagua:
                exoneratedInvoices[exoneratedInvoices.length - 1]
                  .issuedAtManagua,
              total: exoneratedInvoices[exoneratedInvoices.length - 1].total,
            }
          : null;

      return {
        tenantName: tenant?.name ?? '',
        tenantRuc: tenant?.ruc ?? null,
        acuerdoMinisterial,
        startDate: bounds.localStartDate,
        endDate: bounds.localEndDate,
        generatedAtManagua: formatManaguaDateTime(new Date()),
        taxRate,
        pricesIncludeTax,
        lastInvoiceBeforeRange: lastBefore
          ? {
              invoiceNumber: lastBefore.number,
              issuedAtManagua: formatManaguaDateTime(
                new Date(lastBefore.created_at),
              ),
              total: round2(Number(lastBefore.total)),
            }
          : null,
        firstExoneratedInvoice: firstExonerated,
        lastExoneratedInvoice: lastExonerated,
        exoneratedInvoices,
        totalExoneratedVatNio,
      };
    });
  }

  async exportReport(
    tenantId: string,
    query: VetExonerationReportQueryDto,
  ): Promise<TabularExportPayload> {
    const format = parseTabularExportFormat(query.format);
    const data = await this.buildReportData(tenantId, query);
    const filenameBase = `reporte-vet-exoneracion-${data.startDate}-a-${data.endDate}`;

    if (format === 'csv') {
      return this.generateCsv(data, filenameBase);
    }
    return this.generateXlsx(data, filenameBase);
  }

  private generateCsv(
    data: VetExonerationReportData,
    filenameBase: string,
  ): TabularExportPayload {
    const lines: string[] = [];
    const pushRow = (cells: Array<string | number | null | undefined>) => {
      lines.push(cells.map((c) => escapeCsvCell(c)).join(','));
    };

    pushRow(['REPORTE VET - EXONERACION TEMPORAL DE IVA']);
    pushRow(['Establecimiento', data.tenantName]);
    pushRow(['RUC', data.tenantRuc ?? '']);
    pushRow(['Acuerdo Ministerial', data.acuerdoMinisterial ?? '']);
    pushRow([
      'Rango de Fechas (America/Managua)',
      `${data.startDate} a ${data.endDate}`,
    ]);
    pushRow(['Fecha de Generacion (America/Managua)', data.generatedAtManagua]);
    pushRow([
      'Modo Calculo IVA',
      data.pricesIncludeTax
        ? `Precios incluyen IVA (${(data.taxRate * 100).toFixed(0)}%)`
        : `Precios mas IVA (${(data.taxRate * 100).toFixed(0)}%)`,
    ]);
    pushRow([]);

    pushRow([
      'RESUMEN VET',
      'Numero de Factura',
      'Fecha/Hora (Managua)',
      'Total (NIO)',
    ]);
    pushRow([
      'Ultima factura antes de la feria',
      data.lastInvoiceBeforeRange?.invoiceNumber ?? 'N/A',
      data.lastInvoiceBeforeRange?.issuedAtManagua ?? 'N/A',
      data.lastInvoiceBeforeRange ? data.lastInvoiceBeforeRange.total : 0,
    ]);
    pushRow([
      'Primera factura exonerada del rango',
      data.firstExoneratedInvoice?.invoiceNumber ?? 'N/A',
      data.firstExoneratedInvoice?.issuedAtManagua ?? 'N/A',
      data.firstExoneratedInvoice ? data.firstExoneratedInvoice.total : 0,
    ]);
    pushRow([
      'Ultima factura exonerada del rango',
      data.lastExoneratedInvoice?.invoiceNumber ?? 'N/A',
      data.lastExoneratedInvoice?.issuedAtManagua ?? 'N/A',
      data.lastExoneratedInvoice ? data.lastExoneratedInvoice.total : 0,
    ]);
    pushRow([
      'Total facturas exoneradas',
      String(data.exoneratedInvoices.length),
      '',
      '',
    ]);
    pushRow(['Total IVA exonerado (NIO)', '', '', data.totalExoneratedVatNio]);
    pushRow([]);

    pushRow([
      'Numero de Factura',
      'Fecha/Hora (America/Managua)',
      'Cliente',
      'RUC / Cedula',
      'Subtotal (NIO)',
      'Total (NIO)',
      'IVA Exonerado (NIO)',
    ]);

    for (const row of data.exoneratedInvoices) {
      pushRow([
        row.invoiceNumber,
        row.issuedAtManagua,
        row.customerName,
        row.customerTaxId ?? '',
        row.subtotal,
        row.total,
        row.exoneratedVatNio,
      ]);
    }

    pushRow([
      'TOTAL GENERAL',
      '',
      '',
      '',
      round2(data.exoneratedInvoices.reduce((acc, r) => acc + r.subtotal, 0)),
      round2(data.exoneratedInvoices.reduce((acc, r) => acc + r.total, 0)),
      data.totalExoneratedVatNio,
    ]);

    return {
      filename: `${filenameBase}.csv`,
      contentType: 'text/csv; charset=utf-8',
      buffer: Buffer.from(`\uFEFF${lines.join('\r\n')}`, 'utf8'),
    };
  }

  private async generateXlsx(
    data: VetExonerationReportData,
    filenameBase: string,
  ): Promise<TabularExportPayload> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'OmniFood NI';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Reporte VET');
    sheet.columns = [
      { key: 'c1', width: 34 },
      { key: 'c2', width: 24 },
      { key: 'c3', width: 28 },
      { key: 'c4', width: 20 },
      { key: 'c5', width: 16 },
      { key: 'c6', width: 16 },
      { key: 'c7', width: 20 },
    ];

    const titleRow = sheet.addRow([
      'REPORTE VET - EXONERACION TEMPORAL DE IVA',
    ]);
    titleRow.font = { bold: true, size: 13 };

    sheet.addRow(['Establecimiento', data.tenantName]);
    sheet.addRow(['RUC', data.tenantRuc ?? '']);
    sheet.addRow(['Acuerdo Ministerial', data.acuerdoMinisterial ?? '']);
    sheet.addRow([
      'Rango de Fechas (America/Managua)',
      `${data.startDate} a ${data.endDate}`,
    ]);
    sheet.addRow([
      'Fecha de Generacion (America/Managua)',
      data.generatedAtManagua,
    ]);
    sheet.addRow([
      'Modo Calculo IVA',
      data.pricesIncludeTax
        ? `Precios incluyen IVA (${(data.taxRate * 100).toFixed(0)}%)`
        : `Precios mas IVA (${(data.taxRate * 100).toFixed(0)}%)`,
    ]);
    sheet.addRow([]);

    const summaryHeader = sheet.addRow([
      'RESUMEN VET',
      'Numero de Factura',
      'Fecha/Hora (Managua)',
      'Total (NIO)',
    ]);
    summaryHeader.font = { bold: true };
    summaryHeader.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
    });

    const beforeRow = sheet.addRow([
      'Ultima factura antes de la feria',
      data.lastInvoiceBeforeRange?.invoiceNumber ?? 'N/A',
      data.lastInvoiceBeforeRange?.issuedAtManagua ?? 'N/A',
      data.lastInvoiceBeforeRange?.total ?? 0,
    ]);
    beforeRow.getCell(4).numFmt = '#,##0.00';

    const firstRow = sheet.addRow([
      'Primera factura exonerada del rango',
      data.firstExoneratedInvoice?.invoiceNumber ?? 'N/A',
      data.firstExoneratedInvoice?.issuedAtManagua ?? 'N/A',
      data.firstExoneratedInvoice?.total ?? 0,
    ]);
    firstRow.getCell(4).numFmt = '#,##0.00';

    const lastRow = sheet.addRow([
      'Ultima factura exonerada del rango',
      data.lastExoneratedInvoice?.invoiceNumber ?? 'N/A',
      data.lastExoneratedInvoice?.issuedAtManagua ?? 'N/A',
      data.lastExoneratedInvoice?.total ?? 0,
    ]);
    lastRow.getCell(4).numFmt = '#,##0.00';

    sheet.addRow(['Total facturas exoneradas', data.exoneratedInvoices.length]);

    const totalExonRow = sheet.addRow([
      'Total IVA exonerado (NIO)',
      '',
      '',
      data.totalExoneratedVatNio,
    ]);
    totalExonRow.font = { bold: true };
    totalExonRow.getCell(4).numFmt = '#,##0.00';
    sheet.addRow([]);

    const detailHeader = sheet.addRow([
      'Numero de Factura',
      'Fecha/Hora (America/Managua)',
      'Cliente',
      'RUC / Cedula',
      'Subtotal (NIO)',
      'Total (NIO)',
      'IVA Exonerado (NIO)',
    ]);
    detailHeader.font = { bold: true };
    detailHeader.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF3F4F6' },
      };
    });

    for (const row of data.exoneratedInvoices) {
      const added = sheet.addRow([
        row.invoiceNumber,
        row.issuedAtManagua,
        row.customerName,
        row.customerTaxId ?? '',
        row.subtotal,
        row.total,
        row.exoneratedVatNio,
      ]);
      added.getCell(5).numFmt = '#,##0.00';
      added.getCell(6).numFmt = '#,##0.00';
      added.getCell(7).numFmt = '#,##0.00';
    }

    const totalRow = sheet.addRow([
      'TOTAL GENERAL',
      '',
      '',
      '',
      round2(data.exoneratedInvoices.reduce((acc, r) => acc + r.subtotal, 0)),
      round2(data.exoneratedInvoices.reduce((acc, r) => acc + r.total, 0)),
      data.totalExoneratedVatNio,
    ]);
    totalRow.font = { bold: true };
    totalRow.getCell(5).numFmt = '#,##0.00';
    totalRow.getCell(6).numFmt = '#,##0.00';
    totalRow.getCell(7).numFmt = '#,##0.00';

    const rawBuffer = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.isBuffer(rawBuffer)
      ? rawBuffer
      : Buffer.from(rawBuffer);

    return {
      filename: `${filenameBase}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    };
  }
}

export { formatLocalDateKey };
