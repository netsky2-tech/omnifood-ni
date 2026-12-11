import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Copy, HardDrive, KeyRound, Link2, ShieldAlert } from "lucide-react";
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
  fetchPlatformTenantLicenseHistory,
  fetchPlatformTenantLinkingCodes,
  fetchPlatformTenantTerminals,
  generatePlatformLinkingCode,
  updatePlatformTenantLicense,
  upsertPlatformTerminalCustody,
} from "./platform-api";
import type {
  HardwareOwnershipMode,
  LicenseStatus,
  PlatformGeneratedLinkingCode,
  PlatformOfflineLicenseSummary,
} from "./platform-types";

export function licenseStatusBadge(status: LicenseStatus) {
  switch (status) {
    case "ACTIVE":
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
          Activa
        </Badge>
      );
    case "GRACE":
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
          En gracia
        </Badge>
      );
    case "SUSPENDED":
      return (
        <Badge className="bg-red-100 text-red-800 hover:bg-red-100">
          Suspendida
        </Badge>
      );
  }
}

export function ownershipModeLabel(mode: HardwareOwnershipMode): string {
  switch (mode) {
    case "BYOD":
      return "BYOD (Propio)";
    case "SOLD":
      return "Vendido";
    case "FINANCED":
      return "Financiado";
    case "LOANED":
      return "Comodato / Alquiler";
  }
}

