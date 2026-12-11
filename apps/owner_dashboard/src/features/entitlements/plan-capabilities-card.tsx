import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuthStore } from "@/features/auth/auth-store";
import { useUserStore } from "@/hooks/use-user";
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { SIN_PLAN_STATUS } from "./entitlements-api";
import { useEntitlementOverrides, useEntitlements } from "./use-entitlements";

const PLAN_LABELS: Record<string, string> = {
  ESENCIAL: "Plan Esencial",
  OPERACION: "Plan Operación",
  PRO: "Plan Pro",
  ENTERPRISE: "Plan Enterprise",
  [SIN_PLAN_STATUS]: "Sin plan asignado",
};

const CAPABILITY_LABELS: Record<string, string> = {
  "inventory.retail": "Inventario Retail",
  "inventory.cooking": "Inventario Cocina y Recetas",
  "inventory.lots": "Control de Lotes y Vencimientos",
  promotions: "Promociones",
  "promotions.convenio": "Convenios Comerciales",
  loyalty: "Programa de Lealtad",
  "reports.margins": "Reportes de Márgenes",
};

const LIMIT_LABELS: Record<string, string> = {
  "limits.terminals": "Terminales incluidas",
  "limits.owner_accounts": "Cuentas de propietario",
  terminals: "Terminales incluidas",
  owner_accounts: "Cuentas de propietario",
};

const ADDON_LABELS: Record<string, string> = {
  "pack.retail": "Pack Retail",
  "pack.cooking": "Pack Cocina",
  "bundle.marketing": "Bundle Marketing",
  "bundle.cost_intelligence": "Bundle Márgenes y Costos",
  "bundle.convenio": "Bundle Convenios",
  "terminal.extra": "Terminal adicional",
  "owner.account.extra": "Cuenta propietario adicional",
};

function formatPlanLabel(planCode: string): string {
  const upper = planCode.toUpperCase();
  return PLAN_LABELS[upper] ?? PLAN_LABELS[planCode] ?? planCode;
}

function formatStatusMeta(status: string): {
  label: string;
  variant: "success" | "warning" | "secondary";
} {
  switch (status.toLowerCase()) {
    case "active":
      return { label: "Activo", variant: "success" };
    case SIN_PLAN_STATUS:
      return { label: "Sin plan", variant: "warning" };
    case "suspended":
      return { label: "Suspendido", variant: "warning" };
    case "past_due":
      return { label: "Pago pendiente", variant: "warning" };
    case "cancelled":
    case "canceled":
      return { label: "Cancelado", variant: "secondary" };
    case "expired":
      return { label: "Expirado", variant: "secondary" };
    default:
      return { label: status, variant: "secondary" };
  }
}

function formatCapabilityLabel(key: string): string {
  return CAPABILITY_LABELS[key] ?? key;
}

function formatLimitLabel(key: string): string {
  return LIMIT_LABELS[key] ?? key;
}

function formatAddOnLabel(code: string): string {
  return ADDON_LABELS[code] ?? code;
}

function formatDateNic(iso: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("es-NI", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function PlanCapabilitiesCard() {
  const {
    planCode,
    status,
    supportTier,
    addOns,
    limits,
    expiresAt,
    capabilities,
    isPending,
    isFallback,
    refetch,
  } = useEntitlements();

  const authRole = useAuthStore((s) => s.user?.role);
  const legacyRole = useUserStore((s) => s.user?.role);
  const userRole = authRole ?? legacyRole;
  const isOwner = userRole === "OWNER";
  const { overrides, isError: overridesError } = useEntitlementOverrides(isOwner);

  if (isPending) {
    return (
      <Card data-testid="plan-capabilities-loading">
        <CardHeader>
          <div className="h-6 w-48 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 animate-pulse rounded bg-muted" />
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="h-16 w-full animate-pulse rounded bg-muted" />
          <div className="h-24 w-full animate-pulse rounded bg-muted" />
        </CardContent>
      </Card>
    );
  }

  const statusMeta = formatStatusMeta(status);
  const supportLabel =
    supportTier.toLowerCase() === "priority"
      ? "Soporte Prioritario"
      : "Soporte Estándar";
  const expiresLabel = formatDateNic(expiresAt);
  const limitEntries = Object.entries(limits);

  return (
    <div className="space-y-6" data-testid="plan-capabilities-view">
      {isFallback && (
        <Alert variant="warning" data-testid="plan-capabilities-fallback-alert">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>No se pudo verificar el plan vigente</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Mostramos el estado seguro sin funciones adicionales hasta confirmar
              la suscripción con el servidor.
            </span>
            {refetch && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void refetch();
                }}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Reintentar
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Layers className="h-5 w-5 text-primary" />
              {formatPlanLabel(planCode)}
            </CardTitle>
            <CardDescription>
              {supportLabel}
              {expiresLabel ? ` · Vigencia del snapshot hasta ${expiresLabel}` : ""}
            </CardDescription>
          </div>
          <Badge variant={statusMeta.variant} data-testid="plan-status-badge">
            {statusMeta.label}
          </Badge>
        </CardHeader>

        <CardContent className="space-y-6">
          {addOns.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Complementos activos
              </h3>
              <div className="flex flex-wrap gap-2">
                {addOns.map((code) => (
                  <Badge key={code} variant="secondary">
                    {formatAddOnLabel(code)}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {limitEntries.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Límites contratados
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {limitEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="rounded-lg border border-border bg-muted/30 px-4 py-3"
                  >
                    <p className="text-xs text-muted-foreground">
                      {formatLimitLabel(key)}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                      {value === null ? "Ilimitado" : value}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Capacidades efectivas
            </h3>
            {capabilities.length === 0 ? (
              <p
                className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground"
                data-testid="plan-capabilities-empty"
              >
                Este negocio opera únicamente con el núcleo base de ventas y
                facturación. No hay capacidades adicionales habilitadas.
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {capabilities.map((cap) => (
                  <li
                    key={cap}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                      {formatCapabilityLabel(cap)}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {cap}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {isOwner && (overrides.length > 0 || overridesError) && (
        <Card data-testid="plan-overrides-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Excepciones autorizadas
            </CardTitle>
            <CardDescription>
              Habilitaciones temporales concedidas por soporte sobre su plan base.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overridesError ? (
              <p className="text-sm text-muted-foreground">
                No fue posible consultar las excepciones autorizadas en este
                momento.
              </p>
            ) : (
              <ul className="space-y-2">
                {overrides.map((item) => {
                  const exp = formatDateNic(item.expiresAt);
                  return (
                    <li
                      key={item.id}
                      className="flex flex-col gap-1 rounded-lg border border-border px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">
                            {formatCapabilityLabel(item.capabilityKey)}
                          </span>
                          <Badge
                            variant={item.isActive ? "success" : "secondary"}
                          >
                            {item.isActive ? "Vigente" : "Expirada"}
                          </Badge>
                        </div>
                        {item.reason && (
                          <p className="text-xs text-muted-foreground">
                            Motivo: {item.reason}
                          </p>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground sm:text-right">
                        {item.actor && <p>Autorizó: {item.actor}</p>}
                        {exp && <p>Vence: {exp}</p>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
