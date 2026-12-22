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
import type { Insumo } from "@/features/recipes/types";
import type { ManualAdjustmentType } from "./types";
import { useRecordManualAdjustment } from "./use-inventory-reports";

interface ManualAdjustmentDialogProps {
  insumo: Insumo | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function ManualAdjustmentDialog({
  insumo,
  open,
  onOpenChange,
  onSuccess,
}: ManualAdjustmentDialogProps) {
  const { toast } = useToast();
  const recordAdjustment = useRecordManualAdjustment();

  const [adjustmentType, setAdjustmentType] =
    useState<ManualAdjustmentType>("INITIAL_STOCK");
  const [quantity, setQuantity] = useState("");
  const [unitCostNio, setUnitCostNio] = useState("");
  const [observation, setObservation] = useState("");
  const [lotCode, setLotCode] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !insumo) return;
    setError(null);
    setQuantity("");
    setUnitCostNio(
      insumo.averageCost !== undefined && Number(insumo.averageCost) >= 0
        ? String(Number(insumo.averageCost))
        : "",
    );
    setObservation("");
    setLotCode("");
    setExpirationDate("");
    setAdjustmentType(
      Number(insumo.stock ?? 0) === 0 ? "INITIAL_STOCK" : "MANUAL_IN",
    );
  }, [open, insumo]);

  const isInflow =
    adjustmentType === "INITIAL_STOCK" || adjustmentType === "MANUAL_IN";
  const needsLot = Boolean(insumo?.is_perishable && isInflow);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!insumo) return;
    setError(null);

    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("La cantidad debe ser mayor a 0.");
      return;
    }

    if (adjustmentType === "INITIAL_STOCK") {
      const cost = Number(unitCostNio);
      if (unitCostNio.trim() === "" || !Number.isFinite(cost) || cost < 0) {
        setError("El costo unitario en C$ es obligatorio (>= 0).");
        return;
      }
    } else if (!observation.trim()) {
      setError("La observación es obligatoria para ajustes manuales.");
      return;
    }

    if (needsLot && (!lotCode.trim() || !expirationDate.trim())) {
      setError(
        "Este insumo es perecedero: ingresá código de lote y fecha de vencimiento.",
      );
      return;
    }

    try {
      await recordAdjustment.mutateAsync({
        insumoId: insumo.id,
        adjustmentType,
        quantity: qty,
        ...(isInflow && unitCostNio.trim() !== ""
          ? { unitCostNio: Number(unitCostNio) }
          : {}),
        ...(observation.trim() ? { observation: observation.trim() } : {}),
        ...(needsLot
          ? {
              lotCode: lotCode.trim(),
              expirationDate: expirationDate.trim(),
            }
          : {}),
      });
      toast({
        variant: "success",
        title: "Ajuste registrado",
        description: `Se actualizó la existencia de ${insumo.name}.`,
      });
      onSuccess?.();
      onOpenChange(false);
    } catch (err) {
      setError(
        getApiErrorMessage(err, "No se pudo registrar el ajuste de inventario."),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Stock inicial / Ajuste</DialogTitle>
          <DialogDescription>
            {insumo
              ? `${insumo.name} · Actual: ${Number(insumo.stock ?? 0)} ${insumo.consumptionUom}`
              : "Ajuste manual de existencias"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Tipo de movimiento</Label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "INITIAL_STOCK", label: "Stock inicial" },
                  { id: "MANUAL_IN", label: "Entrada" },
                  { id: "MANUAL_OUT", label: "Salida" },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="sm"
                  variant={adjustmentType === opt.id ? "default" : "outline"}
                  onClick={() => setAdjustmentType(opt.id)}
                  data-testid={`adjustment-type-${opt.id}`}
                  className="text-xs"
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="adj-qty" className="text-xs">
                Cantidad ({insumo?.consumptionUom ?? "und"})
              </Label>
              <Input
                id="adj-qty"
                data-testid="adjustment-quantity-input"
                type="number"
                step="any"
                min="0.0001"
                placeholder="Ej. 100"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>

            {isInflow && (
              <div className="space-y-1.5">
                <Label htmlFor="adj-cost" className="text-xs">
                  Costo unit. (C$ / {insumo?.consumptionUom ?? "und"})
                </Label>
                <Input
                  id="adj-cost"
                  data-testid="adjustment-cost-input"
                  type="number"
                  step="any"
                  min="0"
                  placeholder="0.00"
                  value={unitCostNio}
                  onChange={(e) => setUnitCostNio(e.target.value)}
                />
              </div>
            )}
          </div>

          {needsLot && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-amber-200 bg-amber-50/50 p-3">
              <div className="space-y-1.5">
                <Label htmlFor="adj-lot" className="text-xs">
                  Código de lote
                </Label>
                <Input
                  id="adj-lot"
                  data-testid="adjustment-lot-input"
                  placeholder="Ej. L-INI-001"
                  value={lotCode}
                  onChange={(e) => setLotCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adj-exp" className="text-xs">
                  Vencimiento
                </Label>
                <Input
                  id="adj-exp"
                  data-testid="adjustment-expiration-input"
                  type="date"
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="adj-obs" className="text-xs">
              Observación{" "}
              {adjustmentType === "INITIAL_STOCK"
                ? "(opcional)"
                : "(obligatoria)"}
            </Label>
            <Input
              id="adj-obs"
              data-testid="adjustment-observation-input"
              placeholder="Ej. Carga inicial de apertura"
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
            />
          </div>

          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={recordAdjustment.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={recordAdjustment.isPending}
              data-testid="adjustment-submit-btn"
            >
              Aplicar ajuste
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
