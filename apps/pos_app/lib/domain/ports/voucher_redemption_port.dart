/// Issue #924 (T4/S10/D9/D13): the voucher (vale) redemption port of the POS.
///
/// The redemption is ONLINE-AUTHORITATIVE (D9): the backend validates and
/// RESERVES the instrument (`POST /vouchers/redeem`), the POS applies the
/// returned descriptor through its existing discount path as the voucher's
/// OWN invoice origin (D13), and confirms against the committed invoice
/// (`POST /vouchers/confirm`). The POS never mirrors the voucher locally.
///
/// The outcome is a closed tri-state (S10/S22/S23): accepted (real
/// descriptor), rejected (the backend's uniform message, verbatim) and
/// offline (no connectivity / server unreachable — an honest message, never
/// a false success and never a fabricated discount).
library;

enum VoucherValueType {
  percentageDiscount,
  fixedDiscount;

  /// Exact wire literal of the backend template/voucher `value_type` column
  /// (`PERCENTAGE_DISCOUNT` | `FIXED_DISCOUNT`; FREE_ITEM is phase 2, D1).
  static VoucherValueType? fromWire(String? raw) {
    switch (raw) {
      case 'PERCENTAGE_DISCOUNT':
        return VoucherValueType.percentageDiscount;
      case 'FIXED_DISCOUNT':
        return VoucherValueType.fixedDiscount;
      default:
        return null;
    }
  }
}

/// The application descriptor the backend returns for a reserved voucher
/// (S10/S20): what the POS applies and binds to the invoice. `code` is the
/// dash-grouped presentation form (D4); `expiresAt`/`reservedUntil` are the
/// lazily-evaluated validity facts (S17).
class VoucherDescriptor {
  final String voucherId;
  final String code;
  final VoucherValueType valueType;
  final double value;

  /// Cart base below which the vale does not apply (null = no minimum).
  final double? minPurchase;

  /// Optional product/category scopes of the vale (null = whole cart).
  final List<String>? productScope;
  final List<String>? categoryScope;

  final DateTime? expiresAt;
  final DateTime? reservedUntil;

  /// Id of the RESERVED ledger row this reservation produced (D5's
  /// redemption_id); stable across idempotent replays.
  final String? redemptionId;

  const VoucherDescriptor({
    required this.voucherId,
    required this.code,
    required this.valueType,
    required this.value,
    required this.minPurchase,
    required this.productScope,
    required this.categoryScope,
    required this.expiresAt,
    required this.reservedUntil,
    required this.redemptionId,
  });
}

/// Tri-state outcome of a redemption call (S10/S22/S23).
sealed class VoucherRedemptionOutcome {
  const VoucherRedemptionOutcome();
}

/// The backend reserved (redeem) or confirmed (confirm) the instrument; the
/// descriptor is the authority for what the POS applies.
class VoucherRedemptionAccepted extends VoucherRedemptionOutcome {
  final VoucherDescriptor descriptor;

  const VoucherRedemptionAccepted(this.descriptor);
}

/// The backend refused with its (uniform, D8) message; the POS shows it
/// verbatim and applies NOTHING.
class VoucherRedemptionRejected extends VoucherRedemptionOutcome {
  final String message;

  const VoucherRedemptionRejected(this.message);
}

/// No connectivity / server unreachable. The sale continues without the
/// voucher (S23): an honest message, no discount, no reservation claimed.
class VoucherRedemptionOffline extends VoucherRedemptionOutcome {
  final String message;

  const VoucherRedemptionOffline(this.message);
}

/// The transport for the two-step online redemption cycle (D5/D9).
abstract class VoucherRedemptionPort {
  /// `POST /vouchers/redeem {code, idempotency_key, terminal_id?}`.
  /// [idempotencyKey] is a FRESH key per attempt so a retry never replays a
  /// consumed reservation.
  Future<VoucherRedemptionOutcome> redeem(
    String rawCode, {
    required String idempotencyKey,
    String? terminalId,
  });

  /// `POST /vouchers/confirm {voucher_id, invoice_id, terminal_id?, redemption_id?}`.
  /// Idempotent server-side by invoice (the backend accepts the SAME invoice
  /// again and refuses a different one), so a queued retry is always safe.
  Future<VoucherRedemptionOutcome> confirm({
    required String voucherId,
    required String invoiceId,
    String? terminalId,
    String? redemptionId,
  });
}

/// The durable outbox that retries the confirm of a COMMITTED voucher-backed
/// sale after a network failure right after commit (D13). Enqueuing happens
/// only after the invoice committed; a rolled-back sale never enqueues.
abstract class VoucherConfirmQueue {
  /// Enqueues the confirm durably and immediately attempts the send. On a
  /// network failure the queued row is retried by the outbox; on a terminal
  /// rejection (hold elapsed) the row is dispositioned — the sale itself
  /// already committed and the ledger on the backend governs the truth.
  Future<void> enqueueAndSend({
    required String voucherId,
    required String invoiceId,
    String? voucherCode,
    String? redemptionId,
    String? terminalId,
  });
}
