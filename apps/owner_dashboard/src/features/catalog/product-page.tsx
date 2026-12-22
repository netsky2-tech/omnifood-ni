import { useState, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Edit2, Trash2, X, RotateCcw } from "lucide-react";
import {
  usePaginatedProducts,
  useCreateProduct,
  useUpdateProduct,
  useDeactivateProduct,
} from "./use-product";
import {
  PRODUCT_TYPES,
  CREATE_TYPE_ANSWERS,
  productFormSchema,
  type ProductType,
  type StoredProductType,
  type Product,
  type ProductFormValues,
  type CreateProductInput,
} from "./product-types";
import { useCatalogValues } from "./use-catalog";
import type { CatalogType } from "./types";
import { ProductImageField } from "./product-image-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error";
import { toFiniteNumber } from "@/lib/numeric";
import { toast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";

type TabId = ProductType;

const TABS: { id: TabId; label: string }[] = PRODUCT_TYPES;

interface StatusBadgeTone {
  label: string;
  className: string;
  dotClassName: string;
}

/** §26, §46: Status badges carry dual-channel signaling (dot + label) with high contrast. */
export const PRODUCT_STATUS_BADGES: Record<"active" | "inactive", StatusBadgeTone> = {
  active: {
    label: "Activo",
    className:
      "border-emerald-700 bg-emerald-700 text-white font-medium",
    dotClassName: "bg-emerald-300",
  },
  inactive: {
    label: "Inactivo",
    className:
      "border-transparent bg-muted text-muted-foreground font-medium",
    dotClassName: "bg-muted-foreground",
  },
};

export function ProductStatusBadge({ isActive }: { isActive: boolean }) {
  const tone = isActive
    ? PRODUCT_STATUS_BADGES.active
    : PRODUCT_STATUS_BADGES.inactive;
  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs shadow-2xs transition-colors",
        tone.className,
      )}
      data-testid="product-status-badge"
    >
      <span
        aria-hidden="true"
        className={cn("h-1.5 w-1.5 shrink-0 rounded-full", tone.dotClassName)}
      />
      {tone.label}
    </Badge>
  );
}

function SummaryCard({
  label,
  count,
  toneClassName,
}: {
  label: string;
  count: number | string;
  toneClassName?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3 shadow-xs">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          toneClassName ?? "text-foreground",
        )}
      >
        {count}
      </p>
    </div>
  );
}

/** Reuses PRODUCT_TYPES labels; only the legacy stored value needs its own honest label. */
function storedTypeLabel(type: StoredProductType): string {
  return (
    PRODUCT_TYPES.find((t) => t.id === type)?.label ?? "Preparado (tipo heredado)"
  );
}

/**
 * Types whose recipe consumes ingredients and moves stock on sale, mirroring
 * the backend consumption effect set in
 * `apps/admin_backend/src/modules/inventory/sale-inventory-outcome.service.ts`.
 * Editing a product OUT of this set orphans its recipe (it stops consuming
 * ingredients and stops moving stock), so it requires explicit confirmation —
 * regardless of which non-recipe type is selected as the destination.
 */
const RECIPE_BEARING_TYPES = ["COMPOUND", "PREPARED"] as const;
type RecipeBearingType = (typeof RECIPE_BEARING_TYPES)[number];

function isRecipeBearingType(type: StoredProductType): type is RecipeBearingType {
  return (RECIPE_BEARING_TYPES as readonly string[]).includes(type);
}

