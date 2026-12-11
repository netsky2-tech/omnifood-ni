import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/domain/models/config/tenant_operation_mode.dart';
import 'package:pos_app/domain/models/kitchen/kds_dispatch_mode.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/models/sales/hold_ticket.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/services/kitchen/kitchen_order_service.dart';
import 'package:pos_app/ui/features/kitchen/kitchen_display_view.dart';
import 'package:pos_app/ui/features/kitchen/kitchen_display_view_model.dart';
import 'package:provider/provider.dart';

/// Real Android Hardware E2E Runner for Issue #993 (Part 1: Topology-driven
/// KDS auto-dispatch in FOODPARK_QSR vs explicit dispatch in RESTAURANT,
/// backed by real Floor SQLite `AppDatabase`, no mocks).
///
/// Build & run on attached Android device:
///   flutter build apk --debug -t integration_test/kds_993_s23_hardware_e2e_test.dart
///   adb -s R5CWB2LQJDJ install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb -s R5CWB2LQJDJ logcat -c && adb -s R5CWB2LQJDJ shell am start -n com.nhilos.pos_app/.MainActivity
///   adb -s R5CWB2LQJDJ logcat -d -s flutter
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E993App());
}

class _HardwareE2E993App extends StatefulWidget {
  const _HardwareE2E993App();

  @override
  State<_HardwareE2E993App> createState() => _HardwareE2E993AppState();
}

class _HardwareE2E993AppState extends State<_HardwareE2E993App> {
  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;

  String _status = 'RUNNING';
  KitchenDisplayViewModel? _vm;
  AppDatabase? _db;
  String? _dbPath;

  void _log(String msg) {
    debugPrint('[KDS_993_S23_E2E] $msg');
    _logs.add(msg);
  }

