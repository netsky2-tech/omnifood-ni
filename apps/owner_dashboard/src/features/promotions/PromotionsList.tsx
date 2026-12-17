'use client';

import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Eye, Edit, Trash2, BarChart3, RefreshCw } from 'lucide-react';
import { useSafeSearchParams } from '@/lib/safe-search-params';
import { usePromotions, useTogglePromotion, useDeletePromotion, useRenewPromotionWindow } from '@/hooks/use-promotions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { useCatalogValues } from '@/features/catalog/use-catalog';
import { useProductById } from '@/features/catalog/use-product-search';
import { useCustomerById } from '@/features/customers/use-customer-search';
import { PromotionForm } from './PromotionForm';
import {
  PromotionUsageReportDialog,
} from './PromotionUsageReport';
import { formatPromotionCapLabel } from './cap-label';
import { type Promotion, PromotionType, PROMOTION_TYPE_LABELS } from '@/types/promotions';
import { formatCurrency, formatDate, DAYS_OF_WEEK } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { useRbac } from '@/lib/rbac';
import { getApiErrorMessage } from '@/lib/api-error';

/**
 * §17.6 display side: a stored target_product_id is a foreign key the
 * operator cannot read. The selector's edit-mode label source (useProductById,
 * the S3 hook) resolves it to the human name; an id the query cannot resolve
 * falls back to the same short-id display the category target already uses,
 * never the raw full uuid.
 */
function ProductTargetLabel({ id }: { id: string }) {
  const { data: product } = useProductById(id);

  return <>Producto: {product?.name ?? `…${id.slice(-8)}`}</>;
}

