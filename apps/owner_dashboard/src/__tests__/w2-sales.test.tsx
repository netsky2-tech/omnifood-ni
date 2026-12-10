import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { SalesPage } from "@/features/sales/sales-page";
import { KpiCard } from "@/components/kpi-card";
import { FreshnessBadge } from "@/components/freshness-badge";
import { DateRangePicker } from "@/components/date-range-picker";
import {
  useSalesDashboard,
  useHourlySales,
  useTopProducts,
  useCashierPerformance,
  useLowRotationReport,
} from "@/features/sales/use-sales-reports";

// Dashboard V2 Batch 4 (#544): the legacy KPI grid was replaced by the
// regime-aware strip. Page-level tests below keep their own concerns; the
// strip's behavior matrix lives in dashboard-v2-strip.spec.tsx.
// WU5: the management band's FR-DISC-02 pre-discount base reads the V2
// report through a shared query key — mock the fetch layer so these
// page-level tests never hit the API client.
vi.mock("@/features/dashboard/dashboard-api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchDashboardReport: vi.fn(() =>
    Promise.resolve({
      grossSales: 15000.5,
      netTaxableSales: 13043.91,
      totalTax: 1956.59,
      totalDiscounts: 500,
      invoiceCount: 42,
      ticketAverage: 357.15,
      netSalesNio: 13043.91,
      preDiscountSalesNio: 13543.91,
      completedTicketCount: 42,
      averageTicketNetNio: 310.57,
      totalTaxNio: 1956.59,
      totalDiscountsNio: 500,
      tipsSummary: null,
      reportingPeriod: null,
      generatedAt: "2026-08-31T15:30:00Z",
    }),
  ),
}));
vi.mock("@/features/dashboard/use-dashboard-kpis", () => ({
  useDashboardKpis: vi.fn(() => ({
    period: {
      currentStart: "2026-08-31",
      currentEnd: "2026-08-31",
      previousStart: "2026-08-24",
      previousEnd: "2026-08-24",
    },
    snapshot: {
      netSalesNio: 48520.5,
      completedTicketCount: 171,
      averageTicketNetNio: 283.74,
      totalTaxNio: 6341.25,
      totalDiscountsNio: 1564.95,
      margin: { amount: 29780.5, percent: 61.4 },
      deltas: {
        netSales: 12.4,
        tickets: 8.2,
        averageTicket: 3.8,
        marginPp: 1.9,
        totalTax: 9.1,
      },
    },
    isSalesPending: false,
    isSalesFailed: false,
    fiscal: { regime: "CUOTA_FIJA" },
    isFiscalFailed: false,
    isFiscalPending: false,
    isCogsFailed: false,
  })),
}));

