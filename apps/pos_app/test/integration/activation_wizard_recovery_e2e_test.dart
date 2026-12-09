import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/adapters/activation/dio_activation_sync_port.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/activation/activation_attempt_local_entity.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/services/activation_attempt_discovery_service.dart';
import 'package:pos_app/data/services/terminal_identity_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

void main() {
  late HttpServer server;
  late AppDatabase database;
  String? lastPostedTerminalId;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
    lastPostedTerminalId = null;
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((HttpRequest request) async {
      if (request.method == 'POST' &&
          request.uri.path == '/onboarding/activation/attempts') {
        final body = await utf8.decoder.bind(request).join();
        final decoded = jsonDecode(body) as Map<String, dynamic>;
        lastPostedTerminalId = decoded['candidateTerminalId'] as String?;

        request.response.statusCode = HttpStatus.created;
        request.response.headers.contentType = ContentType.json;
        request.response.write(jsonEncode({
          'id': 'attempt-fresh-1056',
          'tenantId': 'tenant-1056',
          'candidateTerminalId': 'term-1056',
          'requiredFiscalRevision': 1,
          'requiredFiscalFingerprint': 'fp-1056',
          'verificationProductId': 'prod-1056',
          'contractVersion': 2,
          'startedAt': '2026-12-09T12:00:00.000Z',
          'serverTimeAnchorAt': '2026-12-09T12:00:00.000Z',
        }));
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

  test(
      'startNewAttempt after FAILED local attempt posts candidateTerminalId and persists fresh ASSIGNED attempt in SQLite',
      () async {
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: TerminalIdentityService.localDeviceIdKey,
        value: 'term-1056',
      ),
    );
    await database.activationAttemptLocalDao.saveAttempt(
      const ActivationAttemptLocalEntity(
        attemptId: 'attempt-failed-old',
        tenantId: 'tenant-1056',
        candidateTerminalId: 'term-1056',
        localStatus: 'FAILED',
        requiredFiscalRevision: 1,
        requiredFiscalFingerprint: 'fp-1056',
        verificationProductId: 'prod-1056',
        contractVersion: 2,
        serverTimeAnchorAt: '2026-12-09T11:00:00.000Z',
        anchorMonotonicTicks: 100,
        bootSessionId: 'boot-1',
        assignedAt: '2026-12-09T11:00:00.000Z',
        updatedAt: '2026-12-09T11:05:00.000Z',
      ),
    );

    final dio = Dio(
      BaseOptions(baseUrl: 'http://${server.address.address}:${server.port}/'),
    );
    final syncPort = DioActivationSyncPort(dio);
    final discovery = ActivationAttemptDiscoveryService(
      database: database,
      syncPort: syncPort,
      terminalIdentityService: TerminalIdentityService(database.localConfigDao),
    );

    final result = await discovery.startNewAttempt(tenantId: 'tenant-1056');

    expect(lastPostedTerminalId, equals('term-1056'));
    expect(result.isSuccess, isTrue);
    expect(result.attempt?.attemptId, equals('attempt-fresh-1056'));
    expect(result.attempt?.localStatus, equals('ASSIGNED'));

    final persisted = await database.activationAttemptLocalDao
        .getAttemptById('attempt-fresh-1056');
    expect(persisted, isNotNull);
    expect(persisted?.localStatus, equals('ASSIGNED'));
  });
}
