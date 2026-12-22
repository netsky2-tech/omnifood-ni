import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTenantId } from "@/lib/tenant";
import {
  fetchValuation,
  fetchCogs,
  fetchKardex,
  fetchAlerts,
  fetchPlatformUomCatalog,
  fetchPurchases,
  fetchSuppliers,
  createSupplier,
  updateSupplier,
  createManualPurchase,
  createManualPurchaseBatch,
  correctPurchase,
  recordManualShrinkage,
  createManualCountSession,
  recordManualAdjustment,
  fetchCountSessions,
  fetchShrinkageSummary,
  fetchLotExpirations,
  fetchWarehouses,
  createWarehouse,
  fetchWarehouseBalances,
  fetchWarehouseTransfers,
  createWarehouseTransfer,
} from "./inventory-api";
import type {
  KardexFilters,
  PurchaseFilters,
  SupplierFilters,
  CreateSupplierInput,
  UpdateSupplierInput,
  ManualPurchaseInput,
  ManualPurchaseBatchInput,
  PurchaseCorrectionInput,
  CountSessionFilters,
  ManualShrinkageInput,
  CreateManualCountSessionInput,
  ManualInventoryAdjustmentInput,
  CreateWarehouseInput,
  CreateWarehouseTransferInput,
} from "./types";

export function useValuation() {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "valuation"],
    queryFn: ({ signal }) => fetchValuation({ signal }),
    staleTime: 5 * 60 * 1000,
  });
}

export function useCogs(from?: string, to?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "cogs", from, to],
    queryFn: ({ signal }) => fetchCogs(from, to, { signal }),
    staleTime: 5 * 60 * 1000,
  });
}

export function useKardex(filters: KardexFilters = {}) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "kardex", filters],
    queryFn: ({ signal }) => fetchKardex(filters, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

export function useAlerts() {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "alerts"],
    queryFn: ({ signal }) => fetchAlerts({ signal }),
    staleTime: 2 * 60 * 1000,
  });
}

/**
 * The platform UoM catalog with its anchor factors. Protocol data (never
 * tenant-scoped), so it is cached globally and never invalidated.
 */
export function usePlatformUomCatalog() {
  return useQuery({
    queryKey: ["inventory", "uom-catalog"],
    queryFn: ({ signal }) => fetchPlatformUomCatalog({ signal }),
    staleTime: 60 * 60 * 1000,
  });
}

export function usePurchases(filters: PurchaseFilters = {}) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "purchases", filters],
    queryFn: ({ signal }) => fetchPurchases(filters, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

// --- SOHO purchases: manual web entry (human transport) ---

export function useSuppliers(filters: SupplierFilters = {}) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "suppliers", filters],
    queryFn: ({ signal }) => fetchSuppliers(filters, { signal }),
    staleTime: 5 * 60 * 1000,
  });
}

export function useCreateSupplier() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: CreateSupplierInput) => createSupplier(input),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "suppliers"],
      });
    },
  });
}

export function useUpdateSupplier() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateSupplierInput }) =>
      updateSupplier(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "suppliers"],
      });
    },
  });
}

export function useCreateManualPurchase() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: ManualPurchaseInput) => createManualPurchase(input),
    onSuccess: () => {
      // Invalidate every purchases read (any filter set) so the new row
      // appears in the history tab without a manual reload.
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "purchases"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "insumos"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "kardex"],
      });
    },
  });
}

export function useCreateManualPurchaseBatch() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: ManualPurchaseBatchInput) =>
      createManualPurchaseBatch(input),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "purchases"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "insumos"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "kardex"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "alerts"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "cogs"],
      });
    },
  });
}

export function useCorrectPurchase() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: PurchaseCorrectionInput;
    }) => correctPurchase(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "purchases"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "insumos"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "kardex"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "alerts"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "cogs"],
      });
    },
  });
}

export function useRecordManualShrinkage() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: ManualShrinkageInput) => recordManualShrinkage(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory", tenantId] });
      queryClient.invalidateQueries({ queryKey: ["recipes", tenantId, "insumos"] });
    },
  });
}

export function useCreateManualCountSession() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: CreateManualCountSessionInput) =>
      createManualCountSession(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory", tenantId] });
      queryClient.invalidateQueries({ queryKey: ["recipes", tenantId, "insumos"] });
    },
  });
}

export function useRecordManualAdjustment() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: ManualInventoryAdjustmentInput) =>
      recordManualAdjustment(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory", tenantId] });
      queryClient.invalidateQueries({ queryKey: ["recipes", tenantId, "insumos"] });
    },
  });
}

export function useCountSessions(filters: CountSessionFilters = {}) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "countSessions", filters],
    queryFn: ({ signal }) => fetchCountSessions(filters, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

export function useShrinkageSummary(from?: string, to?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "shrinkage-summary", from, to],
    queryFn: ({ signal }) => fetchShrinkageSummary(from, to, { signal }),
    staleTime: 5 * 60 * 1000,
  });
}

export function useLotExpirations(windowDays = 15, enabled = true) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "lot-expirations", windowDays],
    queryFn: ({ signal }) => fetchLotExpirations(windowDays, { signal }),
    enabled,
    staleTime: 2 * 60 * 1000,
  });
}

export function useWarehouses(includeInactive = false) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "warehouses", includeInactive],
    queryFn: ({ signal }) => fetchWarehouses(includeInactive, { signal }),
    staleTime: 2 * 60 * 1000,
  });
}

export function useCreateWarehouse() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: CreateWarehouseInput) => createWarehouse(input),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "warehouses"],
      });
    },
  });
}

export function useWarehouseBalances(warehouseId?: string) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "warehouse-balances", warehouseId ?? "all"],
    queryFn: ({ signal }) => fetchWarehouseBalances(warehouseId, { signal }),
    staleTime: 60 * 1000,
  });
}

export function useWarehouseTransfers(
  filters: { insumoId?: string; warehouseId?: string; limit?: number } = {},
) {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["inventory", tenantId, "warehouse-transfers", filters],
    queryFn: ({ signal }) => fetchWarehouseTransfers(filters, { signal }),
    staleTime: 60 * 1000,
  });
}

export function useCreateWarehouseTransfer() {
  const queryClient = useQueryClient();
  const tenantId = useTenantId();

  return useMutation({
    mutationFn: (input: CreateWarehouseTransferInput) =>
      createWarehouseTransfer(input),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "warehouses"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "warehouse-balances"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "warehouse-transfers"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "kardex"],
      });
      queryClient.invalidateQueries({
        queryKey: ["inventory", tenantId, "valuation"],
      });
    },
  });
}
