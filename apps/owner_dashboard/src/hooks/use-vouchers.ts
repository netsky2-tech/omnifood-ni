import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useTenantId } from '@/lib/tenant';
import type {
  VoucherTemplate,
  CreateVoucherTemplateDto,
  UpdateVoucherTemplateDto,
  IssueVouchersDto,
  IssueVouchersResponse,
  VoucherListQuery,
  VoucherListResponse,
  VoucherBatchMetrics,
  VoucherTransaction,
  VoidVoucherDto,
  VoucherRedemptionDescriptor,
} from '@/types/vouchers';

/**
 * Issue #924 (T7, S26): react-query hooks of the voucher engine, mirroring
 * use-promotions.ts. Every cache key lives under the `['vouchers', tenantId]`
 * prefix so one mutation invalidates the templates, the canjes list, the
 * batch metrics and the ledger together.
 *
 * buildVoucherListQuery builds the query string of GET /vouchers: only the
 * set params travel, so an absent filter never reaches the backend as an
 * empty string (the pipe would 400 it).
 */
export function buildVoucherListQuery(params: VoucherListQuery): string {
  const search = new URLSearchParams();
  if (params.batch_id) search.set('batch_id', params.batch_id);
  if (params.template_id) search.set('template_id', params.template_id);
  if (params.status) search.set('status', params.status);
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/** GET /vouchers/templates (T6): the configured templates of the tenant. */
export function useVoucherTemplates() {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['vouchers', tenantId, 'templates'],
    queryFn: ({ signal }) =>
      api.get<VoucherTemplate[]>('/vouchers/templates', { signal }),
  });
}

export function useCreateVoucherTemplate() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (dto: CreateVoucherTemplateDto) =>
      api.post<VoucherTemplate>('/vouchers/templates', dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vouchers', tenantId] });
    },
  });
}

export function useUpdateVoucherTemplate() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateVoucherTemplateDto }) =>
      api.patch<VoucherTemplate>(`/vouchers/templates/${id}`, dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vouchers', tenantId] });
    },
  });
}

/**
 * DELETE /vouchers/templates/:id is a DEACTIVATION (is_active = false): the
 * vouchers keep their template and the ledger keeps its trail.
 */
export function useDeactivateVoucherTemplate() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<{ success: boolean }>(`/vouchers/templates/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vouchers', tenantId] });
    },
  });
}

/** POST /vouchers/issue (S8/S19): N unique opaque instruments in one batch. */
export function useIssueVouchers() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: (dto: IssueVouchersDto) =>
      api.post<IssueVouchersResponse>('/vouchers/issue', dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vouchers', tenantId] });
    },
  });
}

/**
 * GET /vouchers (S26): the "lista de canjes". Filters are part of the cache
 * key, so switching them refetches instead of cross-contaminating results.
 */
export function useVouchers(filters: VoucherListQuery = {}, options?: { enabled?: boolean }) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['vouchers', tenantId, 'list', filters],
    queryFn: ({ signal }) =>
      api.get<VoucherListResponse>(`/vouchers${buildVoucherListQuery(filters)}`, {
        signal,
      }),
    enabled: options?.enabled ?? true,
  });
}

/** GET /vouchers/batches (S26/D2): per-batch metrics + campaign prefix. */
export function useVoucherBatches(templateId?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['vouchers', tenantId, 'batches', templateId ?? null],
    queryFn: ({ signal }) => {
      const qs = templateId ? `?template_id=${encodeURIComponent(templateId)}` : '';
      return api.get<VoucherBatchMetrics[]>(`/vouchers/batches${qs}`, { signal });
    },
  });
}

/** GET /vouchers/:id/transactions (S25): the append-only ledger of one vale. */
export function useVoucherTransactions(id: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ['vouchers', tenantId, 'transactions', id],
    queryFn: ({ signal }) =>
      api.get<VoucherTransaction[]>(`/vouchers/${id}/transactions`, { signal }),
    enabled: !!id,
  });
}

/** POST /vouchers/void/:id (T3/S25): ACTIVE or RESERVED → VOID, audited. */
export function useVoidVoucher() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto?: VoidVoucherDto }) =>
      api.post<VoucherRedemptionDescriptor>(`/vouchers/void/${id}`, dto ?? {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vouchers', tenantId] });
    },
  });
}
