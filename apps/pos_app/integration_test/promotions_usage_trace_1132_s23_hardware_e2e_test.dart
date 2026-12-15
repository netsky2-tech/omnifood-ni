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
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #1132 (option B:
/// `appliedPromotionIds` carries the applied NON-bearer promos so the backend
/// increments `used_count` for customer convenios and global promotions too,
/// on Samsung Galaxy S23 SM-S918B ARM64). Backed by real Floor SQLite
/// `AppDatabase` (schema 89), the real `SaleViewModel`, the REAL `ProductGrid`
/// + `CartSummary` widgets from `sale_view.dart`, and real pointer taps.
///
/// Build & run (same proven route as the #946/#947 harnesses):
///   flutter build apk --debug -t integration_test/promotions_usage_trace_1132_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-1132
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E1132TapApp());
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
        id: 'owner-s23-1132',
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

class _HardwareE2E1132TapApp extends StatefulWidget {
  const _HardwareE2E1132TapApp();

  @override
  State<_HardwareE2E1132TapApp> createState() => _HardwareE2E1132TapAppState();
}

class _HardwareE2E1132TapAppState extends State<_HardwareE2E1132TapApp> {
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
      debugPrint('[E2E-1132][FLUTTER_ERROR] ${details.exceptionAsString()}');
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
    debugPrint('[E2E-1132] $msg');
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

  bool _hasText(String text, {bool contains = false}) {
    return _findAllElements((el) {
      final w = el.widget;
      if (w is Text && w.data != null) {
        return contains ? w.data!.contains(text) : w.data == text;
      }
      return false;
    }).isNotEmpty;
  }

  Future<void> _tapKey(Key key) async {
    final matches = _findAllElements((el) => el.widget.key == key);
    if (matches.isEmpty) {
      throw StateError('Could not find key "$key" to tap');
    }
    final el = matches.first;
    await Scrollable.ensureVisible(el, alignment: 0.5, duration: Duration.zero);
    await _settle(150);
    final ro = el.findRenderObject();
    if (ro is! RenderBox || !ro.hasSize) {
      throw StateError('No RenderBox for tap [$key]');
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

  Future<void> _typeIntoField(Key key, String text) async {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is TextField && w.key == key;
    });
    if (matches.isEmpty) {
      throw StateError('Could not find TextField [$key]');
    }
    final field = matches.first.widget as TextField;
    final controller = field.controller;
    if (controller == null) {
      throw StateError('TextField [$key] has no controller');
    }
    controller.text = text;
    await _settle(150);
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

      // ---- Seed (real Floor SQLite, schema 89) -------------------------
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-agua-1132',
          name: 'Agua Saborizada',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 12,
        ),
      ]);
      await db.productDao.insertProducts([
        ProductEntity(
          id: 'p-agua-1132',
          name: 'Agua Fresca',
          uom: 'UND',
          stock: 40,
          averageCost: 12,
          sellPrice: 120,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-agua-1132',
          insumoId: 'ins-agua-1132',
        ),
      ]);

      // Global promotion (#1132 gap): applies automatically, no code, no
      // customer. Its usage MUST travel to the backend as an id.
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-glob-1132',
          name: 'Global 20%',
          type: 'percentageDiscount',
          restrictionType: 'global',
          discountValue: 20.0,
          usedCount: 0,
          maxUses: 50,
          isActive: true,
          priority: 10,
        ),
      );

      // Bearer promotion: keeps travelling via appliedPromotionCodes and must
      // NOT appear in appliedPromotionIds (decision D1).
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-bearer-1132',
          name: 'Portador 10%',
          type: 'percentageDiscount',
          code: 'PORTADOR1132',
          restrictionType: 'bearer',
          discountValue: 10.0,
          usedCount: 0,
          isActive: true,
          priority: 1,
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
        null,
        false,
      );
      _vm = vm;

      await vm.loadProducts();
      await vm.loadPromotions();
      if (mounted) setState(() {});
      await _settle(400);

      // ---- 1. Baseline ---------------------------------------------------
      _assert(vm.selectedCustomer == null, 'No customer selected on S23');
      _assert(
        vm.promoDiscounts == 0.0,
        'No promotion discounts before any product is in the cart',
      );

      // ---- 2. Real tap on the product card -> global applies -------------
      await _tapText('Agua Fresca');
      _assert(
        vm.cart.any((item) => item.productId == 'p-agua-1132'),
        'Tapped product card added to cart on S23',
      );
      _assert(
        (vm.grossSubtotal - 120.0).abs() < 0.001,
        'Cart gross subtotal is C\$ 120.00 on S23',
      );
      _assert(
        (vm.promoDiscounts - 24.0).abs() < 0.001,
        'Global 20% promotion applied automatically with no code and no '
        'customer (${vm.promoDiscounts.toStringAsFixed(2)})',
      );

      // ---- 3. Real taps: enter the bearer code and apply ----------------
      await _typeIntoField(
        const Key('cart_promotion_code_field'),
        'PORTADOR1132',
      );
      await _tapKey(const Key('cart_apply_promotion_code'));
      _assert(
        vm.promotionCodeError == null,
        'No promotion-code error after the valid bearer code',
      );
      _assert(
        vm.presentedPromotionCodes.contains('PORTADOR1132'),
        'presentedPromotionCodes contains PORTADOR1132',
      );
      _assert(
        vm.promoDiscounts > 24.0,
        'Bearer code added its discount on top of the global one '
        '(${vm.promoDiscounts.toStringAsFixed(2)})',
      );

      // ---- 4. Checkout (same call the payment sheet makes) --------------
      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      final invoice = salesRepo.lastSavedInvoice;
      _assert(invoice != null, 'Real SaleViewModel produced an invoice');

      _assert(
        invoice!.appliedPromotionIds.length == 1 &&
            invoice.appliedPromotionIds.single == 'promo-glob-1132',
        'invoice.appliedPromotionIds carries ONLY the non-bearer applied '
        'promotion (${invoice.appliedPromotionIds})',
      );
      _assert(
        invoice.appliedPromotionCodes.length == 1 &&
            invoice.appliedPromotionCodes.single == 'PORTADOR1132',
        'invoice.appliedPromotionCodes still carries the bearer code '
        '(${invoice.appliedPromotionCodes})',
      );

      // ---- 5. The wire payload the backend receives ---------------------
      final payload = SalesMapper.toSyncJson(
        invoice,
        salesRepo.lastSavedItems,
        salesRepo.lastSavedPayments,
      );
      _assert(
        payload['appliedPromotionIds'] is List &&
            (payload['appliedPromotionIds'] as List).single ==
                'promo-glob-1132',
        'sync payload carries appliedPromotionIds=[promo-glob-1132]',
      );
      _assert(
        payload['appliedPromotionCodes'] is List &&
            (payload['appliedPromotionCodes'] as List).single ==
                'PORTADOR1132',
        'sync payload still carries appliedPromotionCodes=[PORTADOR1132]',
      );

      // ---- 6. Hash-safe rule: no ids -> no key at all -------------------
      final plain = SalesMapper.toSyncJson(
        invoice.copyWith(appliedPromotionIds: const [], appliedPromotionCodes: const []),
        salesRepo.lastSavedItems,
        salesRepo.lastSavedPayments,
      );
      _assert(
        !plain.containsKey('appliedPromotionIds') &&
            !plain.containsKey('appliedPromotionCodes'),
        'payload without promotions omits BOTH keys (byte-identical legacy '
        'shape)',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-1132][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-1132][FAIL] $e\n$st');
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
        appBar: AppBar(title: Text('E2E #1132 Tap: $_status')),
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
