/**
 * User-facing upgrade copy (ENT-05b), in Spanish, "usted" register. Never
 * exposes internal capability keys to end users. Kept in its own module so
 * the component file stays fast-refresh clean (components only).
 */
export function premiumLockedMessage(_capabilityKey?: string): string {
  return 'Actualice su plan o active el complemento correspondiente desde el panel de administración para usarla.';
}
