'use client';

import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { usePromotionUsage } from '@/hooks/use-promotions';
import {
  type Promotion,
  type PromotionUsagePeriod,
  type PromotionUsageReport,
} from '@/types/promotions';
import { formatDateTime } from '@/lib/utils';

const PERIOD_FILTER_LABELS: Record<PromotionUsagePeriod, string> = {
  day: 'Por día',
  month: 'Por mes',
};

/**
 * Issue #1136 (S9/S10, T6): per-promotion usage report dialog — consumo vs
 * cupo with the EFFECTIVE window of the gate, canjes por período (buckets)
 * and the sales that used the promotion, straight from the real
 * `GET /promotions/:id/usage` endpoint. Spanish backoffice copy, the repo's
 * design-system primitives only.
 */
export function PromotionUsageReportDialog({
  promotion,
  open,
  onOpenChange,
}: {
  promotion: Promotion | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        {promotion && (
          <PromotionUsageReportBody
            key={promotion.id}
            promotion={promotion}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Keyed by promotion id (see above) so switching promotions remounts the
 * body: the groupBy/from/to filters always start from the promotion's own
 * window instead of leaking the previous promotion's filters.
 */
function PromotionUsageReportBody({
  promotion,
  onClose,
}: {
  promotion: Promotion;
  onClose: () => void;
}) {
  // Default bucket size = the window the cap gate itself uses (same default
  // the backend applies when groupBy is omitted).
  const [groupBy, setGroupBy] = useState<PromotionUsagePeriod>(
    promotion.max_uses_period ?? 'day',
  );
  // Calendar-date inputs ('YYYY-MM-DD' or '') — the backend interprets them
  // in America/Managua and rejects inverted ranges with 400.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const params = {
    groupBy,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const { data: report, isLoading, error, refetch, isRefetching } = usePromotionUsage(
    promotion.id,
    params,
  );

  // The auditable renewal with its confirmation dialog lives on the list
  // row (see PromotionsList): ONE write path, next to the per-row cap
  // label it resets. This dialog is the read-only report (S10).

  return (
    <>
      <DialogHeader>
        <DialogTitle>Reporte de canjes</DialogTitle>
        <DialogDescription>{promotion.name}</DialogDescription>
      </DialogHeader>

      {isLoading ? (
        <div
          className="flex items-center justify-center h-40"
          role="status"
          aria-label={`Cargando reporte de canjes de ${promotion.name}`}
        >
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      ) : error ? (
        <div className="text-center py-6 text-destructive" role="alert">
          <p>Error al cargar el reporte: {(error as Error).message}</p>
          <Button
            onClick={() => void refetch()}
            className="mt-2"
            variant="outline"
            size="sm"
          >
            Reintentar
          </Button>
        </div>
      ) : (
        <UsageReportView
          report={report}
          groupBy={groupBy}
          onGroupByChange={setGroupBy}
          from={from}
          to={to}
          onFromChange={setFrom}
          onToChange={setTo}
          onResetFilters={() => {
            setGroupBy(promotion.max_uses_period ?? 'day');
            setFrom('');
            setTo('');
          }}
          isRefetching={isRefetching}
        />
      )}

      <DialogFooter className="border-t pt-4">
        <Button type="button" variant="outline" onClick={onClose}>
          Cerrar
        </Button>
      </DialogFooter>
    </>
  );
}

function UsageReportView({
  report,
  groupBy,
  onGroupByChange,
  from,
  to,
  onFromChange,
  onToChange,
  onResetFilters,
  isRefetching,
}: {
  report: PromotionUsageReport | undefined;
  groupBy: PromotionUsagePeriod;
  onGroupByChange: (value: PromotionUsagePeriod) => void;
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onResetFilters: () => void;
  isRefetching: boolean;
}) {
  if (!report) return null;

  const { promotion, window, consumption, total_redemptions, buckets, redemptions } = report;
  // In accumulated mode there is no window to count in: the report grounds
  // itself in the #947 materialized counter (D3/D7).
  const inWindowCount = consumption.current_window_redemptions ?? consumption.used_count;
  const hasCap = consumption.max_uses != null;
  const isExhausted = hasCap && (consumption.remaining ?? 0) <= 0;

  return (
    <div className="space-y-5">
      {/* Consumption vs cap, with the effective window of the gate. */}
      <section aria-label="Consumo del cupo" className="rounded-md border p-4 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-2xl font-bold tabular-nums" data-testid="usage-consumption">
            {hasCap ? `${inWindowCount} / ${consumption.max_uses}` : `${inWindowCount} / ∞`}
            {promotion.max_uses_period === 'month' && ' este mes'}
            {promotion.max_uses_period === 'day' && ' hoy'}
          </p>
          {hasCap ? (
            <span
              className={
                isExhausted
                  ? 'text-sm font-medium text-destructive'
                  : 'text-sm text-muted-foreground'
              }
              data-testid="usage-remaining"
            >
              {isExhausted ? 'Cupo agotado' : `Quedan ${consumption.remaining} canjes`}
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">Sin tope de usos</span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {window ? (
            <span className="flex items-center gap-1">
              <CalendarDays className="h-4 w-4" />
              Ventana vigente desde {formatDateTime(window.started_at)}
            </span>
          ) : (
            <span>Cupo acumulado (sin ventana de período)</span>
          )}
          <span className="tabular-nums">
            Total histórico de canjes: {total_redemptions}
          </span>
        </div>
      </section>

      {/* Filters: bucket size + optional fiscal-local calendar range (S10). */}
      <section aria-label="Filtros del reporte" className="grid gap-3 sm:grid-cols-3 items-end">
        <div>
          <Label htmlFor="usage-group-by">Agrupar canjes por</Label>
          <Select value={groupBy} onValueChange={(value) => value && onGroupByChange(value as PromotionUsagePeriod)}>
            <SelectTrigger id="usage-group-by" aria-label="Agrupar canjes por">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="day">{PERIOD_FILTER_LABELS.day}</SelectItem>
              <SelectItem value="month">{PERIOD_FILTER_LABELS.month}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="usage-from">Desde (opcional)</Label>
          <Input
            id="usage-from"
            type="date"
            value={from}
            onChange={(e) => onFromChange(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Label htmlFor="usage-to">Hasta (opcional)</Label>
            <Input
              id="usage-to"
              type="date"
              value={to}
              onChange={(e) => onToChange(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-end"
            onClick={onResetFilters}
            disabled={isRefetching}
          >
            Limpiar
          </Button>
        </div>
      </section>

      {/* Redemptions by period (fiscal-local buckets from the backend). */}
      <section aria-label="Canjes por período" className="space-y-2">
        <h3 className="text-sm font-semibold">Canjes por período</h3>
        {buckets.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="usage-buckets-empty">
            Sin canjes registrados en el rango seleccionado.
          </p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Período</TableHead>
                  <TableHead className="text-right">Canjes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {buckets.map((bucket) => (
                  <TableRow key={bucket.period_start}>
                    <TableCell className="tabular-nums">{bucket.period_start}</TableCell>
                    <TableCell className="text-right tabular-nums">{bucket.count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* The sales that used the promotion (joined read-only to invoices). */}
      <section aria-label="Ventas que usaron la promoción" className="space-y-2">
        <h3 className="text-sm font-semibold">Ventas que usaron la promoción</h3>
        {redemptions.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="usage-redemptions-empty">
            Sin ventas registradas todavía: ningún canje ha consumido esta promoción.
          </p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Factura</TableHead>
                  <TableHead>Canjeado</TableHead>
                  <TableHead>Terminal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {redemptions.map((redemption) => (
                  <TableRow key={`${redemption.invoice_id}`}>
                    <TableCell className="font-medium">{redemption.invoice_number}</TableCell>
                    <TableCell className="text-sm">{formatDateTime(redemption.redeemed_at)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {redemption.source_device_id ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {redemptions.length > 0 && redemptions.length < total_redemptions && (
          <p className="text-xs text-muted-foreground">
            Mostrando las {redemptions.length} más recientes de {total_redemptions}.
          </p>
        )}
      </section>
    </div>
  );
}
