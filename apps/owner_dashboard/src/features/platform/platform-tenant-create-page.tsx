import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  PlusCircle,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isApiError } from "@/lib/api";
import {
  checkPlatformSlugAvailability,
  createPlatformTenant,
  fetchPlatformCatalog,
  previewPlatformPlan,
} from "./platform-api";
import type {
  PlanCode,
  PlatformPlanPreview,
  SupportTier,
} from "./platform-types";

function normalizeSlugPreview(value: string): string {
  const ascii = (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+|-+$/g, "");
  if (ascii.length <= 50) return ascii;
  const cut = ascii.slice(0, 50);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 0 ? cut.slice(0, lastDash) : cut).replace(/-+$/, "");
}

export function PlatformTenantCreatePage() {
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [ruc, setRuc] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  // #997: mandatory explicit plan choice — never default silently.
  const [planCode, setPlanCode] = useState<PlanCode | "">("");
  const [supportTier, setSupportTier] = useState<SupportTier>("standard");
  const [selectedAddOns, setSelectedAddOns] = useState<string[]>([]);
  const [reason, setReason] = useState("");

  const [preview, setPreview] = useState<PlatformPlanPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [slugCheckStatus, setSlugCheckStatus] = useState<
    "idle" | "checking" | "available" | "taken" | "error"
  >("idle");
  const [slugConflictName, setSlugConflictName] = useState<string | null>(null);

  const { data: catalog } = useQuery({
    queryKey: ["platform", "catalog"],
    queryFn: fetchPlatformCatalog,
  });

  const effectiveSlug = useMemo(
    () => normalizeSlugPreview(slug || name),
    [slug, name],
  );

  useEffect(() => {
    if (!effectiveSlug) {
      setSlugCheckStatus("idle");
      setSlugConflictName(null);
      return;
    }

    let cancelled = false;
    setSlugCheckStatus("checking");
    setSlugConflictName(null);

    const timer = window.setTimeout(() => {
      void checkPlatformSlugAvailability(effectiveSlug)
        .then((res) => {
          if (cancelled) return;
          if (res.available) {
            setSlugCheckStatus("available");
            setSlugConflictName(null);
          } else {
            setSlugCheckStatus("taken");
            setSlugConflictName(res.conflict_tenant_name);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSlugCheckStatus("error");
            setSlugConflictName(null);
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [effectiveSlug]);

  useEffect(() => {
    if (!planCode) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    void previewPlatformPlan({
      plan_code: planCode,
      support_tier: supportTier,
      add_ons: selectedAddOns,
    })
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
          setPreviewLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(
            isApiError(err)
              ? err.message
              : "No se pudo calcular la vista previa del plan.",
          );
          setPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [planCode, supportTier, selectedAddOns]);

  function toggleAddOn(code: string) {
    setSelectedAddOns((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  }

  function handlePlanSelect(nextPlan: PlanCode) {
    setPlanCode(nextPlan);
    const planDef = catalog?.plans.find((p) => p.planCode === nextPlan);
    if (planDef) {
      setSupportTier(planDef.supportTier);
    }
  }

  const canSubmit =
    Boolean(name.trim()) &&
    Boolean(effectiveSlug) &&
    slugCheckStatus !== "taken" &&
    slugCheckStatus !== "checking" &&
    Boolean(ownerName.trim()) &&
    Boolean(ownerEmail.trim()) &&
    ownerPassword.length >= 8 &&
    /^\d{6}$/.test(ownerPin) &&
    Boolean(planCode) &&
    !previewError &&
    !submitting;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!planCode) {
      setSubmitError("Debe seleccionar un plan comercial antes de crear el comercio.");
      return;
    }
    setSubmitError(null);
    setSubmitting(true);

    try {
      const created = await createPlatformTenant({
        name: name.trim(),
        slug: slug.trim() || undefined,
        ruc: ruc.trim() || undefined,
        owner_name: ownerName.trim(),
        owner_email: ownerEmail.trim(),
        owner_password: ownerPassword,
        owner_pin: ownerPin,
        plan_code: planCode,
        support_tier: supportTier,
        add_ons: selectedAddOns,
        reason: reason.trim() || undefined,
      });

      navigate(`/platform/tenants/${created.tenant.id}`, { replace: true });
    } catch (error: unknown) {
      setSubmitError(
        isApiError(error)
          ? error.message
          : "No se pudo crear el comercio. Verifique los datos e intente nuevamente.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="outline" size="sm">
          <Link to="/platform/tenants">
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Volver a comercios
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Alta guiada de comercio
          </h1>
          <p className="text-sm text-slate-600">
            Crea el comercio, su propietario inicial, su suscripción auditada y
            su catálogo base de forma atómica.
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="grid gap-6 lg:grid-cols-3"
      >
        <div className="space-y-6 lg:col-span-2">
          {submitError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>No se pudo completar el alta</AlertTitle>
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )}

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">1. Datos del comercio</CardTitle>
              <CardDescription>
                Identificación comercial y subdominio operativo.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="tenant-name">Nombre del comercio</Label>
                <Input
                  id="tenant-name"
                  placeholder="Ej. Café La Loma"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tenant-slug">Slug (opcional)</Label>
                <Input
                  id="tenant-slug"
                  placeholder="cafe-la-loma"
                  className="font-mono"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
                <p className="text-xs text-slate-500">
                  Subdominio efectivo:{" "}
                  <span className="font-mono font-medium text-slate-700">
                    {effectiveSlug || "—"}
                  </span>
                </p>
                {effectiveSlug && slugCheckStatus === "checking" && (
                  <p className="text-xs text-slate-500">
                    Verificando disponibilidad…
                  </p>
                )}
                {effectiveSlug && slugCheckStatus === "available" && (
                  <p className="text-xs font-medium text-[#005236]">
                    Disponible · {effectiveSlug}.nhilospos.com
                  </p>
                )}
                {effectiveSlug && slugCheckStatus === "taken" && (
                  <p className="text-xs font-medium text-red-600">
                    Ya está en uso
                    {slugConflictName ? ` por ${slugConflictName}` : ""}. Elija
                    otro slug.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="tenant-ruc">RUC (opcional)</Label>
                <Input
                  id="tenant-ruc"
                  placeholder="J0310000012345"
                  className="font-mono"
                  value={ruc}
                  onChange={(e) => setRuc(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">
                2. Credenciales del propietario inicial (OWNER)
              </CardTitle>
              <CardDescription>
                El propietario deberá usar estas credenciales en su primer ingreso.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="owner-name">Nombre completo</Label>
                <Input
                  id="owner-name"
                  placeholder="Carlos Mendoza"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="owner-email">Correo electrónico</Label>
                <Input
                  id="owner-email"
                  type="email"
                  placeholder="dueno@comercio.ni"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="owner-password">Contraseña temporal</Label>
                <Input
                  id="owner-password"
                  type="password"
                  placeholder="Mínimo 8 caracteres"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="owner-pin">PIN de 6 dígitos</Label>
                <Input
                  id="owner-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  className="font-mono"
                  value={ownerPin}
                  onChange={(e) =>
                    setOwnerPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  required
                />
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">
                3. Plan comercial obligatorio y add-ons
              </CardTitle>
              <CardDescription>
                Seleccione explícitamente el tier contratado antes de confirmar
                (regla #997).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="plan-code">Plan contratado</Label>
                  <select
                    id="plan-code"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    value={planCode}
                    onChange={(e) => {
                      const val = e.target.value as PlanCode | "";
                      if (val) {
                        handlePlanSelect(val);
                      } else {
                        setPlanCode("");
                      }
                    }}
                    required
                  >
                    <option value="">Seleccione un plan…</option>
                    <option value="ESENCIAL">ESENCIAL</option>
                    <option value="OPERACION">OPERACION</option>
                    <option value="PRO">PRO</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="support-tier">Nivel de soporte</Label>
                  <select
                    id="support-tier"
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
                    value={supportTier}
                    onChange={(e) =>
                      setSupportTier(e.target.value as SupportTier)
                    }
                  >
                    <option value="standard">Estándar</option>
                    <option value="priority">Prioritario</option>
                  </select>
                </div>
              </div>

              {catalog && catalog.add_ons.length > 0 && (
                <div className="space-y-2">
                  <Label>Add-ons y paquetes opcionales</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {catalog.add_ons.map((addon) => (
                      <label
                        key={addon.code}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
                      >
                        <Checkbox
                          checked={selectedAddOns.includes(addon.code)}
                          onCheckedChange={() => toggleAddOn(addon.code)}
                        />
                        <span className="font-mono text-xs text-slate-800">
                          {addon.code}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="provision-reason">
                  Nota de alta comercial (opcional)
                </Label>
                <Input
                  id="provision-reason"
                  placeholder="Ej. Contrato anual firmado en Managua"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="sticky top-24 border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Vista previa de contrato</CardTitle>
              <CardDescription>
                Capacidades y cuotas resueltas antes de crear el comercio.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!planCode ? (
                <p className="text-sm text-slate-500">
                  Seleccione un plan para visualizar sus módulos y límites
                  incluidos.
                </p>
              ) : previewLoading ? (
                <p className="text-sm text-slate-500">Calculando contrato…</p>
              ) : previewError ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Combinación inválida</AlertTitle>
                  <AlertDescription>{previewError}</AlertDescription>
                </Alert>
              ) : preview ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline">{preview.plan_code}</Badge>
                    <span className="text-xs text-slate-600">
                      Soporte:{" "}
                      {preview.support_tier === "priority"
                        ? "Prioritario"
                        : "Estándar"}
                    </span>
                  </div>

                  <div className="space-y-1.5 rounded-md bg-slate-50 p-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Terminales</span>
                      <span className="font-semibold tabular-nums">
                        {preview.limits["limits.terminals"] ?? "Ilimitado"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Cuentas OWNER</span>
                      <span className="font-semibold tabular-nums">
                        {preview.limits["limits.owner_accounts"] ?? "Ilimitado"}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
                      Capacidades habilitadas ({preview.capabilities.length})
                    </div>
                    <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                      {preview.capabilities.map((cap) => (
                        <Badge
                          key={cap}
                          variant="secondary"
                          className="font-mono text-[11px]"
                        >
                          <CheckCircle2 className="mr-1 h-3 w-3 text-[#005236]" />
                          {cap}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              <Button
                type="submit"
                className="w-full bg-[#013a57] text-white hover:bg-[#012d44]"
                disabled={!canSubmit}
              >
                <PlusCircle className="mr-2 h-4 w-4" />
                {submitting ? "Creando comercio…" : "Crear comercio"}
              </Button>
            </CardContent>
          </Card>
        </div>
      </form>
    </div>
  );
}
