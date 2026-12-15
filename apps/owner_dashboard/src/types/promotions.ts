export const PromotionType = {
  BUY_X_GET_Y_FREE: 'buyXGetYFree',
  PERCENTAGE_DISCOUNT: 'percentageDiscount',
  FIXED_DISCOUNT: 'fixedDiscount',
  COMBO_PACKAGE: 'comboPackage',
  CONVENIO: 'convenio',
} as const;

export type PromotionType = typeof PromotionType[keyof typeof PromotionType];

export interface Promotion {
  id: string;
  tenant_id: string;
  name: string;
  type: PromotionType;
  target_product_id?: string | null;
  target_category_id?: string | null;
  target_customer_id?: string | null;
  code?: string | null;
  restriction_type?: 'global' | 'customer' | 'bearer' | null;
  used_count?: number;
  // Issue #947: cap of uses per promotion. null = ilimitado (the column is
  // nullable and absent means the same on the wire).
  max_uses?: number | null;
  // Issue #1136 (S8/D2/D7): the cap window the gate counts in. null = the
  // #947 accumulated cap (no window); 'day'/'month' = the backend counts
  // `promotion_redemptions` inside the current fiscal window
  // (America/Managua) and re-derives `used_count` from the ledger.
  max_uses_period?: 'day' | 'month' | null;
  // Issue #1136 (D7): explicit window start of the last auditable renewal
  // (POST /promotions/:id/renew-window) or null (never renewed; the gate
  // then GREATESTs the calendar truncation against -infinity).
  max_uses_window_started_at?: string | null;
  buy_quantity: number;
  get_quantity: number;
  discount_value: number;
  min_order_amount: number;
  days_of_week?: string[] | null;
  start_time?: string | null;
  end_time?: string | null;
  start_date?: number | null;
  end_date?: number | null;
  priority: number;
  is_stackable: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreatePromotionDto {
  name: string;
  type: PromotionType;
  target_product_id?: string;
  // T0.5'd: mirrors the backend contract — a uuid, or an explicit null for
  // "no category target" (global). '' is never sent: the form omits the
  // key on create and the backend rejects empty strings.
  target_category_id?: string | null;
  // §17.6: the customer target comes from a governed selector, never a
  // free-text UUID input. '' means nothing selected.
  target_customer_id?: string | null;
  // Código corto de referencia interna del convenio (ej. "CONV-A"). Único
  // por tenant. Opcional: si no se envía, la promoción no tiene código.
  code?: string | null;
  // 'global' (aplica a cualquier cliente) o 'customer' (solo al
  // target_customer_id). Default 'global'.
  restriction_type?: 'global' | 'customer' | 'bearer' | null;
  // Issue #947: cap of uses per promotion (null = ilimitado). Mirrors the
  // backend DTO (@IsOptional @IsInt @Min(1)); the backend column is nullable.
  max_uses?: number | null;
  // Issue #1136 (S8): cap window (null = accumulated cap, D3). Mirrors the
  // backend DTO (@IsOptional @IsIn(['day','month'])); any other value is a
  // 400 from the backend ValidationPipe, which is why the form's zod enum
  // is the strict gate in front of it.
  max_uses_period?: 'day' | 'month' | null;
  buy_quantity?: number;
  get_quantity?: number;
  discount_value?: number;
  min_order_amount?: number;
  days_of_week?: string[];
  start_time?: string;
  end_time?: string;
  start_date?: number;
  end_date?: number;
  priority?: number;
  is_stackable?: boolean;
}

export interface UpdatePromotionDto {
  name?: string;
  type?: PromotionType;
  target_product_id?: string;
  // T0.5'd: mirrors the backend contract — a uuid, or an explicit null
  // meaning "clear to global". '' is never sent on update.
  target_category_id?: string | null;
  // §17.6: the customer target comes from a governed selector.
  target_customer_id?: string | null;
  code?: string | null;
  restriction_type?: 'global' | 'customer' | 'bearer' | null;
  // Issue #947: cap of uses. An explicit null on a partial patch clears the
  // cap (unlimited), same "clear" contract as start_date/end_date.
  max_uses?: number | null;
  // Issue #1136 (S8): cap window. An explicit null on a partial patch
  // returns the promotion to the accumulated cap (D3), same "clear"
  // contract as max_uses. Anything outside day/month is a backend 400, so
  // the form never produces it.
  max_uses_period?: 'day' | 'month' | null;
  buy_quantity?: number;
  get_quantity?: number;
  discount_value?: number;
  min_order_amount?: number;
  days_of_week?: string[];
  start_time?: string;
  end_time?: string;
  // R3-001/S6: mirrors the backend contract — an explicit null on a partial
  // patch means "clear the date" (the service's Object.assign clears the
  // column). Create stays number-only: there, omitting the key is what
  // "no date bound" means, so the two DTOs keep distinct date shapes.
  start_date?: number | null;
  end_date?: number | null;
  priority?: number;
  is_stackable?: boolean;
  is_active?: boolean;
}

export const PROMOTION_TYPE_LABELS = {
  [PromotionType.BUY_X_GET_Y_FREE]: 'Compra X Llévate Y',
  [PromotionType.PERCENTAGE_DISCOUNT]: 'Descuento Porcentaje',
  [PromotionType.FIXED_DISCOUNT]: 'Descuento Fijo',
  [PromotionType.COMBO_PACKAGE]: 'Combo',
  [PromotionType.CONVENIO]: 'Convenio con Cliente',
} as const;

// ---------------------------------------------------------------------------
// Issue #1136 (S10, T4): usage report of `GET /promotions/:id/usage`.
// These interfaces mirror the backend's plain response DTOs
// (modules/promotions/dto/promotion-usage.dto.ts) verbatim: plain typed
// shapes, timestamps as ISO-8601 strings, `period_start` as a LOCAL
// (America/Managua) calendar key (YYYY-MM-DD for day buckets, YYYY-MM for
// month buckets) so the dashboard never re-derives the fiscal timezone.
// ---------------------------------------------------------------------------

export type PromotionUsagePeriod = 'day' | 'month';

/** The EFFECTIVE cap window the gate is counting in (same GREATEST formula
 * as `recordPromotionRedemptions`, D7). null when `max_uses_period` is null
 * (accumulated cap: there is no window at all). */
export interface PromotionUsageWindow {
  period: PromotionUsagePeriod;
  started_at: string;
}

export interface PromotionUsagePromotion {
  id: string;
  name: string;
  max_uses: number | null;
  max_uses_period: 'day' | 'month' | null;
  max_uses_window_started_at: string | null;
  used_count: number;
}

export interface PromotionUsageConsumption {
  /** null when `max_uses_period` is null: there is no window to count in. */
  current_window_redemptions: number | null;
  max_uses: number | null;
  /** null when `max_uses` is null (unlimited). */
  remaining: number | null;
  /** The materialized POS-mirror counter of the promotion row. */
  used_count: number;
}

export interface PromotionUsageBucket {
  period_start: string;
  count: number;
}

export interface PromotionUsageRedemption {
  invoice_id: string;
  invoice_number: string;
  /** When the ledger recorded the redemption (promotion_redemptions.created_at). */
  redeemed_at: string;
  source_device_id: string | null;
  source_sequence: number | null;
}

export interface PromotionUsageReport {
  promotion: PromotionUsagePromotion;
  window: PromotionUsageWindow | null;
  consumption: PromotionUsageConsumption;
  /** ALL-TIME ledger count, unfiltered by the from/to range. */
  total_redemptions: number;
  buckets: PromotionUsageBucket[];
  /** Newest first, capped at the backend's row limit (200). */
  redemptions: PromotionUsageRedemption[];
}

/** Query params of the usage report. `from`/`to` are CALENDAR dates
 * (YYYY-MM-DD) interpreted in America/Managua; the backend rejects an
 * inverted or nonsensical range with 400. groupBy defaults (server side) to
 * `promotion.max_uses_period ?? 'day'`. */
export interface PromotionUsageQuery {
  from?: string;
  to?: string;
  groupBy?: PromotionUsagePeriod;
}