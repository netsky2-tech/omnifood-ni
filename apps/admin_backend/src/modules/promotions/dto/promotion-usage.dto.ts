import { IsIn, IsOptional, Matches } from 'class-validator';

/**
 * Issue #1136 (S10, T4) — query params of `GET /promotions/:id/usage`.
 *
 * `from`/`to` are CALENDAR dates (`YYYY-MM-DD`) interpreted in the fiscal
 * timezone (America/Managua): `from` filters from the local midnight of
 * that day and `to` includes the FULL local day. The pipe rejects a wrong
 * shape here; the service additionally rejects a well-formed-looking but
 * nonsensical date (e.g. `2026-02-30`) and `from > to` with 400 BEFORE any
 * transaction opens, so an invalid request never has effects.
 *
 * `groupBy` chooses the bucket size of the redemptions-by-period series.
 * The service default is `promotion.max_uses_period ?? 'day'` (the same
 * window the cap gate uses), NOT a fixed 'day'.
 */
export class PromotionUsageQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'from must be a calendar date in YYYY-MM-DD format',
  })
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'to must be a calendar date in YYYY-MM-DD format',
  })
  to?: string;

  @IsOptional()
  @IsIn(['day', 'month'], {
    message: 'groupBy must be either "day" or "month"',
  })
  groupBy?: 'day' | 'month';
}

/**
 * Response DTOs — plain typed shapes, NEVER the raw ORM entities. Every
 * timestamp travels as an ISO-8601 string and `period_start` as a local
 * (America/Managua) calendar key: `YYYY-MM-DD` for day buckets,
 * `YYYY-MM` for month buckets, so a dashboard can plot them without
 * re-deriving the fiscal timezone client-side.
 */
export class PromotionUsagePromotionDto {
  id: string;
  name: string;
  max_uses: number | null;
  max_uses_period: 'day' | 'month' | null;
  max_uses_window_started_at: string | null;
  used_count: number;
}

/**
 * The EFFECTIVE cap-window start, computed in SQL with the SAME formula
 * the `recordPromotionRedemptions` gate uses:
 * `GREATEST(date_trunc(period, now() AT TIME ZONE 'America/Managua') AT
 * TIME ZONE 'America/Managua', COALESCE(max_uses_window_started_at,
 * '-infinity'))`. `null` when `max_uses_period` is null (accumulated cap:
 * there is no window at all).
 */
export class PromotionUsageWindowDto {
  period: 'day' | 'month';
  started_at: string;
}

export class PromotionUsageConsumptionDto {
  /** NULL when `max_uses_period` is null: there is no window to count in. */
  current_window_redemptions: number | null;
  max_uses: number | null;
  /** NULL when `max_uses` is null (unlimited). */
  remaining: number | null;
  /**
   * Issue #1136 follow-up (S17/D10): both window figures above count only
   * redemptions of NON-canceled invoices, matching the period cap gate in
   * `recordPromotionRedemptions` (a voided sale no longer consumes quota;
   * in accumulated mode the counter is decremented on the void itself).
   */
  used_count: number;
}

export class PromotionUsageBucketDto {
  period_start: string;
  /**
   * Issue #1136 follow-up (S17/D10): each bucket counts only redemptions of
   * NON-canceled invoices (`invoices.is_canceled = false`) — a voided sale
   * is not consumption. The book row itself survives in `redemptions`.
   */
  count: number;
}

export class PromotionUsageRedemptionDto {
  invoice_id: string;
  invoice_number: string;
  /** When the ledger recorded the redemption (promotion_redemptions.created_at). */
  redeemed_at: string;
  source_device_id: string | null;
  source_sequence: number | null;
  /**
   * Issue #1136 follow-up (S17/D10): whether the invoice is VOIDED
   * (`invoices.is_canceled`) at report time. The redemption book stays
   * append-only — a voided sale's row is NEVER removed — but it no longer
   * consumes the cap: this flag is how the audit list says "this row exists
   * and does not count" (see `buckets`/`consumption.current_window_redemptions`).
   */
  invoice_is_canceled: boolean;
}

export class PromotionUsageReportDto {
  promotion: PromotionUsagePromotionDto;
  window: PromotionUsageWindowDto | null;
  consumption: PromotionUsageConsumptionDto;
  /**
   * ALL-TIME count of ledger rows for this promotion (unfiltered by the
   * `from`/`to` range) — the true size of the redemption book behind the
   * (capped) rows returned in `redemptions`.
   */
  total_redemptions: number;
  buckets: PromotionUsageBucketDto[];
  /**
   * The sales that used the promotion, newest first, capped at
   * `PROMOTION_USAGE_MAX_REDEMPTION_ROWS`; the full size stays available in
   * `total_redemptions`. The `invoices` table itself is DGI append-only and
   * is never modified by this endpoint.
   */
  redemptions: PromotionUsageRedemptionDto[];
}
