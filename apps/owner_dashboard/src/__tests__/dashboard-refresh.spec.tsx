import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAppQueryClient } from "@/app/providers";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { DASHBOARD_POLLING_INTERVAL_MS } from "@/features/dashboard/use-dashboard-kpis";
import { SALES_DASHBOARD_POLLING_INTERVAL_MS } from "@/features/sales/use-sales-reports";
import * as salesApi from "@/features/sales/sales-api";
import * as dashboardApi from "@/features/dashboard/dashboard-api";
import * as inventoryApi from "@/features/inventory/inventory-api";

vi.mock("@/lib/tenant", () => ({
  useTenantId: () => "tenant-1081",
}));

vi.mock("@/features/auth/permissions", () => ({
  useCanViewInventoryCost: () => false,
}));

describe("Owner Dashboard soft auto-refresh & Actualizar button (issue #1081)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();

    vi.spyOn(salesApi, "fetchSalesDashboard").mockResolvedValue({
      grossSales: 1000,
      netTaxableSales: 870,
      invoiceCount: 5,
      ticketAverage: 200,
      totalTax: 130,
      totalDiscounts: 0,
      paymentMethodsBreakdown: {
        cashNio: 1000,
        cashUsd: 0,
        cardNio: 0,
        cardUsd: 0,
        other: 0,
        totalNio: 1000,
      },
      generatedAt: "2026-12-09T15:00:00.000Z",
    });

    vi.spyOn(salesApi, "fetchHourlySales").mockResolvedValue({
      date: "2026-12-09",
      totalSales: 1000,
      totalInvoices: 5,
      hourly: [],
      generatedAt: "2026-12-09T15:00:00.000Z",
    });

    vi.spyOn(salesApi, "fetchTopProducts").mockResolvedValue({
      products: [],
      generatedAt: "2026-12-09T15:00:00.000Z",
    });

    vi.spyOn(salesApi, "fetchCashierPerformance").mockResolvedValue({
      cashiers: [],
      generatedAt: "2026-12-09T15:00:00.000Z",
    });

    vi.spyOn(dashboardApi, "fetchDashboardReport").mockResolvedValue({
      grossSales: 1000,
      netTaxableSales: 870,
      totalTax: 130,
      totalDiscounts: 0,
      invoiceCount: 5,
      ticketAverage: 200,
      netSalesNio: 870,
      preDiscountSalesNio: 1000,
      totalTaxNio: 130,
      totalDiscountsNio: 0,
      completedTicketCount: 5,
      averageTicketNetNio: 174,
      tipsSummary: null,
      reportingPeriod: null,
      generatedAt: "2026-12-09T15:00:00.000Z",
    });

    vi.spyOn(dashboardApi, "fetchFiscalSetup").mockResolvedValue({
      regime: "CUOTA_FIJA",
    });

    vi.spyOn(dashboardApi, "fetchSyncFreshness").mockResolvedValue({
      state: "COMPLETE",
      thresholdMinutes: 30,
      lastCompleteAt: "2026-12-09T15:00:00.000Z",
      perTerminal: [],
      evaluatedAt: "2026-12-09T15:00:00.000Z",
    });

    vi.spyOn(inventoryApi, "fetchCogs").mockResolvedValue({
      salesCogsNio: 400,
      inventoryCoverage: {
        status: "COMPLETE",
        coveredSalesRatio: 1,
      },
    } as never);
  });

  it("disables refetchOnWindowFocus globally while keeping 60s foreground polling on dashboard queries", () => {
    const client = createAppQueryClient();
    expect(client.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);
    expect(DASHBOARD_POLLING_INTERVAL_MS).toBe(60_000);
    expect(SALES_DASHBOARD_POLLING_INTERVAL_MS).toBe(60_000);
  });

  it("renders Actualizar button next to FreshnessBadge and invalidates + refetches dashboard queries on click", async () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <DashboardPage />
        </QueryClientProvider>
      </MemoryRouter>,
    );

    const refreshButton = await screen.findByTestId("dashboard-refresh-button");
    expect(refreshButton).toBeInTheDocument();
    expect(refreshButton).toHaveAttribute(
      "aria-label",
      "Actualizar datos del dashboard",
    );
    expect(refreshButton).toHaveTextContent("Actualizar");

    await waitFor(() => {
      expect(salesApi.fetchSalesDashboard).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(refreshButton);

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["sales", "tenant-1081"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["inventory", "tenant-1081", "cogs"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["sync-freshness", "tenant-1081"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["onboarding", "tenant-1081", "fiscal-setup"],
      });
    });

    await waitFor(() => {
      expect(salesApi.fetchSalesDashboard).toHaveBeenCalledTimes(2);
      expect(dashboardApi.fetchSyncFreshness).toHaveBeenCalledTimes(2);
    });
  });
});
