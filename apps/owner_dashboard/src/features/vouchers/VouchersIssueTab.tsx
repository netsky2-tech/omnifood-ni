'use client';

import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  issueFormSchema,
  issueFormToDto,
  type IssueFormData,
  type IssueFormInput,
} from './schema';
import {
  downloadBatchCodesCsv,
  VOUCHER_PRINT_CSS,
  VOUCHER_PRINT_SHEET_ID,
} from './print-sheet';
import { useVoucherTemplates, useIssueVouchers } from '@/hooks/use-vouchers';
import { type IssueVouchersResponse, type VoucherTemplate } from '@/types/vouchers';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatDisplayDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';

/**
 * Issue #924 (T7, S19/S11, D2/D11): batch issuance. The operator picks an
 * ACTIVE template, a quantity (1..500) and an optional campaign prefix; the
 * backend mints the unique codes and this screen presents the batch result
 * with the printable codes sheet ("Imprimir hoja") and the CSV export.
 */
export function VouchersIssueTab() {
  const { data: templates, isLoading, error } = useVoucherTemplates();
  const issueVouchers = useIssueVouchers();

  const [batchResult, setBatchResult] = useState<IssueVouchersResponse | null>(null);
  const [resultTemplate, setResultTemplate] = useState<VoucherTemplate | null>(null);

  const form = useForm<IssueFormInput, unknown, IssueFormData>({
    resolver: zodResolver(issueFormSchema),
    defaultValues: {
      template_id: '',
      quantity: '' as unknown as IssueFormInput['quantity'],
      prefix: '',
    },
    mode: 'onChange',
  });

  // Only ACTIVE templates can mint instruments (the backend's 404/400
  // answer would otherwise be the only feedback). Inactive ones never
  // appear as options.
  const activeTemplates = useMemo(
    () => (templates ?? []).filter((t) => t.is_active),
    [templates],
  );

  const onSubmit = async (data: IssueFormData) => {
    try {
      const result = await issueVouchers.mutateAsync(issueFormToDto(data));
      const template = (templates ?? []).find((t) => t.id === result.template_id) ?? null;
      setBatchResult(result);
      setResultTemplate(template);
      toast({
        variant: 'success',
        title: 'Lote emitido',
        description: `Se emitieron ${result.count} vales.`,
      });
    } catch (err) {
      toast({
        title: 'Error al emitir el lote',
        description: getApiErrorMessage(err, 'No se pudo emitir el lote de vales'),
        variant: 'destructive',
      });
    }
  };

  const handlePrint = () => window.print();
  const handleCsv = () => {
    if (!batchResult || !resultTemplate) return;
    const prefix = batchResult.vouchers[0]?.code.split('-')[0] ?? null;
    downloadBatchCodesCsv(batchResult, resultTemplate, prefix);
  };

  // The expiry shown on the sheet is the batch's own resolved value (they
  // are all identical: one issuance resolves one template policy once).
  const batchExpiry = batchResult?.vouchers[0]?.expires_at ?? null;
  const batchPrefix = batchResult?.vouchers[0]?.code.split('-')[0] ?? null;

  if (isLoading) {
    return (
      <div
        className="flex items-center justify-center h-64"
        role="status"
        aria-label="Cargando plantillas"
      >
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-8 text-destructive">
        <p>Error al cargar las plantillas: {(error as Error).message}</p>
      </div>
    );
  }

  if (activeTemplates.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-muted-foreground">
          Cree y active una plantilla primero: los vales se emiten desde una
          plantilla activa.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Print CSS: only the codes sheet reaches the paper. */}
      <style>{VOUCHER_PRINT_CSS}</style>

      <Card>
        <CardHeader>
          <CardTitle>Emitir lote de vales</CardTitle>
          <CardDescription>
            Genere códigos únicos listos para imprimir. Cada vale vale una sola
            vez (un solo uso) y vence según la plantilla elegida.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            noValidate
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Label htmlFor="issue-template">Plantilla</Label>
                {/* Native select on purpose: Radix Select forbids empty-string
                    option values, and '' is the explicit "nothing picked"
                    state the schema rejects with a Spanish error. */}
                <select
                  id="issue-template"
                  aria-label="Plantilla"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={form.watch('template_id')}
                  onChange={(e) =>
                    form.setValue('template_id', e.target.value, {
                      shouldValidate: true,
                    })
                  }
                >
                  <option value="">Seleccione una plantilla activa</option>
                  {activeTemplates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} —{' '}
                      {template.value_type === 'PERCENTAGE_DISCOUNT'
                        ? `${template.value}%`
                        : `C$ ${template.value}`}
                    </option>
                  ))}
                </select>
                {form.formState.errors.template_id && (
                  <p className="text-sm text-destructive mt-1">
                    {form.formState.errors.template_id.message}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="issue-quantity">Cantidad</Label>
                <Input
                  id="issue-quantity"
                  type="number"
                  min="1"
                  max="500"
                  placeholder="Ej: 100"
                  {...form.register('quantity')}
                />
                <p className="text-xs text-muted-foreground">Entre 1 y 500 por lote.</p>
                {form.formState.errors.quantity && (
                  <p className="text-sm text-destructive mt-1">
                    {form.formState.errors.quantity.message}
                  </p>
                )}
              </div>
            </div>
            <div>
              <Label htmlFor="issue-prefix">Prefijo de campaña (opcional)</Label>
              <Input
                id="issue-prefix"
                placeholder="Ej: EVENTO9"
                maxLength={8}
                {...form.register('prefix')}
              />
              <p className="text-xs text-muted-foreground">
                Hasta 8 caracteres en mayúsculas y números: identifica a la
                empresa o campaña del lote (Ej: EVT9).
              </p>
              {form.formState.errors.prefix && (
                <p className="text-sm text-destructive mt-1">
                  {form.formState.errors.prefix.message}
                </p>
              )}
            </div>
            <Button type="submit" disabled={issueVouchers.isPending}>
              {issueVouchers.isPending ? 'Emitiendo...' : 'Emitir vales'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {batchResult && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Lote emitido</CardTitle>
              <CardDescription>
                {resultTemplate?.name} · {batchResult.count} códigos
                {batchPrefix ? ` · Prefijo ${batchPrefix}` : ''}
                {batchExpiry ? ` · Vence el ${formatDisplayDate(batchExpiry)}` : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={handlePrint} className="gap-2">
                  <Printer className="h-4 w-4" />
                  <span>Imprimir hoja</span>
                </Button>
                <Button variant="outline" onClick={handleCsv} className="gap-2">
                  <span>Exportar CSV</span>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Imprima o exporte ahora: por seguridad los códigos no vuelven
                a listarse completos después de salir de esta pantalla.
              </p>
            </CardContent>
          </Card>

          {/* Printable sheet (S11): campaign/template name, prefix, expiry
              and the codes in a grid. On screen it doubles as the preview;
              in print it is the ONLY content that reaches the paper. */}
          <div
            id={VOUCHER_PRINT_SHEET_ID}
            data-testid="voucher-print-sheet"
            className="rounded-md border border-border bg-white p-6 print:border-0 print:rounded-none"
          >
            <div className="text-center mb-4">
              <h2 className="text-lg font-bold text-foreground">
                Vales — {resultTemplate?.name}
              </h2>
              <p className="text-sm text-muted-foreground">
                {batchPrefix ? `Prefijo de campaña: ${batchPrefix} · ` : ''}
                {batchResult.count} códigos
                {batchExpiry ? ` · Vence el ${formatDisplayDate(batchExpiry)}` : ''}
              </p>
              <p className="text-xs text-muted-foreground">
                Presente el código al facturar. Cada código es de un solo uso.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {batchResult.vouchers.map((voucher) => (
                <div
                  key={voucher.id}
                  className="rounded border border-border px-3 py-2 text-center"
                >
                  <p className="font-mono text-sm font-semibold tracking-wide text-foreground break-all">
                    {voucher.code}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {resultTemplate?.name}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
