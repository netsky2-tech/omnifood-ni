import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserStore } from "@/hooks/use-user";
import { ApiError, api } from "@/lib/api";
import { SettingsPage } from "@/features/settings/settings-page";
import {
  ENTITLEMENTS_ENDPOINT,
  ENTITLEMENT_OVERRIDES_ENDPOINT,
  SIN_PLAN_STATUS,
} from "./entitlements-api";
import { PlanCapabilitiesCard } from "./plan-capabilities-card";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: { ...actual.api, get: vi.fn() },
  };
});

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, gcTime: 0 },
    },
  });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("PlanCapabilitiesCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUserStore.setState({
      user: {
        id: "user-owner-1",
        email: "owner@nhilos.demo",
        name: "Propietario",
        role: "OWNER",
        tenant_id: "tenant-1",
      },
    });
  });

  afterEach(() => {
    useUserStore.setState({ user: null });
  });

  it("shows loading skeleton while pending without flashing Sin plan asignado", () => {
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));

    renderWithProviders(<PlanCapabilitiesCard />);

    expect(screen.getByTestId("plan-capabilities-loading")).toBeInTheDocument();
    expect(screen.queryByText("Sin plan asignado")).not.toBeInTheDocument();
  });

  it("displays active Pro plan, limits, add-ons, effective capabilities, and owner overrides", async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === ENTITLEMENTS_ENDPOINT) {
        return {
          version: 1,
          planCode: "PRO",
          status: "active",
          supportTier: "priority",
          capabilities: [
            "inventory.retail",
            "inventory.cooking",
            "promotions",
            "loyalty",
            "reports.margins",
          ],
          limits: { "limits.terminals": 2, "limits.owner_accounts": 4 },
          addOns: ["pack.retail", "terminal.extra"],
          issuedAt: "2026-12-01T00:00:00Z",
          expiresAt: "2026-12-02T00:00:00Z",
        };
      }
      if (path === ENTITLEMENT_OVERRIDES_ENDPOINT) {
        return [
          {
            id: "ovr-1",
            capabilityKey: "inventory.lots",
            valueJson: { enabled: true },
            actor: "soporte@nhilos.ni",
            reason: "Piloto lotes Q4",
            expiresAt: "2026-12-31T23:59:59Z",
            createdAt: "2026-12-01T10:00:00Z",
            isActive: true,
          },
        ];
      }
      throw new Error(`Unexpected endpoint: ${path}`);
    });

    renderWithProviders(<PlanCapabilitiesCard />);

    expect(await screen.findByText("Plan Pro")).toBeInTheDocument();
    expect(screen.getByTestId("plan-status-badge")).toHaveTextContent("Activo");
    expect(screen.getByText(/Soporte Prioritario/)).toBeInTheDocument();
    expect(screen.getByText("Pack Retail")).toBeInTheDocument();
    expect(screen.getByText("Terminal adicional")).toBeInTheDocument();
    expect(screen.getByText("Terminales incluidas")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("Cuentas de propietario")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Inventario Retail")).toBeInTheDocument();
    expect(screen.getByText("Reportes de Márgenes")).toBeInTheDocument();
    expect(screen.getByTestId("plan-overrides-card")).toBeInTheDocument();
    expect(screen.getByText("Control de Lotes y Vencimientos")).toBeInTheDocument();
    expect(screen.getByText("Motivo: Piloto lotes Q4")).toBeInTheDocument();
    expect(screen.getByText("Autorizó: soporte@nhilos.ni")).toBeInTheDocument();
  });

  it("does not query entitlement-overrides when signed-in user is MANAGER", async () => {
    useUserStore.setState({
      user: {
        id: "user-mgr-1",
        email: "mgr@nhilos.demo",
        name: "Gerente",
        role: "MANAGER",
        tenant_id: "tenant-1",
      },
    });

    vi.mocked(api.get).mockResolvedValue({
      version: 1,
      planCode: "OPERACION",
      status: "active",
      supportTier: "standard",
      capabilities: ["inventory.retail", "promotions"],
      limits: { "limits.terminals": 1, "limits.owner_accounts": 2 },
      addOns: [],
      issuedAt: "2026-12-01T00:00:00Z",
      expiresAt: "2026-12-02T00:00:00Z",
    });

    renderWithProviders(<PlanCapabilitiesCard />);

    expect(await screen.findByText("Plan Operación")).toBeInTheDocument();
    expect(screen.queryByTestId("plan-overrides-card")).not.toBeInTheDocument();
    expect(vi.mocked(api.get)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.get)).toHaveBeenCalledWith(ENTITLEMENTS_ENDPOINT);
  });

  it("shows fail-closed empty state and retry alert when entitlements fetch fails", async () => {
    vi.mocked(api.get).mockRejectedValue(
      new ApiError("Service unavailable", { status: 503 }),
    );

    renderWithProviders(<PlanCapabilitiesCard />);

    expect(
      await screen.findByTestId("plan-capabilities-fallback-alert"),
    ).toBeInTheDocument();
    expect(screen.getByText("Sin plan asignado")).toBeInTheDocument();
    expect(screen.getByTestId("plan-capabilities-empty")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Reintentar/i }),
    ).toBeInTheDocument();
  });

  it("renders Sin plan asignado cleanly when backend explicitly returns sin_plan", async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === ENTITLEMENTS_ENDPOINT) {
        return {
          version: 1,
          planCode: SIN_PLAN_STATUS,
          status: SIN_PLAN_STATUS,
          supportTier: "standard",
          capabilities: [],
          limits: { "limits.terminals": 1, "limits.owner_accounts": 2 },
          addOns: [],
          issuedAt: "2026-12-01T00:00:00Z",
          expiresAt: "2026-12-02T00:00:00Z",
        };
      }
      return [];
    });

    renderWithProviders(<PlanCapabilitiesCard />);

    expect(await screen.findByText("Sin plan asignado")).toBeInTheDocument();
    expect(screen.getByTestId("plan-status-badge")).toHaveTextContent(
      "Sin plan",
    );
    expect(
      screen.queryByTestId("plan-capabilities-fallback-alert"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("plan-capabilities-empty")).toBeInTheDocument();
  });

  it("integrates with SettingsPage via the Plan y Capacidades tab", async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === ENTITLEMENTS_ENDPOINT) {
        return {
          version: 1,
          planCode: "ESENCIAL",
          status: "active",
          supportTier: "standard",
          capabilities: [],
          limits: { "limits.terminals": 1, "limits.owner_accounts": 2 },
          addOns: [],
          issuedAt: "2026-12-01T00:00:00Z",
          expiresAt: "2026-12-02T00:00:00Z",
        };
      }
      return [];
    });

    renderWithProviders(<SettingsPage initialTab="fiscal" />);

    fireEvent.click(screen.getByTestId("tab-plan"));

    expect(screen.getByTestId("tabpanel-plan")).toBeInTheDocument();
    expect(await screen.findByText("Plan Esencial")).toBeInTheDocument();
  });
});
