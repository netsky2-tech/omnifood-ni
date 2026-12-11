import { useMemo, useState } from "react";
import { ExportButtons } from "@/components/export-buttons";
import { FreshnessBadge } from "@/components/freshness-badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { StatCard } from "@/components/ui/stat-card";
import { localize, rotationStatusLabels } from "@/lib/labels";
import { formatLocalDate } from "@/lib/utils";
import { downloadLowRotationExport } from "./sales-api";
import type { LowRotationProductItem, LowRotationSegment } from "./types";
import { useLowRotationReport } from "./use-sales-reports";

const WINDOW_PRESETS = [30, 60, 90] as const;

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("es-NI", {
    style: "currency",
    currency: "NIO",
    minimumFractionDigits: 2,
  }).format(amount);
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat("es-NI", {
    maximumFractionDigits: 2,
  }).format(n);
}

function formatShortDate(iso: string): string {
  const datePart = iso.slice(0, 10);
  const parts = datePart.split("-");
  if (parts.length !== 3) return datePart;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function buildPresetRange(days: number): { startDate: string; endDate: string } {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  return {
    startDate: formatLocalDate(start),
    endDate: formatLocalDate(end),
  };
}

function matchesSearch(item: LowRotationProductItem, term: string): boolean {
  const normalized = term.trim().toLowerCase();
  if (!normalized) return true;
  const name = item.productName.toLowerCase();
  const cat = (item.categoryLabel ?? item.categoryCode ?? "").toLowerCase();
  return name.includes(normalized) || cat.includes(normalized);
}

export interface LowRotationTabProps {
  startDate: string;
  endDate: string;
  onSelectRange: (range: { startDate: string; endDate: string }) => void;
}

export function LowRotationTab({
  startDate,
  endDate,
  onSelectRange,
}: LowRotationTabProps) {
  const [segment, setSegment] = useState<Exclude<LowRotationSegment, "all">>(
    "zero_sales",
  );
  const [search, setSearch] = useState("");

  const { data, isLoading, isError, refetch } = useLowRotationReport(
    startDate,
    endDate,
    50,
  );

  const activeItems = useMemo(() => {
    if (!data) return [];
    const base =
      segment === "zero_sales"
        ? data.zeroSalesProducts
        : data.lowRotationProducts;
    return base.filter((item) => matchesSearch(item, search));
  }, [data, segment, search]);

  const activePreset = useMemo(() => {
    const today = formatLocalDate(new Date());
    if (endDate !== today) return null;
    for (const days of WINDOW_PRESETS) {
      if (buildPresetRange(days).startDate === startDate) {
        return days;
      }
    }
    return null;
  }, [startDate, endDate]);

  const hasSearch = search.trim().length > 0;
  const rawSegmentCount =
    segment === "zero_sales"
      ? (data?.zeroSalesProducts.length ?? 0)
      : (data?.lowRotationProducts.length ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Ventana rápida de rotación"
            className="inline-flex rounded-lg border border-border bg-card p-1"
          >
            {WINDOW_PRESETS.map((days) => {
              const isSelected = activePreset === days;
              return (
                <button
                  key={days}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectRange(buildPresetRange(days))}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {days} días
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Segmento de rotación"
            className="inline-flex rounded-lg border border-border bg-card p-1"
          >
            <button
              type="button"
              aria-pressed={segment === "zero_sales"}
              onClick={() => setSegment("zero_sales")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                segment === "zero_sales"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Sin ventas ({data?.summary.zeroSalesCount ?? 0})
            </button>
            <button
              type="button"
              aria-pressed={segment === "low_rotation"}
              onClick={() => setSegment("low_rotation")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                segment === "low_rotation"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Menor rotación ({data?.summary.withSalesCount ?? 0})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto o categoría..."
              aria-label="Buscar producto o categoría"
              className="h-9 w-56 rounded-md border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            />
            {hasSearch && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSearch("")}
              >
                Limpiar filtro
              </Button>
            )}
          </div>

          <ExportButtons
            labelPrefix="Exportar baja rotación"
            disabled={isLoading || rawSegmentCount === 0}
            onExport={(format) =>
              downloadLowRotationExport(
                {
                  startDate,
                  endDate,
                  segment,
                },
                format,
              )
            }
          />
        </div>
      </div>

      {isLoading ? (
        <LoadingState message="Analizando rotación de productos..." />
      ) : isError || !data ? (
        <div className="rounded-lg border border-destructive/30 bg-card p-6 text-center space-y-3">
          <p className="text-sm font-medium text-foreground">
            No pudimos cargar el reporte de baja rotación para este período.
          </p>
          <p className="text-xs text-muted-foreground">
            Tus filtros de fecha siguen seleccionados. Podés reintentar la consulta.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            Reintentar
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Sin ventas en el período"
              value={String(data.summary.zeroSalesCount)}
              subtitle={`de ${data.summary.totalActiveProducts} activos`}
            />
            <StatCard
              label="Capital inmovilizado"
              value={
                data.summary.trackedDirectStockCount > 0
                  ? formatCurrency(data.summary.zeroSalesImmobilizedCapitalNio)
                  : "—"
              }
              subtitle={
                data.summary.trackedDirectStockCount > 0
                  ? "Stock directo sin salida"
                  : "Sin productos con stock directo"
              }
            />
            <StatCard
              label="Con stock sin salida"
              value={String(data.summary.zeroSalesWithStockCount)}
              subtitle="Requieren atención de reposición"
            />
            <StatCard
              label="Con ventas en el período"
              value={String(data.summary.withSalesCount)}
              subtitle={`Período de ${data.periodDays} días`}
            />
          </div>

          {activeItems.length === 0 ? (
            hasSearch ? (
              <div className="rounded-lg border border-border bg-card p-8 text-center space-y-3">
                <p className="text-sm font-medium text-foreground">
                  No encontramos productos para &ldquo;{search.trim()}&rdquo;
                </p>
                <p className="text-xs text-muted-foreground">
                  Limpiá la búsqueda para volver a ver los resultados del período.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSearch("")}
                >
                  Limpiar búsqueda
                </Button>
              </div>
            ) : (
              <EmptyState
                message={
                  segment === "zero_sales"
                    ? "Todos los productos activos registraron ventas en este período"
                    : "No hay productos con ventas registradas en este período"
                }
              />
            )
          ) : (
            <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/60">
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Producto
                      </th>
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Estado
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                        Unidades
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                        Ingreso neto
                      </th>
                      <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                        Última venta
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                        Stock actual
                      </th>
                      <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                        Capital inmovilizado
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeItems.map((item) => (
                      <tr
                        key={item.productId}
                        className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">
                            {item.productName}
                          </div>
                          {(item.categoryLabel || item.categoryCode) && (
                            <div className="text-xs text-muted-foreground">
                              {item.categoryLabel ?? item.categoryCode}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              item.rotationStatus === "ZERO_SALES"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-muted text-foreground"
                            }`}
                          >
                            {localize(item.rotationStatus, rotationStatusLabels)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-foreground">
                          {formatNumber(item.unitsSold)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-foreground">
                          {formatCurrency(item.netRevenueNio)}
                        </td>
                        <td className="px-4 py-3 text-foreground">
                          {item.lastSoldAt ? (
                            <div>
                              <div className="tabular-nums">
                                {formatShortDate(item.lastSoldAt)}
                              </div>
                              {item.daysSinceLastSale !== null && (
                                <div className="text-xs text-muted-foreground tabular-nums">
                                  Hace {item.daysSinceLastSale} días
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">
                              Nunca vendido
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-foreground">
                          {item.tracksDirectStock && item.currentStock !== null
                            ? `${formatNumber(item.currentStock)} ${item.uom}`
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-medium text-foreground">
                          {item.immobilizedCapitalNio !== null
                            ? formatCurrency(item.immobilizedCapitalNio)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Mostrando {activeItems.length} de {rawSegmentCount} productos
            </span>
            <FreshnessBadge generatedAt={data.generatedAt} />
          </div>
        </>
      )}
    </div>
  );
}
