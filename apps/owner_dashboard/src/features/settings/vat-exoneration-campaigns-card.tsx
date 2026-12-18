import { useState } from "react";
import { CalendarClock, Edit2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FiscalRegime } from "./types";
import type { VatExonerationCampaign } from "./settings-api";
import {
  useCreateVatExonerationCampaign,
  useDeactivateVatExonerationCampaign,
  useFiscalSetup,
  useUpdateVatExonerationCampaign,
  useVatExonerationCampaigns,
} from "./use-settings";

const MANAGUA_OFFSET_MS = 6 * 60 * 60 * 1000;

export function isoToManaguaDateInput(iso: string, isExclusiveEnd: boolean): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  const shiftedMs = parsed.getTime() - MANAGUA_OFFSET_MS - (isExclusiveEnd ? 1 : 0);
  return new Date(shiftedMs).toISOString().slice(0, 10);
}

function getCampaignStatus(
  campaign: VatExonerationCampaign,
  nowMs: number,
): { label: string; variant: "default" | "secondary" | "outline" | "destructive" } {
  if (!campaign.isActive) {
    return { label: "Desactivada", variant: "outline" };
  }
  const startMs = new Date(campaign.startsAt).getTime();
  const endMs = new Date(campaign.endsAt).getTime();
  if (nowMs >= startMs && nowMs < endMs) {
    return { label: "Vigente (IVA 0%)", variant: "default" };
  }
  if (nowMs < startMs) {
    return { label: "Programada", variant: "secondary" };
  }
  return { label: "Finalizada", variant: "outline" };
}

