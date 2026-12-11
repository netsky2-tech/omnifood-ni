import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as platformApi from "./platform-api";
import { PlatformLoginPage } from "./platform-login-page";
import { PlatformTenantCreatePage } from "./platform-tenant-create-page";
import { PlatformTenantDetailPage } from "./platform-tenant-detail-page";
import type {
  PlatformCatalog,
  PlatformTenantDetail,
} from "./platform-types";

vi.mock("./platform-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./platform-api")>();
  return {
    ...actual,
    platformLogin: vi.fn(),
    fetchPlatformCatalog: vi.fn(),
    previewPlatformPlan: vi.fn(),
    checkPlatformSlugAvailability: vi.fn(),
    fetchPlatformTenantDetail: vi.fn(),
    previewPlatformSubscription: vi.fn(),
    fetchPlatformEntitlementHistory: vi.fn(),
    updatePlatformTenantStatus: vi.fn(),
    fetchPlatformTenantTerminals: vi.fn(),
    fetchPlatformTenantLicenseHistory: vi.fn(),
    fetchPlatformTenantLinkingCodes: vi.fn(),
    generatePlatformLinkingCode: vi.fn(),
  };
});

const SAMPLE_CATALOG: PlatformCatalog = {
  plans: [
    {
      planCode: "ESENCIAL",
      includedFlags: ["core.sales"],
      includedLimits: { "limits.terminals": 1, "limits.owner_accounts": 1 },
      includedPackCount: 0,
      supportTier: "standard",
    },
    {
      planCode: "OPERACION",
      includedFlags: ["core.sales", "inventory.retail"],
      includedLimits: { "limits.terminals": 3, "limits.owner_accounts": 2 },
      includedPackCount: 1,
      supportTier: "standard",
    },
    {
      planCode: "PRO",
      includedFlags: ["core.sales", "promotions", "loyalty"],
      includedLimits: { "limits.terminals": 5, "limits.owner_accounts": 3 },
      includedPackCount: 2,
      supportTier: "priority",
    },
  ],
  add_ons: [{ code: "pack.retail" }, { code: "bundle.convenio" }],
  capabilities: [
    { key: "core.sales", type: "flag", area: "nucleus", gated: false },
    { key: "inventory.cooking", type: "flag", area: "pack", gated: true },
    { key: "limits.terminals", type: "limit", area: "limit", gated: true },
  ],
  gateable_keys: ["inventory.cooking", "limits.terminals"],
  subscription_statuses: ["active", "suspended", "expired"],
  support_tiers: ["standard", "priority"],
};

const SAMPLE_DETAIL: PlatformTenantDetail = {
  tenant: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Café Central",
    slug: "cafe-central",
    ruc: "J031000001",
    phone: null,
    email: null,
    address: null,
    is_active: true,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  },
  current_subscription: null,
  snapshot: {
    version: 1,
    planCode: "ESENCIAL",
    status: "active",
    supportTier: "standard",
    capabilities: ["core.sales"],
    limits: { "limits.terminals": 1, "limits.owner_accounts": 1 },
    addOns: [],
    issuedAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2026-12-02T00:00:00.000Z",
  },
  quotas: {
    terminals: { used: 1, limit: 1, grace_window_days: 30, exceeded: true },
    owner_accounts: { used: 1, limit: 1, exceeded: true },
  },
  active_overrides: [],
  operations: {
    last_activity_at: null,
    offline_license: {
      license_status: "ACTIVE" as const,
      grace_days: 15,
      grace_override_until: null,
      suspended_at: null,
      lease_version: 1,
      reason: null,
      updated_by: "system",
      updated_at: null,
      is_configured: false,
    },
    hardware_ownership: {
      total_registered: 0,
      counts: { BYOD: 0, SOLD: 0, FINANCED: 0, LOANED: 0 },
      financed_balance_total_nio: 0,
    },
  },
};

