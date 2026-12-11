import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/network/cloud_auth_interceptor.dart';
import 'package:pos_app/data/network/device_sync_auth_interceptor.dart';
import 'package:pos_app/data/security/app_private_device_sync_credential_store.dart';
import 'package:pos_app/data/security/dio_device_sync_exchange_port.dart';
import 'package:pos_app/domain/services/config/tenant_config_service.dart';
import 'package:pos_app/domain/security/cloud_credential_coordinator.dart';
import 'package:pos_app/domain/security/cloud_credential_store.dart';
import 'package:pos_app/domain/security/device_sync_credential_coordinator.dart';
import 'package:pos_app/domain/security/device_sync_credential_record.dart';
import 'package:pos_app/domain/services/entitlements/entitlement_snapshot_service.dart';
import 'package:pos_app/main.dart' show PosDioClients;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _InMemoryCloudCredentialStore implements CloudCredentialStore {
  final Map<String, String> _slots = {};

  @override
  Future<void> delete(String key) async => _slots.remove(key);

  @override
  Future<String?> read(String key) async => _slots[key];

  @override
  Future<void> write(String key, String value) async {
    _slots[key] = value;
  }
}

String _encodeFakeJwt({required int expSeconds}) {
  String b64Url(Map<String, Object?> jsonMap) => base64Url
      .encode(utf8.encode(jsonEncode(jsonMap)))
      .replaceAll('=', '');
  final header = b64Url({'alg': 'HS256', 'typ': 'JWT'});
  final payload = b64Url({
    'sub': 'cred-e2e-1079',
    'principal_type': 'device_sync',
    'token_type': 'device_sync_access',
    'tenant_id': 'tenant-e2e-1079',
    'device_id': 'device-e2e-1079',
    'scopes': ['sync:pull', 'sync:push'],
    'credential_version': 1,
    'exp': expSeconds,
  });
  return '$header.$payload.sig';
}