vi.mock("@/features/sales/use-sales-reports", () => ({
  useSalesDashboard: vi.fn(() => ({
    data: {
      grossSales: 15000.5,
      netTaxableSales: 13043.91,
      totalTax: 1956.59,
      totalDiscounts: 500,
      invoiceCount: 42,
      ticketAverage: 357.15,
      paymentMethodsBreakdown: {
        cashNio: 8000,
        cashUsd: 200,
        cardNio: 4500,
        cardUsd: 300,
        other: 0,
        totalNio: 13000,
      },
      startDate: "2026-08-31",
      endDate: "2026-08-31",
      generatedAt: "2026-08-31T15:30:00Z",
    },
    isLoading: false,
    error: null,
  })),
  useHourlySales: vi.fn(() => ({
    data: {
      date: "2026-08-31",
      totalSales: 15000,
      totalInvoices: 42,
      generatedAt: "2026-08-31T15:30:00Z",
      hourly: Array.from({ length: 24 }, (_, i) => ({
        hour: i,
        invoiceCount: i < 12 ? Math.floor(Math.random() * 5) : 0,
        totalSales: i < 12 ? Math.random() * 2000 : 0,
      })),
    },
    isLoading: false,
    error: null,
  })),
  useTopProducts: vi.fn(() => ({
    data: {
      generatedAt: "2026-08-31T15:30:00Z",
      products: [
        { productId: "p1", productName: "Hamburguesa Clásica", totalQuantity: 45, totalRevenue: 6750 },
        { productId: "p2", productName: "Papas Fritas", totalQuantity: 38, totalRevenue: 2660 },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useCashierPerformance: vi.fn(() => ({
    data: {
      generatedAt: "2026-08-31T15:30:00Z",
      cashiers: [
        {
          userId: "u1",
          cashierName: "María",
          invoiceCount: 25,
          totalSales: 8500,
          ticketAverage: 340,
          voidCount: 0,
          voidAmountNio: 0,
          shiftCount: 2,
          shiftsWithDiscrepancyCount: 0,
          cashDiscrepancyNetNio: 0,
          cashDiscrepancyAbsNio: 0,
        },
        {
          userId: "u2",
          cashierName: "Carlos",
          invoiceCount: 17,
          totalSales: 6500,
          ticketAverage: 382,
          voidCount: 0,
          voidAmountNio: 0,
          shiftCount: 1,
          shiftsWithDiscrepancyCount: 0,
          cashDiscrepancyNetNio: 0,
          cashDiscrepancyAbsNio: 0,
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useLowRotationReport: vi.fn(() => ({
    data: {
      startDate: "2026-11-11",
      endDate: "2026-12-10",
      periodDays: 30,
      reportingPeriod: {
        timezone: "America/Managua",
        localStartDate: "2026-11-11",
        localEndDate: "2026-12-10",
      },
      summary: {
        totalActiveProducts: 3,
        zeroSalesCount: 2,
        withSalesCount: 1,
        zeroSalesWithStockCount: 1,
        zeroSalesImmobilizedCapitalNio: 1200,
        trackedDirectStockCount: 1,
      },
      zeroSalesProducts: [
        {
          productId: "p-zero-1",
          productName: "Café Molido 500g",
          categoryCode: "CAFE",
          categoryLabel: "Café Empacado",
          productType: "SIMPLE",
          uom: "BOLSA",
          sellPriceNio: 280,
          unitsSold: 0,
          netRevenueNio: 0,
          totalRevenueNio: 0,
          lastSoldAt: "2026-10-15T15:00:00Z",
          daysSinceLastSale: 56,
          tracksDirectStock: true,
          currentStock: 10,
          unitCostNio: 120,
          immobilizedCapitalNio: 1200,
          rotationStatus: "ZERO_SALES",
        },
        {
          productId: "p-zero-2",
          productName: "Smoothie Mango",
          categoryCode: "BEBIDAS",
          categoryLabel: null,
          productType: "PREPARED",
          uom: "VASO",
          sellPriceNio: 110,
          unitsSold: 0,
          netRevenueNio: 0,
          totalRevenueNio: 0,
          lastSoldAt: null,
          daysSinceLastSale: null,
          tracksDirectStock: false,
          currentStock: null,
          unitCostNio: null,
          immobilizedCapitalNio: null,
          rotationStatus: "ZERO_SALES",
        },
      ],
      lowRotationProducts: [
        {
          productId: "p-low-1",
          productName: "Croissant Almendras",
          categoryCode: "PAN",
          categoryLabel: "Panadería",
          productType: "PREPARED",
          uom: "UNIDAD",
          sellPriceNio: 95,
          unitsSold: 1,
          netRevenueNio: 95,
          totalRevenueNio: 95,
          lastSoldAt: "2026-12-08T15:00:00Z",
          daysSinceLastSale: 2,
          tracksDirectStock: false,
          currentStock: null,
          unitCostNio: null,
          immobilizedCapitalNio: null,
          rotationStatus: "LOW_ROTATION",
        },
      ],
      generatedAt: "2026-12-10T18:00:00Z",
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  })),
}));

function TestWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("W2 — KpiCard", () => {
  it("renders label and value", () => {
    render(<KpiCard label="Ventas Brutas" value="C$ 15,000.50" />);
    expect(screen.getByText("Ventas Brutas")).toBeInTheDocument();
    expect(screen.getByText("C$ 15,000.50")).toBeInTheDocument();
  });

  it("renders subtitle", () => {
    render(<KpiCard label="Ticket" value="C$ 357" subtitle="42 facturas" />);
    expect(screen.getByText("42 facturas")).toBeInTheDocument();
  });
});

describe("W2 — FreshnessBadge", () => {
  // 2026-08-31T15:30:00Z is 09:30 in America/Managua (UTC-6, no DST).
  it("renders the Managua clock time on the current local day", () => {
    render(
      <FreshnessBadge
        generatedAt="2026-08-31T15:30:00Z"
        now={new Date("2026-08-31T20:00:00Z")}
      />,
    );
    expect(screen.getByText(/Actualizado/)).toBeInTheDocument();
    expect(screen.getByText(/9:30/)).toBeInTheDocument();
  });

  it("adds the local date when the receipt is from an earlier local day", () => {
    render(
      <FreshnessBadge
        generatedAt="2026-08-31T15:30:00Z"
        now={new Date("2026-09-02T12:00:00Z")}
      />,
    );
    const text = screen.getByTestId("freshness-badge").textContent ?? "";
    expect(text).toContain("31");
    expect(text).toMatch(/9:30/);
  });

  it("does not print a misleading timezone abbreviation", () => {
    // "CST" named a different real zone and went stale the moment Managua
    // crossed into its other-day form; the badge is pinned to
    // America/Managua and carries a machine-readable UTC instant instead.
    render(
      <FreshnessBadge
        generatedAt="2026-08-31T15:30:00Z"
        now={new Date("2026-09-02T12:00:00Z")}
      />,
    );
    expect(screen.getByTestId("freshness-badge").textContent).not.toMatch(/\b(CST|EST|CDT|EDT)\b/);
  });
});

describe("W2 — DateRangePicker", () => {
  it("renders date range", () => {
    render(
      <DateRangePicker
        value={{ startDate: "2026-08-01", endDate: "2026-08-31" }}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText("01/08/2026")).toBeInTheDocument();
    expect(screen.getByText("31/08/2026")).toBeInTheDocument();
  });
});

describe("W2 — DashboardPage", () => {
  it("renders heading and the V2 executive KPI strip (Cuota Fija: no IVA card)", () => {
    // #544 / FR-FISCAL-03: legacy "Impuestos (IVA)" card removed in favor of
    // the regime-aware strip; the legacy "Ventas Brutas" surface (static
    // "Resumen de Ventas" card) was retired in review round 2 (WU5).
    render(<DashboardPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.queryByText("Ventas Brutas")).not.toBeInTheDocument();
    expect(screen.getByText("Ventas Netas")).toBeInTheDocument();
    expect(screen.getByText("Ticket Promedio")).toBeInTheDocument();
    expect(screen.queryByText("IVA generado")).not.toBeInTheDocument();
  });

  it("renders the Flujos separados band without the legacy Resumen de Ventas card", () => {
    // Review round 2 (WU5): the static "Resumen de Ventas" card was retired
    // — its discounts line lives on in the "Flujos separados de ventas" card
    // and its cost rows moved to the AC-17-gated Rentabilidad card (omitted
    // here: this suite has no authenticated cost-granted user). The Batch 5c
    // removal of the legacy "Métodos de Pago" card still holds.
    render(<DashboardPage />, { wrapper: TestWrapper });
    expect(screen.queryByText("Métodos de Pago")).not.toBeInTheDocument();
    expect(screen.queryByText("Efectivo NIO")).not.toBeInTheDocument();
    expect(screen.queryByText("Resumen de Ventas")).not.toBeInTheDocument();
    expect(screen.getByText("Flujos separados de ventas")).toBeInTheDocument();
    expect(screen.getByText("Descuentos")).toBeInTheDocument();
    // Single-column band reflow: no cost-granted user renders here.
    expect(screen.getByTestId("management-band").className).not.toContain("lg:grid-cols-2");
  });

  it("renders freshness badge", () => {
    render(<DashboardPage />, { wrapper: TestWrapper });
    expect(screen.getByText(/Actualizado/)).toBeInTheDocument();
  });
});

describe("W2 — SalesPage", () => {
  it("renders heading and all tabs", () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Ventas")).toBeInTheDocument();
    expect(screen.getByText("Resumen")).toBeInTheDocument();
    expect(screen.getByText("Ventas por Hora")).toBeInTheDocument();
    expect(screen.getByText("Top Productos")).toBeInTheDocument();
    expect(screen.getByText("Rendimiento Cajeros")).toBeInTheDocument();
  });

  it("defaults to summary tab", () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Ventas Brutas")).toBeInTheDocument();
  });

  it("switches to hourly tab", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    const hourlyBtn = screen.getByText("Ventas por Hora");
    hourlyBtn.click();
    await waitFor(() => {
      expect(screen.getByText("Total Ventas")).toBeInTheDocument();
    });
  });

  it("switches to products tab", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Top Productos").click();
    await waitFor(() => {
      expect(screen.getByText("Hamburguesa Clásica")).toBeInTheDocument();
    });
  });

  it("switches to cashiers tab", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Rendimiento Cajeros").click();
    await waitFor(() => {
      expect(screen.getByText("María")).toBeInTheDocument();
      expect(screen.getByText("Carlos")).toBeInTheDocument();
    });
  });
});

describe("W2 — SalesPage loading states", () => {
  beforeEach(() => {
    vi.mocked(useSalesDashboard).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useSalesDashboard>);
    vi.mocked(useHourlySales).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useHourlySales>);
    vi.mocked(useTopProducts).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useTopProducts>);
    vi.mocked(useCashierPerformance).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useCashierPerformance>);
  });

  it("shows spinner on summary tab while loading", () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    expect(document.querySelector(".animate-spin")).toBeInTheDocument();
  });

  it("shows spinner on hourly tab while loading", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Ventas por Hora").click();
    await waitFor(() => {
      expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });

  it("shows spinner on products tab while loading", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Top Productos").click();
    await waitFor(() => {
      expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });

  it("shows spinner on cashiers tab while loading", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Rendimiento Cajeros").click();
    await waitFor(() => {
      expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });
});

describe("W2 — SalesPage error states", () => {
  beforeEach(() => {
    vi.mocked(useSalesDashboard).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("API down"),
    } as ReturnType<typeof useSalesDashboard>);
    vi.mocked(useHourlySales).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("API down"),
    } as ReturnType<typeof useHourlySales>);
    vi.mocked(useTopProducts).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("API down"),
    } as ReturnType<typeof useTopProducts>);
    vi.mocked(useCashierPerformance).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("API down"),
    } as ReturnType<typeof useCashierPerformance>);
  });

  it("renders empty state on summary tab when error", () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Sin datos de resumen")).toBeInTheDocument();
  });

  it("renders empty state on hourly tab when error", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Ventas por Hora").click();
    await waitFor(() => {
      expect(screen.getByText("Sin datos horarios")).toBeInTheDocument();
    });
  });

  it("renders empty state on products tab when error", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Top Productos").click();
    await waitFor(() => {
      expect(screen.getByText("Sin datos de productos")).toBeInTheDocument();
    });
  });

  it("renders empty state on cashiers tab when error", async () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    screen.getByText("Rendimiento Cajeros").click();
    await waitFor(() => {
      expect(screen.getByText("Sin datos de cajeros")).toBeInTheDocument();
    });
  });

  it("does not crash and still renders page heading", () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Ventas")).toBeInTheDocument();
  });

  it("does not render data tables on error", () => {
    render(<SalesPage />, { wrapper: TestWrapper });
    expect(screen.queryByText("Hamburguesa Clásica")).not.toBeInTheDocument();
    expect(screen.queryByText("María")).not.toBeInTheDocument();
  });
});

