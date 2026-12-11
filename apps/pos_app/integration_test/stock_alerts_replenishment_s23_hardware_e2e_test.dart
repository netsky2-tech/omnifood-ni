import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/daos/inventory/insumo_dao.dart';
import 'package:pos_app/data/mappers/inventory_mapper.dart';
import 'package:pos_app/data/models/inventory/insumo_entity.dart';
import 'package:pos_app/domain/models/inventory/insumo.dart';
import 'package:pos_app/domain/repositories/inventory/inventory_repository.dart';
import 'package:pos_app/main.dart';
import 'package:pos_app/ui/features/inventory/alerts/stock_alerts_view.dart';
import 'package:pos_app/ui/features/inventory/alerts/stock_alerts_view_model.dart';
import 'package:provider/provider.dart';

/// Real Android Hardware E2E Runner for Issue #1021 (Estimated replenishment
/// cost in stock alerts on Samsung Galaxy S23 ARM64, backed by real Floor
/// SQLite `AppDatabase`, no mocks).
///
/// Build & run on attached Android device:
///   flutter build apk --debug -t integration_test/stock_alerts_replenishment_s23_hardware_e2e_test.dart
///   adb install -r build/app/outputs/flutter-apk/app-debug.apk
///   adb logcat -c && adb shell am start -n com.nhilos.pos_app/.MainActivity
///   adb logcat -d -s flutter
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const _HardwareE2E1021App());
}

class _SqliteInsumoInventoryRepository implements InventoryRepository {
  _SqliteInsumoInventoryRepository(this._insumoDao);

  final InsumoDao _insumoDao;

  @override
  Future<List<Insumo>> getActiveInsumos() async {
    final entities = await _insumoDao.findAllActiveInsumos();
    return entities.map(InventoryMapper.toInsumoDomain).toList(growable: false);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _HardwareE2E1021App extends StatefulWidget {
  const _HardwareE2E1021App();

  @override
  State<_HardwareE2E1021App> createState() => _HardwareE2E1021AppState();
}

class _HardwareE2E1021AppState extends State<_HardwareE2E1021App> {
  final List<String> _logs = <String>[];
  final List<FlutterErrorDetails> _capturedErrors = <FlutterErrorDetails>[];
  void Function(FlutterErrorDetails)? _previousOnError;

  String _status = 'RUNNING';
  StockAlertsViewModel? _vm;
  AppDatabase? _db;
  String? _dbPath;

  @override
  void initState() {
    super.initState();
    _previousOnError = FlutterError.onError;
    FlutterError.onError = (FlutterErrorDetails details) {
      _capturedErrors.add(details);
      debugPrint('[E2E-1021][FLUTTER_ERROR] ${details.exceptionAsString()}');
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => _runE2E());
  }

  @override
  void dispose() {
    FlutterError.onError = _previousOnError;
    _db?.close();
    super.dispose();
  }

  void _log(String msg) {
    debugPrint('[E2E-1021] $msg');
    if (mounted) {
      setState(() => _logs.add(msg));
    }
  }

  Future<void> _runE2E() async {
    try {
      final dir = await getApplicationDocumentsDirectory();
      _dbPath =
          '${dir.path}/e2e_1021_${DateTime.now().millisecondsSinceEpoch}.db';
      final db = await $FloorAppDatabase.databaseBuilder(_dbPath!).build();
      _db = db;

      await db.insumoDao.insertInsumos([
        InsumoEntity(
          id: 'e2e-healthy',
          name: 'Arroz Sano',
          consumptionUom: 'kg',
          stock: 50.0,
          averageCost: 100.0,
          stockMin: 10.0,
          parLevel: 60.0,
          isActive: true,
        ),
        InsumoEntity(
          id: 'e2e-coffee',
          name: 'Café Grano',
          consumptionUom: 'kg',
          stock: 4.0,
          averageCost: 150.25,
          stockMin: 5.0,
          parLevel: 20.0,
          isActive: true,
        ),
        InsumoEntity(
          id: 'e2e-uncosted',
          name: 'Canela Sin CPP',
          consumptionUom: 'kg',
          stock: 0.0,
          averageCost: 0.0,
          stockMin: 2.0,
          parLevel: 10.0,
          isActive: true,
        ),
      ]);

      final repo = _SqliteInsumoInventoryRepository(db.insumoDao);
      final vm = StockAlertsViewModel(repo);
      if (mounted) {
        setState(() => _vm = vm);
      }

      // Let StockAlertsView's post-frame loadStockAlerts() finish against SQLite.
      await Future<void>.delayed(const Duration(milliseconds: 800));
      if (vm.alerts.isEmpty) {
        await vm.loadStockAlerts();
      }
      await Future<void>.delayed(const Duration(milliseconds: 300));

      _log(
        'alerts=${vm.totalAlertsCount}, total=${vm.totalEstimatedReplenishmentCostNio}, withoutCost=${vm.itemsWithoutCostCount}, errors=${_capturedErrors.length}',
      );

      if (vm.totalAlertsCount != 2) {
        throw StateError('Expected 2 alerts, got ${vm.totalAlertsCount}');
      }
      if (vm.totalEstimatedReplenishmentCostNio != 2404.0) {
        throw StateError(
          'Expected total 2404.0, got ${vm.totalEstimatedReplenishmentCostNio}',
        );
      }
      if (vm.itemsWithoutCostCount != 1) {
        throw StateError(
          'Expected 1 uncosted item, got ${vm.itemsWithoutCostCount}',
        );
      }
      if (_capturedErrors.isNotEmpty) {
        throw StateError(
          'Captured ${_capturedErrors.length} FlutterErrors: ${_capturedErrors.first.exceptionAsString()}',
        );
      }

      _log('ALL PASSED');
      if (mounted) {
        setState(() => _status = 'PASSED');
      }
    } catch (e, st) {
      _log('FAILED: $e\n$st');
      if (mounted) {
        setState(() => _status = 'FAILED');
      }
    } finally {
      await _db?.close();
      _db = null;
      if (_dbPath != null) {
        final f = File(_dbPath!);
        if (await f.exists()) {
          await f.delete();
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      theme: buildNhilosPosTheme(),
      home: _vm == null
          ? Scaffold(
              body: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const CircularProgressIndicator(),
                    const SizedBox(height: 12),
                    Text('E2E #1021 ($_status)'),
                  ],
                ),
              ),
            )
          : ChangeNotifierProvider<StockAlertsViewModel>.value(
              value: _vm!,
              child: const StockAlertsView(),
            ),
    );
  }
}
