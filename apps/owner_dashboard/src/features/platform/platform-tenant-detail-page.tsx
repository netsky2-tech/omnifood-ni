import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  History,
  KeyRound,
  Layers,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  licenseStatusBadge,
  PlatformLicenseCustodyTab,
} from "./platform-license-custody-tab";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isApiError } from "@/lib/api";
import {
  changePlatformSubscription,
  fetchPlatformCatalog,
  fetchPlatformEntitlementHistory,
  fetchPlatformTenantDetail,
  grantPlatformOverride,
  previewPlatformSubscription,
  revokePlatformOverride,
  updatePlatformTenantStatus,
} from "./platform-api";
import type {
  EntitlementStatus,
  PlanCode,
  PlatformOverrideRow,
  PlatformSubscriptionPreviewResponse,
  SubscriptionStatus,
  SupportTier,
} from "./platform-types";

type DetailTab = "subscription" | "overrides" | "licensing" | "history";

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
  if (!value) return "Sin registro";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin registro";
  return date.toLocaleString("es-NI", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatOverrideValue(valueJson: Record<string, unknown>): string {
  if ("included" in valueJson) {
    return valueJson.included === true ? "Habilitado" : "Deshabilitado";
  }
  if ("limit" in valueJson) {
    return valueJson.limit === null
      ? "Ilimitado"
      : `Límite: ${String(valueJson.limit)}`;
  }
  return JSON.stringify(valueJson);
}

function defaultFutureDateTimeLocal(): string {
  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function PlatformTenantDetailPage() {
  const { tenantId = "" } = useParams<{ tenantId: string }>();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<DetailTab>("subscription");

  const {
    data: detail,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["platform", "tenant", tenantId],
    queryFn: () => fetchPlatformTenantDetail(tenantId),
    enabled: Boolean(tenantId),
  });

  const { data: catalog } = useQuery({
    queryKey: ["platform", "catalog"],
    queryFn: fetchPlatformCatalog,
  });

  // --- Tab 1: Subscription & tier state ---
  const [subPlan, setSubPlan] = useState<PlanCode>("ESENCIAL");
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>("active");
  const [subSupportTier, setSubSupportTier] = useState<SupportTier>("standard");
  const [subAddOns, setSubAddOns] = useState<string[]>([]);
  const [subReason, setSubReason] = useState("");
  const [subPreview, setSubPreview] =
    useState<PlatformSubscriptionPreviewResponse | null>(null);
  const [subPreviewLoading, setSubPreviewLoading] = useState(false);
  const [subSaving, setSubSaving] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [subSuccess, setSubSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!detail) return;
    const currentPlan = detail.snapshot.planCode as PlanCode | null;
    if (currentPlan === "ESENCIAL" || currentPlan === "OPERACION" || currentPlan === "PRO") {
      setSubPlan(currentPlan);
    }
    if (
      detail.snapshot.status === "active" ||
      detail.snapshot.status === "suspended" ||
      detail.snapshot.status === "expired"
    ) {
      setSubStatus(detail.snapshot.status);
    }
    setSubSupportTier(detail.snapshot.supportTier);
    setSubAddOns(detail.snapshot.addOns);
    setSubPreview(null);
  }, [detail]);

  // --- Tab 2: Overrides state ---
  const gateableCapabilities = useMemo(
    () => (catalog?.capabilities ?? []).filter((cap) => cap.gated),
    [catalog],
  );
  const [overrideKey, setOverrideKey] = useState("");
  const [overrideBoolValue, setOverrideBoolValue] = useState(true);
  const [overrideLimitUnlimited, setOverrideLimitUnlimited] = useState(false);
  const [overrideLimitValue, setOverrideLimitValue] = useState("5");
  const [overrideExpiresAt, setOverrideExpiresAt] = useState(
    defaultFutureDateTimeLocal,
  );
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overrideSuccess, setOverrideSuccess] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<PlatformOverrideRow | null>(
    null,
  );
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    const first = gateableCapabilities[0];
    if (!overrideKey && first) {
      setOverrideKey(first.key);
    }
  }, [gateableCapabilities, overrideKey]);

  const selectedOverrideDef = useMemo(
    () => gateableCapabilities.find((cap) => cap.key === overrideKey) ?? null,
    [gateableCapabilities, overrideKey],
  );

  // --- Tab 3: History state ---
  const [historyTypeFilter, setHistoryTypeFilter] = useState<
    "" | "plan" | "override"
  >("");
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [historyActorFilter, setHistoryActorFilter] = useState("");

  const { data: historyData, isPending: historyPending } = useQuery({
    queryKey: [
      "platform",
      "tenant",
      tenantId,
      "history",
      historyTypeFilter,
      historyActorFilter,
    ],
    queryFn: () =>
      fetchPlatformEntitlementHistory(tenantId, {
        change_type: historyTypeFilter || undefined,
        actor: historyActorFilter.trim() || undefined,
        limit: 100,
      }),
    enabled: Boolean(tenantId) && activeTab === "history",
  });

  async function refreshAllTenantQueries() {
    await queryClient.invalidateQueries({
      queryKey: ["platform", "tenant", tenantId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["platform", "tenants"],
    });
  }

  function toggleSubAddOn(code: string) {
    setSubAddOns((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
    setSubPreview(null);
  }

  async function handlePreviewSubscription() {
    setSubError(null);
    setSubSuccess(null);
    setSubPreviewLoading(true);
    try {
      const preview = await previewPlatformSubscription(tenantId, {
        plan_code: subPlan,
        status: subStatus,
        support_tier: subSupportTier,
        add_ons: subAddOns,
      });
      setSubPreview(preview);
    } catch (err: unknown) {
      setSubError(
        isApiError(err)
          ? err.message
          : "No se pudo generar la vista previa de cambios.",
      );
    } finally {
      setSubPreviewLoading(false);
    }
  }

  async function handleApplySubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubError(null);
    setSubSuccess(null);

    if (subReason.trim().length < 3) {
      setSubError("Debe indicar el motivo del cambio (mínimo 3 caracteres).");
      return;
    }

    setSubSaving(true);
    try {
      await changePlatformSubscription(tenantId, {
        plan_code: subPlan,
        status: subStatus,
        support_tier: subSupportTier,
        add_ons: subAddOns,
        reason: subReason.trim(),
      });
      setSubReason("");
      setSubPreview(null);
      setSubSuccess("Suscripción actualizada y registrada en auditoría.");
      await refreshAllTenantQueries();
    } catch (err: unknown) {
      setSubError(
        isApiError(err)
          ? err.message
          : "No se pudo aplicar el cambio de suscripción.",
      );
    } finally {
      setSubSaving(false);
    }
  }

  async function handleGrantOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOverrideError(null);
    setOverrideSuccess(null);

    if (!overrideKey) {
      setOverrideError("Seleccione una capacidad elegible.");
      return;
    }
    if (overrideReason.trim().length < 3) {
      setOverrideError("Debe indicar el motivo de la excepción.");
      return;
    }

    const expiresDate = new Date(overrideExpiresAt);
    if (Number.isNaN(expiresDate.getTime()) || expiresDate <= new Date()) {
      setOverrideError("La fecha de vencimiento debe ser futura.");
      return;
    }

    let valueJson: Record<string, unknown>;
    if (selectedOverrideDef?.type === "limit") {
      if (overrideLimitUnlimited) {
        valueJson = { limit: null };
      } else {
        const parsedLimit = Number(overrideLimitValue);
        if (!Number.isInteger(parsedLimit) || parsedLimit < 0) {
          setOverrideError("El límite debe ser un número entero no negativo.");
          return;
        }
        valueJson = { limit: parsedLimit };
      }
    } else {
      valueJson = { included: overrideBoolValue };
    }

    setOverrideSaving(true);
    try {
      await grantPlatformOverride(tenantId, {
        capability_key: overrideKey,
        value_json: valueJson,
        expires_at: expiresDate.toISOString(),
        reason: overrideReason.trim(),
      });
      setOverrideReason("");
      setOverrideSuccess(`Excepción concedida sobre ${overrideKey}.`);
      await refreshAllTenantQueries();
    } catch (err: unknown) {
      setOverrideError(
        isApiError(err) ? err.message : "No se pudo conceder la excepción.",
      );
    } finally {
      setOverrideSaving(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setRevokeError(null);

    if (revokeReason.trim().length < 3) {
      setRevokeError("Debe indicar el motivo de la revocación.");
      return;
    }

    setRevoking(true);
    try {
      await revokePlatformOverride(
        tenantId,
        revokeTarget.id,
        revokeReason.trim(),
      );
      setRevokeTarget(null);
      setRevokeReason("");
      setOverrideSuccess(
        `Excepción revocada sobre ${revokeTarget.capabilityKey}.`,
      );
      await refreshAllTenantQueries();
    } catch (err: unknown) {
      setRevokeError(
        isApiError(err) ? err.message : "No se pudo revocar la excepción.",
      );
    } finally {
      setRevoking(false);
    }
  }

  async function handleConfirmTenantStatus() {
    if (!detail) return;
    setStatusError(null);
    if (statusReason.trim().length < 3) {
      setStatusError("Debe indicar el motivo (mínimo 3 caracteres).");
      return;
    }

    setStatusSaving(true);
    try {
      await updatePlatformTenantStatus(tenantId, {
        is_active: !detail.tenant.is_active,
        reason: statusReason.trim(),
      });
      setStatusDialogOpen(false);
      setStatusReason("");
      await refreshAllTenantQueries();
    } catch (err: unknown) {
      setStatusError(
        isApiError(err)
          ? err.message
          : "No se pudo actualizar el estado del comercio.",
      );
    } finally {
      setStatusSaving(false);
    }
  }

  if (isPending) {
    return (
      <Card className="border-slate-200">
        <CardContent className="py-12 text-center text-sm text-slate-500">
          Cargando ficha del comercio…
        </CardContent>
      </Card>
    );
  }

  if (isError || !detail) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/platform/tenants">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Volver a comercios
          </Link>
        </Button>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>No se pudo cargar el comercio</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>
              {error instanceof Error ? error.message : "Comercio no encontrado."}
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
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link to="/platform/tenants">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Comercios
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {detail.tenant.name}
              </h1>
              <Badge variant={statusBadgeVariant(detail.snapshot.status)}>
                {STATUS_LABELS[detail.snapshot.status]}
              </Badge>
              <Badge variant={detail.tenant.is_active ? "success" : "destructive"}>
                {detail.tenant.is_active
                  ? "Comercio activo"
                  : "Comercio suspendido"}
              </Badge>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{detail.tenant.slug}</span>
              {detail.tenant.ruc && <span>· RUC {detail.tenant.ruc}</span>}
              <span>· ID {detail.tenant.id}</span>
            </div>
          </div>
        </div>

        <Button
          type="button"
          variant={detail.tenant.is_active ? "outline" : "default"}
          size="sm"
          onClick={() => {
            setStatusError(null);
            setStatusReason("");
            setStatusDialogOpen(true);
          }}
        >
          {detail.tenant.is_active
            ? "Suspender comercio"
            : "Reactivar comercio"}
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">
              Contrato vigente
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Plan</span>
              <Badge variant="outline">
                {detail.snapshot.planCode ?? "Sin plan"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Soporte</span>
              <span className="font-medium">
                {detail.snapshot.supportTier === "priority"
                  ? "Prioritario"
                  : "Estándar"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Add-ons</span>
              <span className="font-mono text-xs text-slate-700">
                {detail.snapshot.addOns.length > 0
                  ? detail.snapshot.addOns.join(", ")
                  : "Ninguno"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">
              Uso real vs. límite de cuotas
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">
                Terminales ({detail.quotas.terminals.grace_window_days}d)
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  detail.quotas.terminals.exceeded ? "text-amber-700" : ""
                }`}
              >
                {detail.quotas.terminals.used} /{" "}
                {detail.quotas.terminals.limit ?? "∞"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Cuentas OWNER</span>
              <span
                className={`font-semibold tabular-nums ${
                  detail.quotas.owner_accounts.exceeded ? "text-amber-700" : ""
                }`}
              >
                {detail.quotas.owner_accounts.used} /{" "}
                {detail.quotas.owner_accounts.limit ?? "∞"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Excepciones activas</span>
              <span className="font-semibold tabular-nums">
                {detail.active_overrides.length}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">
              Operación y licenciamiento
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Última actividad</span>
              <span className="text-xs font-medium text-slate-800">
                {formatDateTime(detail.operations.last_activity_at)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Licencia offline</span>
              {detail.operations.offline_license ? (
                <div className="flex items-center gap-2">
                  {licenseStatusBadge(detail.operations.offline_license.license_status)}
                  <span className="text-xs text-slate-600">
                    ({detail.operations.offline_license.grace_days}d)
                  </span>
                </div>
              ) : (
                <span className="text-xs text-slate-500">Sin datos</span>
              )}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Tenencia hardware</span>
              {detail.operations.hardware_ownership ? (
                <span className="text-xs font-medium text-slate-800">
                  {detail.operations.hardware_ownership.total_registered === 0
                    ? "BYOD por defecto"
                    : `${detail.operations.hardware_ownership.total_registered} reg. (Comodato: ${detail.operations.hardware_ownership.counts.LOANED}, Fin.: ${detail.operations.hardware_ownership.counts.FINANCED})`}
                </span>
              ) : (
                <span className="text-xs text-slate-500">Sin datos</span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div
        role="tablist"
        aria-label="Secciones de gestión del comercio"
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-2"
      >
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "subscription"}
          variant={activeTab === "subscription" ? "default" : "ghost"}
          className={
            activeTab === "subscription"
              ? "bg-[#013a57] text-white hover:bg-[#012d44]"
              : ""
          }
          onClick={() => setActiveTab("subscription")}
        >
          <Layers className="mr-2 h-4 w-4" />
          Suscripción y tier
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "overrides"}
          variant={activeTab === "overrides" ? "default" : "ghost"}
          className={
            activeTab === "overrides"
              ? "bg-[#013a57] text-white hover:bg-[#012d44]"
              : ""
          }
          onClick={() => setActiveTab("overrides")}
        >
          <ShieldAlert className="mr-2 h-4 w-4" />
          Excepciones temporales ({detail.active_overrides.length})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "licensing"}
          variant={activeTab === "licensing" ? "default" : "ghost"}
          className={
            activeTab === "licensing"
              ? "bg-[#013a57] text-white hover:bg-[#012d44]"
              : ""
          }
          onClick={() => setActiveTab("licensing")}
        >
          <KeyRound className="mr-2 h-4 w-4" />
          Licencia y hardware
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          variant={activeTab === "history" ? "default" : "ghost"}
          className={
            activeTab === "history"
              ? "bg-[#013a57] text-white hover:bg-[#012d44]"
              : ""
          }
          onClick={() => setActiveTab("history")}
        >
          <History className="mr-2 h-4 w-4" />
          Historial de auditoría
        </Button>
      </div>

      {activeTab === "subscription" && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="text-base">
              Gestión de suscripción, add-ons y estado
            </CardTitle>
            <CardDescription>
              Previsualice el impacto en módulos y cuotas antes de confirmar el
              cambio.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => void handleApplySubscription(e)}
              className="space-y-5"
            >
              {subError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>No se pudo actualizar la suscripción</AlertTitle>
                  <AlertDescription>{subError}</AlertDescription>
                </Alert>
              )}

              {subSuccess && (
                <Alert>
                  <CheckCircle2 className="h-4 w-4 text-[#005236]" />
                  <AlertTitle>Cambio aplicado</AlertTitle>
                  <AlertDescription>{subSuccess}</AlertDescription>
                </Alert>
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="sub-plan">Plan comercial</Label>
                  <select
                    id="sub-plan"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                    value={subPlan}
                    onChange={(e) => {
                      setSubPlan(e.target.value as PlanCode);
                      setSubPreview(null);
                    }}
                  >
                    <option value="ESENCIAL">ESENCIAL</option>
                    <option value="OPERACION">OPERACION</option>
                    <option value="PRO">PRO</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sub-status">Estado de suscripción</Label>
                  <select
                    id="sub-status"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                    value={subStatus}
                    onChange={(e) => {
                      setSubStatus(e.target.value as SubscriptionStatus);
                      setSubPreview(null);
                    }}
                  >
                    <option value="active">Activa</option>
                    <option value="suspended">Suspendida</option>
                    <option value="expired">Expirada</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sub-support">Nivel de soporte</Label>
                  <select
                    id="sub-support"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                    value={subSupportTier}
                    onChange={(e) => {
                      setSubSupportTier(e.target.value as SupportTier);
                      setSubPreview(null);
                    }}
                  >
                    <option value="standard">Estándar</option>
                    <option value="priority">Prioritario</option>
                  </select>
                </div>
              </div>

              {catalog && (
                <div className="space-y-2">
                  <Label>Add-ons y paquetes</Label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {catalog.add_ons.map((addon) => (
                      <label
                        key={addon.code}
                        className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
                      >
                        <Checkbox
                          checked={subAddOns.includes(addon.code)}
                          onCheckedChange={() => toggleSubAddOn(addon.code)}
                        />
                        <span className="font-mono text-xs">{addon.code}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="sub-reason">
                  Motivo del cambio (obligatorio)
                </Label>
                <Input
                  id="sub-reason"
                  placeholder="Ej. Upgrade comercial solicitado por el propietario"
                  value={subReason}
                  onChange={(e) => setSubReason(e.target.value)}
                  required
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handlePreviewSubscription()}
                  disabled={subPreviewLoading}
                >
                  {subPreviewLoading
                    ? "Calculando vista previa…"
                    : "Vista previa de cambios"}
                </Button>
                <Button
                  type="submit"
                  className="bg-[#013a57] text-white hover:bg-[#012d44]"
                  disabled={
                    subSaving ||
                    subReason.trim().length < 3 ||
                    (subPreview !== null && !subPreview.valid)
                  }
                >
                  {subSaving
                    ? "Aplicando cambio…"
                    : "Aplicar cambio de suscripción"}
                </Button>
              </div>

              {subPreview && !subPreview.valid && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Cambio bloqueado por validación</AlertTitle>
                  <AlertDescription>{subPreview.message}</AlertDescription>
                </Alert>
              )}

              {subPreview && subPreview.valid && (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
                  <div className="font-medium text-slate-900">
                    Resumen de impacto en capacidades y cuotas
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="text-xs font-medium uppercase text-[#005236]">
                        Módulos que gana (
                        {subPreview.diff.gained_capabilities.length})
                      </div>
                      {subPreview.diff.gained_capabilities.length === 0 ? (
                        <p className="mt-1 text-xs text-slate-500">Ninguno</p>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {subPreview.diff.gained_capabilities.map((cap) => (
                            <Badge
                              key={cap}
                              variant="success"
                              className="font-mono text-[11px]"
                            >
                              + {cap}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="text-xs font-medium uppercase text-amber-700">
                        Módulos que pierde (
                        {subPreview.diff.lost_capabilities.length})
                      </div>
                      {subPreview.diff.lost_capabilities.length === 0 ? (
                        <p className="mt-1 text-xs text-slate-500">Ninguno</p>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {subPreview.diff.lost_capabilities.map((cap) => (
                            <Badge
                              key={cap}
                              variant="warning"
                              className="font-mono text-[11px]"
                            >
                              - {cap}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {subPreview.diff.limit_changes.length > 0 && (
                    <div>
                      <div className="text-xs font-medium uppercase text-slate-600">
                        Cambios en límites
                      </div>
                      <ul className="mt-1 space-y-1 text-xs">
                        {subPreview.diff.limit_changes.map((chg) => (
                          <li key={chg.key} className="font-mono">
                            {chg.key}: {chg.before ?? "∞"} → {chg.after ?? "∞"}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      {activeTab === "overrides" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="border-slate-200 lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Excepciones vigentes</CardTitle>
              <CardDescription>
                Las excepciones nunca modifican capacidades del núcleo (core.*)
                y siempre tienen vencimiento.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {overrideError && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Error en excepción</AlertTitle>
                  <AlertDescription>{overrideError}</AlertDescription>
                </Alert>
              )}

              {overrideSuccess && (
                <Alert>
                  <CheckCircle2 className="h-4 w-4 text-[#005236]" />
                  <AlertTitle>Operación completada</AlertTitle>
                  <AlertDescription>{overrideSuccess}</AlertDescription>
                </Alert>
              )}

              {detail.active_overrides.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  Este comercio no tiene excepciones temporales vigentes.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Capacidad</TableHead>
                      <TableHead>Valor</TableHead>
                      <TableHead>Vence</TableHead>
                      <TableHead>Motivo</TableHead>
                      <TableHead className="text-right">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.active_overrides.map((ov) => (
                      <TableRow key={ov.id}>
                        <TableCell className="font-mono text-xs">
                          {ov.capabilityKey}
                        </TableCell>
                        <TableCell className="text-sm">
                          {formatOverrideValue(ov.valueJson)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {formatDateTime(ov.expiresAt)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-700">
                          {ov.reason}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setRevokeTarget(ov);
                              setRevokeReason("");
                              setRevokeError(null);
                            }}
                          >
                            <Trash2 className="mr-1.5 h-3.5 w-3.5 text-red-700" />
                            Revocar excepción
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Conceder excepción</CardTitle>
              <CardDescription>
                Solo capacidades gateables; nunca core.*.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => void handleGrantOverride(e)}
                className="space-y-4"
              >
                <div className="space-y-2">
                  <Label htmlFor="override-key">Capacidad</Label>
                  <select
                    id="override-key"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 font-mono text-xs"
                    value={overrideKey}
                    onChange={(e) => setOverrideKey(e.target.value)}
                  >
                    {gateableCapabilities.map((cap) => (
                      <option key={cap.key} value={cap.key}>
                        {cap.key} ({cap.type})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedOverrideDef?.type === "limit" ? (
                  <div className="space-y-2">
                    <Label htmlFor="override-limit">Nuevo límite</Label>
                    <div className="flex items-center gap-3">
                      <Input
                        id="override-limit"
                        type="number"
                        min={0}
                        value={overrideLimitValue}
                        onChange={(e) => setOverrideLimitValue(e.target.value)}
                        disabled={overrideLimitUnlimited}
                      />
                      <label className="flex items-center gap-1.5 text-xs text-slate-700">
                        <Checkbox
                          checked={overrideLimitUnlimited}
                          onCheckedChange={(checked) =>
                            setOverrideLimitUnlimited(Boolean(checked))
                          }
                        />
                        Ilimitado
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="override-bool">Estado otorgado</Label>
                    <select
                      id="override-bool"
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                      value={overrideBoolValue ? "true" : "false"}
                      onChange={(e) =>
                        setOverrideBoolValue(e.target.value === "true")
                      }
                    >
                      <option value="true">Habilitado (true)</option>
                      <option value="false">Deshabilitado (false)</option>
                    </select>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="override-expires">Vencimiento</Label>
                  <Input
                    id="override-expires"
                    type="datetime-local"
                    value={overrideExpiresAt}
                    onChange={(e) => setOverrideExpiresAt(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="override-reason">Motivo (obligatorio)</Label>
                  <Input
                    id="override-reason"
                    placeholder="Ej. Evento de temporada autorizado"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    required
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full bg-[#013a57] text-white hover:bg-[#012d44]"
                  disabled={overrideSaving || overrideReason.trim().length < 3}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  {overrideSaving ? "Concediendo…" : "Conceder excepción"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "licensing" && (
        <PlatformLicenseCustodyTab
          tenantId={tenantId}
          offlineLicense={detail.operations.offline_license}
        />
      )}

      {activeTab === "history" && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="text-base">
              Historial inmutable de auditoría
            </CardTitle>
            <CardDescription>
              Registro append-only de cambios de plan y excepciones sobre este
              comercio.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <select
                aria-label="Filtrar por tipo de cambio"
                className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
                value={historyTypeFilter}
                onChange={(e) =>
                  setHistoryTypeFilter(
                    e.target.value as "" | "plan" | "override",
                  )
                }
              >
                <option value="">Todos los tipos</option>
                <option value="plan">Cambios de plan</option>
                <option value="override">Excepciones</option>
              </select>

              <Input
                aria-label="Filtrar por operador"
                placeholder="Filtrar por correo del operador…"
                className="max-w-xs"
                value={historyActorFilter}
                onChange={(e) => setHistoryActorFilter(e.target.value)}
              />
            </div>

            {historyPending ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Cargando historial…
              </p>
            ) : !historyData || historyData.items.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                No hay eventos que coincidan con el filtro.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Operador</TableHead>
                    <TableHead>Motivo</TableHead>
                    <TableHead>Detalle</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyData.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs text-slate-600">
                        {formatDateTime(row.occurred_at)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            row.change_type === "plan" ? "default" : "info"
                          }
                        >
                          {row.change_type === "plan" ? "Plan" : "Excepción"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {row.actor}
                      </TableCell>
                      <TableCell className="text-xs text-slate-800">
                        {row.reason}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">
                        {row.capability_key
                          ? `${row.capability_key}: ${JSON.stringify(row.new_value_json)}`
                          : JSON.stringify(row.new_value_json)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revocar excepción temporal</DialogTitle>
            <DialogDescription>
              Esta acción cerrará la vigencia de{" "}
              <span className="font-mono font-medium">
                {revokeTarget?.capabilityKey}
              </span>{" "}
              de inmediato y quedará registrada en el historial de auditoría.
            </DialogDescription>
          </DialogHeader>

          {revokeError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>No se pudo revocar</AlertTitle>
              <AlertDescription>{revokeError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="revoke-reason">
              Motivo de revocación (obligatorio)
            </Label>
            <Input
              id="revoke-reason"
              placeholder="Ej. Fin de evento promocional"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRevokeTarget(null)}
              disabled={revoking}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmRevoke()}
              disabled={revoking || revokeReason.trim().length < 3}
            >
              {revoking ? "Revocando…" : "Confirmar revocación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={statusDialogOpen}
        onOpenChange={(open) => {
          if (!open) setStatusDialogOpen(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {detail.tenant.is_active
                ? "Suspender comercio"
                : "Reactivar comercio"}
            </DialogTitle>
            <DialogDescription>
              {detail.tenant.is_active
                ? `Suspender "${detail.tenant.name}" bloqueará el acceso operativo de sus usuarios.`
                : `Reactivar "${detail.tenant.name}" restaurará el acceso operativo del comercio.`}
            </DialogDescription>
          </DialogHeader>

          {statusError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>No se pudo actualizar el estado</AlertTitle>
              <AlertDescription>{statusError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="tenant-status-reason">
              Motivo del cambio (obligatorio)
            </Label>
            <Input
              id="tenant-status-reason"
              placeholder="Ej. Confirmación de pago mensual"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStatusDialogOpen(false)}
              disabled={statusSaving}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant={detail.tenant.is_active ? "destructive" : "default"}
              onClick={() => void handleConfirmTenantStatus()}
              disabled={statusSaving || statusReason.trim().length < 3}
            >
              {statusSaving
                ? "Guardando…"
                : detail.tenant.is_active
                  ? "Confirmar suspensión"
                  : "Confirmar reactivación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
