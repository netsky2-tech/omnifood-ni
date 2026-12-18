import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { VOUCHER_CODE_PREFIX_MAX_LENGTH } from '../services/voucher-codes';

/** Request body of POST /vouchers/issue (issue #924, S8/T2). */
export class IssueVouchersDto {
  // The tenant-scoped template the instruments are minted from. Unknown or
  // foreign templates are a 404 (the service lookup is tenant-bound, never a
  // cross-tenant existence oracle).
  @IsNotEmpty()
  @IsUUID()
  template_id: string;

  // Batch size: 1..500 per request.
  @IsInt()
  @Min(1)
  @Max(500)
  quantity: number;

  // Optional campaign prefix ([A-Z0-9], <= 8 chars, D2/D4). Lowercase or
  // longer values are a 400 from the ValidationPipe.
  @IsOptional()
  @Matches(/^[A-Z0-9]{1,8}$/, {
    message: `prefix must be 1 to ${VOUCHER_CODE_PREFIX_MAX_LENGTH} characters of [A-Z0-9]`,
  })
  prefix?: string;

  // Optional terminal attribution for the ISSUED ledger rows (S9: actor =
  // terminal/usuario).
  @IsOptional()
  @IsString()
  terminal_id?: string;
}

/** One emitted instrument of the batch response (code in presentation form). */
export class IssuedVoucherDto {
  id: string;

  // Dash-grouped presentation form (D4, e.g. "ABCD-EFGH-JK"); the stored
  // code stays normalized (no separators) and never leaves the backend.
  code: string;

  // Resolved from the template's validity policy at issuance (S8).
  expires_at: string | null;
}

/** Response of POST /vouchers/issue. */
export class IssueVouchersResponseDto {
  // One batch id (uuid) shared by every voucher of this call.
  batch_id: string;

  template_id: string;

  count: number;

  vouchers: IssuedVoucherDto[];
}
