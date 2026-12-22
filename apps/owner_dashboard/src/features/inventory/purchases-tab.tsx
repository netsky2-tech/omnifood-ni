import { useMemo, useRef, useState } from "react";
import { useCorrectPurchase, usePurchases } from "./use-inventory-reports";
import { downloadPurchasesExport } from "./inventory-api";
import { PurchasesForm } from "./purchases-form";
import type { PurchaseDocumentItem } from "./types";
import { getApiErrorMessage } from "@/lib/api-error";
import { ExportButtons } from "@/components/export-buttons";
import { useSafeSearchParams } from "@/lib/safe-search-params";
import { StatCard } from "@/components/ui/stat-card";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  Search,
  ShoppingCart,
  X,
  Plus,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";

/** Newest-row cap requested from the backend (server accepts up to 500). */
const TRUNCATION_LIMIT = 200;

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

function formatDate(iso: string): string {
  if (!iso) return "—";
  // Calendar days (YYYY-MM-DD) must NOT pass through `new Date(...)`:
  // UTC midnight shifts to the previous day in UTC-6 (America/Managua).
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (match && iso.length <= 10) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-NI", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

interface PurchasesTabProps {
  startDate?: string;
  endDate?: string;
}

/**
 * Purchase history + manual web entry for the office (SOHO purchases).
 *
 * The owner registers received/known purchases from the web (founder
 * decision 2026-09-30 — NO purchase-order lifecycle); physical receiving
 * stays on the POS (device transport writes via `POST /inventory/purchases`).
 * This tab gives visibility: history, supplier, unit cost, CPP projection,
 * filters — plus the manual "Registrar compra" flow and one-time irreversible
 * purchase corrections.
 */
export function PurchasesTab({ startDate, endDate }: PurchasesTabProps) {
  const [searchParams, setSearchParams] = useSafeSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const [search, setSearch] = useState(
    () => searchParams.get("q_compras") ?? "",
  );
  const [correctionTarget, setCorrectionTarget] =
    useState<PurchaseDocumentItem | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const correctionErrorRef = useRef<HTMLDivElement>(null);

  const filters = useMemo(
    () => ({
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      limit: TRUNCATION_LIMIT,
    }),
    [startDate, endDate],
  );
  const { data, isLoading, error, refetch } = usePurchases(filters);
  const correctPurchase = useCorrectPurchase();

  const correctedOriginIds = useMemo(() => {
    const ids = new Set<string>();
    if (!data) return ids;
    for (const doc of data) {
      if (doc.correction_for_purchase_document_id) {
        ids.add(doc.correction_for_purchase_document_id);
      }
    }
    return ids;
  }, [data]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setCurrentPage(1);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value.trim()) {
          next.set("q_compras", value);
        } else {
          next.delete("q_compras");
        }
        return next;
      },
      { replace: true },
    );
  };

  const openCorrectionDialog = (doc: PurchaseDocumentItem) => {
    setCorrectionTarget(doc);
    setCorrectionReason("");
    setCorrectionError(null);
  };

  const closeCorrectionDialog = (nextOpen: boolean) => {
    if (!nextOpen && !correctPurchase.isPending) {
      setCorrectionTarget(null);
      setCorrectionReason("");
      setCorrectionError(null);
    }
  };

  const handleConfirmCorrection = async () => {
    if (!correctionTarget) return;
    const trimmedReason = correctionReason.trim();
    if (!trimmedReason) {
      setCorrectionError("Ingresa el motivo de la corrección.");
      correctionErrorRef.current?.focus();
      return;
    }

    setCorrectionError(null);
    try {
      await correctPurchase.mutateAsync({
        id: correctionTarget.id,
        input: { reason: trimmedReason },
      });
      toast({
        variant: "success",
        title: "Compra corregida",
        description: `Se registró la reversión de la factura ${correctionTarget.invoice_number}.`,
      });
      setCorrectionTarget(null);
      setCorrectionReason("");
      setCorrectionError(null);
    } catch (err: unknown) {
      setCorrectionError(
        getApiErrorMessage(
          err,
          "No se pudo corregir la compra. Verifica los datos e intenta de nuevo.",
        ),
      );
      correctionErrorRef.current?.focus();
    }
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    if (!search.trim()) return data;
    const term = search.toLowerCase().trim();
    return data.filter(
      (doc) =>
        doc.invoice_number?.toLowerCase().includes(term) ||
        doc.insumo?.name?.toLowerCase().includes(term) ||
        doc.supplier?.name?.toLowerCase().includes(term) ||
        doc.lot_code?.toLowerCase().includes(term) ||
        (doc.fiscal_authorization_code &&
          doc.fiscal_authorization_code.toLowerCase().includes(term)),
    );
  }, [data, search]);

  const totalPages = Math.ceil(filtered.length / itemsPerPage);
  const safePage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));
  const paginated = useMemo(() => {
    const start = (safePage - 1) * itemsPerPage;
    return filtered.slice(start, start + itemsPerPage);
  }, [filtered, safePage, itemsPerPage]);

  const totals = useMemo(() => {
    const docs = filtered ?? [];
    const totalNio = docs.reduce((sum, d) => {
      const qty = Number(d.quantity) || 0;
      const unitNio = Number(d.unit_cost_nio) || 0;
      return sum + qty * unitNio;
    }, 0);
    // Each response row is a purchase LINE (one invoice buying N insumos
    // yields N rows); count distinct invoice numbers so the stat is true.
    const distinctInvoices = new Set(
      docs.map((d) => d.invoice_number).filter((v): v is string => Boolean(v)),
    ).size;
    return { count: distinctInvoices, totalNio };
  }, [filtered]);

  // The backend returns only the newest rows (take(limit)); when the page is
  // full, spend over the range may be understated — never hide that.
  const isTruncated = (data?.length ?? 0) >= TRUNCATION_LIMIT;

  if (isLoading) return <LoadingState message="Cargando historial de compras..." />;

  if (error) {
    return (
      <Alert
        variant="destructive"
        data-testid="purchases-error-alert"
        className="items-start"
      >
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>No se pudo cargar el historial de compras</AlertTitle>
        <AlertDescription>Verifique su conexión e intente de nuevo.</AlertDescription>
        <div className="pl-0 pt-1">
          <Button
            variant="outline"
            size="sm"
            data-testid="purchases-retry-btn"
            onClick={() => refetch()}
          >
            Reintentar
          </Button>
        </div>
      </Alert>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="space-y-6" data-testid="purchases-tab-container">
        <div className="flex justify-end">
          <Button data-testid="purchases-register-btn" onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Registrar compra
          </Button>
        </div>
        <EmptyState
          icon={ShoppingCart}
          title="Sin compras registradas en este rango"
          message="Registra tu primera compra con el botón 'Registrar compra'; también pueden llegar desde el POS."
        />
        <PurchasesForm open={formOpen} onOpenChange={setFormOpen} />
      </div>
    );
  }

  const targetQty = correctionTarget ? Number(correctionTarget.quantity) || 0 : 0;
  const targetUnitNio = correctionTarget
    ? Number(correctionTarget.unit_cost_nio) || 0
    : 0;
  const targetSubtotal = targetQty * targetUnitNio;

  return (
    <div className="space-y-6 min-w-0" data-testid="purchases-tab-container">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ExportButtons
          labelPrefix="Exportar compras"
          onExport={(format) => downloadPurchasesExport(filters, format)}
        />
        <Button data-testid="purchases-register-btn" onClick={() => setFormOpen(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Registrar compra
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatCard
          label="Documentos de Compra"
          value={formatNumber(totals.count)}
          // The stat is computed over the filtered (search-applied) set; the
          // subtitle must not lie about that scope (R2, §39).
          subtitle={
            search.trim()
              ? "Facturas distintas que coinciden con tu búsqueda"
              : "Facturas distintas en el rango seleccionado"
          }
        />
        <StatCard
          label="Total Compras (NIO)"
          value={formatCurrency(totals.totalNio)}
          subtitle="Costo unitario × cantidad"
        />
      </div>

      {isTruncated && (
        <Alert variant="warning" data-testid="purchases-truncation-notice">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Historial recortado</AlertTitle>
          <AlertDescription>
            Mostrando las {TRUNCATION_LIMIT} compras más recientes; puede haber más
            en el rango. El total refleja solo las compras mostradas.
          </AlertDescription>
        </Alert>
      )}

      <div className="relative max-w-md w-full">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          data-testid="purchases-search-input"
          placeholder="Buscar por factura, insumo o proveedor..."
          value={search}
          onChange={(e) => handleSearchChange(e.target.value)}
          className="pl-9 pr-8 text-sm"
        />
        {search && (
          <button
            type="button"
            data-testid="purchases-search-clear"
            aria-label="Limpiar búsqueda"
            onClick={() => handleSearchChange("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState message={`No se encontraron compras para "${search}"`} />
      ) : (
        <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden max-w-full">
          <div className="overflow-x-auto w-full">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/60 text-muted-foreground uppercase text-xs">
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                    Fecha
                  </th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                    Factura
                  </th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                    Insumo
                  </th>
                  <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                    Proveedor
                  </th>
                  <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                    Cantidad
                  </th>
                  <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                    Costo Unit. (NIO)
                  </th>
                  <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                    Subtotal
                  </th>
                  <th className="px-4 py-3 text-center font-semibold whitespace-nowrap">
                    Tipo
                  </th>
                  <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginated.map((doc) => {
                  const qty = Number(doc.quantity) || 0;
                  const unitNio = Number(doc.unit_cost_nio) || 0;
                  const isPurchase = doc.document_type === "PURCHASE";
                  const isCorrected = isPurchase && correctedOriginIds.has(doc.id);
                  const isCorrection = !isPurchase;

                  return (
                    <tr
                      key={doc.id}
                      data-testid={`purchase-row-${doc.id}`}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="px-4 py-3 tabular-nums text-muted-foreground whitespace-nowrap">
                        {formatDate(doc.invoice_date)}
                      </td>
                      <td
                        className="px-3 py-3 font-mono text-xs whitespace-nowrap"
                        title={doc.invoice_number}
                      >
                        {doc.invoice_number.split("#CORRECTION-")[0]}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">
                        {doc.insumo?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {doc.supplier?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        {formatNumber(qty)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                        {formatCurrency(unitNio)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrency(qty * unitNio)}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <Badge
                          variant={isCorrection ? "secondary" : "outline"}
                          className="text-[10px]"
                        >
                          {isCorrection ? "Corrección" : "Compra"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        {isPurchase && !isCorrected && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid={`purchase-correct-btn-${doc.id}`}
                            onClick={() => openCorrectionDialog(doc)}
                            className="h-7 px-2.5 text-xs whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3 mr-1" />
                            Corregir
                          </Button>
                        )}
                        {isCorrected && (
                          <Badge
                            variant="secondary"
                            data-testid={`purchase-corrected-badge-${doc.id}`}
                            className="text-[10px] font-normal text-muted-foreground whitespace-nowrap"
                          >
                            Corregida
                          </Badge>
                        )}
                        {isCorrection && (
                          <div className="flex flex-col items-end gap-1 max-w-[200px] ml-auto">
                            <Badge
                              variant="secondary"
                              data-testid={`purchase-correction-badge-${doc.id}`}
                              className="text-[10px] whitespace-nowrap"
                            >
                              Corrección
                            </Badge>
                            {doc.correction_reason && (
                              <span
                                data-testid={`purchase-correction-reason-${doc.id}`}
                                className="text-[11px] leading-snug text-muted-foreground text-right break-words"
                              >
                                {doc.correction_reason}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border border-border bg-card rounded-lg shadow-2xs">
          <span className="text-xs text-muted-foreground">
            Página {safePage} de {totalPages} ({filtered.length} compras)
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

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <p>
          Puedes registrar compras aquí; la recepción física de mercadería
          sigue gestionándose en el POS.
        </p>
        {/* Plain metadata (§35): this is the newest purchase's timestamp, not a
            sync-completeness read, so it must not wear freshness-state styling. */}
        {data[0]?.created_at && (
          <p data-testid="purchases-last-created">
            Última compra registrada: {formatDate(data[0].created_at)}
          </p>
        )}
      </div>

      <PurchasesForm open={formOpen} onOpenChange={setFormOpen} />

      {/* Purchase correction confirmation dialog */}
      <Dialog
        open={correctionTarget !== null}
        onOpenChange={closeCorrectionDialog}
      >
        <DialogContent
          className="max-w-md w-[calc(100vw-1.5rem)] max-h-[90vh] overflow-y-auto"
          data-testid="purchase-correction-dialog"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmCorrection();
            }}
            className="space-y-4 min-w-0"
          >
            <DialogHeader>
              <DialogTitle>Corregir compra</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Revisa el detalle y las consecuencias antes de registrar la
                reversión de esta compra.
              </DialogDescription>
            </DialogHeader>

            {correctionTarget && (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
                <div>
                  <dt className="text-muted-foreground">Factura</dt>
                  <dd className="font-mono font-medium text-foreground break-words">
                    {correctionTarget.invoice_number}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Proveedor</dt>
                  <dd className="font-medium text-foreground break-words">
                    {correctionTarget.supplier?.name ?? "—"}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground">Insumo</dt>
                  <dd className="font-medium text-foreground break-words">
                    {correctionTarget.insumo?.name ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Cantidad</dt>
                  <dd className="tabular-nums font-medium text-foreground">
                    {formatNumber(targetQty)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Subtotal (NIO)</dt>
                  <dd className="tabular-nums font-semibold text-foreground">
                    {formatCurrency(targetSubtotal)}
                  </dd>
                </div>
                {correctionTarget.lot_code && (
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Lote</dt>
                    <dd className="font-mono text-foreground break-words">
                      {correctionTarget.lot_code}
                    </dd>
                  </div>
                )}
              </dl>
            )}

            <Alert variant="warning" className="text-xs py-2.5 px-3">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle className="text-xs font-semibold">
                Consecuencias de esta acción
              </AlertTitle>
              <AlertDescription className="text-[11px] leading-relaxed">
                <ul className="list-disc pl-4 space-y-0.5 mt-1">
                  <li>Reversión total del stock ingresado por esta compra.</li>
                  <li>Recálculo del costo promedio ponderado (CPP) del insumo.</li>
                  <li>
                    Ajuste del lote correspondiente si aplica
                    {correctionTarget?.lot_code
                      ? ` (${correctionTarget.lot_code})`
                      : ""}
                    .
                  </li>
                  <li>
                    Acción irreversible: no podrás volver a corregir esta misma
                    compra.
                  </li>
                </ul>
              </AlertDescription>
            </Alert>

            {correctionError && (
              <div
                ref={correctionErrorRef}
                tabIndex={-1}
                role="alert"
                data-testid="purchase-correction-error"
                className="p-2.5 text-xs bg-destructive/10 text-destructive rounded-md border border-destructive/20 flex items-start gap-2 focus-visible:outline-none"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{correctionError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="purchase_correction_reason" className="text-xs">
                Motivo de corrección *
              </Label>
              <textarea
                id="purchase_correction_reason"
                data-testid="purchase-correction-reason-input"
                rows={3}
                placeholder="Ej: Precio unitario mal digitado en la factura"
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                disabled={correctPurchase.isPending}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>

            <DialogFooter className="flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={correctPurchase.isPending}
                onClick={() => closeCorrectionDialog(false)}
                className="text-xs h-8"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="destructive"
                data-testid="purchase-correction-confirm-btn"
                disabled={
                  correctPurchase.isPending || !correctionReason.trim()
                }
                className="text-xs h-8 min-w-[9rem]"
              >
                {correctPurchase.isPending
                  ? "Corrigiendo..."
                  : "Confirmar corrección"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
