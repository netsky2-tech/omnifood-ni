import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FiscalPage } from "@/features/fiscal/fiscal-page";
import * as fiscalApi from "@/features/fiscal/fiscal-api";

vi.mock("@/features/fiscal/use-fiscal-reports", () => ({
  useMonthlyFiscalSummary: () => ({ data: undefined, isLoading: false, isError: false }),
  useVoidedInvoices: () => ({ data: undefined, isLoading: false, isError: false }),
  useSequenceAudit: () => ({ data: undefined, isLoading: false, isError: false }),
  useSalesBookExport: () => ({ data: { totalRecords: 0, records: [] }, isLoading: false }),
  useZReportsExport: () => ({ data: { totalRecords: 0, records: [] }, isLoading: false }),
}));

describe("FiscalPage — VET Exoneration Report Export (#1042)", () => {
  beforeEach(() => {
    vi.spyOn(fiscalApi, "downloadVetExonerationReport").mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders VET exoneration export card on Exportaciones tab and triggers CSV/XLSX downloads", async () => {
    const user = userEvent.setup();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <MemoryRouter initialEntries={["/fiscal?tab=exports"]}>
        <QueryClientProvider client={client}>
          <FiscalPage />
        </QueryClientProvider>
      </MemoryRouter>,
    );

    const card = await screen.findByTestId("vet-exoneration-export-card");
    expect(card).toBeInTheDocument();
    expect(card).toHaveTextContent("Reporte VET — Exoneración Temporal de IVA");

    const csvBtn = screen.getByRole("button", { name: /VET.*CSV/i });
    const xlsxBtn = screen.getByRole("button", { name: /VET.*Excel/i });

    await user.click(csvBtn);
    await waitFor(() => {
      expect(fiscalApi.downloadVetExonerationReport).toHaveBeenCalledWith(
        expect.objectContaining({
          format: "csv",
          startDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          endDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      );
    });

    await user.click(xlsxBtn);
    await waitFor(() => {
      expect(fiscalApi.downloadVetExonerationReport).toHaveBeenCalledWith(
        expect.objectContaining({
          format: "xlsx",
          startDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          endDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        }),
      );
    });
  });
});
