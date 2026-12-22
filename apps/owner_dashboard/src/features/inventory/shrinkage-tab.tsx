import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { FreshnessBadge } from "@/components/freshness-badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { StatCard } from "@/components/ui/stat-card";
import { localize, mermaReasonLabels } from "@/lib/labels";
import { toFiniteNumber } from "@/lib/numeric";
import type { ShrinkageReasonCode } from "./types";
import { useShrinkageSummary } from "./use-inventory-reports";
import { RecordShrinkageDialog } from "./record-shrinkage-dialog";

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("es-NI", {
    style: "currency",
    currency: "NIO",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat("es-NI").format(n);
}

const REASON_BADGE_STYLES: Record<ShrinkageReasonCode, string> = {
  VENCIDO: "bg-red-100 text-red-800",
  DESECHO_COCINA: "bg-amber-100 text-amber-800",
  DETERIORO_BODEGA: "bg-orange-100 text-orange-800",
  CORTESIA_DEGUSTACION: "bg-blue-100 text-blue-800",
  SIN_MOTIVO: "bg-muted text-muted-foreground",
};

const REASON_BAR_STYLES: Record<ShrinkageReasonCode, string> = {
  VENCIDO: "bg-red-500",
  DESECHO_COCINA: "bg-amber-500",
  DETERIORO_BODEGA: "bg-orange-500",
  CORTESIA_DEGUSTACION: "bg-blue-500",
  SIN_MOTIVO: "bg-muted-foreground/50",
};

export function ShrinkageTab({
  startDate,
  endDate,
}: {
  startDate?: string;
  endDate?: string;
}) {
  const { data, isLoading } = useShrinkageSummary(startDate, endDate);
  const [selectedReason, setSelectedReason] = useState<ShrinkageReasonCode | null>(
    null,
  );
  const [createOpen, setCreateOpen] = useState(false);

  const filteredInsumos = useMemo(() => {
    if (!data?.byInsumo) return [];
    if (!selectedReason) return data.byInsumo;

    return data.byInsumo
      .filter((item) =>
        item.reasonBreakdown.some((b) => b.reason === selectedReason),
      )
      .map((item) => {
        const match = item.reasonBreakdown.find(
          (b) => b.reason === selectedReason,
        );
        const qty = match ? match.quantity : item.totalQuantity;
        const cost = match ? match.costNio : item.totalCostNio;
        const pct =
          data.totalCostNio > 0 ? (cost / data.totalCostNio) * 100 : 0;
        return {
          ...item,
          totalQuantity: qty,
          totalCostNio: cost,
          costPercentage: pct,
          primaryReason: selectedReason,
        };
      })
      .sort(
        (a, b) =>
          b.totalCostNio - a.totalCostNio || b.totalQuantity - a.totalQuantity,
      );
  }, [data, selectedReason]);

  if (isLoading) {
    return <LoadingState message="Cargando análisis de mermas..." />;
  }

  if (!data || data.totalMovementsCount === 0) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            data-testid="open-record-shrinkage-btn"
          >
            <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
            Registrar merma
          </Button>
        </div>
        <EmptyState message="No se registraron mermas en el período seleccionado" />
        <RecordShrinkageDialog open={createOpen} onOpenChange={setCreateOpen} />
      </div>
    );
  }

  const topReason = data.byReason[0];
  const topReasonLabel = topReason
    ? localize(topReason.reason, mermaReasonLabels)
    : "—";
  const topReasonSubtitle = topReason
    ? `${toFiniteNumber(topReason.costPercentage).toFixed(1)}% del costo`
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          onClick={() => setCreateOpen(true)}
          data-testid="open-record-shrinkage-btn"
        >
          <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
          Registrar merma
        </Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Costo Total de Mermas"
          value={formatCurrency(data.totalCostNio)}
          accent={data.totalCostNio > 0}
        />
        <StatCard
          label="Eventos de Merma"
          value={formatNumber(data.totalEventsCount)}
          subtitle={`${formatNumber(data.totalMovementsCount)} movimientos en kardex`}
        />
        <StatCard
          label="Motivo Principal"
          value={topReasonLabel}
          subtitle={topReasonSubtitle}
        />
      </div>

      {/* Desglose por motivo */}
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Desglose por motivo
            </h2>
            <p className="text-xs text-muted-foreground">
              Hacé clic en un motivo para filtrar el detalle por ingrediente
            </p>
          </div>
          {selectedReason && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedReason(null)}
            >
              Todos los motivos
            </Button>
          )}
        </div>

        <div className="space-y-2.5">
          {data.byReason.map((item) => {
            const isSelected = selectedReason === item.reason;
            const pct = toFiniteNumber(item.costPercentage);
            return (
              <button
                key={item.reason}
                type="button"
                aria-pressed={isSelected}
                onClick={() =>
                  setSelectedReason((prev) =>
                    prev === item.reason ? null : item.reason,
                  )
                }
                className={`w-full rounded-md border p-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 ${
                  isSelected
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-muted/40"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${REASON_BADGE_STYLES[item.reason]}`}
                    >
                      {localize(item.reason, mermaReasonLabels)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatNumber(item.eventCount)}{" "}
                      {item.eventCount === 1 ? "evento" : "eventos"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="font-semibold text-foreground">
                      {formatCurrency(item.totalCostNio)}
                    </span>
                    <span className="w-14 text-right text-xs text-muted-foreground">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${REASON_BAR_STYLES[item.reason]}`}
                    style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mermas por ingrediente */}
      <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
        <div className="border-b border-border px-4 py-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            Mermas por ingrediente
          </h2>
          {selectedReason && (
            <span className="text-xs text-muted-foreground">
              Filtrado por: {localize(selectedReason, mermaReasonLabels)}
            </span>
          )}
        </div>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/60">
                <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                  Insumo
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  UoM
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  Eventos
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  Cantidad
                </th>
                <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                  Motivo principal
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  Costo Merma
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  % del Total
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredInsumos.map((item) => (
                <tr
                  key={item.insumoId}
                  className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                >
                  <td className="px-4 py-3 font-medium text-foreground">
                    {item.insumoName}
                  </td>
                  <td className="px-4 py-3 text-right text-muted-foreground font-mono text-xs">
                    {item.consumptionUom}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {formatNumber(item.eventCount)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {formatNumber(item.totalQuantity)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${REASON_BADGE_STYLES[item.primaryReason]}`}
                    >
                      {localize(item.primaryReason, mermaReasonLabels)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold text-amber-700">
                    {formatCurrency(item.totalCostNio)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {toFiniteNumber(item.costPercentage).toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <FreshnessBadge generatedAt={data.generatedAt} />
      <RecordShrinkageDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
