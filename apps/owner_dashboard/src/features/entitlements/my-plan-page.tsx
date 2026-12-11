import { Layers } from "lucide-react";
import { useAuthStore } from "@/features/auth/auth-store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useUserStore } from "@/hooks/use-user";
import { PlanCapabilitiesCard } from "./plan-capabilities-card";
import { useEntitlementQuotas } from "./use-entitlements";

export function MyPlanPage() {
  const authRole = useAuthStore((s) => s.user?.role);
  const legacyRole = useUserStore((s) => s.user?.role);
  const userRole = authRole ?? legacyRole;
  const canReadQuotas = userRole === "OWNER" || userRole === "MANAGER";
  const { quotas } = useEntitlementQuotas(canReadQuotas);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-primary" />
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Mi plan y módulos
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Consulte en modo de solo lectura su plan vigente, el uso actual de
          cuotas y las excepciones temporales autorizadas para su comercio.
        </p>
      </div>

      {quotas?.terminals && quotas?.owner_accounts && (
        <Card data-testid="plan-quotas-usage">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Uso de cuotas</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-md border px-3 py-2.5">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Terminales activas ({quotas.terminals.grace_window_days} días)
                </div>
                {quotas.terminals.exceeded && (
                  <div className="text-xs font-medium text-amber-700">
                    Límite alcanzado
                  </div>
                )}
              </div>
              <span className="text-sm font-semibold tabular-nums">
                {quotas.terminals.used} /{" "}
                {quotas.terminals.limit === null
                  ? "Ilimitado"
                  : quotas.terminals.limit}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-md border px-3 py-2.5">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Cuentas de propietario
                </div>
                {quotas.owner_accounts.exceeded && (
                  <div className="text-xs font-medium text-amber-700">
                    Límite alcanzado
                  </div>
                )}
              </div>
              <span className="text-sm font-semibold tabular-nums">
                {quotas.owner_accounts.used} /{" "}
                {quotas.owner_accounts.limit === null
                  ? "Ilimitado"
                  : quotas.owner_accounts.limit}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      <PlanCapabilitiesCard />

      <p className="text-xs text-muted-foreground">
        Si usted necesita ampliar su plan, agregar terminales o solicitar una
        excepción temporal, comuníquese con el equipo de soporte de NHILOS.
      </p>
    </div>
  );
}
