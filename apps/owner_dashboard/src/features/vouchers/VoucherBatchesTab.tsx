'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, History, Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  useVoucherBatches,
  useVouchers,
  useVoidVoucher,
  useVoucherTransactions,
} from '@/hooks/use-vouchers';
import { useRbac } from '@/lib/rbac';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatDate, formatDateTime } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import type { VoucherListItem, VoucherListQuery, VoucherStatus } from '@/types/vouchers';
import {
  VOUCHER_STATUS_LABELS,
  VOUCHER_TRANSACTION_TYPE_LABELS,
} from '@/types/vouchers';

const STATUS_BADGE_VARIANT: Record<
  VoucherStatus,
  'success' | 'info' | 'default' | 'warning' | 'destructive'
> = {
  ACTIVE: 'success',
  RESERVED: 'info',
  REDEEMED: 'default',
  EXPIRED: 'warning',
  VOID: 'destructive',
};

const STATUS_FILTER_OPTIONS: { value: VoucherStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'ACTIVE', label: 'Activos' },
  { value: 'RESERVED', label: 'Reservados' },
  { value: 'REDEEMED', label: 'Canjeados' },
  { value: 'EXPIRED', label: 'Vencidos' },
  { value: 'VOID', label: 'Anulados' },
];

/** Codes are dash-grouped on the wire (D4): normalize for search matching. */
function normalizeCode(code: string): string {
  return code.replace(/-/g, '').toUpperCase();
}

/**
 * Issue #924 (T7, S26/D2/D11): the "Lotes y canjes" tab — per-batch metrics
 * with the campaign prefix, the expandable/filterable voucher list of each
 * batch, the individual void action (audited) and the ledger view.
 */
