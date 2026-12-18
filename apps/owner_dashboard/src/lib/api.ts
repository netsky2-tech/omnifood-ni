import { getApiBaseUrl } from "./api-base-url";
import { resolveTenantSlug } from "./auth";

const STORAGE_KEY_ACCESS = "oc_access_token";
const STORAGE_KEY_REFRESH = "oc_refresh_token";
const STORAGE_KEY_TENANT_SLUG = "oc_tenant_slug";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface ApiErrorInit {
  status: number;
  code?: unknown;
  responseBody?: Record<string, unknown> | null;
  requestId?: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly statusCode: number;
  readonly code?: unknown;
  readonly responseBody: Record<string, unknown> | null;
  readonly requestId: string | null;

  constructor(message: string, init: ApiErrorInit) {
    super(message);
    this.name = "ApiError";
    this.status = init.status;
    this.statusCode = init.status;
    this.code = init.code;
    this.responseBody = init.responseBody ?? null;
    this.requestId = init.requestId ?? null;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseJwtPayload(token: string): { sub?: unknown; exp?: unknown } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join(""),
    );
    const parsed = JSON.parse(jsonPayload) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as { sub?: unknown; exp?: unknown })
      : null;
  } catch {
    return null;
  }
}

function parseSubjectFromJwt(token: string): string | null {
  const parsed = parseJwtPayload(token);
  return typeof parsed?.sub === "string" && parsed.sub.trim().length > 0
    ? parsed.sub
    : null;
}

let accessToken: string | null = sessionStorage.getItem(STORAGE_KEY_ACCESS);
let refreshToken: string | null = sessionStorage.getItem(STORAGE_KEY_REFRESH);
let refreshPromise: Promise<string> | null = null;

type AuthExpiredListener = () => void | Promise<void>;
const authExpiredListeners = new Set<AuthExpiredListener>();
let authExpiredNotified = false;

export function resetAuthExpired(): void {
  authExpiredNotified = false;
}

export function onAuthExpired(listener: AuthExpiredListener): () => void {
  authExpiredListeners.add(listener);
  return () => {
    authExpiredListeners.delete(listener);
  };
}

export function notifyAuthExpired(): void {
  if (authExpiredNotified) {
    return;
  }
  authExpiredNotified = true;
  for (const listener of authExpiredListeners) {
    try {
      void listener();
    } catch {
      // ignore
    }
  }
}

export function setTokens(tokens: TokenPair, tenantSlug?: string | null): void {
  if (
    !tokens ||
    !isNonBlankString(tokens.accessToken) ||
    !isNonBlankString(tokens.refreshToken)
  ) {
    clearTokens();
    return;
  }
  const cleanAccess = tokens.accessToken.trim();
  const cleanRefresh = tokens.refreshToken.trim();
  accessToken = cleanAccess;
  refreshToken = cleanRefresh;
  sessionStorage.setItem(STORAGE_KEY_ACCESS, cleanAccess);
  sessionStorage.setItem(STORAGE_KEY_REFRESH, cleanRefresh);
  if (isNonBlankString(tenantSlug)) {
    sessionStorage.setItem(STORAGE_KEY_TENANT_SLUG, tenantSlug.trim());
  }
  // Reset only upon successfully establishing a verified valid session
  authExpiredNotified = false;
}

export function clearTokens(): void {
  accessToken = null;
  refreshToken = null;
  refreshPromise = null;
  sessionStorage.removeItem(STORAGE_KEY_ACCESS);
  sessionStorage.removeItem(STORAGE_KEY_REFRESH);
  sessionStorage.removeItem(STORAGE_KEY_TENANT_SLUG);
}

export function getAccessToken(): string | null {
  if (isNonBlankString(accessToken)) {
    return accessToken;
  }
  const storedAccess = sessionStorage.getItem(STORAGE_KEY_ACCESS);
  if (isNonBlankString(storedAccess)) {
    accessToken = storedAccess.trim();
    return accessToken;
  }
  return null;
}

export function hasStoredRefreshToken(): boolean {
  if (isNonBlankString(refreshToken)) {
    return true;
  }
  const storedRefresh = sessionStorage.getItem(STORAGE_KEY_REFRESH);
  if (isNonBlankString(storedRefresh)) {
    refreshToken = storedRefresh.trim();
    return true;
  }
  return false;
}

