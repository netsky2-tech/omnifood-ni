import type { EntityManager } from 'typeorm';
import { Promotion, PromotionType } from '../entities/promotion.entity';

/**
 * Closed set of business rejection reason codes for `POST /promotions/validate`
 * (issue #948, D1).
 */
export type PromotionValidationReasonCode =
  | 'PROMOTION_NOT_FOUND'
  | 'PROMOTION_INACTIVE'
  | 'PROMOTION_NOT_YET_VALID'
  | 'PROMOTION_EXPIRED'
  | 'CUSTOMER_REQUIRED'
  | 'CUSTOMER_MISMATCH'
  | 'USAGE_LIMIT_REACHED';

/**
 * Canonical SQL expression for the active quota window start in Nicaragua's
 * fiscal timezone (`America/Managua`, UTC-6 fixed).
 *
 * Shared by `InvoicesService.recordPromotionRedemptions`,
 * `PromotionsService.getUsageReport`, and `resolvePromotionUsageStatus` so the
 * validation endpoint and the sale-sync gate can never disagree (#1136, #948 D4).
 */
export const PROMOTION_ACTIVE_WINDOW_START_SQL = `GREATEST(
  (date_trunc($PERIOD_EXPR$, now() AT TIME ZONE 'America/Managua')
     AT TIME ZONE 'America/Managua'),
  COALESCE($WINDOW_START_EXPR$, '-infinity'::timestamptz)
)`;

export function buildPromotionActiveWindowStartSql(
  periodExpr: string,
  windowStartExpr: string,
): string {
  return PROMOTION_ACTIVE_WINDOW_START_SQL.replace(
    '$PERIOD_EXPR$',
    periodExpr,
  ).replace('$WINDOW_START_EXPR$', windowStartExpr);
}

/**
 * Canonical SQL subquery counting non-canceled redemptions within the active
 * `America/Managua` calendar window for `(tenant_id, promotion_id)`.
 */
export function buildPromotionWindowRedemptionCountSql(
  tenantExpr: string,
  promotionExpr: string,
  periodExpr: string,
  windowStartExpr: string,
): string {
  const windowStartSql = buildPromotionActiveWindowStartSql(
    periodExpr,
    windowStartExpr,
  );
  return `(
    SELECT count(*)
      FROM promotion_redemptions r
      JOIN invoices i
        ON i.id = r.invoice_id
       AND i.tenant_id = r.tenant_id
     WHERE r.tenant_id = ${tenantExpr}
       AND r.promotion_id = ${promotionExpr}
       AND i.is_canceled = false
       AND r.created_at >= ${windowStartSql}
  )`;
}

/**
 * Normalizes a promotion/convenio code identically to `PromotionsEngine.normalizeCode`
 * on the POS (`trim().toUpperCase()`).
 */
export function normalizePromotionCode(raw: string): string {
  return raw.trim().toUpperCase();
}

const MANAGUA_UTC_OFFSET_MS = 6 * 60 * 60 * 1000;

