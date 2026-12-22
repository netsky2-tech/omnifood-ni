import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCreateInsumo, useUpdateInsumo } from "@/features/recipes/use-recipes";
import type { Insumo, CreateInsumoInput } from "@/features/recipes/types";
import {
  useCatalogValues,
  useSeedCatalogDefaults,
} from "@/features/catalog/use-catalog";
import type { CatalogValue } from "@/features/catalog/types";
import { api } from "@/lib/api";
import { useTenantId } from "@/lib/tenant";
import { useSafeSearchParams } from "@/lib/safe-search-params";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatFactor } from "@/lib/utils";
import { usePlatformUomCatalog } from "@/features/inventory/use-inventory-reports";
import type { PlatformUomEntry } from "@/features/inventory/types";
import { ManualAdjustmentDialog } from "@/features/inventory/manual-adjustment-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import {
  Plus,
  Search,
  Edit2,
  Package,
  Layers,
  AlertTriangle,
  Scale,
  X,
  Power,
  PowerOff,
  SlidersHorizontal,
} from "lucide-react";

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("es-NI", {
    style: "currency",
    currency: "NIO",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat("es-NI", {
    maximumFractionDigits: 4,
  }).format(n);
}

/**
 * Dashboard catalog query: includes inactive insumos so the lifecycle is
 * visible and controllable (deactivate/reactivate row actions). Child of the
 * shared `insumosQueryKey` prefix, so create/update mutations automatically
 * invalidate it. The recipes editor keeps using the active-only `useInsumos`.
 */
function useDashboardInsumos() {
  const tenantId = useTenantId();
  return useQuery({
    queryKey: ["recipes", tenantId, "insumos", "dashboard-with-inactive"],
    queryFn: ({ signal }) => api.get<Insumo[]>("/insumos?includeInactive=true", { signal }),
    staleTime: 5 * 60 * 1000,
  });
}

interface InsumoFormState {
  name: string;
  purchaseUom: string;
  consumptionUom: string;
  conversionFactor: string;
  averageCost: string;
  parLevel: string;
  minStock: string;
  is_perishable: boolean;
  allowDensityConversion: boolean;
  negativeStockPolicy: "ALLOW_TEMPORARY" | "RESTRICT";
  ivaRatePct: string;
}

const DEFAULT_FORM: InsumoFormState = {
  name: "",
  // §17.3/§40: no silent pre-filled defaults — UoM must be chosen explicitly.
  purchaseUom: "",
  consumptionUom: "",
  conversionFactor: "1",
  averageCost: "0",
  parLevel: "",
  minStock: "",
  is_perishable: false,
  allowDensityConversion: false,
  negativeStockPolicy: "RESTRICT",
  ivaRatePct: "",
};

const FACTOR_ERROR = "El factor de conversión debe ser mayor que 0.";
const FACTOR_PRESETS_HINT =
  "Selecciona las unidades para ver factores comunes.";

/**
 * Normalizes a unit of measure for the platform-catalog lookup: trimmed,
 * lowercase and accent-free, so the stored uppercase codes ("LB", "G") and
 * the catalog codes ("lb", "g") meet on the same key.
 */
const normalizeUomText = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function formsEqual(a: InsumoFormState, b: InsumoFormState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function InsumosTab() {
  const { data: insumos, isLoading } = useDashboardInsumos();
  const createInsumo = useCreateInsumo();
  const updateInsumo = useUpdateInsumo();

  const [searchParams, setSearchParams] = useSafeSearchParams();
  const [searchTerm, setSearchTerm] = useState(
    () => searchParams.get("q_insumos") ?? "",
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingInsumo, setEditingInsumo] = useState<Insumo | null>(null);
  const [form, setForm] = useState<InsumoFormState>(DEFAULT_FORM);
  const [initialForm, setInitialForm] = useState<InsumoFormState>(DEFAULT_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [factorError, setFactorError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const allowCloseRef = useRef(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Insumo | null>(null);
  const [adjustmentTarget, setAdjustmentTarget] = useState<Insumo | null>(null);

  // UoM comes from the single shared units-of-measure catalog (UOM pool,
  // see admin_backend catalog-type.ts). Seeding populates it on first use.
  const { data: uomCatalog } = useCatalogValues("UOM");
  const { data: platformUomCatalog } = usePlatformUomCatalog();
  const seedCatalogDefaults = useSeedCatalogDefaults();
  const uomOptions = useMemo(
    () => (uomCatalog ?? []).filter((v) => v.is_active),
    [uomCatalog],
  );
  const hasUomCatalog = uomOptions.length > 0;

  /**
   * Display value for a UoM select: mapped to the catalog code when one
   * matches case-insensitively (stored insumos keep uppercase "LB" while the
   * catalog seeds "lb"), otherwise the raw stored value is preserved as a
   * fallback item — an edit never silently loses the stored unit.
   */
  const resolveUomValue = (raw: string): string => {
    const value = raw.trim();
    if (!value) return "";
    const match = uomOptions.find(
      (o) => o.code.toUpperCase() === value.toUpperCase(),
    );
    return match ? match.code : value;
  };

  const uomItemsFor = (raw: string): CatalogValue[] => {
    const resolved = resolveUomValue(raw);
    if (resolved && !uomOptions.some((o) => o.code === resolved)) {
      return [
        {
          id: `__stored-${resolved}`,
          tenant_id: "",
          catalog_type: "UOM",
          code: resolved,
          name: resolved,
          is_active: true,
          sort_order: -1,
          created_at: "",
          updated_at: "",
        },
        ...uomOptions,
      ];
    }
    return uomOptions;
  };

  /**
   * The PLATFORM catalog entry of a unit of measure, by code or alias. The
   * platform catalog is protocol data (it carries the physical anchor
   * factors), so it is fetched once and never invalidated.
   */
  const platformEntryFor = useCallback(
    (raw: string): PlatformUomEntry | null => {
      const value = normalizeUomText(raw);
      if (!value) return null;
      return (
        (platformUomCatalog ?? []).find(
          (entry) =>
            normalizeUomText(entry.code) === value ||
            entry.aliases.some((alias) => normalizeUomText(alias) === value),
        ) ?? null
      );
    },
    [platformUomCatalog],
  );

  const isDirty = !formsEqual(form, initialForm);
  const saving = createInsumo.isPending || updateInsumo.isPending;

  // Form-level errors are announced (role="alert") and focused so keyboard
  // and screen-reader users land on the explanation (§18.3).
  useEffect(() => {
    if (formError && errorRef.current) {
      errorRef.current.focus();
    }
  }, [formError]);

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value.trim()) {
          next.set("q_insumos", value);
        } else {
          next.delete("q_insumos");
        }
        return next;
      },
      { replace: true },
    );
  };

  const filteredInsumos = useMemo(() => {
    if (!insumos) return [];
    if (!searchTerm.trim()) return insumos;
    const term = searchTerm.toLowerCase();
    return insumos.filter(
      (ins) =>
        ins.name.toLowerCase().includes(term) ||
        (ins.purchaseUom || "").toLowerCase().includes(term) ||
        (ins.consumptionUom || "").toLowerCase().includes(term),
    );
  }, [insumos, searchTerm]);

  // Stats scope the active catalog; inactive rows are lifecycle context, not
  // operating stock.
  const stats = useMemo(() => {
    const active = (insumos ?? []).filter((i) => i.is_active);
    return {
      total: active.length,
      perishable: active.filter((i) => i.is_perishable).length,
      lowStock: active.filter((i) => i.parLevel && i.stock <= i.parLevel).length,
    };
  }, [insumos]);

  const closeDialog = () => {
    allowCloseRef.current = false;
    setDiscardConfirmOpen(false);
    setModalOpen(false);
    setFormError(null);
    setFactorError(null);
  };

  /** Guarded close: prompts before discarding unsaved edits (§20). */
  const requestClose = () => {
    if (isDirty && !allowCloseRef.current) {
      setDiscardConfirmOpen(true);
      return;
    }
    closeDialog();
  };

  const handleOpenCreate = () => {
    setEditingInsumo(null);
    setForm(DEFAULT_FORM);
    setInitialForm(DEFAULT_FORM);
    setFormError(null);
    setFactorError(null);
    allowCloseRef.current = false;
    setDiscardConfirmOpen(false);
    setModalOpen(true);
  };

  const handleOpenEdit = (insumo: Insumo) => {
    setEditingInsumo(insumo);
    const values: InsumoFormState = {
      name: insumo.name,
      // Stored values without a catalog match still load raw; the select adds
      // them as fallback items so editing never loses the stored unit.
      purchaseUom: insumo.purchaseUom || insumo.consumptionUom || "",
      consumptionUom: insumo.consumptionUom || "",
      conversionFactor: String(insumo.conversionFactor ?? 1),
      averageCost: String(insumo.averageCost ?? 0),
      parLevel: insumo.parLevel != null ? String(insumo.parLevel) : "",
      minStock: insumo.minStock != null ? String(insumo.minStock) : "",
      is_perishable: insumo.is_perishable ?? false,
      allowDensityConversion: false,
      negativeStockPolicy: (insumo.negativeStockPolicy === "ALLOW_TEMPORARY"
        ? "ALLOW_TEMPORARY"
        : "RESTRICT"),
      ivaRatePct: insumo.ivaRatePct != null ? String(insumo.ivaRatePct) : "",
    };
    setForm(values);
    setInitialForm(values);
    setFormError(null);
    setFactorError(null);
    allowCloseRef.current = false;
    setDiscardConfirmOpen(false);
    setModalOpen(true);
  };

  const handleFactorBlur = () => {
    const factor = Number(form.conversionFactor);
    if (!form.conversionFactor.trim() || Number.isNaN(factor) || factor <= 0) {
      setFactorError(FACTOR_ERROR);
    } else {
      setFactorError(null);
    }
  };

  // Recognized purchase→consumption pair → the factor the PLATFORM catalog
  // establishes for it. The factor is DERIVED from the anchor factors
  // (factor = purchase.factorToAnchor / consumption.factorToAnchor), never
  // hardcoded here: the previous hardcoded list offered 454 g per pound
  // while the platform catalog establishes 453.59237, so the form suggested
  // a value the server rejected on save ("el catálogo establece
  // 453.59237"). Pairs the platform does not relate (container/serving, or
  // a unit the tenant declared) render the hint instead of a dead-end
  // control (§33.2) — their content is business data the operator declares.
  const isMassVolumePair = useMemo(() => {
    const purchase = platformEntryFor(form.purchaseUom);
    const consumption = platformEntryFor(form.consumptionUom);
    if (!purchase || !consumption) return false;
    return (
      (purchase.dimension === "mass" && consumption.dimension === "volume") ||
      (purchase.dimension === "volume" && consumption.dimension === "mass")
    );
  }, [form.purchaseUom, form.consumptionUom, platformEntryFor]);

  const factorPresets = useMemo(() => {
    const purchase = platformEntryFor(form.purchaseUom);
    const consumption = platformEntryFor(form.consumptionUom);
    if (!purchase || !consumption) return null;
    if (purchase.code === consumption.code) return null;
    if (purchase.factorToAnchor == null || consumption.factorToAnchor == null) {
      return null;
    }
    if (purchase.dimension !== consumption.dimension) return null;
    return [
      {
        purchaseUom: purchase.code.toUpperCase(),
        consumptionUom: consumption.code.toUpperCase(),
        factor: purchase.factorToAnchor / consumption.factorToAnchor,
        testId: `insumo-form-factor-preset-${purchase.code}-${consumption.code}`,
      },
    ];
  }, [form.purchaseUom, form.consumptionUom, platformEntryFor]);

  // §40: a preset FILLS the numeric input — the user still sees and edits the
  // value; nothing is applied silently and blur/submit validation is intact.
  const applyFactorPreset = (factor: number) => {
    setForm((prev) => ({
      ...prev,
      conversionFactor: String(factor),
    }));
    setFactorError(null);
  };

  const submitForm = async (mode: "close" | "createAnother") => {
    setFormError(null);

    const name = form.name.trim();
    if (!name) {
      setFormError("El nombre del insumo es obligatorio.");
      return;
    }
    if (!form.purchaseUom.trim() || !form.consumptionUom.trim()) {
      setFormError(
        "Selecciona la unidad de compra y la unidad de consumo del catálogo.",
      );
      return;
    }
    const factor = Number(form.conversionFactor);
    if (!form.conversionFactor.trim() || Number.isNaN(factor) || factor <= 0) {
      // Field-level problem only: announcing it again in the form banner would
      // make screen readers read the same message twice (R1, §18.3). The
      // banner stays reserved for name/UoM/server failures.
      setFactorError(FACTOR_ERROR);
      return;
    }

    const payload: CreateInsumoInput = {
      name,
      purchaseUom: form.purchaseUom.trim().toUpperCase(),
      consumptionUom: form.consumptionUom.trim().toUpperCase(),
      conversionFactor: factor,
      averageCost: Number(form.averageCost) || 0,
      parLevel: form.parLevel.trim() === "" ? undefined : Number(form.parLevel),
      minStock: form.minStock.trim() === "" ? undefined : Number(form.minStock),
      is_perishable: form.is_perishable,
      ...(isMassVolumePair && form.allowDensityConversion
        ? { allowDensityConversion: true }
        : {}),
      negativeStockPolicy: form.negativeStockPolicy,
      ivaRatePct:
        form.ivaRatePct.trim() === "" ? null : Number(form.ivaRatePct),
    };

    try {
      if (editingInsumo) {
        await updateInsumo.mutateAsync({
          id: editingInsumo.id,
          input: payload,
        });
        toast({
          variant: "success",
          title: "Insumo actualizado",
          description: `Se guardaron los cambios de '${name}'.`,
        });
        closeDialog();
      } else {
        await createInsumo.mutateAsync(payload);
        toast({
          variant: "success",
          title: "Insumo creado",
          description: `El insumo '${name}' ya está disponible para recetas e inventario.`,
        });
        if (mode === "createAnother") {
          // §19.3: reset for the next item but keep the dialog open.
          setForm(DEFAULT_FORM);
          setInitialForm(DEFAULT_FORM);
          setFormError(null);
          setFactorError(null);
        } else {
          closeDialog();
        }
      }
    } catch (err: unknown) {
      setFormError(getApiErrorMessage(err, "Error al guardar el insumo"));
    }
  };

  const handleDeactivateConfirm = async () => {
    if (!deactivateTarget) return;
    try {
      await updateInsumo.mutateAsync({
        id: deactivateTarget.id,
        input: { is_active: false },
      });
      toast({
        variant: "success",
        title: "Insumo desactivado",
        description: `'${deactivateTarget.name}' ya no está disponible para recetas ni movimientos. Puedes reactivarlo cuando quieras.`,
      });
      setDeactivateTarget(null);
    } catch (err: unknown) {
      toast({
        variant: "destructive",
        title: "No se pudo desactivar el insumo",
        description: getApiErrorMessage(
          err,
          "Intenta de nuevo en unos minutos.",
        ),
      });
    }
  };

  const handleReactivate = async (insumo: Insumo) => {
    try {
      await updateInsumo.mutateAsync({ id: insumo.id, input: { is_active: true } });
      toast({
        variant: "success",
        title: "Insumo reactivado",
        description: `'${insumo.name}' vuelve a estar disponible para recetas e inventario.`,
      });
    } catch (err: unknown) {
      toast({
        variant: "destructive",
        title: "No se pudo reactivar el insumo",
        description: getApiErrorMessage(
          err,
          "Intenta de nuevo en unos minutos.",
        ),
      });
    }
  };

  if (isLoading) {
    return <LoadingState message="Cargando catálogo de materia prima e insumos..." />;
  }

  return (
    <div className="space-y-6" data-testid="insumos-tab-container">
      {/* Header & Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Total Insumos"
          value={formatNumber(stats.total)}
          subtitle="Materia prima registrada"
        />
        <StatCard
          label="Perecederos (FIFO)"
          value={formatNumber(stats.perishable)}
          subtitle="Control de lotes y vencimiento"
        />
        <StatCard
          label="Alerta de Reposición"
          value={formatNumber(stats.lowStock)}
          accent={stats.lowStock > 0}
          subtitle="Bajo nivel PAR sugerido"
        />
      </div>

      {/* Actions and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            data-testid="insumos-search-input"
            placeholder="Buscar insumo por nombre o unidad de medida..."
            value={searchTerm}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="pl-9 pr-8 text-sm"
          />
          {searchTerm && (
            <button
              type="button"
              data-testid="insumos-search-clear"
              aria-label="Limpiar búsqueda"
              onClick={() => handleSearchChange("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Button
          data-testid="add-insumo-btn"
          onClick={handleOpenCreate}
          className="gap-2 shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nuevo Insumo
        </Button>
      </div>

      {/* Insumos Table */}
      {filteredInsumos.length === 0 ? (
        <EmptyState
          message={
            searchTerm
              ? `No se encontraron insumos con "${searchTerm}"`
              : "No hay insumos registrados aún. Comience agregando materia prima para sus recetas."
          }
        />
      ) : (
        <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
          <div className="overflow-x-auto w-full">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/60 text-muted-foreground uppercase text-xs">
                  <th className="px-4 py-3 text-left font-semibold">Insumo</th>
                  <th className="px-4 py-3 text-left font-semibold">Unidades (Compra → Consumo)</th>
                  <th className="px-4 py-3 text-right font-semibold">Stock Actual</th>
                  <th className="px-4 py-3 text-right font-semibold">Costo Promedio</th>
                  <th className="px-4 py-3 text-right font-semibold">Nivel PAR</th>
                  <th className="px-4 py-3 text-center font-semibold">Propiedades</th>
                  <th className="px-4 py-3 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredInsumos.map((ins) => {
                  const consUom = ins.consumptionUom || "UN";
                  const purchUom = ins.purchaseUom || consUom;
                  const factor = ins.conversionFactor ?? 1;
                  const isLow = ins.parLevel && ins.stock <= ins.parLevel;

                  return (
                    <tr
                      key={ins.id}
                      data-testid={`insumo-row-${ins.id}`}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="px-4 py-3 font-medium text-foreground">
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4 text-muted-foreground shrink-0" />
                          <span>{ins.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono">
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                            {purchUom}
                          </Badge>
                          <span>→</span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                            {consUom}
                          </Badge>
                          {factor !== 1 && (
                            <span className="text-[11px] text-muted-foreground/80 whitespace-nowrap">
                              (1 {purchUom} = {factor} {consUom})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium">
                        <span className={isLow ? "text-amber-600 dark:text-amber-400 font-semibold" : ""}>
                          {formatNumber(ins.stock)} {consUom}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground">
                        {formatCurrency(ins.averageCost || 0)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-muted-foreground">
                        {ins.parLevel ? `${formatNumber(ins.parLevel)} ${consUom}` : "—"}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {ins.is_perishable && (
                            <Badge variant="secondary" className="text-[10px] bg-amber-100 text-amber-800 border-amber-200">
                              Perecedero
                            </Badge>
                          )}
                          {Number(ins.ivaRatePct ?? 0) > 0 && (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground border-border">
                              IVA {Number(ins.ivaRatePct)}%
                            </Badge>
                          )}
                          {!ins.is_active && (
                            // §26/§27: INACTIVE is a neutral lifecycle state,
                            // not an exception — secondary palette, not red.
                            <Badge variant="secondary" className="text-[10px]">
                              Inactivo
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`adjust-insumo-${ins.id}`}
                            aria-label="Stock inicial o ajuste"
                            onClick={() => setAdjustmentTarget(ins)}
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-primary"
                            title="Stock inicial / Ajuste"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`edit-insumo-${ins.id}`}
                            aria-label="Editar insumo"
                            onClick={() => handleOpenEdit(ins)}
                            className="h-8 w-8 p-0"
                            title="Editar insumo"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          {ins.is_active ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              data-testid={`deactivate-insumo-${ins.id}`}
                              aria-label="Desactivar insumo"
                              title="Desactivar insumo"
                              disabled={saving}
                              onClick={() => setDeactivateTarget(ins)}
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            >
                              <PowerOff className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              data-testid={`reactivate-insumo-${ins.id}`}
                              aria-label="Reactivar insumo"
                              title="Reactivar insumo"
                              disabled={saving}
                              onClick={() => handleReactivate(ins)}
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Insumo Creation / Editing Modal */}
      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) {
            requestClose();
          } else {
            setModalOpen(true);
          }
        }}
      >
        <DialogContent
          className="max-w-md max-h-[90vh] overflow-y-auto"
          onEscapeKeyDown={(e) => {
            if (isDirty) {
              e.preventDefault();
              setDiscardConfirmOpen(true);
            }
          }}
          onInteractOutside={(e) => {
            if (isDirty) {
              e.preventDefault();
              setDiscardConfirmOpen(true);
            }
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitForm("close");
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-primary" />
                {editingInsumo ? "Editar Insumo" : "Nuevo Insumo de Materia Prima"}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Configure la materia prima utilizada en las recetas de producción y ventas.
              </DialogDescription>
            </DialogHeader>

            {formError && (
              <Alert
                ref={errorRef}
                tabIndex={-1}
                variant="destructive"
                data-testid="insumo-form-error"
                className="text-xs focus-visible:outline-none"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label htmlFor="insumo_name" className="text-xs">
                  Nombre del Insumo *
                </Label>
                <Input
                  id="insumo_name"
                  data-testid="insumo-form-name"
                  placeholder="Ej: Café en Grano, Leche Entera, Harina..."
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="purchase_uom" className="text-xs">
                    UoM Compra *
                  </Label>
                  <Select
                    value={resolveUomValue(form.purchaseUom)}
                    onValueChange={(value) =>
                      setForm({ ...form, purchaseUom: value })
                    }
                    disabled={!hasUomCatalog}
                  >
                    <SelectTrigger
                      id="purchase_uom"
                      data-testid="insumo-form-purchase-uom"
                      className="text-xs h-9"
                    >
                      <SelectValue placeholder="Selecciona la unidad" />
                    </SelectTrigger>
                    <SelectContent>
                      {uomItemsFor(form.purchaseUom).map((option) => (
                        <SelectItem
                          key={option.code}
                          value={option.code}
                          className="text-xs"
                        >
                          {option.name === option.code
                            ? option.code
                            : `${option.name} (${option.code})`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="consumption_uom" className="text-xs">
                    UoM Consumo *
                  </Label>
                  <Select
                    value={resolveUomValue(form.consumptionUom)}
                    onValueChange={(value) =>
                      setForm({ ...form, consumptionUom: value })
                    }
                    disabled={!hasUomCatalog}
                  >
                    <SelectTrigger
                      id="consumption_uom"
                      data-testid="insumo-form-consumption-uom"
                      className="text-xs h-9"
                    >
                      <SelectValue placeholder="Selecciona la unidad" />
                    </SelectTrigger>
                    <SelectContent>
                      {uomItemsFor(form.consumptionUom).map((option) => (
                        <SelectItem
                          key={option.code}
                          value={option.code}
                          className="text-xs"
                        >
                          {option.name === option.code
                            ? option.code
                            : `${option.name} (${option.code})`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {hasUomCatalog ? (
                  <p className="col-span-2 text-[10px] text-muted-foreground">
                    Las unidades provienen del catálogo compartido. ¿Falta una
                    unidad? Agrégala en Catálogos.
                  </p>
                ) : (
                  <div
                    className="col-span-2 rounded-md border border-border bg-muted/30 p-3 space-y-2"
                    data-testid="insumo-form-uom-empty"
                  >
                    <p className="text-[11px] text-muted-foreground">
                      Aún no hay unidades de medida en tu catálogo. Siembra las
                      unidades por defecto o agrégalas en Catálogos.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      data-testid="insumo-form-seed-uom-btn"
                      disabled={seedCatalogDefaults.isPending}
                      onClick={() =>
                        seedCatalogDefaults.mutate(undefined, {
                          onSuccess: (result) => {
                            toast({
                              variant: "success",
                              title: "Unidades de medida sembradas",
                              description: `Se agregaron ${result.inserted} unidades al catálogo.`,
                            });
                          },
                        })
                      }
                    >
                      Sembrar unidades por defecto
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="conversion_factor" className="text-xs flex items-center gap-1">
                    <Scale className="h-3.5 w-3.5 text-muted-foreground" />
                    Factor Conversión *
                  </Label>
                  <Input
                    id="conversion_factor"
                    data-testid="insumo-form-conversion-factor"
                    type="number"
                    step="any"
                    min="0.0001"
                    placeholder="1 Compra = N Consumo"
                    value={form.conversionFactor}
                    onChange={(e) => {
                      // Keep the raw string: no silent coercion while typing.
                      setForm({ ...form, conversionFactor: e.target.value });
                      if (factorError) setFactorError(null);
                    }}
                    onBlur={handleFactorBlur}
                    aria-invalid={factorError ? true : undefined}
                  />
                  {factorError && (
                    <p className="text-[10px] text-destructive" role="alert">
                      {factorError}
                    </p>
                  )}
                  <div
                    data-testid="insumo-form-factor-presets"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {factorPresets && factorPresets.length > 0 ? (
                      <>
                        <span className="text-[10px] text-muted-foreground">
                          Factores comunes:
                        </span>
                        {factorPresets.map((preset) => (
                          <button
                            key={preset.testId}
                            type="button"
                            data-testid={preset.testId}
                            onClick={() => applyFactorPreset(preset.factor)}
                            className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-[10px] text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 cursor-pointer"
                          >
                            1 {preset.purchaseUom} = {formatFactor(preset.factor)} {preset.consumptionUom}
                          </button>
                        ))}
                      </>
                    ) : (
                      <p className="text-[10px] text-muted-foreground">
                        {FACTOR_PRESETS_HINT}
                      </p>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    Ej: 1 L = 1000 ML (factor 1000)
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="average_cost" className="text-xs">
                    Costo por unidad de consumo ({form.consumptionUom.trim() ? `C$ por ${form.consumptionUom.trim()}` : "C$"})
                  </Label>
                  <Input
                    id="average_cost"
                    data-testid="insumo-form-cost"
                    type="number"
                    step="any"
                    min="0"
                    placeholder="0.00"
                    value={form.averageCost}
                    onChange={(e) => setForm({ ...form, averageCost: e.target.value })}
                  />
                  {form.purchaseUom.trim() && form.consumptionUom.trim() && Number(form.conversionFactor) > 1 && (
                    <p className="text-[10px] text-muted-foreground">
                      Costo por {form.consumptionUom.trim()}: si compra 1 {form.purchaseUom.trim()} a C$100, ingrese{" "}
                      {(100 / Number(form.conversionFactor)).toFixed(4)} (C$100 ÷ {form.conversionFactor}).
                    </p>
                  )}
                </div>
              </div>

              {isMassVolumePair && (
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50/50 p-3">
                  <input
                    type="checkbox"
                    id="allow_density_conversion"
                    data-testid="insumo-form-density-toggle"
                    checked={form.allowDensityConversion}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        allowDensityConversion: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-border text-primary focus:ring-primary h-4 w-4"
                  />
                  <Label
                    htmlFor="allow_density_conversion"
                    className="text-xs font-normal cursor-pointer leading-relaxed"
                  >
                    <strong>Declarar densidad (masa ↔ volumen)</strong> — Habilita
                    conversión entre {form.purchaseUom} y {form.consumptionUom} con
                    el factor que indicaste (ej. 1 lb de miel = 320 ml).
                  </Label>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="par_level" className="text-xs">
                    Nivel PAR (Reposición)
                  </Label>
                  <Input
                    id="par_level"
                    data-testid="insumo-form-par-level"
                    type="number"
                    step="any"
                    placeholder="Opcional"
                    value={form.parLevel}
                    onChange={(e) => setForm({ ...form, parLevel: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="min_stock" className="text-xs">
                    Stock Mínimo Alerta
                  </Label>
                  <Input
                    id="min_stock"
                    data-testid="insumo-form-min-stock"
                    type="number"
                    step="any"
                    placeholder="Opcional"
                    value={form.minStock}
                    onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="is_perishable"
                  data-testid="insumo-form-perishable"
                  checked={form.is_perishable}
                  onChange={(e) => {
                    // FD-03: marking the insumo as perishable does NOT change
                    // its stock policy. The tenant decides whether it sells
                    // without stock; the lots never refuse a sale.
                    setForm({ ...form, is_perishable: e.target.checked });
                  }}
                  className="rounded border-border text-primary focus:ring-primary h-4 w-4"
                />
                <Label htmlFor="is_perishable" className="text-xs font-normal cursor-pointer">
                  Materia prima perecedera (gestión estricta por lotes FIFO)
                </Label>
              </div>

              <div className="space-y-1 pt-1">
                <Label className="text-xs font-medium">Venta sin existencias</Label>
                <p className="text-[10px] text-muted-foreground leading-relaxed">
                  {form.negativeStockPolicy === "ALLOW_TEMPORARY"
                    ? "Permitida: el stock puede quedar negativo. Cada venta que lo haga genera una diferencia de inventario para conciliar en el backoffice."
                    : "No permitida: si no hay existencias, la venta se rechaza antes de cobrar."}
                  {form.is_perishable
                    ? " Este insumo se maneja por lotes: las ventas se controlan por el stock declarado y el sobrante sin lote se concilia con un conteo."
                    : ""}
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <Label htmlFor="iva_rate_pct" className="text-xs font-medium">
                  Tasa de IVA aplicable (%)
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="iva_rate_pct"
                    data-testid="insumo-form-iva-rate"
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    placeholder="Ej: 15"
                    className="w-32"
                    value={form.ivaRatePct}
                    onChange={(e) =>
                      setForm({ ...form, ivaRatePct: e.target.value })
                    }
                  />
                  <span className="text-xs text-muted-foreground">
                    {form.ivaRatePct.trim() === "" || Number(form.ivaRatePct) === 0
                      ? "Exento de IVA / Sin tasa declarada"
                      : `${form.ivaRatePct}% IVA declarado (exigirá costo neto en compras)`}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground leading-relaxed">
                  Declarar una tasa activará la guarda de costo neto en el registro de compras para registrar el inventario libre de impuestos recuperables.
                </p>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={requestClose}
                className="text-xs h-8"
              >
                Cancelar
              </Button>
              {!editingInsumo && (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="insumo-form-save-another"
                  disabled={saving}
                  onClick={() => submitForm("createAnother")}
                  className="text-xs h-8"
                >
                  Guardar y crear otro
                </Button>
              )}
              <Button
                type="submit"
                data-testid="insumo-form-submit"
                disabled={saving}
                className="text-xs h-8 min-w-[9rem]"
              >
                {saving
                  ? "Guardando..."
                  : editingInsumo
                  ? "Guardar Cambios"
                  : "Crear Insumo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dirty-state confirm (§20): Escape/overlay/Cancelar with unsaved edits. */}
      <Dialog
        open={discardConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setDiscardConfirmOpen(false);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>¿Descartar los cambios del insumo?</DialogTitle>
            <DialogDescription>
              Hay cambios sin guardar en el formulario. Si sales ahora, se perderán.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="insumo-discard-stay-btn"
              onClick={() => setDiscardConfirmOpen(false)}
              className="text-xs h-8"
            >
              Seguir editando
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="insumo-discard-confirm-btn"
              onClick={() => {
                allowCloseRef.current = true;
                closeDialog();
              }}
              className="text-xs h-8"
            >
              Descartar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Deactivation confirm (§23.1): object, consequence, reversibility, scope. */}
      <Dialog
        open={deactivateTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              ¿Desactivar el insumo '{deactivateTarget?.name}'?
            </DialogTitle>
            <DialogDescription>
              El insumo dejará de estar disponible para recetas y movimientos de
              inventario. Puedes reactivarlo en cualquier momento desde esta misma tabla.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeactivateTarget(null)}
              className="text-xs h-8"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="insumo-deactivate-confirm-btn"
              disabled={saving}
              onClick={handleDeactivateConfirm}
              className="text-xs h-8"
            >
              Desactivar insumo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ManualAdjustmentDialog
        insumo={adjustmentTarget}
        open={adjustmentTarget !== null}
        onOpenChange={(open) => {
          if (!open) setAdjustmentTarget(null);
        }}
      />
    </div>
  );
}