  void _assert(bool condition, String message) {
    if (!condition) {
      throw AssertionError(message);
    }
  }

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      _capturedErrors.add(details);
      _log('FLUTTER_ERROR: ${details.exceptionAsString()}');
      _previousOnError?.call(details);
    };
    _run();
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    _vm?.dispose();
    _db?.close();
    if (_dbPath != null) {
      final f = File(_dbPath!);
      if (f.existsSync()) {
        f.deleteSync();
      }
    }
    super.dispose();
  }

  Future<void> _run() async {
    try {
      final dir = await getTemporaryDirectory();
      _dbPath =
          '${dir.path}/kds_993_s23_${DateTime.now().millisecondsSinceEpoch}.db';
      final db = await $FloorAppDatabase.databaseBuilder(_dbPath!).build();
      _db = db;

      final configService = TenantConfigService(db.localConfigDao);
      final kitchenService = KitchenOrderService(db);
      final vm = KitchenDisplayViewModel(
        kitchenOrderService: kitchenService,
        tenantConfigService: configService,
        autoStartTimer: false,
      );
      _vm = vm;

      // --- Scenario A: FOODPARK_QSR (30 tickets, auto-dispatch on complete) ---
      await configService.setOperationMode(TenantOperationMode.foodparkQsr);
      await vm.loadOrders();
      _assert(
        vm.dispatchMode == KdsDispatchMode.autoDispatchOnComplete && vm.isAutoDispatch,
        'Expected FOODPARK_QSR to default to autoDispatchOnComplete',
      );

      final sendWatch = Stopwatch()..start();
      for (var i = 1; i <= 30; i++) {
        await kitchenService.sendDirectSaleToKitchen(
          invoiceId: 'inv-qsr-$i',
          invoiceNumber: '001-001-01-${i.toString().padLeft(8, '0')}',
          buzzerNumber: '$i',
          items: [
            CartItem(
              productId: 'prod-burger',
              productName: 'Burger QSR #$i',
              quantity: 1,
              unitPrice: 150,
              taxRate: 0.15,
            ),
          ],
        );
      }
      sendWatch.stop();

      final loadWatch = Stopwatch()..start();
      await vm.loadOrders();
      loadWatch.stop();

      _assert(vm.orders.length == 30, 'Expected 30 active orders, got ${vm.orders.length}');
      for (var i = 0; i < 30; i++) {
        _assert(
          vm.orders[i].tableName == 'Buzzer #${i + 1}',
          'Order mismatch at index $i: ${vm.orders[i].tableName}',
        );
      }
      _log(
        'FOODPARK_QSR 30 tickets sent in ${sendWatch.elapsedMilliseconds}ms, '
        'loaded in ${loadWatch.elapsedMilliseconds}ms',
      );

      final completeWatch = Stopwatch()..start();
      final qsrIds = vm.orders.map((o) => o.id).toList(growable: false);
      for (final id in qsrIds) {
        await vm.completeOrder(id);
      }
      completeWatch.stop();

      _assert(
        vm.orders.isEmpty,
        'Expected 0 active orders after auto-dispatch, got ${vm.orders.length}',
      );
      _assert(
        vm.completedTodayCount == 30,
        'Expected completedTodayCount=30, got ${vm.completedTodayCount}',
      );
      _log(
        'FOODPARK_QSR 30 tickets auto-dispatched in ${completeWatch.elapsedMilliseconds}ms; '
        'active=${vm.orders.length}, completedToday=${vm.completedTodayCount}',
      );

      // Item-level auto-dispatch on multi-item order
      final multiOrders = await kitchenService.sendDirectSaleToKitchen(
        invoiceId: 'inv-qsr-multi',
        invoiceNumber: '001-001-01-00000099',
        buzzerNumber: '99',
        items: const [
          CartItem(
            productId: 'p1',
            productName: 'Tacos',
            quantity: 1,
            unitPrice: 100,
            taxRate: 0.15,
          ),
          CartItem(
            productId: 'p2',
            productName: 'Papas',
            quantity: 1,
            unitPrice: 60,
            taxRate: 0.15,
          ),
        ],
      );
      final multiOrder = multiOrders.single;
      await vm.loadOrders();
      _assert(vm.orders.length == 1, 'Expected 1 multi-item order');
      await vm.markItemReady(multiOrder.id, multiOrder.items[0].id);
      _assert(vm.orders.length == 1, 'Order should stay active after 1st item');
      await vm.markItemReady(multiOrder.id, multiOrder.items[1].id);
      _assert(vm.orders.isEmpty, 'Order should auto-dispatch after last item');
      _log('FOODPARK_QSR item-level auto-dispatch verified (completedToday=${vm.completedTodayCount})');

      // --- Scenario B: RESTAURANT (Explicit dispatch lifecycle) ---
      await configService.setOperationMode(TenantOperationMode.restaurant);
      await vm.loadOrders();
      _assert(
        vm.dispatchMode == KdsDispatchMode.explicitDispatch && !vm.isAutoDispatch,
        'Expected RESTAURANT to default to explicitDispatch',
      );

      final restOrders = await kitchenService.sendTicketToKitchen(
        ticket: HoldTicket(
          id: 'hold-mesa-4',
          name: 'Mesa 4',
          tableId: 'tbl-4',
          createdAt: DateTime.now(),
          updatedAt: DateTime.now(),
          items: const [
            CartItem(
              productId: 'p-steak',
              productName: 'Churrasco',
              quantity: 1,
              unitPrice: 350,
              taxRate: 0.15,
            ),
          ],
        ),
      );
      final restOrder = restOrders.single;
      await vm.loadOrders();
      _assert(vm.orders.length == 1, 'Expected 1 restaurant order');

      await vm.startPreparation(restOrder.id);
      _assert(vm.orders.single.status == 'EN_PREPARACION', 'Expected EN_PREPARACION');

      await vm.markOrderReady(restOrder.id);
      _assert(
        vm.orders.length == 1 && vm.orders.single.status == 'LISTO',
        'Expected RESTAURANT order to stay in LISTO until explicit bump',
      );

      await vm.bumpOrder(restOrder.id);
      _assert(vm.orders.isEmpty, 'Expected RESTAURANT order to clear after bumpOrder');
      _log('RESTAURANT explicit lifecycle verified (PENDIENTE -> EN_PREPARACION -> LISTO -> ENTREGADO)');

      if (mounted) {
        setState(() => _status = 'PASS');
      }
      await Future<void>.delayed(const Duration(milliseconds: 300));
      _assert(_capturedErrors.isEmpty, 'Captured ${_capturedErrors.length} FlutterError(s)');
      _log('PASS');
    } catch (e, st) {
      _log('FAIL: $e\n$st');
      if (mounted) {
        setState(() => _status = 'FAIL: $e');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final vm = _vm;
    return MaterialApp(
      home: vm == null
          ? Scaffold(
              backgroundColor: const Color(0xFF0B1120),
              body: Center(
                child: Text(
                  'KDS #993 S23 E2E: $_status',
                  style: const TextStyle(color: Colors.white, fontSize: 18),
                ),
              ),
            )
          : ChangeNotifierProvider<KitchenDisplayViewModel>.value(
              value: vm,
              child: const KitchenDisplayView(),
            ),
    );
  }
}
