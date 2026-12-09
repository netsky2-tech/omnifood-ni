import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/adapters/activation/dio_activation_priming_port.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/services/activation_priming_service.dart';
import 'package:pos_app/data/services/sales/dgi_numbering_service_impl.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  late HttpServer server;
  late AppDatabase database;
  late Map<String, Object?> nextResponseBody;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((HttpRequest request) async {
      if (request.uri.path == '/onboarding/terminals/priming') {
        request.response.statusCode = HttpStatus.ok;
        request.response.headers.contentType = ContentType.json;
        request.response.write(jsonEncode(nextResponseBody));
        await request.response.close();
        return;
      }
      request.response.statusCode = HttpStatus.notFound;
      await request.response.close();
    });
  });

  tearDown(() async {
    await server.close(force: true);
    await database.close();
  });

  ActivationPrimingService buildService() {
    final dio = Dio(
      BaseOptions(baseUrl: 'http://${server.address.address}:${server.port}/'),
    );
    return ActivationPrimingService(
      database: database,
      primingPort: DioActivationPrimingPort(dio),
    );
  }

  Map<String, Object?> primingPayload({
    required String dgiPrefix,
    required int dgiInitialSequence,
    required int highestSequenceNumber,
  }) {
    final fiscalConfig = <String, Object?>{
      'tenantId': 'tenant-e2e-1058',
      'businessName': 'Café E2E 1058',
      'ruc': 'J0310000001058',
      'fiscalRegime': 'CUOTA_FIJA',
      'taxRate': 0.0,
      'pricesIncludeTax': true,
      'commercialFxSpread': 36.5,
      'dgiPrefix': dgiPrefix,
      'dgiInitialSequence': dgiInitialSequence,
      'configVersion': {
        'revision': 1,
        'fingerprint': 'e2e-fp-sha256-1058',
      },
      'generatedAt': '2026-12-09T12:00:00.000Z',
    };
    return {
      'status': 'success',
      'serverTime': '2026-12-09T12:00:00.000Z',
      'currentVersion': 1700000000000,
      'highestSequenceNumber': highestSequenceNumber,
      'fiscalConfig': fiscalConfig,
      'deltas': {
        'products': <Object>[],
        'catalogValues': <Object>[],
        'fiscalConfig': fiscalConfig,
      },
    };
  }

  test(
      'priming with dgiPrefix=A- and highestSequenceNumber=24 yields next folio A-00000025',
      () async {
    nextResponseBody = primingPayload(
      dgiPrefix: 'A-',
      dgiInitialSequence: 1,
      highestSequenceNumber: 24,
    );

    await buildService().primeTerminal();

    final numbering = DgiNumberingServiceImpl(
      database.localConfigDao,
      database.invoiceDao,
    );
    expect(await numbering.getNextNumber(), equals('A-00000025'));
  });

  test(
      'fresh DB with highestSequenceNumber=0 and dgiInitialSequence=100 yields A-00000100',
      () async {
    nextResponseBody = primingPayload(
      dgiPrefix: 'A-',
      dgiInitialSequence: 100,
      highestSequenceNumber: 0,
    );

    await buildService().primeTerminal();

    final numbering = DgiNumberingServiceImpl(
      database.localConfigDao,
      database.invoiceDao,
    );
    expect(await numbering.getNextNumber(), equals('A-00000100'));
  });

  test(
      'DGI-09 multi-terminal: existing local dgi_prefix=B- is preserved when cloud sends A-',
      () async {
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(key: 'dgi_prefix', value: 'B-'),
    );
    nextResponseBody = primingPayload(
      dgiPrefix: 'A-',
      dgiInitialSequence: 1,
      highestSequenceNumber: 24,
    );

    await buildService().primeTerminal();

    final numbering = DgiNumberingServiceImpl(
      database.localConfigDao,
      database.invoiceDao,
    );
    expect(await numbering.getNextNumber(), equals('B-00000025'));
  });
}
