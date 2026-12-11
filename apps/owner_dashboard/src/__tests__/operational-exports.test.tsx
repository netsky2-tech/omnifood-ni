import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExportButtons } from "@/components/export-buttons";
import { downloadBinaryFile } from "@/lib/download";
import {
  downloadDishMarginsExport,
  downloadKardexExport,
  downloadPurchasesExport,
  downloadValuationExport,
} from "@/features/inventory/inventory-api";
import {
  downloadCashierPerformanceExport,
  downloadLowRotationExport,
} from "@/features/sales/sales-api";
import {
  downloadAuditEventsExport,
  downloadAuditLedgerExport,
} from "@/features/audit/audit-api";

const mockToast = vi.fn();

vi.mock("@/lib/download", () => ({
  downloadBinaryFile: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/hooks/use-toast", () => ({
  toast: (...args: unknown[]) => mockToast(...args),
}));

describe("Operational CSV/XLSX exports (#1017)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("downloads valuation, kardex, purchases, and dish-margins exports with active filters", async () => {
    await downloadValuationExport("csv");
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/inventory/reports/valuation/export?format=csv",
      "valoracion-inventario.csv",
    );

    await downloadKardexExport(
      { from: "2026-12-01", to: "2026-12-10", type: "SALE" },
      "xlsx",
    );
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/inventory/reports/kardex/export?from=2026-12-01&to=2026-12-10&type=SALE&format=xlsx",
      "kardex-movimientos.xlsx",
    );

    await downloadPurchasesExport(
      { startDate: "2026-12-01", endDate: "2026-12-10", limit: 200 },
      "csv",
    );
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/inventory/purchases/export?startDate=2026-12-01&endDate=2026-12-10&limit=200&format=csv",
      "historial-compras.csv",
    );

    await downloadDishMarginsExport("2026-12-01", "2026-12-10", "xlsx");
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/inventory/reports/dish-margins/export?from=2026-12-01&to=2026-12-10&format=xlsx",
      "margen-por-plato.xlsx",
    );
  });

  it("downloads cashier-performance and audit exports with active filters", async () => {
    await downloadCashierPerformanceExport("2026-12-01", "2026-12-10", "xlsx");
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/sales/reports/export/cashier-performance?startDate=2026-12-01&endDate=2026-12-10&format=xlsx",
      "desempeno-cajeros.xlsx",
    );

    await downloadAuditEventsExport(
      { startDate: "2026-12-01", severity: "CRITICAL" },
      "csv",
    );
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/operations/audit/events/export?startDate=2026-12-01&severity=CRITICAL&format=csv",
      "auditoria-eventos.csv",
    );

    await downloadAuditLedgerExport(
      { startDate: "2026-12-01", actorUserId: "u-1", targetType: "invoice" },
      "xlsx",
    );
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/operations/audit/ledger/export?startDate=2026-12-01&actorUserId=u-1&targetType=invoice&format=xlsx",
      "auditoria-pos-ledger.xlsx",
    );

    await downloadLowRotationExport(
      { startDate: "2026-11-11", endDate: "2026-12-10", segment: "zero_sales" },
      "xlsx",
    );
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      "/sales/reports/export/low-rotation?startDate=2026-11-11&endDate=2026-12-10&segment=zero_sales&format=xlsx",
      "baja-rotacion-sin-ventas.xlsx",
    );
  });

  it("renders ExportButtons, triggers csv/xlsx export, and surfaces errors via toast", async () => {
    const user = userEvent.setup();
    const onExport = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Sin permisos"));

    render(<ExportButtons onExport={onExport} labelPrefix="Exportar reporte" />);

    await user.click(
      screen.getByRole("button", { name: "Exportar reporte en CSV" }),
    );
    expect(onExport).toHaveBeenCalledWith("csv");

    await user.click(
      screen.getByRole("button", { name: "Exportar reporte en Excel" }),
    );
    await waitFor(() => {
      expect(onExport).toHaveBeenCalledWith("xlsx");
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          description: "Sin permisos",
        }),
      );
    });
  });
});
