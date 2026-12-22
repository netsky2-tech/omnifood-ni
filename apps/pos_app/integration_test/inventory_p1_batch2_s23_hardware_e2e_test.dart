import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/inventory/purchase_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:pos_app/domain/models/audit_log.dart';
import 'package:pos_app/domain/models/sales/sale_time_inventory_snapshot.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/domain/usecases/inventory/frozen_sale_inventory_movement_boundary.dart';
import 'package:pos_app/domain/usecases/inventory/process_sale_inventory_use_case.dart';
import 'package:pos_app/domain/usecases/inventory/reverse_sale_inventory_use_case.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';

/// Real Android Hardware E2E Runner for Batch 2 P1 (P1-5, P1-7)
/// on physical Samsung Galaxy S23 (SM-S918B, R5CWB2LQJDJ).
///
/// Uses 100% REAL on-device Floor SQLite (`AppDatabase`), REAL DAOs, REAL
/// `InventoryRepositoryImpl`, REAL `MovementEngineImpl`, REAL
/// `FrozenSaleInventoryMovementBoundary`, REAL `DgiNumberingServiceImpl`, and
/// REAL `SalesRepositoryImpl` — ZERO business mocks.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _InventoryP1Batch2S23App());
}

class _LocalNoOpAuditRepository implements AuditRepository {
  @override
  Future<AuditLog?> prepareLog(
    String action, {
    String? metadata,
    String? metodoAutorizacion,
    String? usuarioAutorizadorId,
  }) async => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _InventoryP1Batch2S23App extends StatefulWidget {
  const _InventoryP1Batch2S23App();

  @override
  State<_InventoryP1Batch2S23App> createState() =>
      _InventoryP1Batch2S23AppState();
}

class _InventoryP1Batch2S23AppState extends State<_InventoryP1Batch2S23App> {
  final List<String> _logs = [];
  String _status = 'RUNNING';

  @override
  void initState() {
    super.initState();
    _runAll();
  }

  void _log(String msg) {
    debugPrint('[S23_E2E_INV_P1] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  void _assertClose(double actual, double expected, String label) {
    if ((actual - expected).abs() > 0.0001) {
      throw StateError(
        'Assertion failed [$label]: expected $expected, got $actual',
      );
    }
  }

  void _assertTrue(bool condition, String label) {
    if (!condition) {
      throw StateError('Assertion failed [$label]');
    }
  }

  Future<void> _runAll() async {
    int passed = 0;
    const int total = 2;

    final docsDir = await getApplicationDocumentsDirectory();
    final workDir = Directory(
      '${docsDir.path}/s23_e2e_inv_p1_${DateTime.now().millisecondsSinceEpoch}',
    );
    await workDir.create(recursive: true);
    final dbPath = '${workDir.path}/inventory_p1_batch2_s23.db';

    AppDatabase? database;
    try {
      database = await $FloorAppDatabase.databaseBuilder(dbPath).build();

      const userId = 'user-s23-mgr';

      final insumoDao = database.insumoDao;
      final productDao = database.productDao;
      final salesTxDao = database.salesTransactionDao;

      final inventoryRepo = InventoryRepositoryImpl(
        insumoDao: insumoDao,
        recipeDao: database.recipeDao,
        movementDao: database.movementDao,
        movementSyncStateDao: database.movementSyncStateDao,
        supplierDao: database.supplierDao,
        warehouseDao: database.warehouseDao,
        countSessionDao: database.countSessionDao,
        countLineDao: database.countLineDao,
        forensicAlertDao: database.forensicAlertDao,
        uomConversionDao: database.uomConversionDao,
        batchDao: database.batchDao,
        purchaseDao: database.purchaseDao,
        recipeVersionDocumentDao: database.recipeVersionDocumentDao,
        productionOrderDocumentDao: database.productionOrderDocumentDao,
        productionTransactionDao: database.productionTransactionDao,
        dio: Dio(),
        database: database,
      );
      final alertService = AlertServiceImpl(inventoryRepo);
      final movementEngine = MovementEngineImpl(inventoryRepo, alertService);
      final boundary = FrozenSaleInventoryMovementBoundary();
      final numberingService = DgiNumberingServiceImpl(
        database.localConfigDao,
        database.invoiceDao,
      );
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_prefix', value: '001-001-04-'),
      );
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_range_start', value: '1'),
      );
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '1'),
      );

      final salesRepo = SalesRepositoryImpl(
        database: database,
        invoiceDao: database.invoiceDao,
        itemDao: database.invoiceItemDao,
        paymentDao: database.paymentDao,
        transactionDao: salesTxDao,
        numberingService: numberingService,
        movementEngine: movementEngine,
        auditRepository: _LocalNoOpAuditRepository(),
        processInventoryUseCase: ProcessSaleInventoryUseCase(movementEngine),
        reverseInventoryUseCase: ReverseSaleInventoryUseCase(movementEngine),
        inventoryRepository: inventoryRepo,
      );

