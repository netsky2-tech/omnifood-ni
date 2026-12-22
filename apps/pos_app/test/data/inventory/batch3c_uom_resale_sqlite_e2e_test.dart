import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:pos_app/data/mappers/inventory_mapper.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/inventory/supplier_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/domain/models/inventory/forensic_alert.dart';
import 'package:pos_app/domain/models/inventory/insumo.dart';
import 'package:pos_app/domain/models/inventory/purchase.dart';
import 'package:pos_app/domain/services/alerts/alert_service.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/ui/features/inventory/purchases/purchase_view_model.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _NoOpAlertService implements AlertService {
  @override
  Stream<AlertMessage> get alertStream => const Stream.empty();
  @override
  Stream<List<ForensicAlert>> get sessionAlertsStream => const Stream.empty();
  @override
  List<ForensicAlert> get sessionAlerts => const [];
  @override
  void publishAlert(ForensicAlert alert) {}
  @override
  Future<void> acknowledgeAlert(
    String alertId, {
    required String note,
    required String actorLabel,
  }) async {}
  @override
  Future<void> resolveAlert(
    String alertId, {
    required String note,
    required String actorLabel,
  }) async {}
  @override
  Future<void> hydrateInbox() async {}
  @override
  void notifyLowStock(
    String insumoName,
    double currentStock,
    double parLevel, {
    String? sourceMovementId,
    String? sourceDocumentId,
    String? sourceDocumentType,
  }) {}
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('Batch 3C — POS UoM & Resale Packaging (Real Floor SQLite)', () {
    late AppDatabase db;
    late InventoryRepositoryImpl repo;
    late MovementEngineImpl engine;

    setUp(() async {
      db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
      repo = InventoryRepositoryImpl(
        insumoDao: db.insumoDao,
        recipeDao: db.recipeDao,
        movementDao: db.movementDao,
        movementSyncStateDao: db.movementSyncStateDao,
        supplierDao: db.supplierDao,
        warehouseDao: db.warehouseDao,
        countSessionDao: db.countSessionDao,
        countLineDao: db.countLineDao,
        forensicAlertDao: db.forensicAlertDao,
        uomConversionDao: db.uomConversionDao,
        batchDao: db.batchDao,
        purchaseDao: db.purchaseDao,
        recipeVersionDocumentDao: db.recipeVersionDocumentDao,
        productionOrderDocumentDao: db.productionOrderDocumentDao,
        productionTransactionDao: db.productionTransactionDao,
        dio: Dio(),
        database: db,
      );
      engine = MovementEngineImpl(repo, _NoOpAlertService());
    });

    tearDown(() async {
      await db.close();
    });

    test('migration95_96 adds purchase_uom and conversion_factor preserving rows', () async {
      final rawDb = await databaseFactoryFfi.openDatabase(
        inMemoryDatabasePath,
        options: OpenDatabaseOptions(version: 95, singleInstance: false),
      );
      await rawDb.execute('''
        CREATE TABLE insumos (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          consumption_uom TEXT NOT NULL,
          warehouse_id TEXT,
          is_perishable INTEGER NOT NULL DEFAULT 0,
          stock REAL NOT NULL DEFAULT 0.0,
          average_cost REAL NOT NULL DEFAULT 0.0,
          par_level REAL,
          stock_min REAL,
          stock_max REAL,
          is_active INTEGER NOT NULL DEFAULT 1,
          negative_stock_policy TEXT NOT NULL DEFAULT 'RESTRICT',
          lot_available_stock REAL,
          is_batch_managed INTEGER NOT NULL DEFAULT 0
        )
      ''');
      await rawDb.insert('insumos', {
        'id': 'legacy-1',
        'name': 'Agua 500ml',
        'consumption_uom': 'UND',
        'stock': 12.0,
        'average_cost': 10.0,
      });

      await migration95_96.migrate(rawDb);
      final cols = await rawDb.rawQuery('PRAGMA table_info(insumos)');
      final colNames = cols.map((r) => r['name'] as String).toSet();
      expect(colNames, contains('purchase_uom'));
      expect(colNames, contains('conversion_factor'));

      final rows = await rawDb.query('insumos', where: 'id = ?', whereArgs: ['legacy-1']);
      expect(rows.length, 1);
      expect(rows.first['name'], 'Agua 500ml');
      expect(rows.first['stock'], 12.0);
      expect(rows.first['purchase_uom'], isNull);
      expect(rows.first['conversion_factor'], 1.0);

      await rawDb.close();
    });

    test('persists resale packaging, friendly 454, and density conversion through mapper', () async {
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'coca-id',
          name: 'Coca-Cola 355ml',
          consumptionUom: 'unidad',
          purchaseUom: 'caja',
          conversionFactor: 24.0,
          stock: 0,
          averageCost: 0,
        ),
        InsumoEntity(
          id: 'harina-id',
          name: 'Harina',
          consumptionUom: 'g',
          purchaseUom: 'lb',
          conversionFactor: 454.0,
          stock: 0,
          averageCost: 0,
        ),
        InsumoEntity(
          id: 'miel-id',
          name: 'Miel',
          consumptionUom: 'ml',
          purchaseUom: 'lb',
          conversionFactor: 320.0,
          stock: 0,
          averageCost: 0,
        ),
      ]);

      final coca = await repo.getInsumoById('coca-id');
      final harina = await repo.getInsumoById('harina-id');
      final miel = await repo.getInsumoById('miel-id');

      expect(coca?.purchaseUom, 'caja');
      expect(coca?.conversionFactor, 24.0);
      expect(harina?.purchaseUom, 'lb');
      expect(harina?.conversionFactor, 454.0);
      expect(miel?.purchaseUom, 'lb');
      expect(miel?.conversionFactor, 320.0);

      // Roundtrip via mapper preserves both fields
      final roundtrip = InventoryMapper.toInsumoDomain(
        InventoryMapper.toInsumoEntity(coca!),
      );
      expect(roundtrip.purchaseUom, 'caja');
      expect(roundtrip.conversionFactor, 24.0);
    });

    test('PurchaseViewModel defaults to cloud caja (24 unidad) and records base stock + cloud payload parity', () async {
      const cocaId = '11111111-1111-4111-8111-111111111199';
      const supplierId = '22222222-2222-4222-8222-222222222299';
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: cocaId,
          name: 'Coca-Cola 355ml',
          consumptionUom: 'unidad',
          purchaseUom: 'caja',
          conversionFactor: 24.0,
          stock: 0,
          averageCost: 0,
        ),
      ]);
      await db.supplierDao.insertSuppliers([
        SupplierEntity(id: supplierId, name: 'Distribuidora QA'),
      ]);

      final vm = PurchaseViewModel(repo, engine);
      await vm.loadInitialData(insumoId: cocaId);

      expect(vm.conversions.length, 2);
      expect(vm.conversions[0].unitName, 'caja (24 unidad)');
      expect(vm.conversions[0].factor, 24.0);
      expect(vm.conversions[1].unitName, 'unidad');
      expect(vm.conversions[1].factor, 1.0);

      await vm.recordPurchase(
        insumoId: cocaId,
        supplierId: supplierId,
        invoiceNumber: 'FAC-3C-001',
        uomConversionId: vm.conversions[0].id,
        quantity: 2,
        unitCost: 360.0,
        invoiceDate: DateTime(2026, 12, 22),
        currency: 'NIO',
      );

      final updated = await db.insumoDao.findInsumoById(cocaId);
      expect(updated?.stock, 48.0);
      expect(updated?.averageCost, 15.0);
      expect(updated?.purchaseUom, 'caja');
      expect(updated?.conversionFactor, 24.0);

      // Cloud parity: backend multiplies input.quantity * conversionFactor
      final queued = await repo.getUnsyncedPurchases();
      expect(queued.length, 1);
      final normalized = normalizePurchaseForCloudPayload(
        queued.first,
        conversionFactor: 24.0,
      );
      expect(normalized.quantity, 2.0);
      expect(normalized.unitCost, 360.0);

      // Base-unit purchase (24 unidades @ C$15.00) also normalizes to 1 caja @ C$360.00
      final basePurchase = Purchase(
        id: 'p-base',
        insumoId: cocaId,
        supplierId: supplierId,
        invoiceNumber: 'FAC-3C-002',
        quantity: 24.0,
        unitCost: 15.0,
        timestamp: DateTime(2026, 12, 22),
        invoiceDate: DateTime(2026, 12, 22),
        currency: 'NIO',
        bcnRate: 1.0,
        unitCostNio: 15.0,
      );
      final normalizedBase = normalizePurchaseForCloudPayload(
        basePurchase,
        conversionFactor: 24.0,
      );
      expect(normalizedBase.quantity, 1.0);
      expect(normalizedBase.unitCost, 360.0);
    });

    test('SalesTransactionDao sale and void preserve purchase_uom and conversion_factor', () async {
      const cocaId = '33333333-3333-4333-8333-333333333399';
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: cocaId,
          name: 'Coca-Cola 355ml',
          consumptionUom: 'unidad',
          purchaseUom: 'caja',
          conversionFactor: 24.0,
          stock: 48.0,
          averageCost: 15.0,
        ),
      ]);

      final invoice = InvoiceEntity(
        id: 'inv-3c-1',
        number: 'FAC-3C-SALE',
        createdAt: DateTime.parse('2026-12-22T16:00:00.000Z').millisecondsSinceEpoch,
        userId: 'cashier-1',
        subtotal: 30.0,
        totalTax: 0,
        total: 30.0,
      );
      final saleMov = MovementEntity(
        id: 'mov-3c-sale',
        insumoId: cocaId,
        type: 'sale',
        quantity: -2.0,
        previousStock: 48.0,
        newStock: 46.0,
        timestamp: '2026-12-22T16:00:00.000Z',
        sourceDocumentType: 'SALE',
        sourceDocumentId: 'inv-3c-1',
        saleId: 'inv-3c-1',
      );
      await db.salesTransactionDao.executeSaleTransaction(
        invoice,
        const [],
        const [],
        const [],
        [saleMov],
        null,
        false,
      );

      final afterSale = await db.insumoDao.findInsumoById(cocaId);
      expect(afterSale?.stock, 46.0);
      expect(afterSale?.purchaseUom, 'caja');
      expect(afterSale?.conversionFactor, 24.0);

      final cancelMov = MovementEntity(
        id: 'mov-3c-cancel',
        insumoId: cocaId,
        type: 'sale_cancel',
        quantity: 2.0,
        previousStock: 46.0,
        newStock: 48.0,
        timestamp: '2026-12-22T16:05:00.000Z',
        sourceDocumentType: 'SALE_CANCEL',
        sourceDocumentId: 'inv-3c-1',
        saleId: 'inv-3c-1',
      );
      await db.salesTransactionDao.executeVoidTransaction(
        [cancelMov],
        InvoiceEntity(
          id: invoice.id,
          number: invoice.number,
          createdAt: invoice.createdAt,
          userId: invoice.userId,
          subtotal: invoice.subtotal,
          totalTax: invoice.totalTax,
          total: invoice.total,
          isCanceled: true,
        ),
        null,
        false,
        const [],
        null,
      );

      final afterVoid = await db.insumoDao.findInsumoById(cocaId);
      expect(afterVoid?.stock, 48.0);
      expect(afterVoid?.purchaseUom, 'caja');
      expect(afterVoid?.conversionFactor, 24.0);
    });

    test('buildDefaultConversionsForInsumo handles same-unit default cleanly', () {
      const simple = Insumo(
        id: 's1',
        name: 'Sal',
        consumptionUom: 'g',
        purchaseUom: 'g',
        conversionFactor: 1.0,
        stock: 100,
        averageCost: 0.1,
      );
      final convs = buildDefaultConversionsForInsumo(simple);
      expect(convs.length, 1);
      expect(convs.first.unitName, 'g');
      expect(convs.first.factor, 1.0);
    });
  });
}
