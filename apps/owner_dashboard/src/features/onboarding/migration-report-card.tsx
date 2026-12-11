import { useState } from "react";
import { AlertTriangle, Download, FileCheck2, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadMigrationReport } from "@/features/settings/settings-api";
import type {
  MigrationReport,
  MigrationReportExportFormat,
} from "@/features/settings/types";
import { toast } from "@/hooks/use-toast";
import { localize, migrationExecutionTypeLabels } from "@/lib/labels";

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("es-NI", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

export interface MigrationReportCardProps {
  report: MigrationReport;
  compact?: boolean;
}

export function MigrationReportCard({
  report,
  compact = false,
}: MigrationReportCardProps) {
  const [busyFormat, setBusyFormat] =
    useState<MigrationReportExportFormat | null>(null);

  const handleDownload = async (format: MigrationReportExportFormat) => {
    setBusyFormat(format);
    try {
      await downloadMigrationReport(report.sessionToken, format);
    } catch (err: unknown) {
      const description =
        err instanceof Error
          ? err.message
          : "No se pudo descargar el informe de migración.";
      toast({
        variant: "destructive",
        title: "Error al descargar informe",
        description,
      });
    } finally {
      setBusyFormat(null);
    }
  };

  const hasQualityAlerts =
    report.itemsWithoutCostCount > 0 ||
    report.itemsWithoutCategoryCount > 0 ||
    report.stockDiscrepanciesCount > 0;

  return (
    <div
      className="rounded-lg border border-border bg-card p-4 sm:p-5 space-y-4 shadow-xs"
      data-testid="migration-report-card"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-primary" />
            <h4 className="text-sm font-semibold text-foreground">
              Informe de Migración
            </h4>
            <Badge
              variant={
                report.executionType === "committed" ? "default" : "secondary"
              }
            >
              {localize(report.executionType, migrationExecutionTypeLabels)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Ejecutado por <span className="font-medium text-foreground">{report.executedBy}</span> ·{" "}
            <span className="tabular-nums">{formatTimestamp(report.generatedAt)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { format: "csv" as const, label: "CSV" },
              { format: "xlsx" as const, label: "Excel" },
              { format: "json" as const, label: "JSON" },
            ]
          ).map(({ format, label }) => (
            <Button
              key={format}
              type="button"
              variant="outline"
              size="sm"
              disabled={busyFormat !== null}
              onClick={() => handleDownload(format)}
              aria-label={`Descargar informe en ${label}`}
              data-testid={`download-migration-report-${format}`}
              className="text-xs"
            >
              {busyFormat === format ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
              ) : (
                <Download className="h-3.5 w-3.5 mr-1" />
              )}
              {busyFormat === format ? "Descargando..." : label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Recibidos" value={String(report.totalReceived)} />
        <StatCard label="Importados" value={String(report.totalImported)} />
        <StatCard label="Rechazados" value={String(report.totalRejected)} />
        <StatCard
          label="Duplicados"
          value={String(report.duplicatesDetectedCount)}
        />
      </div>

      {hasQualityAlerts && (
        <div
          className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 space-y-2.5 text-xs"
          data-testid="migration-quality-alerts"
        >
          <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Observaciones de calidad y valuación inicial</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded border border-border bg-background p-2.5">
              <div className="text-muted-foreground">Sin costo (R-01 / R-02)</div>
              <div className="text-base font-bold tabular-nums text-foreground">
                {report.itemsWithoutCostCount}
              </div>
            </div>
            <div className="rounded border border-border bg-background p-2.5">
              <div className="text-muted-foreground">Sin categoría</div>
              <div className="text-base font-bold tabular-nums text-foreground">
                {report.itemsWithoutCategoryCount}
              </div>
            </div>
            <div className="rounded border border-border bg-background p-2.5">
              <div className="text-muted-foreground">Stock inicial observado</div>
              <div className="text-base font-bold tabular-nums text-foreground">
                {report.stockDiscrepanciesCount}
              </div>
            </div>
          </div>

          {!compact && report.itemsWithoutCost.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium text-foreground">
                Ítems sin costo registrado (completar en Compras / Kardex):
              </p>
              <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
                {report.itemsWithoutCost.slice(0, 10).map((item) => (
                  <li key={`cost-${item.rowNumber}-${item.productName}`}>
                    Fila {item.rowNumber}: {item.productName}
                    {item.sku ? ` (${item.sku})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!compact && report.stockDiscrepancies.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium text-foreground">
                Observaciones de stock inicial:
              </p>
              <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
                {report.stockDiscrepancies.slice(0, 10).map((item) => (
                  <li key={`stock-${item.rowNumber}-${item.productName}`}>
                    Fila {item.rowNumber} ({item.productName}): {item.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {report.rowErrors.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-xs font-semibold text-destructive">
            Detalle de filas rechazadas ({report.rowErrors.length})
          </h5>
          <div className="max-h-48 overflow-y-auto rounded border border-border bg-background">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Fila #</TableHead>
                  <TableHead className="w-28">Campo</TableHead>
                  <TableHead>Producto</TableHead>
                  <TableHead>Motivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rowErrors.slice(0, compact ? 10 : 100).map((err) => (
                  <TableRow key={`err-${err.rowNumber}-${err.field}`}>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {err.rowNumber}
                    </TableCell>
                    <TableCell className="text-xs">{err.field}</TableCell>
                    <TableCell className="text-xs font-medium">
                      {err.rawNombre || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-destructive">
                      {err.reason}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
