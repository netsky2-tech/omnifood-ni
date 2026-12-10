import 'dart:io';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/sales/restaurant_area_entity.dart';
import 'package:pos_app/data/models/sales/restaurant_table_entity.dart';
import 'package:pos_app/data/models/user_entity.dart';
import 'package:pos_app/domain/models/fulfillment/fulfillment_checkout_context.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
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
import 'package:pos_app/main.dart';
import 'package:pos_app/presentation/features/sales/view_models/sale_view_model.dart';
import 'package:pos_app/ui/features/sales/sale_view.dart';
import 'package:provider/provider.dart';

/// Real Android Tap-Driven Hardware E2E Runner for Issue #777 (Merge, Transfer,
/// Split & Recall of Open Accounts on Samsung Galaxy S23 ARM64, backed by real
/// Floor SQLite `AppDatabase`, real `SaleViewModel`, and real pointer taps).
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E777TapApp());
}

class _StubSalesRepository implements SalesRepository {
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

class _StubInventoryRepository implements InventoryRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _StubAuthRepository implements AuthRepository {
  @override
  Future<User?> getCurrentUser() async => const User(
        id: 'owner-1',
        name: 'Owner S23',
        role: UserRole.owner,
        isActive: true,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _HardwareE2E777TapApp extends StatefulWidget {
  const _HardwareE2E777TapApp();

  @override
  State<_HardwareE2E777TapApp> createState() => _HardwareE2E777TapAppState();
}

class _HardwareE2E777TapAppState extends State<_HardwareE2E777TapApp> {
  final GlobalKey<NavigatorState> _navKey = GlobalKey<NavigatorState>();
  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;

  String _status = 'RUNNING';
  AppDatabase? _db;
  int _nextPointer = 1;

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      _capturedErrors.add(details);
      debugPrint('[E2E-777][FLUTTER_ERROR] ${details.exceptionAsString()}');
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => _runAll());
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    _db?.close();
    super.dispose();
  }