void main() {
  late Directory tempDir;
  late AppDatabase database;
  late HttpServer server;

  final List<String> deviceEntitlementAuthHeaders = [];
  final List<String> humanEntitlementHits = [];
  final List<String> humanRefreshHits = [];
  final List<String> deviceExchangeHits = [];

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    deviceEntitlementAuthHeaders.clear();
    humanEntitlementHits.clear();
    humanRefreshHits.clear();
    deviceExchangeHits.clear();

    tempDir = await Directory.systemTemp.createTemp('pos_1079_e2e_');
    final dbPath = p.join(tempDir.path, 'pos_1079_e2e.db');
    database = await $FloorAppDatabase.databaseBuilder(dbPath).build();

    await database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: TenantConfigService.tenantIdKey,
        value: 'tenant-e2e-1079',
        description: 'E2E tenant id',
      ),
    );

    final issuedJwt = _encodeFakeJwt(
      expSeconds:
          DateTime.now().toUtc().add(const Duration(minutes: 15)).millisecondsSinceEpoch ~/
              1000,
    );

    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((HttpRequest req) async {
      final path = req.uri.path;
      if (req.method == 'POST' && path == '/api/identity/device-sync/token') {
        deviceExchangeHits.add(path);
        req.response.statusCode = HttpStatus.ok;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({
          'accessToken': issuedJwt,
          'tokenType': 'Bearer',
          'expiresIn': 900,
          'expiresAt': DateTime.now()
              .toUtc()
              .add(const Duration(minutes: 15))
              .toIso8601String(),
        }));
        await req.response.close();
        return;
      }

      if (req.method == 'GET' && path == '/api/v1/sync/inbound/entitlements') {
        final authHeader = req.headers.value(HttpHeaders.authorizationHeader) ?? '';
        deviceEntitlementAuthHeaders.add(authHeader);
        if (authHeader != 'Bearer $issuedJwt') {
          req.response.statusCode = HttpStatus.unauthorized;
          await req.response.close();
          return;
        }
        req.response.statusCode = HttpStatus.ok;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({
          'version': 1,
          'planCode': 'OPERACION',
          'status': 'active',
          'supportTier': 'standard',
          'capabilities': ['core.sales', 'inventory.retail'],
          'limits': {'limits.terminals': 2},
          'addOns': <String>[],
          'issuedAt': DateTime.now().toUtc().toIso8601String(),
          'expiresAt': DateTime.now()
              .toUtc()
              .add(const Duration(hours: 24))
              .toIso8601String(),
        }));
        await req.response.close();
        return;
      }

      if (path == '/api/tenant/entitlements') {
        humanEntitlementHits.add(path);
        req.response.statusCode = HttpStatus.unauthorized;
        await req.response.close();
        return;
      }

      if (path == '/api/identity/refresh') {
        humanRefreshHits.add(path);
        req.response.statusCode = HttpStatus.unauthorized;
        await req.response.close();
        return;
      }

      req.response.statusCode = HttpStatus.notFound;
      await req.response.close();
    });
  });

  tearDown(() async {
    await server.close(force: true);
    await database.close();
    if (tempDir.existsSync()) {
      await tempDir.delete(recursive: true);
    }
  });

  test(
    'Zero-mock E2E: EntitlementSnapshotService refreshes over syncDio + SQLite without touching human session or firing reauth alert (#1079)',
    () async {
      final baseUrl = 'http://127.0.0.1:${server.port}/api';
      final dioClients = PosDioClients(baseUrl: baseUrl);

      final deviceSyncStore = AppPrivateDeviceSyncCredentialStore(
        database.localConfigDao,
      );
      final deviceSyncCoordinator = DeviceSyncCredentialCoordinator(
        store: deviceSyncStore,
        exchangePort: DioDeviceSyncExchangePort(dioClients.deviceSyncExchange),
        resolveDeviceId: () async => 'device-e2e-1079',
      );
      await deviceSyncCoordinator.provision(
        DeviceSyncCredentialRecord(
          credentialId: 'cred-e2e-1079',
          tenantId: 'tenant-e2e-1079',
          deviceId: 'device-e2e-1079',
          renewalSecret: 'secret-e2e-1079',
          credentialVersion: 1,
          expiresAt: DateTime.now().toUtc().add(const Duration(days: 30)),
          scopes: const ['sync:pull', 'sync:push'],
          slug: 'cafe-demo',
        ),
      );

      final syncDio = dioClients.sync;
      syncDio.interceptors.add(
        DeviceSyncAuthInterceptor(
          coordinator: deviceSyncCoordinator,
          clientDio: syncDio,
        ),
      );

      // Also attach a real CloudAuthInterceptor on human `dio` with NO valid
      // human session to prove entitlements refresh never routes through it
      // and never triggers `onReauthenticationRequired`.
      var reauthCallbackCount = 0;
      final cloudCoordinator = CloudCredentialCoordinator(
        _InMemoryCloudCredentialStore(),
        commitId: () => 'commit-e2e-1',
      );
      dioClients.app.interceptors.add(
        CloudAuthInterceptor(
          coordinator: cloudCoordinator,
          refreshDio: dioClients.refresh,
          clientDio: dioClients.app,
          onReauthenticationRequired: () {
            reauthCallbackCount++;
          },
        ),
      );

      final entitlementService = EntitlementSnapshotService(
        configDao: database.localConfigDao,
        dio: syncDio,
        resolveTenantId: () async =>
            (await database.localConfigDao.getConfigByKey(
              TenantConfigService.tenantIdKey,
            ))
                ?.value,
      );

      final refreshed = await entitlementService.refresh();

      expect(refreshed.planCode, 'OPERACION');
      expect(refreshed.status, 'active');
      expect(entitlementService.has('inventory.retail'), isTrue);
      expect(entitlementService.limit('limits.terminals'), 2);

      // Verify real SQLite persistence by reloading from a fresh service instance
      final reloadedService = EntitlementSnapshotService(
        configDao: database.localConfigDao,
        dio: syncDio,
        resolveTenantId: () async =>
            (await database.localConfigDao.getConfigByKey(
              TenantConfigService.tenantIdKey,
            ))
                ?.value,
      );
      final loaded = await reloadedService.load();
      expect(loaded.planCode, 'OPERACION');
      expect(reloadedService.has('inventory.retail'), isTrue);

      // Verify transport routing & zero false session-expired callbacks
      expect(deviceExchangeHits, hasLength(1));
      expect(deviceEntitlementAuthHeaders, hasLength(1));
      expect(deviceEntitlementAuthHeaders.first, startsWith('Bearer '));
      expect(humanEntitlementHits, isEmpty);
      expect(humanRefreshHits, isEmpty);
      expect(reauthCallbackCount, 0);
    },
  );
}
