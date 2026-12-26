import { render, screen, waitFor, renderHook, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "@/features/auth/login-page";
import { ProtectedRoute } from "@/app/protected-route";
import { AuthGate } from "@/app/auth-gate";
import { useLogin, useLogout, useAuthInitialization } from "@/features/auth/auth-hooks";
import { useAuthStore } from "@/features/auth/auth-store";
import { useTenantContext } from "@/lib/tenant";
import * as apiModule from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    api: {
      post: vi.fn(),
      get: vi.fn(),
    },
    ApiError: actual.ApiError,
    isApiError: actual.isApiError,
    clearTokens: vi.fn(),
    getRefreshToken: vi.fn(() => "mock-refresh-token"),
    hasFreshAccessToken: vi.fn(),
    hasStoredRefreshToken: vi.fn(),
    refreshAccessToken: vi.fn(),
    setTokens: vi.fn(),
  };
});

function TestWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return (
    <MemoryRouter>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
}

const originalLocation = window.location;

// LoginPage derives the tenant slug from the host only; a subdomain host is
// required for the credentials form to render.
function setHostname(hostname: string) {
  Object.defineProperty(window, "location", {
    writable: true,
    value: { hostname },
  });
}

function restoreLocation() {
  Object.defineProperty(window, "location", {
    writable: true,
    value: originalLocation,
  });
}

describe("W1 — LoginPage", () => {
  beforeEach(() => {
    setHostname("soho.localhost");
    vi.clearAllMocks();
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: false,
    });
    useTenantContext.setState({ tenant: null, resolvedFrom: null });
  });

  afterEach(() => {
    restoreLocation();
  });

  it("renders form fields", () => {
    render(<LoginPage />, { wrapper: TestWrapper });
    expect(screen.getByLabelText(/correo electrónico/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^contraseña$/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/negocio/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /iniciar sesión/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /mostrar contraseña/i })).toBeInTheDocument();
  });

  it("toggles password visibility when clicking eye button", async () => {
    const user = userEvent.setup();
    render(<LoginPage />, { wrapper: TestWrapper });

    const passwordInput = screen.getByLabelText(/^contraseña$/i);
    expect(passwordInput).toHaveAttribute("type", "password");

    const toggleButton = screen.getByRole("button", { name: /mostrar contraseña/i });
    await user.click(toggleButton);

    expect(passwordInput).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: /ocultar contraseña/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /ocultar contraseña/i }));
    expect(passwordInput).toHaveAttribute("type", "password");
  });

  it("renders heading and branding", () => {
    render(<LoginPage />, { wrapper: TestWrapper });
    expect(screen.getByText("NHILOS POS")).toBeInTheDocument();
    expect(screen.getByText("Panel de administración")).toBeInTheDocument();
  });

  it("shows validation error for invalid email", async () => {
    const user = userEvent.setup();
    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "not-an-email");
    await user.type(screen.getByLabelText(/^contraseña$/i), "1234567");
    fireEvent.submit(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText("Correo inválido")).toBeInTheDocument();
    });
  });

  it("shows validation error for short password", async () => {
    const user = userEvent.setup();
    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "test@test.com");
    await user.type(screen.getByLabelText(/^contraseña$/i), "123");
    fireEvent.submit(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText("Mínimo 6 caracteres")).toBeInTheDocument();
    });
  });

  it("does not submit with empty fields", async () => {
    render(<LoginPage />, { wrapper: TestWrapper });

    fireEvent.submit(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText("Correo inválido")).toBeInTheDocument();
    });
    expect(vi.mocked(apiModule.api.post)).not.toHaveBeenCalled();
  });

  it("pins noValidate on the login form so zod/RHF stays the only guard", () => {
    // (a) — the form element carries noValidate, so the browser's native
    // constraint validation can never replace the Spanish inline errors.
    // (b) — the app-owned guard refusing a rejected submit — is already
    // pinned by "shows validation error for invalid email" and
    // "does not submit with empty fields" (api.post never called).
    const { container } = render(<LoginPage />, { wrapper: TestWrapper });
    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    expect(form).toHaveAttribute("noValidate");
  });
});

