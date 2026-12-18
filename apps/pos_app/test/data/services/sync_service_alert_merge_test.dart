import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_lifecycle_outbox_entity.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:sqflite/sqflite.dart' as sqflite;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #492 (T6/S7 verifier finding): real inbound monotonic merge of
/// forensic-alert lifecycle state inside `SyncService.pullInboundDeltas`,
/// exercised against real in-memory Floor SQLite. No mocks of the merge
/// logic under test — the HTTP adapter stub is the transport boundary.
class StubAuditRepository implements AuditRepository {
  @override
  String get deviceId => 'terminal-492-merge';

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class StubSalesRepository implements SalesRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class StubInventoryRepository implements InventoryRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubHttpClientAdapter implements HttpClientAdapter {
  _StubHttpClientAdapter(this._alerts);

  final List<Map<String, dynamic>> _alerts;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (options.method == 'GET' && options.path.contains('/v1/sync/inbound')) {
      return ResponseBody.fromString(
        jsonEncode({
          'status': 'success',
          'serverTime': '2026-12-18T03:00:00Z',
          'currentVersion': 1787745600000,
          'alertCursor': '1700000000002',
          'deltas': {
            'products': [],
            'catalogValues': [],
            'insumos': [],
            'recipes': [],
            'recipeVersions': [],
            'users': [],
            'alerts': _alerts,
          },
        }),
        200,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );
    }
    return ResponseBody.fromString('{"status":"ok"}', 200);
  }

  @override
  void close({bool force = false}) {}
}

Future<void> _seedLocalAlert(
  AppDatabase db, {
  required String id,
  required String status,
  String? acknowledgedAt,
  String? resolvedAt,
}) async {
  final sqfliteDb = db.database as sqflite.Database;
  await sqfliteDb.insert('forensic_alerts', {
    'id': id,
    'alert_type': 'LARGE_SHRINKAGE',
    'severity': 'HIGH',
    'message': 'Merma detectada',
    'created_at': '2026-12-18T03:00:00.000Z',
    'status': status,
    'is_synced': 0,
    'acknowledged_at': acknowledgedAt,
    'resolved_at': resolvedAt,
  });
}

Future<void> _seedOutboxEvent(
  AppDatabase db, {
  required String id,
  required String alertId,
  required String requestedTransition,
  required String deliveryStatus,
}) async {
  await db.forensicAlertLifecycleOutboxDao.insertOutboxEvent(
    ForensicAlertLifecycleOutboxEntity(
      id: id,
      idempotencyKey: id,
      alertId: alertId,
      requestedTransition: requestedTransition,
      normalizedNote: 'Nota local',
      posActedAt: '2026-12-18T03:00:00Z',
      localMonotonicSeq: 1,
      operatorUserId: '33333333-3333-4333-8333-333333333333',
      authorizerUserId: '44444444-4444-4444-8444-444444444444',
      sourceAlertVersion: 'local',
      operationDigest: 'sha256:${'a' * 64}',
      assertionId: '55555555-5555-4555-8555-555555555551',
      localAuthorizationSequence: 10,
      assertionJson: jsonEncode({'schema': 'ohac.assertion.v1'}),
      deliveryStatus: deliveryStatus,
      createdAt: 1700000000000,
    ),
  );
}

