import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/domain/models/licensing/license_lease.dart';
import 'package:pos_app/domain/models/licensing/license_lease_verifier.dart';
import 'package:pos_app/domain/services/licensing/offline_license_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _StubDioAdapter implements HttpClientAdapter {
  _StubDioAdapter(this._handler);

  final ResponseBody Function(RequestOptions options) _handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return _handler(options);
  }

  @override
  void close({bool force = false}) {}
}

Future<Map<String, Object?>> _signWithTestKey({
  required SimpleKeyPair keyPair,
  required String tenantId,
  required String terminalId,
  required String status,
  required String ownershipMode,
  required DateTime issuedAt,
  required DateTime graceUntil,
  int warningDays = 5,
  int leaseVersion = 1,
  String nonce = 'abcdef0123456789abcdef0123456789',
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
    warningDays: warningDays,
    leaseVersion: leaseVersion,
    nonce: nonce,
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
    final pub = await keyPair.extractPublicKey();
    pubKeyB64 = base64Encode(pub.bytes);
  });

  setUp(() async {
    db = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await db.close();
  });

  test('verifies real Node-signed Ed25519 lease vector (cross-stack parity)', () async {
    // Exact JSON signed by Node crypto in admin_backend using test-v1 keypair.
    const nodeSignedJson =
        '{"algorithm":"Ed25519","payload":{"version":1,"keyId":"test-v1","tenantId":"11111111-1111-4111-8111-111111111111","terminalId":"term-pos-01","licenseStatus":"ACTIVE","ownershipMode":"LOANED","issuedAt":"2026-12-11T12:00:00.000Z","graceUntil":"2026-12-26T12:00:00.000Z","warningDays":5,"leaseVersion":1,"nonce":"0123456789abcdef0123456789abcdef"},"signature":"nx/fpHEjzm9j7QPFv1L8BwlguG7TeWzJBpLjRb9ilr3gpNcCOb1o9GdwN0x0vyWUALwo9SimvU32AXfpq4J/DQ=="}';

    final lease = SignedLicenseLease.tryDecodeRaw(nodeSignedJson)!;
    final verifier = LicenseLeaseVerifier(); // uses defaultLicensePublicKeyB64
    expect(
      await verifier.verify(
        lease,
        expectedTenantId: tenantId,
        expectedTerminalId: terminalId,
      ),
      isTrue,
    );
    expect(
      await verifier.verify(
        lease,
        expectedTenantId: tenantId,
        expectedTerminalId: 'other-terminal',
      ),
      isFalse,
    );
  });

  test('allows before first sync, persists valid lease, warns <=5d, blocks when expired or suspended', () async {
    var clock = DateTime.utc(2026, 12, 11, 12);
    late Map<String, Object?> serverLease;

    final dio = Dio(BaseOptions(baseUrl: 'http://localhost/api'));
    dio.httpClientAdapter = _StubDioAdapter((_) {
      return ResponseBody.fromString(
        jsonEncode(serverLease),
        200,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );
    });

    final service = OfflineLicenseService(
      configDao: db.localConfigDao,
      dio: dio,
      resolveTenantId: () async => tenantId,
      resolveTerminalId: () async => terminalId,
      verifier: LicenseLeaseVerifier(publicKeyBase64: pubKeyB64),
      nowUtc: () => clock,
    );

    await service.load();
    expect(service.evaluate().decision, LicenseDecisionKind.allowed);

    // 1. Server issues ACTIVE lease with 15d grace
    serverLease = await _signWithTestKey(
      keyPair: keyPair,
      tenantId: tenantId,
      terminalId: terminalId,
      status: 'ACTIVE',
      ownershipMode: 'BYOD',
      issuedAt: clock,
      graceUntil: clock.add(const Duration(days: 15)),
      leaseVersion: 1,
    );
    expect(await service.refresh(), isTrue);
    expect(service.evaluate().decision, LicenseDecisionKind.allowed);

    // 2. Advance 11 days (4 days remaining <= 5 warningDays) -> non-blocking warning
    clock = clock.add(const Duration(days: 11));
    await service.recordMonotonicActivity();
    final warnEval = service.evaluate();
    expect(warnEval.decision, LicenseDecisionKind.warning);
    expect(warnEval.isAllowedToOpenShift, isTrue);
    expect(warnEval.remainingDays, 4);

    // 3. Advance past graceUntil -> blockedGraceExpired
    clock = clock.add(const Duration(days: 5));
    await service.recordMonotonicActivity();
    final expiredEval = service.evaluate();
    expect(expiredEval.decision, LicenseDecisionKind.blockedGraceExpired);
    expect(expiredEval.isAllowedToOpenShift, isFalse);

    // 4. Server issues SUSPENDED lease with LOANED ownership
    serverLease = await _signWithTestKey(
      keyPair: keyPair,
      tenantId: tenantId,
      terminalId: terminalId,
      status: 'SUSPENDED',
      ownershipMode: 'LOANED',
      issuedAt: clock,
      graceUntil: clock,
      leaseVersion: 2,
    );
    expect(await service.refresh(), isTrue);
    final suspendedEval = service.evaluate();
    expect(suspendedEval.decision, LicenseDecisionKind.blockedSuspended);
    expect(suspendedEval.ownershipMode, HardwareOwnershipMode.loaned);
    expect(suspendedEval.isAllowedToOpenShift, isFalse);

    // 5. Anti-replay: stale leaseVersion < 2 is rejected
    serverLease = await _signWithTestKey(
      keyPair: keyPair,
      tenantId: tenantId,
      terminalId: terminalId,
      status: 'ACTIVE',
      ownershipMode: 'LOANED',
      issuedAt: clock,
      graceUntil: clock.add(const Duration(days: 15)),
      leaseVersion: 1,
    );
    expect(await service.refresh(), isFalse);
    expect(service.evaluate().decision, LicenseDecisionKind.blockedSuspended);
  });

  test('detects local SQLite tampering and clock rollback', () async {
    var clock = DateTime.utc(2026, 12, 11, 12);
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost/api'));
    final validLease = await _signWithTestKey(
      keyPair: keyPair,
      tenantId: tenantId,
      terminalId: terminalId,
      status: 'ACTIVE',
      ownershipMode: 'BYOD',
      issuedAt: clock,
      graceUntil: clock.add(const Duration(days: 15)),
      leaseVersion: 1,
    );

    dio.httpClientAdapter = _StubDioAdapter(
      (_) => ResponseBody.fromString(
        jsonEncode(validLease),
        200,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      ),
    );

    final service = OfflineLicenseService(
      configDao: db.localConfigDao,
      dio: dio,
      resolveTenantId: () async => tenantId,
      resolveTerminalId: () async => terminalId,
      verifier: LicenseLeaseVerifier(publicKeyBase64: pubKeyB64),
      nowUtc: () => clock,
    );

    expect(await service.refresh(), isTrue);

    // Advance clock 10 days, then roll back 8 days -> blockedClockRollback
    clock = clock.add(const Duration(days: 10));
    await service.recordMonotonicActivity();
    clock = clock.subtract(const Duration(days: 8));
    expect(service.evaluate().decision, LicenseDecisionKind.blockedClockRollback);

    // Tamper graceUntil directly in SQLite local_configs -> blockedInvalidLease
    clock = DateTime.utc(2026, 12, 21, 12);
    final tampered = Map<String, Object?>.from(validLease);
    final tamperedPayload =
        Map<String, Object?>.from(tampered['payload']! as Map);
    tamperedPayload['graceUntil'] = '2099-12-31T23:59:59.000Z';
    tampered['payload'] = tamperedPayload;
    await db.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: '${OfflineLicenseService.leaseKeyPrefix}$tenantId',
        value: jsonEncode(tampered),
        description: 'tampered',
      ),
    );

    await service.load();
    expect(service.evaluate().decision, LicenseDecisionKind.blockedInvalidLease);
    expect(service.evaluate().isAllowedToOpenShift, isFalse);
  });
}
