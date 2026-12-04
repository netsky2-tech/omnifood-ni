import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:pos_app/data/models/audit_log_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/inventory/movement_sync_state_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/fulfillment/fulfillment_persistence_entities.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/models/sales/payment_entity.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart'
    show FiscalProjectionKeys;
import 'package:pos_app/domain/ports/printer_port.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/services/fulfillment/durable_print_service.dart';
import 'package:pos_app/domain/services/fulfillment/retention_maintenance.dart';

class _FakePrinterPort implements PrinterPort {
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

class _FakeAuditRepository implements AuditRepository {
  @override
  String get deviceId => 'pos-1';

  @override
  Future<void> log(String action, {String? metadata}) async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

/// #528 R1+R2: the retention purge existed but was never invoked (orphan
/// #6 of the "implemented, tested, no production caller" class) and nothing
/// measured the device lifecycle. RetentionMaintenance is the real trigger:
/// boot + periodic, with an explicit configurable window and the R1
/// measurement surfaced in the result for the daily log.
void main() {
  late AppDatabase database;
  late DurablePrintService durablePrintService;
  late RetentionMaintenance maintenance;
  const tenantId = 'tenant-retention-1';

  setUp(() async {
    database = await $FloorAppDatabase
        .inMemoryDatabaseBuilder()
        .addCallback(inventoryMovementAppendOnlyCallback)
        .build();
    durablePrintService = DurablePrintService(
      database: database,
      printerPort: _FakePrinterPort(),
      auditRepository: _FakeAuditRepository(),
    );
    maintenance = RetentionMaintenance(
      database: database,
      durablePrintService: durablePrintService,
    );
  });

  tearDown(() async {
    await database.close();
  });

  Future<void> seedTenantProjection() async {
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: FiscalProjectionKeys.tenantId,
        value: tenantId,
        description: 'test',
      ),
    );
  }

  Future<void> seedInvoiceWithFulfillment({
    required String id,
    required DateTime createdAt,
  }) async {
    await database.invoiceDao.insertInvoice(
      InvoiceEntity(
        id: id,
        number: '001-001-01-${id.substring(id.length - 8)}',
        createdAt: createdAt.millisecondsSinceEpoch,
        userId: 'c-1',
        subtotal: 100,
        totalTax: 15,
        total: 115,
      ),
    );
    await database.fulfillmentPersistenceDao.insertFulfillment(
      FulfillmentRecordEntity(
        id: 'f-$id',
        tenantId: tenantId,
        saleId: id,
        topologySnapshotId: 'snap-1',
        topologyRevision: 1,
        channel: 'PRINT_ONLY',
        routeState: 'PRINTED',
        deliveryState: 'DELIVERED',
        linesPayload: '[]',
      ),
    );
  }

  test(
    'purges fulfillments whose invoice is older than the configured window',
    () async {
      await seedTenantProjection();
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: 'fulfillment_retention_days',
          value: '30',
          description: 'test',
        ),
      );
      await seedInvoiceWithFulfillment(
        id: 'sale-old-1',
        createdAt: DateTime.now().subtract(const Duration(days: 91)),
      );

      final result = await maintenance.runOnce(now: DateTime.now());

