/**
 * Issue #924 (T7): wire shapes of the voucher engine for the owner dashboard.
 * Every interface here mirrors the backend DTOs verbatim
 * (apps/admin_backend/src/modules/vouchers/dto/) — plain typed shapes,
 * timestamps as ISO-8601 strings. Do NOT invent field names: the DTOs are
 * the contract.
 */

// ---------------------------------------------------------------------------
// S6/D1: MVP value types — ONLY these two. FREE_ITEM is phase 2 (D12) and
// the backend CHECK + DTO reject anything else.
// ---------------------------------------------------------------------------
export const VoucherValueType = {
  PERCENTAGE_DISCOUNT: 'PERCENTAGE_DISCOUNT',
  FIXED_DISCOUNT: 'FIXED_DISCOUNT',
} as const;

export type VoucherValueType = (typeof VoucherValueType)[keyof typeof VoucherValueType];

// ---------------------------------------------------------------------------
// D3: MVP usage policy is single_use only (no balance / multi_use, S18).
// ---------------------------------------------------------------------------
export type VoucherUsagePolicy = 'single_use';

// ---------------------------------------------------------------------------
// S7/D5: full lifecycle status machine, including the two-step redemption
// hold (ACTIVE → RESERVED → REDEEMED). EXPIRED is evaluated lazily at
// validation (S17); the list shows the STORED status.
// ---------------------------------------------------------------------------
export const VoucherStatus = {
  ACTIVE: 'ACTIVE',
  RESERVED: 'RESERVED',
  REDEEMED: 'REDEEMED',
  EXPIRED: 'EXPIRED',
  VOID: 'VOID',
} as const;

export type VoucherStatus = (typeof VoucherStatus)[keyof typeof VoucherStatus];

