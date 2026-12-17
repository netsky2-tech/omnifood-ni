/**
 * Throttle contract for the voucher redemption endpoint (issue #924, S16/D8).
 *
 * `POST /vouchers/redeem` is the money-instrument validation surface of the
 * authenticated API (OWASP API6:2023 — unrestricted access to sensitive
 * business flows): code guessing/scraping is exactly how a batch of printed
 * vales turns into free money. Limits are keyed per TENANT, never per IP —
 * the same constraint as the report throttler
 * (src/modules/sales/security/report-throttle.config.ts): the POS devices of
 * one food park share a single egress IP, so a per-IP throttle would lock
 * out whole stores.
 *
 * One named throttler is registered: `tenant-voucher-redeem` — the tracker
 * resolves the tenant id exactly like the `@GetTenantId()` param decorator
 * (`devicePrincipal?.tenantId ?? user?.tenant_id`). If the request carries
 * no tenant context the tracker falls back to the client IP, and finally to
 * the literal `unknown`, so the tracker is always defined (a request without
 * tenant context cannot reach the route — `TenantInterceptor` rejects it
 * with 401 first — the fallback only exists to keep the tracker total).
 *
 * Registered alongside the auth/report throttlers in the SINGLE
 * ThrottlerModule.forRoot of app.module.ts (D8: named throttler per route,
 * uniform errors and consistent timing).
 */

import type { ThrottlerOptions } from '@nestjs/throttler';
import type { RequestWithPrincipalOrUser } from '../../../core/decorators/tenant.decorator';

export const TENANT_VOUCHER_REDEEM_THROTTLER_NAME = 'tenant-voucher-redeem';

/** Milliseconds in the fixed throttle window (1 minute). */
export const VOUCHER_REDEEM_TTL_MS = 60_000;

/**
 * Redeem attempts per tenant per window. Generous operator default: one
 * cashier resolving vales at checkout peaks well under one code per two
 * seconds, and the tracker is per TENANT (all terminals of one food park
 * share the bucket).
 */
export const VOUCHER_REDEEM_PER_TENANT_LIMIT = 30;

/**
 * Build the tracker key for the voucher redeem throttler.
 *
 * Mirrors `@GetTenantId()` (src/core/decorators/tenant.decorator.ts): the
 * device-sync principal wins over the JWT user, same resolution order. The
 * client IP is only a fallback for requests without tenant context.
 */
export function tenantVoucherRedeemTracker(
  req: RequestWithPrincipalOrUser,
): string {
  const deviceTenantId = req?.devicePrincipal?.tenantId;
  if (typeof deviceTenantId === 'string' && deviceTenantId.trim() !== '') {
    return deviceTenantId;
  }
  const userTenantId = req?.user?.tenant_id;
  if (typeof userTenantId === 'string' && userTenantId.trim() !== '') {
    return userTenantId;
  }
  const ip = typeof req?.ip === 'string' ? req.ip : 'unknown';
  return ip;
}

/** Named throttler options consumed by `ThrottlerModule.forRoot`. */
export function redeemThrottlers(): ThrottlerOptions[] {
  return [
    {
      name: TENANT_VOUCHER_REDEEM_THROTTLER_NAME,
      ttl: VOUCHER_REDEEM_TTL_MS,
      limit: VOUCHER_REDEEM_PER_TENANT_LIMIT,
      getTracker: (req: RequestWithPrincipalOrUser) =>
        tenantVoucherRedeemTracker(req),
    },
  ];
}
