import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/kardex_correction_entity.dart';
import 'package:pos_app/data/services/network_connectivity_service.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/models/audit_log.dart';
import 'package:pos_app/domain/models/inventory/count_session_document.dart';
import 'package:pos_app/domain/models/inventory/forensic_alert.dart';
import 'package:pos_app/domain/models/inventory/inventory_movement.dart';
import 'package:pos_app/domain/models/inventory/production_order_document.dart';
import 'package:pos_app/domain/models/inventory/purchase.dart';
import 'package:pos_app/domain/models/inventory/recipe_version_document.dart';
import 'package:pos_app/domain/models/sync/quarantined_sync_document.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/fulfillment/durable_print_service.dart';
import 'package:pos_app/domain/services/fulfillment/retention_maintenance.dart';
import 'package:pos_app/ui/design_system/nhilos_tokens.dart';
import 'package:pos_app/ui/features/sales/widgets/cloud_sync_status_badge.dart';
import 'package:provider/provider.dart';

class _FakeAuditRepository implements AuditRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();

  @override
  Future<AuditSyncOutcome> syncLogs() async =>
      const AuditSyncOutcome.complete();
}

class _FakeSalesRepository implements SalesRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();

  @override
  Future<List<Map<String, dynamic>>> getUnsyncedAggregates() async => [];
}

class _FakeInventoryRepository implements InventoryRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();

  @override
  Future<List<InventoryMovement>> getUnsyncedMovements() async => [];

  @override
  Future<List<Purchase>> getUnsyncedPurchases() async => [];

  @override
  Future<List<CountSessionDocument>> getUnsyncedCountSessionDocuments() async =>
      [];

  @override
  Future<List<ProductionOrderDocument>> getUnsyncedProductionOrders() async =>
      [];

  @override
  Future<List<RecipeVersionDocument>>
      getUnsyncedRecipeVersionDocuments() async => [];

  @override
  Future<List<ForensicAlert>> getUnsyncedForensicAlerts() async => [];

  @override
  Future<List<KardexCorrectionEntity>> getKardexCorrections() async => [];
}

class _FakeSyncService extends SyncService {
  _FakeSyncService()
      : super(
          _FakeAuditRepository(),
          _FakeSalesRepository(),
          _FakeInventoryRepository(),
          Dio(),
        );

  @override
  CloudSyncStatus get status => CloudSyncStatus.idle;

  @override
  DateTime? get lastSyncTime => DateTime(2026, 12, 2, 10, 0);

  @override
  Future<int> getPendingOutboxCount() async => 0;

  @override
  Future<int> getPendingAuditCount() async => 0;

  @override
  Future<Duration?> getOldestPendingItemAge() async => null;

  @override
  Future<int> getQuarantinedCount() async => 0;

  @override
  Future<List<QuarantinedSyncDocument>> getQuarantinedDocuments() async =>
      const [];
}

class _FakeConnectivityService extends NetworkConnectivityService {
  _FakeConnectivityService() : super(Dio());

  @override
  bool get isOnline => true;
}

class _FakePrinterPort implements PrinterPort {
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

class _StubRetentionMaintenance extends RetentionMaintenance {
  final RetentionMaintenanceResult snapshot;

  _StubRetentionMaintenance({
    required super.database,
    required super.durablePrintService,
    required this.snapshot,
  });

  @override
  Future<RetentionMaintenanceResult> measureCapacityOnly() async => snapshot;
}

void main() {
  late AppDatabase db;

  setUp(() async {
    db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await db.close();
  });

  Widget buildHarness(RetentionMaintenance retention) {
    return MultiProvider(
      providers: [
        Provider<SyncService>.value(value: _FakeSyncService()),
        Provider<NetworkConnectivityService>.value(
          value: _FakeConnectivityService(),
        ),
        Provider<RetentionMaintenance?>.value(value: retention),
      ],
      child: const MaterialApp(
        home: Scaffold(body: Center(child: CloudSyncStatusBadge())),
      ),
    );
  }

  testWidgets(
    'R6: surfaces local DB size in detail dialog under normal capacity without warning banner',
    (tester) async {
      final retention = _StubRetentionMaintenance(
        database: db,
        durablePrintService: DurablePrintService(
          database: db,
          printerPort: _FakePrinterPort(),
          auditRepository: _FakeAuditRepository(),
        ),
        snapshot: const RetentionMaintenanceResult(
          purgedFulfillments: 0,
          invoiceCount: 12,
          auditLogCount: 25,
          movementCount: 30,
          dbSizeBytes: 2 * 1024 * 1024,
          retentionDays: 30,
        ),
      );

      await tester.pumpWidget(buildHarness(retention));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('cloud_sync_status_badge_button')));
      await tester.pumpAndSettle();

      expect(find.text('Base de datos local:'), findsOneWidget);
      expect(find.text('2.00 MB (retención 30d)'), findsOneWidget);
      expect(find.textContaining('Almacenamiento local elevado'), findsNothing);
      expect(find.textContaining('Capacidad local crítica'), findsNothing);
    },
  );

  testWidgets(
    'R6: surfaces storage warning icon and dialog alert when capacity reaches warning threshold',
    (tester) async {
      final retention = _StubRetentionMaintenance(
        database: db,
        durablePrintService: DurablePrintService(
          database: db,
          printerPort: _FakePrinterPort(),
          auditRepository: _FakeAuditRepository(),
        ),
        snapshot: const RetentionMaintenanceResult(
          purgedFulfillments: 0,
          invoiceCount: 500,
          auditLogCount: 600,
          movementCount: 700,
          dbSizeBytes: 60 * 1024 * 1024,
          unsyncedAuditLogCount: 12,
          retentionDays: 30,
        ),
      );

      await tester.pumpWidget(buildHarness(retention));
      await tester.pumpAndSettle();

      final icon = tester.widget<Icon>(find.byIcon(Icons.storage_rounded));
      expect(icon.color, NhilosColors.warning);

      await tester.tap(find.byKey(const Key('cloud_sync_status_badge_button')));
      await tester.pumpAndSettle();

      expect(find.text('60.00 MB (retención 30d)'), findsOneWidget);
      expect(find.textContaining('Almacenamiento local elevado'), findsOneWidget);
    },
  );

  testWidgets(
    'R6: surfaces critical red storage alert when capacity reaches critical threshold',
    (tester) async {
      final retention = _StubRetentionMaintenance(
        database: db,
        durablePrintService: DurablePrintService(
          database: db,
          printerPort: _FakePrinterPort(),
          auditRepository: _FakeAuditRepository(),
        ),
        snapshot: const RetentionMaintenanceResult(
          purgedFulfillments: 0,
          invoiceCount: 5000,
          auditLogCount: 8000,
          movementCount: 9000,
          dbSizeBytes: 160 * 1024 * 1024,
          unsyncedAuditLogCount: 2500,
          retentionDays: 30,
        ),
      );

      await tester.pumpWidget(buildHarness(retention));
      await tester.pumpAndSettle();

      final icon = tester.widget<Icon>(find.byIcon(Icons.storage_rounded));
      expect(icon.color, NhilosColors.danger);

      await tester.tap(find.byKey(const Key('cloud_sync_status_badge_button')));
      await tester.pumpAndSettle();

      expect(find.text('160.00 MB (retención 30d)'), findsOneWidget);
      expect(find.textContaining('Capacidad local crítica'), findsOneWidget);
    },
  );
}
