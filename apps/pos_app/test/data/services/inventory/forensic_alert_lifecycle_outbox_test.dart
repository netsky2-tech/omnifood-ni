import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_entity.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_lifecycle_outbox_entity.dart';
import 'package:pos_app/data/services/inventory/forensic_alert_lifecycle_outbox.dart';
import 'package:pos_app/domain/security/ohac_outbox_registry.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this._respond);

  final Future<ResponseBody> Function(RequestOptions options) _respond;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      _respond(options);
}

ForensicAlertEntity _alert(String id, String status) => ForensicAlertEntity(
      id: id,
      alertType: 'LARGE_SHRINKAGE',
      severity: 'HIGH',
      message: 'Merma detectada',
      createdAt: '2026-12-18T03:00:00.000Z',
      status: status,
      isSynced: false,
    );

ForensicAlertLifecycleOutboxEntity _outboxEvent({
  required String id,
  required String alertId,
  required int seq,
  required int authSeq,
  String transition = 'acknowledged',
}) =>
    ForensicAlertLifecycleOutboxEntity(
      id: id,
      idempotencyKey: id,
      alertId: alertId,
      requestedTransition: transition,
      normalizedNote: 'Revisado offline',
      posActedAt: '2026-12-18T03:00:00Z',
      localMonotonicSeq: seq,
      operatorUserId: '33333333-3333-4333-8333-333333333333',
      authorizerUserId: '44444444-4444-4444-8444-444444444444',
      sourceAlertVersion: 'local',
      operationDigest: 'sha256:${'a' * 64}',
      assertionId: '55555555-5555-4555-8555-55555555555$seq',
      localAuthorizationSequence: authSeq,
      assertionJson: jsonEncode({'schema': 'ohac.assertion.v1'}),
      createdAt: 1700000000000 + seq,
    );

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  test('atomic transition + outbox write survives database restart', () async {
    final tempDir = await Directory.systemTemp.createTemp('pos_492_restart_');
    final dbPath = '${tempDir.path}/app_database.db';
    try {
      var db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
      final outbox = ForensicAlertLifecycleOutbox(
        dao: db.forensicAlertLifecycleOutboxDao,
        syncDio: Dio(),
      );

      await outbox.applyLocalTransitionAndEnqueue(
        updatedAlert: _alert('alert-1', 'acknowledged'),
        outboxEvent: _outboxEvent(id: 'evt-1', alertId: 'alert-1', seq: 1, authSeq: 10),
      );
      await db.close();

      // Reopen database from disk (simulated restart).
      db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
      final alerts = await db.forensicAlertDao.findAllAlerts();
      expect(alerts, hasLength(1));
      expect(alerts.first.status, 'acknowledged');

      final pending =
          await db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending, hasLength(1));
      expect(pending.first.id, 'evt-1');
      expect(pending.first.localMonotonicSeq, 1);
      await db.close();
    } finally {
      await tempDir.delete(recursive: true);
    }
  });

  test(
      'handles partial batch receipts (applied, accepted_no_effect, retryable backoff, rejected_permanent quarantine) and OHAC registry sequences',
      () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      var now = 1000000;
      final dio = Dio()
        ..httpClientAdapter = _StubAdapter((options) async {
          expect(options.uri.toString(), '/v1/sync/forensic-alerts/lifecycle');
          return ResponseBody.fromString(
            jsonEncode({
              'receipts': [
                {
                  'lifecycleEventId': 'evt-1',
                  'idempotencyKey': 'evt-1',
                  'outcome': 'applied',
                  'reasonCode': null,
                  'projectedStatus': 'acknowledged',
                  'acceptanceSeq': '101',
                },
                {
                  'lifecycleEventId': 'evt-2',
                  'idempotencyKey': 'evt-2',
                  'outcome': 'accepted_no_effect',
                  'reasonCode': 'STALE_TRANSITION_ACCEPTED_NO_EFFECT',
                  'projectedStatus': 'resolved',
                  'acceptanceSeq': '102',
                },
                {
                  'lifecycleEventId': 'evt-3',
                  'idempotencyKey': 'evt-3',
                  'outcome': 'retryable',
                  'reasonCode': 'OHAC_TEMPORARY_UNAVAILABLE',
                  'projectedStatus': null,
                  'acceptanceSeq': null,
                },
                {
                  'lifecycleEventId': 'evt-4',
                  'idempotencyKey': 'evt-4',
                  'outcome': 'rejected_permanent',
                  'reasonCode': 'ALERT_NOT_AVAILABLE',
                  'projectedStatus': null,
                  'acceptanceSeq': null,
                },
              ],
            }),
            201,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        });

      final outbox = ForensicAlertLifecycleOutbox(
        dao: db.forensicAlertLifecycleOutboxDao,
        syncDio: dio,
        nowMs: () => now,
      );
      final registry = OhacOutboxRegistry()..register(outbox);
      expect(registry.isRegistered(outbox.outboxId), isTrue);

      for (var i = 1; i <= 4; i++) {
        await outbox.applyLocalTransitionAndEnqueue(
          updatedAlert: _alert('alert-$i', 'acknowledged'),
          outboxEvent: _outboxEvent(
            id: 'evt-$i',
            alertId: 'alert-$i',
            seq: i,
            authSeq: 20 + i,
          ),
        );
      }

      // Before drain: lowest unconsumed sequence is 21.
      expect(await outbox.lowestUnconsumedAssertionSequence(), 21);

      await outbox.drainPending();

      // evt-1 & evt-2 delivered; evt-3 retryable with backoff; evt-4 quarantined.
      final pending =
          await db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending.map((e) => e.id).toList(), ['evt-3']);
      expect(pending.first.attempts, 1);
      expect(pending.first.nextRetryAt, now + ForensicAlertLifecycleOutbox.baseBackoffMs);
      expect(await outbox.lowestUnconsumedAssertionSequence(), 23);

      // Due pending before backoff expires is empty; after backoff expires, evt-3 is due.
      expect(
        await db.forensicAlertLifecycleOutboxDao.getDuePendingEvents(now + 1000),
        isEmpty,
      );
      expect(
        await db.forensicAlertLifecycleOutboxDao.getDuePendingEvents(
          now + ForensicAlertLifecycleOutbox.baseBackoffMs,
        ),
        hasLength(1),
      );

      final quarantined = await outbox.getQuarantinedEvents();
      expect(quarantined, hasLength(1));
      expect(quarantined.first.id, 'evt-4');
      expect(quarantined.first.lastReasonCode, 'ALERT_NOT_AVAILABLE');
      expect(await outbox.countQuarantined(), 1);
      expect(await outbox.lowestQuarantinedAssertionSequence(), 24);
    } finally {
      await db.close();
    }
  });
}