  void _log(String msg) {
    debugPrint('[E2E-777] $msg');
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

  Future<void> _settle([int ms = 450]) async {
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

  Future<void> _tapElement(Element el, String label) async {
    await Scrollable.ensureVisible(
      el,
      alignment: 0.5,
      duration: Duration.zero,
    );
    await _settle(150);
    final ro = el.findRenderObject();
    if (ro is! RenderBox || !ro.hasSize) {
      throw StateError('No RenderBox for tap [$label]');
    }
    final logicalCenter = ro.localToGlobal(ro.size.center(Offset.zero));
    final viewId = View.of(el).viewId;
    final hitResult = HitTestResult();
    RendererBinding.instance.hitTestInView(hitResult, logicalCenter, viewId);
    final hitSummary = hitResult.path
        .take(4)
        .map((e) => e.target.runtimeType.toString())
        .join(' -> ');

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
    final upTime = baseTime + const Duration(milliseconds: 40);
    GestureBinding.instance.handlePointerEvent(
      PointerUpEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: upTime,
      ),
    );
    GestureBinding.instance.handlePointerEvent(
      PointerRemovedEvent(
        pointer: pointer,
        position: logicalCenter,
        timeStamp: upTime,
      ),
    );
    _log('[TAP] $label @ (${logicalCenter.dx.toStringAsFixed(0)}, ${logicalCenter.dy.toStringAsFixed(0)}) hit=[$hitSummary]');
    await _settle(600);
  }

  Future<void> _tapText(String text, {bool last = false}) async {
    final els = _findAllElements(
      (el) => el.widget is Text && (el.widget as Text).data == text,
    );
    if (els.isEmpty) {
      throw StateError('Text not found for tap: "$text"');
    }
    await _tapElement(last ? els.last : els.first, 'Text("$text")');
  }

  Future<void> _tapAccountMenu(String accountName) async {
    final listTiles = _findAllElements((el) => el.widget is ListTile);
    for (final tile in listTiles) {
      var hasAccount = false;
      Element? menuIcon;
      void walk(Element child) {
        if (child.widget is Text && (child.widget as Text).data == accountName) {
          hasAccount = true;
        }
        if (child.widget is IconButton &&
            (child.widget as IconButton).tooltip == 'Acciones de cuenta') {
          menuIcon = child;
        }
        child.visitChildren(walk);
      }

      tile.visitChildren(walk);
      if (hasAccount && menuIcon != null) {
        await _tapElement(menuIcon!, 'Menu("$accountName")');
        return;
      }
    }
    throw StateError('Account menu not found for "$accountName"');
  }

  Future<void> _runAll() async {
    try {
      final dir = await getApplicationDocumentsDirectory();
      final dbPath =
          '${dir.path}/e2e_777_tap_${DateTime.now().millisecondsSinceEpoch}.db';
      if (await File(dbPath).exists()) {
        await File(dbPath).delete();
      }

      _db = await $FloorAppDatabase.databaseBuilder(dbPath).build();
      final db = _db!;
      final tableOrderService = TableOrderService(db);

      await db.restaurantAreaDao.insertAreas([
        RestaurantAreaEntity(id: 'area-1', name: 'Salón', displayOrder: 1),
      ]);
      await db.restaurantTableDao.insertTables([
        RestaurantTableEntity(
          id: 'tbl-3',
          areaId: 'area-1',
          tableNumber: '3',
          capacity: 4,
          status: 'DISPONIBLE',
        ),
        RestaurantTableEntity(
          id: 'tbl-4',
          areaId: 'area-1',
          tableNumber: '4',
          capacity: 4,
          status: 'DISPONIBLE',
        ),
      ]);
      await db.userDao.insertUsers([
        UserEntity(
          id: 'w-1',
          name: 'Juan Mesero',
          role: 'WAITER',
          pinHash: 'h',
          isActive: true,
        ),
        UserEntity(
          id: 'w-2',
          name: 'María Mesera',
          role: 'WAITER',
          pinHash: 'h',
          isActive: true,
        ),
      ]);

      await tableOrderService.parkOrder(
        name: 'Cuenta A',
        tableId: 'tbl-3',
        areaId: 'area-1',
        waiterId: 'w-1',
        waiterName: 'Juan Mesero',
        isGlobalTaxExempt: true,
        items: const [
          CartItem(
            productId: 'p1',
            productName: 'Café',
            quantity: 2,
            unitPrice: 50,
            taxRate: 0.15,
          ),
        ],
      );
      await tableOrderService.parkOrder(
        name: 'Cuenta B',
        tableId: 'tbl-4',
        areaId: 'area-1',
        items: const [
          CartItem(
            productId: 'p2',
            productName: 'Tostada',
            quantity: 1,
            unitPrice: 75,
            taxRate: 0.15,
          ),
        ],
      );
      await tableOrderService.parkOrder(
        name: 'Cuenta C',
        items: const [
          CartItem(
            productId: 'p3',
            productName: 'Jugo',
            quantity: 1,
            unitPrice: 45,
            taxRate: 0.15,
          ),
        ],
      );

      final saleVm = SaleViewModel(
        _StubSalesRepository(),
        _StubInventoryRepository(),
        _StubAuthRepository(),
        db,
        tableOrderService,
        false,
        TenantConfigService(db.localConfigDao),
        KitchenOrderService(db),
        PrinterConfigService(db.localConfigDao),
      );
      await saleVm.loadHoldTickets();
      _log('[SEED] 3 open accounts loaded into SaleViewModel');

      final navContext = _navKey.currentContext;
      if (navContext == null) {
        throw StateError('Navigator context is null');
      }

      // Open RecallTicketsDialog just like SaleView does
      // ignore: unawaited_futures
      showDialog<void>(
        context: navContext,
        builder: (_) => ChangeNotifierProvider<SaleViewModel>.value(
          value: saleVm,
          child: const RecallTicketsDialog(),
        ),
      );
      await _settle(500);

      _assert(_hasText('Ventas en Espera'), 'RecallTicketsDialog opened');
      _assert(_hasText('Cuenta A') && _hasText('Cuenta B') && _hasText('Cuenta C'),
          'All 3 open accounts visible');

      // 1. MERGE A + B + C via real taps
      await _tapAccountMenu('Cuenta A');
      await _tapText('Fusionar cuentas');
      _assert(_hasText('Fusionar Cuentas'), 'MergeAccountsDialog opened');

      await _tapText('Cuenta B', last: true);
      await _tapText('Cuenta C', last: true);
      _assert(_hasText('Total combinado: C\$ 220.00'),
          'Merge preview shows C\$ 220.00');
      await _tapText('FUSIONAR');

      _assert(!_hasText('Cuenta B') && !_hasText('Cuenta C'),
          'Merged accounts B and C removed from UI');
      _assert(_hasText('C\$ 220.00'), 'Cuenta A UI updated to C\$ 220.00');
      _assert(
        (await db.restaurantTableDao.getTableById('tbl-4'))?.status ==
            'DISPONIBLE',
        'Mesa 4 released in SQLite after merge',
      );

      // 2. TRANSFER Cuenta A (Mesa 3 -> Mesa 4, waiter -> María Mesera) via real taps
      await _tapAccountMenu('Cuenta A');
      await _tapText('Transferir cuenta');
      await _settle(300);
      _assert(_hasText('Transferir "Cuenta A"'), 'TransferAccountDialog opened');

      await _tapText('Mesa 3 (Cap. 4)');
      await _tapText('Mesa 4 (Cap. 4)', last: true);
      await _tapText('Juan Mesero (WAITER)');
      await _tapText('María Mesera (WAITER)', last: true);
      await _tapText('TRANSFERIR');

      _assert(_hasText('Mesero: María Mesera', contains: true),
          'UI shows updated waiter María Mesera');
      _assert(
        (await db.restaurantTableDao.getTableById('tbl-3'))?.status ==
            'DISPONIBLE',
        'Mesa 3 released in SQLite after transfer',
      );
      _assert(
        (await db.restaurantTableDao.getTableById('tbl-4'))?.status ==
            'OCUPADA',
        'Mesa 4 occupied in SQLite after transfer',
      );

      // 3. SPLIT Cuenta A into Cuenta A (1) [100] + Cuenta A (2) [120] via real taps
      await _tapAccountMenu('Cuenta A');
      await _tapText('Dividir cuenta');
      _assert(_hasText('Dividir Cuenta'), 'SplitAccountDialog opened');

      await _tapText('1.0x Tostada');
      await _tapText('1.0x Jugo');
      _assert(
        _hasText('Cuenta 1: C\$ 100.00') && _hasText('Cuenta 2: C\$ 120.00'),
        'Split live subtotals show 100.00 and 120.00',
      );
      await _tapText('DIVIDIR');

      _assert(
        _hasText('Cuenta A (1)') && _hasText('Cuenta A (2)'),
        'Both split accounts visible in RecallTicketsDialog',
      );
      _assert(
        _hasText('C\$ 100.00') && _hasText('C\$ 120.00'),
        'Split totals C\$ 100.00 and C\$ 120.00 visible in UI',
      );

      // 4. RECALL Cuenta A (2) via tap
      await _tapText('Cuenta A (2)');
      _assert(
        saleVm.activeLoadedHoldTicket?.name == 'Cuenta A (2)' &&
            saleVm.cart.length == 2,
        'Tapped Cuenta A (2) recalled into SaleViewModel cart (2 items)',
      );

      _assert(_capturedErrors.isEmpty, 'Zero FlutterErrors captured on S23');

      if (mounted) {
        setState(() => _status = 'ALL_PASSED');
      }
      debugPrint('[E2E-777][RESULT] ALL_PASSED');
    } catch (e, st) {
      debugPrint('[E2E-777][FAIL] $e\n$st');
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
    return MaterialApp(
      navigatorKey: _navKey,
      theme: buildNhilosPosTheme(),
      home: Scaffold(
        appBar: AppBar(title: Text('E2E #777 Tap: $_status')),
        body: ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: _logs.length,
          itemBuilder: (_, idx) => Text(_logs[idx]),
        ),
      ),
    );
  }
}
