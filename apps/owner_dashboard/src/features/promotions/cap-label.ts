/**
 * Issue #1136 (S9): the consumption-vs-cap label of a promotion row.
 *
 * The numerator is `used_count` — the materialized counter the list endpoint
 * carries; in period mode the backend re-derives it from the ledger inside
 * the current window (D7), so it tracks the in-window consumption. The
 * report dialog shows the exact `current_window_redemptions` from the usage
 * endpoint (S10). Labels:
 * - unlimited:            «12 / ∞»
 * - accumulated (null):   «12 / 50»
 * - per month:            «12 / 50 este mes»
 * - per day:              «12 / 50 hoy»
 */
import { type Promotion } from '@/types/promotions';

export function formatPromotionCapLabel(promotion: Promotion): string {
  const used = promotion.used_count ?? 0;
  if (promotion.max_uses == null) return `${used} / ∞`;
  if (promotion.max_uses_period === 'month') return `${used} / ${promotion.max_uses} este mes`;
  if (promotion.max_uses_period === 'day') return `${used} / ${promotion.max_uses} hoy`;
  return `${used} / ${promotion.max_uses}`;
}

