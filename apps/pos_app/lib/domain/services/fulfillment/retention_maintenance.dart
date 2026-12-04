import 'dart:developer' as developer;

import 'package:flutter/foundation.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart'
    show FiscalProjectionKeys;
import 'package:pos_app/domain/services/fulfillment/durable_print_service.dart';

/// Operator-facing local storage and unsynced-depth capacity tier (#528 R6).
enum DeviceCapacityLevel { normal, warning, critical }

/// #528 R1+R2+R6: the device's retention/lifecycle trigger and capacity
/// telemetry service.
///
/// [runOnce] is called at boot and every 24h by the app bootstrap: it purges
/// fulfillment records past the configurable window (`fulfillment_retention_days`,
/// default 30 — strictly preserving DGI invoices, invoice items, payments, and
/// inventory movements), runs `VACUUM` when records were purged, and collects
/// the R1 daily lifecycle measurement (table counts, unsynced depths, and
/// SQLite file size). It also exposes [latestSnapshot] as a [ValueListenable]
/// and [measureCapacityOnly] so operator UI surfaces can display storage
/// capacity without triggering a purge.
class RetentionMaintenance {
  static const int defaultDbSizeWarningBytes = 50 * 1024 * 1024;
  static const int defaultDbSizeCriticalBytes = 150 * 1024 * 1024;
  static const int defaultUnsyncedWarningThreshold = 500;
  static const int defaultUnsyncedCriticalThreshold = 2000;

  final AppDatabase _database;
  final DurablePrintService _durablePrintService;
  final int dbSizeWarningBytes;
  final int dbSizeCriticalBytes;
  final int unsyncedWarningThreshold;
  final int unsyncedCriticalThreshold;

  final ValueNotifier<RetentionMaintenanceResult?> _latestSnapshot =
      ValueNotifier<RetentionMaintenanceResult?>(null);

  RetentionMaintenance({
    required AppDatabase database,
    required DurablePrintService durablePrintService,
    this.dbSizeWarningBytes = defaultDbSizeWarningBytes,
    this.dbSizeCriticalBytes = defaultDbSizeCriticalBytes,
    this.unsyncedWarningThreshold = defaultUnsyncedWarningThreshold,
    this.unsyncedCriticalThreshold = defaultUnsyncedCriticalThreshold,
  })  : _database = database,
        _durablePrintService = durablePrintService;

  ValueListenable<RetentionMaintenanceResult?> get latestSnapshot =>
      _latestSnapshot;

  DeviceCapacityLevel get currentCapacityLevel {
    final snapshot = _latestSnapshot.value;
    if (snapshot == null) return DeviceCapacityLevel.normal;
    return snapshot.capacityLevel(
      warningBytes: dbSizeWarningBytes,
      criticalBytes: dbSizeCriticalBytes,
      warningUnsynced: unsyncedWarningThreshold,
      criticalUnsynced: unsyncedCriticalThreshold,
    );
  }

