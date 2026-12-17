'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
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
import { Switch } from '@/components/ui/switch';
import { DialogFooter } from '@/components/ui/dialog';
import {
  voucherTemplateFormSchema,
  templateFormToCreateDto,
  templateFormToUpdateDto,
  isoToDateInputValue,
  type VoucherTemplateFormData,
  type VoucherTemplateFormInput,
} from './schema';
import { type VoucherTemplate, VoucherValueType, VOUCHER_VALUE_TYPE_LABELS } from '@/types/vouchers';
import { useCreateVoucherTemplate, useUpdateVoucherTemplate } from '@/hooks/use-vouchers';
import { toast } from '@/hooks/use-toast';
import { getApiErrorMessage } from '@/lib/api-error';

/**
 * Issue #924 (T7, S26, D1/D3): create/edit form of a voucher template.
 * The MVP carries ONLY the two backend value types (D1) and single_use
 * (D3), so the form offers exactly what the engine can honor — no control
 * that would mint instruments the POS cannot redeem.
 *
 * Validation mirrors the backend service BEFORE any write: value > 0,
 * percentages <= 100, min_purchase >= 0 and at least one validity policy.
 */
interface VoucherTemplateFormProps {
  initialData?: VoucherTemplate | null;
  onSuccess: () => void;
  onCancel: () => void;
}

export function VoucherTemplateForm({
  initialData,
  onSuccess,
  onCancel,
}: VoucherTemplateFormProps) {
  const isEditing = !!initialData;
  const createTemplate = useCreateVoucherTemplate();
  const updateTemplate = useUpdateVoucherTemplate();
  const isSubmitting = createTemplate.isPending || updateTemplate.isPending;

  const form = useForm<VoucherTemplateFormInput, unknown, VoucherTemplateFormData>({
    resolver: zodResolver(voucherTemplateFormSchema),
    defaultValues: {
      name: '',
      value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
      value: '' as unknown as VoucherTemplateFormInput['value'],
      min_purchase: '',
      valid_until: '',
      validity_days: '',
      is_active: true,
    },
    mode: 'onChange',
  });

  const watchedType = form.watch('value_type');
  const isPercentage = watchedType === VoucherValueType.PERCENTAGE_DISCOUNT;

  useEffect(() => {
    if (initialData) {
      form.reset({
        name: initialData.name,
        value_type: initialData.value_type,
        value: String(initialData.value),
        min_purchase:
          initialData.min_purchase === null ? '' : String(initialData.min_purchase),
        valid_until: isoToDateInputValue(initialData.valid_until),
        validity_days:
          initialData.validity_days === null ? '' : String(initialData.validity_days),
        is_active: initialData.is_active,
      });
    }
  }, [initialData, form]);

  const onSubmit = async (data: VoucherTemplateFormData) => {
    try {
      if (isEditing) {
        // Update: cleared fields travel as explicit nulls (clear contract).
        await updateTemplate.mutateAsync({
          id: initialData!.id,
          dto: templateFormToUpdateDto(data),
        });
        toast({ variant: 'success', title: 'Plantilla actualizada' });
      } else {
        await createTemplate.mutateAsync(templateFormToCreateDto(data));
        toast({ variant: 'success', title: 'Plantilla creada' });
      }
      onSuccess();
    } catch (error) {
      toast({
        title: 'Error al guardar la plantilla',
        description: getApiErrorMessage(error, 'No se pudo guardar la plantilla'),
        variant: 'destructive',
      });
    }
  };

  return (
    // noValidate: the application's own zod validation (via the RHF resolver)
    // is the single source of operator feedback — the same rule as the
    // promotions form (native bubbles would replace the Spanish inline
    // errors with the browser's own language and styling).
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="name">Nombre *</Label>
            <Input
              id="name"
              placeholder="Ej: Cupón de evento"
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <p className="text-sm text-destructive mt-1">
                {form.formState.errors.name.message}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="value_type">Tipo de valor *</Label>
            <Select
              onValueChange={(value) => {
                if (!value) return;
                form.setValue('value_type', value as VoucherValueType, {
                  shouldValidate: true,
                });
              }}
              value={watchedType}
            >
              <SelectTrigger aria-label="Tipo de valor">
                <SelectValue placeholder="Seleccione tipo" />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(VOUCHER_VALUE_TYPE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value as VoucherValueType}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="value">
              {isPercentage ? 'Porcentaje de descuento *' : 'Descuento fijo (C$) *'}
            </Label>
            <Input
              id="value"
              type="number"
              step="0.01"
              placeholder={isPercentage ? 'Ej: 15' : 'Ej: 50.00'}
              {...form.register('value')}
            />
            <p className="text-xs text-muted-foreground">
              {isPercentage
                ? 'Porcentaje que se descuenta del total de la venta (1 a 100).'
                : 'Cantidad fija en córdobas que se descuenta del total de la venta.'}
            </p>
            {form.formState.errors.value && (
              <p className="text-sm text-destructive mt-1">
                {form.formState.errors.value.message}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="min_purchase">Compra mínima (C$) (opcional)</Label>
            <Input
              id="min_purchase"
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              {...form.register('min_purchase')}
            />
            <p className="text-xs text-muted-foreground">
              Vacío = sin mínimo: el vale canjea en cualquier compra.
            </p>
            {form.formState.errors.min_purchase && (
              <p className="text-sm text-destructive mt-1">
                {form.formState.errors.min_purchase.message}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="valid_until">Fecha de vencimiento (opcional)</Label>
            <Input
              id="valid_until"
              type="date"
              {...form.register('valid_until')}
            />
            <p className="text-xs text-muted-foreground">
              Fecha absoluta: los vales vencen al final de ese día.
            </p>
            {form.formState.errors.valid_until && (
              <p className="text-sm text-destructive mt-1">
                {form.formState.errors.valid_until.message}
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="validity_days">Días de validez (opcional)</Label>
            <Input
              id="validity_days"
              type="number"
              min="1"
              placeholder="Ej: 30"
              {...form.register('validity_days')}
            />
            <p className="text-xs text-muted-foreground">
              Vigencia relativa: cada vale vence N días después de emitirse.
            </p>
            {form.formState.errors.validity_days && (
              <p className="text-sm text-destructive mt-1">
                {form.formState.errors.validity_days.message}
              </p>
            )}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Cada vale emitido toma su vencimiento al emitirse: se usa la más
          temprana de las dos políticas cuando ambas están definidas. Un solo
          uso por vale.
        </p>

        {isEditing && (
          <div className="flex items-end">
            <Label className="flex items-center gap-2 cursor-pointer w-full">
              <Switch
                checked={form.getValues('is_active') ?? true}
                onCheckedChange={(checked) =>
                  form.setValue('is_active', checked, { shouldValidate: true })
                }
              />
              <span>Activa (las plantillas inactivas no pueden emitir vales)</span>
            </Label>
          </div>
        )}
        {!isEditing && (
          <p className="text-sm text-muted-foreground">
            La plantilla se crea activa
          </p>
        )}
      </div>

      <DialogFooter className="border-t pt-4">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Guardando...' : isEditing ? 'Actualizar' : 'Crear'}
        </Button>
      </DialogFooter>
    </form>
  );
}
