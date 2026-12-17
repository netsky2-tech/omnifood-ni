import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/models/sales/promotion_entity.dart';
import 'package:pos_app/domain/models/config/tax_regime.dart';
import 'package:pos_app/domain/models/customer/customer.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/services/kitchen/kitchen_order_service.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:mockito/mockito.dart';
import 'package:pos_app/data/services/sync_service.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #949 (per-line
/// `promotion_id` traceability: the discounted line carries the convenio's
/// promotion id and the sync payload item carries `promotionId`, while an
/// unattributed line omits the key, on Samsung Galaxy S23 SM-S918B ARM64).
/// Backed by real Floor SQLite `AppDatabase` (schema 91), the real
/// `SaleViewModel`, the REAL `ProductGrid` + `CartSummary` widgets from
/// `sale_view.dart`, and real pointer taps.
///
/// Build & run (same proven route as the #946/#947/#1132 harnesses):
///   flutter build apk --debug -t integration_test/promotions_line_id_949_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-949
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E949TapApp());
}

class _CapturingSalesRepository implements SalesRepository {
  Invoice? lastSavedInvoice;
  List<InvoiceItem> lastSavedItems = const [];
  List<Payment> lastSavedPayments = const [];

  @override
  Future<void> saveSale({
    FulfillmentCheckoutContext? fulfillmentContext,
    required Invoice invoice,
    required List<InvoiceItem> items,
    required List<Payment> payments,
  }) async {
    lastSavedInvoice = invoice;
    lastSavedItems = items;
    lastSavedPayments = payments;
  }

