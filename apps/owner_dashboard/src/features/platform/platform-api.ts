import { ApiError } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/api-base-url";
import type {
  CreatePlatformTenantPayload,
  CreatePlatformTenantResponse,
  HardwareOwnershipMode,
  LicenseStatus,
  PlanCode,
  PlatformAdminProfile,
  PlatformAuthSession,
  PlatformCatalog,
  PlatformEntitlementHistoryItem,
  PlatformEntitlementSnapshot,
  PlatformGeneratedLinkingCode,
  PlatformLicenseEventItem,
  PlatformLinkingCodeItem,
  PlatformOfflineLicenseSummary,
  PlatformPlanPreview,
  PlatformSlugAvailability,
  PlatformSubscriptionPreviewResponse,
  PlatformTenantDetail,
  PlatformTenantListResponse,
  PlatformTenantStatusResponse,
  PlatformTerminalCustodyItem,
  SubscriptionStatus,
  SupportTier,
} from "./platform-types";

const PLATFORM_ACCESS_KEY = "oc_platform_access_token";
const PLATFORM_REFRESH_KEY = "oc_platform_refresh_token";

let refreshPromise: Promise<string | null> | null = null;
const authExpiredListeners = new Set<() => void>();

export function onPlatformAuthExpired(cb: () => void): () => void {
  authExpiredListeners.add(cb);
  return () => authExpiredListeners.delete(cb);
}

function notifyPlatformAuthExpired() {
  for (const cb of authExpiredListeners) {
    cb();
  }
}

export function getPlatformAccessToken(): string | null {
  return sessionStorage.getItem(PLATFORM_ACCESS_KEY);
}

export function getPlatformRefreshToken(): string | null {
  return sessionStorage.getItem(PLATFORM_REFRESH_KEY);
}

export function hasPlatformRefreshToken(): boolean {
  const token = getPlatformRefreshToken();
  return typeof token === "string" && token.trim().length > 0;
}

export function setPlatformTokens(accessToken: string, refreshToken: string) {
  sessionStorage.setItem(PLATFORM_ACCESS_KEY, accessToken);
  sessionStorage.setItem(PLATFORM_REFRESH_KEY, refreshToken);
}

export function clearPlatformTokens() {
  sessionStorage.removeItem(PLATFORM_ACCESS_KEY);
  sessionStorage.removeItem(PLATFORM_REFRESH_KEY);
}

async function refreshPlatformAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  const refreshToken = getPlatformRefreshToken();
  if (!refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/platform/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        clearPlatformTokens();
        return null;
      }
      const data = (await res.json()) as PlatformAuthSession;
      setPlatformTokens(data.access_token, data.refresh_token);
      return data.access_token;
    } catch {
      clearPlatformTokens();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  const msg =
    (typeof body?.message === "string" ? body.message : null) ??
    (Array.isArray(body?.message) ? body.message.join(". ") : null) ??
    `Error HTTP ${res.status}`;
  return new ApiError(msg, {
    status: res.status,
    code: body?.code,
    responseBody: body,
  });
}