  Future<RetentionMaintenanceResult> runOnce({required DateTime now}) async {
    // Gate: the tenant scope comes from the fiscal projection — absent
    // before the first sync, and without it the purge has no tenant scope
    // (pre-first-sync devices must not touch anything).
    final tenantEntity = await _database.localConfigDao.getConfigByKey(
      FiscalProjectionKeys.tenantId,
    );
    final tenantId = tenantEntity?.value.trim() ?? '';
    if (tenantId.isEmpty) {
      return const RetentionMaintenanceResult.zero();
    }

    final retentionDays = await _readRetentionDays();
    final cutoff = now.subtract(Duration(days: retentionDays));

    final purge = await _durablePrintService.purgeFulfillmentRetention(
      tenantId: tenantId,
      cutoff: cutoff,
    );

    // #528: if records were purged, compact the SQLite file to return allocated pages to disk
    if (purge.purgedFulfillments > 0) {
      try {
        await _database.database.rawQuery('VACUUM');
        developer.log(
          '[RETENTION] vacuum executed after purge',
          name: 'RetentionMaintenance',
        );
      } catch (e) {
        developer.log(
          '[RETENTION] vacuum failed: $e',
          name: 'RetentionMaintenance',
        );
      }
    }

    final result = await _collectSnapshot(
      purgedFulfillments: purge.purgedFulfillments,
      retentionDays: retentionDays,
      measuredAt: now,
    );
    _latestSnapshot.value = result;

    final level = result.capacityLevel(
      warningBytes: dbSizeWarningBytes,
      criticalBytes: dbSizeCriticalBytes,
      warningUnsynced: unsyncedWarningThreshold,
      criticalUnsynced: unsyncedCriticalThreshold,
    );

    developer.log(
      '[RETENTION] purged=${result.purgedFulfillments} '
      'invoices=${result.invoiceCount} auditLogs=${result.auditLogCount} '
      'movements=${result.movementCount} '
      'movementSyncState=${result.movementSyncStateCount} '
      'fulfillmentOutbox=${result.fulfillmentOutboxCount} '
      'unsyncedInvoices=${result.unsyncedInvoiceCount} '
      'unsyncedAuditLogs=${result.unsyncedAuditLogCount} '
      'unsyncedMovements=${result.unsyncedMovementCount} '
      'pendingOutbox=${result.pendingOutboxEventCount} '
      'dbSizeBytes=${result.dbSizeBytes} '
      'capacity=${level.name}',
      name: 'RetentionMaintenance',
    );
    return result;
  }

  /// Collects R1 metrics and updates [latestSnapshot] without running purge or VACUUM.
  Future<RetentionMaintenanceResult> measureCapacityOnly() async {
    final retentionDays = await _readRetentionDays();
    final result = await _collectSnapshot(
      purgedFulfillments: _latestSnapshot.value?.purgedFulfillments ?? 0,
      retentionDays: retentionDays,
      measuredAt: DateTime.now(),
    );
    _latestSnapshot.value = result;
    return result;
  }

  Future<int> _readRetentionDays() async {
    // R2: the window is explicit and configurable (local_configs), never a
    // silent constant baked into the call site.
    final daysEntity = await _database.localConfigDao.getConfigByKey(
      'fulfillment_retention_days',
    );
    return int.tryParse(daysEntity?.value.trim() ?? '') ?? 30;
  }

  Future<RetentionMaintenanceResult> _collectSnapshot({
    required int purgedFulfillments,
    required int retentionDays,
    required DateTime measuredAt,
  }) async {
    final invoiceCount = await _count('invoices');
    final auditLogCount = await _count('audit_logs');
    final movementCount = await _count('inventory_movements');
    final movementSyncStateCount =
        await _count('inventory_movement_sync_state');
    final fulfillmentOutboxCount = await _count('fulfillment_outbox_events');
    final unsyncedAuditLogCount = await _scalarQuery(
      'SELECT COUNT(*) AS c FROM audit_logs WHERE is_synced = 0',
    );
    final unsyncedInvoiceCount = await _scalarQuery(
      "SELECT COUNT(*) AS c FROM invoices WHERE sync_status IS NULL OR LOWER(sync_status) != 'synced'",
    );
    final unsyncedMovementCount = await _scalarQuery('''
      SELECT COUNT(*) AS c
      FROM inventory_movements
      LEFT JOIN inventory_movement_sync_state
        ON inventory_movement_sync_state.movement_id = inventory_movements.id
      WHERE (inventory_movement_sync_state.sync_status IS NULL
          OR inventory_movement_sync_state.sync_status != 'synced')
        AND inventory_movements.delivery_owner = 'GENERIC_INVENTORY'
        AND inventory_movements.delivery_state NOT IN ('QUARANTINED', 'CLOUD_ACKNOWLEDGED')
        AND LOWER(inventory_movements.type) NOT IN ('sale', 'venta', 'purchase', 'purchase_receipt', 'compra')
        AND (inventory_movements.source_document_type IS NULL
          OR inventory_movements.source_document_type NOT IN ('SALE', 'SALE_CANCEL'))
        AND (inventory_movements.reason IS NULL
          OR (inventory_movements.reason NOT LIKE 'COUNT_SESSION:%'
            AND inventory_movements.reason NOT LIKE 'Anulación Factura:%'))
    ''');
    final pendingOutboxEventCount = await _scalarQuery(
      "SELECT COUNT(*) AS c FROM fulfillment_outbox_events WHERE state IS NULL OR LOWER(state) != 'synced'",
    );
    final dbSizeBytes = await _dbSizeBytes();

    return RetentionMaintenanceResult(
      purgedFulfillments: purgedFulfillments,
      invoiceCount: invoiceCount,
      auditLogCount: auditLogCount,
      movementCount: movementCount,
      dbSizeBytes: dbSizeBytes,
      movementSyncStateCount: movementSyncStateCount,
      fulfillmentOutboxCount: fulfillmentOutboxCount,
      unsyncedAuditLogCount: unsyncedAuditLogCount,
      unsyncedInvoiceCount: unsyncedInvoiceCount,
      unsyncedMovementCount: unsyncedMovementCount,
      pendingOutboxEventCount: pendingOutboxEventCount,
      retentionDays: retentionDays,
      measuredAt: measuredAt,
    );
  }

