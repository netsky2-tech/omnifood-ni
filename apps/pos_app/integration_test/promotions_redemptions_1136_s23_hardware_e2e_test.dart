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
import 'package:pos_app/domain/services/sales/promotions_engine.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #1136 (S8 second
/// half + S12/D9: the POS window cap mirror — `max_uses_period` 'month' with
/// renewal/rollover — evaluated by the REAL gate on Samsung Galaxy S23
/// SM-S918B ARM64). Backed by real Floor SQLite `AppDatabase` (schema 90),
/// the real `SaleViewModel`, the REAL `ProductGrid` + `CartSummary` widgets
/// from `sale_view.dart`, real pointer taps, and a sales repository stub
/// that PERSISTS the checkout into the same Floor database (so the local
/// redemption lands in the real `invoices` table the window counter reads).
///
/// Scenarios (D9 semantics: the POS evaluates the gate against LOCAL window
/// consumption; the backend stays the authority):
///   01  Seed + baseline (no discounts, both window counters 0)
///   02  First sale: bearer month cap promo (max_uses 1) applies the discount
///   03  Local redemption registered in `invoices` (`applied_promotion_codes`)
///       and the window counter reads 1
///   04  Second attempt within the SAME window is rejected with the exact
///       copy «El código «X» agotó su cupo de usos» and applies NO discount
///   05  Rollover: the local invoice `created_at` pushed before the window
///       start → window count 0 → the promo applies again
///   06  Second sale commits inside the window (counter back to 1)
///   07  Explicit renewal: `max_uses_window_started_at` AFTER the local
///       redemption → window count 0 → the promo applies again in the SAME
///       calendar month
///   08  Non-bearer (global, by-id) month-cap promo: first redemption applies
///       and the invoice carries `appliedPromotionIds`
///   09  By-id second attempt within the same window is blocked (no discount)
///   10  D3 regression: `max_uses_period = null` keeps the #947 accumulated
///       behavior — `used_count >= max_uses` still rejects
///
/// Build & run on the attached S23 (same proven route as the #947/#1132
/// harnesses):
///   export ADB_MDNS=0
///   flutter build apk --debug -t integration_test/promotions_redemptions_1136_s23_hardware_e2e_test.dart
///   /mnt/c/Android/Sdk/platform-tools/adb.exe install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d | grep E2E-1136
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E1136TapApp());
}

