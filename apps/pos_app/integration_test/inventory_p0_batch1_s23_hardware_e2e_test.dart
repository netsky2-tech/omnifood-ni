import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/authority_projection_entities.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/movement_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/invoice_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_entity.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'package:pos_app/data/repositories/sales/sales_repository_impl.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:pos_app/domain/models/audit_log.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/audit_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/domain/usecases/inventory/checkout_inventory_preparation_service.dart';
import 'package:pos_app/domain/usecases/inventory/frozen_sale_inventory_movement_boundary.dart';
import 'package:pos_app/domain/usecases/inventory/process_sale_inventory_use_case.dart';
import 'package:pos_app/domain/usecases/inventory/reverse_sale_inventory_use_case.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';

/// Real Android Hardware E2E Runner for Batch 1 P0 (P0-1, P0-3, P0-4)
/// on physical Samsung Galaxy S23 (SM-S918B, R5CWB2LQJDJ).
///
/// Uses 100% REAL on-device Floor SQLite (`AppDatabase`), REAL DAOs, REAL
/// `InventoryRepositoryImpl`, REAL `MovementEngineImpl`, REAL
/// `CheckoutInventoryPreparationService`, REAL
/// `FrozenSaleInventoryMovementBoundary`, REAL `DgiNumberingServiceImpl`, and
/// REAL `SalesRepositoryImpl` — ZERO business mocks.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _InventoryP0Batch1S23App());
}

/// Minimal local audit adapter so the real SalesRepositoryImpl runs offline on
/// device without requiring a live backend auth session.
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

class _InventoryP0Batch1S23App extends StatefulWidget {
  const _InventoryP0Batch1S23App();

  @override
  State<_InventoryP0Batch1S23App> createState() =>
      _InventoryP0Batch1S23AppState();
}

class _InventoryP0Batch1S23AppState extends State<_InventoryP0Batch1S23App> {
  final List<String> _logs = [];
  String _status = 'RUNNING';

  @override
  void initState() {
    super.initState();
    _runAll();
  }

