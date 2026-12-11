import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/ui/features/sales/widgets/fiscal_sequence_unconfigured_banner.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  late AppDatabase database;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await database.close();
  });

  Widget buildHarness({VoidCallback? onConfigureTap}) {
    return MaterialApp(
      home: Scaffold(
        body: FiscalSequenceUnconfiguredBanner(
          localConfigDao: database.localConfigDao,
          onConfigureTap: onConfigureTap,
        ),
      ),
    );
  }

  testWidgets(
      'shows actionable banner when fiscal regime has no dgi_current_number',
      (tester) async {
    await tester.runAsync(() async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'tax_regime', value: 'CUOTA_FIJA'),
      );
    });

    var tapped = false;
    await tester.pumpWidget(buildHarness(onConfigureTap: () => tapped = true));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pump();

    expect(
      find.byKey(const Key('fiscal_sequence_unconfigured_banner')),
      findsOneWidget,
    );
    expect(
      find.textContaining('Serie fiscal DGI sin configurar'),
      findsOneWidget,
    );

    await tester.tap(
      find.byKey(const Key('fiscal_sequence_configure_button')),
    );
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pump();
    expect(tapped, isTrue);
  });

  testWidgets('stays hidden for CONTROL_INTERNO even without dgi_current_number',
      (tester) async {
    await tester.runAsync(() async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'tax_regime', value: 'CONTROL_INTERNO'),
      );
    });

    await tester.pumpWidget(buildHarness());
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pump();

    expect(
      find.byKey(const Key('fiscal_sequence_unconfigured_banner')),
      findsNothing,
    );
  });

  testWidgets('stays hidden once dgi_current_number >= 1 is configured',
      (tester) async {
    await tester.runAsync(() async {
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'tax_regime', value: 'REGIMEN_GENERAL'),
      );
      await database.localConfigDao.saveConfig(
        LocalConfigEntity(key: 'dgi_current_number', value: '25'),
      );
    });

    await tester.pumpWidget(buildHarness());
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pump();

    expect(
      find.byKey(const Key('fiscal_sequence_unconfigured_banner')),
      findsNothing,
    );
  });
}