function ownershipBadge(mode: HardwareOwnershipMode) {
  switch (mode) {
    case "BYOD":
      return (
        <Badge className="bg-slate-100 text-slate-800 hover:bg-slate-100">
          BYOD (Propio)
        </Badge>
      );
    case "SOLD":
      return (
        <Badge className="bg-sky-100 text-sky-800 hover:bg-sky-100">
          Vendido
        </Badge>
      );
    case "FINANCED":
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
          Financiado
        </Badge>
      );
    case "LOANED":
      return (
        <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100">
          Comodato / Alquiler
        </Badge>
      );
  }
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("es-NI", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

interface PlatformLicenseCustodyTabProps {
  tenantId: string;
  offlineLicense: PlatformOfflineLicenseSummary | null;
}

export function PlatformLicenseCustodyTab({
  tenantId,
  offlineLicense,
}: PlatformLicenseCustodyTabProps) {
  const queryClient = useQueryClient();

  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus>(
    offlineLicense?.license_status ?? "ACTIVE",
  );
  const [graceDays, setGraceDays] = useState<string>(
    String(offlineLicense?.grace_days ?? 15),
  );
  const [licenseReason, setLicenseReason] = useState("");
  const [licenseSaving, setLicenseSaving] = useState(false);
  const [licenseMessage, setLicenseMessage] = useState<string | null>(null);
  const [licenseError, setLicenseError] = useState<string | null>(null);

  const [terminalCode, setTerminalCode] = useState("");
  const [ownershipMode, setOwnershipMode] = useState<HardwareOwnershipMode>("BYOD");
  const [serialNumber, setSerialNumber] = useState("");
  const [hardwareModel, setHardwareModel] = useState("");
  const [financingBalance, setFinancingBalance] = useState("");
  const [custodyReason, setCustodyReason] = useState("");
  const [custodySaving, setCustodySaving] = useState(false);
  const [custodyMessage, setCustodyMessage] = useState<string | null>(null);
  const [custodyError, setCustodyError] = useState<string | null>(null);

  const [linkingExpiryMinutes, setLinkingExpiryMinutes] = useState("15");
  const [replacesTerminalId, setReplacesTerminalId] = useState("");
  const [linkingGenerating, setLinkingGenerating] = useState(false);
  const [linkingError, setLinkingError] = useState<string | null>(null);
  const [generatedCode, setGeneratedCode] =
    useState<PlatformGeneratedLinkingCode | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const terminalsQuery = useQuery({
    queryKey: ["platform", "tenant", tenantId, "terminals"],
    queryFn: () => fetchPlatformTenantTerminals(tenantId),
  });

  const historyQuery = useQuery({
    queryKey: ["platform", "tenant", tenantId, "license-history"],
    queryFn: () => fetchPlatformTenantLicenseHistory(tenantId),
  });

  const linkingCodesQuery = useQuery({
    queryKey: ["platform", "tenant", tenantId, "linking-codes"],
    queryFn: () => fetchPlatformTenantLinkingCodes(tenantId),
  });

  async function handleGenerateLinkingCode(event: FormEvent) {
    event.preventDefault();
    setLinkingError(null);
    setCopiedCode(false);
    setLinkingGenerating(true);

    try {
      const created = await generatePlatformLinkingCode(tenantId, {
        expiry_minutes: Number(linkingExpiryMinutes) || 15,
        replaces_terminal_id: replacesTerminalId || undefined,
      });
      setGeneratedCode(created);
      await queryClient.invalidateQueries({
        queryKey: ["platform", "tenant", tenantId, "linking-codes"],
      });
    } catch (err: unknown) {
      setLinkingError(
        isApiError(err)
          ? err.message
          : "No se pudo generar el código de vinculación.",
      );
    } finally {
      setLinkingGenerating(false);
    }
  }

  function handleCopyCode() {
    if (!generatedCode) return;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(generatedCode.code).then(() => {
        setCopiedCode(true);
      });
    }
  }

  async function handleLicenseSubmit(event: FormEvent) {
    event.preventDefault();
    setLicenseMessage(null);
    setLicenseError(null);

    if (licenseReason.trim().length < 3) {
      setLicenseError("Ingrese un motivo de al menos 3 caracteres.");
      return;
    }

    const parsedGraceDays = Number(graceDays);
    if (!Number.isInteger(parsedGraceDays) || parsedGraceDays < 1 || parsedGraceDays > 90) {
      setLicenseError("Los días de gracia deben ser un entero entre 1 y 90.");
      return;
    }

    setLicenseSaving(true);
    try {
      await updatePlatformTenantLicense(tenantId, {
        license_status: licenseStatus,
        grace_days: parsedGraceDays,
        reason: licenseReason.trim(),
      });
      setLicenseReason("");
      setLicenseMessage("Estado de licencia offline actualizado y registrado en auditoría.");
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["platform", "tenant", tenantId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["platform", "tenant", tenantId, "license-history"],
        }),
      ]);
    } catch (err) {
      setLicenseError(
        isApiError(err) ? err.message : "No se pudo actualizar el estado de licencia.",
      );
    } finally {
      setLicenseSaving(false);
    }
  }

  async function handleCustodySubmit(event: FormEvent) {
    event.preventDefault();
    setCustodyMessage(null);
    setCustodyError(null);

    if (!terminalCode.trim()) {
      setCustodyError("Ingrese el identificador de la terminal.");
      return;
    }
    if (custodyReason.trim().length < 3) {
      setCustodyError("Ingrese un motivo de al menos 3 caracteres.");
      return;
    }

    let parsedBalance: number | null | undefined;
    if (financingBalance.trim()) {
      const n = Number(financingBalance.trim());
      if (!Number.isFinite(n) || n < 0) {
        setCustodyError("El saldo de financiamiento debe ser un número mayor o igual a 0.");
        return;
      }
      parsedBalance = n;
    } else if (ownershipMode !== "FINANCED") {
      parsedBalance = null;
    }

    setCustodySaving(true);
    try {
      await upsertPlatformTerminalCustody(tenantId, terminalCode.trim(), {
        ownership_mode: ownershipMode,
        reason: custodyReason.trim(),
        serial_number: serialNumber.trim() || null,
        hardware_model: hardwareModel.trim() || null,
        financing_balance_nio: parsedBalance,
      });
      setCustodyReason("");
      setCustodyMessage(
        `Custodia actualizada para la terminal ${terminalCode.trim()}.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["platform", "tenant", tenantId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["platform", "tenant", tenantId, "terminals"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["platform", "tenant", tenantId, "license-history"],
        }),
      ]);
    } catch (err) {
      setCustodyError(
        isApiError(err) ? err.message : "No se pudo guardar la custodia de la terminal.",
      );
    } finally {
      setCustodySaving(false);
    }
  }

  const terminals = terminalsQuery.data?.items ?? [];
  const events = historyQuery.data?.items ?? [];
  const linkingCodes = linkingCodesQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-[#013a57]" />
            Licencia offline firmada y corte por morosidad
          </CardTitle>
          <CardDescription>
            Controla el lease Ed25519 entregado al POS. Suspender la licencia impide abrir nuevos turnos al vencer la gracia sin interrumpir turnos abiertos ni el historial fiscal DGI.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {offlineLicense && (
            <div className="flex flex-wrap items-center gap-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-slate-600">Estado actual:</span>
                {licenseStatusBadge(offlineLicense.license_status)}
              </div>
              <div>
                <span className="text-slate-600">Gracia offline:</span>{" "}
                <span className="font-semibold">{offlineLicense.grace_days} días</span>
              </div>
              <div>
                <span className="text-slate-600">Versión de lease:</span>{" "}
                <span className="font-mono font-semibold">v{offlineLicense.lease_version}</span>
              </div>
              {offlineLicense.suspended_at && (
                <div>
                  <span className="text-slate-600">Suspendida:</span>{" "}
                  <span className="font-medium">
                    {formatDateTime(offlineLicense.suspended_at)}
                  </span>
                </div>
              )}
            </div>
          )}

          {licenseStatus === "SUSPENDED" && (
            <Alert className="border-amber-200 bg-amber-50 text-amber-900">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              <AlertTitle>Corte por morosidad (invariante DGI)</AlertTitle>
              <AlertDescription>
                El POS seguirá permitiendo cerrar turnos ya abiertos y consultar/reimprimir facturas DGI emitidas, pero bloqueará la apertura de nuevos turnos de caja.
              </AlertDescription>
            </Alert>
          )}

          {licenseMessage && (
            <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <AlertDescription>{licenseMessage}</AlertDescription>
            </Alert>
          )}

          {licenseError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{licenseError}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleLicenseSubmit} className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="license-status-select">Estado de licencia</Label>
              <select
                id="license-status-select"
                value={licenseStatus}
                onChange={(e) => setLicenseStatus(e.target.value as LicenseStatus)}
                className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ACTIVE">Activa (ACTIVE)</option>
                <option value="GRACE">En gracia (GRACE)</option>
                <option value="SUSPENDED">Suspendida (SUSPENDED)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="license-grace-days">Ventana de gracia (días)</Label>
              <Input
                id="license-grace-days"
                type="number"
                min={1}
                max={90}
                value={graceDays}
                onChange={(e) => setGraceDays(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="license-reason">Motivo del cambio de licencia (obligatorio)</Label>
              <Input
                id="license-reason"
                placeholder="Ej. Mora acumulada > 30 días / Pago regularizado"
                value={licenseReason}
                onChange={(e) => setLicenseReason(e.target.value)}
              />
            </div>

            <div className="md:col-span-3">
              <Button
                type="submit"
                disabled={licenseSaving}
                className="bg-[#013a57] text-white hover:bg-[#012d44]"
              >
                {licenseSaving ? "Guardando..." : "Actualizar estado de licencia"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <HardDrive className="h-4 w-4 text-[#013a57]" />
            Custodia de hardware por terminal
          </CardTitle>
          <CardDescription>
            Registra si cada terminal opera con hardware propio (BYOD), vendido, financiado o en comodato/alquiler de NHILOS.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {custodyMessage && (
            <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <AlertDescription>{custodyMessage}</AlertDescription>
            </Alert>
          )}

          {custodyError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{custodyError}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleCustodySubmit} className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="custody-terminal-code">ID de terminal</Label>
              <Input
                id="custody-terminal-code"
                placeholder="Ej. term-q80-01"
                value={terminalCode}
                onChange={(e) => setTerminalCode(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custody-ownership-mode">Modalidad de tenencia</Label>
              <select
                id="custody-ownership-mode"
                value={ownershipMode}
                onChange={(e) => setOwnershipMode(e.target.value as HardwareOwnershipMode)}
                className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="BYOD">BYOD (Propio del cliente)</option>
                <option value="SOLD">Vendido (Pagado 100%)</option>
                <option value="FINANCED">Financiado (Cuotas pendientes)</option>
                <option value="LOANED">Comodato / Alquiler NHILOS</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custody-serial">Número de serie</Label>
              <Input
                id="custody-serial"
                placeholder="Ej. SN-Q80-001"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custody-model">Modelo de equipo</Label>
              <Input
                id="custody-model"
                placeholder="Ej. MIRAY Q80"
                value={hardwareModel}
                onChange={(e) => setHardwareModel(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custody-balance">Saldo financiamiento (C$)</Label>
              <Input
                id="custody-balance"
                type="number"
                step="0.01"
                min={0}
                placeholder="0.00"
                value={financingBalance}
                onChange={(e) => setFinancingBalance(e.target.value)}
              />
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="custody-reason">Motivo de registro / cambio (obligatorio)</Label>
              <Input
                id="custody-reason"
                placeholder="Ej. Entrega de terminal en comodato según contrato"
                value={custodyReason}
                onChange={(e) => setCustodyReason(e.target.value)}
              />
            </div>

            <div className="md:col-span-3">
              <Button
                type="submit"
                disabled={custodySaving}
                className="bg-[#013a57] text-white hover:bg-[#012d44]"
              >
                {custodySaving ? "Guardando..." : "Guardar custodia de terminal"}
              </Button>
            </div>
          </form>

          <div className="rounded-md border border-slate-200">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Terminal</TableHead>
                  <TableHead>Tenencia</TableHead>
                  <TableHead>Modelo / Serie</TableHead>
                  <TableHead className="text-right">Saldo HW (C$)</TableHead>
                  <TableHead>Actualizado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {terminals.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-sm text-slate-500">
                      No hay terminales activadas ni registradas aún.
                    </TableCell>
                  </TableRow>
                ) : (
                  terminals.map((term) => (
                    <TableRow key={term.terminal_id}>
                      <TableCell className="font-mono text-xs">
                        {term.terminal_id}
                      </TableCell>
                      <TableCell>{ownershipBadge(term.ownership_mode)}</TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {[term.hardware_model, term.serial_number]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {term.financing_balance_nio !== null
                          ? `C$${term.financing_balance_nio.toLocaleString("es-NI", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {formatDateTime(term.updated_at)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Link2 className="h-4 w-4 text-[#013a57]" />
            Vinculación de terminales (Código de 6 caracteres)
          </CardTitle>
          <CardDescription>
            Genere un código temporal de un solo uso para vincular una terminal POS sin iniciar sesión como propietario.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {linkingError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Error al generar código</AlertTitle>
              <AlertDescription>{linkingError}</AlertDescription>
            </Alert>
          )}

          <form
            onSubmit={(e) => void handleGenerateLinkingCode(e)}
            className="grid gap-4 sm:grid-cols-3"
          >
            <div className="space-y-2">
              <Label htmlFor="linking-expiry">Vigencia del código</Label>
              <select
                id="linking-expiry"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
                value={linkingExpiryMinutes}
                onChange={(e) => setLinkingExpiryMinutes(e.target.value)}
              >
                <option value="15">15 minutos</option>
                <option value="60">60 minutos</option>
                <option value="1440">24 horas</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="linking-replaces">
                Reemplazar terminal (opcional)
              </Label>
              <select
                id="linking-replaces"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900"
                value={replacesTerminalId}
                onChange={(e) => setReplacesTerminalId(e.target.value)}
              >
                <option value="">Nueva terminal</option>
                {terminals.map((term) => (
                  <option key={term.terminal_id} value={term.terminal_id}>
                    {term.terminal_id}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <Button
                type="submit"
                className="w-full bg-[#013a57] text-white hover:bg-[#012d44]"
                disabled={linkingGenerating}
              >
                {linkingGenerating
                  ? "Generando…"
                  : "Generar código de vinculación"}
              </Button>
            </div>
          </form>

          {generatedCode && (
            <div className="flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-emerald-800">
                  Código activo para {generatedCode.slug}
                </div>
                <div className="mt-1 font-mono text-2xl font-bold tracking-[0.25em] text-emerald-950">
                  {generatedCode.code}
                </div>
                <div className="mt-1 text-xs text-emerald-700">
                  Expira: {formatDateTime(generatedCode.expires_at)}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyCode}
              >
                <Copy className="mr-1.5 h-3.5 w-3.5" />
                {copiedCode ? "Copiado" : "Copiar código"}
              </Button>
            </div>
          )}

          <div className="rounded-md border border-slate-200">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Estado</TableHead>
                  <TableHead>Terminal vinculada</TableHead>
                  <TableHead>Expira</TableHead>
                  <TableHead>Reclamado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linkingCodes.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="text-center text-sm text-slate-500"
                    >
                      No hay códigos de vinculación recientes.
                    </TableCell>
                  </TableRow>
                ) : (
                  linkingCodes.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Badge
                          variant={
                            item.status === "ACTIVE"
                              ? "success"
                              : item.status === "CLAIMED"
                                ? "secondary"
                                : "outline"
                          }
                        >
                          {item.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {item.deviceId ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {formatDateTime(item.expiresAt)}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {formatDateTime(item.claimedAt)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="text-base">Historial de licencia y custodia</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border border-slate-200">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Evento</TableHead>
                  <TableHead>Detalle</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Motivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-sm text-slate-500">
                      Sin eventos de licencia o custodia registrados.
                    </TableCell>
                  </TableRow>
                ) : (
                  events.map((ev) => (
                    <TableRow key={ev.id}>
                      <TableCell className="text-xs text-slate-600">
                        {formatDateTime(ev.occurred_at)}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        {ev.event_type === "STATUS_CHANGED"
                          ? "Estado de licencia"
                          : "Custodia de hardware"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {ev.event_type === "STATUS_CHANGED"
                          ? `${ev.previous_status ?? "—"} → ${ev.new_status ?? "—"}`
                          : ev.terminal_id ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{ev.actor}</TableCell>
                      <TableCell className="text-xs text-slate-700">{ev.reason}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