  Future<int> _count(String table) {
    return _scalarQuery('SELECT COUNT(*) AS c FROM $table');
  }

  Future<int> _scalarQuery(String sql) async {
    final rows = await _database.database.rawQuery(sql);
    final value = rows.first['c'];
    if (value == null) return 0;
    return value is int ? value : int.parse(value.toString());
  }

  Future<int> _dbSizeBytes() async {
    final pages = await _database.database.rawQuery('PRAGMA page_count');
    final pageSize = await _database.database.rawQuery('PRAGMA page_size');
    final pageCount = (pages.first['page_count'] as int?) ?? 0;
    final pageSizeBytes = (pageSize.first['page_size'] as int?) ?? 0;
    return pageCount * pageSizeBytes;
  }
}

class RetentionMaintenanceResult {
  final int purgedFulfillments;
  final int invoiceCount;
  final int auditLogCount;
  final int movementCount;
  final int dbSizeBytes;
  final int movementSyncStateCount;
  final int fulfillmentOutboxCount;
  final int unsyncedAuditLogCount;
  final int unsyncedInvoiceCount;
  final int unsyncedMovementCount;
  final int pendingOutboxEventCount;
  final int retentionDays;
  final DateTime? measuredAt;

  const RetentionMaintenanceResult({
    required this.purgedFulfillments,
    required this.invoiceCount,
    required this.auditLogCount,
    required this.movementCount,
    required this.dbSizeBytes,
    this.movementSyncStateCount = 0,
    this.fulfillmentOutboxCount = 0,
    this.unsyncedAuditLogCount = 0,
    this.unsyncedInvoiceCount = 0,
    this.unsyncedMovementCount = 0,
    this.pendingOutboxEventCount = 0,
    this.retentionDays = 30,
    this.measuredAt,
  });

  const RetentionMaintenanceResult.zero()
      : this(
          purgedFulfillments: 0,
          invoiceCount: 0,
          auditLogCount: 0,
          movementCount: 0,
          dbSizeBytes: 0,
        );

  int get totalUnsyncedDepth =>
      unsyncedAuditLogCount +
      unsyncedInvoiceCount +
      unsyncedMovementCount +
      pendingOutboxEventCount;

  double get dbSizeMb => dbSizeBytes / (1024 * 1024);

  DeviceCapacityLevel capacityLevel({
    int warningBytes = RetentionMaintenance.defaultDbSizeWarningBytes,
    int criticalBytes = RetentionMaintenance.defaultDbSizeCriticalBytes,
    int warningUnsynced = RetentionMaintenance.defaultUnsyncedWarningThreshold,
    int criticalUnsynced = RetentionMaintenance.defaultUnsyncedCriticalThreshold,
  }) {
    if (dbSizeBytes >= criticalBytes ||
        totalUnsyncedDepth >= criticalUnsynced) {
      return DeviceCapacityLevel.critical;
    }
    if (dbSizeBytes >= warningBytes || totalUnsyncedDepth >= warningUnsynced) {
      return DeviceCapacityLevel.warning;
    }
    return DeviceCapacityLevel.normal;
  }
}