/** S6: the business-configurable template (pure configuration). */
export interface VoucherTemplate {
  id: string;
  tenant_id: string;
  name: string;
  value_type: VoucherValueType;
  /** PERCENTAGE_DISCOUNT: 0 < value <= 100; FIXED_DISCOUNT: value > 0 (C$). */
  value: number;
  /** Compra mínima para canjear. null = sin mínimo. */
  min_purchase: number | null;
  product_scope: string[] | null;
  category_scope: string[] | null;
  /** Ventana absoluta (opcional), ISO strings on the wire. */
  valid_from: string | null;
  valid_until: string | null;
  /** Vigencia relativa en días desde la emisión (> 0). */
  validity_days: number | null;
  usage_policy: VoucherUsagePolicy;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Body of POST /vouchers/templates (create-voucher-template.dto.ts). */
export interface CreateVoucherTemplateDto {
  name: string;
  value_type: VoucherValueType;
  value: number;
  min_purchase?: number | null;
  product_scope?: string[] | null;
  category_scope?: string[] | null;
  valid_from?: string | null;
  valid_until?: string | null;
  validity_days?: number | null;
  usage_policy?: VoucherUsagePolicy;
}

/**
 * Body of PATCH /vouchers/templates/:id. An explicit JSON null on the
 * optional fields CLEARS the column (the service evaluates the effective
 * values: a template left with no validity policy at all is a 400).
 */
export interface UpdateVoucherTemplateDto {
  name?: string;
  value_type?: VoucherValueType;
  value?: number;
  min_purchase?: number | null;
  product_scope?: string[] | null;
  category_scope?: string[] | null;
  valid_from?: string | null;
  valid_until?: string | null;
  validity_days?: number | null;
  usage_policy?: VoucherUsagePolicy;
  /** Desactivación/activación explícita sin pasar por DELETE. */
  is_active?: boolean;
}

/** One emitted instrument of a batch (issue-vouchers.dto.ts). */
export interface IssuedVoucher {
  id: string;
  /** Dash-grouped presentation form (D4, ej. "EVT9-ACDE-FGHJ"). */
  code: string;
  /** Resolved from the template's validity policy at issuance (S8). */
  expires_at: string | null;
}

/** Response of POST /vouchers/issue (S8/S19). */
export interface IssueVouchersResponse {
  batch_id: string;
  template_id: string;
  count: number;
  vouchers: IssuedVoucher[];
}

/** Body of POST /vouchers/issue. quantity is 1..500; prefix [A-Z0-9]{1,8}. */
export interface IssueVouchersDto {
  template_id: string;
  quantity: number;
  prefix?: string;
  terminal_id?: string;
}

/** S26/S7: one row of GET /vouchers (the "lista de canjes"). */
export interface VoucherListItem {
  id: string;
  code: string;
  template_id: string;
  batch_id: string | null;
  status: VoucherStatus;
  expires_at: string | null;
  issued_at: string;
  redeemed_at: string | null;
  redeemed_invoice_id: string | null;
  redeemed_terminal_id: string | null;
}

/** Response of GET /vouchers (repo's `{ data, total }` list convention). */
export interface VoucherListResponse {
  data: VoucherListItem[];
  total: number;
}

/** Query params of GET /vouchers. Filters combine freely. */
export interface VoucherListQuery {
  batch_id?: string;
  template_id?: string;
  status?: VoucherStatus;
  limit?: number;
  offset?: number;
}

/** S26/D2: one row of GET /vouchers/batches (per-batch metrics). */
export interface VoucherBatchMetrics {
  batch_id: string;
  template_id: string;
  template_name: string;
  issued_count: number;
  redeemed_count: number;
  expired_count: number;
  void_count: number;
  reserved_count: number;
  /** Derived from the codes; null when the batch carries no prefix. */
  campaign_prefix: string | null;
}

/** S9/S25: one ledger row of GET /vouchers/:id/transactions. */
export interface VoucherTransaction {
  id: string;
  type: string;
  actor_type: string;
  actor_id: string | null;
  terminal_id: string | null;
  invoice_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

/** Body of POST /vouchers/redeem (T3/D5). */
export interface RedeemVoucherDto {
  code: string;
  idempotency_key: string;
  terminal_id?: string;
}

/** Body of POST /vouchers/confirm (D5). */
export interface ConfirmVoucherDto {
  voucher_id: string;
  invoice_id: string;
  terminal_id?: string;
}

/** Body of POST /vouchers/void/:id (T3). */
export interface VoidVoucherDto {
  reason?: string;
}

/**
 * Application descriptor returned by redeem/confirm/void (S10/S20): the POS
 * applies the value through the existing promotions discount path.
 */
export interface VoucherRedemptionDescriptor {
  voucher_id: string;
  code: string;
  status: VoucherStatus;
  value_type: VoucherValueType;
  value: number;
  min_purchase: number | null;
  product_scope: string[] | null;
  category_scope: string[] | null;
  expires_at: string | null;
  reserved_until: string | null;
  redemption_id?: string;
  redeemed_at?: string | null;
  redeemed_invoice_id?: string | null;
  redeemed_terminal_id?: string | null;
}

// ---------------------------------------------------------------------------
// Inline Spanish copy (D11: no i18n framework, repo convention).
// ---------------------------------------------------------------------------

export const VOUCHER_VALUE_TYPE_LABELS: Record<VoucherValueType, string> = {
  PERCENTAGE_DISCOUNT: 'Descuento porcentaje',
  FIXED_DISCOUNT: 'Descuento fijo',
};

export const VOUCHER_STATUS_LABELS: Record<VoucherStatus, string> = {
  ACTIVE: 'Activo',
  RESERVED: 'Reservado',
  REDEEMED: 'Canjeado',
  EXPIRED: 'Vencido',
  VOID: 'Anulado',
};

export const VOUCHER_TRANSACTION_TYPE_LABELS: Record<string, string> = {
  ISSUED: 'Emitido',
  RESERVED: 'Reservado',
  REDEEMED: 'Canjeado',
  EXPIRED: 'Vencido',
  VOID: 'Anulado',
};
