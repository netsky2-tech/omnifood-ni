import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InventoryPage } from "@/features/inventory/inventory-page";
import {
  useValuation,
  useCogs,
  useKardex,
  useAlerts,
  useShrinkageSummary,
  useLotExpirations,
} from "@/features/inventory/use-inventory-reports";

// ENT-05: these fixtures assert the valuation TABLE, not the plan. The page
// now reads the entitlement snapshot, so it must be stubbed as granted;
// without the stub the query fails in jsdom and the tab renders locked.
vi.mock("@/features/entitlements/use-entitlements", () => ({
  useEntitlements: () => ({
    capabilities: [
      "reports.margins",
      "inventory.retail",
      "inventory.cooking",
      "promotions",
      "loyalty",
    ],
    isPending: false,
    has: () => true,
    limit: () => null,
  }),
}));

vi.mock("@/features/inventory/use-inventory-reports", () => ({
  useRecordManualShrinkage: vi.fn(() => ({
    mutateAsync: vi.fn(),
    isPending: false,
  })),
  useCreateManualCountSession: vi.fn(() => ({
    mutateAsync: vi.fn(),
    isPending: false,
  })),
  useRecordManualAdjustment: vi.fn(() => ({
    mutateAsync: vi.fn(),
    isPending: false,
  })),
  useValuation: vi.fn(() => ({
    data: {
      totalValuationNio: 245000.75,
      totalItemsCount: 120,
      itemsWithStockCount: 98,
      itemsLowStockCount: 5,
      itemsNegativeStockCount: 1,
      generatedAt: "2026-08-31T15:30:00Z",
      items: [
        {
          id: "i1",
          name: "Carne Molida",
          consumptionUom: "kg",
          stock: 45,
          averageCostNio: 220,
          totalValuationNio: 9900,
          isLowStock: false,
          isNegativeStock: false,
          isPerishable: true,
        },
        {
          id: "i2",
          name: "Pan Brioche",
          consumptionUom: "pz",
          stock: 3,
          averageCostNio: 8,
          totalValuationNio: 24,
          stockMin: 10,
          isLowStock: true,
          isNegativeStock: false,
          isPerishable: false,
        },
        {
          id: "i3",
          name: "Papas Fritas",
          consumptionUom: "kg",
          stock: -2,
          averageCostNio: 45,
          totalValuationNio: -90,
          isLowStock: false,
          isNegativeStock: true,
          isPerishable: false,
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useCogs: vi.fn(() => ({
    data: {
      fromDate: "2026-08-01",
      toDate: "2026-08-31",
      totalCogsNio: 82000,
      salesCogsNio: 78000,
      shrinkageCogsNio: 4000,
      generatedAt: "2026-08-31T15:30:00Z",
      items: [
        {
          insumoId: "i1",
          insumoName: "Carne Molida",
          consumptionUom: "kg",
          salesQuantity: 120,
          salesCostNio: 26400,
          shrinkageQuantity: 5,
          shrinkageCostNio: 1100,
          totalQuantity: 125,
          totalCostNio: 27500,
          costPercentage: 33.5,
        },
        {
          insumoId: "i2",
          insumoName: "Pan Brioche",
          consumptionUom: "pz",
          salesQuantity: 200,
          salesCostNio: 1600,
          shrinkageQuantity: 10,
          shrinkageCostNio: 80,
          totalQuantity: 210,
          totalCostNio: 1680,
          costPercentage: 2.0,
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useKardex: vi.fn(() => ({
    data: {
      totalCount: 2,
      filters: {},
      generatedAt: "2026-08-31T15:30:00Z",
      movements: [
        {
          id: "m1",
          insumoId: "i1",
          insumoName: "Carne Molida",
          consumptionUom: "kg",
          type: "ENTRADA_COMPRA",
          quantity: 50,
          stockBefore: 0,
          stockAfter: 50,
          unitCostNio: 220,
          createdAt: "2026-08-15T10:00:00Z",
        },
        {
          id: "m2",
          insumoId: "i1",
          insumoName: "Carne Molida",
          consumptionUom: "kg",
          type: "SALE",
          quantity: 5,
          stockBefore: 50,
          stockAfter: 45,
          createdAt: "2026-08-15T14:00:00Z",
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useAlerts: vi.fn(() => ({
    data: {
      totalAlertsCount: 2,
      criticalCount: 1,
      warningCount: 1,
      negativeCount: 0,
      totalEstimatedReplenishmentCostNio: 1400,
      itemsWithoutCostCount: 0,
      generatedAt: "2026-08-31T15:30:00Z",
      alerts: [
        {
          insumoId: "i2",
          insumoName: "Pan Brioche",
          consumptionUom: "pz",
          stock: 3,
          minStock: 10,
          severity: "CRITICAL",
          message: "Stock por debajo del mínimo",
          suggestedReorderQuantity: 50,
          unitCostNio: 8,
          estimatedReplenishmentCostNio: 400,
          isPerishable: false,
        },
        {
          insumoId: "i4",
          insumoName: "Leche Entera",
          consumptionUom: "L",
          stock: 8,
          minStock: 15,
          severity: "WARNING",
          message: "Stock cerca del mínimo",
          suggestedReorderQuantity: 20,
          unitCostNio: 50,
          estimatedReplenishmentCostNio: 1000,
          isPerishable: true,
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useShrinkageSummary: vi.fn(() => ({
    data: {
      fromDate: "2026-08-01T06:00:00.000Z",
      toDate: "2026-09-01T05:59:59.999Z",
      totalEventsCount: 3,
      totalMovementsCount: 4,
      totalCostNio: 1180,
      generatedAt: "2026-08-31T15:30:00Z",
      byReason: [
        {
          reason: "VENCIDO",
          eventCount: 2,
          movementCount: 2,
          totalQuantity: 5,
          totalCostNio: 1100,
          costPercentage: 93.22,
        },
        {
          reason: "DESECHO_COCINA",
          eventCount: 1,
          movementCount: 2,
          totalQuantity: 10,
          totalCostNio: 80,
          costPercentage: 6.78,
        },
      ],
      byInsumo: [
        {
          insumoId: "i1",
          insumoName: "Carne Molida",
          consumptionUom: "kg",
          eventCount: 2,
          totalQuantity: 5,
          totalCostNio: 1100,
          costPercentage: 93.22,
          primaryReason: "VENCIDO",
          reasonBreakdown: [{ reason: "VENCIDO", quantity: 5, costNio: 1100 }],
        },
        {
          insumoId: "i2",
          insumoName: "Pan Brioche",
          consumptionUom: "pz",
          eventCount: 1,
          totalQuantity: 10,
          totalCostNio: 80,
          costPercentage: 6.78,
          primaryReason: "DESECHO_COCINA",
          reasonBreakdown: [
            { reason: "DESECHO_COCINA", quantity: 10, costNio: 80 },
          ],
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
  useLotExpirations: vi.fn(() => ({
    data: {
      asOfDate: "2026-12-10",
      windowDays: 15,
      totalLotsCount: 2,
      expiredCount: 1,
      expiringSoonCount: 1,
      expiredValueNio: 200,
      expiringSoonValueNio: 360,
      generatedAt: "2026-12-10T15:30:00Z",
      lots: [
        {
          batchId: "b1",
          insumoId: "i6",
          insumoName: "Crema Dulce",
          consumptionUom: "L",
          batchNumber: "LOT-001",
          receivedDate: "2026-11-01",
          expirationDate: "2026-12-06",
          daysRemaining: -4,
          status: "EXPIRED",
          remainingStock: 4,
          unitCostNio: 50,
          estimatedValueNio: 200,
        },
        {
          batchId: "b2",
          insumoId: "i5",
          insumoName: "Queso Mozzarella",
          consumptionUom: "kg",
          batchNumber: "LOT-002",
          receivedDate: "2026-11-25",
          expirationDate: "2026-12-20",
          daysRemaining: 10,
          status: "EXPIRING_SOON",
          remainingStock: 3,
          unitCostNio: 120,
          estimatedValueNio: 360,
        },
      ],
    },
    isLoading: false,
    error: null,
  })),
}));

function TestWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("W3 — InventoryPage", () => {
  it("renders heading and all tabs", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Inventario")).toBeInTheDocument();
    expect(screen.getAllByText("Valoración").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("COGS / Margen")).toBeInTheDocument();
    expect(screen.getByText("Kardex")).toBeInTheDocument();
    expect(screen.getByText("Alertas")).toBeInTheDocument();
  });

  it("defaults to valuation tab with summary stats", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Valoración Total")).toBeInTheDocument();
    expect(screen.getByText("Total Ítems")).toBeInTheDocument();
    expect(screen.getByText("Con Stock")).toBeInTheDocument();
    expect(screen.getByText("Stock Bajo")).toBeInTheDocument();
  });

  it("shows negative stock warning when items have negative stock", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.getByText(/1 ítem\(s\) con stock negativo/)).toBeInTheDocument();
  });

  it("renders valuation table with items", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Carne Molida")).toBeInTheDocument();
    expect(screen.getByText("Pan Brioche")).toBeInTheDocument();
    expect(screen.getByText("Papas Fritas")).toBeInTheDocument();
  });

  it("switches to COGS tab", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("COGS / Margen").click();
    await waitFor(() => {
      expect(screen.getByText("COGS Total")).toBeInTheDocument();
      expect(screen.getByText("COGS Ventas")).toBeInTheDocument();
      expect(screen.getByText("COGS Mermas")).toBeInTheDocument();
    });
  });

  it("renders COGS table with items and shrinkage cost column", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("COGS / Margen").click();
    await waitFor(() => {
      expect(screen.getByText("Costo Mermas")).toBeInTheDocument();
      expect(screen.getByText("Carne Molida")).toBeInTheDocument();
      expect(screen.getByText("C$1,100.00")).toBeInTheDocument();
      expect(screen.getByText("C$80.00")).toBeInTheDocument();
      expect(screen.getByText("33.5%")).toBeInTheDocument();
    });
  });

  it("switches to Mermas tab and renders reason breakdown, ingredient ranking, and reason filter", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByTestId("inventory-tab-shrinkage").click();

    await waitFor(() => {
      expect(screen.getByText("Costo Total de Mermas")).toBeInTheDocument();
      expect(screen.getByText("Eventos de Merma")).toBeInTheDocument();
      expect(screen.getByText("Motivo Principal")).toBeInTheDocument();
      expect(screen.getAllByText("Vencido").length).toBeGreaterThanOrEqual(2);
      expect(
        screen.getAllByText("Desecho de cocina").length,
      ).toBeGreaterThanOrEqual(2);
      expect(screen.queryByText("VENCIDO")).not.toBeInTheDocument();
      expect(screen.queryByText("DESECHO_COCINA")).not.toBeInTheDocument();
      expect(screen.getByText("Carne Molida")).toBeInTheDocument();
      expect(screen.getByText("Pan Brioche")).toBeInTheDocument();
    });

    // Click Desecho de cocina reason card to filter ingredients
    const desechoButton = screen
      .getAllByText("Desecho de cocina")[0]
      ?.closest("button");
    expect(desechoButton).not.toBeNull();
    desechoButton?.click();

    await waitFor(() => {
      expect(screen.getByText("Todos los motivos")).toBeInTheDocument();
      expect(screen.getByText("Pan Brioche")).toBeInTheDocument();
      expect(screen.queryByText("Carne Molida")).not.toBeInTheDocument();
    });
  });

  it("renders lot expiration alerts inside Alertas tab with window selector and status filter", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();

    await waitFor(() => {
      expect(
        screen.getByText("Lotes vencidos y próximos a vencer"),
      ).toBeInTheDocument();
      expect(screen.getByText("LOT-001")).toBeInTheDocument();
      expect(screen.getByText("LOT-002")).toBeInTheDocument();
      expect(screen.getByText("Vencido")).toBeInTheDocument();
      expect(screen.getByText("Próximo a vencer")).toBeInTheDocument();
      expect(screen.getByText("Vencido hace 4 días")).toBeInTheDocument();
      expect(screen.getByText("En 10 días")).toBeInTheDocument();
      expect(screen.getByText("7 días")).toBeInTheDocument();
      expect(screen.getByText("15 días")).toBeInTheDocument();
      expect(screen.getByText("30 días")).toBeInTheDocument();
    });

    // Filter to EXPIRED only
    screen.getByText(/Vencidos \(1\)/).click();
    await waitFor(() => {
      expect(screen.getByText("LOT-001")).toBeInTheDocument();
      expect(screen.queryByText("LOT-002")).not.toBeInTheDocument();
    });
  });

  it("switches to kardex tab with movement type filters", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Kardex").click();
    await waitFor(() => {
      expect(screen.getByText("Todos")).toBeInTheDocument();
      expect(screen.getAllByText("Entrada Compra").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Venta").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("Ajuste")).toBeInTheDocument();
      expect(screen.getByText(/2 movimientos/i)).toBeInTheDocument();
    });
  });

  it("renders kardex movements", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Kardex").click();
    await waitFor(() => {
      expect(screen.getByText("Carne Molida")).toBeInTheDocument();
    });
  });

  it("switches to alerts tab with severity badges", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      expect(screen.getByText("Total Alertas")).toBeInTheDocument();
      expect(screen.getByText("Críticas")).toBeInTheDocument();
      expect(screen.getByText("Advertencias")).toBeInTheDocument();
      expect(screen.getByText("Stock Negativo")).toBeInTheDocument();
      expect(screen.getByText("Pan Brioche")).toBeInTheDocument();
      expect(screen.getByText("Leche Entera")).toBeInTheDocument();
    });
  });

  it("renders alert severity badges", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      // Issue #587: severity badges render human Spanish labels from the
      // centralized alertSeverityLabels map, no longer the raw enum.
      expect(screen.getByText("Crítica")).toBeInTheDocument();
      expect(screen.getByText("Advertencia")).toBeInTheDocument();
    });
  });

  it("renders estimated replenishment cost per item, total summary, and CPP disclaimer", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      expect(screen.getByText("Reposición Estimada")).toBeInTheDocument();
      expect(screen.getByText("CPP Vigente")).toBeInTheDocument();
      expect(screen.getByText("Costo Est. Reposición")).toBeInTheDocument();
      expect(screen.getByText(/1,400\.00/)).toBeInTheDocument();
      expect(screen.getByText(/^C\$\s?400\.00$/)).toBeInTheDocument();
      expect(screen.getByText(/^C\$\s?1,000\.00$/)).toBeInTheDocument();
      expect(
        screen.getByText(/Estimación basada en el último Costo Promedio Ponderado \(CPP\) registrado/i),
      ).toBeInTheDocument();
    });
  });

  it("renders N/D and partial-estimate warning when some alerted items have no CPP", async () => {
    vi.mocked(useAlerts).mockReturnValueOnce({
      data: {
        totalAlertsCount: 2,
        criticalCount: 1,
        warningCount: 1,
        negativeCount: 0,
        totalEstimatedReplenishmentCostNio: 400,
        itemsWithoutCostCount: 1,
        generatedAt: "2026-08-31T15:30:00Z",
        alerts: [
          {
            insumoId: "i2",
            insumoName: "Pan Brioche",
            consumptionUom: "pz",
            stock: 3,
            minStock: 10,
            severity: "CRITICAL",
            message: "Stock por debajo del mínimo",
            suggestedReorderQuantity: 50,
            unitCostNio: 8,
            estimatedReplenishmentCostNio: 400,
            isPerishable: false,
          },
          {
            insumoId: "i4",
            insumoName: "Leche Entera",
            consumptionUom: "L",
            stock: 8,
            minStock: 15,
            severity: "WARNING",
            message: "Stock cerca del mínimo",
            suggestedReorderQuantity: 20,
            unitCostNio: null,
            estimatedReplenishmentCostNio: null,
            isPerishable: true,
          },
        ],
      },
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAlerts>);

    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      expect(screen.getByText("1 sin CPP registrado")).toBeInTheDocument();
      expect(screen.getByText(/Estimación parcial:/i)).toBeInTheDocument();
      expect(screen.getAllByText("N/D").length).toBeGreaterThanOrEqual(2);
    });
  });

  it("renders N/D in Reposición Estimada card when all alerted items lack CPP", async () => {
    vi.mocked(useAlerts).mockReturnValueOnce({
      data: {
        totalAlertsCount: 1,
        criticalCount: 1,
        warningCount: 0,
        negativeCount: 0,
        totalEstimatedReplenishmentCostNio: null,
        itemsWithoutCostCount: 1,
        generatedAt: "2026-08-31T15:30:00Z",
        alerts: [
          {
            insumoId: "i4",
            insumoName: "Leche Entera",
            consumptionUom: "L",
            stock: 0,
            minStock: 15,
            severity: "CRITICAL",
            message: "Stock agotado",
            suggestedReorderQuantity: 30,
            unitCostNio: null,
            estimatedReplenishmentCostNio: null,
            isPerishable: true,
          },
        ],
      },
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAlerts>);

    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      expect(screen.getByText("Reposición Estimada")).toBeInTheDocument();
      expect(screen.getAllByText("N/D").length).toBeGreaterThanOrEqual(3);
    });
  });
});

describe("W3 — InventoryPage loading states", () => {
  beforeEach(() => {
    vi.mocked(useValuation).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useValuation>);
    vi.mocked(useCogs).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useCogs>);
    vi.mocked(useKardex).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useKardex>);
    vi.mocked(useAlerts).mockReturnValue({
      data: undefined, isLoading: true, error: null,
    } as ReturnType<typeof useAlerts>);
  });

  it("shows spinner on valuation tab while loading", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(document.querySelector(".animate-spin")).toBeInTheDocument();
  });

  it("shows spinner on COGS tab while loading", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("COGS / Margen").click();
    await waitFor(() => {
      expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });

  it("shows spinner on kardex tab while loading", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Kardex").click();
    await waitFor(() => {
      expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });

  it("shows spinner on alerts tab while loading", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      expect(document.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });
});

describe("W3 — InventoryPage error states", () => {
  beforeEach(() => {
    vi.mocked(useValuation).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("DB connection lost"),
    } as ReturnType<typeof useValuation>);
    vi.mocked(useCogs).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("DB connection lost"),
    } as ReturnType<typeof useCogs>);
    vi.mocked(useKardex).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("DB connection lost"),
    } as ReturnType<typeof useKardex>);
    vi.mocked(useAlerts).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("DB connection lost"),
    } as ReturnType<typeof useAlerts>);
    vi.mocked(useShrinkageSummary).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("DB connection lost"),
    } as ReturnType<typeof useShrinkageSummary>);
    vi.mocked(useLotExpirations).mockReturnValue({
      data: undefined, isLoading: false, error: new Error("DB connection lost"),
    } as ReturnType<typeof useLotExpirations>);
  });

  it("renders empty state on valuation tab when error", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Sin datos de valoración")).toBeInTheDocument();
  });

  it("renders empty state on COGS tab when error", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("COGS / Margen").click();
    await waitFor(() => {
      expect(screen.getByText("Sin datos de COGS")).toBeInTheDocument();
    });
  });

  it("renders empty state on kardex tab when error", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Kardex").click();
    await waitFor(() => {
      expect(screen.getByText("Sin datos de kardex")).toBeInTheDocument();
    });
  });

  it("renders empty state on alerts tab when error", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByText("Alertas").click();
    await waitFor(() => {
      expect(screen.getByText("Sin datos de alertas")).toBeInTheDocument();
    });
  });

  it("renders empty state on Mermas tab when error or no shrinkage", async () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    screen.getByTestId("inventory-tab-shrinkage").click();
    await waitFor(() => {
      expect(
        screen.getByText("No se registraron mermas en el período seleccionado"),
      ).toBeInTheDocument();
    });
  });

  it("does not crash and still renders page heading", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.getByText("Inventario")).toBeInTheDocument();
  });

  it("does not render data tables on error", () => {
    render(<InventoryPage />, { wrapper: TestWrapper });
    expect(screen.queryByText("Carne Molida")).not.toBeInTheDocument();
    expect(screen.queryByText("Pan Brioche")).not.toBeInTheDocument();
  });
});
