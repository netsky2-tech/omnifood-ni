import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTenantId } from "@/lib/tenant";
import { useInsumos } from "@/features/recipes/use-recipes";
import type { Insumo } from "@/features/recipes/types";
import {
  useSuppliers,
  useCreateSupplier,
  useCreateManualPurchase,
  useCreateManualPurchaseBatch,
} from "./use-inventory-reports";
import { fetchPurchasePreview, fetchResaleInsumos } from "./inventory-api";
import type {
  ManualPurchaseBatchLineInput,
  ManualPurchaseInput,
  PurchasePreviewResult,
} from "./types";
import { getApiErrorMessage } from "@/lib/api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { cn, formatFactor } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle, Plus, ShieldCheck, Trash2 } from "lucide-react";

type PurchaseItemKind = "RAW_MATERIAL" | "PRODUCT_RESALE";

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local calendar day YYYY-MM-DD (prevents UTC rollover after 6 PM Managua). */
const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
};

/** Local ISO-8601 timestamp preserving the operator's calendar day. */
const localNowIsoTimestamp = () => {
  const now = new Date();
  const offsetMin = -now.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMin);
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}T${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}${sign}${pad2(Math.floor(absOffset / 60))}:${pad2(absOffset % 60)}`;
};
const PREVIEW_DEBOUNCE_MS = 250;

interface InvoiceHeaderState {
  supplierId: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: "NIO" | "USD";
  bcnRate: string;
  fiscalAuthorizationCode: string;
}

interface PurchaseLineState {
  id: string;
  itemKind: PurchaseItemKind;
  insumoId: string;
  quantity: string;
  unitCost: string;
  lotCode: string;
  receivedDate: string;
  expirationDate: string;
  costIncludesIva: boolean | null;
}

interface LinePreviewState {
  preview: PurchasePreviewResult | null;
  loading: boolean;
  error: string | null;
  acked: boolean;
}

const defaultHeader = (): InvoiceHeaderState => ({
  supplierId: "",
  invoiceNumber: "",
  invoiceDate: todayIso(),
  currency: "NIO",
  bcnRate: "",
  fiscalAuthorizationCode: "",
});

const EMPTY_LINE_PREVIEW: LinePreviewState = {
  preview: null,
  loading: false,
  error: null,
  acked: false,
};

function formatCurrency(amount: number, currency: "NIO" | "USD"): string {
  return new Intl.NumberFormat("es-NI", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

interface LineDerivedInfo {
  line: PurchaseLineState;
  index: number;
  insumoList: Insumo[];
  activeItemsLoading: boolean;
  selectedInsumo: Insumo | undefined;
  isPerishable: boolean;
  requiresBatchTracking: boolean;
  trackedByExistingBatches: boolean;
  insumoIvaRate: number;
  hasIvaRate: boolean;
  quantity: number;
  unitCost: number;
  lineSubtotal: number | null;
  isDuplicate: boolean;
  previewState: LinePreviewState;
  previewPayload: ManualPurchaseInput | null;
  previewKey: string | null;
}

/**
 * Manual purchase registration for the Compras tab (SOHO purchases).
 *
 * Supports both single-line invoices (`POST /inventory/purchases/manual`,
 * preserving the legacy payload shape) and atomic multi-line invoices under
 * one invoice header (`POST /inventory/purchases/manual/batch`).
 *
 * §49 (+1.7 honesty): the live CPP preview (existing human route
 * `POST /inventory/purchase`) gates the submit — the button stays disabled
 * until every line's preview resolved for the current inputs, or the user
 * explicitly acknowledges registering that line without a projected cost.
 */
export function PurchasesForm({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const tenantId = useTenantId();
  const nextLineSeqRef = useRef(1);
  const createLine = (itemKind: PurchaseItemKind = "RAW_MATERIAL"): PurchaseLineState => ({
    id: `line-${nextLineSeqRef.current++}`,
    itemKind,
    insumoId: "",
    quantity: "",
    unitCost: "",
    lotCode: "",
    receivedDate: "",
    expirationDate: "",
    costIncludesIva: null,
  });

  const [header, setHeader] = useState<InvoiceHeaderState>(defaultHeader);
  const [lines, setLines] = useState<PurchaseLineState[]>(() => [createLine()]);
  const [previews, setPreviews] = useState<Record<string, LinePreviewState>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [supplierCreateOpen, setSupplierCreateOpen] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState("");

  const errorRef = useRef<HTMLDivElement>(null);
  const previewSeqRef = useRef<Record<string, number>>({});
  const previewTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastPreviewKeysRef = useRef<Record<string, string | null>>({});

  const needsResaleCatalog = lines.some((l) => l.itemKind === "PRODUCT_RESALE");

  const { data: insumos, isLoading: insumosLoading } = useInsumos();
  const { data: resaleInsumos, isLoading: resaleInsumosLoading } = useQuery({
    queryKey: ["inventory", tenantId, "resale-insumos"],
    queryFn: ({ signal }) => fetchResaleInsumos({ signal }),
    enabled: open && needsResaleCatalog,
    staleTime: 5 * 60 * 1000,
  });
  const { data: suppliers, isLoading: suppliersLoading } = useSuppliers();
  const createSupplier = useCreateSupplier();
  const createPurchase = useCreateManualPurchase();
  const createPurchaseBatch = useCreateManualPurchaseBatch();

  const supplierList = suppliers ?? [];
  const isUsd = header.currency === "USD";
  const bcnRate = Number(header.bcnRate);
  const hasValidBcnRate =
    !isUsd || (header.bcnRate.trim() !== "" && !Number.isNaN(bcnRate) && bcnRate > 0);
  const effectiveFxRate = isUsd ? bcnRate : 1;

  // Detect duplicate insumoId across lines
  const duplicateInsumoIds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of lines) {
      if (!line.insumoId) continue;
      counts.set(line.insumoId, (counts.get(line.insumoId) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [id, count] of counts.entries()) {
      if (count > 1) dups.add(id);
    }
    return dups;
  }, [lines]);

  // Derived info per line
  const linesDerived = useMemo((): LineDerivedInfo[] => {
    const rawList = insumos ?? [];
    const resaleList = resaleInsumos ?? [];

    return lines.map((line, index) => {
      const insumoList = line.itemKind === "PRODUCT_RESALE" ? resaleList : rawList;
      const activeItemsLoading =
        line.itemKind === "PRODUCT_RESALE" ? resaleInsumosLoading : insumosLoading;
      const selectedInsumo = insumoList.find((i) => i.id === line.insumoId);
      const isPerishable = Boolean(selectedInsumo?.is_perishable);
      const previewState = previews[line.id] ?? EMPTY_LINE_PREVIEW;

      // #938: backend owns the rule (perishable OR already tracked by lot) and
      // reports it on the preview. The two sources are OR'd, never subtracted.
      const requiresBatchTracking =
        isPerishable || Boolean(previewState.preview?.requiresBatchTracking);
      const trackedByExistingBatches =
        requiresBatchTracking && !isPerishable && previewState.preview !== null;

      const insumoIvaRate = Number(selectedInsumo?.ivaRatePct ?? 0);
      const hasIvaRate = insumoIvaRate > 0;
      const quantity = Number(line.quantity);
      const unitCost = Number(line.unitCost);
      const validQty = line.quantity.trim() !== "" && !Number.isNaN(quantity) && quantity > 0;
      const validCost = line.unitCost.trim() !== "" && !Number.isNaN(unitCost) && unitCost > 0;
      const lineSubtotal = validQty && validCost ? quantity * unitCost : null;

      let previewPayload: ManualPurchaseInput | null = null;
      if (
        header.supplierId &&
        line.insumoId &&
        validQty &&
        validCost &&
        header.invoiceNumber.trim() &&
        header.invoiceDate &&
        hasValidBcnRate
      ) {
        previewPayload = {
          insumoId: line.insumoId,
          supplierId: header.supplierId,
          invoiceNumber: header.invoiceNumber.trim(),
          quantity,
          unitCost,
          currency: header.currency,
          invoiceDate: header.invoiceDate,
          entryTimestamp: new Date().toISOString(),
          fxRateMode: isUsd ? "explicit" : undefined,
          bcnRate: isUsd ? bcnRate : undefined,
        };
      }

      // Contract pin (§49 +1.7): batch fields (lotCode, receivedDate,
      // expirationDate) and costIncludesIva are NOT preview inputs. Excluding
      // them guarantees toggling them never refetches or clears a resolved
      // preview / ack.
      const previewKey = previewPayload
        ? JSON.stringify([
            previewPayload.insumoId,
            previewPayload.supplierId,
            previewPayload.invoiceNumber,
            previewPayload.quantity,
            previewPayload.unitCost,
            previewPayload.currency,
            previewPayload.invoiceDate,
            previewPayload.bcnRate,
          ])
        : null;

      return {
        line,
        index,
        insumoList,
        activeItemsLoading,
        selectedInsumo,
        isPerishable,
        requiresBatchTracking,
        trackedByExistingBatches,
        insumoIvaRate,
        hasIvaRate,
        quantity,
        unitCost,
        lineSubtotal,
        isDuplicate: Boolean(line.insumoId && duplicateInsumoIds.has(line.insumoId)),
        previewState,
        previewPayload,
        previewKey,
      };
    });
  }, [
    lines,
    insumos,
    resaleInsumos,
    insumosLoading,
    resaleInsumosLoading,
    previews,
    header,
    hasValidBcnRate,
    isUsd,
    bcnRate,
    duplicateInsumoIds,
  ]);

  useEffect(() => {
    if (formError && errorRef.current) {
      errorRef.current.focus();
    }
  }, [formError]);

  // Auto-open the inline supplier creation when the catalog comes back empty.
  useEffect(() => {
    if (!suppliersLoading && open && supplierList.length === 0) {
      setSupplierCreateOpen(true);
    }
  }, [suppliersLoading, open, supplierList.length]);

  // Cleanup pending debounce timers on unmount
  useEffect(() => {
    const timers = previewTimersRef.current;
    return () => {
      for (const timer of Object.values(timers)) {
        clearTimeout(timer);
      }
    };
  }, []);

  // Debounced per-line live CPP preview
  useEffect(() => {
    const activeIds = new Set(linesDerived.map((d) => d.line.id));

    // Clear timers/keys for removed lines
    for (const id of Object.keys(previewTimersRef.current)) {
      if (!activeIds.has(id)) {
        clearTimeout(previewTimersRef.current[id]);
        delete previewTimersRef.current[id];
        delete lastPreviewKeysRef.current[id];
      }
    }

    for (const d of linesDerived) {
      const id = d.line.id;
      const prevKey = lastPreviewKeysRef.current[id] ?? null;
      if (prevKey === d.previewKey) continue;

      lastPreviewKeysRef.current[id] = d.previewKey;

      if (previewTimersRef.current[id]) {
        clearTimeout(previewTimersRef.current[id]);
        delete previewTimersRef.current[id];
      }

      if (!d.previewPayload) {
        previewSeqRef.current[id] = (previewSeqRef.current[id] ?? 0) + 1;
        setPreviews((prev) => ({ ...prev, [id]: EMPTY_LINE_PREVIEW }));
        continue;
      }

      const payload = d.previewPayload;
      const seq = (previewSeqRef.current[id] ?? 0) + 1;
      previewSeqRef.current[id] = seq;

      setPreviews((prev) => ({
        ...prev,
        [id]: {
          preview: null,
          loading: true,
          error: null,
          acked: false,
        },
      }));

      previewTimersRef.current[id] = setTimeout(() => {
        delete previewTimersRef.current[id];
        fetchPurchasePreview(payload)
          .then((result) => {
            if (previewSeqRef.current[id] !== seq) return;
            setPreviews((prev) => ({
              ...prev,
              [id]: {
                preview: result,
                loading: false,
                error: null,
                acked: false,
              },
            }));
          })
          .catch((err: unknown) => {
            if (previewSeqRef.current[id] !== seq) return;
            setPreviews((prev) => ({
              ...prev,
              [id]: {
                preview: null,
                loading: false,
                error: getApiErrorMessage(
                  err,
                  "No se pudo calcular el costo proyectado. Verifica los datos e intenta de nuevo.",
                ),
                acked: false,
              },
            }));
          });
      }, PREVIEW_DEBOUNCE_MS);
    }
  }, [linesDerived]);

  /** Client-side validation mirror of backend ManualPurchaseDto / BatchDto rules. */
  const validationError = useMemo((): string | null => {
    if (!header.supplierId) return "Selecciona el proveedor de la compra.";
    if (!header.invoiceNumber.trim())
      return "Ingresa el número de factura de la compra.";
    if (!header.invoiceDate) return "Ingresa la fecha de la factura.";
    if (isUsd && !hasValidBcnRate)
      return "Las compras en USD requieren la tasa de cambio del BCN.";
    if (duplicateInsumoIds.size > 0)
      return "Un mismo insumo no puede repetirse en la misma factura. Combina las cantidades en una sola línea o elimina la línea duplicada.";

    for (const d of linesDerived) {
      const prefix = linesDerived.length > 1 ? `Línea ${d.index + 1}: ` : "";
      if (!d.line.insumoId)
        return `${prefix}Selecciona el insumo comprado.`;
      if (!d.line.quantity.trim() || Number.isNaN(d.quantity) || d.quantity <= 0)
        return `${prefix}La cantidad debe ser mayor que 0.`;
      if (!d.line.unitCost.trim() || Number.isNaN(d.unitCost) || d.unitCost <= 0)
        return `${prefix}El costo unitario debe ser mayor que 0.`;
      if (d.requiresBatchTracking) {
        if (!d.line.lotCode.trim())
          return d.trackedByExistingBatches
            ? `${prefix}Este insumo ya se gestiona por lote: ingresa el código de lote de la compra.`
            : `${prefix}Los insumos perecederos requieren el código de lote.`;
        if (!d.line.receivedDate)
          return `${prefix}Los insumos gestionados por lote requieren la fecha de recepción.`;
        if (!d.line.expirationDate)
          return `${prefix}Los insumos gestionados por lote requieren la fecha de vencimiento.`;
      }
      if (d.hasIvaRate) {
        if (d.line.costIncludesIva === null)
          return `${prefix}El insumo declara IVA (${d.insumoIvaRate}%). Debe confirmar si el costo ingresado es neto o incluye IVA.`;
        if (d.line.costIncludesIva === true)
          return `${prefix}El costo debe ser neto de IVA. Ingrese el costo neto dividiendo entre ${(1 + d.insumoIvaRate / 100).toFixed(4)}.`;
      }
    }
    return null;
  }, [header, isUsd, hasValidBcnRate, duplicateInsumoIds, linesDerived]);

  const anyPreviewLoading = linesDerived.some((d) => d.previewState.loading);
  const allPreviewsResolvedOrAcked = linesDerived.every(
    (d) => d.previewState.preview !== null || d.previewState.acked,
  );
  const canSubmit = !validationError && !anyPreviewLoading && allPreviewsResolvedOrAcked;

  const invoiceTotals = useMemo(() => {
    let totalOrigin = 0;
    let completeLines = 0;
    for (const d of linesDerived) {
      if (d.lineSubtotal !== null) {
        totalOrigin += d.lineSubtotal;
        completeLines += 1;
      }
    }
    const totalNio = hasValidBcnRate ? totalOrigin * effectiveFxRate : null;
    return {
      lineCount: linesDerived.length,
      completeLines,
      totalOrigin,
      totalNio,
    };
  }, [linesDerived, hasValidBcnRate, effectiveFxRate]);

  const updateLine = (lineId: string, patch: Partial<PurchaseLineState>) => {
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
    );
  };

  const addLine = () => {
    setLines((prev) => [...prev, createLine()]);
    setFormError(null);
  };

  const removeLine = (lineId: string) => {
    if (lines.length <= 1) return;
    if (previewTimersRef.current[lineId]) {
      clearTimeout(previewTimersRef.current[lineId]);
      delete previewTimersRef.current[lineId];
    }
    delete previewSeqRef.current[lineId];
    delete lastPreviewKeysRef.current[lineId];
    setLines((prev) => prev.filter((l) => l.id !== lineId));
    setPreviews((prev) => {
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    setFormError(null);
  };

  const resetAll = () => {
    for (const timer of Object.values(previewTimersRef.current)) {
      clearTimeout(timer);
    }
    previewTimersRef.current = {};
    previewSeqRef.current = {};
    lastPreviewKeysRef.current = {};
    setFormError(null);
    setHeader(defaultHeader());
    setLines([createLine()]);
    setPreviews({});
  };

  const handleSubmit = async (mode: "close" | "createAnother" = "close") => {
    setFormError(null);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const fiscalCode = header.fiscalAuthorizationCode.trim() || undefined;
    const entryTimestamp = localNowIsoTimestamp();

    try {
      if (linesDerived.length === 1) {
        const d = linesDerived[0];
        if (!d || !d.previewPayload) return;
        const singlePayload: ManualPurchaseInput = {
          ...d.previewPayload,
          entryTimestamp,
          ...(fiscalCode ? { fiscalAuthorizationCode: fiscalCode } : {}),
          lotCode: d.requiresBatchTracking ? d.line.lotCode.trim() : undefined,
          receivedDate: d.requiresBatchTracking ? d.line.receivedDate : undefined,
          expirationDate: d.requiresBatchTracking ? d.line.expirationDate : undefined,
          costIncludesIva: d.hasIvaRate
            ? (d.line.costIncludesIva ?? undefined)
            : undefined,
        };
        await createPurchase.mutateAsync(singlePayload);
        toast({
          variant: "success",
          title: "Compra registrada",
          description: "La compra aparece en el historial con su costo proyectado.",
        });
      } else {
        const batchLines: ManualPurchaseBatchLineInput[] = linesDerived.map((d) => ({
          insumoId: d.line.insumoId,
          quantity: d.quantity,
          unitCost: d.unitCost,
          ...(d.hasIvaRate && d.line.costIncludesIva !== null
            ? { costIncludesIva: d.line.costIncludesIva }
            : {}),
          ...(d.requiresBatchTracking
            ? {
                lotCode: d.line.lotCode.trim(),
                receivedDate: d.line.receivedDate,
                expirationDate: d.line.expirationDate,
              }
            : {}),
        }));
        await createPurchaseBatch.mutateAsync({
          supplierId: header.supplierId,
          invoiceNumber: header.invoiceNumber.trim(),
          ...(fiscalCode ? { fiscalAuthorizationCode: fiscalCode } : {}),
          currency: header.currency,
          invoiceDate: header.invoiceDate,
          entryTimestamp,
          ...(isUsd ? { fxRateMode: "explicit", bcnRate } : {}),
          lines: batchLines,
        });
        toast({
          variant: "success",
          title: "Factura registrada",
          description: `Se registraron ${batchLines.length} líneas bajo la factura ${header.invoiceNumber.trim()}.`,
        });
      }

      if (mode === "close") {
        closeDialog(false);
      } else {
        resetAll();
      }
    } catch (err: unknown) {
      setFormError(
        getApiErrorMessage(err, "No se pudo registrar la compra. Intenta de nuevo."),
      );
    }
  };

  const handleCreateSupplier = async () => {
    setFormError(null);
    if (!newSupplierName.trim()) {
      setFormError("Ingresa el nombre del nuevo proveedor.");
      return;
    }
    try {
      const created = await createSupplier.mutateAsync({
        name: newSupplierName.trim(),
      });
      toast({
        variant: "success",
        title: "Proveedor creado",
        description: `'${created.name}' ya está disponible para registrar compras.`,
      });
      setNewSupplierName("");
      setSupplierCreateOpen(false);
      setHeader((prev) => ({ ...prev, supplierId: created.id }));
    } catch (err: unknown) {
      setFormError(
        getApiErrorMessage(err, "No se pudo crear el proveedor. Intenta de nuevo."),
      );
    }
  };

  const closeDialog = (next: boolean) => {
    if (!next) {
      resetAll();
      setSupplierCreateOpen(false);
      setNewSupplierName("");
    }
    onOpenChange(next);
  };

  const submitting = createPurchase.isPending || createPurchaseBatch.isPending;

  return (
    <Dialog open={open} onOpenChange={closeDialog}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1.5rem)] max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="space-y-4 min-w-0"
        >
          <DialogHeader>
            <DialogTitle>Registrar compra</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Registra una compra ya recibida con su factura (una o varias líneas):
              actualiza el stock y el costo promedio (CPP) de cada insumo. La
              recepción física sigue gestionándose en el POS.
            </DialogDescription>
          </DialogHeader>

          {formError && (
            <div
              ref={errorRef}
              tabIndex={-1}
              role="alert"
              data-testid="purchases-form-error"
              className="p-3 text-xs bg-destructive/10 text-destructive rounded-md border border-destructive/20 flex items-start gap-2 focus-visible:outline-none"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="break-words min-w-0">{formError}</span>
            </div>
          )}

          {/* Invoice Header */}
          <fieldset className="rounded-lg border border-border bg-muted/20 p-3 space-y-3 min-w-0">
            <legend className="px-1 text-xs font-semibold text-foreground">
              Encabezado de factura
            </legend>

            {/* Proveedor */}
            <div className="space-y-1 min-w-0">
              <Label htmlFor="purchase_supplier" className="text-xs">
                Proveedor *
              </Label>
              <Select
                value={header.supplierId}
                onValueChange={(value) => {
                  if (!value) return;
                  setHeader((prev) => ({ ...prev, supplierId: value }));
                }}
              >
                <SelectTrigger
                  id="purchase_supplier"
                  data-testid="purchases-form-supplier"
                  className="text-xs h-9"
                  aria-label="Proveedor de la compra"
                >
                  <SelectValue
                    placeholder={
                      suppliersLoading
                        ? "Cargando proveedores..."
                        : "Seleccione proveedor"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {supplierList.map((s) => (
                    <SelectItem key={s.id} value={s.id} className="text-xs">
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {supplierCreateOpen ? (
                <div className="rounded-md border border-border bg-background p-2.5 space-y-2">
                  <Label htmlFor="purchase_supplier_new" className="text-xs">
                    Nuevo proveedor (solo el nombre es obligatorio)
                  </Label>
                  <Input
                    id="purchase_supplier_new"
                    data-testid="purchases-supplier-create-name"
                    placeholder="Ej: Distribuidora Nica"
                    value={newSupplierName}
                    onChange={(e) => setNewSupplierName(e.target.value)}
                    className="text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      data-testid="purchases-supplier-create-btn"
                      disabled={createSupplier.isPending}
                      onClick={() => void handleCreateSupplier()}
                      className="h-7 text-xs"
                    >
                      {createSupplier.isPending ? "Creando..." : "Crear proveedor"}
                    </Button>
                    {supplierList.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSupplierCreateOpen(false)}
                        className="h-7 text-xs"
                      >
                        Cancelar
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="purchases-supplier-create-toggle"
                  onClick={() => setSupplierCreateOpen(true)}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  Crear proveedor nuevo
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label htmlFor="purchase_invoice_number" className="text-xs">
                  Número de factura *
                </Label>
                <Input
                  id="purchase_invoice_number"
                  data-testid="purchases-form-invoice-number"
                  placeholder="Ej: F-00123"
                  value={header.invoiceNumber}
                  onChange={(e) =>
                    setHeader((prev) => ({ ...prev, invoiceNumber: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1 min-w-0">
                <Label htmlFor="purchase_invoice_date" className="text-xs">
                  Fecha de factura *
                </Label>
                <Input
                  id="purchase_invoice_date"
                  data-testid="purchases-form-invoice-date"
                  type="date"
                  value={header.invoiceDate}
                  onChange={(e) =>
                    setHeader((prev) => ({ ...prev, invoiceDate: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label htmlFor="purchase_currency" className="text-xs">
                  Moneda *
                </Label>
                <Select
                  value={header.currency}
                  onValueChange={(value) => {
                    if (!value) return;
                    setHeader((prev) => ({
                      ...prev,
                      currency: value === "USD" ? "USD" : "NIO",
                    }));
                  }}
                >
                  <SelectTrigger
                    id="purchase_currency"
                    data-testid="purchases-form-currency"
                    className="text-xs h-9"
                    aria-label="Moneda de la compra"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NIO" className="text-xs">
                      NIO (Córdobas)
                    </SelectItem>
                    <SelectItem value="USD" className="text-xs">
                      USD (Dólares)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {isUsd ? (
                <div className="space-y-1 min-w-0">
                  <Label htmlFor="purchase_bcn_rate" className="text-xs">
                    Tasa BCN (C$ por US$) *
                  </Label>
                  <Input
                    id="purchase_bcn_rate"
                    data-testid="purchases-form-bcn-rate"
                    type="number"
                    step="any"
                    min="0.0001"
                    placeholder="Ej: 36.80"
                    value={header.bcnRate}
                    onChange={(e) =>
                      setHeader((prev) => ({ ...prev, bcnRate: e.target.value }))
                    }
                  />
                </div>
              ) : (
                <div className="space-y-1 min-w-0">
                  <Label htmlFor="purchase_fiscal_auth_code" className="text-xs">
                    Código autorización fiscal (opcional)
                  </Label>
                  <Input
                    id="purchase_fiscal_auth_code"
                    data-testid="purchases-form-fiscal-auth-code"
                    placeholder="Ej: AUT-2026-..."
                    value={header.fiscalAuthorizationCode}
                    onChange={(e) =>
                      setHeader((prev) => ({
                        ...prev,
                        fiscalAuthorizationCode: e.target.value,
                      }))
                    }
                  />
                </div>
              )}
            </div>

            {isUsd && (
              <div className="space-y-1 min-w-0">
                <Label htmlFor="purchase_fiscal_auth_code" className="text-xs">
                  Código autorización fiscal (opcional)
                </Label>
                <Input
                  id="purchase_fiscal_auth_code"
                  data-testid="purchases-form-fiscal-auth-code"
                  placeholder="Ej: AUT-2026-..."
                  value={header.fiscalAuthorizationCode}
                  onChange={(e) =>
                    setHeader((prev) => ({
                      ...prev,
                      fiscalAuthorizationCode: e.target.value,
                    }))
                  }
                />
              </div>
            )}
          </fieldset>

          {/* Dynamic Lines */}
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">
                Líneas de compra ({linesDerived.length})
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="purchases-form-add-line"
                onClick={addLine}
                className="h-7 text-xs"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Agregar línea
              </Button>
            </div>

            {duplicateInsumoIds.size > 0 && (
              <Alert
                variant="destructive"
                data-testid="purchases-form-duplicate-error"
                className="py-2 px-3 text-xs"
              >
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="text-xs">
                  Un mismo insumo no puede repetirse en la misma factura. Combina
                  las cantidades en una sola línea o elimina la línea duplicada.
                </AlertDescription>
              </Alert>
            )}

            {linesDerived.map((d) => {
              const isFirst = d.index === 0;
              const testId = (base: string) => (isFirst ? base : `${base}-${d.index}`);
              const fieldId = (base: string) => (isFirst ? base : `${base}_${d.index}`);
              const radioName = isFirst
                ? "purchase_item_kind"
                : `purchase_item_kind_${d.index}`;
              const ivaRadioName = isFirst
                ? "purchase_cost_iva_mode"
                : `purchase_cost_iva_mode_${d.index}`;
              const unitCostLabel = isUsd
                ? d.selectedInsumo?.purchaseUom
                  ? `US$ por ${d.selectedInsumo.purchaseUom}`
                  : "US$"
                : d.selectedInsumo?.purchaseUom
                  ? `C$ por ${d.selectedInsumo.purchaseUom}`
                  : "C$";

              return (
                <div
                  key={d.line.id}
                  data-testid={`purchases-form-line-${d.index}`}
                  className={cn(
                    "rounded-lg border p-3 space-y-3 bg-card min-w-0",
                    d.isDuplicate ? "border-destructive" : "border-border",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Línea {d.index + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      {d.lineSubtotal !== null && (
                        <span
                          data-testid={testId("purchases-line-subtotal")}
                          className="text-xs font-semibold tabular-nums text-foreground"
                        >
                          Subtotal: {formatCurrency(d.lineSubtotal, header.currency)}
                          {isUsd && hasValidBcnRate && (
                            <span className="text-muted-foreground font-normal">
                              {" "}
                              ({formatCurrency(d.lineSubtotal * bcnRate, "NIO")})
                            </span>
                          )}
                        </span>
                      )}
                      {linesDerived.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid={`purchases-form-remove-line-${d.index}`}
                          aria-label={`Eliminar línea ${d.index + 1}`}
                          onClick={() => removeLine(d.line.id)}
                          className="h-7 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-1" />
                          Quitar
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Tipo de ítem + Insumo / Producto de Reventa */}
                  <div className="space-y-2 min-w-0">
                    <div
                      role="radiogroup"
                      aria-label={`Tipo de ítem línea ${d.index + 1}`}
                      className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/30 p-1"
                    >
                      <label
                        className={cn(
                          "flex items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors",
                          d.line.itemKind === "RAW_MATERIAL"
                            ? "bg-background text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <input
                          type="radio"
                          name={radioName}
                          value="RAW_MATERIAL"
                          aria-label="Materia Prima (Insumo)"
                          checked={d.line.itemKind === "RAW_MATERIAL"}
                          onChange={() => {
                            updateLine(d.line.id, {
                              itemKind: "RAW_MATERIAL",
                              insumoId: "",
                              costIncludesIva: null,
                            });
                            setFormError(null);
                          }}
                          className="sr-only"
                        />
                        <span className="sm:hidden">Insumo</span>
                        <span className="hidden sm:inline">Materia Prima (Insumo)</span>
                      </label>
                      <label
                        className={cn(
                          "flex items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors",
                          d.line.itemKind === "PRODUCT_RESALE"
                            ? "bg-background text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <input
                          type="radio"
                          name={radioName}
                          value="PRODUCT_RESALE"
                          aria-label="Producto de Reventa"
                          checked={d.line.itemKind === "PRODUCT_RESALE"}
                          onChange={() => {
                            updateLine(d.line.id, {
                              itemKind: "PRODUCT_RESALE",
                              insumoId: "",
                              costIncludesIva: null,
                            });
                            setFormError(null);
                          }}
                          className="sr-only"
                        />
                        <span className="sm:hidden">Reventa</span>
                        <span className="hidden sm:inline">Producto de Reventa</span>
                      </label>
                    </div>

                    <div className="space-y-1 min-w-0">
                      <Label htmlFor={fieldId("purchase_insumo")} className="text-xs">
                        {d.line.itemKind === "PRODUCT_RESALE"
                          ? "Producto de Reventa *"
                          : "Insumo *"}
                      </Label>
                      <Select
                        value={d.line.insumoId}
                        onValueChange={(value) => {
                          if (!value) return;
                          updateLine(d.line.id, {
                            insumoId: value,
                            costIncludesIva: null,
                          });
                        }}
                      >
                        <SelectTrigger
                          id={fieldId("purchase_insumo")}
                          data-testid={testId("purchases-form-insumo")}
                          className={cn(
                            "text-xs h-9",
                            d.isDuplicate && "border-destructive",
                          )}
                          aria-label={
                            d.line.itemKind === "PRODUCT_RESALE"
                              ? "Producto de reventa comprado"
                              : "Insumo comprado"
                          }
                        >
                          <SelectValue
                            placeholder={
                              d.activeItemsLoading
                                ? d.line.itemKind === "PRODUCT_RESALE"
                                  ? "Cargando productos de reventa..."
                                  : "Cargando insumos..."
                                : d.line.itemKind === "PRODUCT_RESALE"
                                  ? "Seleccione producto de reventa"
                                  : "Seleccione insumo"
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {d.insumoList.map((i) => (
                            <SelectItem key={i.id} value={i.id} className="text-xs">
                              {i.name}
                              {i.purchaseUom ? ` (${i.purchaseUom})` : ""}
                              {i.is_perishable ? " (perecedero)" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {d.line.itemKind === "PRODUCT_RESALE" &&
                        !resaleInsumosLoading &&
                        d.insumoList.length === 0 && (
                          <p
                            className="text-[11px] text-muted-foreground"
                            data-testid={testId("purchases-form-resale-empty-hint")}
                          >
                            Activá &apos;Controlar existencias&apos; en un producto
                            simple en Catálogo para registrar sus compras aquí.
                          </p>
                        )}
                    </div>

                    {d.selectedInsumo?.purchaseUom && (
                      <p
                        className="text-[10px] text-muted-foreground"
                        data-testid={testId("purchases-form-uom-hint")}
                      >
                        Cantidad y costo en{" "}
                        <span className="font-semibold text-foreground">
                          {d.selectedInsumo.purchaseUom}
                        </span>
                        {d.selectedInsumo.consumptionUom &&
                          d.selectedInsumo.consumptionUom !==
                            d.selectedInsumo.purchaseUom && (
                            <>
                              {" "}
                              · 1 {d.selectedInsumo.purchaseUom} ={" "}
                              {formatFactor(
                                Number(d.selectedInsumo.conversionFactor ?? 1),
                              )}{" "}
                              {d.selectedInsumo.consumptionUom} (el inventario se
                              registra en {d.selectedInsumo.consumptionUom})
                            </>
                          )}
                      </p>
                    )}
                  </div>

                  {/* Cantidad + Costo unitario */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1 min-w-0">
                      <Label htmlFor={fieldId("purchase_quantity")} className="text-xs">
                        Cantidad
                        {d.selectedInsumo?.purchaseUom
                          ? ` (${d.selectedInsumo.purchaseUom})`
                          : ""}{" "}
                        *
                      </Label>
                      <Input
                        id={fieldId("purchase_quantity")}
                        data-testid={testId("purchases-form-quantity")}
                        type="number"
                        step="any"
                        min="0.0001"
                        placeholder="0.00"
                        value={d.line.quantity}
                        onChange={(e) =>
                          updateLine(d.line.id, { quantity: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <Label htmlFor={fieldId("purchase_unit_cost")} className="text-xs">
                        Costo unitario ({unitCostLabel}) *
                      </Label>
                      <Input
                        id={fieldId("purchase_unit_cost")}
                        data-testid={testId("purchases-form-unit-cost")}
                        type="number"
                        step="any"
                        min="0.0001"
                        placeholder="0.00"
                        value={d.line.unitCost}
                        onChange={(e) =>
                          updateLine(d.line.id, { unitCost: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  {/* IVA declaration */}
                  {d.hasIvaRate && (
                    <div
                      className="space-y-3 rounded-lg border border-border bg-muted/20 p-3 shadow-2xs"
                      data-testid={testId("purchases-form-iva-guard-box")}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-secondary-700" />
                          Control fiscal de IVA
                        </span>
                        <span className="inline-flex items-center rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[10px] font-medium text-foreground tabular-nums">
                          Tasa declarada: {d.insumoIvaRate}%
                        </span>
                      </div>

                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        Este control NO calcula el IVA: declara de dónde viene el
                        número que usted ingresa. El inventario se valúa al costo
                        neto (sin impuestos recuperables), por eso la única opción
                        aceptable es el costo neto. Si la factura de su proveedor
                        trae IVA incluido, divida el precio entre{" "}
                        <span className="font-semibold text-foreground">
                          {(1 + d.insumoIvaRate / 100).toFixed(4)}
                        </span>{" "}
                        antes de escribirlo.
                      </p>

                      {d.line.costIncludesIva === false && d.unitCost > 0 && (
                        <p
                          className="text-[11px] leading-relaxed text-muted-foreground"
                          data-testid={testId("purchases-form-iva-net-readout")}
                        >
                          Costo neto que se registrará:{" "}
                          <span className="font-semibold text-foreground tabular-nums">
                            {isUsd ? "US$" : "C$"}
                            {d.unitCost.toFixed(4)}
                          </span>{" "}
                          por {d.selectedInsumo?.purchaseUom ?? "unidad"}. Si su
                          factura trae el {d.insumoIvaRate}% incluido, el costo neto
                          equivalente es{" "}
                          <span className="font-semibold text-foreground tabular-nums">
                            {isUsd ? "US$" : "C$"}
                            {(d.unitCost / (1 + d.insumoIvaRate / 100)).toFixed(4)}
                          </span>
                          .
                        </p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                        <label
                          className={cn(
                            "flex items-start gap-2.5 p-2.5 rounded-md border cursor-pointer transition-all",
                            d.line.costIncludesIva === false
                              ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary"
                              : "border-border hover:bg-muted/40 text-muted-foreground",
                          )}
                        >
                          <input
                            type="radio"
                            name={ivaRadioName}
                            data-testid={testId("purchases-form-cost-net")}
                            checked={d.line.costIncludesIva === false}
                            onChange={() => {
                              updateLine(d.line.id, { costIncludesIva: false });
                              setFormError(null);
                            }}
                            className="mt-0.5 h-4 w-4 text-primary focus:ring-primary"
                          />
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-foreground">
                              Ingreso NETO (sin IVA)
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              El costo que escribo ya está sin IVA — opción aceptada
                            </p>
                          </div>
                        </label>

                        <label
                          className={cn(
                            "flex items-start gap-2.5 p-2.5 rounded-md border cursor-pointer transition-all",
                            d.line.costIncludesIva === true
                              ? "border-destructive bg-destructive/5 text-destructive ring-1 ring-destructive"
                              : "border-border hover:bg-muted/40 text-muted-foreground",
                          )}
                        >
                          <input
                            type="radio"
                            name={ivaRadioName}
                            data-testid={testId("purchases-form-cost-gross")}
                            checked={d.line.costIncludesIva === true}
                            onChange={() => {
                              updateLine(d.line.id, { costIncludesIva: true });
                              setFormError(
                                `El costo debe ser neto de IVA. Ingrese el costo neto dividiendo entre ${(1 + d.insumoIvaRate / 100).toFixed(4)}.`,
                              );
                            }}
                            className="mt-0.5 h-4 w-4 text-destructive focus:ring-destructive"
                          />
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-foreground">
                              Ingreso con IVA incluido
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              No se puede registrar: el inventario se valúa neto
                            </p>
                          </div>
                        </label>
                      </div>

                      {d.line.costIncludesIva === true && (
                        <Alert variant="destructive" className="py-2.5 px-3 text-xs">
                          <AlertTriangle className="h-4 w-4" />
                          <AlertTitle className="text-xs font-semibold">
                            Costo con IVA no admitido
                          </AlertTitle>
                          <AlertDescription className="text-[11px] leading-relaxed">
                            Cargar el costo con IVA sobrevalúa las existencias en un{" "}
                            {d.insumoIvaRate}%. El costo de inventario debe
                            registrarse neto de impuestos recuperables. Ingrese el
                            costo neto antes de guardar.
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>
                  )}

                  {/* Conditional batch tracking fields */}
                  {d.requiresBatchTracking && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-2">
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        {d.trackedByExistingBatches
                          ? "Este insumo ya se gestiona por lote: registra el lote de esta compra para que el saldo por lote no quede atrás del inventario total."
                          : "Insumo perecedero: el backend exige lote y vencimiento para el control FIFO."}
                      </p>
                      <div className="space-y-1">
                        <Label htmlFor={fieldId("purchase_lot")} className="text-xs">
                          Lote *
                        </Label>
                        <Input
                          id={fieldId("purchase_lot")}
                          data-testid={testId("purchases-form-lot")}
                          placeholder="Ej: L-2026-01"
                          value={d.line.lotCode}
                          onChange={(e) =>
                            updateLine(d.line.id, { lotCode: e.target.value })
                          }
                          className="text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label
                            htmlFor={fieldId("purchase_received")}
                            className="text-xs"
                          >
                            Fecha de recepción *
                          </Label>
                          <Input
                            id={fieldId("purchase_received")}
                            data-testid={testId("purchases-form-received")}
                            type="date"
                            value={d.line.receivedDate}
                            onChange={(e) =>
                              updateLine(d.line.id, { receivedDate: e.target.value })
                            }
                            className="text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label
                            htmlFor={fieldId("purchase_expiration")}
                            className="text-xs"
                          >
                            Fecha de vencimiento *
                          </Label>
                          <Input
                            id={fieldId("purchase_expiration")}
                            data-testid={testId("purchases-form-expiration")}
                            type="date"
                            value={d.line.expirationDate}
                            onChange={(e) =>
                              updateLine(d.line.id, {
                                expirationDate: e.target.value,
                              })
                            }
                            className="text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Per-line live CPP preview (§49 +1.7) */}
                  <div
                    data-testid={testId("purchases-form-preview")}
                    className="rounded-md border border-border bg-muted/40 p-2.5 text-xs space-y-1"
                  >
                    <p className="font-medium">Costo proyectado (CPP)</p>
                    {d.previewState.loading && (
                      <p className="text-muted-foreground">
                        Calculando el costo proyectado...
                      </p>
                    )}
                    {!d.previewState.loading && d.previewState.preview && (
                      <div className="space-y-0.5">
                        <p data-testid={testId("purchases-preview-cpp")}>
                          Costo promedio:{" "}
                          <span className="tabular-nums">
                            C${d.previewState.preview.previousCppNio.toFixed(2)}
                          </span>{" "}
                          →{" "}
                          <span
                            className="tabular-nums font-semibold"
                            data-testid={testId("purchases-preview-projected")}
                          >
                            C${d.previewState.preview.projectedCppNio.toFixed(2)}
                          </span>
                        </p>
                        <p className="text-muted-foreground">
                          Stock: {d.previewState.preview.previousStock} →{" "}
                          {d.previewState.preview.projectedStock}
                          {d.previewState.preview.currency === "USD"
                            ? ` · Tasa BCN: C$${d.previewState.preview.bcnRate.toFixed(4)}`
                            : ""}
                        </p>
                      </div>
                    )}
                    {!d.previewState.loading && d.previewState.error && (
                      <div className="space-y-2">
                        <p role="alert" className="text-destructive break-words">
                          {d.previewState.error}
                        </p>
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid={testId("purchases-form-ack")}
                            checked={d.previewState.acked}
                            onChange={(e) =>
                              setPreviews((prev) => ({
                                ...prev,
                                [d.line.id]: {
                                  ...(prev[d.line.id] ?? EMPTY_LINE_PREVIEW),
                                  acked: e.target.checked,
                                },
                              }))
                            }
                            className="mt-0.5 rounded border-border text-primary focus:ring-primary h-4 w-4 shrink-0"
                          />
                          <span>
                            Registrar la compra sin verificación de costo proyectado
                          </span>
                        </label>
                      </div>
                    )}
                    {!d.previewPayload &&
                      !d.previewState.loading &&
                      !d.previewState.error && (
                        <p className="text-muted-foreground">
                          Completa proveedor, insumo, cantidad, costo y factura para
                          calcular el costo proyectado.
                        </p>
                      )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sticky invoice summary & actions bar */}
          <div className="sticky -bottom-4 sm:-bottom-6 z-10 -mx-4 sm:-mx-6 mt-4 border-t border-border bg-background/95 backdrop-blur px-4 sm:px-6 py-3 space-y-2.5">
            <div
              data-testid="purchases-invoice-summary"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs"
            >
              <span className="font-medium text-muted-foreground">
                {invoiceTotals.lineCount}{" "}
                {invoiceTotals.lineCount === 1 ? "línea" : "líneas"}
                {isUsd && hasValidBcnRate && (
                  <>
                    {" "}
                    · {formatCurrency(invoiceTotals.totalOrigin, "USD")} (tasa C$
                    {bcnRate.toFixed(4)})
                  </>
                )}
              </span>
              <span className="font-semibold text-foreground tabular-nums">
                {invoiceTotals.totalNio !== null
                  ? `Total factura ${formatCurrency(invoiceTotals.totalNio, "NIO")}`
                  : "Total factura NIO: ingresa tasa BCN"}
              </span>
            </div>

            <DialogFooter className="pt-0 flex-row flex-wrap sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => closeDialog(false)}
                className="text-xs h-8 flex-1 sm:flex-none"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="purchases-form-save-another"
                disabled={!canSubmit || submitting}
                onClick={() => void handleSubmit("createAnother")}
                className="text-xs h-8 hidden sm:inline-flex"
              >
                Guardar y registrar otra
              </Button>
              <Button
                type="submit"
                data-testid="purchases-form-submit"
                disabled={!canSubmit || submitting}
                className="text-xs h-8 flex-1 sm:flex-none sm:min-w-[8rem]"
              >
                {submitting
                  ? "Registrando..."
                  : anyPreviewLoading
                    ? "Calculando..."
                    : "Guardar"}
              </Button>
            </DialogFooter>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