  void _log(String msg) {
    debugPrint('[S23_E2E_INV_P0] $msg');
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
    const int total = 3;

    final docsDir = await getApplicationDocumentsDirectory();
    final workDir = Directory(
      '${docsDir.path}/s23_e2e_inv_p0_${DateTime.now().millisecondsSinceEpoch}',
    );
    await workDir.create(recursive: true);
    final dbPath = '${workDir.path}/inventory_p0_batch1_s23.db';

    AppDatabase? database;
    try {
      database = await $FloorAppDatabase.databaseBuilder(dbPath).build();

      const tenantId = 'tenant-s23-inv-p0';
      const userId = 'user-s23-mgr';

      final authorityDao = database.authorityProjectionDao;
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
      final preparationService = CheckoutInventoryPreparationService(database);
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
      // Scenario 1 — P0-1: grossQuantity / yieldQuantity (200g @ 20% shrink)
      // =======================================================================
      await insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-beef-p01',
          name: 'Carne molida',
          consumptionUom: 'g',
          stock: 1000,
          averageCost: 0.5,
          isActive: true,
        ),
      ]);
      await productDao.insertProducts([
        ProductEntity(
          id: 'prod-burger-p01',
          name: 'Hamburguesa clásica',
          uom: 'UND',
          stock: 0,
          averageCost: 0,
          sellPrice: 220,
          productType: 'COMPOUND',
          isPrepared: true,
          tenantId: tenantId,
        ),
      ]);
      await authorityDao.insertInsumo(
        const AuthorityInsumoEntity(
          tenantId: tenantId,
          id: 'ins-beef-p01',
          name: 'Carne molida',
          uom: 'g',
        ),
      );
      await authorityDao.insertRecipeVersion(
        const AuthorityRecipeVersionEntity(
          tenantId: tenantId,
          id: 'rv-burger-p01',
          productId: 'prod-burger-p01',
          versionNumber: 1,
          isActive: true,
          publicationState: 'PUBLISHED',
          effectiveFrom: '2026-01-01T00:00:00Z',
          yieldQuantity: 1.0,
          technicalShrinkPct: 0.0,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        ),
      );
      await authorityDao.insertComponent(
        const AuthorityRecipeVersionComponentEntity(
          tenantId: tenantId,
          id: 'comp-beef-p01',
          versionId: 'rv-burger-p01',
          ordinal: 0,
          insumoId: 'ins-beef-p01',
          grossQuantity: 200.0,
          technicalShrinkPct: 20.0,
          ingredientType: 'DIRECT',
          componentName: 'Carne molida',
        ),
      );

      final saleTime = DateTime.parse('2026-12-21T18:00:00Z');
      final prep = await preparationService.prepare(
        invoice: Invoice(
          id: 'inv-p01-s23',
          number: '001-001-01-00000001',
          createdAt: saleTime,
          userId: userId,
          subtotal: 220,
          totalTax: 0,
          total: 220,
        ),
        items: const [
          InvoiceItem(
            id: 'line-p01-1',
            invoiceId: 'inv-p01-s23',
            productId: 'prod-burger-p01',
            productName: 'Hamburguesa clásica',
            quantity: 1,
            unitPrice: 220,
            originalTaxRate: 0,
            appliedTaxRate: 0,
            taxAmount: 0,
            total: 220,
          ),
        ],
        offlineUserId: userId,
        tenantId: tenantId,
        terminalId: 'S23-TERM-01',
      );
      final derived = boundary.derive([
        FrozenSaleInventoryMovementLine(
          invoiceItemId: prep.items.first.id,
          quantity: prep.items.first.quantity,
          snapshot: prep.items.first.inventorySnapshot!,
        ),
      ]);
      _assertClose(
        derived.movements.single.quantity,
        200.0,
        'P0-1 grossQuantity deduction (not 160)',
      );
      await salesTxDao.executeSaleTransaction(
        InvoiceEntity(
          id: 'inv-p01-s23',
          number: '001-001-01-00000001',
          createdAt: saleTime.millisecondsSinceEpoch,
          userId: userId,
          subtotal: 220,
          totalTax: 0,
          total: 220,
          isCanceled: false,
          syncStatus: 'pending',
          paymentStatus: 'paid',
          type: 'regular',
          localIssueDate: '2026-12-21',
          inventoryPolicyVersion: 'SALE_TIME_V1',
          inventoryOutcome: 'APPLIED',
        ),
        [
          InvoiceItemEntity(
            id: 'line-p01-1',
            invoiceId: 'inv-p01-s23',
            productId: 'prod-burger-p01',
            productName: 'Hamburguesa clásica',
            quantity: 1,
            unitPrice: 220,
            originalTaxRate: 0,
            appliedTaxRate: 0,
            taxAmount: 0,
            total: 220,
            discount: 0,
          ),
        ],
        const [],
        const [],
        [
          MovementEntity(
            id: 'mov-p01-beef',
            insumoId: 'ins-beef-p01',
            type: 'sale',
            quantity: -derived.movements.single.quantity,
            previousStock: 1000,
            newStock: 800,
            timestamp: saleTime.toIso8601String(),
            userId: userId,
            sourceDocumentType: 'SALE',
            sourceDocumentId: 'inv-p01-s23',
            originInvoiceItemId: 'line-p01-1',
            saleId: 'inv-p01-s23',
          ),
        ],
        null,
        false,
      );
      final beefAfter = await salesTxDao.getInsumoById('ins-beef-p01');
      _assertClose(beefAfter!.stock, 800.0, 'P0-1 SQLite beef stock after sale');
      passed++;
      _log('PASS [1/3] P0-1 grossQuantity=200 shrink=20% deducted 200.0 -> stock=800.0');

      // =======================================================================
      // Scenario 2 — P0-3: CPP guards against stock + qty == 0 and stock < 0
      // =======================================================================
      await insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-cpp-zero',
          name: 'Leche neg-to-zero',
          consumptionUom: 'ml',
          stock: -5,
          averageCost: 100,
          isActive: true,
        ),
        InsumoEntity(
          id: 'ins-cpp-pos',
          name: 'Cafe neg-to-pos',
          consumptionUom: 'g',
          stock: -10,
          averageCost: 100,
          isActive: true,
        ),
      ]);
      await movementEngine.recordPurchase('ins-cpp-zero', 5, 60);
      await movementEngine.recordPurchase('ins-cpp-pos', 12, 60);

      final zeroAfter = await salesTxDao.getInsumoById('ins-cpp-zero');
      final posAfter = await salesTxDao.getInsumoById('ins-cpp-pos');
      _assertClose(zeroAfter!.stock, 0.0, 'P0-3 zero stock');
      _assertTrue(zeroAfter.averageCost.isFinite, 'P0-3 zero CPP isFinite');
      _assertClose(zeroAfter.averageCost, 60.0, 'P0-3 zero CPP == purchase cost');
      _assertClose(posAfter!.stock, 2.0, 'P0-3 recovered stock');
      _assertClose(posAfter.averageCost, 60.0, 'P0-3 recovered CPP == purchase cost');
      passed++;
      _log('PASS [2/3] P0-3 CPP guards verified (stock=0 cpp=60.0, stock=2 cpp=60.0)');

      // =======================================================================
      // Scenario 3 — P0-4: SALE_TIME_V1 void & partial credit note reversals
      // =======================================================================
      await insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-whole-milk-p04',
          name: 'Leche entera',
          consumptionUom: 'ml',
          stock: 1000,
          averageCost: 0.05,
          isActive: true,
        ),
        InsumoEntity(
          id: 'ins-almond-milk-p04',
          name: 'Leche de almendra',
          consumptionUom: 'ml',
          stock: 780,
          averageCost: 0.12,
          isActive: true,
        ),
        InsumoEntity(
          id: 'ins-coffee-p04',
          name: 'Cafe',
          consumptionUom: 'g',
          stock: 964,
          averageCost: 0.75,
          isActive: true,
        ),
      ]);
      await database.invoiceDao.insertInvoice(
        InvoiceEntity(
          id: 'inv-p04-swap',
          number: '001-001-01-00000201',
          createdAt: saleTime.millisecondsSinceEpoch,
          userId: userId,
          subtotal: 165,
          totalTax: 0,
          total: 165,
          isCanceled: false,
          syncStatus: 'pending',
          paymentStatus: 'paid',
          type: 'regular',
          localIssueDate: '2026-12-21',
          inventoryPolicyVersion: 'SALE_TIME_V1',
          inventoryOutcome: 'APPLIED',
        ),
      );
      await salesTxDao.insertInvoiceItems([
        InvoiceItemEntity(
          id: 'line-p04-latte',
          invoiceId: 'inv-p04-swap',
          productId: 'prod-latte',
          productName: 'Latte 12oz',
          quantity: 1,
          unitPrice: 165,
          originalTaxRate: 0,
          appliedTaxRate: 0,
          taxAmount: 0,
          total: 165,
          discount: 0,
        ),
      ]);
      await database.inventoryDao.insertMovement(
        MovementEntity(
          id: 'mov-p04-almond',
          insumoId: 'ins-almond-milk-p04',
          type: 'sale',
          quantity: -220,
          previousStock: 1000,
          newStock: 780,
          timestamp: saleTime.toIso8601String(),
          userId: userId,
          sourceDocumentType: 'SALE',
          sourceDocumentId: 'inv-p04-swap',
          originInvoiceItemId: 'line-p04-latte',
          saleId: 'inv-p04-swap',
        ),
      );
      await database.inventoryDao.insertMovement(
        MovementEntity(
          id: 'mov-p04-coffee',
          insumoId: 'ins-coffee-p04',
          type: 'sale',
          quantity: -36,
          previousStock: 1000,
          newStock: 964,
          timestamp: saleTime.toIso8601String(),
          userId: userId,
          sourceDocumentType: 'SALE',
          sourceDocumentId: 'inv-p04-swap',
          originInvoiceItemId: 'line-p04-latte',
          saleId: 'inv-p04-swap',
        ),
      );
      await salesRepo.voidInvoice('inv-p04-swap', 'ERR_SELECTION');
      _assertClose(
        (await salesTxDao.getInsumoById('ins-whole-milk-p04'))!.stock,
        1000.0,
        'P0-4 whole milk untouched',
      );
      _assertClose(
        (await salesTxDao.getInsumoById('ins-almond-milk-p04'))!.stock,
        1000.0,
        'P0-4 almond milk restored',
      );
      _assertClose(
        (await salesTxDao.getInsumoById('ins-coffee-p04'))!.stock,
        1000.0,
        'P0-4 extra coffee restored',
      );

      // PENDING_RECIPE void (0 frozen movements) -> 0 reversals
      await database.invoiceDao.insertInvoice(
        InvoiceEntity(
          id: 'inv-p04-pending',
          number: '001-001-01-00000202',
          createdAt: saleTime.millisecondsSinceEpoch,
          userId: userId,
          subtotal: 70,
          totalTax: 0,
          total: 70,
          isCanceled: false,
          syncStatus: 'pending',
          paymentStatus: 'paid',
          type: 'regular',
          localIssueDate: '2026-12-21',
          inventoryPolicyVersion: 'SALE_TIME_V1',
          inventoryOutcome: 'APPLIED_INVENTORY_PENDING',
        ),
      );
      await salesTxDao.insertInvoiceItems([
        InvoiceItemEntity(
          id: 'line-p04-brownie',
          invoiceId: 'inv-p04-pending',
          productId: 'prod-brownie',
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
      await salesRepo.voidInvoice('inv-p04-pending', 'ERR_SELECTION');
      final pendingMovs = await salesTxDao.getMovementsBySaleId('inv-p04-pending');
      _assertTrue(pendingMovs.isEmpty, 'P0-4 PENDING_RECIPE creates 0 reversals');

      // Partial Credit Note (1 of 2 -> +220 ml almond milk)
      await insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-almond-cn-p04',
          name: 'Leche almendra CN',
          consumptionUom: 'ml',
          stock: 560,
          averageCost: 0.12,
          isActive: true,
        ),
      ]);
      await database.invoiceDao.insertInvoice(
        InvoiceEntity(
          id: 'inv-p04-cn',
          number: '001-001-01-00000203',
          createdAt: saleTime.millisecondsSinceEpoch,
          userId: userId,
          subtotal: 270,
          totalTax: 0,
          total: 270,
          isCanceled: false,
          syncStatus: 'synced',
          paymentStatus: 'paid',
          type: 'regular',
          localIssueDate: '2026-12-21',
          inventoryPolicyVersion: 'SALE_TIME_V1',
          inventoryOutcome: 'APPLIED',
        ),
      );
      await salesTxDao.insertInvoiceItems([
        InvoiceItemEntity(
          id: 'line-p04-cn',
          invoiceId: 'inv-p04-cn',
          productId: 'prod-latte',
          productName: 'Latte 12oz',
          quantity: 2,
          unitPrice: 135,
          originalTaxRate: 0,
          appliedTaxRate: 0,
          taxAmount: 0,
          total: 270,
          discount: 0,
        ),
      ]);
      await database.inventoryDao.insertMovement(
        MovementEntity(
          id: 'mov-p04-cn-almond',
          insumoId: 'ins-almond-cn-p04',
          type: 'sale',
          quantity: -440,
          previousStock: 1000,
          newStock: 560,
          timestamp: saleTime.toIso8601String(),
          userId: userId,
          sourceDocumentType: 'SALE',
          sourceDocumentId: 'inv-p04-cn',
          originInvoiceItemId: 'line-p04-cn',
          saleId: 'inv-p04-cn',
        ),
      );
      await salesRepo.createCreditNote(
        originalInvoiceId: 'inv-p04-cn',
        reason: 'Devolución parcial S23',
        authorizedByUserId: userId,
        authorizedByRole: UserRole.manager,
        refundReasonPolicy: RefundReasonPolicy.restockOriginalBom,
        lines: const [
          CreditNoteRefundLine(originInvoiceItemId: 'line-p04-cn', quantity: 1),
        ],
      );
      _assertClose(
        (await salesTxDao.getInsumoById('ins-almond-cn-p04'))!.stock,
        780.0,
        'P0-4 partial credit note restores +220 ml almond milk',
      );
      passed++;
      _log('PASS [3/3] P0-4 SALE_TIME_V1 void (SWAP/ADD/PENDING) and partial CN verified');

      _log('SUMMARY: $passed/$total PASS');
      if (mounted) {
        setState(() => _status = 'PASS ($passed/$total)');
      }
    } catch (e, st) {
      _log('FAIL: $e');
      _log('$st');
      if (mounted) {
        setState(() => _status = 'FAIL');
      }
    } finally {
      await database?.close();
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      home: Scaffold(
        appBar: AppBar(title: Text('S23 E2E Inventory P0 Batch 1 — $_status')),
        body: ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: _logs.length,
          itemBuilder: (context, index) => Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Text(_logs[index]),
          ),
        ),
      ),
    );
  }
}
