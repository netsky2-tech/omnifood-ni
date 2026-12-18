import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VatExonerationCampaignsCard } from "@/features/settings/vat-exoneration-campaigns-card";
import { FiscalRegime } from "@/features/settings/types";
import { clearTokens, setTokens } from "@/lib/api";

function TestWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("VatExonerationCampaignsCard (#1042)", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    setTokens({ accessToken: "owner-jwt-test", refreshToken: "owner-refresh-test" });
  });

  afterEach(() => {
    clearTokens();
    vi.unstubAllGlobals();
  });

  it("disables creation and shows regime warning when tenant is Cuota Fija", async () => {
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/onboarding/fiscal-setup")) {
        return jsonResponse({ regime: FiscalRegime.CUOTA_FIJA, pricesIncludeTax: true });
      }
      if (url.includes("/onboarding/fiscal-exoneration-campaigns")) {
        return jsonResponse([]);
      }
      return jsonResponse({});
    });

    render(
      <TestWrapper>
        <VatExonerationCampaignsCard />
      </TestWrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("vat-campaign-regime-warning")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("new-vat-campaign-btn")).not.toBeInTheDocument();
  });

  it("validates VET checkbox and submits create payload in Régimen General", async () => {
    const user = userEvent.setup();
    const campaigns = [
      {
        id: "camp-1",
        tenantId: "tenant-1",
        acuerdoMinisterial: "Acuerdo MHCP-INTUR-DGI 01-2027",
        startsAt: "2027-03-24T06:00:00.000Z",
        endsAt: "2027-03-29T06:00:00.000Z",
        vetEnrollmentConfirmed: true,
        isActive: true,
        createdByUserId: "user-1",
        createdAt: "2026-12-18T15:00:00.000Z",
        updatedAt: "2026-12-18T15:00:00.000Z",
      },
    ];

    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.includes("/onboarding/fiscal-setup")) {
        return jsonResponse({ regime: FiscalRegime.REGIMEN_GENERAL, pricesIncludeTax: true });
      }
      if (url.includes("/onboarding/fiscal-exoneration-campaigns") && method === "GET") {
        return jsonResponse(campaigns);
      }
      if (url.includes("/onboarding/fiscal-exoneration-campaigns") && method === "POST") {
        return jsonResponse(campaigns[0], 201);
      }
      if (url.includes("/onboarding/fiscal-exoneration-campaigns/camp-1") && method === "DELETE") {
        return jsonResponse({ ...campaigns[0], isActive: false });
      }
      return jsonResponse({});
    });

    render(
      <TestWrapper>
        <VatExonerationCampaignsCard />
      </TestWrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("new-vat-campaign-btn")).toBeInTheDocument();
      expect(screen.getByText("Acuerdo MHCP-INTUR-DGI 01-2027")).toBeInTheDocument();
      expect(screen.getByText(/2027-03-24 al 2027-03-28/)).toBeInTheDocument();
    });

    await user.click(screen.getByTestId("new-vat-campaign-btn"));
    await user.type(
      screen.getByLabelText(/Acuerdo Ministerial/i),
      "Acuerdo Fiestas Patrias 02-2027",
    );
    await user.type(screen.getByLabelText(/Fecha inicio/i), "2027-09-14");
    await user.type(screen.getByLabelText(/Fecha fin/i), "2027-09-15");

    // Submit without VET checkbox -> shows validation error
    await user.click(screen.getByTestId("save-vat-campaign-btn"));
    expect(screen.getByRole("alert")).toHaveTextContent(/VET/i);

    // Check VET confirmation and submit
    await user.click(screen.getByLabelText(/Ventanilla Electrónica Tributaria/i));
    await user.click(screen.getByTestId("save-vat-campaign-btn"));

    await waitFor(() => {
      const postCall = fetchSpy.mock.calls.find(
        ([u, init]) =>
          String(u).includes("/onboarding/fiscal-exoneration-campaigns") &&
          init?.method === "POST",
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(String(postCall?.[1]?.body)) as Record<string, unknown>;
      expect(body).toEqual({
        acuerdoMinisterial: "Acuerdo Fiestas Patrias 02-2027",
        startsAt: "2027-09-14",
        endsAt: "2027-09-15",
        vetEnrollmentConfirmed: true,
      });
    });

    // Deactivate existing campaign
    await user.click(screen.getByLabelText(/Desactivar Acuerdo MHCP-INTUR-DGI 01-2027/i));
    await waitFor(() => {
      const delCall = fetchSpy.mock.calls.find(
        ([u, init]) =>
          String(u).includes("/onboarding/fiscal-exoneration-campaigns/camp-1") &&
          init?.method === "DELETE",
      );
      expect(delCall).toBeDefined();
    });
  });
});