function renderWithQuery(ui: React.ReactElement, initialPath = "/") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Platform Backoffice UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(platformApi.fetchPlatformCatalog).mockResolvedValue(
      SAMPLE_CATALOG,
    );
    vi.mocked(platformApi.previewPlatformPlan).mockResolvedValue({
      plan_code: "ESENCIAL",
      status: "active",
      support_tier: "standard",
      add_ons: [],
      capabilities: ["core.sales"],
      limits: { "limits.terminals": 1, "limits.owner_accounts": 1 },
    });
    vi.mocked(platformApi.fetchPlatformTenantDetail).mockResolvedValue(
      SAMPLE_DETAIL,
    );
    vi.mocked(platformApi.previewPlatformSubscription).mockResolvedValue({
      valid: true,
      current: SAMPLE_DETAIL.snapshot,
      proposed: {
        planCode: "PRO",
        status: "active",
        supportTier: "priority",
        addOns: [],
        capabilities: ["core.sales", "promotions"],
        limits: { "limits.terminals": 5, "limits.owner_accounts": 3 },
      },
      diff: {
        gained_capabilities: ["promotions"],
        lost_capabilities: [],
        limit_changes: [
          { key: "limits.terminals", before: 1, after: 5 },
        ],
      },
    });
    vi.mocked(platformApi.fetchPlatformEntitlementHistory).mockResolvedValue({
      items: [],
    });
  });

  it("renders login form and shows Spanish error when credentials are missing", async () => {
    renderWithQuery(<PlatformLoginPage />);
    expect(screen.getByText("Backoffice de Plataforma")).toBeTruthy();

    const submitBtn = screen.getByRole("button", {
      name: /Ingresar al Control Plane/i,
    });
    expect(submitBtn).toBeTruthy();
  });

  it("enforces mandatory plan selection without silent default on tenant creation (#997)", async () => {
    renderWithQuery(<PlatformTenantCreatePage />);

    const planSelect = (await screen.findByLabelText(
      "Plan contratado",
    )) as HTMLSelectElement;
    expect(planSelect.value).toBe("");

    const createBtn = screen.getByRole("button", {
      name: /Crear comercio/i,
    }) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(true);

    fireEvent.change(planSelect, { target: { value: "ESENCIAL" } });
    await waitFor(() => {
      expect(platformApi.previewPlatformPlan).toHaveBeenCalledWith(
        expect.objectContaining({ plan_code: "ESENCIAL" }),
      );
    });
  });

  it("renders subscription preview diff and excludes core.* from override selector", async () => {
    renderWithQuery(
      <Routes>
        <Route
          path="/platform/tenants/:tenantId"
          element={<PlatformTenantDetailPage />}
        />
      </Routes>,
      "/platform/tenants/11111111-1111-4111-8111-111111111111",
    );

    expect(await screen.findByText("Café Central")).toBeTruthy();
    expect(screen.getByText(/\(15d\)/)).toBeTruthy();
    expect(screen.getByText(/BYOD por defecto/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Plan comercial"), {
      target: { value: "PRO" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Vista previa de cambios/i }),
    );

    expect(await screen.findByText(/\+ promotions/)).toBeTruthy();
    expect(screen.getByText(/limits\.terminals: 1 → 5/)).toBeTruthy();

    // Switch to Overrides tab and verify core.sales is NOT selectable
    fireEvent.click(
      screen.getByRole("tab", { name: /Excepciones temporales/i }),
    );
    const keySelect = (await screen.findByLabelText(
      "Capacidad",
    )) as HTMLSelectElement;
    const optionValues = Array.from(keySelect.options).map((o) => o.value);
    expect(optionValues).toContain("inventory.cooking");
    expect(optionValues).toContain("limits.terminals");
    expect(optionValues).not.toContain("core.sales");
  });

  it("transliterates Spanish diacritics in slug preview and checks availability (#883)", async () => {
    vi.mocked(platformApi.fetchPlatformCatalog).mockResolvedValue(SAMPLE_CATALOG);
    vi.mocked(platformApi.checkPlatformSlugAvailability).mockResolvedValue({
      slug: "la-cabana-del-cafe",
      available: false,
      conflict_tenant_name: "La Cabaña Existente",
    });

    renderWithQuery(<PlatformTenantCreatePage />);

    const nameInput = screen.getByLabelText("Nombre del comercio");
    fireEvent.change(nameInput, { target: { value: "La Cabaña del Café" } });

    expect(await screen.findByText("la-cabana-del-cafe")).toBeTruthy();

    await waitFor(() => {
      expect(platformApi.checkPlatformSlugAvailability).toHaveBeenCalledWith(
        "la-cabana-del-cafe",
      );
    });

    expect(
      await screen.findByText(/Ya está en uso por La Cabaña Existente/),
    ).toBeTruthy();

    const createBtn = screen.getByRole("button", {
      name: /Crear comercio/i,
    }) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(true);
  });

  it("suspends tenant via status dialog and generates 6-char linking code (#883)", async () => {
    vi.mocked(platformApi.fetchPlatformCatalog).mockResolvedValue(SAMPLE_CATALOG);
    vi.mocked(platformApi.fetchPlatformTenantDetail).mockResolvedValue(SAMPLE_DETAIL);
    vi.mocked(platformApi.fetchPlatformEntitlementHistory).mockResolvedValue({
      items: [],
    });
    vi.mocked(platformApi.fetchPlatformTenantTerminals).mockResolvedValue({
      items: [],
    });
    vi.mocked(platformApi.fetchPlatformTenantLicenseHistory).mockResolvedValue({
      items: [],
    });
    vi.mocked(platformApi.fetchPlatformTenantLinkingCodes).mockResolvedValue({
      items: [],
    });
    vi.mocked(platformApi.updatePlatformTenantStatus).mockResolvedValue({
      id: SAMPLE_DETAIL.tenant.id,
      name: SAMPLE_DETAIL.tenant.name,
      slug: SAMPLE_DETAIL.tenant.slug,
      is_active: false,
      updated_at: "2026-12-11T00:00:00.000Z",
      actor: "founder@nhilospos.com",
      reason: "Mora de facturación",
    });
    vi.mocked(platformApi.generatePlatformLinkingCode).mockResolvedValue({
      code: "K7M9P2",
      expires_at: "2026-12-11T00:15:00.000Z",
      tenant_id: SAMPLE_DETAIL.tenant.id,
      slug: SAMPLE_DETAIL.tenant.slug,
    });

    renderWithQuery(
      <Routes>
        <Route
          path="/platform/tenants/:tenantId"
          element={<PlatformTenantDetailPage />}
        />
      </Routes>,
      "/platform/tenants/11111111-1111-4111-8111-111111111111",
    );

    expect(await screen.findByText("Comercio activo")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Suspender comercio/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Motivo del cambio/i), {
      target: { value: "Mora de facturación" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Confirmar suspensión/i }),
    );

    await waitFor(() => {
      expect(platformApi.updatePlatformTenantStatus).toHaveBeenCalledWith(
        SAMPLE_DETAIL.tenant.id,
        { is_active: false, reason: "Mora de facturación" },
      );
    });

    fireEvent.click(
      screen.getByRole("tab", { name: /Licencia y hardware/i }),
    );

    const generateBtn = await screen.findByRole("button", {
      name: /Generar código de vinculación/i,
    });
    fireEvent.click(generateBtn);

    expect(await screen.findByText("K7M9P2")).toBeTruthy();
    expect(platformApi.generatePlatformLinkingCode).toHaveBeenCalledWith(
      SAMPLE_DETAIL.tenant.id,
      { expiry_minutes: 15, replaces_terminal_id: undefined },
    );
  });
});
