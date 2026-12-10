import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MigrationReportCard } from "@/features/onboarding/migration-report-card";
import { downloadMigrationReport } from "@/features/settings/settings-api";
import type { MigrationReport } from "@/features/settings/types";
import { downloadBinaryFile } from "@/lib/download";

vi.mock("@/lib/download", () => ({
  downloadBinaryFile: vi.fn().mockResolvedValue(undefined),
}));

const sampleReport: MigrationReport = {
  sessionToken: "11111111-2222-4333-8444-555555555555",
  executionType: "dry_run",
  generatedAt: "2026-12-10T18:00:00.000Z",
  executedBy: "owner@cafe.ni",
  totalReceived: 5,
  totalImported: 4,
  totalRejected: 1,
  duplicatesDetectedCount: 1,
  duplicatesDetected: [
    {
      rowNumber: 3,
      productName: "Café Espresso",
      sku: "ESP-01",
      matchedBy: "NORMALIZED_NAME",
      targetProductId: "prod-1",
      targetProductName: null,
      isConflict: false,
      conflictReason: null,
    },
  ],
  itemsWithoutCostCount: 1,
  itemsWithoutCost: [
    {
      rowNumber: 2,
      productName: "Galleta Sin Costo",
      sku: "GAL-01",
      detail: "Sin costo de insumo registrado (R-01/R-02)",
    },
  ],
  itemsWithoutCategoryCount: 1,
  itemsWithoutCategory: [
    {
      rowNumber: 2,
      productName: "Galleta Sin Costo",
      sku: "GAL-01",
      detail: "Sin categoría asignada",
    },
  ],
  stockDiscrepanciesCount: 1,
  stockDiscrepancies: [
    {
      rowNumber: 2,
      productName: "Galleta Sin Costo",
      sku: "GAL-01",
      detail: "Stock inicial informado (12) no aplicado al catálogo",
    },
  ],
  rowErrors: [
    {
      rowNumber: 5,
      field: "precioVenta",
      rawNombre: "Fila Mala",
      rawSku: "BAD-01",
      reason: "El precio de venta debe ser mayor o igual a 0",
    },
  ],
};

describe("MigrationReportCard & downloadMigrationReport (#1039)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders dry-run report totals, quality alerts, row errors, and triggers CSV/Excel/JSON downloads", async () => {
    const user = userEvent.setup();
    render(<MigrationReportCard report={sampleReport} />);

    expect(screen.getByText("Informe de Migración")).toBeInTheDocument();
    expect(screen.getByText("Simulación (prueba)")).toBeInTheDocument();
    expect(screen.getByText("owner@cafe.ni")).toBeInTheDocument();

    expect(screen.getAllByText("5").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getAllByText("1").length).toBeGreaterThanOrEqual(4);

    expect(screen.getByText("Observaciones de calidad y valuación inicial")).toBeInTheDocument();
    expect(screen.getAllByText(/Galleta Sin Costo/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Fila Mala")).toBeInTheDocument();
    expect(
      screen.getByText("El precio de venta debe ser mayor o igual a 0"),
    ).toBeInTheDocument();

    await user.click(screen.getByTestId("download-migration-report-csv"));
    await waitFor(() => {
      expect(downloadBinaryFile).toHaveBeenCalledWith(
        `/onboarding/import/migration-report/${encodeURIComponent(sampleReport.sessionToken)}/export?format=csv`,
        "informe-migracion-11111111.csv",
      );
    });

    await user.click(screen.getByTestId("download-migration-report-xlsx"));
    await waitFor(() => {
      expect(downloadBinaryFile).toHaveBeenCalledWith(
        `/onboarding/import/migration-report/${encodeURIComponent(sampleReport.sessionToken)}/export?format=xlsx`,
        "informe-migracion-11111111.xlsx",
      );
    });

    await downloadMigrationReport(sampleReport.sessionToken, "json");
    expect(downloadBinaryFile).toHaveBeenCalledWith(
      `/onboarding/import/migration-report/${encodeURIComponent(sampleReport.sessionToken)}/export?format=json`,
      "informe-migracion-11111111.json",
    );
  });

  it("renders committed badge when executionType is committed", () => {
    render(
      <MigrationReportCard
        report={{
          ...sampleReport,
          executionType: "committed",
          itemsWithoutCostCount: 0,
          itemsWithoutCost: [],
          itemsWithoutCategoryCount: 0,
          itemsWithoutCategory: [],
          stockDiscrepanciesCount: 0,
          stockDiscrepancies: [],
          rowErrors: [],
        }}
      />,
    );

    expect(screen.getByText("Importación definitiva")).toBeInTheDocument();
    expect(
      screen.queryByTestId("migration-quality-alerts"),
    ).not.toBeInTheDocument();
  });
});
