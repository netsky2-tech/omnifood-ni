import { BadRequestException, StreamableFile } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

export type TabularExportFormat = 'csv' | 'xlsx';

export function parseTabularExportFormat(raw?: string): TabularExportFormat {
  const normalized = (raw ?? 'csv').trim().toLowerCase();
  if (normalized === 'csv' || normalized === 'xlsx') {
    return normalized;
  }
  throw new BadRequestException(
    `Unsupported export format "${raw ?? ''}". Allowed: csv, xlsx`,
  );
}

export type TabularCellValue = string | number | boolean | null | undefined;

export interface TabularColumn<Row> {
  key: string;
  header: string;
  width?: number;
  numFmt?: string;
  value: (row: Row) => TabularCellValue;
}

export interface TabularExportPayload {
  buffer: Buffer;
  contentType: string;
  filename: string;
}

const escapeCsvCell = (value: TabularCellValue): string => {
  if (value === null || value === undefined) return '""';
  const str = typeof value === 'string' ? value : String(value);
  return `"${str.replace(/"/g, '""')}"`;
};

export async function buildTabularExport<Row>(options: {
  format: TabularExportFormat;
  filenameBase: string;
  sheetName: string;
  columns: TabularColumn<Row>[];
  rows: Row[];
}): Promise<TabularExportPayload> {
  const { format, filenameBase, sheetName, columns, rows } = options;

  if (format === 'csv') {
    const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
    const dataLines = rows.map((row) =>
      columns.map((c) => escapeCsvCell(c.value(row))).join(','),
    );
    const csv = `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
    return {
      buffer: Buffer.from(csv, 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      filename: `${filenameBase}.csv`,
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'OmniFood NI';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || 'Reporte');

  sheet.columns = columns.map((c) => ({
    key: c.key,
    header: c.header,
    width: c.width ?? Math.max(14, c.header.length + 4),
    style: c.numFmt ? { numFmt: c.numFmt } : undefined,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF3F4F6' },
  };

  for (const row of rows) {
    const record: Record<string, string | number | boolean | null> = {};
    for (const col of columns) {
      const val = col.value(row);
      record[col.key] = val === undefined ? null : val;
    }
    sheet.addRow(record);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${filenameBase}.xlsx`,
  };
}

export function toExportStreamableFile(
  payload: TabularExportPayload,
): StreamableFile {
  return new StreamableFile(payload.buffer, {
    type: payload.contentType,
    disposition: `attachment; filename="${payload.filename}"`,
  });
}
