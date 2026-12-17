'use client';

import { useMemo, useState } from 'react';
import { Handshake, AlertCircle } from 'lucide-react';
import { LoadingState } from '@/components/ui/loading-state';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { ConvenioReport, ConvenioReportRow } from './corporate-metrics-api';

/**
 * "Consumo por convenio" table (#949, S8): which companies buy the most
 * under commercial agreements, aggregated by promotion_id + customer_id
 * (GET /sales/reports/convenios, D2/D3). The parent tab owns the query and
 * shares its date range; this component owns ONLY the sort state (§15:
 * active sort + direction visible, default sort matches the primary job —
 * negotiating renewals means "who spent the most first", so Monto acumulado
 * desc is the default).
 */

type ConvenioSortKey = 'monto' | 'usos';
type SortDir = 'asc' | 'desc';

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('es-NI', {
    style: 'currency',
    currency: 'NIO',
    minimumFractionDigits: 2,
  }).format(amount);
}

export function ConvenioReportTable({
  report,
  isLoading,
  error,
  onRetry,
}: {
  report: ConvenioReport | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const [sortKey, setSortKey] = useState<ConvenioSortKey>('monto');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const sortedRows = useMemo<ConvenioReportRow[]>(() => {
    const rows = report?.rows ?? [];
    // Deterministic base order (§15): tie-break by promotion then customer id
    // so equal amounts never jump between renders.
    const stable = [...rows].sort((a, b) => {
      const ap = a.promotionId ?? '';
      const bp = b.promotionId ?? '';
      if (ap !== bp) return ap < bp ? -1 : 1;
      const ac = a.customerId ?? '';
      const bc = b.customerId ?? '';
      if (ac === bc) return 0;
      return ac < bc ? -1 : 1;
    });
    if (sortKey === 'monto') {
      stable.sort((a, b) =>
        sortDir === 'desc'
          ? b.totalDiscountNio - a.totalDiscountNio
          : a.totalDiscountNio - b.totalDiscountNio,
      );
    } else {
      stable.sort((a, b) =>
        sortDir === 'desc'
          ? b.usageCount - a.usageCount
          : a.usageCount - b.usageCount,
      );
    }
    return stable;
  }, [report, sortKey, sortDir]);

  const toggleSort = (key: ConvenioSortKey) => {
    if (key === sortKey) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const ariaSortFor = (key: ConvenioSortKey) =>
    key === sortKey
      ? sortDir === 'asc'
        ? 'ascending'
        : 'descending'
      : ('none' as const);

  const arrowFor = (key: ConvenioSortKey) =>
    key === sortKey ? (sortDir === 'asc' ? '↑' : '↓') : '';

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      <div className="border-b border-border bg-muted/40 px-4 py-3 sm:px-6 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Handshake className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">
            Consumo por convenio
          </h2>
        </div>
        <span className="hidden text-xs text-muted-foreground lg:inline">
          Empresas que más compran bajo convenio en el período
        </span>
      </div>

      {isLoading && (
        <LoadingState message="Cargando consumo por convenio..." />
      )}

      {!isLoading && error ? (
        <div className="p-4 sm:p-6">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>No se pudo consultar el consumo por convenio</AlertTitle>
            <AlertDescription className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Ocurrió un error al comunicarse con el servidor. Verifique su
                conexión y reintente.
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={onRetry}
                className="shrink-0 text-xs"
              >
                Reintentar
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {!isLoading && !error && sortedRows.length === 0 && (
        <EmptyState
          icon={Handshake}
          title="Sin consumo bajo convenio en este período"
          description="No se registraron descuentos de convenios en el rango de fechas seleccionado."
        />
      )}

      {!isLoading && !error && sortedRows.length > 0 && (
        <div className="overflow-x-auto">
          <table
            className="w-full text-left text-sm"
            aria-label="Consumo por convenio"
          >
            <thead className="border-b border-border bg-muted/20 text-xs font-semibold text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Convenio</th>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Empresa</th>
                <th
                  className="px-4 py-3 text-right"
                  aria-sort={ariaSortFor('monto')}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('monto')}
                    className="inline-flex items-center gap-1 font-medium hover:text-foreground text-muted-foreground cursor-pointer"
                  >
                    Monto acumulado
                    <span aria-hidden="true">{arrowFor('monto')}</span>
                  </button>
                </th>
                <th
                  className="px-4 py-3 text-right sm:pr-6"
                  aria-sort={ariaSortFor('usos')}
                >
                  <button
                    type="button"
                    onClick={() => toggleSort('usos')}
                    className="inline-flex items-center gap-1 font-medium hover:text-foreground text-muted-foreground cursor-pointer"
                  >
                    Usos
                    <span aria-hidden="true">{arrowFor('usos')}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedRows.map((row) => (
                <tr
                  key={`${row.promotionId ?? 'legacy'}-${row.customerId ?? 'none'}`}
                  className="transition-colors hover:bg-muted/30"
                >
                  <td className="px-4 py-3.5">
                    {row.promotionName ? (
                      <span
                        className="font-medium text-foreground"
                        title={row.promotionName}
                      >
                        {row.promotionName}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">
                        Sin convenio identificado
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-muted-foreground">
                    {row.promotionCode ?? '—'}
                  </td>
                  <td className="px-4 py-3.5 text-foreground">
                    {row.customerName ?? '—'}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums font-bold text-foreground">
                    {formatCurrency(row.totalDiscountNio)}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-foreground sm:pr-6">
                    {row.usageCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
