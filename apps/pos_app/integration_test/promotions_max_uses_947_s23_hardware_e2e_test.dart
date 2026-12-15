import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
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

/// Real Android Tap-Driven Hardware E2E Runner for Issue #947 (`max_uses` /
/// `used_count` usage cap on convenios, on Samsung Galaxy S23 SM-S918B
/// ARM64), backed by real Floor SQLite `AppDatabase`, real `SaleViewModel`,
/// the REAL `ProductGrid` + `CartSummary` widgets from `sale_view.dart`, and
/// real pointer taps.
///
/// S4: «si `max_uses` está definido y `used_count >= max_uses`, la promoción
/// no aplica». S3: `max_uses` null = ilimitado.
///
/// Build & run on attached Android device (same proven route as
/// `promotions_bearer_946_s23_hardware_e2e_test.dart`):
///   flutter build apk --debug -t integration_test/promotions_max_uses_947_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-947
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E947TapApp());
}

class _NoOpSalesRepository implements SalesRepository {
  @override
  Future<void> saveSale({
    FulfillmentCheckoutContext? fulfillmentContext,
    required Invoice invoice,
    required List<InvoiceItem> items,
    required List<Payment> payments,
  }) async {}

  @override
  Future<Invoice?> getInvoiceById(String id) async => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'owner-s23-947',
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

class _HardwareE2E947TapApp extends StatefulWidget {
  const _HardwareE2E947TapApp();

  @override
  State<_HardwareE2E947TapApp> createState() => _HardwareE2E947TapAppState();
}

class _HardwareE2E947TapAppState extends State<_HardwareE2E947TapApp> {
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
      debugPrint('[E2E-947][FLUTTER_ERROR] ${details.exceptionAsString()}');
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
    debugPrint('[E2E-947] $msg');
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

  /// Types [text] into the REAL TextField carrying [key] through its REAL
  /// TextEditingController, so the following button tap exercises the
  /// production `_PromotionCodeEntry._apply` path.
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

