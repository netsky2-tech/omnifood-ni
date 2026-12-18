import { useState, useCallback } from "react";
import { FiscalSetupForm } from "./fiscal-setup-form";
import { VatExonerationCampaignsCard } from "./vat-exoneration-campaigns-card";
import { CompanyLogoCard } from "./company-logo-card";
import { IndustryTemplatesList } from "./industry-templates-list";
import { BulkImportWizard } from "./bulk-import-wizard";
import { MenuImportWizard } from "./menu-import-wizard";
import { SupervisionPolicyCard } from "@/features/supervision/supervision-policy-card";
import { AppPermission } from "@/features/users/types";
import { useHasPermission } from "@/features/users/use-has-permission";
import { SetupCenterView } from "@/features/onboarding/setup-center-view";
import { useOnboardingSession } from "@/features/onboarding/use-onboarding";
import { OnboardingLifecycleState } from "@/features/onboarding/types";
import { PlanCapabilitiesCard } from "@/features/entitlements/plan-capabilities-card";
import { useSafeSearchParams } from "@/lib/safe-search-params";
import { Landmark, Sparkles, FileSpreadsheet, Settings, Store, ShieldCheck, Layers, CheckCircle2 } from "lucide-react";

export type SettingsTab = "setup" | "fiscal" | "templates" | "import" | "supervision" | "plan";

interface SettingsPageProps {
  initialTab?: SettingsTab;
}

const VALID_TABS: SettingsTab[] = [
  "setup",
  "fiscal",
  "templates",
  "import",
  "supervision",
  "plan",
];

function tabFromSearchParams(sp: URLSearchParams, fallback: SettingsTab): SettingsTab {
  const tab = sp.get("tab") as SettingsTab | null;
  if (tab && VALID_TABS.includes(tab)) return tab;
  return fallback;
}

