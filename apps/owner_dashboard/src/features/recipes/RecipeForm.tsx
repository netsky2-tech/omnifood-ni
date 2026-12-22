'use client';

import { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Package,
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useCreateRecipeVersion, useRecipeVersions } from './use-recipes';
import { usePlatformUomCatalog } from '@/features/inventory/use-inventory-reports';
import type { PlatformUomEntry } from '@/features/inventory/types';
import {
  EntitySearchSelect,
  type EntitySearchOption,
} from '@/components/ui/entity-search-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  type Insumo,
  type RecipeComponent,
  type IngredientType,
  type RecipeSnapshot,
  INGREDIENT_TYPES,
} from './types';
import { type Product } from '@/features/catalog/product-types';
import { formatCurrency, formatNumber } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { getApiErrorMessage } from '@/lib/api-error';

interface RecipeFormProps {
  productId: string;
  productName: string;
  insumos: Insumo[];
  compoundProducts: Product[];
  existingRecipe: RecipeSnapshot | null;
  sellPrice?: number | null;
  recipeCostByProductId?: Record<string, number>;
  onSuccess: () => void;
  onCancel: () => void;
}

interface FormComponent extends RecipeComponent {
  tempId: string;
}

interface CompatibleUomOption {
  code: string;
  label: string;
}

interface LineCostResult {
  costNio: number | null;
  convertedBaseQty: number | null;
  baseUom: string | null;
  missingReason: string | null;
}

function normalizeUomCode(uom: string | null | undefined): string {
  return (uom ?? '').trim().toLowerCase();
}

function findUomEntry(
  catalog: PlatformUomEntry[] | undefined,
  uomCode: string | null | undefined,
): PlatformUomEntry | undefined {
  const normalized = normalizeUomCode(uomCode);
  if (!normalized || !catalog || catalog.length === 0) return undefined;
  return catalog.find(
    (entry) =>
      normalizeUomCode(entry.code) === normalized ||
      entry.aliases.some((alias) => normalizeUomCode(alias) === normalized),
  );
}

function convertBetweenUoms(
  quantity: number,
  fromUom: string | null | undefined,
  toUom: string | null | undefined,
  catalog: PlatformUomEntry[] | undefined,
): number | null {
  if (!Number.isFinite(quantity)) return null;
  const fromNorm = normalizeUomCode(fromUom);
  const toNorm = normalizeUomCode(toUom);
  if (!fromNorm || !toNorm) return null;
  if (fromNorm === toNorm) return quantity;

  const fromEntry = findUomEntry(catalog, fromUom);
  const toEntry = findUomEntry(catalog, toUom);
  if (
    !fromEntry ||
    !toEntry ||
    fromEntry.dimension !== toEntry.dimension ||
    fromEntry.factorToAnchor == null ||
    toEntry.factorToAnchor == null ||
    fromEntry.factorToAnchor <= 0 ||
    toEntry.factorToAnchor <= 0
  ) {
    return null;
  }

  return quantity * (fromEntry.factorToAnchor / toEntry.factorToAnchor);
}

function getCompatibleUomOptions(
  consumptionUom: string | null | undefined,
  catalog: PlatformUomEntry[] | undefined,
): CompatibleUomOption[] {
  const trimmed = (consumptionUom ?? '').trim();
  if (!trimmed) return [];

  const entry = findUomEntry(catalog, trimmed);
  if (
    entry &&
    entry.factorToAnchor != null &&
    entry.factorToAnchor > 0 &&
    catalog
  ) {
    const compatible = catalog.filter(
      (candidate) =>
        candidate.dimension === entry.dimension &&
        candidate.factorToAnchor != null &&
        candidate.factorToAnchor > 0,
    );
    const options = compatible.map((candidate) => ({
      code: candidate.code,
      label: candidate.name ? `${candidate.code} · ${candidate.name}` : candidate.code,
    }));
    if (!options.some((opt) => normalizeUomCode(opt.code) === normalizeUomCode(trimmed))) {
      options.unshift({ code: trimmed, label: trimmed });
    }
    return options;
  }

  return [{ code: trimmed, label: trimmed }];
}

