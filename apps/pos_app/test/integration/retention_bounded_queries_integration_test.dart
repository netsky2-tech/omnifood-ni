import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/core/clock/monotonic_clock.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:pos_app/data/models/audit_log_entity.dart';
import 'package:pos_app/data/models/fulfillment/fulfillment_persistence_entities.dart';
import 'package:pos_app/data/models/inventory/kardex_recalculate_queue_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/models/sales/payment_entity.dart';
import 'package:pos_app/data/repositories/audit_repository_impl.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/repositories/tenant_capability_cache.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart'
    show FiscalProjectionKeys;
import 'package:pos_app/domain/models/inventory/inventory_movement.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/services/fulfillment/durable_print_service.dart';
import 'package:pos_app/domain/services/fulfillment/retention_maintenance.dart';
import 'package:pos_app/domain/services/inventory/kardex_recalculation_engine.dart';
import 'package:pos_app/domain/services/inventory/negative_stock_regularization_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

class _FakePrinterPort implements PrinterPort {
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

class _RecordingLegacyDioAdapter implements HttpClientAdapter {
  final bool failOffline;
  final List<int> batchSizes = <int>[];

  _RecordingLegacyDioAdapter({this.failOffline = false});

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final data = options.data;
    if (data is Map<String, dynamic> && data['logs'] is List) {
      batchSizes.add((data['logs'] as List).length);
    }
    if (failOffline) {
      throw DioException(
        requestOptions: options,
        type: DioExceptionType.connectionError,
        message: 'offline',
      );
    }
    return ResponseBody.fromString('{"ok":true}', 200);
  }
}