      // =======================================================================
      // Scenario 1 — P1-7: Mixed ticket (DIRECT + PENDING_RECIPE) isolates
      // deduction, reconciles non-empty ACK, and voids symmetrically.
      // =======================================================================
      const waterInsumoId = 'ins-water-p17';
      const waterProdId = 'prod-water-p17';
      const brownieProdId = 'prod-brownie-p17';
      const invId = 'inv-mixed-p17';
      const directItemId = 'item-water-p17';
      const pendingItemId = 'item-brownie-p17';
      const directCorrId = 'corr-s23-p17-water-0';

      await insumoDao.insertInsumos([
        InsumoEntity(
          id: waterInsumoId,
          name: 'Agua 500ml',
          consumptionUom: 'UND',
          stock: 10,
          averageCost: 12,
          isActive: true,
        ),
      ]);
      await productDao.insertProducts([
        ProductEntity(
          id: waterProdId,
          name: 'Agua 500ml',
          uom: 'UND',
          stock: 10,
          averageCost: 12,
          sellPrice: 25,
          isActive: true,
          productType: 'SIMPLE',
        ),
        ProductEntity(
          id: brownieProdId,
          name: 'Brownie prueba',
          uom: 'UND',
          stock: 0,
          averageCost: 0,
          sellPrice: 70,
          isActive: true,
          productType: 'COMPOUND',
        ),
      ]);

      final boundaryResult = boundary.derive([
        FrozenSaleInventoryMovementLine(
          invoiceItemId: directItemId,
          quantity: 2,
          snapshot: SaleTimeInventorySnapshot(
            classification: SaleInventoryClassification.simple,
            disposition: SaleInventoryDisposition.direct,
            catalogRevision: 'rev-s23-1',
            mappingVersionId: 'map-water-1',
            bindings: [
              SaleTimeInventoryBinding(
                bindingOrdinal: 0,
                insumoId: waterInsumoId,
                quantityPerSaleUnit: 1,
                saleCorrelationId: directCorrId,
              ),
            ],
          ),
        ),
        FrozenSaleInventoryMovementLine(
          invoiceItemId: pendingItemId,
          quantity: 1,
          snapshot: SaleTimeInventorySnapshot(
            classification: SaleInventoryClassification.compound,
            disposition: SaleInventoryDisposition.pendingRecipe,
            reasonCode: 'MISSING_PUBLISHED_RECIPE',
            catalogRevision: 'rev-s23-1',
            bindings: const [],
          ),
        ),
      ]);

      _assertTrue(
        boundaryResult.outcome ==
            LocalSaleMovementOutcome.suppressedInventoryPending,
        'P1-7 boundary outcome is suppressedInventoryPending',
      );
      _assertTrue(
        boundaryResult.movements.length == 1,
        'P1-7 boundary emits 1 movement for DIRECT line',
      );
      _assertClose(
        boundaryResult.movements.single.quantity,
        2,
        'P1-7 DIRECT line quantity = 2',
      );

      final saleTime = DateTime.now();
      final invEntity = InvoiceEntity(
        id: invId,
        number: '001-001-04-00000001',
        createdAt: saleTime.millisecondsSinceEpoch,
        userId: userId,
        subtotal: 120,
        totalTax: 0,
        total: 120,
        isCanceled: false,
        syncStatus: 'pending',
        paymentStatus: 'paid',
        type: 'regular',
        localIssueDate: '2026-12-21',
        inventoryPolicyVersion: 'SALE_TIME_V1',
        inventoryOutcome: 'APPLIED_INVENTORY_PENDING',
      );
      await database.invoiceDao.insertInvoice(invEntity);
      await salesTxDao.insertInvoiceItems([
        InvoiceItemEntity(
          id: directItemId,
          invoiceId: invId,
          productId: waterProdId,
          productName: 'Agua 500ml',
          quantity: 2,
          unitPrice: 25,
          originalTaxRate: 0,
          appliedTaxRate: 0,
          taxAmount: 0,
          total: 50,
          discount: 0,
        ),
        InvoiceItemEntity(
          id: pendingItemId,
          invoiceId: invId,
          productId: brownieProdId,
          productName: 'Brownie prueba',
          quantity: 1,
          unitPrice: 70,
          originalTaxRate: 0,
          appliedTaxRate: 0,
          taxAmount: 0,
          total: 70,
          discount: 0,
        ),
      ]);
      await database.movementDao.insertMovement(
        MovementEntity(
          id: 'mov-water-p17',
          insumoId: waterInsumoId,
          type: 'sale',
          quantity: -2,
          previousStock: 10,
          newStock: 8,
          timestamp: saleTime.toIso8601String(),
          userId: userId,
          unitCostNio: 12,
          sourceDocumentType: 'SALE',
          sourceDocumentId: invId,
          originInvoiceItemId: directItemId,
          saleId: invId,
          saleCorrelationId: directCorrId,
        ),
      );
      await insumoDao.updateStock(waterInsumoId, 8);

