import { useState } from "react";
import { ArrowRightLeft, Plus, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  useCreateWarehouse,
  useWarehouseBalances,
  useWarehouses,
  useWarehouseTransfers,
} from "./use-inventory-reports";
import { TransferWarehouseDialog } from "./transfer-warehouse-dialog";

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

export function WarehousesTab() {
  const { toast } = useToast();
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>("");
  const [createOpen, setCreateOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const { data: warehouses = [], isLoading: loadingWarehouses } =
    useWarehouses(false);
  const { data: balances = [], isLoading: loadingBalances } =
    useWarehouseBalances(selectedWarehouseId || undefined);
  const { data: transfers = [], isLoading: loadingTransfers } =
    useWarehouseTransfers({
      warehouseId: selectedWarehouseId || undefined,
      limit: 100,
    });
  const createWarehouse = useCreateWarehouse();

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!newName.trim()) {
      setCreateError("El nombre de la bodega es obligatorio.");
      return;
    }

    try {
      await createWarehouse.mutateAsync({
        name: newName.trim(),
        description: newDescription.trim() || undefined,
      });
      toast({
        variant: "success",
        title: "Bodega creada",
        description: `Se creó la bodega "${newName.trim()}".`,
      });
      setNewName("");
      setNewDescription("");
      setCreateOpen(false);
    } catch (err) {
      setCreateError(
        getApiErrorMessage(err, "No se pudo crear la bodega. Intentá de nuevo."),
      );
    }
  };

  if (loadingWarehouses) {
    return <LoadingState message="Cargando bodegas..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header actions — always accessible in both populated and empty states */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            Bodegas y Traslados
          </h2>
          <p className="text-xs text-muted-foreground">
            Controlá existencias por ubicación y mové stock entre bodegas con
            trazabilidad en kardex.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="new-warehouse-button"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Nueva Bodega
          </Button>
          <Button
            type="button"
            size="sm"
            data-testid="new-transfer-button"
            disabled={warehouses.length < 2}
            onClick={() => setTransferOpen(true)}
          >
            <ArrowRightLeft className="mr-1.5 h-4 w-4" />
            Registrar Traslado
          </Button>
        </div>
      </div>

      {/* Warehouses list */}
      {warehouses.length === 0 ? (
        <EmptyState
          icon={Warehouse}
          title="Aún no tenés bodegas configuradas"
          description="Creá al menos dos bodegas (por ejemplo, Bodega Central y Barra) para registrar traslados."
          action={
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Nueva Bodega
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {warehouses.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() =>
                setSelectedWarehouseId((prev) => (prev === w.id ? "" : w.id))
              }
              className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                selectedWarehouseId === w.id
                  ? "border-primary bg-primary/5"
                  : "border-border bg-card hover:bg-muted/40"
              }`}
            >
              <div className="flex items-center gap-2">
                <Warehouse className="h-4 w-4 text-primary shrink-0" />
                <span className="font-semibold text-sm text-foreground truncate">
                  {w.name}
                </span>
              </div>
              {w.description && (
                <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                  {w.description}
                </p>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Filter reset indicator */}
      {selectedWarehouseId && (
        <div className="flex items-center justify-between rounded-md border border-border bg-muted/50 px-3 py-2 text-xs">
          <span>
            Filtrando por bodega:{" "}
            <strong>
              {warehouses.find((w) => w.id === selectedWarehouseId)?.name ??
                selectedWarehouseId}
            </strong>
          </span>
          <button
            type="button"
            className="font-medium text-primary hover:underline cursor-pointer"
            onClick={() => setSelectedWarehouseId("")}
          >
            Ver todas
          </button>
        </div>
      )}

      {/* Per-warehouse balances */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">
          Saldos por Bodega
        </h3>
        {loadingBalances ? (
          <LoadingState message="Cargando saldos..." />
        ) : balances.length === 0 ? (
          <EmptyState
            title="Sin saldos registrados por bodega"
            description="Los saldos aparecerán automáticamente al registrar el primer traslado."
          />
        ) : (
          <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
            <div className="overflow-x-auto w-full">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/60">
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      Bodega
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      Insumo
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      UoM
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase text-muted-foreground">
                      Stock
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b) => (
                    <tr
                      key={b.id}
                      className="border-b border-border last:border-0 hover:bg-muted/40"
                    >
                      <td className="px-4 py-3 font-medium text-foreground">
                        {b.warehouseName}
                      </td>
                      <td className="px-4 py-3 text-foreground">
                        {b.insumoName}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                        {b.consumptionUom}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-foreground">
                        {formatNumber(b.stock)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Transfer history */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">
          Historial de Traslados
        </h3>
        {loadingTransfers ? (
          <LoadingState message="Cargando traslados..." />
        ) : transfers.length === 0 ? (
          <EmptyState
            title="Sin traslados registrados"
            description="Registrá un traslado entre dos bodegas activas para ver la trazabilidad aquí."
          />
        ) : (
          <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
            <div className="overflow-x-auto w-full">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/60">
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      Fecha
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      Insumo
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      Ruta
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase text-muted-foreground">
                      Cantidad
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase text-muted-foreground">
                      Valor (NIO)
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-muted-foreground">
                      Notas
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((t) => (
                    <tr
                      key={t.id}
                      className="border-b border-border last:border-0 hover:bg-muted/40"
                    >
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        {new Date(t.occurredAt).toLocaleDateString("es-NI")}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">
                        {t.insumoName}
                      </td>
                      <td className="px-4 py-3 text-xs text-foreground whitespace-nowrap">
                        {t.fromWarehouseName} → {t.toWarehouseName}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-foreground whitespace-nowrap">
                        {formatNumber(t.quantity)}{" "}
                        <span className="font-mono text-xs text-muted-foreground">
                          {t.consumptionUom}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-foreground">
                        {formatCurrency(t.totalCostNio)}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {t.notes || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create warehouse dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nueva Bodega</DialogTitle>
            <DialogDescription>
              Agregá una ubicación física para organizar tus existencias y
              traslados internos.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateWarehouse} className="space-y-4">
            {createError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {createError}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="warehouse-name">Nombre</Label>
              <Input
                id="warehouse-name"
                data-testid="warehouse-name-input"
                placeholder="Ej. Bodega Central"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="warehouse-description">
                Descripción (opcional)
              </Label>
              <Input
                id="warehouse-description"
                data-testid="warehouse-description-input"
                placeholder="Ej. Almacén principal de materia prima"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={createWarehouse.isPending}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                data-testid="warehouse-submit-button"
                disabled={createWarehouse.isPending}
              >
                {createWarehouse.isPending ? "Guardando..." : "Crear Bodega"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <TransferWarehouseDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        warehouses={warehouses}
      />
    </div>
  );
}
