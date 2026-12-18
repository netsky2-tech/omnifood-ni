import 'dart:async';
import 'dart:convert';
import 'dart:developer' as developer;

import 'package:dio/dio.dart';

import '../../../domain/security/forensic_alert_lifecycle_contract.dart';
import '../../../domain/security/ohac_outbox_registry.dart';
import '../../daos/inventory/forensic_alert_lifecycle_outbox_dao.dart';
import '../../models/inventory/forensic_alert_entity.dart';
import '../../models/inventory/forensic_alert_lifecycle_outbox_entity.dart';

/// Issue #492 (T3/T6, S7): durable OHAC-backed outbox for forensic-alert
/// lifecycle transitions.
class ForensicAlertLifecycleOutbox
    implements OhacAssertionBearingOutbox, OhacQuarantineReportingOutbox {
  static const String defaultOutboxId = 'forensic_alert_lifecycle';
  static const int maxBatchSize = 50;
  static const int maxBackoffMs = 5 * 60 * 1000;
  static const int baseBackoffMs = 30 * 1000;

  final ForensicAlertLifecycleOutboxDao _dao;
  final Dio _syncDio;
  final int Function() _nowMs;
  StreamSubscription<bool>? _connectivitySubscription;
  bool _draining = false;

  ForensicAlertLifecycleOutbox({
    required ForensicAlertLifecycleOutboxDao dao,
    required Dio syncDio,
    int Function()? nowMs,
  })  : _dao = dao,
        _syncDio = syncDio,
        _nowMs = nowMs ?? (() => DateTime.now().millisecondsSinceEpoch);

  @override
  String get outboxId => defaultOutboxId;

  @override
  Future<int?> lowestUnconsumedAssertionSequence() =>
      _dao.lowestPendingAssertionSequence();

  @override
  Future<int?> lowestQuarantinedAssertionSequence() =>
      _dao.lowestQuarantinedAssertionSequence();

  Future<int> nextLocalMonotonicSeq() async {
    final maxSeq = await _dao.maxLocalMonotonicSeq();
    return (maxSeq ?? 0) + 1;
  }

  Future<List<ForensicAlertLifecycleOutboxEntity>> getQuarantinedEvents() =>
      _dao.getQuarantinedEvents();

  Future<int> countQuarantined() async => (await _dao.countQuarantined()) ?? 0;

  void start({Stream<bool>? connectivityStream}) {
    _connectivitySubscription?.cancel();
    if (connectivityStream != null) {
      _connectivitySubscription = connectivityStream
          .distinct()
          .where((online) => online)
          .listen((_) {
        unawaited(drainSafely('connectivity regained'));
      });
    }
    unawaited(drainSafely('startup'));
  }

  Future<void> stop() async {
    await _connectivitySubscription?.cancel();
    _connectivitySubscription = null;
  }

  Future<void> applyLocalTransitionAndEnqueue({
    required ForensicAlertEntity updatedAlert,
    required ForensicAlertLifecycleOutboxEntity outboxEvent,
  }) async {
    await _dao.applyLocalTransitionAndEnqueue(updatedAlert, outboxEvent);
  }

  Future<void> drainSafely(String trigger) async {
    try {
      await drainPending();
    } catch (e, st) {
      developer.log(
        '[FORENSIC_ALERT_OUTBOX] drain ($trigger) failed: $e',
        name: 'ForensicAlertLifecycleOutbox',
        error: e,
        stackTrace: st,
      );
    }
  }

  Future<void> drainPending() async {
    if (_draining) return;
    _draining = true;
    try {
      final now = _nowMs();
      final due = await _dao.getDuePendingEvents(now);
      if (due.isEmpty) return;

      for (var i = 0; i < due.length; i += maxBatchSize) {
        final batch = due.sublist(
          i,
          i + maxBatchSize > due.length ? due.length : i + maxBatchSize,
        );
        await _sendBatch(batch, now);
      }
    } finally {
      _draining = false;
    }
  }

  Future<void> _sendBatch(
    List<ForensicAlertLifecycleOutboxEntity> batch,
    int now,
  ) async {
    final eventsPayload = <Map<String, dynamic>>[];
    for (final row in batch) {
      eventsPayload.add({
        'operation': {
          'lifecycleEventId': row.id,
          'idempotencyKey': row.idempotencyKey,
          'alertId': row.alertId,
          'requestedTransition': row.requestedTransition,
          'note': row.normalizedNote,
          'posActedAt': row.posActedAt,
          'localMonotonicSeq': row.localMonotonicSeq.toString(),
          'operatorUserId': row.operatorUserId,
          'authorizerUserId': row.authorizerUserId,
          'sourceAlertVersion': row.sourceAlertVersion,
        },
        'assertion': jsonDecode(row.assertionJson) as Map<String, dynamic>,
      });
    }

    try {
      final response = await _syncDio.post<Map<String, dynamic>>(
        // #492 fix (S2/S7): leading-slash path so Dio joins it against
        // baseUrl (e.g. 'https://api.nhilospos.com/api') instead of
        // concatenating a relative path into '/apiv1/...'. Matches every
        // other POS sync call ('/v1/sync/batch', '/v1/sync/inbound/deltas').
        '/v1/sync/forensic-alerts/lifecycle',
        data: <String, dynamic>{'events': eventsPayload},
      );
      final rawReceipts = response.data?['receipts'];
      if (rawReceipts is! List) {
        await _markBatchRetryable(batch, now, 'MALFORMED_RECEIPT_BATCH');
        return;
      }

      final byEventId = <String, Map<String, dynamic>>{};
      for (final item in rawReceipts) {
        if (item is Map<String, dynamic>) {
          final id = item['lifecycleEventId'];
          if (id is String) {
            byEventId[id] = item;
          }
        }
      }

      for (final row in batch) {
        final receipt = byEventId[row.id];
        if (receipt == null) {
          await _markRowRetryable(row, now, 'MISSING_RECEIPT');
          continue;
        }
        final outcome = receipt['outcome'] as String? ?? '';
        final reasonCode = receipt['reasonCode'] as String? ?? '';
        final acceptanceSeq = receipt['acceptanceSeq']?.toString() ?? '';

        if (outcome == 'applied' || outcome == 'accepted_no_effect') {
          await _dao.markDelivered(row.id, outcome, acceptanceSeq, reasonCode);
        } else if (outcome == 'rejected_permanent') {
          await _dao.markQuarantined(
            row.id,
            reasonCode.isEmpty ? 'REJECTED_PERMANENT' : reasonCode,
          );
          developer.log(
            '[FORENSIC_ALERT_OUTBOX] quarantined event ${row.id} '
            '(alert ${row.alertId}): $reasonCode',
            name: 'ForensicAlertLifecycleOutbox',
            level: 900,
          );
        } else {
          await _markRowRetryable(
            row,
            now,
            reasonCode.isEmpty ? 'RETRYABLE' : reasonCode,
          );
        }
      }
    } on DioException catch (error) {
      final status = error.response?.statusCode;
      // #492 fix (S7): only unrecoverable schema rejections (HTTP 400/413/422)
      // quarantine the whole batch. Everything else — 401 after a failed
      // device-token refresh, 403, 404, 408, 429, any 5xx, or a transport
      // failure with no status — is transient and stays pending with bounded
      // backoff.
      if (status == 400 || status == 413 || status == 422) {
        for (final row in batch) {
          await _dao.markQuarantined(row.id, 'HTTP_$status');
        }
      } else {
        await _markBatchRetryable(
          batch,
          now,
          status != null ? 'HTTP_$status' : 'TRANSPORT_UNAVAILABLE',
        );
      }
    }
  }

  Future<void> _markBatchRetryable(
    List<ForensicAlertLifecycleOutboxEntity> batch,
    int now,
    String reasonCode,
  ) async {
    for (final row in batch) {
      await _markRowRetryable(row, now, reasonCode);
    }
  }

  Future<void> _markRowRetryable(
    ForensicAlertLifecycleOutboxEntity row,
    int now,
    String reasonCode,
  ) async {
    final shift = row.attempts.clamp(0, 4);
    final delay = (baseBackoffMs << shift).clamp(baseBackoffMs, maxBackoffMs);
    await _dao.markRetryable(row.id, now + delay, reasonCode);
  }
}

/// Validates a note under the `forensic-alert.lifecycle.v1` rule.
String? validateForensicAlertLifecycleNote(String raw) =>
    normalizeForensicAlertLifecycleNote(raw);
