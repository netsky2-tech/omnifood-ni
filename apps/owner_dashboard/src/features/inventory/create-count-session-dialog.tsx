import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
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
import { useCreateManualCountSession } from "./use-inventory-reports";

interface DraftEntry {
  key: string;
  insumoId: string;
  physicalQuantity: string;
  notes: string;
}

interface CreateCountSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateCountSessionDialog({
  open,
  onOpenChange,
}: CreateCountSessionDialogProps) {
  const { toast } = useToast();
  const createSession = useCreateManualCountSession();
  const { data: insumos = [] } = useInsumos();

  const [countedBy, setCountedBy] = useState("");
  const [warehouseName, setWarehouseName] = useState("Bodega Principal");
  const [notes, setNotes] = useState("");
  const [entries, setEntries] = useState<DraftEntry[]>([
    { key: "row-1", insumoId: "", physicalQuantity: "", notes: "" },
  ]);
  const [error, setError] = useState<string | null>(null);

  const insumoById = useMemo(
    () => new Map(insumos.map((item) => [item.id, item])),
    [insumos],
  );

  const handleAddRow = () => {
    setEntries((prev) => [
      ...prev,
      {
        key: `row-${Date.now()}-${prev.length}`,
        insumoId: "",
        physicalQuantity: "",
        notes: "",
      },
    ]);
  };

  const handleRemoveRow = (key: string) => {
    setEntries((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  const updateRow = (key: string, patch: Partial<DraftEntry>) => {
    setEntries((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedEntries = [];
    for (const row of entries) {
      if (!row.insumoId) {
        setError("Seleccioná un insumo en todas las líneas del conteo.");
        return;
      }
      const qty = Number(row.physicalQuantity);
      if (
        row.physicalQuantity.trim() === "" ||
        !Number.isFinite(qty) ||
        qty < 0
      ) {
        setError("Ingresá una cantidad física válida (>= 0) en cada línea.");
        return;
      }
      parsedEntries.push({
        insumoId: row.insumoId,
        physicalQuantity: qty,
        notes: row.notes.trim() || undefined,
      });
    }

    try {
      await createSession.mutateAsync({
        countedBy: countedBy.trim() || undefined,
        warehouseName: warehouseName.trim() || "Bodega Principal",
        notes: notes.trim() || undefined,
        entries: parsedEntries,
      });
      toast({
        variant: "success",
        title: "Conteo físico registrado",
        description:
          "Ya podés descargar la hoja firmable en PDF (Reglamento Ley 822 art. 33).",
      });
      setCountedBy("");
      setNotes("");
      setEntries([{ key: "row-1", insumoId: "", physicalQuantity: "", notes: "" }]);
      onOpenChange(false);
    } catch (err) {
      setError(
        getApiErrorMessage(err, "No se pudo guardar la sesión de conteo físico."),
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nuevo conteo físico</DialogTitle>
          <DialogDescription>
            Congela la existencia teórica al momento del conteo, ajusta
            diferencias y habilita el PDF firmable (R-05).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="count-by" className="text-xs">
                Responsable del conteo
              </Label>
              <Input
                id="count-by"
                data-testid="count-session-counted-by"
                placeholder="Ej. María López"
                value={countedBy}
                onChange={(e) => setCountedBy(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="count-warehouse" className="text-xs">
                Bodega
              </Label>
              <Input
                id="count-warehouse"
                data-testid="count-session-warehouse"
                placeholder="Bodega Principal"
                value={warehouseName}
                onChange={(e) => setWarehouseName(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="count-notes" className="text-xs">
              Notas de la sesión (opcional)
            </Label>
            <Input
              id="count-notes"
              data-testid="count-session-notes"
              placeholder="Ej. Inventario físico cierre de mes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">Líneas contadas</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddRow}
                className="h-8 gap-1 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar línea
              </Button>
            </div>

            {entries.map((row, idx) => {
              const selected = insumoById.get(row.insumoId);
              const theoretical = selected ? Number(selected.stock ?? 0) : null;
              const physical =
                row.physicalQuantity.trim() !== ""
                  ? Number(row.physicalQuantity)
                  : null;
              const variance =
                theoretical !== null &&
                physical !== null &&
                Number.isFinite(physical)
                  ? Number((physical - theoretical).toFixed(4))
                  : null;

              return (
                <div
                  key={row.key}
                  className="rounded-md border border-border bg-muted/20 p-3 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2 items-end">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">
                        Insumo #{idx + 1}
                      </Label>
                      <select
                        data-testid={`count-entry-insumo-${idx}`}
                        value={row.insumoId}
                        onChange={(e) =>
                          updateRow(row.key, { insumoId: e.target.value })
                        }
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">Seleccionar insumo...</option>
                        {insumos.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} ({Number(item.stock ?? 0)}{" "}
                            {item.consumptionUom})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">
                        Físico {selected ? `(${selected.consumptionUom})` : ""}
                      </Label>
                      <Input
                        data-testid={`count-entry-physical-${idx}`}
                        type="number"
                        step="any"
                        min="0"
                        className="h-9"
                        placeholder="0"
                        value={row.physicalQuantity}
                        onChange={(e) =>
                          updateRow(row.key, {
                            physicalQuantity: e.target.value,
                          })
                        }
                      />
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={entries.length <= 1}
                      onClick={() => handleRemoveRow(row.key)}
                      className="h-9 w-9 p-0 text-muted-foreground hover:text-destructive"
                      aria-label="Eliminar línea"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  {theoretical !== null && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        Teórico:{" "}
                        <strong className="font-mono text-foreground">
                          {theoretical} {selected?.consumptionUom}
                        </strong>
                      </span>
                      {variance !== null && (
                        <span
                          className={`font-mono font-medium ${
                            variance === 0
                              ? "text-emerald-700"
                              : variance < 0
                                ? "text-red-700"
                                : "text-amber-700"
                          }`}
                        >
                          Variación: {variance > 0 ? `+${variance}` : variance}{" "}
                          {selected?.consumptionUom}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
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
              disabled={createSession.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={createSession.isPending}
              data-testid="count-session-submit-btn"
            >
              Registrar conteo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