export function VoucherBatchesTab() {
  const { canPerformAction } = useRbac();
  const canWrite = canPerformAction('vouchers.write');
  const { data: batches, isLoading, error, refetch } = useVoucherBatches();
  const voidVoucher = useVoidVoucher();

  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<VoucherStatus | 'all'>('all');
  const [codeSearch, setCodeSearch] = useState('');
  const [voidingVoucher, setVoidingVoucher] = useState<VoucherListItem | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [ledgerVoucher, setLedgerVoucher] = useState<VoucherListItem | null>(null);

  // The voucher list of the expanded batch only. Filters are part of the
  // cache key server-side (status travels) and client-side (code search,
  // which is a presentation concern of the dash-grouped codes).
  const listQuery: VoucherListQuery = useMemo(
    () => ({
      batch_id: expandedBatchId ?? undefined,
      status: statusFilter === 'all' ? undefined : statusFilter,
      limit: 100,
    }),
    [expandedBatchId, statusFilter],
  );
  const {
    data: vouchers,
    isLoading: isVouchersLoading,
  } = useVouchers(listQuery, { enabled: !!expandedBatchId });

  const filteredVouchers = (vouchers?.data ?? []).filter((v) => {
    const matchesCode =
      !codeSearch || normalizeCode(v.code).includes(normalizeCode(codeSearch));
    return matchesCode;
  });

  const handleVoidConfirm = async () => {
    if (!voidingVoucher) return;
    try {
      await voidVoucher.mutateAsync({
        id: voidingVoucher.id,
        dto: voidReason.trim() ? { reason: voidReason.trim() } : undefined,
      });
      toast({
        variant: 'success',
        title: 'Vale anulado',
        description: 'La anulación quedó registrada en el historial del vale.',
      });
      setVoidingVoucher(null);
      setVoidReason('');
      refetch();
    } catch (err) {
      toast({
        title: 'Error al anular el vale',
        description: getApiErrorMessage(err, 'No se pudo anular el vale'),
        variant: 'destructive',
      });
    }
  };

  if (isLoading) {
    return (
      <div
        className="flex items-center justify-center h-64"
        role="status"
        aria-label="Cargando lotes"
      >
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-8 text-destructive">
        <p>Error al cargar los lotes: {(error as Error).message}</p>
        <Button onClick={() => refetch()} className="ml-2 mt-2" variant="outline" size="sm">
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40px]"></TableHead>
              <TableHead>Plantilla</TableHead>
              <TableHead>Prefijo</TableHead>
              <TableHead className="text-right">Emitidos</TableHead>
              <TableHead className="text-right">Canjeados</TableHead>
              <TableHead className="text-right">Reservados</TableHead>
              <TableHead className="text-right">Vencidos</TableHead>
              <TableHead className="text-right">Anulados</TableHead>
              <TableHead className="w-[100px] text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(batches ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  Todavía no se han emitido vales
                </TableCell>
              </TableRow>
            ) : (
              (batches ?? []).map((batch) => (
                <TableRow key={batch.batch_id}>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setExpandedBatchId((current) =>
                          current === batch.batch_id ? null : batch.batch_id,
                        )
                      }
                      aria-label="Ver canjes"
                    >
                      {expandedBatchId === batch.batch_id ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </Button>
                  </TableCell>
                  <TableCell className="font-medium">{batch.template_name}</TableCell>
                  <TableCell>
                    {batch.campaign_prefix ? (
                      <Badge variant="outline">{batch.campaign_prefix}</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {batch.issued_count}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {batch.redeemed_count}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {batch.reserved_count}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {batch.expired_count}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {batch.void_count}
                  </TableCell>
                  <TableCell className="text-right"></TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {expandedBatchId && (
        <div className="space-y-3 rounded-md border p-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 max-w-md">
              <label htmlFor="voucher-code-search" className="sr-only">
                Buscar código
              </label>
              <Input
                id="voucher-code-search"
                placeholder="Buscar código..."
                value={codeSearch}
                onChange={(e) => setCodeSearch(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="voucher-status-filter">Filtrar por estado</Label>
              <select
                id="voucher-status-filter"
                aria-label="Filtrar por estado"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as VoucherStatus | 'all')
                }
              >
                {STATUS_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isVouchersLoading ? (
            <p className="text-sm text-muted-foreground">Cargando canjes...</p>
          ) : filteredVouchers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay vales que coincidan con el filtro.
            </p>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Código</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Vence</TableHead>
                    <TableHead>Canjeado el</TableHead>
                    <TableHead>Factura</TableHead>
                    <TableHead>Terminal</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredVouchers.map((voucher) => (
                    <TableRow key={voucher.id}>
                      <TableCell className="font-mono text-sm">{voucher.code}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_BADGE_VARIANT[voucher.status]}>
                          {VOUCHER_STATUS_LABELS[voucher.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        {voucher.expires_at ? formatDate(voucher.expires_at) : '—'}
                      </TableCell>
                      <TableCell className="text-sm">
                        {voucher.redeemed_at ? formatDateTime(voucher.redeemed_at) : '—'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {voucher.redeemed_invoice_id
                          ? `…${voucher.redeemed_invoice_id.slice(-8)}`
                          : '—'}
                      </TableCell>
                      <TableCell className="text-sm">
                        {voucher.redeemed_terminal_id ?? '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setLedgerVoucher(voucher)}
                            aria-label="Historial"
                          >
                            <History className="h-4 w-4" />
                          </Button>
                          {canWrite &&
                            (voucher.status === 'ACTIVE' ||
                              voucher.status === 'RESERVED') && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-destructive hover:text-destructive"
                                onClick={() => {
                                  setVoidReason('');
                                  setVoidingVoucher(voucher);
                                }}
                                disabled={voidVoucher.isPending}
                                aria-label={`Anular vale ${voucher.code}`}
                              >
                                <Ban className="h-4 w-4" />
                              </Button>
                            )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}

      {/* Void ALWAYS asks for explicit confirmation with an optional reason:
          the backend records it in the VOID ledger row's metadata. */}
      <Dialog
        open={!!voidingVoucher}
        onOpenChange={(open) => !open && setVoidingVoucher(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Anular vale</DialogTitle>
            <DialogDescription>
              {voidingVoucher
                ? `El vale ${voidingVoucher.code} quedará ANULADO y ya no podrá canjearse. La anulación queda registrada en el historial del vale.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-reason">Motivo (opcional)</Label>
            <Input
              id="void-reason"
              placeholder="Ej: Se perdieron los cupones impresos"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setVoidingVoucher(null)}
              disabled={voidVoucher.isPending}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void handleVoidConfirm()}
              disabled={voidVoucher.isPending}
              className="text-destructive hover:text-destructive"
            >
              {voidVoucher.isPending ? 'Anulando...' : 'Anular vale'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ledger view (S9/S25): the append-only trail of the vale. */}
      {ledgerVoucher && (
        <LedgerDialog
          voucher={ledgerVoucher}
          onClose={() => setLedgerVoucher(null)}
        />
      )}
    </div>
  );
}

function LedgerDialog({
  voucher,
  onClose,
}: {
  voucher: VoucherListItem;
  onClose: () => void;
}) {
  const { data: transactions, isLoading, error } = useVoucherTransactions(voucher.id);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Historial del vale</DialogTitle>
          <DialogDescription>
            {voucher.code} — cada transición del ciclo de vida queda registrada
            con su actor.
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Cargando historial...</p>
        ) : error ? (
          <p className="text-sm text-destructive">
            Error al cargar el historial: {(error as Error).message}
          </p>
        ) : (transactions ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin registros.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Terminal</TableHead>
                  <TableHead>Factura</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(transactions ?? []).map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell>
                      <Badge variant="outline">
                        {VOUCHER_TRANSACTION_TYPE_LABELS[tx.type] ?? tx.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {formatDateTime(tx.created_at)}
                    </TableCell>
                    <TableCell className="text-sm">{tx.terminal_id ?? '—'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {tx.invoice_id ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
