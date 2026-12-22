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
import { useProducts } from "@/features/catalog/use-product";
import { useRecordManualShrinkage } from "./use-inventory-reports";

const SHRINKAGE_REASONS = [
  { value: "VENCIDO", label: "Vencido" },
  { value: "DESECHO_COCINA", label: "Desecho de cocina" },
  { value: "DETERIORO_BODEGA", label: "Deterioro en bodega" },
  { value: "CORTESIA_DEGUSTACION", label: "Cortesía / Degustación" },
] as const;

interface RecordShrinkageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RecordShrinkageDialog({
  open,
  onOpenChange,
}: RecordShrinkageDialogProps) {
  const { toast } = useToast();
  const recordShrinkage = useRecordManualShrinkage();
  const { data: insumos = [] } = useInsumos();
  const { data: products = [] } = useProducts("COMPOUND");

  const [targetType, setTargetType] = useState<"INSUMO" | "PRODUCT">("INSUMO");
  const [insumoId, setInsumoId] = useState("");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<string>("VENCIDO");
  const [observation, setObservation] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const firstInsumo = insumos[0];
    if (!insumoId && firstInsumo) {
      setInsumoId(firstInsumo.id);
    }
    const firstProduct = products[0];
    if (!productId && firstProduct) {
      setProductId(firstProduct.id);
    }
  }, [open, insumos, products, insumoId, productId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("La cantidad debe ser mayor a 0.");
      return;
    }
    if (!observation.trim()) {
      setError("La observación es obligatoria.");
      return;
    }
    if (targetType === "INSUMO" && !insumoId) {
      setError("Seleccioná un insumo.");
      return;
    }
    if (targetType === "PRODUCT" && !productId) {
      setError("Seleccioná un producto.");
      return;
    }

    try {
      await recordShrinkage.mutateAsync({
        targetType,
        ...(targetType === "INSUMO" ? { insumoId } : { productId }),
        quantity: qty,
        reason,
        observation: observation.trim(),
      });
      toast({
        variant: "success",
        title: "Merma registrada",
        description: "El descuento quedó asentado en el kardex.",
      });
      setQuantity("");
      setObservation("");
      onOpenChange(false);
    } catch (err) {
      setError(
        getApiErrorMessage(err, "No se pudo registrar la merma. Intentá de nuevo."),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar merma</DialogTitle>
          <DialogDescription>
            Descuenta stock real por vencimiento, deterioro o desecho con respaldo
            en el kardex.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Tipo de merma</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={targetType === "INSUMO" ? "default" : "outline"}
                onClick={() => setTargetType("INSUMO")}
                data-testid="shrinkage-target-insumo"
              >
                Insumo
              </Button>
              <Button
                type="button"
                size="sm"
                variant={targetType === "PRODUCT" ? "default" : "outline"}
                onClick={() => setTargetType("PRODUCT")}
                data-testid="shrinkage-target-product"
              >
                Plato / Producto
              </Button>
            </div>
          </div>

          {targetType === "INSUMO" ? (
            <div className="space-y-1.5">
              <Label htmlFor="shrinkage-insumo" className="text-xs">
                Insumo
              </Label>
              <select
                id="shrinkage-insumo"
                data-testid="shrinkage-insumo-select"
                value={insumoId}
                onChange={(e) => setInsumoId(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Seleccionar insumo...</option>
                {insumos.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.consumptionUom})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="shrinkage-product" className="text-xs">
                Producto compuesto
              </Label>
              <select
                id="shrinkage-product"
                data-testid="shrinkage-product-select"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Seleccionar producto...</option>
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="shrinkage-qty" className="text-xs">
                Cantidad
              </Label>
              <Input
                id="shrinkage-qty"
                data-testid="shrinkage-quantity-input"
                type="number"
                step="any"
                min="0.0001"
                placeholder="Ej. 50"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shrinkage-reason" className="text-xs">
                Motivo
              </Label>
              <select
                id="shrinkage-reason"
                data-testid="shrinkage-reason-select"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {SHRINKAGE_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shrinkage-observation" className="text-xs">
              Observación (obligatoria)
            </Label>
            <textarea
              id="shrinkage-observation"
              data-testid="shrinkage-observation-input"
              rows={3}
              placeholder="Ej. Envase abierto y vencido en cámara fría"
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              disabled={recordShrinkage.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={recordShrinkage.isPending}
              data-testid="shrinkage-submit-btn"
            >
              Guardar merma
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