describe("W1 — LoginPage error states", () => {
  beforeEach(() => {
    setHostname("soho.localhost");
    vi.clearAllMocks();
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: false,
    });
    useTenantContext.setState({ tenant: null, resolvedFrom: null });
  });

  afterEach(() => {
    restoreLocation();
  });

  it("shows credential error on 401 login failure", async () => {
    const user = userEvent.setup();
    vi.mocked(apiModule.api.post).mockRejectedValue(
      new apiModule.ApiError("Credenciales inválidas", { status: 401 }),
    );

    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "test@test.com");
    await user.type(screen.getByLabelText(/^contraseña$/i), "123456");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText("Credenciales incorrectas. Intente de nuevo.")).toBeInTheDocument();
    });
  });

  it("shows rate-limit message on 429 login failure", async () => {
    const user = userEvent.setup();
    vi.mocked(apiModule.api.post).mockRejectedValue(
      new apiModule.ApiError("Too Many Requests", { status: 429 }),
    );

    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "test@test.com");
    await user.type(screen.getByLabelText(/^contraseña$/i), "123456");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Demasiados intentos de inicio de sesión. Esperá un minuto e intentá de nuevo."),
      ).toBeInTheDocument();
    });
  });

  it("shows server connection error on 500 or network failure", async () => {
    const user = userEvent.setup();
    vi.mocked(apiModule.api.post).mockRejectedValue(
      new apiModule.ApiError("Internal Server Error", { status: 500 }),
    );

    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "test@test.com");
    await user.type(screen.getByLabelText(/^contraseña$/i), "123456");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(
        screen.getByText("No se pudo conectar con el servidor. Verificá tu conexión e intentá de nuevo."),
      ).toBeInTheDocument();
    });
  });

  it("shows session expired error", async () => {
    const user = userEvent.setup();
    vi.mocked(apiModule.api.post).mockRejectedValue(new Error("Session expired"));

    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "test@test.com");
    await user.type(screen.getByLabelText(/^contraseña$/i), "123456");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText("Sesión expirada. Iniciá sesión nuevamente.")).toBeInTheDocument();
    });
  });
});

describe("W1 — LoginPage loading state", () => {
  beforeEach(() => {
    setHostname("soho.localhost");
    vi.clearAllMocks();
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: false,
    });
    useTenantContext.setState({ tenant: null, resolvedFrom: null });
  });

  afterEach(() => {
    restoreLocation();
  });

  it("shows loading text and disables button during submission", async () => {
    const user = userEvent.setup();
    let resolvePost!: (value: unknown) => void;
    vi.mocked(apiModule.api.post).mockImplementation(
      () => new Promise((resolve) => { resolvePost = resolve; }),
    );

    render(<LoginPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText(/correo electrónico/i), "test@test.com");
    await user.type(screen.getByLabelText(/^contraseña$/i), "123456");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(screen.getByText("Ingresando...")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /ingresando/i })).toBeDisabled();

    resolvePost({
      accessToken: "at", refreshToken: "rt",
      user: { id: "1", email: "test@test.com", name: "Test", role: "OWNER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "Test", slug: "test", ruc: "0010010010001", active: true },
    });
  });
});

describe("W1 — ProtectedRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to /login when not authenticated", () => {
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: true,
    });

    render(
      <MemoryRouter initialEntries={["/protected"]}>
        <ProtectedRoute>
          <div>Secret content</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );

    expect(screen.queryByText("Secret content")).not.toBeInTheDocument();
  });

  it("renders children when authenticated without required roles", () => {
    useAuthStore.setState({
      user: { id: "1", email: "a@b.com", name: "A", role: "OWNER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
      isAuthenticated: true,
      hydrated: true,
    });

    render(
      <MemoryRouter>
        <ProtectedRoute>
          <div>Secret content</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );

    expect(screen.getByText("Secret content")).toBeInTheDocument();
  });

  it("renders children when role matches required roles", () => {
    useAuthStore.setState({
      user: { id: "1", email: "a@b.com", name: "A", role: "OWNER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
      isAuthenticated: true,
      hydrated: true,
    });

    render(
      <MemoryRouter>
        <ProtectedRoute requiredRoles={["OWNER", "MANAGER"]}>
          <div>Admin content</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );

    expect(screen.getByText("Admin content")).toBeInTheDocument();
  });

  it("redirects to / when role does not match", () => {
    useAuthStore.setState({
      user: { id: "1", email: "a@b.com", name: "A", role: "CASHIER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
      isAuthenticated: true,
      hydrated: true,
    });

    render(
      <MemoryRouter initialEntries={["/users"]}>
        <ProtectedRoute requiredRoles={["OWNER"]}>
          <div>Admin content</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );

    expect(screen.queryByText("Admin content")).not.toBeInTheDocument();
  });
});

describe("W1 — AuthGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows loading spinner while auth is initializing", async () => {
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: false,
    });

    vi.mocked(apiModule.hasStoredRefreshToken).mockReturnValue(true);
    vi.mocked(apiModule.refreshAccessToken).mockImplementation(
      () => new Promise(() => {}),
    );

    render(
      <TestWrapper>
        <AuthGate>
          <div>App content</div>
        </AuthGate>
      </TestWrapper>,
    );

    await waitFor(() => {
      expect(screen.getByText("Cargando...")).toBeInTheDocument();
    });
    expect(screen.queryByText("App content")).not.toBeInTheDocument();
  });

  it("renders children when hydrated", () => {
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: true,
    });

    render(
      <TestWrapper>
        <AuthGate>
          <div>App content</div>
        </AuthGate>
      </TestWrapper>,
    );

    expect(screen.getByText("App content")).toBeInTheDocument();
    expect(screen.queryByText("Cargando...")).not.toBeInTheDocument();
  });
});