export function SettingsPage({ initialTab = "setup" }: SettingsPageProps) {
  // The supervision policy is a control configuration: a user who may not
  // change it never sees the tab (the standard forbids permission
  // placeholders, and an empty tab is a dead end).
  const canConfigureSupervision = useHasPermission(
    AppPermission.SUPERVISION_CONFIGURE,
  );
  const [searchParams, setSearchParams] = useSafeSearchParams();
  const [fallbackTab, setFallbackTab] = useState<SettingsTab>(() => tabFromSearchParams(searchParams, initialTab));
  const { session, progress } = useOnboardingSession();

  // Derive activeTab from URL ?tab= when present so contextual navigation
  // and browser Back/Forward always stay synchronized without an effect.
  const paramTab = searchParams.get("tab") as SettingsTab | null;
  const activeTab: SettingsTab =
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : fallbackTab;

  const handleTabChange = useCallback(
    (tab: SettingsTab) => {
      setFallbackTab(tab);
      setSearchParams(
        (prev) => {
          const sp = new URLSearchParams(prev);
          sp.set("tab", tab);
          return sp;
        },
      );
    },
    [setSearchParams],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Settings className="h-6 w-6 text-primary" />
            Configuración & Onboarding
          </h1>
          <p className="text-sm text-muted-foreground">
            Gestión del ciclo de vida de Onboarding, régimen fiscal DGI, plantillas de catálogo y carga masiva.
          </p>
        </div>

        {session && (
          <div
            data-testid="settings-header-status"
            className={`inline-flex items-center gap-2 self-start sm:self-auto px-3 py-1.5 rounded-full text-xs font-medium border ${
              progress.currentLifecycle === OnboardingLifecycleState.ACTIVATED
                ? "bg-emerald-50/70 text-emerald-800 border-emerald-200"
                : "bg-primary/5 text-primary border-primary/20"
            }`}
          >
            {progress.currentLifecycle === OnboardingLifecycleState.ACTIVATED ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>Negocio activo</span>
              </>
            ) : (
              <span>
                Puesta en marcha · {progress.completedStepsCount}/{progress.totalStepsCount} pasos
              </span>
            )}
          </div>
        )}
      </div>

      {/* Tabs Navigation — grouped: Puesta en marcha | Identidad y Gobernanza */}
      <div className="flex items-center border-b border-border gap-1 overflow-x-auto scrollbar-thin" role="tablist" aria-label="Secciones de Configuración">
        <button
          role="tab"
          aria-selected={activeTab === "setup"}
          data-testid="tab-setup"
          onClick={() => handleTabChange("setup")}
          className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px cursor-pointer whitespace-nowrap flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 rounded-t ${
            activeTab === "setup"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30"
          }`}
        >
          <Store className="h-4 w-4" />
          Centro de Configuración
        </button>

        <button
          role="tab"
          aria-selected={activeTab === "templates"}
          data-testid="tab-templates"
          onClick={() => handleTabChange("templates")}
          className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px cursor-pointer whitespace-nowrap flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 rounded-t ${
            activeTab === "templates"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30"
          }`}
        >
          <Sparkles className="h-4 w-4" />
          Plantillas de Industria
        </button>

        <button
          role="tab"
          aria-selected={activeTab === "import"}
          data-testid="tab-import"
          onClick={() => handleTabChange("import")}
          className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px cursor-pointer whitespace-nowrap flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 rounded-t ${
            activeTab === "import"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30"
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Carga Masiva (Staging)
        </button>

        <span aria-hidden="true" className="h-5 w-px bg-border mx-1 flex-shrink-0" />

        <button
          role="tab"
          aria-selected={activeTab === "fiscal"}
          data-testid="tab-fiscal"
          onClick={() => handleTabChange("fiscal")}
          className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px cursor-pointer whitespace-nowrap flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 rounded-t ${
            activeTab === "fiscal"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30"
          }`}
        >
          <Landmark className="h-4 w-4" />
          Régimen Fiscal (DGI)
        </button>

        {canConfigureSupervision && (
        <button
          role="tab"
          aria-selected={activeTab === "supervision"}
          data-testid="tab-supervision"
          onClick={() => handleTabChange("supervision")}
          className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px cursor-pointer whitespace-nowrap flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 rounded-t ${
            activeTab === "supervision"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Supervisión
        </button>
        )}

        <button
          role="tab"
          aria-selected={activeTab === "plan"}
          data-testid="tab-plan"
          onClick={() => handleTabChange("plan")}
          className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px cursor-pointer whitespace-nowrap flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:ring-offset-2 rounded-t ${
            activeTab === "plan"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/30"
          }`}
        >
          <Layers className="h-4 w-4" />
          Plan y Capacidades
        </button>
      </div>

      {/* Tab Panels */}
      <div className="mt-4">
        {activeTab === "setup" && (
          <div role="tabpanel" data-testid="tabpanel-setup">
            <SetupCenterView onNavigateToTab={(tab) => handleTabChange(tab)} />
          </div>
        )}

        {activeTab === "fiscal" && (
          <div role="tabpanel" data-testid="tabpanel-fiscal" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-6">
              <FiscalSetupForm />
              <VatExonerationCampaignsCard />
            </div>
            {/* P3 slice 1: the company logo lives beside the identity the
                fiscal form already owns — one identity, one place. */}
            <div className="lg:col-span-4">
              <CompanyLogoCard />
            </div>
          </div>
        )}

        {activeTab === "supervision" && canConfigureSupervision && (
          <div role="tabpanel" data-testid="tabpanel-supervision" className="space-y-6">
            {/* The tenant's supervision policy: who may authorize a sensitive
                operation here, and which flows accept a self-authorization. */}
            <SupervisionPolicyCard />
          </div>
        )}

        {activeTab === "templates" && (
          <div role="tabpanel" data-testid="tabpanel-templates">
            <IndustryTemplatesList />
          </div>
        )}

        {activeTab === "import" && (
          <div role="tabpanel" data-testid="tabpanel-import" className="space-y-8">
            <section className="space-y-3" aria-labelledby="import-section-menu">
              <div className="flex flex-col gap-0.5">
                <h2 id="import-section-menu" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  1. Menú desde Excel (productos y recetas)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Ideal para importar tu menú completo con categorías, recetas e insumos en una sola hoja.
                </p>
              </div>
              <MenuImportWizard />
            </section>

            <section className="space-y-3 border-t border-border/60 pt-6" aria-labelledby="import-section-bulk">
              <div className="flex flex-col gap-0.5">
                <h2 id="import-section-bulk" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  2. Catálogo masivo CSV / Staging
                </h2>
                <p className="text-xs text-muted-foreground">
                  Importación de catálogo por archivo CSV con simulación previa, validación fila por fila e informe descargable.
                </p>
              </div>
              <BulkImportWizard />
            </section>
          </div>
        )}

        {activeTab === "plan" && (
          <div role="tabpanel" data-testid="tabpanel-plan" className="space-y-6">
            <PlanCapabilitiesCard />
          </div>
        )}
      </div>
    </div>
  );
}
