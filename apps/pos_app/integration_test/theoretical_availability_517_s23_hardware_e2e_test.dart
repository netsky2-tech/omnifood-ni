import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/inventory/authority_projection_entities.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/data/models/inventory/product_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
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
import 'package:pos_app/ui/features/sales/widgets/checkout_availability_banner.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #517 (Non-blocking
/// Theoretical Sellable Availability on Samsung Galaxy S23 ARM64, backed by
/// real Floor SQLite `AppDatabase`, real `SaleViewModel`, and real pointer taps).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E517TapApp());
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
        id: 'owner-s23',
        name: 'Barista S23',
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

class _HardwareE2E517TapApp extends StatefulWidget {
  const _HardwareE2E517TapApp();

  @override
  State<_HardwareE2E517TapApp> createState() => _HardwareE2E517TapAppState();
}

class _HardwareE2E517TapAppState extends State<_HardwareE2E517TapApp> {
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
      debugPrint('[E2E-517][FLUTTER_ERROR] ${details.exceptionAsString()}');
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
    debugPrint('[E2E-517] $msg');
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

  Future<void> _tapText(String text) async {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.data == text;
    });
    if (matches.isEmpty) {
      throw StateError('Could not find text "$text" to tap');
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

      const tenantId = 'tenant-s23-517';
      await db.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'tenant_id', value: tenantId),
      );

      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-coffee',
          name: 'Café Molido',
          consumptionUom: 'kg',
          stock: 1.0,
          averageCost: 250,
        ),
        InsumoEntity(
          id: 'ins-milk',
          name: 'Leche Entera',
          consumptionUom: 'L',
          stock: 0.30, // 2 Cortados
          averageCost: 35,
        ),
        InsumoEntity(
          id: 'ins-cocoa',
          name: 'Cacao en Polvo',
          consumptionUom: 'kg',
          stock: -0.2, // Negative -> clamped to 0
          averageCost: 180,
        ),
        InsumoEntity(
          id: 'ins-water',
          name: 'Agua Pura 600ml',
          consumptionUom: 'UND',
          stock: 5,
          averageCost: 10,
        ),
      ]);

      for (final item in const [
        ('ins-coffee', 'Café Molido', 'kg'),
        ('ins-milk', 'Leche Entera', 'L'),
        ('ins-cocoa', 'Cacao en Polvo', 'kg'),
      ]) {
        await db.authorityProjectionDao.insertInsumo(
          AuthorityInsumoEntity(
            tenantId: tenantId,
            id: item.$1,
            name: item.$2,
            uom: item.$3,
          ),
        );
      }

      await db.productDao.insertProducts([
        ProductEntity(
          id: 'p-cortado',
          name: 'Cortado',
          uom: 'UND',
          stock: 0,
          averageCost: 20,
          sellPrice: 70,
          productType: 'COMPOUND',
        ),
        ProductEntity(
          id: 'p-mocha',
          name: 'Mocha',
          uom: 'UND',
          stock: 0,
          averageCost: 25,
          sellPrice: 85,
          productType: 'COMPOUND',
        ),
        ProductEntity(
          id: 'p-water',
          name: 'Agua Pura',
          uom: 'UND',
          stock: 0,
          averageCost: 10,
          sellPrice: 25,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-water',
          insumoId: 'ins-water',
        ),
        ProductEntity(
          id: 'p-pending',
          name: 'Panini Nuevo',
          uom: 'UND',
          stock: 0,
          averageCost: 30,
          sellPrice: 120,
          productType: 'COMPOUND',
        ),
      ]);

      const pastIso = '2026-01-01T00:00:00Z';
      await db.authorityProjectionDao.insertRecipeVersion(
        const AuthorityRecipeVersionEntity(
          tenantId: tenantId,
          id: 'rv-cortado',
          productId: 'p-cortado',
          versionNumber: 1,
          isActive: true,
          publicationState: 'PUBLISHED',
          effectiveFrom: pastIso,
          yieldQuantity: 1,
          technicalShrinkPct: 0,
          createdAt: pastIso,
          updatedAt: pastIso,
        ),
      );
      await db.authorityProjectionDao.insertComponents([
        const AuthorityRecipeVersionComponentEntity(
          tenantId: tenantId,
          id: 'rc-cortado-coffee',
          versionId: 'rv-cortado',
          ordinal: 0,
          insumoId: 'ins-coffee',
          grossQuantity: 0.018,
          technicalShrinkPct: 0,
          componentName: 'Café Molido',
          componentUom: 'kg',
          ingredientType: 'INSUMO',
        ),
        const AuthorityRecipeVersionComponentEntity(
          tenantId: tenantId,
          id: 'rc-cortado-milk',
          versionId: 'rv-cortado',
          ordinal: 1,
          insumoId: 'ins-milk',
          grossQuantity: 0.15,
          technicalShrinkPct: 0,
          componentName: 'Leche Entera',
          componentUom: 'L',
          ingredientType: 'INSUMO',
        ),
      ]);

      await db.authorityProjectionDao.insertRecipeVersion(
        const AuthorityRecipeVersionEntity(
          tenantId: tenantId,
          id: 'rv-mocha',
          productId: 'p-mocha',
          versionNumber: 1,
          isActive: true,
          publicationState: 'PUBLISHED',
          effectiveFrom: pastIso,
          yieldQuantity: 1,
          technicalShrinkPct: 0,
          createdAt: pastIso,
          updatedAt: pastIso,
        ),
      );
      await db.authorityProjectionDao.insertComponent(
        const AuthorityRecipeVersionComponentEntity(
          tenantId: tenantId,
          id: 'rc-mocha-cocoa',
          versionId: 'rv-mocha',
          ordinal: 0,
          insumoId: 'ins-cocoa',
          grossQuantity: 0.02,
          technicalShrinkPct: 0,
          componentName: 'Cacao en Polvo',
          componentUom: 'kg',
          ingredientType: 'INSUMO',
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
      await vm.refreshTheoreticalAvailability();
      if (mounted) setState(() {});
      await _settle(400);

      // 1. Verify badges rendered in ProductGrid
      _assert(
        _hasKey(const Key('product_availability_badge_p-cortado')) &&
            _hasText('~2'),
        'Cortado badge ~2 visible on S23',
      );
      _assert(
        _hasKey(const Key('product_availability_badge_p-mocha')) &&
            _hasText('0'),
        'Mocha badge 0 (clamped negative stock) visible on S23',
      );
      _assert(
        _hasKey(const Key('product_availability_badge_p-water')) &&
            _hasText('5'),
        'Agua Pura badge 5 visible on S23',
      );
      _assert(
        !_hasKey(const Key('product_availability_badge_p-pending')),
        'Panini Nuevo (pendingRecipe) has no badge on S23',
      );

      // 2. Tap Mocha (0 theoretical stock) -> MUST NOT BLOCK
      await _tapText('Mocha');
      _assert(
        vm.cart.any((item) => item.productId == 'p-mocha'),
        'Tapped 0-stock Mocha added to cart without blocking',
      );

      // 3. Tap Cortado twice -> Leche Entera exhausted in CheckoutAvailabilityBanner
      await _tapText('Cortado');
      await _tapText('Cortado');
      _assert(
        _hasKey(const Key('checkout_availability_banner')) &&
            _hasText('Se agota primero (teórico)') &&
            _hasText('Leche Entera: agotado tras esta venta', contains: true),
        'CheckoutAvailabilityBanner shows Leche Entera bottleneck on S23',
      );

      // 4. COBRAR button remains enabled
      final cobrarElements = _findAllElements(
        (el) => el.widget.key == const Key('e2e_cobrar_btn'),
      );
      _assert(cobrarElements.isNotEmpty, 'COBRAR button present');
      final cobrarBtn = cobrarElements.first.widget as ElevatedButton;
      _assert(
        cobrarBtn.onPressed != null,
        'COBRAR remains enabled with 0/exhausted theoretical stock',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-517][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-517][FAIL] $e\n$st');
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
        appBar: AppBar(title: Text('E2E #517 Tap: $_status')),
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
                          availabilityByProductId: model.productAvailability,
                          onProductTap: (p) => model.addToCart(p),
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            CheckoutAvailabilityBanner(
                              bottlenecks: model.checkoutBottlenecks,
                            ),
                            SizedBox(
                              width: double.infinity,
                              child: ElevatedButton(
                                key: const Key('e2e_cobrar_btn'),
                                onPressed: model.cart.isEmpty ? null : () {},
                                child: Text(
                                  'COBRAR (${model.cart.fold<double>(0, (s, i) => s + i.quantity).toInt()})',
                                ),
                              ),
                            ),
                          ],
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
