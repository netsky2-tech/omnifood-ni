import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff } from "lucide-react";
import { useLogin } from "@/features/auth/auth-hooks";
import { isApiError } from "@/lib/api";
import { resolveTenantSlug } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const loginSchema = z.object({
  email: z.string().email("Correo inválido"),
  password: z.string().min(6, "Mínimo 6 caracteres"),
});

type LoginForm = z.infer<typeof loginSchema>;

function formatLoginError(error: unknown): string {
  if (error instanceof Error && error.message === "Session expired") {
    return "Sesión expirada. Iniciá sesión nuevamente.";
  }
  if (isApiError(error)) {
    if (error.status === 429) {
      return "Demasiados intentos de inicio de sesión. Esperá un minuto e intentá de nuevo.";
    }
    if (error.status >= 500) {
      return "No se pudo conectar con el servidor. Verificá tu conexión e intentá de nuevo.";
    }
    return "Credenciales incorrectas. Intente de nuevo.";
  }
  return "No se pudo conectar con el servidor. Verificá tu conexión e intentá de nuevo.";
}

export function LoginPage() {
  const loginMutation = useLogin();
  const [showPassword, setShowPassword] = useState(false);
  // The tenant slug comes ONLY from the host subdomain (soho.nhilospos.com -> soho);
  // there is no manual entry. Without a tenant subdomain (apex domain, localhost,
  // IP address) the login fails closed instead of asking for a slug.
  const tenantSlug = resolveTenantSlug(window.location.hostname);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  if (!tenantSlug) {
    return (
      <div className="fixed inset-0 flex overflow-y-auto overscroll-contain items-center justify-center bg-muted/30 px-4 py-8">
        <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 sm:p-8 shadow-lg my-auto">
          <div className="mb-8 text-center">
            <div className="inline-flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl mb-3 shadow-md border border-border">
              <img
                src="/logo.png"
                alt="NHILOS POS"
                className="h-full w-full object-contain"
              />
            </div>
            <h1 className="text-2xl font-bold text-foreground">NHILOS POS</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Panel de administración
            </p>
          </div>
          <div
            className="rounded-md border border-amber-500/30 bg-amber-500/10 p-4 text-center"
            role="alert"
          >
            <p className="text-sm text-foreground">
              Accedé desde el subdominio de tu comercio (ej.: soho.localhost)
            </p>
          </div>
        </div>
      </div>
    );
  }

  const onSubmit = (data: LoginForm) => {
    if (loginMutation.isPending) return;
    loginMutation.mutate({ ...data, tenantSlug });
  };

  return (
    <div className="fixed inset-0 flex overflow-y-auto overscroll-contain items-center justify-center bg-muted/30 px-4 py-8">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 sm:p-8 shadow-lg my-auto">
        <div className="mb-8 text-center">
          <div className="inline-flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl mb-3 shadow-md border border-border">
            <img
              src="/logo.png"
              alt="NHILOS POS"
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="text-2xl font-bold text-foreground">NHILOS POS</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Panel de administración
          </p>
        </div>

        {/* noValidate: the application's own zod validation (via the RHF
            resolver) is the single source of operator feedback. Native HTML
            constraint validation would otherwise block the submit event
            before handleSubmit runs, replacing the design system's Spanish
            inline errors with the browser's own validation bubble (browser
            language and styling). */}
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-sm font-medium text-foreground"
            >
              Correo electrónico
            </label>
            <Input
              id="email"
              type="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              {...register("email")}
              placeholder="admin@negocio.com"
              aria-invalid={!!errors.email}
              disabled={loginMutation.isPending}
            />
            {errors.email && (
              <p className="mt-1 text-xs text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm font-medium text-foreground"
            >
              Contraseña
            </label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                {...register("password")}
                placeholder="••••••••"
                className="pr-10"
                aria-invalid={!!errors.password}
                disabled={loginMutation.isPending}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors focus:outline-none"
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                tabIndex={-1}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1 text-xs text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>

          {loginMutation.isError && (
            <div className="rounded-md border border-destructive/20 bg-destructive/10 p-3" role="alert">
              <p className="text-sm text-destructive">
                {formatLoginError(loginMutation.error)}
              </p>
            </div>
          )}

          <Button
            type="submit"
            disabled={loginMutation.isPending}
            loading={loginMutation.isPending}
            className="w-full mt-2"
          >
            {loginMutation.isPending ? "Ingresando..." : "Iniciar sesión"}
          </Button>
        </form>
      </div>
    </div>
  );
}
