import 'package:floor/floor.dart';

/// Issue #924 (T4/D13): durable outbox of voucher confirms.
///
/// When a sale with an applied vale commits, the POS enqueues one row per
/// invoice (unique) and immediately attempts `POST /vouchers/confirm`. A
/// network failure right after commit leaves the row pending; the outbox
/// retries it (the confirm is idempotent server-side by invoice), so a
/// dropped connection can never strand a REDEEMED-without-confirm voucher.
/// A rolled-back sale never enqueues — the hold expires by TTL and the
/// voucher returns to ACTIVE.
@Entity(
  tableName: 'voucher_confirm_outbox',
  indices: [
    Index(value: ['invoice_id'], unique: true),
  ],
)
class VoucherConfirmOutboxEntity {
  @primaryKey
  final String id;
  @ColumnInfo(name: 'voucher_id')
  final String voucherId;

  /// Traceability only: the presentation code the sale consumed.
  @ColumnInfo(name: 'voucher_code')
  final String? voucherCode;
  @ColumnInfo(name: 'voucher_redemption_id')
  final String? voucherRedemptionId;

  /// The DGI invoice that consumed the vale — the idempotency anchor of the
  /// confirm on the backend (the SAME invoice re-confirming is a success).
  @ColumnInfo(name: 'invoice_id')
  final String invoiceId;
  @ColumnInfo(name: 'terminal_id')
  final String? terminalId;
  @ColumnInfo(name: 'created_at')
  final int createdAt;
  @ColumnInfo(name: 'sync_status')
  final String syncStatus;
  @ColumnInfo(name: 'attempts')
  final int attempts;

  const VoucherConfirmOutboxEntity({
    required this.id,
    required this.voucherId,
    this.voucherCode,
    this.voucherRedemptionId,
    required this.invoiceId,
    this.terminalId,
    required this.createdAt,
    this.syncStatus = 'pending',
    this.attempts = 0,
  });
}