/// #528 integration + triangulation tests over real file-backed SQLite:
/// - AC-7: bounded keyset pagination for `audit_logs` sync + full drain.
/// - AC-8 / AC-9: bounded `inventory_movements` paging, date-range reads, point
///   lookups in regularization, and non-starved bounded generic outbox reads.
/// - AC-12: file-backed DGI retention immunity (`invoices`, `invoice_items`,
///   `payments`, `inventory_movements`) across purge + `VACUUM`.
void main() {
  sqfliteFfiInit();
  databaseFactory = databaseFactoryFfi;

  late Directory tempDir;
  late String dbPath;
  late AppDatabase database;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('nhilos_528_int_');
    dbPath = '${tempDir.path}/pos_528.db';
    database = await $FloorAppDatabase
        .databaseBuilder(dbPath)
        .addCallback(inventoryMovementAppendOnlyCallback)
        .build();
  });

  tearDown(() async {
    await database.close();
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  test(
    'AC-7: syncLogs drains 250 unsynced audit_logs in bounded pages (100, 100, 50)',
    () async {
      for (var i = 1; i <= 250; i++) {
        await database.auditDao.insertLog(
          AuditLogEntity(
            action: 'TEST_ACTION_$i',
            userId: 'u-1',
            deviceId: 'pos-1',
            timestamp: DateTime(2026, 10, 1, 12, 0, i % 60).toIso8601String(),
            isSynced: false,
            sequenceNo: i,
            prevHash: 'GENESIS',
            entryHash: 'hash-$i',
            remoteRefUuid: 'uuid-$i',
          ),
        );
      }

      final dio = Dio();
      final adapter = _RecordingLegacyDioAdapter();
      dio.httpClientAdapter = adapter;

      final repo = AuditRepositoryImpl(
        database.auditDao,
        _StubAuthRepository(),
        dio,
        'pos-1',
        capabilityCache: TenantCapabilityCache(
          configDao: database.localConfigDao,
          clock: StopwatchMonotonicClock(),
          bootSessionId: 'boot-528-1',
        ),
        forensicAlertDao: database.forensicAlertDao,
        syncPageSize: 100,
      );

      final outcome = await repo.syncLogs();

      expect(outcome.status, AuditSyncStatus.complete);
      expect(adapter.batchSizes, [100, 100, 50]);
      final remaining = await database.auditDao.findUnsyncedLogs();
      expect(remaining, isEmpty);
    },
  );

  test(
    'AC-7 triangulation: offline failure terminates bounded keyset loop cleanly',
    () async {
      for (var i = 1; i <= 150; i++) {
        await database.auditDao.insertLog(
          AuditLogEntity(
            action: 'OFFLINE_ACTION_$i',
            userId: 'u-1',
            deviceId: 'pos-1',
            timestamp: DateTime(2026, 10, 1, 12, 0).toIso8601String(),
            isSynced: false,
            sequenceNo: i,
            prevHash: 'GENESIS',
            entryHash: 'hash-$i',
            remoteRefUuid: 'uuid-off-$i',
          ),
        );
      }

      final dio = Dio();
      final adapter = _RecordingLegacyDioAdapter(failOffline: true);
      dio.httpClientAdapter = adapter;

      final repo = AuditRepositoryImpl(
        database.auditDao,
        _StubAuthRepository(),
        dio,
        'pos-1',
        capabilityCache: TenantCapabilityCache(
          configDao: database.localConfigDao,
          clock: StopwatchMonotonicClock(),
          bootSessionId: 'boot-528-1',
        ),
        forensicAlertDao: database.forensicAlertDao,
        syncPageSize: 100,
      );

      final outcome = await repo.syncLogs();

      expect(outcome.status, AuditSyncStatus.offline);
      expect(adapter.batchSizes, [100, 50]);
      final remaining = await database.auditDao.findUnsyncedLogs();
      expect(remaining, hasLength(150));
    },
  );

  test(
    'AC-8 + AC-9: bounded movement queries return exact counts and prevent SALE rows from starving generic outbox',
    () async {
      final base = DateTime(2026, 10, 15, 10, 0);
      for (var i = 0; i < 550; i++) {
        await database.movementDao.insertMovement(
          MovementEntity(
            id: 'sale-mov-$i',
            insumoId: 'ins-1',
            type: 'SALE',
            quantity: -1,
            previousStock: 1000.0 - i,
            newStock: 999.0 - i,
            timestamp: base.subtract(Duration(minutes: i)).toIso8601String(),
            sourceDocumentType: 'SALE',
            sourceDocumentId: 'inv-$i',
          ),
        );
      }
      for (var i = 0; i < 50; i++) {
        await database.movementDao.insertMovement(
          MovementEntity(
            id: 'shrink-mov-$i',
            insumoId: 'ins-1',
            type: 'SHRINKAGE',
            quantity: -0.5,
            previousStock: 450.0 - i,
            newStock: 449.5 - i,
            timestamp: base.subtract(Duration(minutes: 600 + i)).toIso8601String(),
            reason: 'Merma real',
          ),
        );
      }

      final repo = InventoryRepositoryImpl(
        insumoDao: database.insumoDao,
        recipeDao: database.recipeDao,
        movementDao: database.movementDao,
        movementSyncStateDao: database.movementSyncStateDao,
        supplierDao: database.supplierDao,
        warehouseDao: database.warehouseDao,
        forensicAlertDao: database.forensicAlertDao,
        uomConversionDao: database.uomConversionDao,
        batchDao: database.batchDao,
        purchaseDao: database.purchaseDao,
        recipeVersionDocumentDao: database.recipeVersionDocumentDao,
        productionOrderDocumentDao: database.productionOrderDocumentDao,
        dio: Dio(),
        database: database,
      );

      final page0 = await repo.getMovementsPage(limit: 200, offset: 0);
      expect(page0, hasLength(200));

      final genericCount = await repo.countUnsyncedGenericOutboxMovements();
      expect(genericCount, 50);

      final genericLimited = await repo.getUnsyncedGenericOutboxMovementsLimited(
        30,
      );
      expect(genericLimited, hasLength(30));
      expect(
        genericLimited.every((m) => m.type == MovementType.shrinkage),
        isTrue,
      );

      final rangeRows = await repo.getMovementsByDateRange(
        from: base.subtract(const Duration(minutes: 10)),
        to: base,
        limit: 500,
      );
      expect(rangeRows, isNotEmpty);
      expect(rangeRows.length, lessThanOrEqualTo(500));

      final single = await repo.getMovementById('shrink-mov-7');
      expect(single, isNotNull);
      expect(single!.id, 'shrink-mov-7');

      // Regularization uses point lookup findMovementById instead of full-table scan
      final regService = NegativeStockRegularizationService(
        database: database,
        engine: KardexRecalculationEngine(),
      );
      await database.kardexRecalculateQueueDao.insertQueueItem(
        KardexRecalculateQueueEntity(
          id: 'q-1',
          insumoId: 'ins-1',
          originMovementId: 'sale-mov-0',
          triggerMovementId: '',
          status: 'PENDING',
          attempts: 0,
          createdAt: base.toIso8601String(),
          updatedAt: base.toIso8601String(),
        ),
      );
      final processed = await regService.processPendingQueueForInsumo(
        insumoId: 'ins-1',
        triggerMovement: MovementEntity(
          id: 'purchase-trigger-1',
          insumoId: 'ins-1',
          type: 'PURCHASE_RECEIPT',
          quantity: 10,
          previousStock: 0,
          newStock: 10,
          unitCostNio: 25,
          timestamp: base.toIso8601String(),
        ),
      );
      expect(processed, hasLength(1));
    },
  );

  test(
    'AC-12 file-backed triangulation: purge + VACUUM preserves 5-year fiscal & kardex rows on disk',
    () async {
      const tenantId = 'tenant-528-file';
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: FiscalProjectionKeys.tenantId,
          value: tenantId,
          description: 'test',
        ),
      );
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: 'fulfillment_retention_days',
          value: '30',
          description: 'test',
        ),
      );
      final fiveYearsAgo = DateTime.now().subtract(const Duration(days: 1825));
      const saleId = 'sale-file-immune-01';
      await database.invoiceDao.insertInvoice(
        InvoiceEntity(
          id: saleId,
          number: '001-001-01-00000001',
          createdAt: fiveYearsAgo.millisecondsSinceEpoch,
          userId: 'u-1',
          subtotal: 100,
          totalTax: 15,
          total: 115,
        ),
      );
      await database.invoiceItemDao.insertItems([
        InvoiceItemEntity(
          id: 'ii-file-1',
          invoiceId: saleId,
          productId: 'p-1',
          productName: 'Producto',
          quantity: 1,
          unitPrice: 100,
          originalTaxRate: 0.15,
          appliedTaxRate: 0.15,
          taxAmount: 15,
          total: 115,
        ),
      ]);
      await database.paymentDao.insertPayments([
        PaymentEntity(
          id: 'pay-file-1',
          invoiceId: saleId,
          method: 'CASH',
          amount: 115,
          currency: 'NIO',
          exchangeRate: 1,
        ),
      ]);
      await database.fulfillmentPersistenceDao.insertFulfillment(
        FulfillmentRecordEntity(
          id: 'ful-file-1',
          tenantId: tenantId,
          saleId: saleId,
          topologySnapshotId: 'snap-1',
          topologyRevision: 1,
          channel: 'PRINT_ONLY',
          routeState: 'PRINTED',
          deliveryState: 'DELIVERED',
          linesPayload: '[]',
        ),
      );
      await database.movementDao.insertMovement(
        MovementEntity(
          id: 'mov-file-1',
          insumoId: 'ins-1',
          type: 'SALE',
          quantity: -1,
          previousStock: 10,
          newStock: 9,
          timestamp: fiveYearsAgo.toIso8601String(),
          sourceDocumentType: 'SALE',
          sourceDocumentId: saleId,
        ),
      );

      final maintenance = RetentionMaintenance(
        database: database,
        durablePrintService: DurablePrintService(
          database: database,
          printerPort: _FakePrinterPort(),
          auditRepository: AuditRepositoryImpl(
            database.auditDao,
            _StubAuthRepository(),
            Dio(),
            'pos-1',
            capabilityCache: TenantCapabilityCache(
          configDao: database.localConfigDao,
          clock: StopwatchMonotonicClock(),
          bootSessionId: 'boot-528-1',
        ),
            forensicAlertDao: database.forensicAlertDao,
          ),
        ),
      );

      final result = await maintenance.runOnce(now: DateTime.now());
      expect(result.purgedFulfillments, 1);
      expect(result.invoiceCount, 1);
      expect(result.movementCount, 1);
      expect(result.dbSizeBytes, greaterThan(0));
      expect(await database.invoiceDao.getInvoiceById(saleId), isNotNull);
      expect(
        await database.invoiceItemDao.getItemsByInvoiceId(saleId),
        hasLength(1),
      );
      expect(
        await database.paymentDao.getPaymentsByInvoiceId(saleId),
        hasLength(1),
      );
      expect(
        await database.movementDao.findMovementById('mov-file-1'),
        isNotNull,
      );
    },
  );
}
