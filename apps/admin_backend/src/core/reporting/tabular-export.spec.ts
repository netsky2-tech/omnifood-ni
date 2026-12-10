import { BadRequestException, StreamableFile } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import {
  buildTabularExport,
  parseTabularExportFormat,
  toExportStreamableFile,
} from './tabular-export';

describe('tabular-export', () => {
  interface SampleRow {
    name: string;
    qty: number;
    note: string | null;
  }

  const columns = [
    {
      key: 'name',
      header: 'Nombre',
      width: 24,
      value: (r: SampleRow) => r.name,
    },
    {
      key: 'qty',
      header: 'Cantidad',
      numFmt: '#,##0.00',
      value: (r: SampleRow) => r.qty,
    },
    {
      key: 'note',
      header: 'Nota',
      value: (r: SampleRow) => r.note,
    },
  ];

  const rows: SampleRow[] = [
    { name: 'Queso "Mozzarella", 1kg', qty: 12.5, note: 'Lote A' },
    { name: 'Leche Entera', qty: 4, note: null },
  ];

  it('parses csv and xlsx formats and rejects unsupported formats', () => {
    expect(parseTabularExportFormat(undefined)).toBe('csv');
    expect(parseTabularExportFormat('CSV')).toBe('csv');
    expect(parseTabularExportFormat(' xlsx ')).toBe('xlsx');
    expect(() => parseTabularExportFormat('pdf')).toThrow(BadRequestException);
  });

  it('builds UTF-8 BOM RFC-4180 CSV and StreamableFile headers', async () => {
    const payload = await buildTabularExport({
      format: 'csv',
      filenameBase: 'inventario',
      sheetName: 'Inventario',
      columns,
      rows,
    });

    expect(payload.contentType).toBe('text/csv; charset=utf-8');
    expect(payload.filename).toBe('inventario.csv');
    const text = payload.buffer.toString('utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain('"Nombre","Cantidad","Nota"');
    expect(text).toContain('"Queso ""Mozzarella"", 1kg","12.5","Lote A"');
    expect(text).toContain('"Leche Entera","4",""');

    const streamable = toExportStreamableFile(payload);
    expect(streamable).toBeInstanceOf(StreamableFile);
    expect(streamable.options.type).toBe('text/csv; charset=utf-8');
    expect(streamable.options.disposition).toBe(
      'attachment; filename="inventario.csv"',
    );
  });

  it('builds a valid ExcelJS XLSX workbook', async () => {
    const payload = await buildTabularExport({
      format: 'xlsx',
      filenameBase: 'inventario',
      sheetName: 'Valoración de Inventario',
      columns,
      rows,
    });

    expect(payload.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(payload.filename).toBe('inventario.xlsx');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      payload.buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
    );
    const sheet = workbook.getWorksheet('Valoración de Inventario');
    expect(sheet).toBeDefined();
    expect(sheet?.getRow(1).values).toEqual([
      undefined,
      'Nombre',
      'Cantidad',
      'Nota',
    ]);
    expect(sheet?.getRow(2).values).toEqual([
      undefined,
      'Queso "Mozzarella", 1kg',
      12.5,
      'Lote A',
    ]);
    expect(sheet?.getRow(3).values).toEqual([
      undefined,
      'Leche Entera',
      4,
      undefined,
    ]);
  });
});