  @override
  Future<Invoice?> getInvoiceById(String id) async => lastSavedInvoice;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'owner-s23-949',
        name: 'Cajero S23',
        role: UserRole.owner,
        isActive: true,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _DbInventoryRepository implements InventoryRepository {
  _DbInventoryRepository(this._db);
  final AppDatabase _db;

  @override
  Future<List<Product>> getActiveProducts() async {
    final entities = await _db.productDao.findAllActiveProducts();
    return entities
        .map(
          (e) => Product(
            id: e.id,
            name: e.name,
            uom: e.uom,
            stock: e.stock,
            averageCost: e.averageCost,
            sellPrice: e.sellPrice,
            productType: e.productType,
            mappingVersionId: e.mappingVersionId,
            insumoId: e.insumoId,
            isPrepared: e.isPrepared,
          ),
        )
        .toList();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _QuietSyncService extends Mock implements SyncService {}

class _HardwareE2E949TapApp extends StatefulWidget {
  const _HardwareE2E949TapApp();

  @override
  State<_HardwareE2E949TapApp> createState() => _HardwareE2E949TapAppState();
}

class _HardwareE2E949TapAppState extends State<_HardwareE2E949TapApp> {
  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;

  String _status = 'RUNNING';
  AppDatabase? _db;
  SaleViewModel? _vm;
  int _nextPointer = 1;

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      _capturedErrors.add(details);
      debugPrint('[E2E-949][FLUTTER_ERROR] ${details.exceptionAsString()}');
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => _runAll());
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    _vm?.dispose();
    _db?.close();
    super.dispose();
  }

  void _log(String msg) {
    debugPrint('[E2E-949] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  void _assert(bool condition, String label) {
    if (!condition) {
      throw StateError('Assertion failed: $label');
    }
    _log('[PASS] $label');
  }

  Future<void> _settle([int ms = 350]) async {
    await Future<void>.delayed(Duration(milliseconds: ms));
    await WidgetsBinding.instance.endOfFrame;
  }

  List<Element> _findAllElements(bool Function(Element e) predicate) {
    final matches = <Element>[];
    void visit(Element el) {
      if (predicate(el)) matches.add(el);
      el.visitChildren(visit);
    }

    final root = WidgetsBinding.instance.rootElement;
    if (root != null) visit(root);
    return matches;
  }

  Future<void> _tapText(String text) async {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.data == text;
    });
    if (matches.isEmpty) {
      throw StateError('Could not find text "$text" to tap');
    }
    final el = matches.first;
    await Scrollable.ensureVisible(el, alignment: 0.5, duration: Duration.zero);
    await _settle(150);
    final ro = el.findRenderObject();
    if (ro is! RenderBox || !ro.hasSize) {
      throw StateError('No RenderBox for tap [$text]');
    }
    final logicalCenter = ro.localToGlobal(ro.size.center(Offset.zero));
    final viewId = View.of(el).viewId;
    final hitResult = HitTestResult();
    RendererBinding.instance.hitTestInView(hitResult, logicalCenter, viewId);

    final pointer = _nextPointer++;
    final baseTime = SchedulerBinding.instance.currentSystemFrameTimeStamp;
    GestureBinding.instance.handlePointerEvent(
      PointerAddedEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: baseTime,
      ),
    );
    GestureBinding.instance.handlePointerEvent(
      PointerDownEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: baseTime,
      ),
    );
    await Future<void>.delayed(const Duration(milliseconds: 40));
    GestureBinding.instance.handlePointerEvent(
      PointerUpEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: baseTime + const Duration(milliseconds: 40),
      ),
    );
    await _settle(300);
  }

  Future<void> _runAll() async {
    try {
      final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
      _db = db;

      // ---- Seed (real Floor SQLite, schema 91) -------------------------
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-agua-949',
          name: 'Agua Saborizada',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 12,
        ),
      ]);
      await db.productDao.insertProducts([
        ProductEntity(
          id: 'p-agua-949',
          name: 'Agua Fresca',
          uom: 'UND',
          stock: 40,
          averageCost: 12,
          sellPrice: 120,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-agua-949',
          insumoId: 'ins-agua-949',
        ),
      ]);

      // Customer convenio: 10% for the target company's customer. Its id
      // MUST land on the discounted invoice line (issue #949, D6).
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-conv-949',
          name: 'Convenio Corporativo',
          type: 'convenio',
          restrictionType: 'customer',
          targetCustomerId: 'c-100-949',
          discountValue: 10.0,
          usedCount: 0,
          isActive: true,
          priority: 20,
        ),
      );

      // Terminal fiscal config: processSale refuses to sell without the
      // exchange rates and DGI series configured.
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'commercial_exchange_rate', value: '36.50'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'bcn_official_exchange_rate', value: '36.6241'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_prefix', value: '001-001-01'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '1'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_range_end', value: '500'),
      );
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'tax_regime', value: 'CUOTA_FIJA'),
      );

      final salesRepo = _CapturingSalesRepository();
      final vm = SaleViewModel(
        salesRepo,
        _DbInventoryRepository(db),
        _StubAuthRepository(),
        db,
        TableOrderService(db),
        false, // disable autoLoad to control promotions load in tests
        TenantConfigService(db.localConfigDao),
        KitchenOrderService(db),
        PrinterConfigService(db.localConfigDao),
        null, // printerPort
        _QuietSyncService(),
      );
      vm.setCompanyTaxRegime(TaxRegime.regimenGeneral);
      _vm = vm;

      await vm.loadProducts();
      await vm.loadPromotions();
      await vm.selectCustomer(
        const Customer(id: 'c-100-949', name: 'Empresa Nicaragüense'),
      );
      if (mounted) setState(() {});
      await _settle(400);

      // ---- 1. Baseline ---------------------------------------------------
      _assert(
        vm.selectedCustomer?.id == 'c-100-949',
        'Target convenio customer selected on S23',
      );
      _assert(
        vm.promoDiscounts == 0.0,
        'No promotion discounts before any product is in the cart',
      );

      // ---- 2. Real tap on the product card -> convenio applies ----------
      await _tapText('Agua Fresca');
      _assert(
        vm.cart.any((item) => item.productId == 'p-agua-949'),
        'Tapped product card added to cart on S23',
      );
      _assert(
        (vm.promoDiscounts - 12.0).abs() < 0.001,
        'Convenio 10% applied to the C\$ 120.00 line '
        '(${vm.promoDiscounts.toStringAsFixed(2)})',
      );

      // ---- 3. Checkout (same call the payment sheet makes) --------------
      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      final invoice = salesRepo.lastSavedInvoice;
      _assert(invoice != null, 'Real SaleViewModel produced an invoice');
      final items = salesRepo.lastSavedItems;
      _assert(items.length == 1, 'Exactly one invoice line was persisted');
      _assert(
        items.single.discount > 0,
        'The line carries a positive discount',
      );
      _assert(
        items.single.promotionId == 'promo-conv-949',
        'The discounted line carries the convenio promotion id '
        '(${items.single.promotionId})',
      );

      // ---- 4. The wire payload the backend receives ---------------------
      final payload = SalesMapper.toSyncJson(
        invoice!,
        items,
        salesRepo.lastSavedPayments,
      );
      final payloadItems = payload['items'] as List;
      final payloadItem = payloadItems.single as Map;
      _assert(
        payloadItem['promotionId'] == 'promo-conv-949',
        'sync payload item carries promotionId=[promo-conv-949]',
      );

      // ---- 5. Hash-safe rule: no attribution -> no key at all -----------
      final plain = SalesMapper.toSyncJson(
        invoice,
        [
          items.single.copyWith(promotionId: null),
        ],
        salesRepo.lastSavedPayments,
      );
      final plainItem = (plain['items'] as List).single as Map;
      _assert(
        !plainItem.containsKey('promotionId'),
        'unattributed payload item omits the promotionId key (byte-identical '
        'legacy shape)',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-949][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-949][FAIL] $e\n$st');
      if (mounted) {
        setState(() {
          _status = 'FAILED';
          _logs.add('[FAIL] $e');
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final vm = _vm;
    return MaterialApp(
      theme: ThemeData.light(useMaterial3: true),
      home: Scaffold(
        appBar: AppBar(title: Text('E2E #949 Tap: $_status')),
        body: vm == null
            ? const Center(child: CircularProgressIndicator())
            : ChangeNotifierProvider<SaleViewModel>.value(
                value: vm,
                child: Consumer<SaleViewModel>(
                  builder: (context, model, _) => Column(
                    children: [
                      Expanded(
                        child: ProductGrid(
                          products: model.products,
                          promotions: model.promotions,
                          onProductTap: (p) => model.addToCart(p),
                        ),
                      ),
                      Expanded(
                        child: SingleChildScrollView(
                          child: CartSummary(),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
      ),
    );
  }
}