/**
 * Issue #1195: true when the stored access token is a JWT whose `exp` is still
 * in the future (30s skew). The boot initialization refreshes only when this
 * is false, so a still-valid session does not rotate the refresh token on
 * every full page boot (an aborted boot refresh could otherwise lose the
 * rotated token and 401 the next boot). Opaque/non-JWT test tokens are not
 * provably fresh and take the refresh path as before.
 */
export function hasFreshAccessToken(skewSeconds = 30): boolean {
  const token = getAccessToken();
  if (!isNonBlankString(token)) return false;
  const parsed = parseJwtPayload(token);
  const exp = parsed?.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return false;
  return exp * 1000 > Date.now() + skewSeconds * 1000;
}

async function performRefreshAccessToken(): Promise<string> {
  const currentRefresh = refreshToken || sessionStorage.getItem(STORAGE_KEY_REFRESH);
  if (!isNonBlankString(currentRefresh)) {
    clearTokens();
    throw new Error("No refresh token");
  }

  const currentAccess = accessToken || sessionStorage.getItem(STORAGE_KEY_ACCESS);
  const userId =
    (isNonBlankString(currentAccess) && parseSubjectFromJwt(currentAccess)) ||
    parseSubjectFromJwt(currentRefresh) ||
    "";

  // Derive tenantSlug: from sessionStorage or directly from window.location.hostname
  const hostSlug =
    typeof window !== "undefined" && window.location?.hostname
      ? resolveTenantSlug(window.location.hostname)
      : null;
  const storedSlug =
    typeof sessionStorage !== "undefined"
      ? sessionStorage.getItem(STORAGE_KEY_TENANT_SLUG)
      : null;
  const tenantSlug = hostSlug || (isNonBlankString(storedSlug) ? storedSlug.trim() : "");

  const payload: Record<string, string> = {
    refreshToken: currentRefresh.trim(),
    tenantSlug,
  };
  if (userId) {
    payload.userId = userId;
  }

  const response = await fetch(`${getApiBaseUrl()}/identity/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    clearTokens();
    throw new Error("Refresh failed");
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    clearTokens();
    throw new Error("Malformed refresh response");
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    clearTokens();
    throw new Error("Malformed refresh response");
  }

  const record = raw as Record<string, unknown>;
  const nextAccess =
    isNonBlankString(record.access_token)
      ? record.access_token.trim()
      : isNonBlankString(record.accessToken)
        ? record.accessToken.trim()
        : null;

  const nextRefresh =
    isNonBlankString(record.refresh_token)
      ? record.refresh_token.trim()
      : isNonBlankString(record.refreshToken)
        ? record.refreshToken.trim()
        : null;

  if (!nextAccess || !nextRefresh) {
    clearTokens();
    throw new Error("Malformed refresh response");
  }

  setTokens({ accessToken: nextAccess, refreshToken: nextRefresh });
  return nextAccess;
}

/**
 * Issue #1195: single-flight refresh shared by EVERY caller (boot
 * initialization and 401-driven retries alike). The backend rotates the
 * refresh token and revokes the old one on exchange, so two concurrent
 * refreshes with the same token make the loser 401 and clear the freshly
 * established session. Every caller now awaits the same in-flight promise.
 */
export async function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        return await performRefreshAccessToken();
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function requestTokenRefresh(): Promise<string> {
  try {
    return await refreshAccessToken();
  } catch (err) {
    clearTokens();
    notifyAuthExpired();
    throw err;
  }
}

async function getValidAccessToken(): Promise<string> {
  const token = getAccessToken();
  if (isNonBlankString(token)) return token;

  if (hasStoredRefreshToken()) {
    const refreshed = await requestTokenRefresh();
    if (isNonBlankString(refreshed)) {
      return refreshed;
    }
  }

  throw new Error("Not authenticated");
}

export interface ApiRequestInit extends Omit<RequestInit, "body"> {
  body?: unknown;
  auth?: boolean;
}

export async function apiFetch<T>(
  path: string,
  options: ApiRequestInit = {},
): Promise<T> {
  const { body, headers: customHeaders, auth = true, ...rest } = options;

  const token = auth ? await getValidAccessToken() : null;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token && isNonBlankString(token) ? { Authorization: `Bearer ${token}` } : {}),
    ...(customHeaders as Record<string, string>),
  };

  if (headers.Authorization && !headers.Authorization.replace(/^Bearer\s*/, "").trim()) {
    delete headers.Authorization;
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (auth && response.status === 401) {
    if (hasStoredRefreshToken()) {
      try {
        const newToken = await requestTokenRefresh();
        const retryHeaders: Record<string, string> = {
          "Content-Type": "application/json",
          ...(newToken && isNonBlankString(newToken) ? { Authorization: `Bearer ${newToken}` } : {}),
          ...(customHeaders as Record<string, string>),
        };

        if (retryHeaders.Authorization && !retryHeaders.Authorization.replace(/^Bearer\s*/, "").trim()) {
          delete retryHeaders.Authorization;
        }

        const retryResponse = await fetch(`${getApiBaseUrl()}${path}`, {
          ...rest,
          headers: retryHeaders,
          body: body ? JSON.stringify(body) : undefined,
        });

        if (!retryResponse.ok) {
          const errorBody = (await retryResponse.json().catch(() => null)) as Record<string, unknown> | null;
          const message =
            typeof errorBody?.message === "string" && errorBody.message.trim().length > 0
              ? errorBody.message
              : `API error: ${retryResponse.status}`;
          throw new ApiError(message, {
            status: retryResponse.status,
            code: errorBody?.code,
            responseBody: errorBody,
          });
        }

        if (retryResponse.status === 204) {
          return undefined as T;
        }

        return retryResponse.json() as Promise<T>;
      } catch (refreshErr) {
        clearTokens();
        notifyAuthExpired();
        if (refreshErr instanceof ApiError) {
          throw refreshErr;
        }
        throw new Error("Session expired");
      }
    } else {
      clearTokens();
      notifyAuthExpired();
      throw new ApiError("Session expired", { status: 401 });
    }
  }

  const requestId =
    response.headers?.get?.("x-request-id") ??
    response.headers?.get?.("x-correlation-id") ??
    null;

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const message =
      typeof errorBody?.message === "string" && errorBody.message.trim().length > 0
        ? errorBody.message
        : `API error: ${response.status}`;
    throw new ApiError(message, {
      status: response.status,
      code: errorBody?.code,
      responseBody: errorBody,
      requestId,
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export type ApiClientMethodOptions = Omit<ApiRequestInit, "method" | "body">;

export async function apiFetchBlob(path: string): Promise<Blob> {
  const token =
    accessToken ||
    (typeof sessionStorage !== "undefined"
      ? sessionStorage.getItem(STORAGE_KEY_ACCESS)
      : null);
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: "GET",
    headers: {
      ...(token && isNonBlankString(token)
        ? { Authorization: `Bearer ${token}` }
        : {}),
    },
  });
  if (!response.ok) {
    throw new Error(`Error al descargar archivo: ${response.statusText}`);
  }
  return response.blob();
}

export const api = {
  get: <T>(path: string, opts?: ApiClientMethodOptions) =>
    apiFetch<T>(path, { method: "GET", ...opts }),
  getBlob: (path: string) => apiFetchBlob(path),
  post: <T>(path: string, body?: unknown, opts?: ApiClientMethodOptions) =>
    apiFetch<T>(path, { method: "POST", body, ...opts }),
  put: <T>(path: string, body?: unknown, opts?: ApiClientMethodOptions) =>
    apiFetch<T>(path, { method: "PUT", body, ...opts }),
  patch: <T>(path: string, body?: unknown, opts?: ApiClientMethodOptions) =>
    apiFetch<T>(path, { method: "PATCH", body, ...opts }),
  delete: <T>(path: string, opts?: ApiClientMethodOptions) =>
    apiFetch<T>(path, { method: "DELETE", ...opts }),
};

export function isAuthenticated(): boolean {
  return isNonBlankString(accessToken) || isNonBlankString(sessionStorage.getItem(STORAGE_KEY_ACCESS));
}