export function VatExonerationCampaignsCard() {
  const { data: fiscalSetup } = useFiscalSetup();
  const { data: campaigns = [], isLoading } = useVatExonerationCampaigns();
  const createCampaign = useCreateVatExonerationCampaign();
  const updateCampaign = useUpdateVatExonerationCampaign();
  const deactivateCampaign = useDeactivateVatExonerationCampaign();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [acuerdoMinisterial, setAcuerdoMinisterial] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [vetEnrollmentConfirmed, setVetEnrollmentConfirmed] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isRegimenGeneral = fiscalSetup?.regime === FiscalRegime.REGIMEN_GENERAL;
  const isSubmitting =
    createCampaign.isPending ||
    updateCampaign.isPending ||
    deactivateCampaign.isPending;

  const resetForm = () => {
    setEditingId(null);
    setShowForm(false);
    setAcuerdoMinisterial("");
    setStartsAt("");
    setEndsAt("");
    setVetEnrollmentConfirmed(false);
    setValidationError(null);
  };

  const openCreateForm = () => {
    setEditingId(null);
    setAcuerdoMinisterial("");
    setStartsAt("");
    setEndsAt("");
    setVetEnrollmentConfirmed(false);
    setValidationError(null);
    setShowForm(true);
  };

  const openEditForm = (campaign: VatExonerationCampaign) => {
    setEditingId(campaign.id);
    setAcuerdoMinisterial(campaign.acuerdoMinisterial);
    setStartsAt(isoToManaguaDateInput(campaign.startsAt, false));
    setEndsAt(isoToManaguaDateInput(campaign.endsAt, true));
    setVetEnrollmentConfirmed(campaign.vetEnrollmentConfirmed);
    setValidationError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const trimmedAcuerdo = acuerdoMinisterial.trim();
    if (!trimmedAcuerdo) {
      setValidationError("El número de Acuerdo Ministerial es obligatorio.");
      return;
    }
    if (trimmedAcuerdo.length > 200) {
      setValidationError("El Acuerdo Ministerial no puede exceder 200 caracteres.");
      return;
    }
    if (!startsAt || !endsAt) {
      setValidationError("Debe seleccionar fecha de inicio y fecha de fin (America/Managua).");
      return;
    }
    if (endsAt < startsAt) {
      setValidationError("La fecha de fin no puede ser anterior a la fecha de inicio.");
      return;
    }
    if (!vetEnrollmentConfirmed) {
      setValidationError("Debe confirmar la inscripción previa en la VET.");
      return;
    }

    if (editingId) {
      await updateCampaign.mutateAsync({
        id: editingId,
        payload: {
          acuerdoMinisterial: trimmedAcuerdo,
          startsAt,
          endsAt,
          vetEnrollmentConfirmed,
        },
      });
    } else {
      await createCampaign.mutateAsync({
        acuerdoMinisterial: trimmedAcuerdo,
        startsAt,
        endsAt,
        vetEnrollmentConfirmed,
      });
    }
    resetForm();
  };

  const nowMs = Date.now();

  return (
    <Card data-testid="vat-exoneration-campaigns-card">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="h-4 w-4 text-primary" />
            Campañas de Exoneración Temporal de IVA (MHCP–INTUR–DGI)
          </CardTitle>
          <CardDescription>
            Programa ventanas de exoneración (IVA 0%) en horario de Nicaragua (America/Managua).
            El POS aplica IVA 0% automáticamente durante la vigencia y vuelve a 15% al vencer.
          </CardDescription>
        </div>
        {isRegimenGeneral && !showForm && (
          <Button
            type="button"
            size="sm"
            onClick={openCreateForm}
            data-testid="new-vat-campaign-btn"
          >
            <Plus className="h-4 w-4 mr-1" />
            Nueva campaña
          </Button>
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {!isRegimenGeneral && (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900"
            data-testid="vat-campaign-regime-warning"
          >
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
            <div>
              Las campañas programadas de exoneración de IVA aplican únicamente a establecimientos en{" "}
              <strong>Régimen General</strong>. Tu régimen actual es{" "}
              <strong>{fiscalSetup?.regime ?? "No configurado"}</strong>.
            </div>
          </div>
        )}

        {showForm && isRegimenGeneral && (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-lg border p-4 space-y-4 bg-muted/20"
            data-testid="vat-campaign-form"
          >
            <div className="space-y-1.5">
              <Label htmlFor="vat-acuerdo-input">Acuerdo Ministerial / Motivo Legal</Label>
              <Input
                id="vat-acuerdo-input"
                value={acuerdoMinisterial}
                onChange={(e) => setAcuerdoMinisterial(e.target.value)}
                maxLength={200}
                placeholder="Ej. Acuerdo Interinstitucional MHCP-INTUR-DGI No. 01-2027"
                disabled={isSubmitting}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="vat-starts-at-input">Fecha inicio (America/Managua)</Label>
                <Input
                  id="vat-starts-at-input"
                  type="date"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vat-ends-at-input">Fecha fin inclusive (America/Managua)</Label>
                <Input
                  id="vat-ends-at-input"
                  type="date"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="flex items-start gap-2">
              <Checkbox
                id="vat-vet-confirmed"
                checked={vetEnrollmentConfirmed}
                onCheckedChange={(checked) => setVetEnrollmentConfirmed(checked === true)}
                disabled={isSubmitting}
              />
              <Label htmlFor="vat-vet-confirmed" className="text-xs leading-relaxed cursor-pointer">
                Confirmo que este establecimiento está debidamente inscrito en la{" "}
                <strong>VET (Ventanilla Electrónica Tributaria)</strong> para el período del acuerdo.
              </Label>
            </div>

            {validationError && (
              <p className="text-xs text-destructive" role="alert">
                {validationError}
              </p>
            )}

            <div className="flex items-center gap-2 justify-end">
              <Button type="button" variant="outline" size="sm" onClick={resetForm} disabled={isSubmitting}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting} data-testid="save-vat-campaign-btn">
                {editingId ? "Guardar cambios" : "Programar campaña"}
              </Button>
            </div>
          </form>
        )}

        {isLoading ? (
          <p className="text-xs text-muted-foreground">Cargando campañas...</p>
        ) : campaigns.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No hay campañas de exoneración programadas. Sin campañas configuradas, el POS conserva el control manual.
          </p>
        ) : (
          <div className="space-y-2">
            {campaigns.map((campaign) => {
              const status = getCampaignStatus(campaign, nowMs);
              const startDate = isoToManaguaDateInput(campaign.startsAt, false);
              const endDate = isoToManaguaDateInput(campaign.endsAt, true);
              return (
                <div
                  key={campaign.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-3 text-xs"
                  data-testid={`vat-campaign-row-${campaign.id}`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-foreground">{campaign.acuerdoMinisterial}</span>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      Vigencia (Managua): {startDate} al {endDate}
                    </p>
                  </div>

                  {campaign.isActive && isRegimenGeneral && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEditForm(campaign)}
                        disabled={isSubmitting}
                        aria-label={`Editar ${campaign.acuerdoMinisterial}`}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void deactivateCampaign.mutateAsync(campaign.id)}
                        disabled={isSubmitting}
                        aria-label={`Desactivar ${campaign.acuerdoMinisterial}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