describe("W1 — useLogin hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: false,
    });
    useTenantContext.setState({ tenant: null, resolvedFrom: null });
  });

  it("calls api.post with credentials and sets tokens on success", async () => {
    const mockResponse = {
      access_token: "new-at",
      refresh_token: "new-rt",
      user: { id: "u1", email: "a@b.com", name: "A", role: "OWNER" as const, tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
    };
    vi.mocked(apiModule.api.post).mockResolvedValue(mockResponse);

    const { result } = renderHook(() => useLogin(), { wrapper: TestWrapper });

    await act(async () => {
      await result.current.mutateAsync({ email: "a@b.com", password: "123456" });
    });

    expect(vi.mocked(apiModule.api.post)).toHaveBeenCalledWith(
      "/identity/login",
      {
        email: "a@b.com",
        pass: "123456",
      },
      { auth: false },
    );
    expect(vi.mocked(apiModule.setTokens)).toHaveBeenCalledWith(
      {
        accessToken: "new-at",
        refreshToken: "new-rt",
      },
      "t",
    );
  });
});

describe("W1 — useLogout hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: { id: "u1", email: "a@b.com", name: "A", role: "OWNER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
      isAuthenticated: true,
      hydrated: true,
    });
    useTenantContext.setState({ tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true }, resolvedFrom: "login" });
  });

  it("revokes session on server, clears tokens, and resets auth state", async () => {
    vi.mocked(apiModule.api.post).mockResolvedValue(undefined);
    const { result } = renderHook(() => useLogout(), { wrapper: TestWrapper });

    await act(async () => {
      await result.current();
    });

    expect(vi.mocked(apiModule.api.post)).toHaveBeenCalledWith("/identity/logout", {
      refreshToken: "mock-refresh-token",
    });
    expect(vi.mocked(apiModule.clearTokens)).toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useTenantContext.getState().tenant).toBeNull();
  });
});

describe("W1 — useAuthInitialization hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: opaque/expired access token -> the boot refresh path runs.
    vi.mocked(apiModule.hasFreshAccessToken).mockReturnValue(false);
    useAuthStore.setState({
      user: null, tenant: null, isAuthenticated: false, hydrated: false,
    });
    useTenantContext.setState({ tenant: null, resolvedFrom: null });
  });

  it("returns null and logs out when no refresh token stored", async () => {
    vi.mocked(apiModule.hasStoredRefreshToken).mockReturnValue(false);

    const { result } = renderHook(() => useAuthInitialization(), { wrapper: TestWrapper });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
  });

  it("refreshes token and fetches user on valid refresh token", async () => {
    vi.mocked(apiModule.hasStoredRefreshToken).mockReturnValue(true);
    vi.mocked(apiModule.refreshAccessToken).mockResolvedValue("refreshed-at");
    vi.mocked(apiModule.api.get).mockResolvedValue({
      user: { id: "u1", email: "a@b.com", name: "A", role: "OWNER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
    });

    const { result } = renderHook(() => useAuthInitialization(), { wrapper: TestWrapper });

    await waitFor(() => {
      expect(result.current.data).toBeTruthy();
    });
    expect(vi.mocked(apiModule.refreshAccessToken)).toHaveBeenCalled();
    expect(vi.mocked(apiModule.api.get)).toHaveBeenCalledWith("/identity/me");
  });

  it("skips the boot refresh when the stored access token is still fresh (#1195)", async () => {
    vi.mocked(apiModule.hasStoredRefreshToken).mockReturnValue(true);
    vi.mocked(apiModule.hasFreshAccessToken).mockReturnValue(true);
    vi.mocked(apiModule.api.get).mockResolvedValue({
      user: { id: "u1", email: "a@b.com", name: "A", role: "OWNER", tenantId: "t1", active: true },
      tenant: { id: "t1", name: "T", slug: "t", ruc: "001", active: true },
    });

    const { result } = renderHook(() => useAuthInitialization(), { wrapper: TestWrapper });

    await waitFor(() => {
      expect(result.current.data).toBeTruthy();
    });
    expect(vi.mocked(apiModule.refreshAccessToken)).not.toHaveBeenCalled();
    expect(vi.mocked(apiModule.api.get)).toHaveBeenCalledWith("/identity/me");
  });

  it("logs out when refresh fails", async () => {
    vi.mocked(apiModule.hasStoredRefreshToken).mockReturnValue(true);
    vi.mocked(apiModule.refreshAccessToken).mockRejectedValue(new Error("Refresh failed"));

    const { result } = renderHook(() => useAuthInitialization(), { wrapper: TestWrapper });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
  });

  it("does not run when already hydrated", () => {
    useAuthStore.setState({ hydrated: true });
    vi.mocked(apiModule.hasStoredRefreshToken).mockReturnValue(true);

    const { result } = renderHook(() => useAuthInitialization(), { wrapper: TestWrapper });

    expect(result.current.fetchStatus).toBe("idle");
    expect(vi.mocked(apiModule.refreshAccessToken)).not.toHaveBeenCalled();
  });
});
