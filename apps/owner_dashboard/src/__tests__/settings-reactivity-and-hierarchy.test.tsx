import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { SettingsPage } from "@/features/settings/settings-page";
import { useMenuImportCommit } from "@/features/settings/use-settings";
import {
  useActiveActivationAttempt,
  onboardingKeys,
} from "@/features/onboarding/use-onboarding";
import { SetupCenterView } from "@/features/onboarding/setup-center-view";
import * as settingsApi from "@/features/settings/settings-api";
import * as onboardingApi from "@/features/onboarding/onboarding-api";
import {
  ActivationAttemptStatus,
  OnboardingLifecycleState,
  type OnboardingSessionResponse,
} from "@/features/onboarding/types";

vi.mock("@/lib/tenant", () => ({
  useTenantId: () => "tenant-test-1",
  getActiveTenantId: () => "tenant-test-1",
}));

vi.mock("@/features/users/use-has-permission", () => ({
  useHasPermission: () => true,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
  toast: vi.fn(),
}));

const sampleSessionResponse: OnboardingSessionResponse = {
  session: {
    id: "sess-1",
    tenantId: "tenant-test-1",
    lifecycleState: OnboardingLifecycleState.SALE_READY,
    onboardingStartedAt: "2026-10-01T00:00:00Z",
    saleReadyFirstAt: "2026-10-01T00:00:00Z",
    activationStartedAt: null,
    activatedAt: null,
    firstSuccessfulSaleAt: null,
    firstCustomerSaleAt: null,
    lastActivityAt: "2026-10-01T00:00:00Z",
    currentActivationAttemptId: null,
    legacyBaseline: false,
    measurementEligible: true,
    optimisticVersion: 1,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
  },
  readiness: {
    identity: {
      tenantExists: true,
      initialOwnerExists: true,
      ownerCanAuthenticate: true,
      tenantContextValid: true,
    },
    fiscal: {
      minimumConfigurationValid: true,
    },
    catalog: {
      sellableProductCount: 5,
      hasSellableProduct: true,
    },
    saleReady: true,
    inventoryReady: false,
    costingReady: false,
    operationsReady: false,
    blockers: [],
    warnings: [],
    evaluatedAt: "2026-10-01T00:00:00Z",
  },
};

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe("Settings & Onboarding reactivity and visual hierarchy", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(onboardingApi, "fetchOnboardingSession").mockResolvedValue(
      sampleSessionResponse,
    );
    vi.spyOn(onboardingApi, "fetchActiveActivationAttempt").mockResolvedValue(
      null,
    );
    vi.spyOn(onboardingApi, "fetchLinkingCodes").mockResolvedValue([]);
    vi.spyOn(onboardingApi, "fetchReactivationChallenges").mockResolvedValue(
      [],
    );
    vi.spyOn(settingsApi, "fetchFiscalSetup").mockResolvedValue({
      regime: "CUOTA_FIJA",
      ruc: "J0310000000001",
      businessName: "Café Prueba",
      commercialName: "Café Prueba",
      address: "Managua",
      phone: "2222-2222",
      operationMode: "RESTAURANT",
      exchangeRate: 36.6243,
      defaultTaxRate: 0,
      invoicePrefix: "A",
      isTaxExemptDefault: false,
    } as never);
    vi.spyOn(settingsApi, "fetchCompanyLogo").mockResolvedValue(null as never);
  });

  it("syncs SettingsPage activeTab when URL ?tab= changes externally", async () => {
    function Harness() {
      const navigate = useNavigate();
      return (
        <div>
          <button
            data-testid="external-nav-fiscal"
            onClick={() => navigate("/settings?tab=fiscal")}
          >
            Go Fiscal
          </button>
          <SettingsPage />
        </div>
      );
    }

    const client = makeClient();
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/settings?tab=setup"]}>
          <Harness />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("tabpanel-setup")).toBeInTheDocument();

    await user.click(screen.getByTestId("external-nav-fiscal"));

    await waitFor(() => {
      expect(screen.getByTestId("tabpanel-fiscal")).toBeInTheDocument();
    });
    expect(screen.getByTestId("settings-header-status")).toHaveTextContent(
      "Puesta en marcha · 3/4 pasos",
    );
  });

  it("useMenuImportCommit invalidates onboarding, catalog, inventory, products, and recipes", async () => {
    vi.spyOn(settingsApi, "commitMenuImport").mockResolvedValue({
      categories: 2,
      productsToCreate: 4,
      productsToUpdate: 0,
      recipesToCreate: 2,
    } as never);

    const client = makeClient();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    function Trigger() {
      const mutation = useMenuImportCommit();
      return (
        <button
          data-testid="commit-menu-btn"
          onClick={() => mutation.mutate("base64-excel")}
        >
          Commit
        </button>
      );
    }

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={client}>
        <Trigger />
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId("commit-menu-btn"));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: onboardingKeys.all,
      });
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["catalog", "tenant-test-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["inventory", "tenant-test-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["products", "tenant-test-1"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["recipes", "tenant-test-1"],
    });
  });

  it("useActiveActivationAttempt invalidates onboarding queries when attempt finishes", async () => {
    const fetchAttemptSpy = vi
      .spyOn(onboardingApi, "fetchActiveActivationAttempt")
      .mockResolvedValueOnce({
        id: "att-1",
        candidateTerminalId: "TERM-1",
        status: ActivationAttemptStatus.IN_PROGRESS,
        createdAt: "2026-10-01T00:00:00Z",
      } as never)
      .mockResolvedValue({
        id: "att-1",
        candidateTerminalId: "TERM-1",
        status: ActivationAttemptStatus.PASS,
        createdAt: "2026-10-01T00:00:00Z",
      } as never);

    const client = makeClient();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    function AttemptWatcher() {
      const { data } = useActiveActivationAttempt();
      return <div data-testid="attempt-status">{data?.status ?? "none"}</div>;
    }

    render(
      <QueryClientProvider client={client}>
        <AttemptWatcher />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("attempt-status")).toHaveTextContent(
        "IN_PROGRESS",
      );
    });

    await act(async () => {
      await client.refetchQueries({
        queryKey: onboardingKeys.activationAttempt(),
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("attempt-status")).toHaveTextContent("PASS");
    });
    expect(fetchAttemptSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: onboardingKeys.all,
    });
  });

  it("SetupCenterView renders the 3 visual zones and refresh button invalidates all onboarding queries", async () => {
    const client = makeClient();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SetupCenterView />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("setup-center-view")).toBeInTheDocument();
    });

    expect(screen.getByTestId("setup-zone-terminal")).toBeInTheDocument();
    expect(screen.getByTestId("setup-zone-required-steps")).toBeInTheDocument();
    expect(screen.getByTestId("setup-zone-optional")).toBeInTheDocument();

    await user.click(screen.getByTestId("setup-center-refresh-btn"));
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: onboardingKeys.all,
    });
  });
});
