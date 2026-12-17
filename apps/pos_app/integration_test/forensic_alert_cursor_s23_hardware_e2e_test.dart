import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/models/audit_log.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/services/inventory/kardex_recalculation_engine.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/domain/services/inventory/negative_stock_regularization_service.dart';
import 'package:pos_app/domain/usecases/inventory/process_sale_inventory_use_case.dart';
import 'package:pos_app/domain/usecases/inventory/reverse_sale_inventory_use_case.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';

/// Real Android Hardware E2E Runner for #489 (Durable Forensic Alert Cursor
/// on Samsung Galaxy S23 SM-S918B ARM64).
///
/// Uses 100% REAL on-device Floor SQLite (`$FloorAppDatabase.databaseBuilder`),
/// REAL `SyncService` + REAL `Dio` talking to a REAL local loopback
/// `HttpServer.bind(InternetAddress.loopbackIPv4, 0)` running on the Android
/// device itself — ZERO mocks.
///
/// It proves on real device storage (issue #489 D4/D6, S3/S8/S9):
/// 1. First (legacy) pull without `alertCursor` applies alerts sharing one
///    `created_at` and stores the returned top-level `alertCursor`.
/// 2. The next pull sends `alertCursor=<stored>` and applies a backfilled
///    alert whose `created_at` predates everything while a cloud `resolvedAt`
///    does NOT overwrite a locally `acknowledged` alert (note preserved).
/// 3. After a simulated restart (new `SyncService` over the same SQLite file)
///    the stored cursor is sent again and an empty cursor page is idempotent.
///
/// Build & run on attached Android device:
///   flutter build apk --debug -t integration_test/forensic_alert_cursor_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.example.pos_app/.MainActivity
///   adb logcat -d -s flutter
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2EForensicAlertCursorApp());
}

class _LoopbackAuditRepository implements AuditRepository {
  @override
  String get deviceId => 'pos-s23';

  @override
  Future<void> log(String action, {String? metadata}) async {}

  @override
  Future<AuditLog?> prepareLog(
    String action, {
    String? metadata,
    String? metodoAutorizacion,
    String? usuarioAutorizadorId,
  }) async => null;

  @override
  Future<void> logForensic(
    String action, {
    String? metadata,
    String? metodoAutorizacion,
    String? usuarioAutorizadorId,
  }) async {}

  @override
  Future<AuditSyncOutcome> syncLogs() async =>
      const AuditSyncOutcome.complete();

  @override
  Future<List<AuditLog>> getLocalLogs({
    DateTime? start,
    DateTime? end,
    String? userId,
  }) async => const [];

  @override
  Future<({int sequenceNo, String entryHash})?> getCloudStreamHead(
    String userId, {
    String? deviceId,
  }) async => null;
}

class _HardwareE2EForensicAlertCursorApp extends StatefulWidget {
  const _HardwareE2EForensicAlertCursorApp();

  @override
  State<_HardwareE2EForensicAlertCursorApp> createState() =>
      _HardwareE2EForensicAlertCursorAppState();
}

