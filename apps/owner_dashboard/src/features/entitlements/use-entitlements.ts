import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import {
  ENTITLEMENTS_TTL_MS,
  emptyEntitlements,
  fetchEntitlementOverrides,
  fetchEntitlementQuotas,
  fetchEntitlements,
  type EntitlementsSnapshot,
} from "./entitlements-api";

export const ENTITLEMENTS_QUERY_KEY = ["entitlements"] as const;
export const ENTITLEMENT_OVERRIDES_QUERY_KEY = ["entitlement-overrides"] as const;
export const ENTITLEMENT_QUOTAS_QUERY_KEY = ["entitlement-quotas"] as const;
const OVERRIDES_STALE_TIME_MS = 5 * 60 * 1000;

/**
 * Access to the tenant entitlements snapshot (ENT-05b).
 *
 * Failure semantics are fail closed: any request failure (4xx refusal,
 * network error) or missing data resolves to the empty snapshot — "no
 * premium capabilities", never "everything allowed" (catalog §6.6).
 *
 * `query` is read defensively (optional chaining) because some suites stub
 * the react-query module with a `useQuery` that returns undefined.
 */
export function useEntitlements() {
  const query = useQuery({
    queryKey: ENTITLEMENTS_QUERY_KEY,
    queryFn: fetchEntitlements,
    // Tied to the snapshot contract's 24h TTL (entitlements-api.ts).
    staleTime: ENTITLEMENTS_TTL_MS,
    // 4xx refusals (CAPABILITY_REQUIRED / QUOTA_EXCEEDED / auth) are terminal
    // answers about the plan, not transient failures: never retry them.
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        return false;
      }
      return failureCount < 2;
    },
  });

  const snapshot: EntitlementsSnapshot = query?.data ?? emptyEntitlements();

  const has = (capability: string): boolean => snapshot.capabilities.includes(capability);

  /** `null` means unlimited, both for an explicit null and an unknown key. */
  const limit = (key: string): number | null => {
    const value = snapshot.limits[key];
    return value === undefined ? null : value;
  };

  return {
    planCode: snapshot.planCode,
    status: snapshot.status,
    supportTier: snapshot.supportTier,
    addOns: snapshot.addOns,
    limits: snapshot.limits,
    issuedAt: snapshot.issuedAt,
    expiresAt: snapshot.expiresAt,
    capabilities: snapshot.capabilities,
    /** True while the snapshot request has not settled yet. */
    isPending: (query?.isPending ?? true) as boolean,
    isError: Boolean(query?.isError),
    /** True when the snapshot came from the fallback, not the backend. */
    isFallback: !query?.data,
    refetch: query?.refetch,
    has,
    limit,
  };
}

export function useEntitlementOverrides(enabled: boolean) {
  const query = useQuery({
    queryKey: ENTITLEMENT_OVERRIDES_QUERY_KEY,
    queryFn: fetchEntitlementOverrides,
    enabled,
    staleTime: OVERRIDES_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        return false;
      }
      return failureCount < 2;
    },
  });

  return {
    overrides: query?.data ?? [],
    isPending: Boolean(query?.isPending),
    isError: Boolean(query?.isError),
  };
}

export function useEntitlementQuotas(enabled: boolean) {
  const query = useQuery({
    queryKey: ENTITLEMENT_QUOTAS_QUERY_KEY,
    queryFn: fetchEntitlementQuotas,
    enabled,
    staleTime: OVERRIDES_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        return false;
      }
      return failureCount < 2;
    },
  });

  return {
    quotas: query?.data ?? null,
    isPending: Boolean(query?.isPending),
    isError: Boolean(query?.isError),
  };
}
