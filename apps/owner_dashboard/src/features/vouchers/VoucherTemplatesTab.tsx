'use client';

import { useState } from 'react';
import { Plus, Search, Edit } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  useVoucherTemplates,
  useDeactivateVoucherTemplate,
} from '@/hooks/use-vouchers';
import { useRbac } from '@/lib/rbac';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import {
  type VoucherTemplate,
  VoucherValueType,
  VOUCHER_VALUE_TYPE_LABELS,
} from '@/types/vouchers';
import { VoucherTemplateForm } from './VoucherTemplateForm';

/** Issue #924 (T7, S26): the "Plantillas" tab — CRUD of the templates. */
export function VoucherTemplatesTab() {
  const { canPerformAction } = useRbac();
  const canWrite = canPerformAction('vouchers.write');
  const { data: templates, isLoading, error, refetch } = useVoucherTemplates();
  const deactivateTemplate = useDeactivateVoucherTemplate();

  const [searchQuery, setSearchQuery] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<VoucherTemplate | null>(null);
  const [deactivatingTemplate, setDeactivatingTemplate] =
    useState<VoucherTemplate | null>(null);

  const filteredTemplates =
    templates?.filter((t) =>
      t.name.toLowerCase().includes(searchQuery.toLowerCase()),
    ) ?? [];

  const handleEdit = (template: VoucherTemplate) => {
    setEditingTemplate(template);
    setIsFormOpen(true);
  };

  const handleFormClose = () => {
    setIsFormOpen(false);
    setEditingTemplate(null);
    refetch();
  };

  const handleDeactivate = async () => {
    if (!deactivatingTemplate) return;
    try {
      await deactivateTemplate.mutateAsync(deactivatingTemplate.id);
      toast({
        variant: 'success',
        title: 'Plantilla desactivada',
        description:
          'La plantilla ya no puede emitir vales; los ya emitidos mantienen su vigencia.',
      });
    } catch (err) {
      toast({
        title: 'Error al desactivar',
        description: getApiErrorMessage(err, 'No se pudo desactivar la plantilla'),
        variant: 'destructive',
      });
    } finally {
      setDeactivatingTemplate(null);
      refetch();
    }
  };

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
        <Button onClick={() => refetch()} className="ml-2 mt-2" variant="outline" size="sm">
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="voucher-template-search" className="sr-only">
            Buscar plantillas
          </label>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id="voucher-template-search"
            placeholder="Buscar por nombre..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        {canWrite && (
          <Button
            onClick={() => {
              setEditingTemplate(null);
              setIsFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4 mr-2" />
            Nueva plantilla
          </Button>
        )}
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="text-right">Compra mínima</TableHead>
              <TableHead>Vigencia</TableHead>
              <TableHead className="w-[80px]">Estado</TableHead>
              <TableHead className="w-[100px] text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredTemplates.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                  No se encontraron plantillas
                </TableCell>
              </TableRow>
            ) : (
              filteredTemplates.map((template) => (
                <TableRow key={template.id}>
                  <TableCell className="font-medium">{template.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {VOUCHER_VALUE_TYPE_LABELS[template.value_type]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {template.value_type === VoucherValueType.PERCENTAGE_DISCOUNT
                      ? `${template.value}%`
                      : formatCurrency(template.value)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {template.min_purchase === null ? '—' : formatCurrency(template.min_purchase)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {template.valid_until && `Hasta: ${formatDate(template.valid_until)}`}
                    {template.valid_until && template.validity_days ? ' · ' : ''}
                    {template.validity_days ? `${template.validity_days} días` : ''}
                    {!template.valid_until && !template.validity_days ? '—' : ''}
                  </TableCell>
                  <TableCell>
                    {canWrite ? (
                      <Switch
                        checked={template.is_active}
                        onCheckedChange={() => setDeactivatingTemplate(template)}
                        disabled={deactivateTemplate.isPending}
                        aria-label={template.is_active ? 'Desactivar' : 'Activar'}
                      />
                    ) : (
                      <Badge variant={template.is_active ? 'default' : 'secondary'}>
                        {template.is_active ? 'Activa' : 'Inactiva'}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {canWrite && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleEdit(template)}
                        disabled={deactivateTemplate.isPending}
                        aria-label="Editar plantilla"
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingTemplate ? 'Editar Plantilla' : 'Nueva Plantilla'}
            </DialogTitle>
            <DialogDescription>
              {editingTemplate
                ? 'Modifique la configuración de la plantilla. Cada vale emitido toma su vencimiento al emitirse.'
                : 'Configure el valor y la vigencia de los vales que se emitirán desde esta plantilla.'}
            </DialogDescription>
          </DialogHeader>
          <VoucherTemplateForm
            initialData={editingTemplate}
            onSuccess={handleFormClose}
            onCancel={handleFormClose}
          />
        </DialogContent>
      </Dialog>

      {/* Deactivation ALWAYS asks for explicit confirmation: it is the same
          auditable backend endpoint as DELETE and stops new issuance. */}
      <Dialog
        open={!!deactivatingTemplate}
        onOpenChange={(open) => !open && setDeactivatingTemplate(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Desactivar plantilla</DialogTitle>
            <DialogDescription>
              {deactivatingTemplate
                ? `La plantilla «${deactivatingTemplate.name}» ya no podrá emitir vales. Los vales ya emitidos mantienen su vigencia y la plantilla puede reactivarse después.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeactivatingTemplate(null)}
              disabled={deactivateTemplate.isPending}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void handleDeactivate()}
              disabled={deactivateTemplate.isPending}
              className="text-destructive hover:text-destructive"
            >
              {deactivateTemplate.isPending ? 'Desactivando...' : 'Desactivar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