function CustomerTargetLabel({ id }: { id: string }) {
  const { data: customer } = useCustomerById(id);

  return <>Cliente: {customer?.name ?? `…${id.slice(-8)}`}</>;
}
export function PromotionsList() {
  const { canPerformAction } = useRbac();
  const canWrite = canPerformAction('promotions.write');
  const { data: promotions, isLoading, error, refetch } = usePromotions();
  const togglePromotion = useTogglePromotion();
  const deletePromotion = useDeletePromotion();
  // Issue #1136 (S9): the auditable renewal of the usage cap, with its own
  // confirmation dialog (below) and success/error toast feedback.
  const renewWindow = useRenewPromotionWindow();
  // T0.5'd: target_category_id is a uuid — resolve it to the category NAME
  // with the same synced-catalog query the form uses, including inactive
  // rows so an inactive target still renders as itself.
  const { data: catalogCategories } = useCatalogValues('SALES_PRODUCT_CATEGORY', true);
  const categoryNameById = useMemo(
    () => new Map((catalogCategories ?? []).map((value) => [value.id, value.name])),
    [catalogCategories],
  );
  const formatCategoryTarget = (id: string) =>
    categoryNameById.get(id) ?? `…${id.slice(-8)}`;

  const [searchParams, setSearchParams] = useSafeSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') ?? '');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPromotion, setEditingPromotion] = useState<Promotion | null>(null);
  // Contextual CREATE prefill (e.g. "Crear convenio" from a customer row):
  // never an edit — the prefill has no server id to PATCH.
  const [formPrefill, setFormPrefill] = useState<Partial<Promotion> | null>(null);
  const [viewingPromotion, setViewingPromotion] = useState<Promotion | null>(null);
  // Issue #1136 (S9): the promotion whose cap the operator is about to
  // renew (confirm dialog) and the one whose usage report is open.
  const [renewingPromotion, setRenewingPromotion] = useState<Promotion | null>(null);
  const [reportingPromotion, setReportingPromotion] = useState<Promotion | null>(null);

  useEffect(() => {
    const isNewConvenio = searchParams.get('new') === 'convenio';
    const customerId = searchParams.get('customerId');
    if (isNewConvenio && customerId) {
      setEditingPromotion(null);
      setFormPrefill({
        type: PromotionType.CONVENIO,
        target_customer_id: customerId,
        restriction_type: 'customer',
        name: `Convenio ${searchParams.get('customerName') ?? ''}`.trim(),
        priority: 10,
        is_stackable: true,
        discount_value: 10,
        is_active: true,
      });
      setIsFormOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('new');
      nextParams.delete('customerId');
      nextParams.delete('customerName');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const filteredPromotions = promotions?.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.id.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'all' || p.type === typeFilter;
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && p.is_active) ||
      (statusFilter === 'inactive' && !p.is_active);
    return matchesSearch && matchesType && matchesStatus;
  }) ?? [];

  const handleToggle = async (promotion: Promotion) => {
    try {
      await togglePromotion.mutateAsync({ id: promotion.id, isActive: !promotion.is_active });
      toast({
        variant: 'success',
        title: promotion.is_active ? 'Promoción desactivada' : 'Promoción activada',
      });
    } catch (err) {
      toast({
        title: 'Error al cambiar estado',
        description: getApiErrorMessage(err, 'No se pudo cambiar el estado de la promoción'),
        variant: 'destructive',
      });
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Está seguro de eliminar esta promoción?')) return;
    try {
      await deletePromotion.mutateAsync(id);
      toast({ variant: 'success', title: 'Promoción eliminada' });
    } catch (err) {
      toast({
        title: 'Error al eliminar',
        description: getApiErrorMessage(err, 'No se pudo eliminar la promoción'),
        variant: 'destructive',
      });
    }
  };

  const handleEdit = (promotion: Promotion) => {
    setFormPrefill(null);
    setEditingPromotion(promotion);
    setIsFormOpen(true);
  };

  const handleView = (promotion: Promotion) => {
    setViewingPromotion(promotion);
  };

  const handleRenewConfirm = async () => {
    if (!renewingPromotion) return;
    try {
      await renewWindow.mutateAsync(renewingPromotion.id);
      toast({
        variant: 'success',
        title: 'Cupo renovado',
        description:
          'El contador volvió a 0 y la ventana se movió a ahora. La acción quedó registrada en la auditoría.',
      });
    } catch (err) {
      toast({
        title: 'Error al renovar el cupo',
        description: getApiErrorMessage(err, 'No se pudo renovar el cupo de la promoción'),
        variant: 'destructive',
      });
    } finally {
      setRenewingPromotion(null);
      refetch();
    }
  };

  const handleFormClose = () => {
    setIsFormOpen(false);
    setEditingPromotion(null);
    setFormPrefill(null);
    refetch();
  };

  const handleFormSuccess = () => {
    handleFormClose();
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64" role="status" aria-label="Cargando promociones">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-8 text-destructive">
        <p>Error al cargar promociones: {(error as Error).message}</p>
        <Button onClick={() => refetch()} className="ml-2 mt-2" variant="outline" size="sm">
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Promociones</h1>
          <p className="text-sm text-muted-foreground">Gestione promociones, descuentos y ofertas programadas</p>
        </div>
        {canWrite && (
          <Button onClick={() => { setEditingPromotion(null); setFormPrefill(null); setIsFormOpen(true); }}>
            <Plus className="h-4 w-4 mr-2" />
            Nueva Promoción
          </Button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="promotion-search" className="sr-only">Buscar promociones</label>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id="promotion-search"
            placeholder="Buscar por nombre o ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        <div className="flex gap-2">
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="w-[180px]" aria-label="Filtrar por tipo">
              <SelectValue placeholder="Tipo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {Object.entries(PROMOTION_TYPE_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[150px]" aria-label="Filtrar por estado">
              <SelectValue placeholder="Estado" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="active">Activas</SelectItem>
              <SelectItem value="inactive">Inactivas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40px]"></TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Objetivo</TableHead>
              <TableHead>Cliente / Convenio</TableHead>
              <TableHead>Programación</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>Prioridad</TableHead>
              <TableHead className="text-right">Cupo de usos</TableHead>
              <TableHead className="w-[80px]">Estado</TableHead>
              <TableHead className="w-[100px] text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredPromotions.length === 0 ? (
              <TableRow>
                  <TableCell colSpan={11} className="text-center py-8 text-muted-foreground">
                  No se encontraron promociones
                </TableCell>
              </TableRow>
            ) : (
              filteredPromotions.map((promotion) => (
                <TableRow key={promotion.id}>
                  <TableCell>
                    <Button variant="ghost" size="icon" onClick={() => handleView(promotion)}>
                      <Eye className="h-4 w-4" />
                    </Button>
                  </TableCell>
                  <TableCell className="font-medium">{promotion.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{PROMOTION_TYPE_LABELS[promotion.type]}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {promotion.target_product_id ? <ProductTargetLabel id={promotion.target_product_id} /> : ''}
                    {promotion.target_category_id ? `Categoría: ${formatCategoryTarget(promotion.target_category_id)}` : ''}
                    {!promotion.target_product_id && !promotion.target_category_id ? 'Global' : ''}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {promotion.code && <span>{promotion.code}</span>}
                    {promotion.restriction_type === 'bearer' && (
                      <Badge variant="outline" className="text-xs">
                        Código portador
                      </Badge>
                    )}
                    {promotion.target_customer_id && <CustomerTargetLabel id={promotion.target_customer_id} />}
                    {!promotion.code && !promotion.target_customer_id ? '—' : ''}
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className="flex flex-wrap gap-1">
                      {promotion.days_of_week?.length ? (
                        <>
                          {promotion.days_of_week.map((d) => (
                            <Badge key={d} variant="outline" className="text-xs">
                              {DAYS_OF_WEEK.find((day) => day.value === d)?.label.slice(0, 3)}
                            </Badge>
                          ))}
                        </>
                      ) : (
                        <span className="text-muted-foreground">Todos los días</span>
                      )}
                      {promotion.start_time && promotion.end_time && (
                        <span className="text-muted-foreground">
                          {promotion.start_time} - {promotion.end_time}
                        </span>
                      )}
                      {promotion.start_date && (
                        <span className="text-muted-foreground">
                          Desde: {formatDate(promotion.start_date)}
                        </span>
                      )}
                      {promotion.end_date && (
                        <span className="text-muted-foreground">
                          Hasta: {formatDate(promotion.end_date)}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {promotion.type === PromotionType.PERCENTAGE_DISCOUNT && (
                      <span>{promotion.discount_value}%</span>
                    )}
                    {promotion.type === PromotionType.FIXED_DISCOUNT && (
                      <span>{formatCurrency(promotion.discount_value)}</span>
                    )}
                    {promotion.type === PromotionType.BUY_X_GET_Y_FREE && (
                      <span>Compra {promotion.buy_quantity} Lleva {promotion.get_quantity}</span>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">{promotion.priority}</TableCell>
                  <TableCell className="text-right">
                    {/* Issue #1136 (S9): consumption vs cap, with the period
                        label when the cap has a window and ∞ when unlimited. */}
                    <span className="tabular-nums text-sm">
                      {formatPromotionCapLabel(promotion)}
                    </span>
                    <div className="flex items-center justify-end gap-1 mt-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => setReportingPromotion(promotion)}
                        aria-label="Ver reporte de canjes"
                      >
                        <BarChart3 className="h-4 w-4" />
                      </Button>
                      {canWrite && promotion.max_uses != null && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setRenewingPromotion(promotion)}
                          disabled={renewWindow.isPending}
                          aria-label="Renovar cupo"
                        >
                          <RefreshCw className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {canWrite ? (
                      <Switch
                        checked={promotion.is_active}
                        onCheckedChange={() => handleToggle(promotion)}
                        disabled={togglePromotion.isPending}
                        aria-label={promotion.is_active ? 'Desactivar' : 'Activar'}
                      />
                    ) : (
                      <Badge variant={promotion.is_active ? 'default' : 'secondary'}>
                        {promotion.is_active ? 'Activa' : 'Inactiva'}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleView(promotion)}
                        aria-label="Ver detalles"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {canWrite && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEdit(promotion)}
                            disabled={togglePromotion.isPending || deletePromotion.isPending}
                            aria-label="Editar promoción"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(promotion.id)}
                            disabled={togglePromotion.isPending || deletePromotion.isPending}
                            className="text-destructive hover:text-destructive"
                            aria-label="Eliminar promoción"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingPromotion ? 'Editar Promoción' : 'Nueva Promoción'}</DialogTitle>
            <DialogDescription>
              {editingPromotion
                ? 'Modifique los detalles de la promoción existente'
                : 'Cree una nueva promoción para sus productos'}
            </DialogDescription>
          </DialogHeader>
          <PromotionForm
            initialData={editingPromotion}
            prefill={formPrefill}
            onSuccess={handleFormSuccess}
            onCancel={handleFormClose}
          />
        </DialogContent>
      </Dialog>

      {viewingPromotion && (
        <Dialog open={!!viewingPromotion} onOpenChange={(open) => !open && setViewingPromotion(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Detalle de Promoción</DialogTitle>
              <DialogDescription>{viewingPromotion.name}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-muted-foreground">Tipo</p>
                  <p className="font-medium">{PROMOTION_TYPE_LABELS[viewingPromotion.type]}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Estado</p>
                  <Badge variant={viewingPromotion.is_active ? 'success' : 'destructive'}>
                    {viewingPromotion.is_active ? 'Activa' : 'Inactiva'}
                  </Badge>
                </div>
                <div>
                  <p className="text-muted-foreground">Prioridad</p>
                  <p className="font-medium tabular-nums">{viewingPromotion.priority}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Apilable</p>
                  <p className="font-medium">{viewingPromotion.is_stackable ? 'Sí' : 'No'}</p>
                </div>
                {viewingPromotion.target_product_id && (
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Producto objetivo</p>
                    <p className="font-medium"><ProductTargetLabel id={viewingPromotion.target_product_id} /></p>
                  </div>
                )}
                {viewingPromotion.target_category_id && (
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Categoría objetivo</p>
                    <p className="font-medium">{formatCategoryTarget(viewingPromotion.target_category_id)}</p>
                  </div>
                )}
                {viewingPromotion.code && (
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Código del Convenio</p>
                    <p className="font-medium">{viewingPromotion.code}</p>
                  </div>
                )}
                {viewingPromotion.restriction_type === 'bearer' && (
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Alcance</p>
                    <p className="font-medium">
                      Código portador: lo canjea cualquiera que presente el
                      código, sin cliente vinculado.
                    </p>
                  </div>
                )}
                {viewingPromotion.target_customer_id && (
                  <div className="col-span-2">
                    <p className="text-muted-foreground">Cliente / Empresa del Convenio</p>
                    <p className="font-medium"><CustomerTargetLabel id={viewingPromotion.target_customer_id} /></p>
                  </div>
                )}
              </div>
              <div>
                <p className="text-muted-foreground">Programación</p>
                <div className="space-y-1">
                  {viewingPromotion.days_of_week?.length ? (
                    <p>Días: {viewingPromotion.days_of_week.map((d) => DAYS_OF_WEEK.find((day) => day.value === d)?.label).join(', ')}</p>
                  ) : (
                    <p>Todos los días</p>
                  )}
                  {viewingPromotion.start_time && viewingPromotion.end_time && (
                    <p>Horario: {viewingPromotion.start_time} - {viewingPromotion.end_time}</p>
                  )}
                  {viewingPromotion.start_date && <p>Desde: {formatDate(viewingPromotion.start_date)}</p>}
                  {viewingPromotion.end_date && <p>Hasta: {formatDate(viewingPromotion.end_date)}</p>}
                </div>
              </div>
              <div>
                <p className="text-muted-foreground">Valor</p>
                <p className="font-medium">
                  {viewingPromotion.type === PromotionType.PERCENTAGE_DISCOUNT && `${viewingPromotion.discount_value}%`}
                  {viewingPromotion.type === PromotionType.FIXED_DISCOUNT && formatCurrency(viewingPromotion.discount_value)}
                  {viewingPromotion.type === PromotionType.BUY_X_GET_Y_FREE && `Compra ${viewingPromotion.buy_quantity} Lleva ${viewingPromotion.get_quantity}`}
                </p>
              </div>
              {viewingPromotion.min_order_amount > 0 && (
                <div>
                  <p className="text-muted-foreground">Monto mínimo</p>
                  <p className="font-medium">{formatCurrency(viewingPromotion.min_order_amount)}</p>
                </div>
              )}
              <div>
                <p className="text-muted-foreground">Creado</p>
                <p className="font-medium">{formatDate(viewingPromotion.created_at)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Actualizado</p>
                <p className="font-medium">{formatDate(viewingPromotion.updated_at)}</p>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setViewingPromotion(null)}>Cerrar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Issue #1136 (S9): the auditable renewal ALWAYS asks for explicit
          confirmation — it zeroes a business counter and is written to the
          audit trail, so an accidental click must never reach the backend. */}
      <Dialog
        open={!!renewingPromotion}
        onOpenChange={(open) => !open && setRenewingPromotion(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Renovar cupo de usos</DialogTitle>
            <DialogDescription>
              {renewingPromotion
                ? `La promoción «${renewingPromotion.name}» volverá a tener ${renewingPromotion.max_uses} usos disponibles: el contador se pone en 0 y la ventana se mueve a ahora. El historial de canjes no se borra y la acción queda registrada en la auditoría.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRenewingPromotion(null)}
              disabled={renewWindow.isPending}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void handleRenewConfirm()}
              disabled={renewWindow.isPending}
            >
              {renewWindow.isPending ? 'Renovando...' : 'Renovar cupo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Issue #1136 (S10): the per-promotion usage report — consumo vs cupo,
          canjes por período y ventas que usaron la promoción. */}
      <PromotionUsageReportDialog
        promotion={reportingPromotion}
        open={!!reportingPromotion}
        onOpenChange={(open) => {
          if (!open) setReportingPromotion(null);
        }}
      />
    </div>
  );
}