import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, Lock, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { isApiError } from "@/lib/api";
import { platformLogin } from "./platform-api";
import { usePlatformAuthStore } from "./platform-auth-store";

export function PlatformLoginPage() {
  const navigate = useNavigate();
  const setSession = usePlatformAuthStore((s) => s.setSession);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage("Ingrese su correo y contraseña de operador.");
      return;
    }

    setSubmitting(true);
    try {
      const session = await platformLogin(email.trim(), password);
      setSession(session.admin);
      navigate("/platform/tenants", { replace: true });
    } catch (error: unknown) {
      if (isApiError(error)) {
        setErrorMessage(
          error.status === 401 || error.status === 403
            ? "Credenciales inválidas o cuenta sin permisos de plataforma."
            : error.message,
        );
      } else {
        setErrorMessage(
          "No se pudo conectar con el servidor de plataforma. Intente nuevamente.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#013a57] text-white shadow-sm">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
            Backoffice de Plataforma
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Acceso exclusivo para operadores internos de NHILOS POS.
          </p>
        </div>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg">Iniciar sesión de operador</CardTitle>
            <CardDescription>
              Administre comercios, suscripciones, planes y excepciones auditadas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {errorMessage && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>No se pudo iniciar sesión</AlertTitle>
                  <AlertDescription>{errorMessage}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <Label htmlFor="platform-email">Correo electrónico</Label>
                <Input
                  id="platform-email"
                  type="email"
                  autoComplete="email"
                  placeholder="operador@nhilospos.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="platform-password">Contraseña</Label>
                <Input
                  id="platform-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <Button
                type="submit"
                className="w-full bg-[#013a57] text-white hover:bg-[#012d44]"
                disabled={submitting}
              >
                <Lock className="mr-2 h-4 w-4" />
                {submitting ? "Verificando…" : "Ingresar al Control Plane"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