      expect(result.purgedFulfillments, 1);
      final remaining = await database.fulfillmentPersistenceDao
          .findAllFulfillments(tenantId);
      expect(remaining, isEmpty);
      // VACUUM execution is exercised safely post-purge without throwing
      expect(result.dbSizeBytes, greaterThanOrEqualTo(0));
    },
  );

  test(
    'keeps fulfillments inside the configured window',
    () async {
      await seedTenantProjection();
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: 'fulfillment_retention_days',
          value: '30',
          description: 'test',
        ),
      );
      await seedInvoiceWithFulfillment(
        id: 'sale-recent-1',
        createdAt: DateTime.now().subtract(const Duration(days: 2)),
      );

      final result = await maintenance.runOnce(now: DateTime.now());

      expect(result.purgedFulfillments, 0);
      final remaining = await database.fulfillmentPersistenceDao
          .findAllFulfillments(tenantId);
      expect(remaining, hasLength(1));
    },
  );

  test(
    'skips everything when the tenant id is not yet projected (pre-first-sync gate)',
    () async {
      // NO tenant projection: the device is not linked yet — the purge has
      // no tenant scope and must not touch anything.
      await seedInvoiceWithFulfillment(
        id: 'sale-ungated-1',
        createdAt: DateTime.now().subtract(const Duration(days: 91)),
      );

      final result = await maintenance.runOnce(now: DateTime.now());

      expect(result.purgedFulfillments, 0);
      // The fulfillment is untouched — still under its own tenant scope.
      final remaining = await database.fulfillmentPersistenceDao
          .findAllFulfillments('tenant-retention-1');
      expect(remaining, hasLength(1));
    },
  );

  test(
    'surfaces the R1 lifecycle measurement (row counts + db size)',
    () async {
      await seedTenantProjection();
      await seedInvoiceWithFulfillment(
        id: 'sale-measured-1',
        createdAt: DateTime.now(),
      );

      final result = await maintenance.runOnce(now: DateTime.now());

      expect(result.invoiceCount, greaterThanOrEqualTo(1));
      expect(result.auditLogCount, greaterThanOrEqualTo(0));
      expect(result.movementCount, greaterThanOrEqualTo(0));
      expect(result.dbSizeBytes, greaterThan(0));
    },
  );

  test(
    'records full R1 telemetry including sync-state, outbox, and unsynced depths and updates latestSnapshot',
    () async {
      await seedTenantProjection();
      final oldDate = DateTime.now().subtract(const Duration(days: 5));
      await seedInvoiceWithFulfillment(id: 'sale-r1-00000001', createdAt: oldDate);

      await database.auditDao.insertLog(
        AuditLogEntity(
          action: 'SALE_COMPLETED',
          userId: 'u-1',
          deviceId: 'pos-1',
          tenantId: tenantId,
          timestamp: oldDate.toIso8601String(),
          isSynced: false,
          sequenceNo: 1,
          prevHash: 'GENESIS',
          entryHash: 'h-1',
          remoteRefUuid: 'ref-r1-1',
        ),
      );
      await database.movementDao.insertMovement(
        MovementEntity(
          id: 'mov-r1-1',
          insumoId: 'ins-1',
          type: 'SHRINKAGE',
          quantity: -1,
          previousStock: 10,
          newStock: 9,
          timestamp: oldDate.toIso8601String(),
        ),
      );
      await database.movementSyncStateDao.upsertSyncState(
        const MovementSyncStateEntity(
          movementId: 'mov-r1-1',
          syncStatus: 'pending',
        ),
      );
      await database.fulfillmentPersistenceDao.insertOutboxEvent(
        OutboxEventEntity(
          eventId: 'evt-r1-1',
          tenantId: tenantId,
          deviceId: 'pos-1',
          sourceSequence: 1,
          aggregateType: 'FULFILLMENT',
          aggregateId: 'f-sale-r1-00000001',
          idempotencyKey: 'idem-r1-1',
          payloadHash: 'hash-r1-1',
          topologyRevision: 1,
          state: 'PENDING',
          attempts: 0,
        ),
      );

      final result = await maintenance.runOnce(now: DateTime.now());

      expect(result.invoiceCount, 1);
      expect(result.auditLogCount, 1);
      expect(result.movementCount, 1);
      expect(result.movementSyncStateCount, 1);
      expect(result.fulfillmentOutboxCount, 1);
      expect(result.unsyncedAuditLogCount, 1);
      expect(result.unsyncedInvoiceCount, 1);
      expect(result.unsyncedMovementCount, 1);
      expect(result.pendingOutboxEventCount, 1);
      expect(result.totalUnsyncedDepth, 4);
      expect(maintenance.latestSnapshot.value, isNotNull);
      expect(maintenance.latestSnapshot.value!.totalUnsyncedDepth, 4);
    },
  );

  test(
    'evaluates DeviceCapacityLevel thresholds (normal, warning, critical)',
    () {
      const normalResult = RetentionMaintenanceResult(
        purgedFulfillments: 0,
        invoiceCount: 10,
        auditLogCount: 10,
        movementCount: 10,
        dbSizeBytes: 1024 * 1024,
        unsyncedAuditLogCount: 5,
      );
      expect(normalResult.capacityLevel(), DeviceCapacityLevel.normal);

      const warningResult = RetentionMaintenanceResult(
        purgedFulfillments: 0,
        invoiceCount: 10,
        auditLogCount: 10,
        movementCount: 10,
        dbSizeBytes: 55 * 1024 * 1024,
      );
      expect(warningResult.capacityLevel(), DeviceCapacityLevel.warning);

      const criticalUnsyncedResult = RetentionMaintenanceResult(
        purgedFulfillments: 0,
        invoiceCount: 10,
        auditLogCount: 10,
        movementCount: 10,
        dbSizeBytes: 1024 * 1024,
        unsyncedAuditLogCount: 2000,
      );
      expect(
        criticalUnsyncedResult.capacityLevel(),
        DeviceCapacityLevel.critical,
      );
    },
  );

  test(
    'AC-12: invoices, invoice_items, payments, and inventory_movements are immune to prune at any age',
    () async {
      await seedTenantProjection();
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(
          key: 'fulfillment_retention_days',
          value: '1',
          description: 'test',
        ),
      );
      final fiveYearsAgo = DateTime.now().subtract(const Duration(days: 1825));
      const saleId = 'sale-immune-00000001';
      await seedInvoiceWithFulfillment(id: saleId, createdAt: fiveYearsAgo);
      await database.invoiceItemDao.insertItems([
        InvoiceItemEntity(
          id: 'item-immune-1',
          invoiceId: saleId,
          productId: 'prod-1',
          productName: 'Cafe',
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
          id: 'pay-immune-1',
          invoiceId: saleId,
          method: 'CASH',
          amount: 115,
          currency: 'NIO',
          exchangeRate: 1,
        ),
      ]);
      await database.movementDao.insertMovement(
        MovementEntity(
          id: 'mov-immune-1',
          insumoId: 'ins-1',
          type: 'SALE',
          quantity: -1,
          previousStock: 10,
          newStock: 9,
          timestamp: fiveYearsAgo.toIso8601String(),
          saleId: saleId,
          sourceDocumentType: 'SALE',
          sourceDocumentId: saleId,
        ),
      );

      final result = await maintenance.runOnce(now: DateTime.now());

      expect(result.purgedFulfillments, 1);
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
        await database.movementDao.findMovementById('mov-immune-1'),
        isNotNull,
      );
    },
  );
}