Future<String> _localStatus(AppDatabase db, String id) async {
  final rows = await (db.database as sqflite.Database)
      .rawQuery('SELECT status FROM forensic_alerts WHERE id = ?', [id]);
  return rows.single['status'] as String;
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  test(
      'cloud acknowledged never regresses a local resolved alert (monotonic merge)',
      () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      await _seedLocalAlert(
        db,
        id: 'alert-local-resolved',
        status: 'resolved',
        resolvedAt: '2026-12-18T05:00:00Z',
      );

      final dio = Dio(BaseOptions(baseUrl: 'https://cloud.omnifood.ni'))
        ..httpClientAdapter = _StubHttpClientAdapter([
          {
            'id': 'alert-local-resolved',
            'alertType': 'LARGE_SHRINKAGE',
            'severity': 'HIGH',
            'message': 'Merma detectada',
            'createdAt': '2026-12-18T03:00:00Z',
            'status': 'acknowledged',
            'acknowledgedAt': '2026-12-18T04:00:00Z',
            'actorRole': 'MANAGER',
          },
        ]);
      final syncService = SyncService(
        StubAuditRepository(),
        StubSalesRepository(),
        StubInventoryRepository(),
        dio,
        database: db,
      );

      final result = await syncService.pullInboundDeltas();
      expect(result, isNotNull);
      expect(await _localStatus(db, 'alert-local-resolved'), 'resolved');
    } finally {
      await db.close();
    }
  });

  test('cloud resolved advances a local acknowledged alert', () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      await _seedLocalAlert(
        db,
        id: 'alert-local-acked',
        status: 'acknowledged',
        acknowledgedAt: '2026-12-18T04:00:00Z',
      );

      final dio = Dio(BaseOptions(baseUrl: 'https://cloud.omnifood.ni'))
        ..httpClientAdapter = _StubHttpClientAdapter([
          {
            'id': 'alert-local-acked',
            'alertType': 'LARGE_SHRINKAGE',
            'severity': 'HIGH',
            'message': 'Merma detectada',
            'createdAt': '2026-12-18T03:00:00Z',
            'status': 'resolved',
            'resolvedAt': '2026-12-18T06:00:00Z',
            'actorRole': 'OWNER',
          },
        ]);
      final syncService = SyncService(
        StubAuditRepository(),
        StubSalesRepository(),
        StubInventoryRepository(),
        dio,
        database: db,
      );

      await syncService.pullInboundDeltas();
      expect(await _localStatus(db, 'alert-local-acked'), 'resolved');
    } finally {
      await db.close();
    }
  });

  test('cloud older state does not overwrite a newer local lifecycle fact',
      () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      await _seedLocalAlert(
        db,
        id: 'alert-local-newest',
        status: 'resolved',
        resolvedAt: '2026-12-18T05:00:00Z',
      );

      final dio = Dio(BaseOptions(baseUrl: 'https://cloud.omnifood.ni'))
        ..httpClientAdapter = _StubHttpClientAdapter([
          {
            'id': 'alert-local-newest',
            'alertType': 'LARGE_SHRINKAGE',
            'severity': 'HIGH',
            'message': 'Merma detectada',
            'createdAt': '2026-12-18T03:00:00Z',
            'status': 'active',
          },
        ]);
      final syncService = SyncService(
        StubAuditRepository(),
        StubSalesRepository(),
        StubInventoryRepository(),
        dio,
        database: db,
      );

      await syncService.pullInboundDeltas();
      expect(await _localStatus(db, 'alert-local-newest'), 'resolved');
    } finally {
      await db.close();
    }
  });

  test(
      'a pending local outbox event at equal rank blocks the inbound downgrade',
      () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      // Local fact: the operator acknowledged offline (alert row still
      // 'active', the pending outbox event carries the acknowledged rank).
      await _seedLocalAlert(
        db,
        id: 'alert-local-pending',
        status: 'active',
      );
      await _seedOutboxEvent(
        db,
        id: 'evt-pending-1',
        alertId: 'alert-local-pending',
        requestedTransition: 'acknowledged',
        deliveryStatus: 'pending',
      );

      final dio = Dio(BaseOptions(baseUrl: 'https://cloud.omnifood.ni'))
        ..httpClientAdapter = _StubHttpClientAdapter([
          {
            'id': 'alert-local-pending',
            'alertType': 'LARGE_SHRINKAGE',
            'severity': 'HIGH',
            'message': 'Merma detectada',
            'createdAt': '2026-12-18T03:00:00Z',
            'status': 'acknowledged',
            'acknowledgedAt': '2026-12-18T04:00:00Z',
            'actorRole': 'MANAGER',
          },
        ]);
      final syncService = SyncService(
        StubAuditRepository(),
        StubSalesRepository(),
        StubInventoryRepository(),
        dio,
        database: db,
      );

      await syncService.pullInboundDeltas();
      // The cloud acknowledgement must not overwrite the newer local
      // pending fact (rank 1 blocked by the local rank-1 outbox event).
      expect(await _localStatus(db, 'alert-local-pending'), 'active');
    } finally {
      await db.close();
    }
  });

  test(
      'a delivered local outbox event at higher rank blocks the inbound downgrade',
      () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      // Local fact: a delivered resolve already left the terminal; a cloud
      // replay of the older acknowledged/active state must not downgrade it.
      await _seedLocalAlert(
        db,
        id: 'alert-local-delivered',
        status: 'resolved',
        resolvedAt: '2026-12-18T05:00:00Z',
      );
      await _seedOutboxEvent(
        db,
        id: 'evt-delivered-1',
        alertId: 'alert-local-delivered',
        requestedTransition: 'resolved',
        deliveryStatus: 'delivered',
      );

      final dio = Dio(BaseOptions(baseUrl: 'https://cloud.omnifood.ni'))
        ..httpClientAdapter = _StubHttpClientAdapter([
          {
            'id': 'alert-local-delivered',
            'alertType': 'LARGE_SHRINKAGE',
            'severity': 'HIGH',
            'message': 'Merma detectada',
            'createdAt': '2026-12-18T03:00:00Z',
            'status': 'acknowledged',
            'acknowledgedAt': '2026-12-18T04:00:00Z',
            'actorRole': 'MANAGER',
          },
        ]);
      final syncService = SyncService(
        StubAuditRepository(),
        StubSalesRepository(),
        StubInventoryRepository(),
        dio,
        database: db,
      );

      await syncService.pullInboundDeltas();
      expect(await _localStatus(db, 'alert-local-delivered'), 'resolved');
    } finally {
      await db.close();
    }
  });

  test(
      'cloud resolved overwrites a local active alert with no higher local fact',
      () async {
    final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    try {
      await _seedLocalAlert(
        db,
        id: 'alert-local-active',
        status: 'active',
      );

      final dio = Dio(BaseOptions(baseUrl: 'https://cloud.omnifood.ni'))
        ..httpClientAdapter = _StubHttpClientAdapter([
          {
            'id': 'alert-local-active',
            'alertType': 'LARGE_SHRINKAGE',
            'severity': 'HIGH',
            'message': 'Merma detectada',
            'createdAt': '2026-12-18T03:00:00Z',
            'status': 'resolved',
            'resolvedAt': '2026-12-18T06:00:00Z',
            'actorRole': 'OWNER',
          },
        ]);
      final syncService = SyncService(
        StubAuditRepository(),
        StubSalesRepository(),
        StubInventoryRepository(),
        dio,
        database: db,
      );

      await syncService.pullInboundDeltas();
      expect(await _localStatus(db, 'alert-local-active'), 'resolved');
    } finally {
      await db.close();
    }
  });
}