function ProductTable({
  productType,
  onEdit,
  onDeactivate,
  onReactivate,
  reactivatePending = false,
}: {
  productType: ProductType;
  onEdit: (product: Product) => void;
  onDeactivate: (product: Product) => void;
  onReactivate: (product: Product) => void;
  reactivatePending?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 25;

  const { data, isLoading, error } = usePaginatedProducts({
    productType,
    includeInactive: true,
    page: currentPage,
    pageSize: PAGE_SIZE,
    search: search.trim() ? search.trim() : undefined,
  });

  if (isLoading && !data) return <LoadingState message="Cargando productos..." />;
  if (error) return <EmptyState message="Error al cargar productos" />;
  if (!data || (data.total === 0 && !search.trim()))
    return <EmptyState message="Sin productos en esta categoría" />;

  const paginated = data.data ?? [];
  const total = data.total ?? 0;
  const totalPages = data.totalPages ?? 1;
  const safePage = data.page ?? currentPage;

  return (
    <div className="space-y-4">
      {/* §41 Summary -> Detail: executive metric counts before the table rows */}
      <div
        className="grid gap-3 grid-cols-2 sm:grid-cols-4"
        data-testid="product-summary-cards"
        aria-label="Resumen de productos"
      >
        <SummaryCard label="Total" count={total} />
        <SummaryCard
          label="Activos"
          count={paginated.filter((p) => p.is_active).length}
          toneClassName="text-emerald-700"
        />
        <SummaryCard
          label="Inactivos"
          count={paginated.filter((p) => !p.is_active).length}
          toneClassName="text-muted-foreground"
        />
        <SummaryCard
          label="Con Receta"
          count={paginated.filter((p) => isRecipeBearingType(p.product_type)).length}
          toneClassName="text-primary"
        />
      </div>

      <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between p-3 border-b border-border bg-muted/20">
        <div className="relative w-full max-w-xs">
          <Input
            placeholder="Buscar por nombre o UOM..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            className="max-w-xs h-9 text-xs pr-8"
            aria-label="Buscar productos"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setCurrentPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <span className="text-xs text-muted-foreground">
          {search.trim()
            ? `Encontrados: ${total} productos`
            : `Total: ${total} productos`}
        </span>
      </div>

      <div className="overflow-x-auto w-full">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-border bg-muted/60">
              <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                Nombre
              </th>
              <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                UOM
              </th>
              <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                Precio
              </th>
              <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                Stock
              </th>
              <th className="px-4 py-3 text-center font-semibold uppercase text-xs text-muted-foreground">
                Estado
              </th>
              <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                Acciones
              </th>
            </tr>
          </thead>
          <tbody>
            {paginated.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-6 text-xs text-muted-foreground">
                  No se encontraron productos coincidentes con "{search}"
                </td>
              </tr>
            ) : (
              paginated.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 shrink-0 rounded-md border border-border/60 bg-muted/30 overflow-hidden flex items-center justify-center shadow-2xs">
                        {p.image_url ? (
                          <img
                            src={p.image_url}
                            alt={p.name}
                            data-testid="product-table-thumbnail"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span
                            data-testid="product-table-monogram"
                            className="font-semibold text-xs text-muted-foreground uppercase"
                          >
                            {p.name.trim().slice(0, 2).toUpperCase() || "—"}
                          </span>
                        )}
                      </div>
                      <span className="font-medium text-foreground">{p.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{p.uom}</td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-foreground">
                    C${toFiniteNumber(p.sellPrice).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {p.product_type === "SIMPLE" &&
                    p.inventory_policy !== "DIRECT_STOCK" ? (
                      <span
                        className="text-xs text-muted-foreground"
                        title="Sin control de existencias"
                      >
                        Sin control
                      </span>
                    ) : (
                      toFiniteNumber(p.stock).toFixed(2)
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <ProductStatusBadge isActive={p.is_active} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onEdit(p)}
                        className="h-8 px-2 text-primary"
                      >
                        <Edit2 className="h-3.5 w-3.5 mr-1" />
                        Editar
                      </Button>
                      {p.is_active ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onDeactivate(p)}
                          className="h-8 px-2 text-destructive hover:text-destructive hover:bg-destructive-50"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-1" />
                          Desactivar
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onReactivate(p)}
                          disabled={reactivatePending}
                          className="h-8 px-2 text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5 mr-1" />
                          Reactivar
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-card">
          <span className="text-xs text-muted-foreground">
            Página {safePage} de {totalPages}
          </span>
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="h-8 text-xs"
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 text-xs"
            >
              Siguiente
            </Button>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}

function ProductDialog({
  productType,
  product,
  open,
  onClose,
  onCreated,
}: {
  productType: ProductType;
  product?: Product;
  open: boolean;
  onClose: () => void;
  /** Issue #618 (C2): called with the created type so the page can switch
   * to the tab that shows the new product. Display state only. */
  onCreated?: (type: ProductType) => void;
}) {
  const isEdit = !!product;
  const createMutation = useCreateProduct();
  const updateMutation = useUpdateProduct();

  // The UoM and category selects offer the ACTIVE catalog values only. The
  // dialog used to load them with `includeInactive=true`, so a deactivated
  // unit or category still showed up in the dropdowns ("los select no
  // filtran por estado"). A product that already stores a deactivated value
  // keeps it visible through the synthetic "(valor actual)" entry below, so
  // the edit never hides what is saved.
  const { data: uomValues } = useCatalogValues("UOM" as CatalogType);
  const { data: categoryValues } = useCatalogValues(
    "SALES_PRODUCT_CATEGORY" as CatalogType,
  );

  // Unit B (form sweep): the app owns validation through the zod schema in
  // product-types.ts (single source of operator feedback). The native HTML
  // constraints this dialog used to rely on (name: required + maxLength;
  // uom: required; sellPrice: step + min) only ran inside the browser's
  // constraint validation: the balloon replaced the app's Spanish inline
  // errors, and any submit not coming from the button (e.g. a programmatic
  // requestSubmit()) bypassed the guard entirely.
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: product?.name ?? "",
      uom: product?.uom ?? "",
      sellPrice: product ? toFiniteNumber(product.sellPrice) : 0,
    },
  });
  const name = watch("name");
  const uom = watch("uom");
  const sellPrice = watch("sellPrice");

  const [categoryCode, setCategoryCode] = useState(
    product?.category_code ?? "",
  );
  const [imageUrl, setImageUrl] = useState<string | null>(
    product?.image_url ?? null,
  );
  const [isPerishable, setIsPerishable] = useState(
    product?.is_perishable ?? false,
  );
  const [trackDirectStock, setTrackDirectStock] = useState(
    isEdit ? product?.inventory_policy === "DIRECT_STOCK" : false,
  );
  const [purchaseUom, setPurchaseUom] = useState(
    isEdit ? product?.purchaseUom ?? "" : "",
  );
  const [conversionFactor, setConversionFactor] = useState(
    isEdit && product?.conversionFactor != null
      ? String(product.conversionFactor)
      : "1",
  );
  const [editType, setEditType] = useState<StoredProductType>(
    product?.product_type ?? productType,
  );
  // Issue #618: creation must ask whether the item is prepared with
  // ingredients instead of inheriting the active tab's type. No default:
  // `null` means unanswered, which blocks submit until answered.
  const [createTypeAnswer, setCreateTypeAnswer] = useState<ProductType | null>(
    null,
  );
  const [awaitingTypeChangeConfirm, setAwaitingTypeChangeConfirm] =
    useState(false);
  const [error, setError] = useState<string | null>(null);

  /** UOM options plus an honest synthetic entry when the saved value is not
   * in the active catalog (§34: display the real stored value, never a blank
   * that lies about what will be saved). */
  const uomOptions = (() => {
    const values = uomValues ?? [];
    if (
      isEdit &&
      product?.uom &&
      !values.some((v) => v.code === product.uom)
    ) {
      return [
        ...values,
        { code: product.uom, name: `${product.uom} (valor actual)` },
      ];
    }
    return values;
  })();

  const categoryOptions = (() => {
    const values = categoryValues ?? [];
    if (
      isEdit &&
      product?.category_code &&
      !values.some((v) => v.code === product.category_code)
    ) {
      return [
        ...values,
        { code: product.category_code, name: `${product.category_code} (valor actual)` },
      ];
    }
    return values;
  })();

  const isPending = createMutation.isPending || updateMutation.isPending;

  const effectiveType: StoredProductType | null = isEdit
    ? editType
    : createTypeAnswer;
  const isSimpleProduct = effectiveType === "SIMPLE";

  const isDirty = isEdit
    ? name !== (product?.name ?? "") ||
      uom !== (product?.uom ?? "") ||
      categoryCode !== (product?.category_code ?? "") ||
      sellPrice !== (product ? toFiniteNumber(product.sellPrice) : 0) ||
      isPerishable !== (product?.is_perishable ?? false) ||
      (editType === "SIMPLE" &&
        (trackDirectStock !== (product?.inventory_policy === "DIRECT_STOCK") ||
          purchaseUom !== (product?.purchaseUom ?? "") ||
          conversionFactor !==
            (product?.conversionFactor != null
              ? String(product.conversionFactor)
              : "1"))) ||
      editType !== (product?.product_type ?? productType) ||
      imageUrl !== (product?.image_url ?? null)
    : name.trim() !== "" ||
      uom.trim() !== "" ||
      categoryCode.trim() !== "" ||
      sellPrice !== 0 ||
      isPerishable !== false ||
      (createTypeAnswer === "SIMPLE" && trackDirectStock !== false) ||
      createTypeAnswer !== null ||
      imageUrl !== null;

  const handleAttemptClose = () => {
    if (isPending) return;
    if (isDirty) {
      if (window.confirm("Tiene cambios sin guardar en el producto. ¿Desea descartarlos?")) {
        onClose();
      }
      return;
    }
    onClose();
  };

  const isSubmittingRef = useRef(false);
  // Validated values from the last resolver pass, kept so the destructive
  // type-change confirmation can submit exactly what was validated without
  // re-reading unvalidated inputs.
  const validatedValuesRef = useRef<ProductFormValues | null>(null);

  // Leaving the recipe-bearing set orphans the recipe: it stops consuming
  // ingredients and stops moving stock. Require explicit confirmation before
  // that reaches the backend, for ANY destination outside the set.
  const isDestructiveTypeChange =
    isEdit &&
    !!product &&
    isRecipeBearingType(product.product_type) &&
    !isRecipeBearingType(editType);

  const runSubmit = async (values: ProductFormValues) => {
    if (isPending || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setError(null);

    try {
      if (isEdit && product) {
        await updateMutation.mutateAsync({
          id: product.id,
          input: {
            name: values.name.trim(),
            uom: values.uom.trim(),
            product_type: editType,
            ...(editType === "SIMPLE"
              ? {
                  inventory_policy: trackDirectStock
                    ? "DIRECT_STOCK"
                    : "NOT_TRACKED",
                }
              : product.inventory_policy === "DIRECT_STOCK"
                ? { inventory_policy: "NOT_TRACKED" }
                : {}),
            category_code: categoryCode || undefined,
            sellPrice: toFiniteNumber(values.sellPrice),
            is_perishable: isPerishable,
            ...(editType === "SIMPLE" && trackDirectStock && purchaseUom.trim()
              ? {
                  purchaseUom: purchaseUom.trim(),
                  conversionFactor: Number(conversionFactor) || 1,
                }
              : {}),
            ...(imageUrl ? { image_url: imageUrl } : (product.image_url ? { image_url: null } : {})),
          },
        });
        toast({
          variant: "success",
          title: "Producto actualizado",
          description: `"${values.name.trim()}" se actualizó exitosamente.`,
        });
      } else {
        // Handler-level refusal (issue #618): the disabled button is not the
        // boundary — creation without an answer must be impossible from any
        // submit path. The type comes from the answer, never from the tab.
        if (!createTypeAnswer) return;
        const input: CreateProductInput = {
          name: values.name.trim(),
          uom: values.uom.trim(),
          product_type: createTypeAnswer,
          ...(createTypeAnswer === "SIMPLE"
            ? {
                inventory_policy: trackDirectStock
                  ? "DIRECT_STOCK"
                  : "NOT_TRACKED",
              }
            : {}),
          category_code: categoryCode || undefined,
          sellPrice: toFiniteNumber(values.sellPrice),
          is_perishable: isPerishable,
          ...(createTypeAnswer === "SIMPLE" &&
          trackDirectStock &&
          purchaseUom.trim()
            ? {
                purchaseUom: purchaseUom.trim(),
                conversionFactor: Number(conversionFactor) || 1,
              }
            : {}),
          ...(imageUrl ? { image_url: imageUrl } : {}),
        };
        await createMutation.mutateAsync(input);
        onCreated?.(createTypeAnswer);
        toast({
          variant: "success",
          title: "Producto creado",
          description: `"${values.name.trim()}" se guardó exitosamente en el catálogo.`,
        });
      }
      onClose();
    } catch (err) {
      const msg = getApiErrorMessage(err, "Error al guardar producto");
      setError(msg);
      toast({
        variant: "destructive",
        title: "Error al guardar",
        description: msg,
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  // Resolver-validated entry point: this only runs when the schema accepted
  // every field, so the handler-level guards below keep their exact pre-sweep
  // behavior (issue #618's unanswered-question refusal and the destructive
  // type-change confirmation) with values the schema already vetted.
  const onValid = (values: ProductFormValues) => {
    if (isPending || isSubmittingRef.current) return;
    validatedValuesRef.current = values;
    // Issue #618: refuse creation while the question is unanswered, on any
    // submit path (click is already blocked by the disabled button; this is
    // the second layer, matching #617's discipline).
    if (!isEdit && !createTypeAnswer) return;
    if (isDestructiveTypeChange && !awaitingTypeChangeConfirm) {
      setAwaitingTypeChangeConfirm(true);
      return;
    }
    // While awaiting confirmation the primary submit path is inert: a second
    // click on "Guardar" or an Enter keypress must never apply the destructive
    // change. Only the explicit "Confirmar y guardar" action may submit it.
    if (isDestructiveTypeChange) return;
    void runSubmit(values);
  };

  const confirmTypeChangeAndSubmit = async () => {
    if (isPending || isSubmittingRef.current) return;
    const values = validatedValuesRef.current;
    if (!values) return;
    setAwaitingTypeChangeConfirm(false);
    await runSubmit(values);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) handleAttemptClose();
      }}
    >
      <DialogContent
        onPointerDownOutside={(e) => {
          if (isPending) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isPending) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar Producto" : "Nuevo Producto"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Actualice el tipo, los precios, la UOM o la categoría del producto."
              : "Defina los detalles del producto para ventas o compras."}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive-50 p-3 text-xs font-medium text-destructive">
            {error}
          </div>
        )}

        {/* noValidate: the application's own zod validation (via the RHF
            resolver) is the single source of operator feedback. Native HTML
            constraint validation would otherwise block the submit event
            before the resolver runs, replacing the design system's Spanish
            inline errors with the browser's own validation bubble (browser
            language and styling). */}
        <form
          onSubmit={handleSubmit(onValid)}
          noValidate
          className="space-y-4 pt-1"
        >
          {!isEdit && (
            <fieldset className="space-y-2" disabled={isPending}>
              <legend className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                ¿Este ítem se prepara con ingredientes?
              </legend>
              {CREATE_TYPE_ANSWERS.map((opt) => (
                <div key={opt.id} className="flex items-center gap-2">
                  <input
                    type="radio"
                    id={`create_type_${opt.id}`}
                    name="create_type_question"
                    value={opt.id}
                    checked={createTypeAnswer === opt.id}
                    onChange={() => setCreateTypeAnswer(opt.id)}
                    disabled={isPending}
                    className="h-4 w-4 border-border text-primary focus:ring-primary cursor-pointer disabled:opacity-50"
                  />
                  <label
                    htmlFor={`create_type_${opt.id}`}
                    className="text-xs sm:text-sm text-foreground cursor-pointer"
                  >
                    {opt.answer}
                  </label>
                </div>
              ))}
            </fieldset>
          )}

          <ProductImageField
            value={imageUrl}
            onChange={setImageUrl}
            disabled={isPending}
          />

          <div>
            <label
              htmlFor="product-name-input"
              className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Nombre *
            </label>
            <Input
              id="product-name-input"
              type="text"
              {...register("name")}
              placeholder="Ej: Taza de Capuccino"
              disabled={isPending}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "name-error" : undefined}
            />
            {errors.name && (
              <p
                id="name-error"
                role="alert"
                className="mt-1 text-xs font-medium text-destructive"
              >
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="product-uom-select"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Unidad de Medida *
              </label>
              <select
                id="product-uom-select"
                {...register("uom")}
                // Controlled display: async catalog options must never blank
                // out the saved value (uncontrolled selects reset to "" when
                // the matching option is absent at mount).
                value={uom ?? ""}
                disabled={isPending}
                aria-invalid={Boolean(errors.uom)}
                aria-describedby={errors.uom ? "uom-error" : undefined}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
              >
                <option value="">Seleccionar UOM</option>
                {uomOptions.map((v) => (
                  <option key={v.code} value={v.code}>
                    {v.name} ({v.code})
                  </option>
                ))}
              </select>
              {errors.uom && (
                <p
                  id="uom-error"
                  role="alert"
                  className="mt-1 text-xs font-medium text-destructive"
                >
                  {errors.uom.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-category-select"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Categoría
              </label>
              <select
                id="product-category-select"
                value={categoryCode}
                onChange={(e) => setCategoryCode(e.target.value)}
                disabled={isPending}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
              >
                <option value="">Sin categoría</option>
                {categoryOptions.map((v) => (
                  <option key={v.code} value={v.code}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isEdit && (
            <div>
              <label
                htmlFor="product_type_edit"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Tipo de Producto
              </label>
              <select
                id="product_type_edit"
                value={editType}
                onChange={(e) => {
                  setEditType(e.target.value as StoredProductType);
                  setAwaitingTypeChangeConfirm(false);
                }}
                disabled={isPending}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
              >
                {PRODUCT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
                {editType === "PREPARED" && (
                  <option value="PREPARED">Preparado (tipo heredado)</option>
                )}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="product-sell-price-input"
              className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Precio de Venta (C$)
            </label>
            <Input
              id="product-sell-price-input"
              type="number"
              {...register("sellPrice", {
                // Mirrors the old `parseFloat(...) || 0` state handling: an
                // emptied input submits as 0, a typed value as its number.
                setValueAs: (v) => (v === "" ? 0 : Number(v)),
              })}
              placeholder="0.00"
              disabled={isPending}
              aria-invalid={Boolean(errors.sellPrice)}
              aria-describedby={errors.sellPrice ? "sell-price-error" : undefined}
            />
            {errors.sellPrice && (
              <p
                id="sell-price-error"
                role="alert"
                className="mt-1 text-xs font-medium text-destructive"
              >
                {errors.sellPrice.message}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="is_perishable"
              checked={isPerishable}
              onChange={(e) => setIsPerishable(e.target.checked)}
              disabled={isPending}
              className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:opacity-50"
            />
            <label
              htmlFor="is_perishable"
              className="text-xs sm:text-sm font-medium text-foreground cursor-pointer"
            >
              Producto perecedero (control de caducidad)
            </label>
          </div>

          {isSimpleProduct && (
            <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  role="switch"
                  id="inventory_policy_direct_stock"
                  data-testid="product-direct-stock-toggle"
                  checked={trackDirectStock}
                  onChange={(e) => setTrackDirectStock(e.target.checked)}
                  disabled={isPending}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:opacity-50"
                />
                <label
                  htmlFor="inventory_policy_direct_stock"
                  className="text-xs sm:text-sm font-medium text-foreground cursor-pointer"
                >
                  Controlar existencias en este producto
                </label>
              </div>
              <p className="pl-6 text-[11px] leading-relaxed text-muted-foreground">
                Descuenta 1 a 1 de su propio stock en cada venta y permite
                registrar compras directas sin crear un insumo aparte.
              </p>
              {trackDirectStock && (
                <div className="mt-2 pt-2 border-t border-border/60 pl-6 space-y-2">
                  <p className="text-[11px] font-medium text-foreground">
                    Empaque de compra (opcional)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="product-purchase-uom"
                        className="mb-1 block text-[11px] text-muted-foreground"
                      >
                        Unidad de compra
                      </label>
                      <Input
                        id="product-purchase-uom"
                        data-testid="product-purchase-uom-input"
                        placeholder="Ej. caja"
                        value={purchaseUom}
                        onChange={(e) => setPurchaseUom(e.target.value)}
                        disabled={isPending}
                        className="h-9 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="product-conversion-factor"
                        className="mb-1 block text-[11px] text-muted-foreground"
                      >
                        Unidades por empaque
                      </label>
                      <Input
                        id="product-conversion-factor"
                        data-testid="product-conversion-factor-input"
                        type="number"
                        step="any"
                        min="0.0001"
                        placeholder="24"
                        value={conversionFactor}
                        onChange={(e) => setConversionFactor(e.target.value)}
                        disabled={isPending}
                        className="h-9 text-sm"
                      />
                    </div>
                  </div>
                  {purchaseUom.trim() && Number(conversionFactor) > 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      1 {purchaseUom.trim()} = {conversionFactor}{" "}
                      {uom?.trim() || "unidad"}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {isEdit && awaitingTypeChangeConfirm && isDestructiveTypeChange && product && (
            <div className="rounded-md border border-destructive/20 bg-destructive-50 p-3 space-y-2">
              <p className="text-xs font-medium text-destructive">
                Está cambiando el tipo de "{name.trim()}" de{" "}
                {storedTypeLabel(product.product_type)} a{" "}
                {storedTypeLabel(editType)}. Al guardar, la receta de este
                producto dejará de consumir ingredientes y el producto dejará
                de mover inventario automáticamente.
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={confirmTypeChangeAndSubmit}
                  disabled={isPending}
                >
                  Confirmar y guardar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAwaitingTypeChangeConfirm(false)}
                  disabled={isPending}
                >
                  Volver
                </Button>
              </div>
            </div>
          )}

          <DialogFooter className="pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleAttemptClose}
              disabled={isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={isPending}
              disabled={
                isPending ||
                (!isEdit && createTypeAnswer === null) ||
                (isDestructiveTypeChange && awaitingTypeChangeConfirm)
              }
            >
              {isEdit ? "Guardar" : "Crear"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeactivateDialog({
  product,
  open,
  onClose,
}: {
  product: Product;
  open: boolean;
  onClose: () => void;
}) {
  const deactivateMutation = useDeactivateProduct();
  const [error, setError] = useState<string | null>(null);

  const isSubmittingRef = useRef(false);

  const handleConfirm = async () => {
    if (deactivateMutation.isPending || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setError(null);
    try {
      await deactivateMutation.mutateAsync(product.id);
      toast({
        variant: "success",
        title: "Producto desactivado",
        description: `"${product.name}" ha sido desactivado del catálogo.`,
      });
      onClose();
    } catch (err) {
      const msg = getApiErrorMessage(err, "Error al desactivar el producto");
      setError(msg);
      toast({
        variant: "destructive",
        title: "Error al desactivar",
        description: msg,
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen && !deactivateMutation.isPending) onClose();
      }}
    >
      <DialogContent
        onPointerDownOutside={(e) => {
          if (deactivateMutation.isPending) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (deactivateMutation.isPending) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Desactivar Producto</DialogTitle>
          <DialogDescription>
            ¿Estás seguro de desactivar{" "}
            <span className="font-semibold text-foreground">{product.name}</span>?
            El producto no aparecerá en listados de venta activos pero se mantendrá
            en el historial de facturación e inventario.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive-50 p-3 text-xs font-medium text-destructive">
            {error}
          </div>
        )}

        <DialogFooter className="pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={deactivateMutation.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            loading={deactivateMutation.isPending}
            disabled={deactivateMutation.isPending}
          >
            Desactivar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ProductPage() {
  const [activeTab, setActiveTab] = useState<TabId>("SIMPLE");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | undefined>();
  const [deactivatingProduct, setDeactivatingProduct] = useState<
    Product | undefined
  >();
  const updateMutation = useUpdateProduct();

  const handleCreate = () => {
    setEditingProduct(undefined);
    setDialogOpen(true);
  };

  const handleEdit = (product: Product) => {
    setEditingProduct(product);
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingProduct(undefined);
  };

  // Reactivation is non-destructive (is_active flip on the same audit path
  // as every other update), so no destructive confirmation dialog is needed.
  const handleReactivate = async (product: Product) => {
    if (updateMutation.isPending) return;
    try {
      await updateMutation.mutateAsync({
        id: product.id,
        input: { is_active: true },
      });
      toast({
        variant: "success",
        title: "Producto reactivado",
        description: `"${product.name}" vuelve a estar disponible para la venta.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Error al reactivar",
        description: getApiErrorMessage(err, "Error al reactivar el producto"),
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Productos</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Catálogo maestro de productos vendibles, gestión de precios y control de inventario.
          </p>
        </div>
        <Button onClick={handleCreate} className="shadow-xs gap-1.5">
          + Nuevo Producto
        </Button>
      </div>

      <div className="border-b border-border">
        <nav className="-mb-px flex gap-4 sm:gap-6 overflow-x-auto pb-1 sm:pb-0" aria-label="Tipos de producto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`whitespace-nowrap border-b-2 px-1 py-3 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? "border-primary text-primary font-semibold"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div>
        <ProductTable
          key={activeTab}
          productType={activeTab}
          onEdit={handleEdit}
          onDeactivate={setDeactivatingProduct}
          onReactivate={handleReactivate}
          reactivatePending={updateMutation.isPending}
        />
      </div>

      {dialogOpen && (
        <ProductDialog
          key={editingProduct?.id ?? "create"}
          productType={activeTab}
          product={editingProduct}
          open={dialogOpen}
          onClose={handleCloseDialog}
          // Issue #618 (C2): the list is filtered by exact product_type per
          // tab, so after creating, land on the tab that shows the new
          // product. Display state only — no extra request.
          onCreated={setActiveTab}
        />
      )}

      {deactivatingProduct && (
        <DeactivateDialog
          product={deactivatingProduct}
          open={!!deactivatingProduct}
          onClose={() => setDeactivatingProduct(undefined)}
        />
      )}
    </div>
  );
}