async function platformFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (!headers.has("Content-Type") && !(rest.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  if (auth) {
    const token = getPlatformAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const url = `${getApiBaseUrl()}${path}`;
  let res = await fetch(url, { ...rest, headers });

  if (res.status === 401 && auth) {
    const nextToken = await refreshPlatformAccessToken();
    if (nextToken) {
      headers.set("Authorization", `Bearer ${nextToken}`);
      res = await fetch(url, { ...rest, headers });
    } else {
      notifyPlatformAuthExpired();
      throw await parseError(res);
    }
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  return (await res.json()) as T;
}

export async function platformLogin(
  email: string,
  password: string,
): Promise<PlatformAuthSession> {
  const data = await platformFetch<PlatformAuthSession>("/platform/auth/login", {
    method: "POST",
    auth: false,
    body: JSON.stringify({ email, password }),
  });
  setPlatformTokens(data.access_token, data.refresh_token);
  return data;
}

export async function platformRefreshSession(): Promise<string | null> {
  return refreshPlatformAccessToken();
}

export async function platformLogout(): Promise<void> {
  try {
    await platformFetch<{ ok: true }>("/platform/auth/logout", {
      method: "POST",
    });
  } finally {
    clearPlatformTokens();
  }
}

export function fetchPlatformMe(): Promise<PlatformAdminProfile> {
  return platformFetch<PlatformAdminProfile>("/platform/auth/me");
}

export function fetchPlatformCatalog(): Promise<PlatformCatalog> {
  return platformFetch<PlatformCatalog>("/platform/catalog");
}

export function previewPlatformPlan(payload: {
  plan_code: PlanCode;
  status?: SubscriptionStatus;
  support_tier?: SupportTier;
  add_ons?: string[];
}): Promise<PlatformPlanPreview> {
  return platformFetch<PlatformPlanPreview>("/platform/tenants/preview", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createPlatformTenant(
  payload: CreatePlatformTenantPayload,
): Promise<CreatePlatformTenantResponse> {
  return platformFetch<CreatePlatformTenantResponse>("/platform/tenants", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchPlatformTenants(params: {
  search?: string;
  plan?: PlanCode;
  status?: string;
  quota_alert?: "true" | "false";
  limit?: number;
  offset?: number;
}): Promise<PlatformTenantListResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.plan) qs.set("plan", params.plan);
  if (params.status) qs.set("status", params.status);
  if (params.quota_alert) qs.set("quota_alert", params.quota_alert);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  const queryString = qs.toString();
  return platformFetch<PlatformTenantListResponse>(
    `/platform/tenants${queryString ? `?${queryString}` : ""}`,
  );
}

export function fetchPlatformTenantDetail(
  tenantId: string,
): Promise<PlatformTenantDetail> {
  return platformFetch<PlatformTenantDetail>(`/platform/tenants/${tenantId}`);
}

export function previewPlatformSubscription(
  tenantId: string,
  payload: {
    plan_code: PlanCode;
    status?: SubscriptionStatus;
    support_tier?: SupportTier;
    add_ons?: string[];
  },
): Promise<PlatformSubscriptionPreviewResponse> {
  return platformFetch<PlatformSubscriptionPreviewResponse>(
    `/platform/tenants/${tenantId}/subscription/preview`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function changePlatformSubscription(
  tenantId: string,
  payload: {
    plan_code: PlanCode;
    status?: SubscriptionStatus;
    support_tier?: SupportTier;
    add_ons?: string[];
    reason: string;
  },
): Promise<{
  subscription: Record<string, unknown>;
  snapshot: PlatformEntitlementSnapshot;
}> {
  return platformFetch(`/platform/tenants/${tenantId}/subscription`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function grantPlatformOverride(
  tenantId: string,
  payload: {
    capability_key: string;
    value_json: Record<string, unknown>;
    expires_at: string;
    reason: string;
  },
): Promise<{
  override: Record<string, unknown>;
  snapshot: PlatformEntitlementSnapshot;
}> {
  return platformFetch(`/platform/tenants/${tenantId}/overrides`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function revokePlatformOverride(
  tenantId: string,
  overrideId: string,
  reason: string,
): Promise<{
  revoked: Record<string, unknown>;
  snapshot: PlatformEntitlementSnapshot;
}> {
  return platformFetch(
    `/platform/tenants/${tenantId}/overrides/${overrideId}/revoke`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export function fetchPlatformEntitlementHistory(
  tenantId: string,
  params: {
    change_type?: "plan" | "override";
    actor?: string;
    limit?: number;
  } = {},
): Promise<{ items: PlatformEntitlementHistoryItem[] }> {
  const qs = new URLSearchParams();
  if (params.change_type) qs.set("change_type", params.change_type);
  if (params.actor?.trim()) qs.set("actor", params.actor.trim());
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  const queryString = qs.toString();
  return platformFetch<{ items: PlatformEntitlementHistoryItem[] }>(
    `/platform/tenants/${tenantId}/entitlement-history${queryString ? `?${queryString}` : ""}`,
  );
}

export function updatePlatformTenantLicense(
  tenantId: string,
  payload: {
    license_status: LicenseStatus;
    reason: string;
    grace_days?: number;
    grace_override_until?: string | null;
  },
): Promise<PlatformOfflineLicenseSummary> {
  return platformFetch<PlatformOfflineLicenseSummary>(
    `/platform/tenants/${tenantId}/license`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function fetchPlatformTenantLicenseHistory(
  tenantId: string,
): Promise<{ items: PlatformLicenseEventItem[] }> {
  return platformFetch<{ items: PlatformLicenseEventItem[] }>(
    `/platform/tenants/${tenantId}/license/history`,
  );
}

export function fetchPlatformTenantTerminals(
  tenantId: string,
): Promise<{ items: PlatformTerminalCustodyItem[] }> {
  return platformFetch<{ items: PlatformTerminalCustodyItem[] }>(
    `/platform/tenants/${tenantId}/terminals`,
  );
}

export function upsertPlatformTerminalCustody(
  tenantId: string,
  terminalId: string,
  payload: {
    ownership_mode: HardwareOwnershipMode;
    reason: string;
    serial_number?: string | null;
    hardware_model?: string | null;
    financing_balance_nio?: number | null;
    notes?: string | null;
  },
): Promise<PlatformTerminalCustodyItem> {
  return platformFetch<PlatformTerminalCustodyItem>(
    `/platform/tenants/${tenantId}/terminals/${encodeURIComponent(terminalId)}/custody`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function checkPlatformSlugAvailability(
  slug: string,
): Promise<PlatformSlugAvailability> {
  const qs = new URLSearchParams({ slug });
  return platformFetch<PlatformSlugAvailability>(
    `/platform/tenants/slug-availability?${qs.toString()}`,
  );
}

export function updatePlatformTenantStatus(
  tenantId: string,
  payload: { is_active: boolean; reason: string },
): Promise<PlatformTenantStatusResponse> {
  return platformFetch<PlatformTenantStatusResponse>(
    `/platform/tenants/${tenantId}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function generatePlatformLinkingCode(
  tenantId: string,
  payload: { expiry_minutes?: number; replaces_terminal_id?: string },
): Promise<PlatformGeneratedLinkingCode> {
  return platformFetch<PlatformGeneratedLinkingCode>(
    `/platform/tenants/${tenantId}/linking-codes`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function fetchPlatformTenantLinkingCodes(
  tenantId: string,
): Promise<{ items: PlatformLinkingCodeItem[] }> {
  return platformFetch<{ items: PlatformLinkingCodeItem[] }>(
    `/platform/tenants/${tenantId}/linking-codes`,
  );
}
