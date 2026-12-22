import { useMemo, useState } from "react";
import { ClipboardCheck, Plus, Printer } from "lucide-react";
import { useCountSessions } from "./use-inventory-reports";
import { downloadCountSessionPrintablePdf } from "./inventory-api";
import type { CountSessionSummary } from "./types";
import { CreateCountSessionDialog } from "./create-count-session-dialog";
import { StatCard } from "@/components/ui/stat-card";
import { LoadingState } from "@/components/ui/loading-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { getApiErrorMessage } from "@/lib/api-error";

interface CountSessionsTabProps {
  startDate?: string;
  endDate?: string;
}

const STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  POSTED: {
    label: "Aplicado",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  DRAFT: {
    label: "Borrador",
    className: "bg-muted text-muted-foreground border-border",
  },
  IN_PROGRESS: {
    label: "En progreso",
    className: "bg-amber-100 text-amber-800 border-amber-200",
  },
  CANCELED: {
    label: "Anulado",
    className: "bg-red-100 text-red-800 border-red-200",
  },
};

function formatDateTime(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-NI", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/**
 * Physical count sessions synced from POS with R-05 printable PDF export
 * (Reglamento Ley 822 art. 33 — signed & dated sheets per page).
 */
export function CountSessionsTab({ startDate, endDate }: CountSessionsTabProps) {
  const { toast } = useToast();
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const filters = useMemo(
    () => ({
      from: startDate || undefined,
      to: endDate || undefined,
      limit: 100,
    }),
    [startDate, endDate],
  );

  const { data, isLoading, error, refetch } = useCountSessions(filters);

  const sessions = data ?? [];
  const totalEntries = useMemo(
    () => (data ?? []).reduce((acc, s) => acc + s.entryCount, 0),
    [data],
  );
  const totalDisputed = useMemo(
    () => (data ?? []).reduce((acc, s) => acc + s.disputedCount, 0),
    [data],
  );

  const handleDownloadPdf = async (session: CountSessionSummary) => {
    if (pendingSessionId !== null) return;
    setPendingSessionId(session.id);
    try {
      await downloadCountSessionPrintablePdf(session.id);
      toast({
        variant: "success",
        title: "PDF de conteo físico descargado",
        description: `Se descargó la lista imprimible de ${session.warehouseName} (R-05).`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Error al descargar PDF",
        description: getApiErrorMessage(
          err,
          "No se pudo generar el PDF imprimible de la sesión de conteo.",
        ),
      });
    } finally {
      setPendingSessionId(null);
    }
  };

  if (isLoading) {
    return <LoadingState message="Cargando sesiones de conteo físico..." />;
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Error al cargar conteos físicos</AlertTitle>
        <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {getApiErrorMessage(
              error,
              "No se pudieron obtener las sesiones de conteo físico.",
            )}
          </span>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Reintentar
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            data-testid="open-create-count-session-btn"
          >
            <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
            Nuevo conteo físico
          </Button>
        </div>
        <EmptyState
          icon={ClipboardCheck}
          title="Sin conteos físicos en este período"
          description="Las sesiones de conteo físico registradas aquí o sincronizadas desde el POS aparecerán para descargar e imprimir sus listas firmables (Reglamento Ley 822, art. 33)."
        />
        <CreateCountSessionDialog open={createOpen} onOpenChange={setCreateOpen} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          onClick={() => setCreateOpen(true)}
          data-testid="open-create-count-session-btn"
        >
          <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
          Nuevo conteo físico
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Sesiones de Conteo" value={String(sessions.length)} />
        <StatCard label="Registros Contados" value={String(totalEntries)} />
        <StatCard
          label="Con Discrepancias"
          value={String(totalDisputed)}
          accent={totalDisputed > 0}
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-border bg-muted/60">
                <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                  Fecha de Corte
                </th>
                <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                  Bodega
                </th>
                <th className="px-4 py-3 text-center font-semibold uppercase text-xs text-muted-foreground">
                  Estado
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  Líneas / Conteos
                </th>
                <th className="px-4 py-3 text-left font-semibold uppercase text-xs text-muted-foreground">
                  Notas
                </th>
                <th className="px-4 py-3 text-right font-semibold uppercase text-xs text-muted-foreground">
                  Documento (R-05)
                </th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => {
                const statusMeta = STATUS_META[session.status] ?? {
                  label: session.status,
                  className: "bg-muted text-foreground border-border",
                };
                const isDownloading = pendingSessionId === session.id;

                return (
                  <tr
                    key={session.id}
                    className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                  >
                    <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                      {formatDateTime(session.cutoffAt)}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      <div>{session.warehouseName}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {session.id}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge
                        variant="outline"
                        className={`text-xs font-medium ${statusMeta.className}`}
                      >
                        {statusMeta.label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">
                      <span>
                        {session.lineCount} / {session.entryCount}
                      </span>
                      {session.disputedCount > 0 && (
                        <span className="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          {session.disputedCount} en disputa
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground max-w-[220px] truncate">
                      {session.notes || "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDownloadPdf(session)}
                        disabled={pendingSessionId !== null}
                        loading={isDownloading}
                        className="h-8 gap-1.5 text-xs font-medium"
                        aria-label={`Descargar PDF imprimible del conteo ${session.id}`}
                      >
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>PDF Imprimible</span>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Reglamento Ley 822, art. 33 (R-05): cada hoja del PDF incluye encabezado
        institucional, fecha de corte y líneas de firma para quienes realizaron
        el recuento físico.
      </p>
      <CreateCountSessionDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
