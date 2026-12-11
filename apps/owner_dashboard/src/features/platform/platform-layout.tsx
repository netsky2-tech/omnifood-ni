import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Building2, LogOut, PlusCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { platformLogout } from "./platform-api";
import { usePlatformAuthStore } from "./platform-auth-store";

export function PlatformLayout() {
  const navigate = useNavigate();
  const { admin, logout } = usePlatformAuthStore();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await platformLogout();
    } finally {
      logout();
      setLoggingOut(false);
      navigate("/platform/login", { replace: true });
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <NavLink
              to="/platform/tenants"
              className="flex items-center gap-2.5 text-[#013a57]"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#013a57] text-white">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold leading-none tracking-tight">
                  NHILOS Control Plane
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  Operación SaaS y Suscripciones
                </div>
              </div>
            </NavLink>

            <nav
              aria-label="Navegación de plataforma"
              className="flex items-center gap-1"
            >
              <NavLink
                to="/platform/tenants"
                end
                className={({ isActive }) =>
                  `inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#013a57]/10 text-[#013a57]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`
                }
              >
                <Building2 className="h-4 w-4" />
                Comercios
              </NavLink>
              <NavLink
                to="/platform/tenants/new"
                className={({ isActive }) =>
                  `inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#013a57]/10 text-[#013a57]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`
                }
              >
                <PlusCircle className="h-4 w-4" />
                Nuevo comercio
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-4">
            {admin && (
              <div className="hidden text-right sm:block">
                <div className="text-sm font-medium text-slate-900">
                  {admin.full_name}
                </div>
                <div className="font-mono text-xs text-slate-500">
                  {admin.email}
                </div>
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
            >
              <LogOut className="mr-2 h-4 w-4" />
              {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
