import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CountSessionsTab } from "@/features/inventory/count-sessions-tab";
import { useCountSessions } from "@/features/inventory/use-inventory-reports";
import { downloadCountSessionPrintablePdf } from "@/features/inventory/inventory-api";
import type { CountSessionSummary } from "@/features/inventory/types";

const toastMock = vi.fn();

vi.mock("@/features/inventory/use-inventory-reports", () => ({
  useCountSessions: vi.fn(),
  useCreateManualCountSession: vi.fn(() => ({
    mutateAsync: vi.fn(),
    isPending: false,
  })),
}));

vi.mock("@/features/recipes/use-recipes", () => ({
  useInsumos: vi.fn(() => ({ data: [], isLoading: false })),
}));

vi.mock("@/features/inventory/inventory-api", () => ({
  downloadCountSessionPrintablePdf: vi.fn(),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: (...args: unknown[]) => toastMock(...args) }),
}));

const SAMPLE_SESSIONS: CountSessionSummary[] = [
  {
    id: "CS-2026-001",
    warehouseId: "wh-1",
    warehouseName: "Bodega Central",
    status: "POSTED",
    notes: "Cierre mensual octubre",
    cutoffAt: "2026-10-31T18:00:00.000Z",
    postedAt: "2026-10-31T19:00:00.000Z",
    createdAt: "2026-10-31T18:05:00.000Z",
    entryCount: 18,
    lineCount: 15,
    disputedCount: 2,
  },
  {
    id: "CS-2026-002",
    warehouseId: "wh-2",
    warehouseName: "Barra Café",
    status: "DRAFT",
    notes: null,
    cutoffAt: "2026-11-01T14:00:00.000Z",
    postedAt: null,
    createdAt: "2026-11-01T14:05:00.000Z",
    entryCount: 7,
    lineCount: 7,
    disputedCount: 0,
  },
];

describe("CountSessionsTab (R-05 printable PDF)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders loading state", () => {
    vi.mocked(useCountSessions).mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCountSessions>);

    render(<CountSessionsTab />);
    expect(
      screen.getByText("Cargando sesiones de conteo físico..."),
    ).toBeInTheDocument();
  });

  it("renders error state with retry button", async () => {
    const refetch = vi.fn();
    const user = userEvent.setup();
    vi.mocked(useCountSessions).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error("Network down"),
      refetch,
    } as unknown as ReturnType<typeof useCountSessions>);

    render(<CountSessionsTab />);
    expect(
      screen.getByText("Error al cargar conteos físicos"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders empty state when no sessions exist", () => {
    vi.mocked(useCountSessions).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCountSessions>);

    render(<CountSessionsTab />);
    expect(
      screen.getByText("Sin conteos físicos en este período"),
    ).toBeInTheDocument();
  });

  it("renders count sessions and triggers R-05 PDF download", async () => {
    const user = userEvent.setup();
    vi.mocked(useCountSessions).mockReturnValue({
      data: SAMPLE_SESSIONS,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCountSessions>);
    vi.mocked(downloadCountSessionPrintablePdf).mockResolvedValue(undefined);

    render(<CountSessionsTab startDate="2026-10-01" endDate="2026-11-30" />);

    expect(screen.getByText("Bodega Central")).toBeInTheDocument();
    expect(screen.getByText("Barra Café")).toBeInTheDocument();
    expect(screen.getByText("Aplicado")).toBeInTheDocument();
    expect(screen.getByText("Borrador")).toBeInTheDocument();
    expect(screen.getByText("2 en disputa")).toBeInTheDocument();

    const downloadBtn = screen.getByRole("button", {
      name: "Descargar PDF imprimible del conteo CS-2026-001",
    });
    await user.click(downloadBtn);

    await waitFor(() => {
      expect(downloadCountSessionPrintablePdf).toHaveBeenCalledWith(
        "CS-2026-001",
      );
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success" }),
      );
    });
  });

  it("shows destructive toast when printable PDF download fails", async () => {
    const user = userEvent.setup();
    vi.mocked(useCountSessions).mockReturnValue({
      data: SAMPLE_SESSIONS,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCountSessions>);
    vi.mocked(downloadCountSessionPrintablePdf).mockRejectedValue(
      new Error("Sesión no encontrada"),
    );

    render(<CountSessionsTab />);
    await user.click(
      screen.getByRole("button", {
        name: "Descargar PDF imprimible del conteo CS-2026-002",
      }),
    );

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "Error al descargar PDF",
          description: "Sesión no encontrada",
        }),
      );
    });
  });
});
