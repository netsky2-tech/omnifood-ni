import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_entity.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_lifecycle_outbox_entity.dart';
import 'package:pos_app/data/services/inventory/forensic_alert_lifecycle_outbox.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #492 (T6/S7 verifier findings): real transport-level delivery
/// behavior of `ForensicAlertLifecycleOutbox` against a production-shaped
/// baseUrl. No mocks of the outbox itself — the adapter stub is the HTTP
/// boundary double, exactly like the other sync-domain transport tests.
class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this._respond);

  final Future<ResponseBody> Function(RequestOptions options) _respond;

  final capturedUris = <Uri>[];

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    capturedUris.add(options.uri);
    return _respond(options);
  }
}

class _StubResponseBody {
  _StubResponseBody(this.statusCode, [this.body = '{"receipts":[]}']);

  final int statusCode;
  final String body;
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

  Future<({
    AppDatabase db,
    ForensicAlertLifecycleOutbox outbox,
    _StubAdapter adapter,
  })> buildHarness({
    required int now,
    required _StubResponseBody Function(RequestOptions options) responder,
  }) async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    final adapter = _StubAdapter((options) async {
      final stub = responder(options);
      return ResponseBody.fromString(
        stub.body,
        stub.statusCode,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );
    });
    final dio = Dio(
      BaseOptions(baseUrl: 'https://api.nhilospos.com/api'),
    )..httpClientAdapter = adapter;
    final outbox = ForensicAlertLifecycleOutbox(
      dao: db.forensicAlertLifecycleOutboxDao,
      syncDio: dio,
      nowMs: () => now,
    );
    return (db: db, outbox: outbox, adapter: adapter);
  }

  Future<void> enqueueBatch(
    AppDatabase db,
    ForensicAlertLifecycleOutbox outbox, {
    int count = 2,
  }) async {
    for (var i = 1; i <= count; i++) {
      await outbox.applyLocalTransitionAndEnqueue(
        updatedAlert: _alert('alert-$i', 'acknowledged'),
        outboxEvent: _outboxEvent(
          id: 'evt-$i',
          alertId: 'alert-$i',
          seq: i,
          authSeq: 10 + i,
        ),
      );
    }
  }

  test('posts the leading-slash path joined against the production baseUrl',
      () async {
    final now = 1000000;
    final harness = await buildHarness(
      now: now,
      responder: (_) => _StubResponseBody(201),
    );
    try {
      await enqueueBatch(harness.db, harness.outbox);
      await harness.outbox.drainPending();

      expect(harness.adapter.capturedUris, hasLength(1));
      expect(
        harness.adapter.capturedUris.single.toString(),
        'https://api.nhilospos.com/api/v1/sync/forensic-alerts/lifecycle',
      );

      // A 201 with an empty receipts list is a malformed batch receipt
      // (every event must get one non-disclosing receipt): rows stay
      // pending, nothing is quarantined.
      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending, hasLength(2));
      expect(await harness.outbox.countQuarantined(), 0);
    } finally {
      await harness.db.close();
    }
  });

  test('HTTP 401 (device-token refresh failure) keeps the batch pending',
      () async {
    final now = 1000000;
    final harness = await buildHarness(
      now: now,
      responder: (_) => _StubResponseBody(401, '{"message":"Unauthorized"}'),
    );
    try {
      await enqueueBatch(harness.db, harness.outbox);
      await harness.outbox.drainPending();

      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending.map((e) => e.id), containsAll(['evt-1', 'evt-2']));
      expect(pending, hasLength(2));
      expect(await harness.outbox.countQuarantined(), 0);
      expect(pending.first.lastReasonCode, 'HTTP_401');
    } finally {
      await harness.db.close();
    }
  });

  test('HTTP 500 keeps the batch pending with bounded backoff', () async {
    final now = 1000000;
    final harness = await buildHarness(
      now: now,
      responder: (_) => _StubResponseBody(500, '{"message":"Server error"}'),
    );
    try {
      await enqueueBatch(harness.db, harness.outbox);
      await harness.outbox.drainPending();

      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending, hasLength(2));
      expect(await harness.outbox.countQuarantined(), 0);
      expect(pending.first.lastReasonCode, 'HTTP_500');
      expect(
        pending.first.nextRetryAt,
        now + ForensicAlertLifecycleOutbox.baseBackoffMs,
      );
    } finally {
      await harness.db.close();
    }
  });

  test('HTTP 404 keeps the batch pending instead of quarantining it',
      () async {
    final now = 1000000;
    final harness = await buildHarness(
      now: now,
      responder: (_) => _StubResponseBody(404, '{"message":"Not found"}'),
    );
    try {
      await enqueueBatch(harness.db, harness.outbox);
      await harness.outbox.drainPending();

      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending, hasLength(2));
      expect(await harness.outbox.countQuarantined(), 0);
      expect(pending.first.lastReasonCode, 'HTTP_404');
    } finally {
      await harness.db.close();
    }
  });

  test('HTTP 429 (rate limit) keeps the batch pending', () async {
    final now = 1000000;
    final harness = await buildHarness(
      now: now,
      responder: (_) => _StubResponseBody(429, '{"message":"Too many"}'),
    );
    try {
      await enqueueBatch(harness.db, harness.outbox);
      await harness.outbox.drainPending();

      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending, hasLength(2));
      expect(await harness.outbox.countQuarantined(), 0);
      expect(pending.first.lastReasonCode, 'HTTP_429');
    } finally {
      await harness.db.close();
    }
  });

  test('transport failure with no status keeps the batch pending', () async {
    final now = 1000000;
    final adapter = _StubAdapter((options) async {
      throw DioException(
        requestOptions: options,
        type: DioExceptionType.connectionError,
        error: 'offline',
      );
    });
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      final outbox = ForensicAlertLifecycleOutbox(
        dao: db.forensicAlertLifecycleOutboxDao,
        syncDio: Dio(BaseOptions(baseUrl: 'https://api.nhilospos.com/api'))
          ..httpClientAdapter = adapter,
        nowMs: () => now,
      );
      await enqueueBatch(db, outbox);
      await outbox.drainPending();

      final pending = await db.forensicAlertLifecycleOutboxDao
          .getAllPendingEvents();
      expect(pending, hasLength(2));
      expect(await outbox.countQuarantined(), 0);
      expect(pending.first.lastReasonCode, 'TRANSPORT_UNAVAILABLE');
    } finally {
      await db.close();
    }
  });

  test('HTTP 400 (unrecoverable schema rejection) quarantines the batch',
      () async {
    final now = 1000000;
    final harness = await buildHarness(
      now: now,
      responder: (_) => _StubResponseBody(400, '{"message":"Bad request"}'),
    );
    try {
      await enqueueBatch(harness.db, harness.outbox);
      await harness.outbox.drainPending();

      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending, isEmpty);
      final quarantined = await harness.outbox.getQuarantinedEvents();
      expect(quarantined, hasLength(2));
      for (final row in quarantined) {
        expect(row.lastReasonCode, 'HTTP_400');
      }
    } finally {
      await harness.db.close();
    }
  });

  test('per-record receipts still govern delivered/quarantined/retryable',
      () async {
    final now = 1000000;
    final harness = await buildHarness(now: now, responder: (_) {
      return _StubResponseBody(
        201,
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
      );
    });
    try {
      // Enqueue four events; a rejected_permanent receipt must quarantine
      // only its own row, never the whole batch.
      for (var i = 1; i <= 4; i++) {
        await harness.outbox.applyLocalTransitionAndEnqueue(
          updatedAlert: _alert('alert-$i', 'acknowledged'),
          outboxEvent: _outboxEvent(
            id: 'evt-$i',
            alertId: 'alert-$i',
            seq: i,
            authSeq: 10 + i,
          ),
        );
      }
      await harness.outbox.drainPending();

      final pending =
          await harness.db.forensicAlertLifecycleOutboxDao.getAllPendingEvents();
      expect(pending.map((e) => e.id).toList(), ['evt-3']);
      expect(pending.first.attempts, 1);
      expect(
        pending.first.nextRetryAt,
        now + ForensicAlertLifecycleOutbox.baseBackoffMs,
      );
      expect(pending.first.lastReasonCode, 'OHAC_TEMPORARY_UNAVAILABLE');

      final quarantined = await harness.outbox.getQuarantinedEvents();
      expect(quarantined, hasLength(1));
      expect(quarantined.first.id, 'evt-4');
      expect(quarantined.first.lastReasonCode, 'ALERT_NOT_AVAILABLE');
    } finally {
      await harness.db.close();
    }
  });
}
