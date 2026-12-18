import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/services/fiscal_inbox_handler.dart';
import 'package:pos_app/data/services/fiscal_projection_repair_service.dart';
import 'package:pos_app/domain/services/sales/vat_exoneration_schedule.dart';

void main() {
  late AppDatabase database;
  late FiscalInboxHandler handler;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    handler = FiscalInboxHandler(database);
  });

  tearDown(() async {
    await database.close();
  });

  test('projects vatExonerationCampaigns, verifies completeness/repair, and clears on empty snapshot', () async {
    const tenantId = 'tenant-vet-proj-1';
    final envelopeWithCampaign = <String, dynamic>{
      'tenantId': tenantId,
      'businessName': 'Restaurante El Lago',
      'ruc': 'J0310000001042',
      'fiscalRegime': 'REGIMEN_GENERAL',
      'taxRate': 0.15,
      'pricesIncludeTax': true,
      'vatExonerationCampaigns': [
        {
          'id': 'camp-1',
          'acuerdoMinisterial': 'Acuerdo MHCP-INTUR-DGI 01-2027',
          'startsAt': '2027-03-24T06:00:00.000Z',
          'endsAt': '2027-03-29T06:00:00.000Z',
        },
      ],
      'configVersion': {
        'revision': 1,
        'fingerprint': 'abc1234567890def',
      },
    };

    await handler.handleFiscalEnvelope(envelopeWithCampaign);

    final stored = await database.localConfigDao.getConfigByKey(
      FiscalProjectionKeys.vatExonerationCampaignsJson,
    );
    expect(stored, isNotNull);
    final parsed = VatExonerationCampaign.parseListFromJson(stored!.value);
    expect(parsed, hasLength(1));
    expect(
      parsed.first.acuerdoMinisterial,
      equals('Acuerdo MHCP-INTUR-DGI 01-2027'),
    );

    expect(
      await handler.isProjectionComplete(envelopeWithCampaign, tenantId),
      isTrue,
    );

    // Simulate missing local key -> repair restores it from stored snapshot
    await database.localConfigDao.deleteConfig(
      FiscalProjectionKeys.vatExonerationCampaignsJson,
    );
    expect(
      await handler.isProjectionComplete(envelopeWithCampaign, tenantId),
      isFalse,
    );

    final repairRunner = FiscalProjectionRepairRunner(
      database,
      inboxHandler: handler,
    );
    final repairResult = await repairRunner.run();
    expect(repairResult.isRepaired, isTrue);

    final repaired = await database.localConfigDao.getConfigByKey(
      FiscalProjectionKeys.vatExonerationCampaignsJson,
    );
    expect(repaired, isNotNull);
    expect(
      jsonDecode(repaired!.value),
      hasLength(1),
    );

    // Clearing revision with empty campaigns removes local_configs key
    final clearingEnvelope = <String, dynamic>{
      ...envelopeWithCampaign,
      'vatExonerationCampaigns': <Map<String, dynamic>>[],
      'configVersion': {
        'revision': 2,
        'fingerprint': 'def1234567890abc',
      },
    };
    await handler.handleFiscalEnvelope(clearingEnvelope);

    final afterClear = await database.localConfigDao.getConfigByKey(
      FiscalProjectionKeys.vatExonerationCampaignsJson,
    );
    expect(afterClear, isNull);
    expect(
      await handler.isProjectionComplete(clearingEnvelope, tenantId),
      isTrue,
    );
  });
}