function localDateTimeInput(date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatEffectiveSummary(effectiveAt: string): string {
  if (!effectiveAt) return 'sin fecha';
  const todayIso = localDateTimeInput().slice(0, 10);
  if (effectiveAt.slice(0, 10) === todayIso) return 'hoy';
  const parsed = new Date(effectiveAt);
  if (Number.isNaN(parsed.getTime())) return effectiveAt.slice(0, 10);
  return parsed.toLocaleDateString('es-NI', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function RecipeForm({
  productId,
  productName,
  insumos,
  compoundProducts,
  existingRecipe,
  sellPrice,
  recipeCostByProductId,
  onSuccess,
  onCancel,
}: RecipeFormProps) {
  const createRecipeVersion = useCreateRecipeVersion();
  const { data: uomCatalog } = usePlatformUomCatalog();

  const [versionNumber, setVersionNumber] = useState(
    existingRecipe ? existingRecipe.recipeVersion.version_number + 1 : 1,
  );
  const [yieldQuantity, setYieldQuantity] = useState(
    existingRecipe ? Number(existingRecipe.recipeVersion.yield_quantity) : 1,
  );
  const [versionNote, setVersionNote] = useState(
    existingRecipe ? (existingRecipe.recipeVersion.version_note ?? '') : '',
  );
  const [effectiveAt, setEffectiveAt] = useState(() => localDateTimeInput());
  const [showVersionOptions, setShowVersionOptions] = useState(false);

  const [components, setComponents] = useState<FormComponent[]>(() => {
    if (existingRecipe && existingRecipe.components.length > 0) {
      return existingRecipe.components.map((c, index) => ({
        tempId: `existing-${index}`,
        ingredientId: c.insumo_id,
        // Legacy rows carry a NULL ingredient_name (the write path never
        // persisted it). The name is resolved from the referenced insumo /
        // sub-recipe product so the operator sees WHICH ingredient the row
        // is, and the round trip no longer sends an empty name back.
        ingredientName:
          c.ingredient_name ??
          insumos.find((i) => i.id === c.insumo_id)?.name ??
          compoundProducts.find((p) => p.id === c.insumo_id)?.name ??
          '',
        ingredientType: c.ingredient_type as IngredientType,
        grossQuantity: Number(c.gross_quantity),
        technicalShrinkPct: Number(c.technical_shrink_pct),
        referenceVersionId: c.reference_version_id ?? null,
        // Legacy recipe rows carry component_uom NULL: resolve the insumo's
        // consumption UOM so the field shows the real unit and the component
        // can be saved (R15/S12). SUB_RECIPE ids never match the find, so
        // they keep null.
        componentUom:
          c.component_uom ??
          insumos.find((i) => i.id === c.insumo_id)?.consumptionUom ??
          null,
      }));
    }
    return [];
  });

  const [ingredientSearchByTempId, setIngredientSearchByTempId] = useState<
    Record<string, string>
  >({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isBusy = createRecipeVersion.isPending || isSubmitting;

  const insumoById = useMemo(() => {
    const map = new Map<string, Insumo>();
    for (const insumo of insumos) {
      map.set(insumo.id, insumo);
    }
    return map;
  }, [insumos]);

  const compoundById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of compoundProducts) {
      map.set(product.id, product);
    }
    return map;
  }, [compoundProducts]);

  const allIngredientOptions = useMemo(() => {
    const options: {
      id: string;
      name: string;
      label: string;
      hint: string;
      type: IngredientType;
    }[] = [];

    insumos
      .filter((i) => i.is_active)
      .forEach((i) => {
        const uom = i.consumptionUom ?? '';
        options.push({
          id: i.id,
          name: i.name,
          label: uom ? `${i.name} (${uom})` : i.name,
          hint: uom ? `Insumo · ${uom}` : 'Insumo',
          type: 'INSUMO',
        });
      });

    compoundProducts
      .filter((p) => p.is_active)
      .forEach((p) => {
        options.push({
          id: p.id,
          name: p.name,
          label: `${p.name} (Sub-receta)`,
          hint: 'Sub-receta',
          type: 'SUB_RECIPE',
        });
      });

    return options;
  }, [insumos, compoundProducts]);

  const lineCostByTempId = useMemo(() => {
    const result = new Map<string, LineCostResult>();

    for (const c of components) {
      if (!c.ingredientId || !Number.isFinite(c.grossQuantity) || c.grossQuantity <= 0) {
        result.set(c.tempId, {
          costNio: null,
          convertedBaseQty: null,
          baseUom: null,
          missingReason: null,
        });
        continue;
      }

      if (c.ingredientType === 'INSUMO') {
        const insumo = insumoById.get(c.ingredientId);
        const baseUom = insumo?.consumptionUom ?? null;
        const unitCost = insumo?.averageCost ?? 0;
        const effectiveUom = c.componentUom ?? baseUom;
        const convertedBaseQty =
          effectiveUom && baseUom
            ? convertBetweenUoms(c.grossQuantity, effectiveUom, baseUom, uomCatalog)
            : c.grossQuantity;

        if (!insumo || !Number.isFinite(unitCost) || unitCost <= 0) {
          result.set(c.tempId, {
            costNio: null,
            convertedBaseQty,
            baseUom,
            missingReason: 'Sin costo registrado',
          });
          continue;
        }

        if (convertedBaseQty == null) {
          result.set(c.tempId, {
            costNio: null,
            convertedBaseQty: null,
            baseUom,
            missingReason: 'Sin equivalencia de unidad',
          });
          continue;
        }

        result.set(c.tempId, {
          costNio: convertedBaseQty * unitCost,
          convertedBaseQty,
          baseUom,
          missingReason: null,
        });
      } else {
        const subCost = recipeCostByProductId?.[c.ingredientId];
        if (typeof subCost !== 'number' || !Number.isFinite(subCost) || subCost <= 0) {
          result.set(c.tempId, {
            costNio: null,
            convertedBaseQty: null,
            baseUom: null,
            missingReason: 'Costo de sub-receta no disponible',
          });
          continue;
        }
        result.set(c.tempId, {
          costNio: c.grossQuantity * subCost,
          convertedBaseQty: null,
          baseUom: null,
          missingReason: null,
        });
      }
    }

    return result;
  }, [components, insumoById, recipeCostByProductId, uomCatalog]);

  const costSummary = useMemo(() => {
    let batchCostNio = 0;
    let missingCostCount = 0;
    let pricedCount = 0;

    for (const c of components) {
      if (!c.ingredientId || !Number.isFinite(c.grossQuantity) || c.grossQuantity <= 0) {
        continue;
      }
      const line = lineCostByTempId.get(c.tempId);
      if (line?.costNio != null && Number.isFinite(line.costNio)) {
        batchCostNio += line.costNio;
        pricedCount += 1;
      } else {
        missingCostCount += 1;
      }
    }

    const hasValidYield = Number.isFinite(yieldQuantity) && yieldQuantity > 0;
    const unitCostNio = hasValidYield ? batchCostNio / yieldQuantity : null;
    const hasSellPrice =
      typeof sellPrice === 'number' && Number.isFinite(sellPrice) && sellPrice > 0;
    const canShowMargin =
      hasSellPrice &&
      unitCostNio != null &&
      missingCostCount === 0 &&
      pricedCount > 0;
    const marginNio = canShowMargin ? sellPrice - unitCostNio : null;
    const marginPct =
      canShowMargin && marginNio != null ? (marginNio / sellPrice) * 100 : null;

    return {
      batchCostNio,
      unitCostNio,
      missingCostCount,
      pricedCount,
      hasSellPrice,
      marginNio,
      marginPct,
    };
  }, [components, lineCostByTempId, yieldQuantity, sellPrice]);

  const addComponent = () => {
    const newComponent: FormComponent = {
      tempId: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ingredientId: '',
      ingredientName: '',
      ingredientType: 'INSUMO',
      grossQuantity: 0,
      technicalShrinkPct: 0,
      referenceVersionId: null,
      componentUom: null,
    };
    setComponents((prev) => [...prev, newComponent]);
  };

  const removeComponent = (tempId: string) => {
    setComponents((prev) => prev.filter((c) => c.tempId !== tempId));
    setIngredientSearchByTempId((prev) => {
      if (!(tempId in prev)) return prev;
      const next = { ...prev };
      delete next[tempId];
      return next;
    });
  };

  const updateComponent = (
    tempId: string,
    field: keyof FormComponent,
    value: FormComponent[keyof FormComponent],
  ) => {
    // Functional updater, never the render-captured `components`: handlers
    // chain 2-5 updates of the same component inside one event, and with the
    // flat capture only the last write survived (R15).
    setComponents((prev) =>
      prev.map((c) => (c.tempId === tempId ? { ...c, [field]: value } : c)),
    );
    // Clear error for this field
    setErrors((prev) => {
      const newErrors = { ...prev };
      delete newErrors[`${tempId}-${field}`];
      return newErrors;
    });
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!yieldQuantity || yieldQuantity <= 0) {
      newErrors.yieldQuantity = 'El rendimiento debe ser mayor a 0';
    }

    if (components.length === 0) {
      newErrors.components = 'Debe agregar al menos un ingrediente';
    }

    components.forEach((c, index) => {
      if (!c.ingredientId) {
        newErrors[`${c.tempId}-ingredientId`] =
          `Seleccione un ingrediente para la fila ${index + 1}`;
      }
      if (!c.grossQuantity || c.grossQuantity <= 0) {
        newErrors[`${c.tempId}-grossQuantity`] =
          'La cantidad bruta debe ser mayor a 0';
      }
      if (c.technicalShrinkPct < 0 || c.technicalShrinkPct >= 100) {
        newErrors[`${c.tempId}-technicalShrinkPct`] =
          'La merma debe ser entre 0 y 99.99%';
      }
      if (c.ingredientType === 'INSUMO' && !c.componentUom) {
        newErrors[`${c.tempId}-componentUom`] = 'Seleccione la unidad de medida';
      }
    });

    // Check for duplicate ingredients
    const ingredientIds = components.map((c) => c.ingredientId).filter(Boolean);
    const uniqueIds = new Set(ingredientIds);
    if (ingredientIds.length !== uniqueIds.size) {
      newErrors.duplicate = 'No puede haber ingredientes duplicados';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      toast({
        title: 'Error de validación',
        description: 'Revise los campos marcados',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await createRecipeVersion.mutateAsync({
        productId,
        input: {
          productId,
          productName,
          versionNumber,
          yieldQuantity,
          // Keep submitting the existing version shrink (or 0 for new) without
          // exposing the dead version-level field in the UI.
          technicalShrinkPct: existingRecipe?.recipeVersion.technical_shrink_pct ?? 0,
          versionNote: versionNote || null,
          effectiveAt: effectiveAt || null,
          components: components.map((c) => ({
            ingredientId: c.ingredientId,
            ingredientName: c.ingredientName,
            ingredientType: c.ingredientType,
            grossQuantity: c.grossQuantity,
            technicalShrinkPct: c.technicalShrinkPct,
            referenceVersionId: c.referenceVersionId,
            componentUom: c.componentUom,
          })),
        },
      });

      // §19.2: the success feedback states WHAT happened; "Éxito" is a
      // generic label for a specific fact.
      toast({
        variant: 'success',
        title: 'Receta guardada',
        description: `La receta v${versionNumber} de ${productName} quedó vigente con ${components.length} ingrediente${components.length !== 1 ? 's' : ''}.`,
      });
      onSuccess();
    } catch (err: unknown) {
      toast({
        title: 'Error al guardar receta',
        description: getApiErrorMessage(err, 'No se pudo crear la receta'),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const getComponentUom = (ingredientId: string): string | null => {
    return insumoById.get(ingredientId)?.consumptionUom ?? null;
  };

  const handleIngredientTypeChange = (tempId: string, type: IngredientType) => {
    updateComponent(tempId, 'ingredientType', type);
    // Reset ingredient when type changes
    updateComponent(tempId, 'ingredientId', '');
    updateComponent(tempId, 'ingredientName', '');
    updateComponent(tempId, 'componentUom', null);
    updateComponent(tempId, 'referenceVersionId', null);
  };

  const handleIngredientPick = (tempId: string, selectedId: string) => {
    if (!selectedId) {
      updateComponent(tempId, 'ingredientId', '');
      updateComponent(tempId, 'ingredientName', '');
      updateComponent(tempId, 'componentUom', null);
      updateComponent(tempId, 'referenceVersionId', null);
      return;
    }

    const option = allIngredientOptions.find((o) => o.id === selectedId);
    updateComponent(tempId, 'ingredientId', selectedId);
    updateComponent(tempId, 'ingredientName', option ? option.name : '');
    // Clear active search so the picker collapses into the compact selected chip.
    setIngredientSearchByTempId((prev) => ({ ...prev, [tempId]: '' }));
    // Keep the Tipo <-> ingredient pair consistent: the type derives from the
    // chosen option and the unit and reference version are recomputed (R15).
    if (option) {
      updateComponent(tempId, 'ingredientType', option.type);
      updateComponent(
        tempId,
        'componentUom',
        option.type === 'INSUMO' ? getComponentUom(selectedId) : null,
      );
    }
    updateComponent(tempId, 'referenceVersionId', null);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 min-w-0">
      {/* Compact Version Summary Bar */}
      <div className="rounded-lg border bg-muted/30 px-3 py-2.5 sm:px-4 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="text-sm text-foreground font-medium min-w-0 break-words">
            Versión {versionNumber} · Rinde {formatNumber(yieldQuantity)} und · Vigencia{' '}
            {formatEffectiveSummary(effectiveAt)}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowVersionOptions((prev) => !prev)}
            aria-expanded={showVersionOptions}
            className="h-8 px-2 text-xs shrink-0"
          >
            Opciones de versión
            {showVersionOptions ? (
              <ChevronUp className="ml-1 h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="ml-1 h-3.5 w-3.5" />
            )}
          </Button>
        </div>

        {existingRecipe && (
          // §22: the edit flow must make its scope clear. Saving does not
          // rewrite the live recipe: it publishes a NEW version and the
          // previous one stays as history (it stops being consumed, but it
          // is never deleted — the recipe versions are the DGI/audit trail).
          <p
            className="text-xs text-muted-foreground"
            data-testid="recipe-form-edit-scope"
          >
            Al guardar se publica la versión {versionNumber}. La versión anterior
            queda como historial y deja de consumirse; ninguna versión se borra.
          </p>
        )}

        {showVersionOptions && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t min-w-0">
            <div className="min-w-0">
              <Label htmlFor="versionNumber">Número de Versión *</Label>
              <Input
                id="versionNumber"
                type="number"
                value={versionNumber}
                onChange={(e) => setVersionNumber(Number(e.target.value))}
                min={1}
                disabled={!!existingRecipe}
                className="mt-1"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="yieldQuantity">Rendimiento (und/lote) *</Label>
              <Input
                id="yieldQuantity"
                type="number"
                value={yieldQuantity}
                onChange={(e) => setYieldQuantity(Number(e.target.value))}
                min={0.01}
                step={0.01}
                className="mt-1"
                aria-invalid={!!errors.yieldQuantity}
                aria-describedby={
                  errors.yieldQuantity ? 'yieldQuantity-error' : undefined
                }
              />
              {errors.yieldQuantity && (
                <p
                  id="yieldQuantity-error"
                  className="text-xs text-destructive mt-1"
                >
                  {errors.yieldQuantity}
                </p>
              )}
            </div>
            <div className="min-w-0">
              <Label htmlFor="effectiveAt">Fecha de Vigencia *</Label>
              <Input
                id="effectiveAt"
                type="datetime-local"
                value={effectiveAt}
                onChange={(e) => setEffectiveAt(e.target.value)}
                className="mt-1"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="versionNote">Notas de Versión</Label>
              <Input
                id="versionNote"
                value={versionNote}
                onChange={(e) => setVersionNote(e.target.value)}
                placeholder="Ej: Ajuste de proporciones..."
                className="mt-1"
              />
            </div>
          </div>
        )}
      </div>

      {/* Live Cost & Gross Margin Summary Bar */}
      <div
        className="rounded-lg border bg-card p-3 sm:p-4 space-y-2 min-w-0"
        data-testid="recipe-live-cost-summary"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 min-w-0">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Costo lote</p>
            <p className="text-sm sm:text-base font-semibold tabular-nums text-foreground">
              {costSummary.pricedCount > 0
                ? formatCurrency(costSummary.batchCostNio)
                : '—'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Costo unitario</p>
            <p className="text-sm sm:text-base font-semibold tabular-nums text-foreground">
              {costSummary.pricedCount > 0 && costSummary.unitCostNio != null
                ? formatCurrency(costSummary.unitCostNio)
                : '—'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Precio venta</p>
            <p className="text-sm sm:text-base font-semibold tabular-nums text-foreground">
              {costSummary.hasSellPrice && sellPrice != null
                ? formatCurrency(sellPrice)
                : '—'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Margen bruto</p>
            <p className="text-sm sm:text-base font-semibold tabular-nums text-foreground">
              {costSummary.marginNio != null && costSummary.marginPct != null
                ? `${formatCurrency(costSummary.marginNio)} (${formatNumber(costSummary.marginPct)}%)`
                : '—'}
            </p>
          </div>
        </div>

        {costSummary.missingCostCount > 0 && (
          <div className="flex items-center gap-1.5 pt-1">
            <Badge
              variant="outline"
              className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-normal text-xs whitespace-normal"
              data-testid="recipe-cost-incomplete-badge"
            >
              <AlertTriangle className="h-3.5 w-3.5 mr-1 shrink-0" />
              Costo incompleto · {costSummary.missingCostCount}{' '}
              {costSummary.missingCostCount === 1
                ? 'ingrediente sin costo'
                : 'ingredientes sin costo'}
            </Badge>
          </div>
        )}
      </div>

      {/* Ingredients Card */}
      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 p-4 sm:p-6">
          <CardTitle className="text-base sm:text-lg">Ingredientes</CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addComponent}
            disabled={isBusy}
          >
            <Plus className="h-4 w-4 mr-1" />
            Agregar Ingrediente
          </Button>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          {errors.yieldQuantity && !showVersionOptions && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{errors.yieldQuantity}</AlertDescription>
            </Alert>
          )}

          {errors.components && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{errors.components}</AlertDescription>
            </Alert>
          )}

          {errors.duplicate && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{errors.duplicate}</AlertDescription>
            </Alert>
          )}

          {components.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No hay ingredientes agregados</p>
              <p className="text-sm">
                Haga clic en &quot;Agregar Ingrediente&quot; para comenzar
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {components.map((component, index) => {
                const searchTerm =
                  ingredientSearchByTempId[component.tempId] ?? '';
                const normalizedTerm = searchTerm.trim().toLowerCase();
                const searchOptions: EntitySearchOption[] =
                  allIngredientOptions
                    .filter((opt) => {
                      if (!normalizedTerm) return true;
                      return (
                        opt.name.toLowerCase().includes(normalizedTerm) ||
                        opt.label.toLowerCase().includes(normalizedTerm) ||
                        opt.hint.toLowerCase().includes(normalizedTerm)
                      );
                    })
                    .map((opt) => ({
                      id: opt.id,
                      label: opt.label,
                      hint: opt.hint,
                    }));

                const selectedInsumo =
                  component.ingredientType === 'INSUMO'
                    ? insumoById.get(component.ingredientId)
                    : undefined;
                const selectedCompound =
                  component.ingredientType === 'SUB_RECIPE'
                    ? compoundById.get(component.ingredientId)
                    : undefined;
                const selectedFallbackLabel =
                  component.ingredientName ||
                  selectedInsumo?.name ||
                  selectedCompound?.name ||
                  undefined;

                const compatibleUoms =
                  component.ingredientType === 'INSUMO'
                    ? getCompatibleUomOptions(
                        selectedInsumo?.consumptionUom,
                        uomCatalog,
                      )
                    : [];

                const lineCost = lineCostByTempId.get(component.tempId);
                const showConvertedEquivalent =
                  component.ingredientType === 'INSUMO' &&
                  selectedInsumo?.consumptionUom &&
                  component.componentUom &&
                  normalizeUomCode(component.componentUom) !==
                    normalizeUomCode(selectedInsumo.consumptionUom);

                return (
                  <div
                    key={component.tempId}
                    data-testid={`recipe-component-row-${index}`}
                    className="border rounded-lg p-3 sm:p-4 space-y-4 bg-card min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-muted-foreground">
                          #{index + 1}
                        </span>
                        <Badge variant="outline">
                          {component.ingredientType === 'INSUMO'
                            ? 'Insumo'
                            : 'Sub-receta'}
                        </Badge>
                        {lineCost?.costNio != null && (
                          <span className="text-xs font-medium tabular-nums text-muted-foreground">
                            {formatCurrency(lineCost.costNio)}
                          </span>
                        )}
                        {lineCost?.missingReason && (
                          <span className="text-xs text-amber-700 dark:text-amber-300">
                            {lineCost.missingReason}
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive shrink-0"
                        onClick={() => removeComponent(component.tempId)}
                        disabled={isBusy}
                        aria-label="Eliminar ingrediente"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 min-w-0">
                      <div className="md:col-span-6 min-w-0">
                        {component.ingredientId && !searchTerm ? (
                          <div className="space-y-1.5">
                            <Label htmlFor={`ingredient-${component.tempId}`}>
                              Ingrediente *
                            </Label>
                            <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm min-w-0">
                              <span className="truncate font-medium text-foreground">
                                Seleccionado: {selectedFallbackLabel}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={isBusy}
                                onClick={() =>
                                  handleIngredientPick(component.tempId, '')
                                }
                                className="h-6 px-2 text-xs shrink-0 text-muted-foreground hover:text-foreground"
                              >
                                Cambiar
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <EntitySearchSelect
                            inputId={`ingredient-${component.tempId}`}
                            label="Ingrediente *"
                            value={component.ingredientId}
                            selectedLabel={selectedFallbackLabel}
                            onChange={(selectedId) =>
                              handleIngredientPick(component.tempId, selectedId)
                            }
                            options={searchOptions}
                            search={searchTerm}
                            onSearchChange={(term) =>
                              setIngredientSearchByTempId((prev) => ({
                                ...prev,
                                [component.tempId]: term,
                              }))
                            }
                            emptyMessage="No hay insumos o sub-recetas activos disponibles."
                            placeholder="Buscar insumo o sub-receta..."
                            disabled={isBusy}
                          />
                        )}
                        {errors[`${component.tempId}-ingredientId`] && (
                          <p className="text-sm text-destructive mt-1">
                            {errors[`${component.tempId}-ingredientId`]}
                          </p>
                        )}
                      </div>

                      <div className="md:col-span-3 min-w-0">
                        <Label htmlFor={`ingredientType-${component.tempId}`}>
                          Tipo
                        </Label>
                        <Select
                          value={component.ingredientType}
                          onValueChange={(value) => {
                            // Same synthetic '' guard as the ingredient select (R15).
                            if (!value) return;
                            handleIngredientTypeChange(
                              component.tempId,
                              value as IngredientType,
                            );
                          }}
                        >
                          <SelectTrigger
                            id={`ingredientType-${component.tempId}`}
                            className="mt-2"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {INGREDIENT_TYPES.map((type) => (
                              <SelectItem key={type.id} value={type.id}>
                                {type.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {component.ingredientType === 'INSUMO' && (
                        <div className="md:col-span-3 min-w-0">
                          <Label htmlFor={`componentUom-${component.tempId}`}>
                            Unidad de Medida
                          </Label>
                          <Select
                            value={
                              compatibleUoms.find(
                                (opt) =>
                                  normalizeUomCode(opt.code) ===
                                  normalizeUomCode(component.componentUom ?? ''),
                              )?.code ??
                              component.componentUom ??
                              ''
                            }
                            onValueChange={(value) => {
                              // Ignore synthetic empty values emitted by Radix.
                              if (value) {
                                updateComponent(
                                  component.tempId,
                                  'componentUom',
                                  value,
                                );
                              }
                            }}
                            disabled={!component.ingredientId}
                          >
                            <SelectTrigger
                              id={`componentUom-${component.tempId}`}
                              className="mt-2"
                              aria-invalid={
                                !!errors[`${component.tempId}-componentUom`]
                              }
                            >
                              <SelectValue placeholder="Seleccione unidad..." />
                            </SelectTrigger>
                            <SelectContent>
                              {!component.ingredientId ? (
                                <SelectItem value="__none__" disabled>
                                  Seleccione ingrediente primero
                                </SelectItem>
                              ) : compatibleUoms.length > 0 ? (
                                compatibleUoms.map((opt) => (
                                  <SelectItem key={opt.code} value={opt.code}>
                                    {opt.label}
                                  </SelectItem>
                                ))
                              ) : (
                                <SelectItem value="__missing__" disabled>
                                  Sin unidad de consumo registrada
                                </SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                          {showConvertedEquivalent && (
                            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                              {lineCost?.convertedBaseQty != null
                                ? `= ${formatNumber(lineCost.convertedBaseQty)} ${selectedInsumo.consumptionUom}`
                                : `Sin equivalencia a ${selectedInsumo.consumptionUom}`}
                            </p>
                          )}
                          {errors[`${component.tempId}-componentUom`] && (
                            <p className="text-sm text-destructive mt-1">
                              {errors[`${component.tempId}-componentUom`]}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <Separator />

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 min-w-0">
                      <div className="min-w-0">
                        <Label htmlFor={`grossQuantity-${component.tempId}`}>
                          Cantidad Bruta *
                        </Label>
                        <Input
                          id={`grossQuantity-${component.tempId}`}
                          type="number"
                          value={component.grossQuantity}
                          onChange={(e) =>
                            updateComponent(
                              component.tempId,
                              'grossQuantity',
                              Number(e.target.value),
                            )
                          }
                          min={0.0001}
                          step={0.0001}
                          className="mt-1"
                          aria-invalid={
                            !!errors[`${component.tempId}-grossQuantity`]
                          }
                          aria-describedby={
                            errors[`${component.tempId}-grossQuantity`]
                              ? `${component.tempId}-grossQuantity-error`
                              : undefined
                          }
                        />
                        {errors[`${component.tempId}-grossQuantity`] && (
                          <p
                            id={`${component.tempId}-grossQuantity-error`}
                            className="text-sm text-destructive mt-1"
                          >
                            {errors[`${component.tempId}-grossQuantity`]}
                          </p>
                        )}
                      </div>

                      <div className="min-w-0">
                        <Label htmlFor={`technicalShrinkPct-${component.tempId}`}>
                          Merma Técnica (%) *
                        </Label>
                        <Input
                          id={`technicalShrinkPct-${component.tempId}`}
                          type="number"
                          value={component.technicalShrinkPct}
                          onChange={(e) =>
                            updateComponent(
                              component.tempId,
                              'technicalShrinkPct',
                              Number(e.target.value),
                            )
                          }
                          min={0}
                          max={99.99}
                          step={0.01}
                          className="mt-1"
                          aria-invalid={
                            !!errors[`${component.tempId}-technicalShrinkPct`]
                          }
                          aria-describedby={
                            errors[`${component.tempId}-technicalShrinkPct`]
                              ? `${component.tempId}-technicalShrinkPct-error`
                              : undefined
                          }
                        />
                        {errors[`${component.tempId}-technicalShrinkPct`] && (
                          <p
                            id={`${component.tempId}-technicalShrinkPct-error`}
                            className="text-sm text-destructive mt-1"
                          >
                            {errors[`${component.tempId}-technicalShrinkPct`]}
                          </p>
                        )}
                      </div>

                      {component.ingredientType === 'SUB_RECIPE' &&
                        component.ingredientId && (
                          <div className="min-w-0">
                            <ReferenceVersionSelect
                              inputId={`referenceVersionId-${component.tempId}`}
                              productId={component.ingredientId}
                              value={component.referenceVersionId ?? null}
                              onChange={(versionId) =>
                                updateComponent(
                                  component.tempId,
                                  'referenceVersionId',
                                  versionId === '' ? null : versionId,
                                )
                              }
                            />
                          </div>
                        )}
                    </div>

                    <div className="text-xs text-muted-foreground pt-2 border-t tabular-nums">
                      <strong>Cantidad neta por unidad:</strong>{' '}
                      {formatNumber(
                        yieldQuantity > 0
                          ? (component.grossQuantity *
                              (1 - component.technicalShrinkPct / 100)) /
                              yieldQuantity
                          : 0,
                      )}{' '}
                      {component.componentUom || 'un'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-4 border-t">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isBusy}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={isBusy}>
          {isBusy
            ? 'Guardando...'
            : existingRecipe
              ? 'Actualizar Receta'
              : 'Crear Receta'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Round-2 §17.6 slice S5: the governed selector for a SUB_RECIPE component's
 * reference recipe version. Lives as its own component because the versions
 * query hangs off the ingredient's product id and hooks cannot live in the
 * parent's `.map()`.
 *
 * The first option is always "Sin versión de referencia" (an explicit null,
 * the contract RecipeForm already stores when the field is cleared); the
 * versions themselves are historical references — an unpublished or
 * deactivated version is still a legitimate reference for a sub-recipe that
 * was built against it, so all of them render, newest first.
 */
function ReferenceVersionSelect({
  inputId,
  productId,
  value,
  onChange,
}: {
  inputId: string;
  productId: string;
  value: string | null;
  onChange: (versionId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const { data, isLoading, isError, refetch } = useRecipeVersions(productId);

  const options = [
    { id: '', label: 'Sin versión de referencia' },
    ...(data ?? []).map((version) => ({
      id: version.id,
      label: `Versión ${version.version_number}${
        version.is_active ? ' · vigente' : ' · histórica'
      }${version.version_note ? ` · ${version.version_note}` : ''}`,
    })),
  ].filter((option) =>
    // The versions surface returns the full list (rows are never deleted),
    // so the §17.6 textual search filters here across the composed columns.
    option.label.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <EntitySearchSelect
      inputId={inputId}
      label="Versión de Referencia"
      value={value ?? ''}
      onChange={onChange}
      options={options}
      search={search}
      onSearchChange={setSearch}
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      emptyMessage="Este producto no tiene versiones de receta todavía."
      placeholder="Buscar por número, nota o vigencia..."
    />
  );
}