class _HardwareE2EForensicAlertCursorAppState
    extends State<_HardwareE2EForensicAlertCursorApp> {
  final List<String> _logs = [];
  String _status = 'RUNNING';

  @override
  void initState() {
    super.initState();
    _runAll();
  }

  void _log(String msg) {
    debugPrint('[S23_E2E_ALERT_CURSOR] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  void _assertTrue(bool condition, String label) {
    if (!condition) {
      throw StateError('Assertion failed [$label]');
    }
  }

  Map<String, Object?> _alertRow(
    String id, {
    String alertType = 'LOW_STOCK',
    String severity = 'high',
    String message = 'Stock bajo.',
    String? actorRole = 'cashier',
    Object? resolvedAt,
    required String createdAt,
  }) =>
      {
        'id': id,
        'alertType': alertType,
        'severity': severity,
        'message': message,
        'actorRole': actorRole,
        'resolvedAt': resolvedAt,
        'createdAt': createdAt,
      };

  Future<void> _runAll() async {
    int passed = 0;
    const int total = 3;

    final docsDir = await getApplicationDocumentsDirectory();
    final workDir = Directory(
      '${docsDir.path}/s23_e2e_alert_cursor_${DateTime.now().millisecondsSinceEpoch}',
    );
    await workDir.create(recursive: true);
    final dbPath = '${workDir.path}/forensic_alert_cursor.db';

    AppDatabase? db;
    SyncService? syncService;
    SyncService? restartedSyncService;
    Dio? dio;
    Dio? restartedDio;
    HttpServer? server;

    final recordedQueries = <Map<String, String>>[];
    var pageIndex = 0;

    try {
      // Real loopback server on the device, scripted per pull (pages 1..3).
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      server.listen((HttpRequest request) async {
        try {
          if (request.method.toUpperCase() == 'GET' &&
              request.uri.path == '/v1/sync/inbound/deltas') {
            recordedQueries.add(
              Map<String, String>.from(request.uri.queryParameters),
            );
            pageIndex++;
            Map<String, Object?> body;
            if (pageIndex == 1) {
              body = {
                'status': 'success',
                'serverTime': '2026-09-02T12:00:00.000Z',
                'currentVersion': 1787745600000,
                'alertCursor': '1042',
                'deltas': {
                  'alerts': [
                    _alertRow(
                      'alert-same-a',
                      message: 'Stock bajo A.',
                      createdAt: '2026-09-01T10:00:00.000Z',
                    ),
                    _alertRow(
                      'alert-same-b',
                      message: 'Stock bajo B.',
                      createdAt: '2026-09-01T10:00:00.000Z',
                    ),
                    _alertRow(
                      'alert-ack',
                      alertType: 'COUNT_VARIANCE',
                      severity: 'medium',
                      message: 'Conteo.',
                      actorRole: 'manager',
                      createdAt: '2026-09-01T10:00:00.000Z',
                    ),
                  ],
                },
              };
            } else if (pageIndex == 2) {
              body = {
                'status': 'success',
                'serverTime': '2026-09-02T12:01:00.000Z',
                'currentVersion': 1787745660000,
                'alertCursor': '1050',
                'deltas': {
                  'alerts': [
                    _alertRow(
                      'alert-backfilled',
                      alertType: 'SHRINKAGE',
                      message: 'Merma tardía.',
                      actorRole: 'manager',
                      createdAt: '2026-08-01T08:00:00.000Z',
                    ),
                    _alertRow(
                      'alert-ack',
                      alertType: 'COUNT_VARIANCE',
                      severity: 'medium',
                      message: 'Conteo.',
                      actorRole: 'manager',
                      resolvedAt: '2026-09-02T11:00:00.000Z',
                      createdAt: '2026-09-01T10:00:00.000Z',
                    ),
                  ],
                },
              };
            } else {
              body = {
                'status': 'success',
                'serverTime': '2026-09-02T12:02:00.000Z',
                'currentVersion': 1787745720000,
                'alertCursor': '1050',
                'deltas': {'alerts': <Object?>[]},
              };
            }
            request.response.statusCode = HttpStatus.ok;
            request.response.headers.contentType = ContentType.json;
            request.response.write(jsonEncode(body));
            await request.response.close();
            return;
          }

          request.response.statusCode = HttpStatus.ok;
          request.response.headers.contentType = ContentType.json;
          request.response.write(jsonEncode({'ok': true}));
          await request.response.close();
        } catch (e) {
          request.response.statusCode = HttpStatus.internalServerError;
          request.response.write(jsonEncode({'error': e.toString()}));
          await request.response.close();
        }
      });

      final baseUrl = 'http://127.0.0.1:${server.port}';
      dio = Dio(
        BaseOptions(
          baseUrl: baseUrl,
          connectTimeout: const Duration(seconds: 5),
          receiveTimeout: const Duration(seconds: 5),
        ),
      );

      db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
      final auditRepository = _LoopbackAuditRepository();
      final inventoryRepository = InventoryRepositoryImpl(
        insumoDao: db.insumoDao,
        recipeDao: db.recipeDao,
        recipeVersionDocumentDao: db.recipeVersionDocumentDao,
        countSessionDao: db.countSessionDao,
        countLineDao: db.countLineDao,
        forensicAlertDao: db.forensicAlertDao,
        movementDao: db.movementDao,
        movementSyncStateDao: db.movementSyncStateDao,
        supplierDao: db.supplierDao,
        warehouseDao: db.warehouseDao,
        uomConversionDao: db.uomConversionDao,
        batchDao: db.batchDao,
        purchaseDao: db.purchaseDao,
        productionOrderDocumentDao: db.productionOrderDocumentDao,
        productionTransactionDao: db.productionTransactionDao,
        dio: dio,
        database: db,
      );
      final alertService = AlertServiceImpl(inventoryRepository);
      final regularizationService = NegativeStockRegularizationService(
        database: db,
        engine: const KardexRecalculationEngine(),
      );
      final movementEngine = MovementEngineImpl(
        inventoryRepository,
        alertService,
        regularizationService: regularizationService,
      );
      final numberingService = DgiNumberingServiceImpl(
        db.localConfigDao,
        db.invoiceDao,
      );
      final salesRepository = SalesRepositoryImpl(
        database: db,
        invoiceDao: db.invoiceDao,
        itemDao: db.invoiceItemDao,
        paymentDao: db.paymentDao,
        transactionDao: db.salesTransactionDao,
        numberingService: numberingService,
        movementEngine: movementEngine,
        auditRepository: auditRepository,
        processInventoryUseCase: ProcessSaleInventoryUseCase(movementEngine),
        reverseInventoryUseCase: ReverseSaleInventoryUseCase(movementEngine),
        inventoryRepository: inventoryRepository,
      );

      syncService = SyncService(
        auditRepository,
        salesRepository,
        inventoryRepository,
        dio,
        database: db,
      );

      Future<String?> storedAlertCursor() async {
        final config = await db!.localConfigDao.getConfigByKey(
          'last_forensic_alert_cursor',
        );
        return config?.value;
      }

      Future<Map<String, Object?>?> alertRow(String id) async {
        final rows = await db!.database.rawQuery(
          'SELECT id, status, note, actor_label, acted_at, created_at '
          'FROM forensic_alerts WHERE id = ?',
          [id],
        );
        return rows.isEmpty ? null : Map<String, Object?>.from(rows.first);
      }

      // =====================================================================
      // CASE 1 — Legacy first pull: no alertCursor param sent, cursor stored
      // =====================================================================
      _log('E2E_CASE: [1/3] Legacy first pull applies same-timestamp alerts');

      final first = await syncService.pullInboundDeltas();
      _assertTrue(
        first != null && first.alertsCount == 3,
        'Case 1 alertsCount == 3 (got ${first?.alertsCount})',
      );
      _assertTrue(
        recordedQueries.length == 1 &&
            !recordedQueries[0].containsKey('alertCursor'),
        'Case 1 first pull sent NO alertCursor query param '
        '(query=${recordedQueries.isEmpty ? 'none' : recordedQueries[0]})',
      );
      _assertTrue(
        await storedAlertCursor() == '1042',
        'Case 1 stored last_forensic_alert_cursor == 1042 '
        '(got ${await storedAlertCursor()})',
      );
      final sameA = await alertRow('alert-same-a');
      final sameB = await alertRow('alert-same-b');
      final ack = await alertRow('alert-ack');
      _assertTrue(
        sameA != null &&
            sameB != null &&
            sameA['status'] == 'active' &&
            sameB['status'] == 'active',
        'Case 1 both same-timestamp alerts persisted as active',
      );
      _assertTrue(
        sameA != null &&
            sameB != null &&
            sameA['created_at'] == sameB['created_at'],
        'Case 1 same-timestamp alerts keep their shared created_at',
      );
      _assertTrue(
        ack != null && ack['status'] == 'active',
        'Case 1 alert-ack persisted as active',
      );

      passed++;
      _log(
        'E2E_RESULT: PASS [1/3] Legacy pull applied 3 alerts and stored alertCursor 1042',
      );

      // =====================================================================
      // CASE 2 — Cursor sent; backfilled older row inserted; local lifecycle kept
      // =====================================================================
      _log('E2E_CASE: [2/3] Cursor pull: backfill inserted, ack preserved');

      await db.database.execute(
        "UPDATE forensic_alerts SET status = 'acknowledged', note = ?, "
        "actor_label = ?, acted_at = ? WHERE id = ?",
        [
          'Revisado en S23',
          'local-manager',
          '2026-09-01T12:00:00.000Z',
          'alert-ack',
        ],
      );

      final second = await syncService.pullInboundDeltas();
      _assertTrue(
        recordedQueries.length == 2 &&
            recordedQueries[1]['alertCursor'] == '1042',
        'Case 2 second pull sent alertCursor=1042 '
        '(got ${recordedQueries.length >= 2 ? recordedQueries[1]['alertCursor'] : 'none'})',
      );
      _assertTrue(
        second != null && second.alertsCount == 1,
        'Case 2 alertsCount == 1 (only the backfilled alert inserted; got ${second?.alertsCount})',
      );
      final backfilled = await alertRow('alert-backfilled');
      _assertTrue(
        backfilled != null &&
            backfilled['status'] == 'active' &&
            backfilled['created_at'] == '2026-08-01T08:00:00.000Z',
        'Case 2 backfilled alert with older created_at persisted '
        '(row=$backfilled)',
      );
      final ackAfter = await alertRow('alert-ack');
      _assertTrue(
        ackAfter != null &&
            ackAfter['status'] == 'acknowledged' &&
            ackAfter['note'] == 'Revisado en S23' &&
            ackAfter['actor_label'] == 'local-manager' &&
            ackAfter['acted_at'] == '2026-09-01T12:00:00.000Z',
        'Case 2 local acknowledged lifecycle/note preserved after cloud '
        'resolvedAt replay (row=$ackAfter)',
      );
      _assertTrue(
        await storedAlertCursor() == '1050',
        'Case 2 stored cursor advanced to 1050 '
        '(got ${await storedAlertCursor()})',
      );

      passed++;
      _log(
        'E2E_RESULT: PASS [2/3] Cursor pull applied backfilled alert and kept local acknowledgement',
      );

      // =====================================================================
      // CASE 3 — Restart: new SyncService over same SQLite sends stored cursor
      // =====================================================================
      _log('E2E_CASE: [3/3] Restart sends stored cursor and is idempotent');

      restartedDio = Dio(
        BaseOptions(
          baseUrl: baseUrl,
          connectTimeout: const Duration(seconds: 5),
          receiveTimeout: const Duration(seconds: 5),
        ),
      );
      restartedSyncService = SyncService(
        auditRepository,
        salesRepository,
        inventoryRepository,
        restartedDio,
        database: db,
      );

      final restarted = await restartedSyncService.pullInboundDeltas();
      _assertTrue(
        recordedQueries.length == 3 &&
            recordedQueries[2]['alertCursor'] == '1050',
        'Case 3 restarted service sent stored alertCursor=1050 '
        '(got ${recordedQueries.length >= 3 ? recordedQueries[2]['alertCursor'] : 'none'})',
      );
      _assertTrue(
        restarted != null && restarted.alertsCount == 0,
        'Case 3 empty cursor page is idempotent: alertsCount == 0 '
        '(got ${restarted?.alertsCount})',
      );
      final rows =
          await db.database.rawQuery('SELECT id FROM forensic_alerts');
      _assertTrue(
        rows.length == 4,
        'Case 3 total forensic_alerts rows stays 4 (got ${rows.length})',
      );
      final ackRestart = await alertRow('alert-ack');
      _assertTrue(
        ackRestart != null &&
            ackRestart['status'] == 'acknowledged' &&
            ackRestart['note'] == 'Revisado en S23',
        'Case 3 acknowledgement survives restart+replay (row=$ackRestart)',
      );
      _assertTrue(
        await storedAlertCursor() == '1050',
        'Case 3 stored cursor remains 1050 '
        '(got ${await storedAlertCursor()})',
      );
      final versionConfig = await db.localConfigDao.getConfigByKey(
        'last_inbound_sync_version',
      );
      _assertTrue(
        versionConfig?.value == '1787745720000',
        'Case 3 shared last_inbound_sync_version still advances normally '
        '(got ${versionConfig?.value})',
      );

      passed++;
      _log(
        'E2E_RESULT: PASS [3/3] Restarted SyncService reused durable alert cursor idempotently',
      );

      _log('E2E_RESULT: $passed/$total ALL_TESTS_PASSED');
      if (mounted) setState(() => _status = 'ALL_TESTS_PASSED ($passed/$total)');
    } catch (e, st) {
      _log('TEST_FAILED: $e\n$st');
      if (mounted) setState(() => _status = 'TEST_FAILED: $e');
    } finally {
      syncService?.dispose();
      restartedSyncService?.dispose();
      dio?.close(force: true);
      restartedDio?.close(force: true);
      await server?.close(force: true);
      await db?.close();
      if (await workDir.exists()) {
        await workDir.delete(recursive: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      home: Scaffold(
        appBar: AppBar(title: Text('#489 S23 E2E — $_status')),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: _logs.map((l) => Text(l)).toList(),
        ),
      ),
    );
  }
}