  String? _textOfKey(Key key) {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.key == key;
    });
    if (matches.isEmpty) return null;
    return (matches.first.widget as Text).data;
  }

  Future<void> _runAll() async {
    try {
      final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
      _db = db;

      // ---- Seed (real Floor SQLite) -----------------------------------
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-agua-cupo',
          name: 'Agua Saborizada',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 12,
        ),
      ]);
      // C$ 120.00 -> 20% bearer discount = C$ 24.00.
      await db.productDao.insertProducts([
        ProductEntity(
          id: 'p-agua-cupo',
          name: 'Agua Fresca',
          uom: 'UND',
          stock: 40,
          averageCost: 12,
          sellPrice: 120,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-agua-cupo',
          insumoId: 'ins-agua-cupo',
        ),
      ]);

      // #947 scenario 1: convenio with max_uses 2 already consumed twice
      // (used_count == max_uses) -> the code MUST NOT apply.
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-cupo-agotado',
          name: 'Convenio Cupo Agotado 20%',
          type: 'percentageDiscount',
          code: 'AGOTADO2',
          restrictionType: 'bearer',
          discountValue: 20.0,
          usedCount: 2,
          maxUses: 2,
          isActive: true,
        ),
      );

      // #947 scenario 2: same convenio with room left (used_count 49 < 50)
      // -> the code applies the 20% discount.
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-cupo-50',
          name: 'Convenio Cupo 50 20%',
          type: 'percentageDiscount',
          code: 'CUPO50',
          restrictionType: 'bearer',
          discountValue: 20.0,
          usedCount: 49,
          maxUses: 50,
          isActive: true,
        ),
      );

      // #947 scenario 3: max_uses null = unlimited, even after many uses.
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-sin-tope',
          name: 'Convenio Sin Tope 20%',
          type: 'percentageDiscount',
          code: 'SINTOPE',
          restrictionType: 'bearer',
          discountValue: 20.0,
          usedCount: 999,
          isActive: true,
        ),
      );

      final vm = SaleViewModel(
        _NoOpSalesRepository(),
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

      // ---- 1. Baseline: no customer, no discount ------------------------
      _assert(vm.selectedCustomer == null, 'No customer selected on S23');
      _assert(
        vm.promoDiscounts == 0.0,
        'No promotion discounts before any code is presented',
      );

      // ---- 2. Real tap on the product card -> cart ----------------------
      await _tapText('Agua Fresca');
      _assert(
        vm.cart.any((item) => item.productId == 'p-agua-cupo'),
        'Tapped product card added to cart on S23',
      );
      _assert(
        (vm.grossSubtotal - 120.0).abs() < 0.001,
        'Cart gross subtotal is C\$ 120.00 on S23',
      );

      // ---- 3. Exhausted convenio: used_count == max_uses -> blocked -----
      await _typeIntoField(
        const Key('cart_promotion_code_field'),
        'AGOTADO2',
      );
      await _tapKey(const Key('cart_apply_promotion_code'));

      final exhaustedError = _textOfKey(
        const Key('cart_promotion_code_error'),
      );
      _assert(
        exhaustedError == 'El código «AGOTADO2» agotó su cupo de usos',
        'Exhausted convenio shows exactly '
        '"El código «AGOTADO2» agotó su cupo de usos" '
        '(got: $exhaustedError)',
      );
      _assert(
        vm.promoDiscounts == 0.0,
        'Exhausted convenio applies NO discount (used_count >= max_uses)',
      );
      _assert(
        !vm.presentedPromotionCodes.contains('AGOTADO2'),
        'Exhausted code is not registered in presentedPromotionCodes',
      );
      _assert(
        !_hasText('Promociones'),
        'No Promociones row in cart summary after the rejected code',
      );

      // ---- 4. Convenio with room left applies the 20% -------------------
      await _typeIntoField(
        const Key('cart_promotion_code_field'),
        'CUPO50',
      );
      await _tapKey(const Key('cart_apply_promotion_code'));

      final gross = vm.grossSubtotal;
      _assert(
        vm.promoDiscounts > 0 &&
            ((vm.promoDiscounts / gross) * 100 - 20.0).abs() < 0.01,
        'Convenio under its cap applies the 20% discount '
        '(${vm.promoDiscounts.toStringAsFixed(2)} of ${gross.toStringAsFixed(2)})',
      );
      _assert(
        vm.promotionCodeError == null,
        'No promotion-code error after a valid CUPO50 (used_count 49 < 50)',
      );
      _assert(
        _hasText('Promociones') && _hasText('-C\$ 24.00'),
        'Promociones row shows -C\$ 24.00 in the real cart summary',
      );
      _assert(
        _hasText('Código CUPO50'),
        'Applied code chip "Código CUPO50" visible in cart summary',
      );

      // ---- 5. max_uses null = unlimited, even with used_count 999 -------
      final discountBeforeUnlimited = vm.promoDiscounts;
      await _typeIntoField(
        const Key('cart_promotion_code_field'),
        'SINTOPE',
      );
      await _tapKey(const Key('cart_apply_promotion_code'));

      _assert(
        vm.promotionCodeError == null,
        'No promotion-code error for the unlimited convenio (max_uses null)',
      );
      _assert(
        vm.presentedPromotionCodes.contains('SINTOPE'),
        'presentedPromotionCodes contains SINTOPE',
      );
      _assert(
        vm.promoDiscounts > discountBeforeUnlimited,
        'Unlimited convenio still discounts with used_count 999 '
        '(${discountBeforeUnlimited.toStringAsFixed(2)} -> '
        '${vm.promoDiscounts.toStringAsFixed(2)})',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-947][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-947][FAIL] $e\n$st');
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
        appBar: AppBar(title: Text('E2E #947 Tap: $_status')),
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