/// Sales repository stub with the SAME shape the #947/#1132 harnesses use,
/// except `saveSale` really persists invoice + items into the Floor database
/// (via the REAL `SalesMapper` → DAO write path), so the local redemption
/// exists in `invoices` exactly like a committed offline sale would.
class _PersistingSalesRepository implements SalesRepository {
  _PersistingSalesRepository(this._db);
  final AppDatabase _db;
  int _nextNumber = 1;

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
    // In-memory harness DB only: a synthetic unique number (never a DGI
    // series) keeps the unique invoice_number index happy across the
    // several checkouts this runner commits.
    final persisted = invoice.copyWith(number: 'E2E1136-${_nextNumber++}');
    await _db.invoiceDao.insertInvoice(SalesMapper.toInvoiceEntity(persisted));
    await _db.invoiceItemDao.insertItems(
      items.map(SalesMapper.toItemEntity).toList(growable: false),
    );
    lastSavedInvoice = persisted;
    lastSavedItems = items;
    lastSavedPayments = payments;
  }

  @override
  Future<Invoice?> getInvoiceById(String id) async {
    final entity = await _db.invoiceDao.getInvoiceById(id);
    return entity == null ? null : SalesMapper.toInvoiceDomain(entity);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'owner-s23-1136',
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

class _HardwareE2E1136TapApp extends StatefulWidget {
  const _HardwareE2E1136TapApp();

  @override
  State<_HardwareE2E1136TapApp> createState() => _HardwareE2E1136TapAppState();
}

class _HardwareE2E1136TapAppState extends State<_HardwareE2E1136TapApp> {
  static const String _promoMonthBearerId = 'promo-mensual-1136';
  static const String _promoMonthBearerCode = 'MENSUAL1136';
  static const String _promoMonthGlobalId = 'promo-global-1136';
  static const String _aguaProductId = 'p-agua-1136';
  static const String _aguaProductName = 'Agua Fresca';
  static const String _refrescoProductId = 'p-refresco-1136';
  static const String _refrescoProductName = 'Refresco Natural';
  static const String _promoAccumulatedId = 'promo-acumulada-1136';
  static const String _promoAccumulatedCode = 'ACUMULADA1136';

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
      debugPrint('[E2E-1136][FLUTTER_ERROR] ${details.exceptionAsString()}');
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
    debugPrint('[E2E-1136] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  void _assert(bool condition, String step, String label) {
    if (!condition) {
      throw StateError('[$step] Assertion failed: $label');
    }
    _log('[E2E-1136-$step][PASS] $label');
  }

  /// Polls a read-only probe until it holds (the sale-commit path refreshes
  /// the window usage cache fire-and-forget; the poll waits for the async
  /// boundary instead of sleeping blindly). Never mutates state.
  Future<void> _pollUntil(
    String step,
    String what,
    Future<bool> Function() probe, {
    int attempts = 50,
    int delayMs = 100,
  }) async {
    for (var i = 0; i < attempts; i++) {
      if (await probe()) return;
      await Future<void>.delayed(Duration(milliseconds: delayMs));
    }
    throw StateError('[$step] Condition not met within timeout: $what');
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

  String? _textOfKey(Key key) {
    final matches = _findAllElements((el) {
      final w = el.widget;
      return w is Text && w.key == key;
    });
    if (matches.isEmpty) return null;
    return (matches.first.widget as Text).data;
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

  Future<void> _applyBearerCode(String code) async {
    await _typeIntoField(const Key('cart_promotion_code_field'), code);
    await _tapKey(const Key('cart_apply_promotion_code'));
  }

  Future<void> _runAll() async {
    try {
      final db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
      _db = db;

      // ---- Seed (real Floor SQLite, schema 90) -------------------------
      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'ins-agua-1136',
          name: 'Agua Saborizada',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 12,
        ),
        InsumoEntity(
          id: 'ins-refresco-1136',
          name: 'Refresco Saborizado',
          consumptionUom: 'UND',
          stock: 50,
          averageCost: 10,
        ),
      ]);
      // C$ 120.00 -> 20% bearer discount = C$ 24.00; C$ 100.00 -> 10% global
      // discount = C$ 10.00.
      await db.productDao.insertProducts([
        ProductEntity(
          id: _aguaProductId,
          name: _aguaProductName,
          uom: 'UND',
          stock: 40,
          averageCost: 12,
          sellPrice: 120,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-agua-1136',
          insumoId: 'ins-agua-1136',
        ),
        ProductEntity(
          id: _refrescoProductId,
          name: _refrescoProductName,
          uom: 'UND',
          stock: 40,
          averageCost: 10,
          sellPrice: 100,
          productType: 'SIMPLE',
          mappingVersionId: 'mv-refresco-1136',
          insumoId: 'ins-refresco-1136',
        ),
      ]);

      // S8/D7: month-window bearer promo, cap 1, calendar window (no
      // `max_uses_window_started_at`), fresh cap (used_count 0).
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: _promoMonthBearerId,
          name: 'Convenio Mensual 20%',
          type: 'percentageDiscount',
          code: _promoMonthBearerCode,
          restrictionType: 'bearer',
          discountValue: 20.0,
          usedCount: 0,
          maxUses: 1,
          maxUsesPeriod: 'month',
          isActive: true,
          priority: 10,
        ),
      );

      // S8/D7: same window semantics for the NON-bearer (by-id) path:
      // a global promo targeted at the refresco so it never pollutes the
      // bearer carts; its redemption must travel as applied_promotion_ids.
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: _promoMonthGlobalId,
          name: 'Global Mensual Refresco 10%',
          type: 'percentageDiscount',
          restrictionType: 'global',
          targetProductId: _refrescoProductId,
          discountValue: 10.0,
          usedCount: 0,
          maxUses: 1,
          maxUsesPeriod: 'month',
          isActive: true,
          priority: 5,
        ),
      );

      // D3 regression pin (#947 semantics): accumulated cap (max_uses_period
      // null), already consumed (used_count == max_uses) -> still rejected.
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: _promoAccumulatedId,
          name: 'Convenio Acumulado Agotado 20%',
          type: 'percentageDiscount',
          code: _promoAccumulatedCode,
          restrictionType: 'bearer',
          discountValue: 20.0,
          usedCount: 1,
          maxUses: 1,
          maxUsesPeriod: null,
          isActive: true,
        ),
      );

      // Terminal fiscal config: processSale refuses to sell without the
      // exchange rates, the DGI series and the tax regime configured.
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

      final salesRepo = _PersistingSalesRepository(db);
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

      // ---- 01. Baseline --------------------------------------------------
      _assert(vm.selectedCustomer == null, '01', 'No customer selected on S23');
      _assert(
        vm.promotions.length == 3,
        '01',
        'All three seeded promotions loaded through the real '
        'loadPromotions path (got ${vm.promotions.length})',
      );
      _assert(
        vm.promoDiscounts == 0.0,
        '01',
        'No promotion discounts with an empty cart',
      );

      final monthWindowStart = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'month',
      );
      _assert(monthWindowStart != null, '01', 'Month window resolves a start');
      Future<int?> monthWindowCount(String promotionId, String code) =>
          db.invoiceDao.countInvoicesInPromotionWindow(
            monthWindowStart!,
            promotionId,
            code,
          );
      _assert(
        (await monthWindowCount(_promoMonthBearerId, _promoMonthBearerCode)) ==
            0,
        '01',
        'Bearer month-cap promo window counter starts at 0',
      );
      _assert(
        (await monthWindowCount(_promoMonthGlobalId, '')) == 0,
        '01',
        'Global month-cap promo window counter starts at 0',
      );

      // ---- 02. First redemption: bearer month-cap promo applies ----------
      await _tapText(_aguaProductName);
      _assert(
        vm.cart.any((item) => item.productId == _aguaProductId),
        '02',
        'Tapped product card added to cart on S23',
      );
      _assert(
        (vm.grossSubtotal - 120.0).abs() < 0.001,
        '02',
        'Cart gross subtotal is C\$ 120.00 on S23',
      );
      await _applyBearerCode(_promoMonthBearerCode);
      _assert(
        vm.promotionCodeError == null,
        '02',
        'First redemption within the window applies (no error copy)',
      );
      _assert(
        (vm.promoDiscounts - 24.0).abs() < 0.001,
        '02',
        'First redemption applies the 20% discount '
        '(${vm.promoDiscounts.toStringAsFixed(2)})',
      );
      _assert(
        vm.presentedPromotionCodes.contains(_promoMonthBearerCode),
        '02',
        'Bearer code registered in presentedPromotionCodes',
      );
      _assert(
        _hasText('Promociones') && _hasText('-C\$ 24.00'),
        '02',
        'Promociones row shows -C\$ 24.00 in the real cart summary',
      );

      // ---- 03. Local redemption registered in invoices --------------------
      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      final invoice1 = salesRepo.lastSavedInvoice;
      _assert(invoice1 != null, '03', 'First sale produced a real invoice');
      _assert(
        invoice1!.appliedPromotionCodes.contains(_promoMonthBearerCode),
        '03',
        'invoice.appliedPromotionCodes carries the bearer redemption '
        '(${invoice1.appliedPromotionCodes})',
      );
      _assert(
        invoice1.appliedPromotionIds.isEmpty,
        '03',
        'Bearer redemption does NOT travel as appliedPromotionIds (D1)',
      );
      final invoice1Id = invoice1.id;
      final rawRow1 = (await db.database.rawQuery(
        'SELECT applied_promotion_ids, applied_promotion_codes, created_at '
        'FROM invoices WHERE id = ?',
        [invoice1Id],
      )).single;
      _assert(
        (rawRow1['applied_promotion_codes'] as String?)!
            .contains(_promoMonthBearerCode),
        '03',
        'Local invoices row persisted applied_promotion_codes '
        '(canje local registrado, got: '
        '${rawRow1['applied_promotion_codes']})',
      );
      await _pollUntil(
        '03',
        'bearer month window counter == 1 after the committed sale',
        () async => (await monthWindowCount(
          _promoMonthBearerId,
          _promoMonthBearerCode,
        )) == 1,
      );
      _assert(true, '03', 'Window counter reads 1 after the committed sale');
      // The sale-commit path refreshes the window usage fire-and-forget;
      // reload through the real sync-delta path so the next gate evaluation
      // is deterministic against the refreshed count.
      await vm.loadPromotions();
      await _settle(200);

      // ---- 04. Second attempt within the SAME window is rejected ---------
      await _tapText(_aguaProductName);
      _assert(
        vm.cart.any((item) => item.productId == _aguaProductId),
        '04',
        'Second cart loaded with the product for the same-window retry',
      );
      _assert(
        vm.promoDiscounts == 0.0,
        '04',
        'Fresh cart starts with no discounts',
      );
      await _applyBearerCode(_promoMonthBearerCode);
      final rejectedCopy = _textOfKey(const Key('cart_promotion_code_error'));
      _assert(
        rejectedCopy ==
            'El código «$_promoMonthBearerCode» agotó su cupo de usos',
        '04',
        'Same-window retry shows exactly "El código '
        '«$_promoMonthBearerCode» agotó su cupo de usos" (got: $rejectedCopy)',
      );
      _assert(
        vm.promoDiscounts == 0.0,
        '04',
        'Same-window retry applies NO discount (local window count 1 >= '
        'max_uses 1)',
      );
      _assert(
        !vm.presentedPromotionCodes.contains(_promoMonthBearerCode),
        '04',
        'Rejected code is not registered in presentedPromotionCodes',
      );
      _assert(
        !_hasText('Promociones'),
        '04',
        'No Promociones row in the cart summary after the rejected code',
      );

      // ---- 05. Rollover: window passed -> cap renewed ---------------------
      final backdatedMs = monthWindowStart! - const Duration(days: 1)
          .inMilliseconds;
      await db.database.rawUpdate(
        'UPDATE invoices SET created_at = ? WHERE id = ?',
        [backdatedMs, invoice1Id],
      );
      await vm.loadPromotions();
      _assert(
        (await monthWindowCount(_promoMonthBearerId, _promoMonthBearerCode)) ==
            0,
        '05',
        'Local window count is 0 after the invoice left the window '
        '(rollover)',
      );
      await _applyBearerCode(_promoMonthBearerCode);
      _assert(
        vm.promotionCodeError == null,
        '05',
        'Rollover: the promo applies again after the window passed',
      );
      _assert(
        (vm.promoDiscounts - 24.0).abs() < 0.001,
        '05',
        'Rollover: renewed cap applies the 20% discount again '
        '(${vm.promoDiscounts.toStringAsFixed(2)})',
      );

      // ---- 06. Second sale commits INSIDE the window ----------------------
      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      final invoice2 = salesRepo.lastSavedInvoice;
      _assert(invoice2 != null, '06', 'Rollover sale produced a real invoice');
      _assert(
        invoice2!.appliedPromotionCodes.contains(_promoMonthBearerCode),
        '06',
        'Rollover invoice carries the bearer redemption again',
      );
      await _pollUntil(
        '06',
        'bearer month window counter == 1 (only the new sale is in-window)',
        () async => (await monthWindowCount(
          _promoMonthBearerId,
          _promoMonthBearerCode,
        )) == 1,
      );
      _assert(
        true,
        '06',
        'Window counter reads 1: the backdated invoice no longer counts and '
        'the fresh one does',
      );
      await vm.loadPromotions();
      await _settle(500);
      final invoice2Id = invoice2.id;
      final invoice2CreatedAtMs = (await db.database.rawQuery(
        'SELECT created_at FROM invoices WHERE id = ?',
        [invoice2Id],
      )).single['created_at'] as int;

      // ---- 07. Explicit renewal: window start AFTER the redemption -------
      final renewalIso = DateTime.now().toUtc().toIso8601String();
      _assert(
        invoice2CreatedAtMs <
            DateTime.tryParse(renewalIso)!.millisecondsSinceEpoch,
        '07',
        'Renewal start is strictly after the local redemption '
        '(posterior al canje local)',
      );
      await db.promotionDao.savePromotion(
        PromotionEntity(
          id: _promoMonthBearerId,
          name: 'Convenio Mensual 20%',
          type: 'percentageDiscount',
          code: _promoMonthBearerCode,
          restrictionType: 'bearer',
          discountValue: 20.0,
          usedCount: 1,
          maxUses: 1,
          maxUsesPeriod: 'month',
          maxUsesWindowStartedAt: renewalIso,
          isActive: true,
          priority: 10,
        ),
      );
      await vm.loadPromotions();
      final renewedWindowStart = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'month',
        maxUsesWindowStartedAtIso: renewalIso,
      );
      _assert(
        renewedWindowStart != null && renewedWindowStart > monthWindowStart,
        '07',
        'Renewal moved the effective window start forward (GREATEST rule)',
      );
      _assert(
        (await db.invoiceDao.countInvoicesInPromotionWindow(
              renewedWindowStart!,
              _promoMonthBearerId,
              _promoMonthBearerCode,
            )) ==
            0,
        '07',
        'Window count is 0 right after the explicit renewal (within the SAME '
        'month)',
      );
      await _tapText(_aguaProductName);
      await _applyBearerCode(_promoMonthBearerCode);
      _assert(
        vm.promotionCodeError == null,
        '07',
        'Explicit renewal: the promo applies again in the same month',
      );
      _assert(
        (vm.promoDiscounts - 24.0).abs() < 0.001,
        '07',
        'Explicit renewal: renewed cap applies the 20% discount '
        '(${vm.promoDiscounts.toStringAsFixed(2)})',
      );

      // ---- 08. By-id (global) promo: first redemption applies -------------
      vm.clearCart();
      await _settle(200);
      await _tapText(_refrescoProductName);
      _assert(
        vm.cart.any((item) => item.productId == _refrescoProductId),
        '08',
        'Refresco card tapped into a fresh cart',
      );
      _assert(
        (vm.promoDiscounts - 10.0).abs() < 0.001,
        '08',
        'Global month-cap promo applies automatically with no code '
        '(${vm.promoDiscounts.toStringAsFixed(2)})',
      );
      await vm.processSale([PaymentMethod.cash]);
      await _settle(300);
      final invoice3 = salesRepo.lastSavedInvoice;
      _assert(invoice3 != null, '08', 'Global sale produced a real invoice');
      _assert(
        invoice3!.appliedPromotionIds.length == 1 &&
            invoice3.appliedPromotionIds.single == _promoMonthGlobalId,
        '08',
        'invoice.appliedPromotionIds carries the by-id redemption '
        '(${invoice3.appliedPromotionIds})',
      );
      _assert(
        invoice3.appliedPromotionCodes.isEmpty,
        '08',
        'By-id redemption carries no bearer codes '
        '(${invoice3.appliedPromotionCodes})',
      );
      await _pollUntil(
        '08',
        'global month window counter == 1 (applied_promotion_ids branch)',
        () async => (await monthWindowCount(_promoMonthGlobalId, '')) == 1,
      );
      _assert(
        true,
        '08',
        'Window counter reads 1 through the applied_promotion_ids branch',
      );
      await vm.loadPromotions();
      await _settle(200);

      // ---- 09. By-id promo: second attempt in-window is blocked -----------
      vm.clearCart();
      await _settle(200);
      await _tapText(_refrescoProductName);
      _assert(
        vm.promoDiscounts == 0.0,
        '09',
        'By-id second attempt within the same window applies NO discount '
        '(local window count 1 >= max_uses 1)',
      );
      _assert(
        !_hasText('Promociones'),
        '09',
        'No Promociones row after the by-id promo is capped',
      );

      // ---- 10. D3 regression: accumulated cap (period null) ---------------
      vm.clearCart();
      await _settle(200);
      await _tapText(_aguaProductName);
      await _applyBearerCode(_promoAccumulatedCode);
      final accumulatedCopy = _textOfKey(
        const Key('cart_promotion_code_error'),
      );
      _assert(
        accumulatedCopy ==
            'El código «$_promoAccumulatedCode» agotó su cupo de usos',
        '10',
        'D3: accumulated promo (period null) exhausted by used_count still '
        'shows "El código «$_promoAccumulatedCode» agotó su cupo de usos" '
        '(got: $accumulatedCopy)',
      );
      _assert(
        vm.promoDiscounts == 0.0,
        '10',
        'D3: accumulated exhausted promo applies NO discount',
      );

      // ---- Reset + result -------------------------------------------------
      _assert(_capturedErrors.isEmpty, '99', 'Zero FlutterErrors captured');

      debugPrint(
        '[E2E-1136][RESET] in-memory Floor database closed with the process; '
        'the device persistent database was never opened by this harness; '
        'test promotions/invoices live only in the ephemeral runner process',
      );
      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-1136][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-1136][FAIL] $e\n$st');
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
        appBar: AppBar(title: Text('E2E #1136 Tap: $_status')),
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