describe("HourlyTab range & contextual drilldown", () => {
  it("queries range when startDate and endDate are present in query params and shows day count caption", () => {
    vi.mocked(useHourlySales).mockReturnValue({
      data: {
        date: "2026-10-06",
        totalSales: 178,
        totalInvoices: 3,
        generatedAt: "2026-11-04T16:44:21.730Z",
        meta: { dayCount: 30 },
        hourly: [
          { hour: 8, invoiceCount: 1, totalSales: 60 },
          { hour: 11, invoiceCount: 2, totalSales: 118 },
        ],
      },
      isLoading: false,
      error: null,
    } as ReturnType<typeof useHourlySales>);

    render(
      <MemoryRouter initialEntries={["/sales?tab=hourly&startDate=2026-10-06&endDate=2026-11-04&hour=11"]}>
        <SalesPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Total Ventas")).toBeInTheDocument();
    expect(screen.getByText("C$178.00")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText(/Agregado de 30 días/)).toBeInTheDocument();
    expect(useHourlySales).toHaveBeenCalledWith("2026-10-06", "2026-11-04");
  });
});

describe("CashiersTab — voids and shift discrepancies (#1030)", () => {
  it("renders void count/amount, compensating discrepancy badge, and em-dash ticket average for void-only cashiers", () => {
    vi.mocked(useCashierPerformance).mockReturnValue({
      data: {
        generatedAt: "2026-08-31T15:30:00Z",
        cashiers: [
          {
            userId: "u1",
            cashierName: "María",
            invoiceCount: 10,
            totalSales: 4000,
            ticketAverage: 400,
            voidCount: 2,
            voidAmountNio: 350,
            shiftCount: 3,
            shiftsWithDiscrepancyCount: 2,
            cashDiscrepancyNetNio: 0,
            cashDiscrepancyAbsNio: 300,
          },
          {
            userId: "u2",
            cashierName: "Lucía",
            invoiceCount: 0,
            totalSales: 0,
            ticketAverage: 0,
            voidCount: 1,
            voidAmountNio: 120,
            shiftCount: 0,
            shiftsWithDiscrepancyCount: 0,
            cashDiscrepancyNetNio: 0,
            cashDiscrepancyAbsNio: 0,
          },
        ],
      },
      isLoading: false,
      error: null,
    } as ReturnType<typeof useCashierPerformance>);

    render(
      <MemoryRouter initialEntries={["/sales?tab=cashiers"]}>
        <SalesPage />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Anulaciones").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Cierres con Diferencia")).toBeInTheDocument();
    expect(screen.getByText("Diferencia Acumulada (Abs.)")).toBeInTheDocument();

    expect(screen.getByText("C$350.00")).toBeInTheDocument();
    expect(screen.getByText("2 con dif.")).toBeInTheDocument();
    expect(screen.getByText("Compensado")).toBeInTheDocument();
    expect(screen.getAllByText("C$300.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
  });

  it("renders clean zero state when cashiers have no voids or shift discrepancies", () => {
    vi.mocked(useCashierPerformance).mockReturnValue({
      data: {
        generatedAt: "2026-08-31T15:30:00Z",
        cashiers: [
          {
            userId: "u1",
            cashierName: "María",
            invoiceCount: 5,
            totalSales: 2000,
            ticketAverage: 400,
            voidCount: 0,
            voidAmountNio: 0,
            shiftCount: 2,
            shiftsWithDiscrepancyCount: 0,
            cashDiscrepancyNetNio: 0,
            cashDiscrepancyAbsNio: 0,
          },
        ],
      },
      isLoading: false,
      error: null,
    } as ReturnType<typeof useCashierPerformance>);

    render(
      <MemoryRouter initialEntries={["/sales?tab=cashiers"]}>
        <SalesPage />
      </MemoryRouter>,
    );

    expect(screen.queryByText("Compensado")).not.toBeInTheDocument();
    expect(screen.queryByText(/con dif\./)).not.toBeInTheDocument();
    expect(screen.getByText("0 / 2")).toBeInTheDocument();
  });

  it("renders Baja Rotación tab with zero-sales, never-sold, untracked stock, segment toggle, search filter, and presets (#1028)", async () => {
    render(
      <MemoryRouter initialEntries={["/sales?tab=low-rotation"]}>
        <SalesPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Baja Rotación")).toBeInTheDocument();
    expect(screen.getByText("Sin ventas en el período")).toBeInTheDocument();
    expect(screen.getAllByText("Capital inmovilizado").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("C$1,200.00").length).toBeGreaterThanOrEqual(2);

    expect(screen.getByText("Café Molido 500g")).toBeInTheDocument();
    expect(screen.getByText("Hace 56 días")).toBeInTheDocument();
    expect(screen.getByText("Smoothie Mango")).toBeInTheDocument();
    expect(screen.getByText("Nunca vendido")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);

    // Switch to Menor rotación segment
    fireEvent.click(screen.getByRole("button", { name: /Menor rotación/i }));
    expect(screen.getByText("Croissant Almendras")).toBeInTheDocument();
    expect(screen.queryByText("Café Molido 500g")).not.toBeInTheDocument();

    // Search filter + empty filtered state + clear
    const searchInput = screen.getByLabelText("Buscar producto o categoría");
    fireEvent.change(searchInput, { target: { value: "Inexistente" } });
    expect(
      screen.getByText(/No encontramos productos para/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar búsqueda" }));
    expect(screen.getByText("Croissant Almendras")).toBeInTheDocument();

    // Quick window preset updates date range
    fireEvent.click(screen.getByRole("button", { name: "60 días" }));
    expect(useLowRotationReport).toHaveBeenCalled();
  });
});
