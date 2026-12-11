import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  Eye,
  PlusCircle,
  RefreshCw,
  Search,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fetchPlatformTenants } from "./platform-api";
import type { EntitlementStatus, PlanCode } from "./platform-types";

const STATUS_LABELS: Record<EntitlementStatus, string> = {
  active: "Activa",
  suspended: "Suspendida",
  expired: "Expirada",
  sin_plan: "Sin plan",
};

function statusBadgeVariant(
  status: EntitlementStatus,
): "success" | "destructive" | "warning" | "secondary" {
  switch (status) {
    case "active":
      return "success";
    case "suspended":
      return "destructive";
    case "expired":
      return "warning";
    default:
      return "secondary";
  }
}

function formatDateTime(value: string | null): string {
  if (!value) return "Sin actividad";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin actividad";
  return date.toLocaleString("es-NI", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatQuota(used: number, limit: number | null): string {
  return limit === null ? `${used} / ∞` : `${used} / ${limit}`;
}

export function PlatformTenantsPage() {
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<PlanCode | "">("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [quotaAlertFilter, setQuotaAlertFilter] = useState<"" | "true">("");

  const queryParams = useMemo(
    () => ({
      search: search.trim() || undefined,
      plan: planFilter || undefined,
      status: statusFilter || undefined,
      quota_alert: quotaAlertFilter || undefined,
      limit: 100,
    }),
    [search, planFilter, statusFilter, quotaAlertFilter],
  );

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["platform", "tenants", queryParams],
    queryFn: () => fetchPlatformTenants(queryParams),
  });

  const hasFilters = Boolean(
    search.trim() || planFilter || statusFilter || quotaAlertFilter,
  );

  const items = data?.items ?? [];
  const activeCount = items.filter(
    (item) => item.subscription_status === "active",
  ).length;
  const alertCount = items.filter((item) => item.quota_alert).length;

  function clearFilters() {
    setSearch("");
    setPlanFilter("");
    setStatusFilter("");
    setQuotaAlertFilter("");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Cartera de comercios
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Supervise suscripciones activas, límites de uso, excepciones y
            salud operativa de cada cliente.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`}
            />
            {isFetching ? "Actualizando…" : "Actualizar"}
          </Button>
          <Button
            asChild
            className="bg-[#013a57] text-white hover:bg-[#012d44]"
          >
            <Link to="/platform/tenants/new">
              <PlusCircle className="mr-2 h-4 w-4" />
              Nuevo comercio
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-slate-200">
          <CardContent className="pt-5">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Comercios listados
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
              {data?.total ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="pt-5">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Suscripciones activas
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#005236]">
              {activeCount}
            </div>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="pt-5">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Alertas de cuota
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-amber-700">
              {alertCount}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="border-slate-200">
        <CardContent className="pt-5">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                aria-label="Buscar comercio"
                placeholder="Buscar por nombre, slug o RUC…"
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              aria-label="Filtrar por plan"
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value as PlanCode | "")}
            >
              <option value="">Todos los planes</option>
              <option value="ESENCIAL">ESENCIAL</option>
              <option value="OPERACION">OPERACION</option>
              <option value="PRO">PRO</option>
            </select>

            <div className="flex gap-2">
              <select
                aria-label="Filtrar por estado"
                className="h-9 flex-1 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Todos los estados</option>
                <option value="active">Activa</option>
                <option value="suspended">Suspendida</option>
                <option value="expired">Expirada</option>
                <option value="sin_plan">Sin plan</option>
              </select>

              <Button
                type="button"
                variant={quotaAlertFilter === "true" ? "default" : "outline"}
                size="sm"
                className={
                  quotaAlertFilter === "true"
                    ? "bg-amber-700 text-white hover:bg-amber-800"
                    : ""
                }
                onClick={() =>
                  setQuotaAlertFilter((prev) => (prev === "true" ? "" : "true"))
                }
              >
                <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                Cuota
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>No se pudo cargar la cartera de comercios</AlertTitle>
          <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {error instanceof Error
                ? error.message
                : "Ocurrió un error al consultar el servidor."}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
            >
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {isPending ? (
        <Card className="border-slate-200">
          <CardContent className="py-12 text-center text-sm text-slate-500">
            Cargando cartera de comercios…
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card className="border-slate-200">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Building2 className="h-10 w-10 text-slate-300" />
            {hasFilters ? (
              <>
                <h2 className="mt-3 text-base font-medium text-slate-900">
                  Ningún comercio coincide con los filtros
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Ajuste su búsqueda o limpie los filtros activos.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={clearFilters}
                >
                  Limpiar filtros
                </Button>
              </>
            ) : (
              <>
                <h2 className="mt-3 text-base font-medium text-slate-900">
                  Aún no hay comercios registrados
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Dé de alta su primer cliente seleccionando su plan comercial.
                </p>
                <Button
                  asChild
                  className="mt-4 bg-[#013a57] text-white hover:bg-[#012d44]"
                >
                  <Link to="/platform/tenants/new">Nuevo comercio</Link>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="border-slate-200">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Comercio</TableHead>
                  <TableHead>Plan y soporte</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Terminales (30d)</TableHead>
                  <TableHead>Dueños</TableHead>
                  <TableHead>Excepciones</TableHead>
                  <TableHead>Última actividad</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="font-medium text-slate-900">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono">{item.slug}</span>
                        {item.ruc && <span>· RUC {item.ruc}</span>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">
                          {item.plan_code ?? "Sin plan"}
                        </Badge>
                        <span className="text-xs text-slate-500">
                          {item.support_tier === "priority"
                            ? "Prioritario"
                            : "Estándar"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(item.subscription_status)}>
                        {STATUS_LABELS[item.subscription_status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <span
                        className={
                          item.quota_alert ? "font-semibold text-amber-700" : ""
                        }
                      >
                        {formatQuota(
                          item.quotas.terminals_used,
                          item.quotas.terminals_limit,
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatQuota(
                        item.quotas.owner_accounts_used,
                        item.quotas.owner_accounts_limit,
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {item.active_overrides_count > 0 ? (
                        <Badge variant="info">
                          {item.active_overrides_count} activa(s)
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-400">Ninguna</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {formatDateTime(item.last_activity_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/platform/tenants/${item.id}`}>
                          <Eye className="mr-1.5 h-3.5 w-3.5" />
                          Ver ficha
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}
    </div>
  );
}
