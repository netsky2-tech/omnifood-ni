import 'dart:async';
import 'dart:developer' as developer;
import 'package:uuid/uuid.dart';

import '../../daos/sales/voucher_confirm_outbox_dao.dart';
import '../../models/sales/voucher_confirm_outbox_entity.dart';
import '../../network/dio_voucher_redemption_port.dart';
import '../../../domain/ports/voucher_redemption_port.dart';

/// Issue #924 (T4/D13): the durable outbox of voucher confirms.
///
/// Contract:
/// - [enqueueAndSend] inserts ONE row per committed invoice (unique index:
///   a retried commit can never queue the same confirm twice) and
///   immediately attempts `POST /vouchers/confirm`. A network failure right
///   after commit leaves the row pending.
/// - [drainPending] retries every pending row (the confirm is idempotent
///   server-side by invoice). ACCEPTED deletes the row. REJECTED is terminal
///   too but the row is KEPT as sync_status='rejected' (attempts + 1, never
///   drained again) for operator reconciliation — the sale already committed
///   and the backend ledger governs the truth (issue #1180, D14). OFFLINE
///   increments attempts and keeps it queued.
/// - Drains trigger: immediately after each enqueue, when connectivity is
///   regained and once at startup — so a confirm dropped by a red right
///   after the commit is retried without user action (offline-first).
class VoucherConfirmOutbox implements VoucherConfirmQueue {
  final VoucherConfirmOutboxDao _dao;
  final VoucherRedemptionPort _port;
  final String Function() _terminalId;
  final String Function() _uuid;
  final int Function() _now;
  StreamSubscription<bool>? _connectivitySubscription;

  VoucherConfirmOutbox({
    required VoucherConfirmOutboxDao dao,
    required VoucherRedemptionPort port,
    String Function()? terminalIdResolver,
    String Function()? uuidGen,
    int Function()? nowGen,
  })  : _dao = dao,
        _port = port,
        _terminalId = terminalIdResolver ?? (() => 'TERM-01'),
        _uuid = uuidGen ?? (() => const Uuid().v4()),
        _now = nowGen ?? (() => DateTime.now().millisecondsSinceEpoch);

  /// Subscribes the outbox to the advisory connectivity monitor (M10): every
  /// transition back online drains the queue. Also drains once immediately
  /// (covers confirms pending from a previous session).
  void start({Stream<bool>? connectivityStream}) {
    _connectivitySubscription?.cancel();
    if (connectivityStream != null) {
      _connectivitySubscription = connectivityStream
          .distinct()
          .where((online) => online)
          .listen((_) {
        unawaited(_drainSafely('connectivity regained'));
      });
    }
    unawaited(_drainSafely('startup'));
  }

  Future<void> stop() async {
    await _connectivitySubscription?.cancel();
    _connectivitySubscription = null;
  }

  @override
  Future<void> enqueueAndSend({
    required String voucherId,
    required String invoiceId,
    String? voucherCode,
    String? redemptionId,
    String? terminalId,
  }) async {
    // The unique invoice index makes a duplicate enqueue (a retried commit
    // replay) an INSERT-OR-IGNORE no-op: the confirm stays exactly once.
    await _dao.insertConfirm(
      VoucherConfirmOutboxEntity(
        id: _uuid(),
        voucherId: voucherId,
        voucherCode: voucherCode,
        voucherRedemptionId: redemptionId,
        invoiceId: invoiceId,
        terminalId: terminalId ?? _terminalId(),
        createdAt: _now(),
        syncStatus: 'pending',
        attempts: 0,
      ),
    );
    await _drainSafely('after commit');
  }

  Future<List<VoucherConfirmOutboxEntity>> getRejectedConfirms() =>
      _dao.getRejectedConfirms();

  Future<int> countRejected() async => (await _dao.countRejected()) ?? 0;

  /// Sends every pending confirm. Failures are logged and retried later;
  /// this NEVER throws — the outbox is a background reliability surface,
  /// never a blocker of the sale path (offline-first).
  Future<void> drainPending() async {
    final pending = await _dao.getPendingConfirms();
    for (final row in pending) {
      final outcome = await _port.confirm(
        voucherId: row.voucherId,
        invoiceId: row.invoiceId,
        terminalId: row.terminalId,
        redemptionId: row.voucherRedemptionId,
      );
      switch (outcome) {
        case VoucherRedemptionAccepted():
          await _dao.deleteById(row.id);
          break;
        case VoucherRedemptionRejected(
          :final message,
        ):
          // Terminal conflict / outside grace window (#1180, D14): keep the
          // row with sync_status='rejected' for operator reconciliation
          // instead of silently deleting it, and stop retrying.
          await _dao.markRejected(row.id);
          developer.log(
            '[VOUCHER_OUTBOX] confirm rejected for invoice '
            '${row.invoiceId} (voucher ${row.voucherId}): $message',
            name: 'VoucherConfirmOutbox',
            level: 900,
          );
          break;
        case VoucherRedemptionOffline():
          // Stays pending; the next drain trigger retries it.
          await _dao.incrementAttempts(row.id);
          break;
      }
    }
  }

  Future<void> _drainSafely(String trigger) async {
    try {
      await drainPending();
    } catch (e, st) {
      developer.log(
        '[VOUCHER_OUTBOX] drain ($trigger) failed; rows stay pending: $e',
        name: 'VoucherConfirmOutbox',
        error: e,
        stackTrace: st,
      );
    }
  }
}

