import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/domain/models/licensing/license_lease.dart';
import 'package:pos_app/domain/models/licensing/license_lease_verifier.dart';
import 'package:pos_app/domain/models/user.dart';
import 'package:pos_app/domain/services/licensing/offline_license_service.dart';
import 'package:pos_app/ui/features/cash/cash_shift_view_model.dart';
import 'package:pos_app/ui/widgets/licensing/offline_license_lock_view.dart';
import 'package:pos_app/ui/widgets/licensing/offline_license_warning_banner.dart';
import 'package:provider/provider.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _WarningDioAdapter implements HttpClientAdapter {
  _WarningDioAdapter(this._body);
  final Map<String, Object?> _body;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return ResponseBody.fromString(
      jsonEncode(_body),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late AppDatabase db;
  late SimpleKeyPair keyPair;
  late String pubKeyB64;

  const tenantId = '11111111-1111-4111-8111-111111111111';
  const terminalId = 'term-pos-01';

  setUpAll(() async {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
    keyPair = await Ed25519().newKeyPair();
    pubKeyB64 = base64Encode((await keyPair.extractPublicKey()).bytes);
  });

  setUp(() async {
    db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await db.close();
  });

  Future<Map<String, Object?>> buildSignedLease({
    required String status,
    required String ownershipMode,
    required DateTime issuedAt,
    required DateTime graceUntil,
  }) async {
    final payload = LicenseLeasePayload(
      version: 1,
      keyId: 'test-v1',
      tenantId: tenantId,
      terminalId: terminalId,
      licenseStatus: LicenseStatus.tryParse(status)!,
      ownershipMode: HardwareOwnershipMode.tryParse(ownershipMode)!,
      issuedAtRaw: issuedAt.toUtc().toIso8601String(),
      graceUntilRaw: graceUntil.toUtc().toIso8601String(),
      issuedAt: issuedAt.toUtc(),
      graceUntil: graceUntil.toUtc(),
      warningDays: 5,
      leaseVersion: 1,
      nonce: '0123456789abcdef0123456789abcdef',
    );
    final sig = await Ed25519().sign(
      utf8.encode(payload.serializeCanonical()),
      keyPair: keyPair,
    );
    return {
      'algorithm': 'Ed25519',
      'payload': payload.toJson(),
      'signature': base64Encode(sig.bytes),
    };
  }

  test('CashShiftViewModel.openShift blocks opening when license is SUSPENDED', () async {
    final now = DateTime.utc(2026, 12, 11, 12);
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost/api'));
    dio.httpClientAdapter = _WarningDioAdapter(
      await buildSignedLease(
        status: 'SUSPENDED',
        ownershipMode: 'BYOD',
        issuedAt: now,
        graceUntil: now,
      ),
    );

    final licenseService = OfflineLicenseService(
      configDao: db.localConfigDao,
      dio: dio,
      resolveTenantId: () async => tenantId,
      resolveTerminalId: () async => terminalId,
      verifier: LicenseLeaseVerifier(publicKeyBase64: pubKeyB64),
      nowUtc: () => now,
    );
    await licenseService.refresh();

    final vm = CashShiftViewModel.fromDatabase(
      database: db,
      currentUserId: 'cashier-1',
      currentUserName: 'Cajero',
      currentTerminalId: terminalId,
      currentUserRole: UserRole.cashier,
      licenseService: licenseService,
    );

    final opened = await vm.openShift(
      initialFloatNio: 1000,
      initialFloatUsd: 0,
    );
    expect(opened, isFalse);
    expect(vm.errorMessage, contains('suspendida por morosidad'));
    expect(vm.hasActiveShift, isFalse);
  });

  testWidgets('OfflineLicenseLockView shows differentiated copy for LOANED vs BYOD and DGI escape routes', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: OfflineLicenseLockView(
            evaluation: LicenseEvaluation(
              decision: LicenseDecisionKind.blockedSuspended,
              ownershipMode: HardwareOwnershipMode.loaned,
              blockingMessage: 'Servicio suspendido por morosidad.',
            ),
          ),
        ),
      ),
    );

    expect(find.text('Equipo en comodato / alquiler suspendido'), findsOneWidget);
    expect(find.textContaining('Hardware propiedad de NHILOS'), findsOneWidget);
    expect(find.text('Historial y reimpresión DGI'), findsOneWidget);
    expect(find.text('Reportes DGI'), findsOneWidget);

    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: OfflineLicenseLockView(
            evaluation: LicenseEvaluation(
              decision: LicenseDecisionKind.blockedSuspended,
              ownershipMode: HardwareOwnershipMode.financed,
              blockingMessage: 'Licencia suspendida.',
            ),
          ),
        ),
      ),
    );

    expect(find.text('Licencia de NHILOS POS suspendida'), findsOneWidget);
    expect(find.textContaining('equipo financiado'), findsOneWidget);
  });

  testWidgets('OfflineLicenseWarningBanner renders only when remaining days <= warningDays', (tester) async {
    var clock = DateTime.utc(2026, 12, 11, 12);
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost/api'));
    late OfflineLicenseService service;
    await tester.runAsync(() async {
      dio.httpClientAdapter = _WarningDioAdapter(
        await buildSignedLease(
          status: 'ACTIVE',
          ownershipMode: 'BYOD',
          issuedAt: clock,
          graceUntil: clock.add(const Duration(days: 15)),
        ),
      );
      service = OfflineLicenseService(
        configDao: db.localConfigDao,
        dio: dio,
        resolveTenantId: () async => tenantId,
        resolveTerminalId: () async => terminalId,
        verifier: LicenseLeaseVerifier(publicKeyBase64: pubKeyB64),
        nowUtc: () => clock,
      );
      await service.refresh();
    });

    await tester.pumpWidget(
      ChangeNotifierProvider<OfflineLicenseService>.value(
        value: service,
        child: const MaterialApp(
          home: Scaffold(body: OfflineLicenseWarningBanner()),
        ),
      ),
    );
    expect(find.textContaining('días de gracia'), findsNothing);

    // Advance 12 days -> 3 days remaining -> banner visible
    clock = clock.add(const Duration(days: 12));
    await tester.runAsync(() async {
      await service.recordMonotonicActivity();
    });
    // Rebuild widget tree with updated clock evaluation
    await tester.pumpWidget(
      ChangeNotifierProvider<OfflineLicenseService>.value(
        value: service,
        child: const MaterialApp(
          home: Scaffold(body: OfflineLicenseWarningBanner()),
        ),
      ),
    );
    expect(find.textContaining('Quedan 3 días de gracia'), findsOneWidget);
  });
}
