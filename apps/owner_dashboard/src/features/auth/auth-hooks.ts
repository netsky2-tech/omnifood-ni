import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  api,
  clearTokens,
  getRefreshToken,
  hasFreshAccessToken,
  hasStoredRefreshToken,
  refreshAccessToken,
  setTokens,
} from "@/lib/api";
import { useAuthStore } from "@/features/auth/auth-store";
import { useTenantContext } from "@/lib/tenant";
import { getDefaultRouteForRole } from "@/lib/rbac";
import type { LoginRequest, LoginResponse } from "@/types";

export function useLogin() {
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);
  const resolveFromLogin = useTenantContext((s) => s.resolveFromLogin);

  return useMutation({
    mutationFn: async (credentials: LoginRequest) => {
      const { password, ...rest } = credentials;
      const cleanEmail = credentials.email.trim().toLowerCase();
      const cleanTenantSlug = rest.tenantSlug?.trim();
      const raw = await api.post<{
        access_token: string;
        refresh_token: string;
        user: LoginResponse["user"];
        tenant?: LoginResponse["tenant"];
      }>(
        "/identity/login",
        { ...rest, email: cleanEmail, pass: password, tenantSlug: cleanTenantSlug },
        { auth: false },
      );
      const rawTenantId =
        raw.user.tenantId ??
        (raw.user as { tenant_id?: string }).tenant_id ??
        "";
      const resolvedTenant: LoginResponse["tenant"] = raw.tenant ?? {
        id: rawTenantId,
        name: cleanTenantSlug ?? "",
        slug: cleanTenantSlug ?? "",
        ruc: "",
        active: true,
      };
      const response: LoginResponse = {
        accessToken: raw.access_token,
        refreshToken: raw.refresh_token,
        user: raw.user,
        tenant: resolvedTenant,
      };
      setTokens(
        {
          accessToken: response.accessToken,
          refreshToken: response.refreshToken,
        },
        cleanTenantSlug || response.tenant.slug,
      );
      login(response.user, response.tenant);
      resolveFromLogin(response.tenant);
      return response;
    },
    onSuccess: (data) => {
      navigate(getDefaultRouteForRole(data.user.role));
    },
  });
}

export function useLogout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const logout = useAuthStore((s) => s.logout);
  const clearTenant = useTenantContext((s) => s.clear);

  return async () => {
    const currentRefresh = getRefreshToken();
    try {
      await api.post("/identity/logout", {
        refreshToken: currentRefresh ?? undefined,
      });
    } catch {
      // Best-effort server revocation: offline logout still clears local state.
    }
    clearTokens();
    logout();
    clearTenant();
    await queryClient.cancelQueries();
    queryClient.clear();
    navigate("/login");
  };
}

export function useAuthInitialization() {
  const { initialize, logout, hydrated } = useAuthStore();
  const resolveFromLogin = useTenantContext((s) => s.resolveFromLogin);

  return useQuery({
    queryKey: ["auth", "initialize"],
    queryFn: async () => {
      if (!hasStoredRefreshToken()) {
        logout();
        return null;
      }

      try {
        // Issue #1195: skip the boot refresh while the stored access token is
        // still valid — rotating on every boot raced the refresh-token
        // revocation and dropped the session to /login. An expired/opaque
        // token still refreshes here; a 401 on /identity/me refreshes through
        // the single-flight 401 path anyway.
        if (!hasFreshAccessToken()) {
          await refreshAccessToken();
        }
        const response = await api.get<{
          user: NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
          tenant: NonNullable<ReturnType<typeof useAuthStore.getState>["tenant"]>;
        }>("/identity/me");

        if (response.user && response.tenant) {
          initialize(response.user, response.tenant);
          resolveFromLogin(response.tenant);
          return response;
        }

        logout();
        return null;
      } catch {
        logout();
        return null;
      }
    },
    retry: false,
    staleTime: 5 * 60 * 1000,
    enabled: !hydrated && !useAuthStore.getState().isAuthenticated,
  });
}

export function useTenants() {
  return useQuery({
    queryKey: ["tenants"],
    queryFn: () => api.get<{ id: string; name: string; slug: string }[]>("/tenant"),
    staleTime: 30 * 60 * 1000,
  });
}

export function useInvalidateAuth() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["auth"] });
}
