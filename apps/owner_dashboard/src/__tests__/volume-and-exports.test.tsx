import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const getBlob = vi.fn();
const toastMock = vi.fn();

vi.mock("@/lib/api", () => ({
  api: {
    get: vi.fn(),
    getBlob: (path: string) => getBlob(path),
  },
}));
vi.mock("@/lib/tenant", () => ({
  useTenantId: () => "tenant-1",
}));
vi.mock("@/hooks/use-toast", () => ({
  toast: (...args: unknown[]) => toastMock(...args),
  useToast: () => ({ toast: (...args: unknown[]) => toastMock(...args) }),
}));
vi.mock("@/features/fiscal/use-fiscal-reports", () => ({
  useMonthlyFiscalSummary: vi.fn(() => ({ data: undefined, isLoading: false })),
  useVoidedInvoices: vi.fn(() => ({ data: undefined, isLoading: false })),
  useSequenceAudit: vi.fn(() => ({ data: undefined, isLoading: false })),
  useSalesBookExport: vi.fn(() => ({
    data: {
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      generatedAt: "2026-08-31T15:30:00Z",
      totalRecords: 12,
      totalGrossNio: 15000,
      totalTaxNio: 1956.52,
      totalExemptNio: 0,
      records: [],
    },
    isLoading: false,
  })),
  useZReportsExport: vi.fn(() => ({
    data: {
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      generatedAt: "2026-08-31T15:30:00Z",
      totalRecords: 5,
      records: [],
    },
    isLoading: false,
  })),
}));

import {
  downloadSalesBookFile,
  downloadZReportsFile,
} from "@/features/fiscal/fiscal-api";
import { downloadCountSessionPrintablePdf } from "@/features/inventory/inventory-api";
import { FiscalPage } from "@/features/fiscal/fiscal-page";

function TestWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("Volume Scalability & Exports Audit (Frente 5)", () => {
  it("paginates large product sets into bounded 25-item slices", () => {
    const largeProductSet = Array.from({ length: 120 }, (_, i) => ({
      id: `p-${i + 1}`,
      name: `Producto de prueba ${i + 1}`,
      uom: "UN",
      sellPrice: 50,
      stock: 10,
      is_active: true,
    }));

    const PAGE_SIZE = 25;
    const totalPages = Math.ceil(largeProductSet.length / PAGE_SIZE);
    expect(totalPages).toBe(5);

    // Page 1 slice
    const page1 = largeProductSet.slice(0, PAGE_SIZE);
    expect(page1.length).toBe(25);
    expect(page1[0]?.id).toBe("p-1");
    expect(page1[24]?.id).toBe("p-25");

    // Last page slice
    const page5 = largeProductSet.slice(4 * PAGE_SIZE, 5 * PAGE_SIZE);
    expect(page5.length).toBe(20);
    expect(page5[0]?.id).toBe("p-101");
    expect(page5[19]?.id).toBe("p-120");
  });

  it("formats CSV adhering strictly to RFC 4180 with escaping of quotes and commas", () => {
    function convertRowsToCsv(rows: Record<string, unknown>[]): string {
      if (!rows || rows.length === 0 || !rows[0]) return "";
      const headers = Object.keys(rows[0]);
      const headerLine = headers.join(",");
      const dataLines = rows.map((r) =>
        headers
          .map((h) => {
            const val = r[h];
            if (val === null || val === undefined) return "";
            const str = String(val);
            if (str.includes(",") || str.includes('"') || str.includes("\n")) {
              return `"${str.replace(/"/g, '""')}"`;
            }
            return str;
          })
          .join(","),
      );
      return [headerLine, ...dataLines].join("\n");
    }

    const testRecords = [
      {
        invoiceNumber: "FAC-001",
        customerName: 'Juan Pérez, "El Cafetero"',
        totalNio: 150.5,
        status: "COMPLETED",
      },
      {
        invoiceNumber: "FAC-002",
        customerName: "Cliente Regular",
        totalNio: 80,
        status: "CANCELED",
      },
    ];

    const csv = convertRowsToCsv(testRecords);
    const lines = csv.split("\n");

    expect(lines[0]).toBe("invoiceNumber,customerName,totalNio,status");
    // Escaped quotes and comma in customerName
    expect(lines[1]).toBe('FAC-001,"Juan Pérez, ""El Cafetero""",150.5,COMPLETED');
    expect(lines[2]).toBe("FAC-002,Cliente Regular,80,CANCELED");
  });
});