      // ACK reconciliation MUST accept the exact non-empty correlation set on mixed ticket.
      await salesRepo.acknowledgeSaleSync(
        invoiceId: invId,
        outcome: 'APPLIED_INVENTORY_PENDING',
        acknowledgedCorrelationIds: const [directCorrId],
      );
      final ackedInvoice = await database.invoiceDao.getInvoiceById(invId);
      _assertTrue(
        ackedInvoice?.syncStatus == 'synced',
        'P1-7 mixed ticket ACK marked synced',
      );

      // Voiding the mixed ticket reverses ONLY the deducted DIRECT movement (+2 -> 10).
      await salesRepo.voidInvoice(invId, 'ERR_SELECTION');
      final waterAfterVoid = await salesTxDao.getInsumoById(waterInsumoId);
      _assertClose(
        waterAfterVoid?.stock ?? -1,
        10,
        'P1-7 void restores water 8 -> 10',
      );
      passed++;
      _log('PASS [1/2] P1-7 mixed ticket + ACK + symmetric void verified');

      // =======================================================================
      // Scenario 2 — P1-5: Two local PurchaseEntity rows share supplier +
      // invoiceNumber for two distinct insumos in real Floor SQLite.
      // =======================================================================
      const coffeeId = 'ins-coffee-p15';
      const sugarId = 'ins-sugar-p15';
      await insumoDao.insertInsumos([
        InsumoEntity(
          id: coffeeId,
          name: 'Café en grano',
          consumptionUom: 'g',
          stock: 0,
          averageCost: 0,
          isActive: true,
        ),
        InsumoEntity(
          id: sugarId,
          name: 'Azúcar blanca',
          consumptionUom: 'g',
          stock: 0,
          averageCost: 0,
          isActive: true,
        ),
      ]);
      await database.purchaseDao.insertPurchase(
        PurchaseEntity(
          id: 'pur-p15-line-1',
          insumoId: coffeeId,
          supplierId: 'sup-p15-qa',
          invoiceNumber: 'FAC-S23-MULTILINE-01',
          timestamp: saleTime.toIso8601String(),
          invoiceDate: '2026-12-21',
          quantity: 500,
          unitCost: 0.5,
          currency: 'NIO',
          bcnRate: 1,
          unitCostNio: 0.5,
          projectedCppNio: 0.5,
        ),
      );
      await database.purchaseDao.insertPurchase(
        PurchaseEntity(
          id: 'pur-p15-line-2',
          insumoId: sugarId,
          supplierId: 'sup-p15-qa',
          invoiceNumber: 'FAC-S23-MULTILINE-01',
          timestamp: saleTime.toIso8601String(),
          invoiceDate: '2026-12-21',
          quantity: 1000,
          unitCost: 0.1,
          currency: 'NIO',
          bcnRate: 1,
          unitCostNio: 0.1,
          projectedCppNio: 0.1,
        ),
      );

      final allPurchases = await database.purchaseDao.findUnsyncedPurchases();
      final sharedInvoiceLines = allPurchases
          .where((p) => p.invoiceNumber == 'FAC-S23-MULTILINE-01')
          .toList();
      _assertTrue(
        sharedInvoiceLines.length == 2,
        'P1-5 Floor SQLite stores 2 lines under same invoiceNumber',
      );
      passed++;
      _log('PASS [2/2] P1-5 multi-line purchases in Floor SQLite verified');

      _log('SUMMARY: $passed/$total PASS');
      if (mounted) {
        setState(() => _status = 'PASS ($passed/$total)');
      }
    } catch (e, st) {
      _log('FAIL: $e\n$st');
      if (mounted) {
        setState(() => _status = 'FAIL: $e');
      }
    } finally {
      await database?.close();
      try {
        await workDir.delete(recursive: true);
      } catch (_) {}
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      home: Scaffold(
        appBar: AppBar(title: const Text('S23 E2E Inventory P1 Batch 2')),
        body: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'STATUS: $_status',
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 12),
              Expanded(
                child: ListView.builder(
                  itemCount: _logs.length,
                  itemBuilder: (_, i) => Text(_logs[i]),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
