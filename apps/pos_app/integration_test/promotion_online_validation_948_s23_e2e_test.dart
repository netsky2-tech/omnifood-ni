import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/sales/promotion_entity.dart';
import 'package:pos_app/data/services/network_connectivity_service.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/invoice.dart';
import 'package:pos_app/domain/models/sales/invoice_item.dart';
import 'package:pos_app/domain/models/sales/payment.dart';
import 'package:pos_app/domain/models/sales/promotion.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/ports/promotion_validation_port.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/domain/repositories/sales/sales_repository.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #948 (online
/// real-time promotion/convenio code validation, immediate revocation, and
/// offline fallback with pending-confirmation badge on Samsung Galaxy S23
/// SM-S918B ARM64).
///
/// Build & run on attached Android device:
///   flutter build apk --debug -t integration_test/promotion_online_validation_948_s23_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-948
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E948TapApp());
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
        id: 'owner-s23-948',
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

class _MutableConnectivity implements NetworkConnectivityService {
  _MutableConnectivity(this._isOnline);
  bool _isOnline;

  void setOnline(bool value) => _isOnline = value;

  @override
  bool get isOnline => _isOnline;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _ControllableValidationPort implements PromotionValidationPort {
  bool revoked = false;

  @override
  Future<PromotionValidationOutcome> validate({
    required String code,
    String? customerId,
  }) async {
    if (revoked) {
      return const PromotionValidationRejected(
        reasonCode: 'PROMOTION_INACTIVE',
        promotion: PromotionSnapshot(
          id: 'promo-948-s23',
          code: 'ALFA10',
          name: 'Convenio S23',
          type: PromotionType.percentageDiscount,
          restrictionType: 'bearer',
          targetCustomerId: null,
          discountValue: 10.0,
          minPurchase: 0.0,
          startDate: null,
          endDate: null,
          isActive: false,
          maxUses: null,
          maxUsesPeriod: null,
          usedCount: 0,
        ),
      );
    }
    return const PromotionValidationValid(
      PromotionSnapshot(
        id: 'promo-948-s23',
        code: 'ALFA10',
        name: 'Convenio S23',
        type: PromotionType.percentageDiscount,
        restrictionType: 'bearer',
        targetCustomerId: null,
        discountValue: 20.0,
        minPurchase: 0.0,
        startDate: null,
        endDate: null,
        isActive: true,
        maxUses: null,
        maxUsesPeriod: null,
        usedCount: 0,
      ),
    );
  }
}

class _HardwareE2E948TapApp extends StatefulWidget {
  const _HardwareE2E948TapApp();

  @override
  State<_HardwareE2E948TapApp> createState() => _HardwareE2E948TapAppState();
}

class _HardwareE2E948TapAppState extends State<_HardwareE2E948TapApp> {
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
      debugPrint('[E2E-948][FLUTTER_ERROR] ${details.exceptionAsString()}');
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
    debugPrint('[E2E-948] $msg');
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

  bool _hasKey(Key key) {
    return _findAllElements((el) => el.widget.key == key).isNotEmpty;
  }

