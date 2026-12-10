import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";

export type ExportFormatOption = "csv" | "xlsx";

export interface ExportButtonsProps {
  onExport: (format: ExportFormatOption) => Promise<void>;
  disabled?: boolean;
  labelPrefix?: string;
}

export function ExportButtons({
  onExport,
  disabled = false,
  labelPrefix,
}: ExportButtonsProps) {
  const [busyFormat, setBusyFormat] = useState<ExportFormatOption | null>(null);

  const handleExport = async (format: ExportFormatOption) => {
    if (busyFormat !== null || disabled) return;
    setBusyFormat(format);
    try {
      await onExport(format);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "No se pudo exportar el reporte",
        description:
          error instanceof Error
            ? error.message
            : "Ocurrió un error al generar el archivo.",
      });
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || busyFormat !== null}
        onClick={() => handleExport("csv")}
        aria-label={labelPrefix ? `${labelPrefix} en CSV` : "Exportar CSV"}
        className="h-8 gap-1.5 text-xs"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {busyFormat === "csv" ? "Exportando..." : "CSV"}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || busyFormat !== null}
        onClick={() => handleExport("xlsx")}
        aria-label={labelPrefix ? `${labelPrefix} en Excel` : "Exportar Excel"}
        className="h-8 gap-1.5 text-xs"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {busyFormat === "xlsx" ? "Exportando..." : "Excel"}
      </Button>
    </div>
  );
}
