import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { VoucherStatus } from '../entities/voucher.entity';
import { VoucherValueType } from '../entities/voucher-template.entity';

/**
 * Issue #924 (T3, S10/D5): request body of POST /vouchers/redeem. The code
 * is bearer-typed (dashes/spaces, any case) and the service normalizes it
 * to its stored form before lookup (D4). The idempotency key makes the
 * reservation replayable: the SAME key for the SAME voucher returns the
 * SAME reservation result — no second transition, no second ledger row.
 */
export class RedeemVoucherDto {
  // Bearer-typed code (presentation form accepted: dashes/spaces and any
  // case are normalized before lookup, D4).
  @IsString()
  @IsNotEmpty()
  code: string;

  // Idempotency key supplied by the POS (e.g. `${saleDraftId}`). Replay of
  // the same key for the same voucher is a no-op returning the original
  // reservation.
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  idempotency_key: string;

  // Optional terminal attribution for the RESERVED ledger row (S9: actor =
  // terminal/usuario).
  @IsOptional()
  @IsString()
  @MaxLength(100)
  terminal_id?: string;

  // Optional id of the RESERVED ledger row (D5/D14). When provided, confirm
  // refuses to steal another cashier's live hold and validates that a late
  // confirm from ACTIVE belongs to this reservation.
  @IsOptional()
  @IsUUID()
  redemption_id?: string;
}

/**
 * Issue #924 (T3, D5): request body of POST /vouchers/confirm. The POS
 * confirms the reservation when the invoice commits; the voucher then
 * carries redeemed_at / redeemed_invoice_id / redeemed_terminal_id.
 */
export class ConfirmVoucherDto {
  @IsUUID()
  voucher_id: string;

  // The DGI invoice that consumed the vale. Confirming the SAME invoice
  // again is idempotent success; a different invoice is a rejection.
  @IsUUID()
  invoice_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  terminal_id?: string;

  // Optional id of the RESERVED ledger row (D5/D14). When provided, confirm
  // refuses to steal another cashier's live hold and validates that a late
  // confirm from ACTIVE belongs to this reservation.
  @IsOptional()
  @IsUUID()
  redemption_id?: string;
}

/** Request body of POST /vouchers/void/:id (issue #924, T3/S25). */
export class VoidVoucherDto {
  // Free-form reason recorded in the VOID ledger row's metadata.
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/**
 * Application descriptor returned by redeem/confirm/void (S10/S20): the
 * POS applies the value through the existing promotions discount path —
 * the DGI invoice itself never changes (S13/S24). The code is the
 * dash-grouped presentation form (D4); `expires_at`/`reserved_until` are
 * ISO strings or null.
 */
export class VoucherRedemptionDescriptorDto {
  voucher_id: string;

  // Presentation form ("ABCD-EFGH-JK"); the stored code stays normalized.
  code: string;

  status: VoucherStatus;

  value_type: VoucherValueType;

  value: number;

  min_purchase: number | null;

  product_scope: string[] | null;

  category_scope: string[] | null;

  expires_at: string | null;

  // Live until the hold elapses or the voucher leaves RESERVED.
  reserved_until: string | null;

  // Id of the RESERVED ledger row this reservation produced (D5's
  // redemption_id): stable across idempotent replays.
  redemption_id?: string;

  // Present once the voucher is REDEEMED (confirm response).
  redeemed_at?: string | null;
  redeemed_invoice_id?: string | null;
  redeemed_terminal_id?: string | null;
}