  Future<void> _tapKey(Key key) async {
    final matches = _findAllElements((el) => el.widget.key == key);
    if (matches.isEmpty) {
      throw StateError('Could not find key "$key" to tap');
    }
    final el = matches.first;
    await Scrollable.ensureVisible(
      el,
      alignment: 0.5,
      duration: Duration.zero,
    );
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
    final ro = el.findRenderObject() as RenderBox;
    final logicalCenter = ro.localToGlobal(ro.size.center(Offset.zero));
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

  void _enterPromotionCode(String code) {
    final matches = _findAllElements(
      (el) => el.widget.key == const Key('cart_promotion_code_field'),
    );
    if (matches.isEmpty) {
      throw StateError('Could not find promotion code TextField');
    }
    final tf = matches.first.widget as TextField;
    tf.controller!.text = code;
  }

  Future<void> _runAll() async {
    try {
      final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
      _db = db;

      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-cafe-948',
          name: 'Café Americano',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 20,
        ),
      ]);
      await db.productDao.insertProducts([
        ProductEntity(
          id: 'prod-cafe-948',
          name: 'Café Americano',
          uom: 'UND',
          stock: 50,
          averageCost: 20,
          sellPrice: 100,
          isActive: true,
          productType: 'SIMPLE',
          insumoId: 'ins-cafe-948',
          isPrepared: false,
        ),
      ]);
      // Local SQLite mirror still active at 10%
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-948-s23',
          name: 'Convenio S23',
          type: 'percentageDiscount',
          code: 'ALFA10',
          restrictionType: 'bearer',
          discountValue: 10.0,
          priority: 10,
          isActive: true,
        ),
      );
      // Second active local mirror code that was never rejected online, used
      // for the offline fallback scenario (the code rejected online in step 3
      // stays suppressed locally on purpose: a definitive revocation must not
      // be re-admitted by going offline in the same session).
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: 'promo-948-beta',
          name: 'Convenio S23 Beta',
          type: 'percentageDiscount',
          code: 'BETA10',
          restrictionType: 'bearer',
          discountValue: 10.0,
          priority: 10,
          isActive: true,
        ),
      );

      final connectivity = _MutableConnectivity(true);
      final validationPort = _ControllableValidationPort();
      final vm = SaleViewModel(
        _NoOpSalesRepository(),
        _DbInventoryRepository(db),
        _StubAuthRepository(),
        db,
        null,
        false,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        'S23-948',
        null,
        null,
        null,
        connectivity,
        validationPort,
      );
      _vm = vm;
      await vm.loadProducts();
      await vm.loadPromotions();
      setState(() {});
      await _settle(400);

      // 1. Add product via real tap
      await _tapText('Café Americano');
      _assert(vm.cart.length == 1, 'Cart has Café Americano');

      // 2. Online valid apply (uses server snapshot 20% discount, no pending badge)
      _enterPromotionCode('ALFA10');
      await _tapKey(const Key('cart_apply_promotion_code'));
      await _settle(300);
      _assert(
        _hasText('Código ALFA10'),
        'Online valid code chip rendered',
      );
      _assert(
        !_hasKey(const Key('cart_promotion_code_pending_ALFA10')),
        'Online valid code has no pending badge',
      );
      _assert(
        vm.totalDiscounts == 20.0,
        'Server snapshot 20% discount applied (C\$ 20.00)',
      );

      // Remove code before revocation test
      await _tapKey(const Key('cart_remove_promotion_code_ALFA10'));
      await _settle(200);

      // 3. Immediate revocation on backend while local Floor SQLite stays active
      validationPort.revoked = true;
      _enterPromotionCode('ALFA10');
      await _tapKey(const Key('cart_apply_promotion_code'));
      await _settle(300);
      _assert(
        _hasKey(const Key('cart_promotion_code_error')) &&
            _hasText('inactivo', contains: true),
        'Revoked code rejected immediately with error message',
      );
      _assert(
        vm.totalDiscounts == 0.0,
        'Revoked code applies zero discount despite active local mirror',
      );

      // 4. Offline fallback with visible pending-confirmation badge
      connectivity.setOnline(false);
      _enterPromotionCode('BETA10');
      await _tapKey(const Key('cart_apply_promotion_code'));
      await _settle(300);
      _assert(
        _hasKey(const Key('cart_promotion_code_pending_BETA10')) &&
            _hasText('Pendiente de confirmación'),
        'Offline fallback displays Pendiente de confirmación badge',
      );
      _assert(
        vm.totalDiscounts == 10.0,
        'Offline fallback applies local 10% mirror discount',
      );
      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors during S23 run');

      setState(() => _status = 'PASSED');
      _log('ALL_CHECKS_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-948][ERROR] $e\n$st');
      if (mounted) {
        setState(() => _status = 'FAILED: $e');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final vm = _vm;
    return MaterialApp(
      home: Scaffold(
        appBar: AppBar(title: Text('E2E #948 — $_status')),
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
                      const Expanded(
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
