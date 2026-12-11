import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import {
  clearPlatformTokens,
  fetchPlatformMe,
  hasPlatformRefreshToken,
  onPlatformAuthExpired,
  platformRefreshSession,
} from "./platform-api";
import { usePlatformAuthStore } from "./platform-auth-store";

export function PlatformAuthGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { hydrated, isAuthenticated, setSession, logout, setHydrated } =
    usePlatformAuthStore();
  const [checking, setChecking] = useState(!hydrated);

  useEffect(() => {
    return onPlatformAuthExpired(() => {
      logout();
    });
  }, [logout]);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      if (usePlatformAuthStore.getState().isAuthenticated) {
        if (active) {
          setHydrated(true);
          setChecking(false);
        }
        return;
      }

      if (!hasPlatformRefreshToken()) {
        if (active) {
          logout();
          setChecking(false);
        }
        return;
      }

      try {
        const token = await platformRefreshSession();
        if (!token) {
          if (active) {
            logout();
            setChecking(false);
          }
          return;
        }
        const profile = await fetchPlatformMe();
        if (active) {
          setSession(profile);
          setChecking(false);
        }
      } catch {
        clearPlatformTokens();
        if (active) {
          logout();
          setChecking(false);
        }
      }
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, [logout, setHydrated, setSession]);

  if (checking || !hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="h-6 w-6 animate-spin text-[#013a57]" />
          <p className="text-sm font-medium">
            Verificando sesión de plataforma…
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate to="/platform/login" state={{ from: location }} replace />
    );
  }

  return <>{children}</>;
}
