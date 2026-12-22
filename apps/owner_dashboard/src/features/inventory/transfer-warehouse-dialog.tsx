import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";
import { useInsumos } from "@/features/recipes/use-recipes";
import { useCreateWarehouseTransfer } from "./use-inventory-reports";
import type { WarehouseItem } from "./types";

interface TransferWarehouseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warehouses: WarehouseItem[];
}

export function TransferWarehouseDialog({
  open,
  onOpenChange,
  warehouses,
}: TransferWarehouseDialogProps) {
  const { toast } = useToast();
  const transferMutation = useCreateWarehouseTransfer();
  const { data: insumos = [] } = useInsumos();

  const [insumoId, setInsumoId] = useState("");
  const [fromWarehouseId, setFromWarehouseId] = useState("");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!insumoId && insumos[0]) {
      setInsumoId(insumos[0].id);
    }
    if (!fromWarehouseId && warehouses[0]) {
      setFromWarehouseId(warehouses[0].id);
    }
    if (!toWarehouseId && warehouses[1]) {
      setToWarehouseId(warehouses[1].id);
    }
  }, [open, insumos, warehouses, insumoId, fromWarehouseId, toWarehouseId]);

  const selectedInsumo = insumos.find((i) => i.id === insumoId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!insumoId) {
      setError("Seleccioná un insumo.");
      return;
    }
    if (!fromWarehouseId || !toWarehouseId) {
      setError("Seleccioná bodega de origen y destino.");
      return;
    }
    if (fromWarehouseId === toWarehouseId) {
      setError("La bodega de origen y destino deben ser distintas.");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("La cantidad debe ser mayor a 0.");
      return;
    }

    try {
      await transferMutation.mutateAsync({
        insumoId,
        fromWarehouseId,
        toWarehouseId,
        quantity: qty,
        notes: notes.trim() || undefined,
      });
      toast({
        variant: "success",
        title: "Traslado registrado",
        description:
          "Los saldos por bodega y los asientos en kardex fueron actualizados.",
      });
      setQuantity("");
      setNotes("");
      onOpenChange(false);
    } catch (err) {
      setError(
        getApiErrorMessage(
          err,
          "No se pudo registrar el traslado. Intentá de nuevo.",
        ),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar Traslado entre Bodegas</DialogTitle>
          <DialogDescription>
            Mové existencias entre bodegas sin alterar el costo promedio ni el
            stock total del negocio.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="transfer-insumo">Insumo</Label>
            <select
              id="transfer-insumo"
              data-testid="transfer-insumo-select"
              value={insumoId}
              onChange={(e) => setInsumoId(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
            >
              <option value="">Seleccionar insumo...</option>
              {insumos.map((insumo) => (
                <option key={insumo.id} value={insumo.id}>
                  {insumo.name} ({insumo.consumptionUom})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="transfer-from">Bodega origen</Label>
              <select
                id="transfer-from"
                data-testid="transfer-from-select"
                value={fromWarehouseId}
                onChange={(e) => setFromWarehouseId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              >
                <option value="">Origen...</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="transfer-to">Bodega destino</Label>
              <select
                id="transfer-to"
                data-testid="transfer-to-select"
                value={toWarehouseId}
                onChange={(e) => setToWarehouseId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              >
                <option value="">Destino...</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transfer-quantity">
              Cantidad{" "}
              {selectedInsumo ? `(${selectedInsumo.consumptionUom})` : ""}
            </Label>
            <Input
              id="transfer-quantity"
              data-testid="transfer-quantity-input"
              type="number"
              step="0.0001"
              min="0.0001"
              placeholder="Ej. 100"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transfer-notes">Notas (opcional)</Label>
            <Input
              id="transfer-notes"
              data-testid="transfer-notes-input"
              placeholder="Ej. Reposición de barra turno mañana"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={transferMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="transfer-submit-button"
              disabled={transferMutation.isPending}
            >
              {transferMutation.isPending
                ? "Registrando..."
                : "Confirmar traslado"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
