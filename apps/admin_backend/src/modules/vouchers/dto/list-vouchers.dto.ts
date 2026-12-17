import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { VoucherStatus } from '../entities/voucher.entity';

/**
 * Issue #924 (T6, S26): query params of GET /vouchers — the dashboard's
 * "lista de canjes". Filters combine freely (batch_id AND template_id AND
 * status); pagination follows the repo's limit/offset convention
 * (CustomerQueryDto / ListCashShiftsQueryDto): sane default page, bounded
 * page size, so a dashboard surface never pulls an unbounded result set.
 */
export class ListVouchersQueryDto {
  // Only the vouchers of one issuance batch.
  @IsOptional()
  @IsUUID()
  batch_id?: string;

  // Only the vouchers minted from one template.
  @IsOptional()
  @IsUUID()
  template_id?: string;

  // Lifecycle filter (S7): ACTIVE | RESERVED | REDEEMED | EXPIRED | VOID.
  @IsOptional()
  @IsIn(Object.values(VoucherStatus))
  status?: VoucherStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;
}

/**
 * Issue #924 (T6, S26): query params of GET /vouchers/batches — per-batch
 * metrics, optionally narrowed to one template.
 */
export class VoucherBatchesQueryDto {
  @IsOptional()
  @IsUUID()
  template_id?: string;
}

/**
 * One row of GET /vouchers (S26/S7): the read shape of the issued
 * instrument. The code is the dash-grouped presentation form (D4 — the
 * stored normalized code never leaves the backend); the redemption fields
 * are present (non-null) only once the voucher is REDEEMED.
 */
export class VoucherListItemDto {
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
export class VoucherListResponseDto {
  data: VoucherListItemDto[];

  total: number;
}

/**
 * One row of GET /vouchers/batches (S26/D2): the dashboard's per-batch
 * metrics, computed from the voucher rows of one batch_id. The campaign
 * prefix is DERIVED from the stored codes (it lives inside them, D4):
 * reported when every code of the batch shares one, null when the batch
 * carries no prefix (or the prefix is not derivable).
 */
export class VoucherBatchMetricsDto {
  batch_id: string;

  template_id: string;

  template_name: string;

  issued_count: number;

  redeemed_count: number;

  expired_count: number;

  void_count: number;

  reserved_count: number;

  campaign_prefix: string | null;
}

/**
 * One ledger row of GET /vouchers/:id/transactions (S9/S25): the
 * append-only trail of one lifecycle transition, with its actor
 * (terminal/usuario), the consuming invoice when it has one, and the free
 * metadata (idempotency key, void reason, ...).
 */
export class VoucherTransactionDto {
  id: string;

  type: string;

  actor_type: string;

  actor_id: string | null;

  terminal_id: string | null;

  invoice_id: string | null;

  metadata: Record<string, unknown> | null;

  created_at: string;
}
