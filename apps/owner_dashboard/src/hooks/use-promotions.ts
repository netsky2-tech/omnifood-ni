import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useTenantId } from '@/lib/tenant';
import type {
  Promotion,
  CreatePromotionDto,
  UpdatePromotionDto,
  PromotionUsageQuery,
  PromotionUsageReport,
} from '@/types/promotions';

/**
 * Builds the query string of the usage report: only present params travel,
 * so an absent filter never reaches the backend as an empty string (the
 * pipe would 400 it).
 */
export function buildPromotionUsageQuery(params: PromotionUsageQuery): string {
  const search = new URLSearchParams();
  if (params.from) search.set('from', params.from);
  if (params.to) search.set('to', params.to);
  if (params.groupBy) search.set('groupBy', params.groupBy);
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function usePromotions() {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['promotions', tenantId],
    queryFn: ({ signal }) => api.get<Promotion[]>('/promotions', { signal }),
  });
}

export function usePromotion(id: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['promotions', tenantId, id],
    queryFn: ({ signal }) => api.get<Promotion>(`/promotions/${id}`, { signal }),
    enabled: !!id,
  });
}

export function useCreatePromotion() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (dto: CreatePromotionDto) => api.post<Promotion>('/promotions', dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promotions', tenantId] });
    },
  });
}

export function useUpdatePromotion() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdatePromotionDto }) =>
      api.patch<Promotion>(`/promotions/${id}`, dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promotions', tenantId] });
    },
  });
}

export function useDeletePromotion() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/promotions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promotions', tenantId] });
    },
  });
}

export function useTogglePromotion() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch<Promotion>(`/promotions/${id}`, { is_active: isActive }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promotions', tenantId] });
    },
  });
}

/**
 * Issue #1136 (S9, T3/D7): auditable renewal of the usage cap — the same
 * endpoint the POS cap gate trusts. `used_count` resets to 0 (both modes:
 * period and accumulated), `max_uses_window_started_at` moves to now(), and
 * the backend writes the `PROMOTION_CAP_WINDOW_RENEWED` audit row in the
 * SAME transaction. The ledger is never touched (append-only, D6).
 *
 * Invalidation rides the `['promotions', tenantId]` prefix, so the list,
 * the single promotion AND the usage report (`['promotions', tenantId, id,
 * 'usage', …]`) all refetch after a renewal.
 */
export function useRenewPromotionWindow() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Promotion>(`/promotions/${id}/renew-window`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['promotions', tenantId] });
    },
  });
}

/**
 * Issue #1136 (S10, T4): the per-promotion usage report — canjes por
 * período, ventas que usaron el convenio y consumo vs cupo con la ventana
 * vigente del gate. Params are part of the cache key, so switching
 * groupBy/from/to refetches instead of cross-contaminating results.
 */
export function usePromotionUsage(id: string, params: PromotionUsageQuery = {}) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['promotions', tenantId, id, 'usage', params],
    queryFn: ({ signal }) =>
      api.get<PromotionUsageReport>(
        `/promotions/${id}/usage${buildPromotionUsageQuery(params)}`,
        { signal },
      ),
    enabled: !!id,
  });
}