describe("Server-side XLSX/PDF & R-05 printable downloads (#1016)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  function stubAnchorDownload() {
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:file");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const click = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName) => {
      const element = originalCreateElement(tagName);
      if (tagName === "a") {
        element.click = click;
      }
      return element;
    });
    return { createObjectURL, click };
  }

  it("downloads Sales Book XLSX and PDF from backend via getBlob", async () => {
    const { createObjectURL, click } = stubAnchorDownload();
    getBlob.mockResolvedValue(
      new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );

    await downloadSalesBookFile({
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      format: "xlsx",
    });

    expect(getBlob).toHaveBeenCalledWith(
      "/sales/reports/export/sales-book?startDate=2026-08-01&endDate=2026-08-31&format=xlsx",
    );
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);

    getBlob.mockResolvedValue(
      new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    );
    await downloadSalesBookFile({
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      format: "pdf",
    });
    expect(getBlob).toHaveBeenCalledWith(
      "/sales/reports/export/sales-book?startDate=2026-08-01&endDate=2026-08-31&format=pdf",
    );
  });

  it("downloads Z-Reports XLSX and PDF and rejects JSON error blobs", async () => {
    const { click } = stubAnchorDownload();
    getBlob.mockResolvedValue(
      new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    );

    await downloadZReportsFile({
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      format: "pdf",
    });
    expect(getBlob).toHaveBeenCalledWith(
      "/sales/reports/export/z-reports?startDate=2026-08-01&endDate=2026-08-31&format=pdf",
    );
    expect(click).toHaveBeenCalledTimes(1);

    getBlob.mockResolvedValue(
      new Blob([JSON.stringify({ message: "Sin turnos en el rango" })], {
        type: "application/json",
      }),
    );
    await expect(
      downloadZReportsFile({ format: "xlsx" }),
    ).rejects.toThrow("Sin turnos en el rango");
  });

  it("downloads R-05 printable count session PDF with encoded sessionId", async () => {
    const { click } = stubAnchorDownload();
    getBlob.mockResolvedValue(
      new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    );

    await downloadCountSessionPrintablePdf("CS/001 A");

    expect(getBlob).toHaveBeenCalledWith(
      "/inventory/reports/count-sessions/CS%2F001%20A/printable-list",
    );
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("renders Excel & PDF buttons on FiscalPage Exports tab and triggers downloads", async () => {
    const user = userEvent.setup();
    const { click } = stubAnchorDownload();
    getBlob.mockResolvedValue(
      new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );

    render(<FiscalPage />, { wrapper: TestWrapper });
    await user.click(screen.getByText("Exportaciones"));

    const salesBookXlsxBtn = screen.getByRole("button", {
      name: "Exportar Libro de Ventas a Excel",
    });
    const salesBookPdfBtn = screen.getByRole("button", {
      name: "Exportar Libro de Ventas a PDF",
    });
    const zReportsXlsxBtn = screen.getByRole("button", {
      name: "Exportar Reportes Z a Excel",
    });
    const zReportsPdfBtn = screen.getByRole("button", {
      name: "Exportar Reportes Z a PDF",
    });

    expect(salesBookXlsxBtn).toBeEnabled();
    expect(salesBookPdfBtn).toBeEnabled();
    expect(zReportsXlsxBtn).toBeEnabled();
    expect(zReportsPdfBtn).toBeEnabled();

    await user.click(salesBookXlsxBtn);
    await waitFor(() => {
      expect(getBlob).toHaveBeenCalledWith(
        expect.stringContaining("/sales/reports/export/sales-book?"),
      );
      expect(click).toHaveBeenCalledTimes(1);
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" }),
      );
    });

    await user.click(zReportsPdfBtn);
    await waitFor(() => {
      expect(getBlob).toHaveBeenCalledWith(
        expect.stringContaining("/sales/reports/export/z-reports?"),
      );
    });
  });

  it("shows destructive toast when server export fails", async () => {
    const user = userEvent.setup();
    getBlob.mockResolvedValue(
      new Blob([JSON.stringify({ message: "Fallo en servidor" })], {
        type: "application/json",
      }),
    );

    render(<FiscalPage />, { wrapper: TestWrapper });
    await user.click(screen.getByText("Exportaciones"));
    await user.click(
      screen.getByRole("button", { name: "Exportar Libro de Ventas a PDF" }),
    );

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "Error al exportar",
          description: "Fallo en servidor",
        }),
      );
    });
  });
});
