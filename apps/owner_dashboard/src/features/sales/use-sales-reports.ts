import { useQuery } from "@tanstack/react-query";
import { useTenantId } from "@/lib/tenant";
import {
  fetchSalesDashboard,
  fetchHourlySales,
  fetchTopProducts,
  fetchCashierPerformance,
  fetchLowRotationReport,
} from "./sales-api";

/** Foreground polling cadence for the main sales dashboard query (issue #1081). */
export const SALES_DASHBOARD_POLLING_INTERVAL_MS = 60_000;

export function useSalesDashboard(startDate?: string, endDate?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["sales", tenantId, "dashboard", startDate, endDate],
    queryFn: ({ signal }) => fetchSalesDashboard(startDate, endDate, { signal }),
    staleTime: 30_000,
    refetchInterval: SALES_DASHBOARD_POLLING_INTERVAL_MS,
    refetchOnWindowFocus: true,
  });
}

export function useHourlySales(startDate?: string, endDate?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["sales", tenantId, "hourly", startDate, endDate],
    queryFn: ({ signal }) => fetchHourlySales(startDate, endDate, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

export function useTopProducts(startDate?: string, endDate?: string, limit = 10) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["sales", tenantId, "topProducts", startDate, endDate, limit],
    queryFn: ({ signal }) => fetchTopProducts(startDate, endDate, limit, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

export function useCashierPerformance(startDate?: string, endDate?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["sales", tenantId, "cashierPerformance", startDate, endDate],
    queryFn: ({ signal }) => fetchCashierPerformance(startDate, endDate, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

export function useLowRotationReport(
  startDate?: string,
  endDate?: string,
  limit = 50,
  categoryCode?: string,
) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["sales", tenantId, "lowRotation", startDate, endDate, limit, categoryCode],
    queryFn: ({ signal }) =>
      fetchLowRotationReport({ startDate, endDate, limit, categoryCode }, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}
