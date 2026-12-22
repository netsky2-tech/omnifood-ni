import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/domain/models/config/printer_config.dart';
import 'package:pos_app/domain/services/config/printer_config_service.dart';
import 'package:pos_app/ui/features/config/hardware/hardware_settings_view.dart';
import 'package:pos_app/ui/features/config/hardware/hardware_settings_view_model.dart';
import 'package:provider/provider.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  late AppDatabase database;
  late PrinterConfigService configService;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    configService = PrinterConfigService(database.localConfigDao);
  });

  tearDown(() async {
    await database.close();
  });

  Widget buildHarness(HardwareSettingsViewModel viewModel) {
    return MaterialApp(
      home: ChangeNotifierProvider<HardwareSettingsViewModel>.value(
        value: viewModel,
        child: const HardwareSettingsView(),
      ),
    );
  }

  Future<HardwareSettingsViewModel> createLoadedVm(
    WidgetTester tester, {
    required DriverHardwareProbe probe,
  }) async {
    late HardwareSettingsViewModel vm;
    await tester.runAsync(() async {
      vm = HardwareSettingsViewModel(
        configService: configService,
        driverHardwareProbe: probe,
      );
      await vm.loadConfig();
    });
    return vm;
  }

  testWidgets(
      '#1057: warns when iPosQ80 is selected on incompatible hardware and allows switching to Sin impresora',
      (tester) async {
    final vm = await createLoadedVm(tester, probe: (_) async => false);

    await tester.pumpWidget(buildHarness(vm));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Mostrador'));
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('driver_hardware_incompatible_banner')),
      findsOneWidget,
    );
    expect(find.textContaining('impresora integrada'), findsWidgets);
    expect(
      find.byKey(const Key('switch_to_none_driver_button')),
      findsOneWidget,
    );

    await tester.ensureVisible(
      find.byKey(const Key('switch_to_none_driver_button')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('switch_to_none_driver_button')));
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('driver_hardware_incompatible_banner')),
      findsNothing,
    );
    expect(vm.pendingDriverType, equals(PrinterDriverType.none));
  });

  testWidgets(
      '#1057: hides warning when iPosQ80 is selected on compatible hardware',
      (tester) async {
    final vm = await createLoadedVm(tester, probe: (_) async => true);

    await tester.pumpWidget(buildHarness(vm));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Mostrador'));
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('driver_hardware_incompatible_banner')),
      findsNothing,
    );
  });

  testWidgets(
      '#1057: warns when sunmiV2s is selected on incompatible hardware',
      (tester) async {
    final vm = await createLoadedVm(tester, probe: (_) async => false);

    await tester.pumpWidget(buildHarness(vm));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Portátil'));
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('driver_hardware_incompatible_banner')),
      findsOneWidget,
    );
    expect(find.textContaining('impresora integrada'), findsWidgets);
  });

  test(
      '#1057 zero-mock: default hardware probe detects missing Nyx service for iPosQ80',
      () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    final vm = HardwareSettingsViewModel(configService: configService);
    await vm.loadConfig();

    vm.selectDriverType(PrinterDriverType.iPosQ80);
    await Future<void>.delayed(const Duration(milliseconds: 50));

    expect(vm.isSelectedDriverHardwareCompatible, isFalse);
    expect(vm.selectedDriverCompatibilityWarning, isNotNull);
    expect(vm.selectedDriverCompatibilityWarning, contains('impresora integrada'));
  });
}
