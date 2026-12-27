import { getApiBaseUrl } from "./api-base-url";
import { resolveTenantSlug } from "./auth";

const STORAGE_KEY_ACCESS = "oc_access_token";
const STORAGE_KEY_REFRESH = "oc_refresh_token";
const STORAGE_KEY_TENANT_SLUG = "oc_tenant_slug";
const AUTH_REFRESH_LOCK_NAME = "nhilos_auth_refresh";
const AUTH_SYNC_CHANNEL_NAME = "nhilos_auth_sync";

type AuthSyncMessage = { type: "TOKENS_UPDATED" } | { type: "LOGOUT" };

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

class AuthRefreshFatalError extends Error {
  readonly isFatalAuthError = true;

  constructor(message: string) {
    super(message);
    this.name = "AuthRefreshFatalError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function isFatalAuthError(error: unknown): error is AuthRefreshFatalError {
  return (
    error instanceof AuthRefreshFatalError ||
    (typeof error === "object" &&
      error !== null &&
      "isFatalAuthError" in error &&
      (error as { isFatalAuthError?: unknown }).isFatalAuthError === true)
  );
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== "undefined") {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function readStoredItem(key: string): string | null {
  try {
    return getStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStoredItem(key: string, value: string): void {
  try {
    getStorage()?.setItem(key, value);
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function removeStoredItem(key: string): void {
  try {
    getStorage()?.removeItem(key);
  } catch {
    // ignore
  }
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

function isTokenFresh(token: string | null, skewSeconds = 30): boolean {
  if (!isNonBlankString(token)) return false;
  const parsed = parseJwtPayload(token);
  const exp = parsed?.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return false;
  return exp * 1000 > Date.now() + skewSeconds * 1000;
}

let accessToken: string | null = readStoredItem(STORAGE_KEY_ACCESS);
let refreshToken: string | null = readStoredItem(STORAGE_KEY_REFRESH);
let refreshPromise: Promise<string> | null = null;
let sessionGeneration = 0;

type AuthExpiredListener = () => void | Promise<void>;
const authExpiredListeners = new Set<AuthExpiredListener>();
let authExpiredNotified = false;

let authSyncChannel: BroadcastChannel | null = null;

function broadcastAuthMessage(message: AuthSyncMessage): void {
  try {
    authSyncChannel?.postMessage(message);
  } catch {
    // ignore closed/unavailable channel
  }
}

function syncTokensFromStorage(): void {
  const storedAccess = readStoredItem(STORAGE_KEY_ACCESS);
  const storedRefresh = readStoredItem(STORAGE_KEY_REFRESH);
  accessToken = isNonBlankString(storedAccess) ? storedAccess.trim() : null;
  refreshToken = isNonBlankString(storedRefresh) ? storedRefresh.trim() : null;
  if (accessToken && refreshToken) {
    authExpiredNotified = false;
  }
}

if (typeof window !== "undefined") {
  if (typeof BroadcastChannel !== "undefined") {
    try {
      authSyncChannel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      authSyncChannel.addEventListener("message", (event: MessageEvent<unknown>) => {
        const data = event.data as Partial<AuthSyncMessage> | null;
        if (!data || typeof data !== "object") return;
        if (data.type === "TOKENS_UPDATED") {
          sessionGeneration += 1;
          syncTokensFromStorage();
        } else if (data.type === "LOGOUT") {
          sessionGeneration += 1;
          accessToken = null;
          refreshToken = null;
          refreshPromise = null;
          notifyAuthExpired();
        }
      });
    } catch {
      authSyncChannel = null;
    }
  }

  window.addEventListener("storage", (event: StorageEvent) => {
    if (event.key === STORAGE_KEY_ACCESS || event.key === STORAGE_KEY_REFRESH) {
      if (event.newValue === null && event.key === STORAGE_KEY_REFRESH) {
        sessionGeneration += 1;
        accessToken = null;
        refreshToken = null;
        refreshPromise = null;
        notifyAuthExpired();
      } else {
        sessionGeneration += 1;
        syncTokensFromStorage();
      }
    }
  });
}

async function withCrossTabRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    return navigator.locks.request(AUTH_REFRESH_LOCK_NAME, fn);
  }
  return fn();
}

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
  sessionGeneration += 1;
  accessToken = cleanAccess;
  refreshToken = cleanRefresh;
  writeStoredItem(STORAGE_KEY_ACCESS, cleanAccess);
  writeStoredItem(STORAGE_KEY_REFRESH, cleanRefresh);
  if (isNonBlankString(tenantSlug)) {
    writeStoredItem(STORAGE_KEY_TENANT_SLUG, tenantSlug.trim());
  }
  // Reset only upon successfully establishing a verified valid session
  authExpiredNotified = false;
  broadcastAuthMessage({ type: "TOKENS_UPDATED" });
}

export function clearTokens(): void {
  sessionGeneration += 1;
  accessToken = null;
  refreshToken = null;
  refreshPromise = null;
  removeStoredItem(STORAGE_KEY_ACCESS);
  removeStoredItem(STORAGE_KEY_REFRESH);
  removeStoredItem(STORAGE_KEY_TENANT_SLUG);
  broadcastAuthMessage({ type: "LOGOUT" });
}

export function getAccessToken(): string | null {
  const storedAccess = readStoredItem(STORAGE_KEY_ACCESS);
  if (isNonBlankString(storedAccess)) {
    accessToken = storedAccess.trim();
    return accessToken;
  }
  if (isNonBlankString(accessToken)) {
    return accessToken;
  }
  return null;
}

export function getRefreshToken(): string | null {
  const storedRefresh = readStoredItem(STORAGE_KEY_REFRESH);
  if (isNonBlankString(storedRefresh)) {
    refreshToken = storedRefresh.trim();
    return refreshToken;
  }
  if (isNonBlankString(refreshToken)) {
    return refreshToken;
  }
  return null;
}

export function hasStoredRefreshToken(): boolean {
  return getRefreshToken() !== null;
}

/**
 * Issue #1195: true when the stored access token is a JWT whose `exp` is still
 * in the future (30s skew). The boot initialization refreshes only when this
 * is false, so a still-valid session does not rotate the refresh token on
 * every full page boot. Opaque/non-JWT test tokens are not provably fresh
 * and take the refresh path as before.
 */
export function hasFreshAccessToken(skewSeconds = 30): boolean {
  return isTokenFresh(getAccessToken(), skewSeconds);
}

async function performRefreshAccessToken(
  tokenBeforeLock: string | null,
  expectedGeneration: number,
): Promise<string> {
  // Double-check after acquiring cross-tab lock: if another tab already rotated
  // the refresh token and persisted a fresh access token, reuse it directly
  // instead of sending the old token and triggering reuse detection.
  const latestStoredRefresh = readStoredItem(STORAGE_KEY_REFRESH);
  const latestStoredAccess = readStoredItem(STORAGE_KEY_ACCESS);
  if (
    tokenBeforeLock &&
    isNonBlankString(latestStoredRefresh) &&
    latestStoredRefresh.trim() !== tokenBeforeLock.trim() &&
    isTokenFresh(latestStoredAccess, 30)
  ) {
    accessToken = latestStoredAccess!.trim();
    refreshToken = latestStoredRefresh.trim();
    authExpiredNotified = false;
    return accessToken;
  }

  const currentRefresh = isNonBlankString(latestStoredRefresh)
    ? latestStoredRefresh.trim()
    : refreshToken;
  if (!isNonBlankString(currentRefresh)) {
    if (sessionGeneration === expectedGeneration) {
      clearTokens();
    }
    throw new AuthRefreshFatalError("No refresh token");
  }

  const currentAccess = isNonBlankString(latestStoredAccess)
    ? latestStoredAccess.trim()
    : accessToken;
  const userId =
    (isNonBlankString(currentAccess) && parseSubjectFromJwt(currentAccess)) ||
    parseSubjectFromJwt(currentRefresh) ||
    "";

  // Derive tenantSlug: from localStorage or directly from window.location.hostname
  const hostSlug =
    typeof window !== "undefined" && window.location?.hostname
      ? resolveTenantSlug(window.location.hostname)
      : null;
  const storedSlug = readStoredItem(STORAGE_KEY_TENANT_SLUG);
  const tenantSlug = hostSlug || (isNonBlankString(storedSlug) ? storedSlug.trim() : "");

  const payload: Record<string, string> = {
    refreshToken: currentRefresh.trim(),
    tenantSlug,
  };
  if (userId) {
    payload.userId = userId;
  }

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/identity/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // Transient network error: preserve stored tokens so the user is not
    // forcibly logged out during brief connectivity blips or restarts.
    throw new Error("Refresh network error");
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      if (sessionGeneration === expectedGeneration) {
        clearTokens();
      }
      throw new AuthRefreshFatalError("Refresh failed");
    }
    // Transient server/throttle error (429, 5xx): keep the session intact.
    throw new ApiError(`Refresh temporarily unavailable (${response.status})`, {
      status: response.status,
    });
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    if (sessionGeneration === expectedGeneration) {
      clearTokens();
    }
    throw new AuthRefreshFatalError("Malformed refresh response");
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    if (sessionGeneration === expectedGeneration) {
      clearTokens();
    }
    throw new AuthRefreshFatalError("Malformed refresh response");
  }

  const record = raw as Record<string, unknown>;
  const nextAccess = isNonBlankString(record.access_token)
    ? record.access_token.trim()
    : isNonBlankString(record.accessToken)
      ? record.accessToken.trim()
      : null;

  const nextRefresh = isNonBlankString(record.refresh_token)
    ? record.refresh_token.trim()
    : isNonBlankString(record.refreshToken)
      ? record.refreshToken.trim()
      : null;

  if (!nextAccess || !nextRefresh) {
    if (sessionGeneration === expectedGeneration) {
      clearTokens();
    }
    throw new AuthRefreshFatalError("Malformed refresh response");
  }

  // If a newer login or explicit logout happened while this refresh was in
  // flight, never clobber the newer session state.
  if (sessionGeneration !== expectedGeneration) {
    const activeAccess = getAccessToken();
    if (isNonBlankString(activeAccess)) {
      return activeAccess;
    }
    throw new AuthRefreshFatalError("Session replaced");
  }

  setTokens({ accessToken: nextAccess, refreshToken: nextRefresh });
  return nextAccess;
}

/**
 * Single-flight refresh shared by EVERY caller in this tab AND coordinated
 * across tabs via the Web Locks API (`navigator.locks`).
 */
export async function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    const tokenBeforeLock = getRefreshToken();
    const expectedGeneration = sessionGeneration;
    refreshPromise = (async () => {
      try {
        return await withCrossTabRefreshLock(() =>
          performRefreshAccessToken(tokenBeforeLock, expectedGeneration),
        );
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

/**
 * Proactively refreshes the access token when it is close to expiring
 * (default: within 5 minutes). Transient errors are swallowed silently so
 * the user keeps working uninterrupted.
 */
export async function refreshIfExpiringSoon(skewSeconds = 300): Promise<void> {
  if (!hasStoredRefreshToken()) return;
  if (hasFreshAccessToken(skewSeconds)) return;
  try {
    await refreshAccessToken();
  } catch (err) {
    if (isFatalAuthError(err)) {
      notifyAuthExpired();
    }
  }
}

async function requestTokenRefresh(): Promise<string> {
  try {
    return await refreshAccessToken();
  } catch (err) {
    if (isFatalAuthError(err)) {
      clearTokens();
      notifyAuthExpired();
    }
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

function buildAuthHeaders(
  token: string | null,
  customHeaders?: HeadersInit,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token && isNonBlankString(token) ? { Authorization: `Bearer ${token}` } : {}),
    ...(customHeaders as Record<string, string>),
  };

  if (headers.Authorization && !headers.Authorization.replace(/^Bearer\s*/, "").trim()) {
    delete headers.Authorization;
  }

  return headers;
}

async function parseApiError(response: Response): Promise<ApiError> {
  const requestId =
    response.headers?.get?.("x-request-id") ??
    response.headers?.get?.("x-correlation-id") ??
    null;
  const errorBody = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const message =
    typeof errorBody?.message === "string" && errorBody.message.trim().length > 0
      ? errorBody.message
      : `API error: ${response.status}`;
  return new ApiError(message, {
    status: response.status,
    code: errorBody?.code,
    responseBody: errorBody,
    requestId,
  });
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
  const headers = buildAuthHeaders(token, customHeaders);

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (auth && response.status === 401) {
    if (!hasStoredRefreshToken()) {
      clearTokens();
      notifyAuthExpired();
      throw new ApiError("Session expired", { status: 401 });
    }

    let newToken: string;
    try {
      newToken = await requestTokenRefresh();
    } catch (refreshErr) {
      if (refreshErr instanceof ApiError) {
        throw refreshErr;
      }
      if (isFatalAuthError(refreshErr)) {
        throw new Error("Session expired");
      }
      throw refreshErr;
    }

    // Retry OUTSIDE the refresh catch block so non-401 HTTP errors (400, 403,
    // 404, 422, 500) never trigger clearTokens() / forced logout.
    const retryHeaders = buildAuthHeaders(newToken, customHeaders);
    const retryResponse = await fetch(`${getApiBaseUrl()}${path}`, {
      ...rest,
      headers: retryHeaders,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (retryResponse.status === 401) {
      clearTokens();
      notifyAuthExpired();
      throw new ApiError("Session expired", { status: 401 });
    }

    if (!retryResponse.ok) {
      throw await parseApiError(retryResponse);
    }

    if (retryResponse.status === 204) {
      return undefined as T;
    }

    return retryResponse.json() as Promise<T>;
  }

  if (!response.ok) {
    throw await parseApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export type ApiClientMethodOptions = Omit<ApiRequestInit, "method" | "body">;

export async function apiFetchBlob(path: string): Promise<Blob> {
  const token = await getValidAccessToken();
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: "GET",
    headers: {
      ...(token && isNonBlankString(token)
        ? { Authorization: `Bearer ${token}` }
        : {}),
    },
  });

  if (response.status === 401 && hasStoredRefreshToken()) {
    const newToken = await requestTokenRefresh();
    const retryResponse = await fetch(`${getApiBaseUrl()}${path}`, {
      method: "GET",
      headers: {
        ...(newToken && isNonBlankString(newToken)
          ? { Authorization: `Bearer ${newToken}` }
          : {}),
      },
    });
    if (retryResponse.status === 401) {
      clearTokens();
      notifyAuthExpired();
      throw new ApiError("Session expired", { status: 401 });
    }
    if (!retryResponse.ok) {
      throw new Error(`Error al descargar archivo: ${retryResponse.statusText}`);
    }
    return retryResponse.blob();
  }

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
  return isNonBlankString(getAccessToken());
}
