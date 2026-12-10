import { useMemo, useState } from "react";
import { CalendarClock, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { localize, lotExpirationStatusLabels } from "@/lib/labels";
import { PremiumLocked } from "@/features/entitlements/premium-locked";
import { surfacePremiumCapability } from "@/lib/rbac";
import type { LotExpirationStatus } from "./types";
import { useLotExpirations } from "./use-inventory-reports";

const WINDOW_OPTIONS = [7, 15, 30] as const;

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

function formatDaysRemaining(days: number): string {
  if (days < -1) return `Vencido hace ${Math.abs(days)} días`;
  if (days === -1) return "Vencido hace 1 día";
  if (days === 0) return "Vence hoy";
  if (days === 1) return "En 1 día";
  return `En ${days} días`;
}

const STATUS_BADGE_STYLES: Record<LotExpirationStatus, string> = {
  EXPIRED: "bg-red-100 text-red-800",
  EXPIRING_SOON: "bg-amber-100 text-amber-800",
};

export function LotExpirationsSection({
  locked,
  onNavigateToShrinkage,
}: {
  locked: boolean;
  onNavigateToShrinkage: () => void;
}) {
  const [windowDays, setWindowDays] = useState<number>(15);
  const [statusFilter, setStatusFilter] = useState<"ALL" | LotExpirationStatus>(
    "ALL",
  );

  const { data, isLoading } = useLotExpirations(windowDays, !locked);

  const filteredLots = useMemo(() => {
    if (!data?.lots) return [];
    if (statusFilter === "ALL") return data.lots;
    return data.lots.filter((l) => l.status === statusFilter);
  }, [data?.lots, statusFilter]);

  if (locked) {
    return (
      <div className="space-y-3 pt-2 border-t border-border">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-base font-semibold text-foreground">
            Vencimiento de lotes (FEFO)
          </h2>
        </div>
        <PremiumLocked
          capability={surfacePremiumCapability("inventory.shrinkage")}
          featureName="Control y alertas de vencimiento de lotes"
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 pt-4 border-t border-border">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-base font-semibold text-foreground">
              Lotes vencidos y próximos a vencer
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Ordenados por FEFO (vencimiento más próximo primero). La baja física
            de lotes vencidos se registra desde el POS como merma por vencimiento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
            role="group"
            aria-label="Ventana de vencimiento"
          >
            {WINDOW_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={windowDays === days}
                onClick={() => setWindowDays(days)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  windowDays === days
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {days} días
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onNavigateToShrinkage}
            className="gap-1.5"
          >
            Ver mermas
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <LoadingState message="Cargando lotes próximos a vencer..." />
      ) : !data || data.totalLotsCount === 0 ? (
        <EmptyState
          message={`No hay lotes vencidos ni próximos a vencer en los próximos ${windowDays} días`}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                aria-pressed={statusFilter === "ALL"}
                onClick={() => setStatusFilter("ALL")}
                className={`rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                  statusFilter === "ALL"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                Todos ({data.totalLotsCount})
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "EXPIRED"}
                onClick={() => setStatusFilter("EXPIRED")}
                className={`rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                  statusFilter === "EXPIRED"
                    ? "bg-red-600 text-white"
                    : "bg-red-50 text-red-800 hover:bg-red-100"
                }`}
              >
                Vencidos ({data.expiredCount}) ·{" "}
                {formatCurrency(data.expiredValueNio)}
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "EXPIRING_SOON"}
                onClick={() => setStatusFilter("EXPIRING_SOON")}
                className={`rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
                  statusFilter === "EXPIRING_SOON"
                    ? "bg-amber-600 text-white"
                    : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                }`}
              >
                Por vencer ({data.expiringSoonCount}) ·{" "}
                {formatCurrency(data.expiringSoonValueNio)}
              </button>
            </div>
          </div>

          {filteredLots.length === 0 ? (
            <EmptyState message="No hay lotes con el estado seleccionado" />
          ) : (
            <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
              <div className="overflow-x-auto w-full">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/60">
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Insumo
                      </th>
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Lote
                      </th>
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Vencimiento
                      </th>
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Días restantes
                      </th>
                      <th className="px-4 py-3 text-center font-semibold uppercase text-xs text-muted-foreground">
                        Estado
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                        Stock remanente
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                        Valor en riesgo
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLots.map((lot) => (
                      <tr
                        key={lot.batchId}
                        className={`border-b border-border last:border-0 hover:bg-muted/40 transition-colors ${
                          lot.status === "EXPIRED" ? "bg-red-50/40" : ""
                        }`}
                      >
                        <td className="px-4 py-3 font-medium text-foreground">
                          {lot.insumoName}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-foreground">
                          {lot.batchNumber}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-foreground">
                          {lot.expirationDate}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-foreground">
                          {formatDaysRemaining(lot.daysRemaining)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_STYLES[lot.status]}`}
                          >
                            {localize(lot.status, lotExpirationStatusLabels)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-foreground">
                          {formatNumber(lot.remainingStock)}{" "}
                          <span className="text-xs text-muted-foreground font-mono">
                            {lot.consumptionUom}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold text-foreground">
                          {formatCurrency(lot.estimatedValueNio)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