function parseTimeToMinutes(raw: string): number | null {
  const parts = raw.trim().split(':');
  if (parts.length !== 2) {
    return null;
  }
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

/**
 * Evaluates date range (`start_date`/`end_date` epoch ms) and schedule window
 * (`days_of_week`, `start_time`, `end_time` in `America/Managua` UTC-6).
 *
 * Returns `null` when temporally valid, or `PROMOTION_NOT_YET_VALID` /
 * `PROMOTION_EXPIRED`.
 */
export function evaluatePromotionTemporalValidity(
  promotion: Pick<
    Promotion,
    'start_date' | 'end_date' | 'days_of_week' | 'start_time' | 'end_time'
  >,
  now: Date = new Date(),
): 'PROMOTION_NOT_YET_VALID' | 'PROMOTION_EXPIRED' | null {
  const nowMs = now.getTime();
  const startDate =
    promotion.start_date !== null && promotion.start_date !== undefined
      ? Number(promotion.start_date)
      : null;
  const endDate =
    promotion.end_date !== null && promotion.end_date !== undefined
      ? Number(promotion.end_date)
      : null;

  if (startDate !== null && Number.isFinite(startDate) && nowMs < startDate) {
    return 'PROMOTION_NOT_YET_VALID';
  }
  if (endDate !== null && Number.isFinite(endDate) && nowMs > endDate) {
    return 'PROMOTION_EXPIRED';
  }

  const managuaNow = new Date(nowMs - MANAGUA_UTC_OFFSET_MS);
  const daysOfWeek = promotion.days_of_week ?? [];
  if (daysOfWeek.length > 0) {
    const jsDay = managuaNow.getUTCDay(); // 0=Sun..6=Sat
    const isoWeekday = String(jsDay === 0 ? 7 : jsDay);
    const normalizedDays = daysOfWeek.map((d) => String(d).trim());
    if (!normalizedDays.includes(isoWeekday)) {
      return 'PROMOTION_NOT_YET_VALID';
    }
  }

  if (promotion.start_time && promotion.end_time) {
    const startMinutes = parseTimeToMinutes(promotion.start_time);
    const endMinutes = parseTimeToMinutes(promotion.end_time);
    if (startMinutes !== null && endMinutes !== null) {
      const currentMinutes =
        managuaNow.getUTCHours() * 60 + managuaNow.getUTCMinutes();
      if (startMinutes <= endMinutes) {
        if (currentMinutes < startMinutes) {
          return 'PROMOTION_NOT_YET_VALID';
        }
        if (currentMinutes > endMinutes) {
          return 'PROMOTION_EXPIRED';
        }
      } else {
        // Overnight window (e.g. 22:00 to 02:00)
        const withinOvernight =
          currentMinutes >= startMinutes || currentMinutes <= endMinutes;
        if (!withinOvernight) {
          return 'PROMOTION_NOT_YET_VALID';
        }
      }
    }
  }

  return null;
}

/**
 * Evaluates customer restriction for a code-based promotion validation (D4):
 * - `restriction_type === 'customer'` (or `type === CONVENIO` when not
 *   `bearer`) requires `customerId` matching `target_customer_id`.
 * - `restriction_type === 'bearer'` ignores `customerId`.
 * - `restriction_type === 'global'` (or null on non-convenio) ignores `customerId`.
 */
export function evaluatePromotionCustomerRestriction(
  promotion: Pick<
    Promotion,
    'type' | 'restriction_type' | 'target_customer_id'
  >,
  customerId?: string | null,
): 'CUSTOMER_REQUIRED' | 'CUSTOMER_MISMATCH' | null {
  const isBearer = promotion.restriction_type === 'bearer';
  if (isBearer) {
    return null;
  }
  const requiresCustomer =
    promotion.restriction_type === 'customer' ||
    promotion.type === PromotionType.CONVENIO;
  if (!requiresCustomer) {
    return null;
  }
  const normalizedCustomerId = customerId?.trim() ?? '';
  if (!normalizedCustomerId) {
    return 'CUSTOMER_REQUIRED';
  }
  if (
    !promotion.target_customer_id ||
    normalizedCustomerId !== promotion.target_customer_id
  ) {
    return 'CUSTOMER_MISMATCH';
  }
  return null;
}

export interface PromotionUsageStatus {
  effectiveUsedCount: number;
  isQuotaReached: boolean;
}

/**
 * Resolves the authoritative quota consumption for `promotion` inside the
 * current tenant-bound transaction, using the exact same semantics as
 * `InvoicesService.recordPromotionRedemptions` (#947 accumulated vs #1136
 * `day`/`month` America/Managua window).
 */
export async function resolvePromotionUsageStatus(
  manager: EntityManager,
  tenantId: string,
  promotion: Pick<
    Promotion,
    | 'id'
    | 'max_uses'
    | 'max_uses_period'
    | 'max_uses_window_started_at'
    | 'used_count'
  >,
): Promise<PromotionUsageStatus> {
  const maxUses =
    promotion.max_uses !== null && promotion.max_uses !== undefined
      ? Number(promotion.max_uses)
      : null;

  if (
    promotion.max_uses_period === 'day' ||
    promotion.max_uses_period === 'month'
  ) {
    const countSql = buildPromotionWindowRedemptionCountSql(
      '$1',
      '$2',
      '$3::text',
      '$4::timestamptz',
    );
    const result: unknown = await manager.query(`SELECT ${countSql} AS count`, [
      tenantId,
      promotion.id,
      promotion.max_uses_period,
      promotion.max_uses_window_started_at ?? null,
    ]);
    const rows = Array.isArray(result)
      ? (result as Array<{ count: string | number }>)
      : [];
    const effectiveUsedCount = Number(rows[0]?.count ?? 0);
    return {
      effectiveUsedCount,
      isQuotaReached: maxUses !== null && effectiveUsedCount >= maxUses,
    };
  }

  const effectiveUsedCount = Number(promotion.used_count ?? 0);
  return {
    effectiveUsedCount,
    isQuotaReached: maxUses !== null && effectiveUsedCount >= maxUses,
  };
}
