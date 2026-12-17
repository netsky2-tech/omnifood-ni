import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/customer/customer_entity.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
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
import 'package:pos_app/domain/services/sales/loyalty_service.dart';
import 'package:pos_app/domain/services/sales/table_order_service.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #952 (customer type
/// PERSONA/EMPRESA gating loyalty: an EMPRESA customer never redeems nor
/// earns points, an explicit PERSONA customer keeps both paths, on Samsung
/// Galaxy S23 SM-S918B ARM64). Backed by real Floor SQLite `AppDatabase`
/// (schema 91), the real `SaleViewModel` + real `LoyaltyService`, the REAL
/// `ProductGrid` + `CartSummary` widgets from `sale_view.dart`, and real
/// pointer taps.
///
/// Build & run (same proven route as the #946/#947/#1132/#949 harnesses):
///   flutter build apk --debug -t integration_test/customer_type_952_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-952
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E952TapApp());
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
        id: 'owner-s23-952',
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

class _HardwareE2E952TapApp extends StatefulWidget {
  const _HardwareE2E952TapApp();

  @override
  State<_HardwareE2E952TapApp> createState() => _HardwareE2E952TapAppState();
}

class _HardwareE2E952TapAppState extends State<_HardwareE2E952TapApp> {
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
      debugPrint('[E2E-952][FLUTTER_ERROR] ${details.exceptionAsString()}');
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
    debugPrint('[E2E-952] $msg');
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
    await Scrollable.ensureVisible(el,
        alignment: 0.5, duration: Duration.zero);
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
      final now = DateTime.now().millisecondsSinceEpoch;
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-smash-952',
          name: 'Insumo Smash',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 12,
        ),
      ]);
      await db.productDao.insertProducts([
        ProductEntity(
          id: 'p-smash-952',
          name: 'Agua Fresca',
          uom: 'UND',
          stock: 40,
          averageCost: 12,
          sellPrice: 120,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-smash-952',
          insumoId: 'ins-smash-952',
        ),
      ]);

      // Corporate customer (EMPRESA) and retail customer (PERSONA), both
      // with redeemable balance so ONLY the type gate can stop the redeem.
      await db.customerDao.saveCustomer(
        CustomerEntity(
          id: 'c-empresa-952',
          name: 'Empresa Convenio S23',
          taxId: 'J0310000000888',
          customerType: 'EMPRESA',
          pointsBalance: 250.0,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        ),
      );
      await db.customerDao.saveCustomer(
        CustomerEntity(
          id: 'c-persona-952',
          name: 'Persona Retail S23',
          taxId: '001-120595-0005B',
          customerType: 'PERSONA',
          pointsBalance: 250.0,
          isActive: true,
          createdAt: now,
          updatedAt: now,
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
        false, // disable autoLoad to control catalog load in tests
        TenantConfigService(db.localConfigDao),
        KitchenOrderService(db),
        PrinterConfigService(db.localConfigDao),
        null, // printerPort
        null, // syncService: the harness never drains the inbound loop
        null, // promotionsEngine
        const LoyaltyService(
          earnRate: 0.1, // 1 pt por cada 10 NIO
          redeemRate: 0.1, // 100 pts = C$ 10
          minPointsToRedeem: 10.0,
        ),
      );
      vm.setCompanyTaxRegime(TaxRegime.regimenGeneral);
      _vm = vm;

      await vm.loadProducts();
      if (mounted) setState(() {});
      await _settle(400);

      // ---- 1. EMPRESA: refused redeem, no earn --------------------------
      const empresa = Customer(
        id: 'c-empresa-952',
        name: 'Empresa Convenio S23',
        pointsBalance: 250.0,
        customerType: 'EMPRESA',
      );
      await vm.selectCustomer(empresa);
      await _tapText('Agua Fresca');
      _assert(
        vm.cart.any((item) => item.productId == 'p-smash-952'),
        'Tapped product card added to cart on S23 (EMPRESA sale)',
      );

      final empresaRedeem = vm.applyLoyaltyPoints(100.0);
      _assert(
        !empresaRedeem.isValid &&
            (empresaRedeem.errorMessage ?? '').contains('empresa'),
        'EMPRESA redeem refused with operator message '
        '(${empresaRedeem.errorMessage})',
      );
      _assert(
        vm.pointsToRedeem == 0.0 && vm.loyaltyDiscount == 0.0,
        'Refused redeem mutated no state (points 0, loyalty discount 0)',
      );

      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      _assert(
        salesRepo.lastSavedInvoice?.subtotal == 120.0,
        'EMPRESA sale totals without loyalty discount (C\$ 120.00)',
      );
      final empresaTx = await db.customerPointTransactionDao
          .getTransactionsByCustomer('c-empresa-952');
      _assert(
        empresaTx.isEmpty,
        'EMPRESA ledger has ZERO transactions (no REDEEM, no EARN)',
      );
      final empresaRow = await db.customerDao.getCustomerById('c-empresa-952');
      _assert(
        empresaRow?.pointsBalance == 250.0,
        'EMPRESA balance untouched (${empresaRow?.pointsBalance})',
      );

      // ---- 2. PERSONA control: redeem + earn still work -----------------
      const persona = Customer(
        id: 'c-persona-952',
        name: 'Persona Retail S23',
        pointsBalance: 250.0,
        customerType: 'PERSONA',
      );
      await vm.selectCustomer(persona);
      await _tapText('Agua Fresca');
      _assert(
        vm.cart.any((item) => item.productId == 'p-smash-952'),
        'Tapped product card added to cart on S23 (PERSONA sale)',
      );

      final personaRedeem = vm.applyLoyaltyPoints(100.0);
      _assert(
        personaRedeem.isValid && vm.pointsToRedeem == 100.0,
        'PERSONA redeem accepted (100 pts -> C\$ 10.00)',
      );

      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      _assert(
        salesRepo.lastSavedInvoice?.subtotal == 110.0,
        'PERSONA invoice subtotal reflects the redeem (C\$ 110.00)',
      );
      final personaTx = await db.customerPointTransactionDao
          .getTransactionsByCustomer('c-persona-952');
      _assert(
        personaTx.length == 2 &&
            personaTx.any((t) => t.type == 'redeem' && t.points == -100.0) &&
            personaTx.any((t) => t.type == 'earn' && t.points == 11.0),
        'PERSONA ledger has REDEEM (-100) and EARN (+11 on C\$ 110.00)',
      );
      final personaRow = await db.customerDao.getCustomerById('c-persona-952');
      _assert(
        personaRow?.pointsBalance == 161.0,
        'PERSONA balance = 161.0 (${personaRow?.pointsBalance})',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-952][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-952][FAIL] $e\n$st');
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
        appBar: AppBar(title: Text('E2E #952 Tap: $_status')),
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
