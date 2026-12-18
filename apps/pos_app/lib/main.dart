import 'dart:async';
import 'dart:convert';
import 'dart:developer' as developer;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:sqflite/sqflite.dart' as sqflite;
import 'package:pos_app/data/models/local_config_entity.dart';
import 'package:pos_app/data/services/backup/terminal_backup_service.dart';
import 'package:dio/dio.dart';
import 'package:uuid/uuid.dart';
import 'package:pos_app/domain/services/alerts/alert_service.dart';
import 'package:pos_app/domain/services/fulfillment/durable_print_service.dart';
import 'package:pos_app/domain/services/fulfillment/retention_maintenance.dart';
import 'package:pos_app/domain/services/inventory/kardex_recalculation_engine.dart';
import 'package:pos_app/domain/services/inventory/movement_engine_impl.dart';
import 'package:pos_app/domain/services/inventory/negative_stock_regularization_service.dart';
import 'package:pos_app/presentation/services/alert_service_impl.dart';
import 'package:pos_app/presentation/widgets/inventory_alert_overlay.dart';
import 'package:pos_app/data/repositories/inventory/inventory_repository_impl.dart';
import 'data/database/app_database.dart';
import 'data/database/migrations.dart';
import 'data/database/database_seeder.dart';
import 'data/daos/local_config_dao.dart';
import 'data/network/cloud_auth_interceptor.dart';
import 'data/network/device_sync_auth_interceptor.dart';
import 'data/network/dio_company_logo_port.dart';
import 'data/network/dio_promotion_validation_port.dart';
import 'data/network/dio_voucher_redemption_port.dart';
import 'data/network/unconfigured_backend_interceptor.dart';
import 'data/adapters/activation/dio_activation_priming_port.dart';
import 'package:path_provider/path_provider.dart';
import 'data/adapters/activation/dio_activation_sync_port.dart';
import 'data/services/activation_attempt_discovery_service.dart';
import 'data/services/activation_controlled_sale_runner.dart';
import 'data/services/activation_pre_offline_runner.dart';
import 'data/services/activation_priming_service.dart';
import 'data/services/activation_reconnect_sync_runner.dart';
import 'data/services/activation_required_config_adapter.dart';
import 'data/services/activation_session_service.dart';
import 'data/services/activation_verification_sale_cleanup_runner.dart';
import 'data/services/company_logo_adoption_service.dart';
import 'data/services/api_base_url_service.dart';
import 'data/security/app_private_device_sync_credential_store.dart';
import 'data/security/dio_device_sync_exchange_port.dart';
import 'data/security/flutter_secure_cloud_credential_store.dart';
import 'data/security/flutter_secure_device_sync_credential_store.dart';
import 'data/security/legacy_human_credential_fallback_cleaner.dart';
import 'data/security/resilient_device_sync_credential_store.dart';
import 'domain/security/cloud_credential_coordinator.dart';
import 'domain/security/device_sync_bootstrap_coordinator.dart';
import 'domain/security/device_sync_credential_coordinator.dart';
import 'data/security/shared_preferences_cloud_revocation_barrier_store.dart';
import 'data/repositories/auth_repository_impl.dart';
import 'core/clock/monotonic_clock.dart';
import 'core/config/production_transport_config.dart';
import 'core/navigation/route_observer.dart';
import 'data/repositories/tenant_capability_cache.dart';
import 'domain/repositories/auth_repository.dart';
import 'data/repositories/audit_repository_impl.dart';
import 'domain/repositories/audit_repository.dart';
import 'data/services/fiscal_projection_repair_service.dart';
import 'data/services/hardware_fingerprint_service.dart';
import 'data/services/local_auth_service.dart';
import 'data/services/network_connectivity_service.dart';
import 'data/services/sync_service.dart';
import 'data/services/terminal_identity_service.dart';
import 'data/services/vouchers/voucher_confirm_outbox.dart';
import 'data/services/inventory/forensic_alert_lifecycle_outbox.dart';
import 'data/services/ohac_negotiation_parameters.dart';
import 'domain/security/device_sync_credential_store.dart';
import 'domain/security/ohac_authorization_port.dart';
import 'domain/security/ohac_authorization_service.dart';
import 'domain/security/ohac_outbox_registry.dart';
import 'domain/services/entitlements/entitlement_snapshot_service.dart';
import 'domain/services/licensing/offline_license_service.dart';
import 'core/di/ota_providers.dart';
import 'domain/services/update/ota_discovery_service.dart';
import 'domain/services/update/ota_update_coordinator.dart';
import 'ui/features/auth/viewmodels/login_viewmodel.dart';
import 'ui/features/auth/viewmodels/link_terminal_viewmodel.dart';
import 'ui/features/auth/views/link_terminal_view.dart';
import 'ui/features/auth/startup_route_resolver.dart';
import 'ui/features/auth/viewmodels/lock_screen_viewmodel.dart';
import 'ui/design_system/design_system.dart';
import 'ui/features/inventory/items/insumo_view_model.dart';
import 'ui/features/inventory/purchases/purchase_view_model.dart';
import 'ui/features/inventory/shrinkage/shrinkage_view_model.dart';
import 'ui/features/inventory/alerts/forensic_alert_view_model.dart';
import 'ui/features/inventory/boh/boh_navigation_shell_view.dart';
import 'ui/features/inventory/boh/boh_permissions.dart';
import 'ui/features/inventory/counts/physical_count_view.dart';
import 'ui/features/inventory/counts/physical_count_view_model.dart';
import 'ui/features/inventory/kardex/kardex_view.dart';
import 'ui/features/inventory/kardex/kardex_view_model.dart';
import 'ui/features/inventory/production/production_order_view_model.dart';
import 'ui/features/inventory/recipes/recipe_view_model.dart';
import 'ui/features/inventory/suppliers/supplier_view_model.dart';
import 'ui/features/inventory/warehouses/warehouse_view_model.dart';
import 'ui/features/inventory/items/insumo_view.dart';
import 'ui/features/inventory/purchases/purchase_view.dart';
import 'ui/features/inventory/shrinkage/shrinkage_view.dart';
import 'ui/features/inventory/alerts/forensic_alert_view.dart';
import 'ui/features/inventory/alerts/stock_alerts_view.dart';
import 'ui/features/inventory/alerts/stock_alerts_view_model.dart';
import 'ui/features/inventory/production/production_order_view.dart';
import 'ui/features/inventory/recipes/recipe_view.dart';
import 'ui/features/inventory/reports/inventory_valuation_view.dart';
import 'ui/features/inventory/reports/inventory_valuation_view_model.dart';
import 'ui/features/inventory/reports/cogs_report_view.dart';
import 'ui/features/inventory/reports/cogs_report_view_model.dart';
import 'ui/features/inventory/suppliers/supplier_view.dart';
import 'ui/features/inventory/warehouses/warehouse_view.dart';
import 'data/repositories/sales/sales_repository_impl.dart';
import 'presentation/features/sales/view_models/sale_view_model.dart';
import 'presentation/features/sales/sale_view_model_wiring.dart';
import 'ui/features/sales/sale_view.dart';
import 'ui/features/sales/sales_history_view.dart';
import 'presentation/features/sales/view_models/sales_history_view_model.dart';
import 'ui/features/sales/reports/dgi_report_view_model.dart';
import 'ui/features/sales/reports/dgi_report_view.dart';
import 'ui/features/cash/cash_shift_view.dart';
import 'ui/features/cash/cash_shift_view_model.dart';
import 'ui/features/config/business_profile/business_profile_view_model.dart';
import 'ui/features/config/business_profile/business_profile_view.dart';
import 'ui/features/config/hardware/hardware_settings_view_model.dart';
import 'ui/features/config/hardware/hardware_settings_view.dart';
import 'ui/features/config/terminal/terminal_identity_view_model.dart';
import 'ui/features/config/terminal/terminal_identity_view.dart';
import 'domain/services/config/printer_config_service.dart';
import 'domain/services/printer/printer_resolver.dart';
import 'ui/features/identity/audit/audit_log_view_model.dart';
import 'ui/features/identity/audit/audit_log_view.dart';
import 'ui/features/identity/users/user_management_view_model.dart';
import 'ui/features/identity/users/user_management_view.dart';
import 'ui/features/config/activation/activation_session_view_model.dart';
import 'ui/features/config/activation/activation_terminal_view.dart';
import 'ui/features/auth/views/login_view.dart';
import 'ui/features/auth/views/lock_screen_view.dart';
import 'domain/services/sales/dgi_numbering_service.dart';
import 'data/services/sales/dgi_numbering_service_impl.dart';
import 'domain/usecases/inventory/process_sale_inventory_use_case.dart';
import 'domain/usecases/inventory/reverse_sale_inventory_use_case.dart';
import 'domain/services/sales/table_order_service.dart';
import 'domain/services/kitchen/kitchen_order_service.dart';
import 'domain/services/config/tenant_config_service.dart';
import 'ui/features/sales/tables/table_layout_view.dart';
import 'ui/features/sales/tables/table_layout_view_model.dart';
import 'ui/features/kitchen/kitchen_display_view.dart';
import 'ui/features/kitchen/kitchen_display_view_model.dart';

/// The backend transport resolved once at startup: the resolution (with its
/// provenance, for the operator-facing surface) plus the base URL every Dio
/// client is constructed with, or null when no backend is configured.
typedef StartupTransport = ({
  ApiBaseUrlResolution resolution,
  String? transportBaseUrl,
});

/// Resolves the backend transport from the runtime-provisioning sources:
/// persisted `api_base_url` wins over the build-time `API_URL` define; a
/// release build with neither reports [ApiBaseUrlSource.unconfigured] instead
/// of pretending the localhost default is a configured backend.
///
/// In debug builds, an unconfigured resolution still falls back to the
/// development default so local development is unaffected. In release builds,
/// unconfigured stays unconfigured: [StartupTransport.transportBaseUrl] is
/// null and every client built from it by [PosDioClients] rejects each
/// request locally with an [UnconfiguredBackendException] — before any
/// socket is opened — so "not configured" is never disguised as a network
/// failure. Transport only: the offline sale path never touches these
/// clients, so an unconfigured backend never blocks a sale.
@visibleForTesting
Future<StartupTransport> resolveStartupTransport({
  required LocalConfigDao configDao,
  String buildTimeApiUrl = '',
  bool isReleaseMode = kReleaseMode,
}) async {
  final resolution = await ApiBaseUrlService(
    configDao,
    isReleaseMode: isReleaseMode,
  ).resolve(buildTimeApiUrl: buildTimeApiUrl);
  return (
    resolution: resolution,
    transportBaseUrl: resolution.url,
  );
}

/// The POS transport Dio clients, built ONCE at startup from the resolved
/// backend URL. The activation-sync port reuses [app]. A URL change applies
/// on the next app start, not per request.
/// When [baseUrl] is null (release build with no configured backend) no
/// client receives any URL: each adapter is wrapped by
/// [UnconfiguredBackendAdapter], so every request throws an
/// [UnconfiguredBackendException] before any socket is opened. The guard is
/// an adapter wrapper, NOT an interceptor, so [claim] stays free of
/// interceptors as its contract requires.
@visibleForTesting
class PosDioClients {
  PosDioClients({required String? baseUrl})
      : app = _buildTransport(baseUrl),
        refresh = _buildTransport(baseUrl),
        claim = _buildTransport(baseUrl),
        deviceSyncExchange = _buildTransport(baseUrl),
        sync = _buildTransport(baseUrl);

  static Dio _buildTransport(String? baseUrl) {
    final dio = Dio(productionTransportOptions(baseUrl ?? ''));
    if (baseUrl == null) {
      dio.httpClientAdapter = UnconfiguredBackendAdapter(
        dio.httpClientAdapter,
        source: ApiBaseUrlSource.unconfigured,
      );
    }
    return dio;
  }

  /// Primary client. The activation-sync port (DioActivationSyncPort) also
  /// rides on this instance.
  final Dio app;
  final Dio refresh;

  /// Dedicated pre-auth client for the linking code claim (issue #556): bare
  /// Dio with NO interceptors, so no Authorization header can ever be
  /// attached to the pre-auth link exchange. It receives the resolved URL at
  /// construction only.
  final Dio claim;
  final Dio deviceSyncExchange;
  final Dio sync;
}

final rootScaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Purge credentials left by pre-secure-store builds before any cloud auth
  // component can recover state. Failure is fail-closed and must not block POS.
  final legacyHumanCredentialCleaner = LegacyHumanCredentialFallbackCleaner();
  await legacyHumanCredentialCleaner.clean();

  // Configuration (Could be loaded from .env)
  // Backend URL is resolved at RUNTIME below (persisted api_base_url →
  // build-time API_URL define → development default) so ONE artifact can
  // serve any environment. The define is only one of the resolution inputs.
  const String buildTimeApiUrl = String.fromEnvironment('API_URL');
  const String provisionedDeviceId = String.fromEnvironment('DEVICE_ID');

  // #526 B3/B6: Apply any validated pending terminal backup restore atomically
  // BEFORE Floor opens `app_database.db` (zero stale sqflite handles).
  final dbDirectory = await sqflite.getDatabasesPath();
  final appliedRestore = await TerminalBackupService.applyPendingRestoreIfPresent(
    databasePath: '$dbDirectory/app_database.db',
  );

  // Initialize Database
  final database = await $FloorAppDatabase
      .databaseBuilder('app_database.db')
      .addMigrations(allMigrations)
      .addCallback(inventoryMovementAppendOnlyCallback)
      .build();

  if (appliedRestore != null) {
    await database.localConfigDao.saveConfig(
      LocalConfigEntity(
        key: 'last_database_restore_json',
        value: jsonEncode({
          'restoredAtIso': appliedRestore.restoredAtIso,
          'manifest': appliedRestore.manifest.toJson(),
          'auditChainReport': appliedRestore.auditChainReport,
        }),
      ),
    );
  }

  // Populate seed test data if not present
  await DatabaseSeeder.seedAll(database);

  // Offline startup backfill: rebuild incomplete/outdated fiscal projections from stored canonical snapshots.
  // Fails closed on snapshot read/repair failure to prevent initializing fiscal-dependent consumers in corrupt state.
  await FiscalBootstrapRunner.fromDatabase(database).run();

  // Resolve the backend transport ONCE at startup, never per request: a URL
  // change applies on the next app start. Transport only — this must never
  // gate the sale path, DGI numbering, or any fiscal operation.
  final startupTransport = await resolveStartupTransport(
    configDao: database.localConfigDao,
    buildTimeApiUrl: buildTimeApiUrl,
  );
  final baseUrl = startupTransport.transportBaseUrl;
  if (!startupTransport.resolution.isConfigured) {
    debugPrint(
      '[ApiUrl] Server not configured: no persisted api_base_url and no '
      'API_URL define. Backend requests fail locally with '
      'UnconfiguredBackendException (no server is contacted) until the '
      'terminal is provisioned; sales are unaffected.',
    );
  }

  // Initialize Services & Repositories
  final terminalIdentityService = TerminalIdentityService(
    database.localConfigDao,
  );
  final hardwareFingerprintService = HardwareFingerprintService();
  final deviceId = await terminalIdentityService
      .resolveDeviceId(buildTimeDeviceId: provisionedDeviceId);
  final dioClients = PosDioClients(baseUrl: baseUrl);
  final dio = dioClients.app;
  final localAuthService = LocalAuthService();
  final capabilityCache = TenantCapabilityCache(
    configDao: database.localConfigDao,
    clock: StopwatchMonotonicClock(),
    bootSessionId: const Uuid().v4(),
  );
  final credentialStore = FlutterSecureCloudCredentialStore();
  final barrierStore = SharedPreferencesCloudRevocationBarrierStore();
  final credentialCoordinator = CloudCredentialCoordinator(
    credentialStore,
    commitId: () => const Uuid().v4(),
    barrierStore: barrierStore,
  );
  final refreshDio = dioClients.refresh;

  // Dedicated pre-auth client for the linking code claim (issue #556):
  // bare Dio with NO interceptors, so no Authorization header can ever be
  // attached to the pre-auth link exchange. It receives the resolved URL at
  // construction only.
  final claimDio = dioClients.claim;

  // Tenant configuration store (slug write-through from provisioning, issue #556)
  final tenantConfigService = TenantConfigService(database.localConfigDao);

  // Dedicated Device Sync Infrastructure
  final deviceSyncExchangeDio = dioClients.deviceSyncExchange;
  final deviceSyncStore = ResilientDeviceSyncCredentialStore(
    preferredStore: FlutterSecureDeviceSyncCredentialStore(),
    fallbackStore: AppPrivateDeviceSyncCredentialStore(database.localConfigDao),
  );
  final deviceSyncExchangePort = DioDeviceSyncExchangePort(
    deviceSyncExchangeDio,
  );
  final deviceSyncCoordinator = DeviceSyncCredentialCoordinator(
    store: deviceSyncStore,
    exchangePort: deviceSyncExchangePort,
    resolveDeviceId: () async => deviceId,
  );
  final syncDio = dioClients.sync;
  syncDio.interceptors.add(
    DeviceSyncAuthInterceptor(
      coordinator: deviceSyncCoordinator,
      clientDio: syncDio,
    ),
  );
  // ENT-04 / Issue #1079: offline entitlement snapshot cache (catalog §6).
  // Same storage precedent as the capability cache above: a JSON payload under
  // `local_configs` keyed `entitlements:<tenantId>`, no Floor entity. Rides
  // the dedicated DEVICE client (`syncDio` + `DeviceSyncAuthInterceptor`) so
  // an activated terminal never depends on a human cloud session or triggers
  // false session-expired alerts when `owner_dashboard` rotates human tokens.
  final entitlementSnapshotService = EntitlementSnapshotService(
    configDao: database.localConfigDao,
    dio: syncDio,
    resolveTenantId: () async =>
        (await database.localConfigDao.getConfigByKey(
          TenantConfigService.tenantIdKey,
        ))
            ?.value,
  );

  // Issue #1008: Ed25519-signed offline license lease cache + clock-rollback guard.
  final offlineLicenseService = OfflineLicenseService(
    configDao: database.localConfigDao,
    dio: syncDio,
    resolveTenantId: () async =>
        (await database.localConfigDao.getConfigByKey(
          TenantConfigService.tenantIdKey,
        ))
            ?.value,
    resolveTerminalId: () async =>
        (await database.localConfigDao.getConfigByKey(
          TerminalIdentityService.localDeviceIdKey,
        ))
            ?.value ??
        deviceId,
  );

  // Activation Sync Adapter & Bootstrap Coordinator (Derived one-shot provisioning for OWNER)
  final activationSyncPort = DioActivationSyncPort(dio, deviceSyncCoordinator);
  final deviceSyncBootstrapCoordinator = DeviceSyncBootstrapCoordinator(
    store: deviceSyncStore,
    activationSyncPort: activationSyncPort,
    resolveDeviceId: () async => deviceId,
    credentialCoordinator: deviceSyncCoordinator,
    onTenantSlugCaptured: (slug) => tenantConfigService.persistTenantSlug(slug),
  );

  final authRepository = AuthRepositoryImpl(
    database.userDao,
    database.securityProfileDao,
    localAuthService,
    dio,
    capabilityCache: capabilityCache,
    credentialCoordinator: credentialCoordinator,
    bootstrapCoordinator: deviceSyncBootstrapCoordinator,
    cleaner: legacyHumanCredentialCleaner,
    claimDio: claimDio,
  );

  SyncService? activeSyncService;

  // Add Cloud Auth, Automatic Refresh & Path Normalization Interceptor
  dio.interceptors.add(
    CloudAuthInterceptor(
      coordinator: credentialCoordinator,
      refreshDio: refreshDio,
      clientDio: dio,
      tokenFallback: () => authRepository.getAccessToken(),
      tenantSlugResolver: () => tenantConfigService.getTenantSlug(),
      onReauthenticationRequired: () {
        debugPrint(
          "[CloudAuth] Reautenticación requerida: sesión cloud expirada o revocada.",
        );
        authRepository.notifyReauthenticationRequired();
        activeSyncService?.notifyAuthBlocked();
        rootScaffoldMessengerKey.currentState?.showSnackBar(
          const SnackBar(
            content: Text(
              'Sesión en la nube expirada o revocada. Se requiere iniciar sesión nuevamente.',
            ),
            backgroundColor: Colors.red,
            duration: Duration(seconds: 8),
          ),
        );
      },
    ),
  );

  // D-18 part 2: the audit stream rides the DEVICE client (syncDio +
  // DeviceSyncAuthInterceptor). The human client (dio + CloudAuthInterceptor)
  // pre-send-rejects when logout() cleared the cached user credential — e.g.
  // after CERRAR SESIÓN + offline-PIN unlock — so audit rows pushed on it can
  // never reach POST /identity/audit, which is now device transport on the
  // backend. Both repository call sites are POST /identity/audit; there are
  // no RolesGuard-only GETs in this repository, so no per-call client split
  // is needed.
  final auditRepository = AuditRepositoryImpl(
    database.auditDao,
    authRepository,
    syncDio,
    deviceId,
    capabilityCache: capabilityCache,
    forensicAlertDao: database.forensicAlertDao,
  );

  // #526 B6/AC-10: Non-silent forensic audit event when a backup was restored.
  if (appliedRestore != null) {
    try {
      await auditRepository.log(
        'DATABASE_RESTORED',
        metadata: jsonEncode({
          'restoredAtIso': appliedRestore.restoredAtIso,
          'invoiceCount': appliedRestore.manifest.invoiceCount,
          'dgiCurrentNumber': appliedRestore.manifest.dgiCurrentNumber,
          'auditChainReport': appliedRestore.auditChainReport,
        }),
      );
    } catch (_) {
      // Non-fatal: `last_database_restore_json` already persists the restore
      // notice if no user session is active yet at cold start.
    }
  }

  final inventoryRepository = InventoryRepositoryImpl(
    insumoDao: database.insumoDao,
    recipeDao: database.recipeDao,
    recipeVersionDocumentDao: database.recipeVersionDocumentDao,
    countSessionDao: database.countSessionDao,
    countLineDao: database.countLineDao,
    forensicAlertDao: database.forensicAlertDao,
    movementDao: database.movementDao,
    movementSyncStateDao: database.movementSyncStateDao,
    supplierDao: database.supplierDao,
    warehouseDao: database.warehouseDao,
    uomConversionDao: database.uomConversionDao,
    batchDao: database.batchDao,
    purchaseDao: database.purchaseDao,
    productionOrderDocumentDao: database.productionOrderDocumentDao,
    productionTransactionDao: database.productionTransactionDao,
    dio: dio,
    database: database,
  );
  final alertService = AlertServiceImpl(inventoryRepository);
  await alertService.hydrateInbox();
  // #601: the negative-stock regularization lifecycle is wired into the
  // production graph. Sales over zero/negative stock are persisted with
  // PROVISIONAL costing (10) and enqueued atomically (SalesTransactionDao);
  // replenishment purchases trigger retrocalculation (MovementEngineImpl).
  final regularizationService = NegativeStockRegularizationService(
    database: database,
    engine: const KardexRecalculationEngine(),
  );
  final movementEngine = MovementEngineImpl(
    inventoryRepository,
    alertService,
    regularizationService: regularizationService,
  );

  // Sales Module Initialization
  final numberingService = DgiNumberingServiceImpl(
    database.localConfigDao,
    database.invoiceDao,
  );
  // D-1/D-16: the boot sequence NEVER writes fiscal numbering. The
  // 1-1000 pilot provisioning that ran here on every boot manufactured the
  // duplicate invoice numbers B0.4 fails closed on. An unconfigured
  // sequence stays absent: the first sale fails with
  // FISCAL_SEQUENCE_UNCONFIGURED and directs configuration instead of
  // materializing a fiction.

  final processInventoryUseCase = ProcessSaleInventoryUseCase(movementEngine);
  final reverseInventoryUseCase = ReverseSaleInventoryUseCase(movementEngine);

  final salesRepository = SalesRepositoryImpl(
    database: database,
    invoiceDao: database.invoiceDao,
    itemDao: database.invoiceItemDao,
    paymentDao: database.paymentDao,
    transactionDao: database.salesTransactionDao,
    numberingService: numberingService,
    movementEngine: movementEngine,
    auditRepository: auditRepository,
    processInventoryUseCase: processInventoryUseCase,
    reverseInventoryUseCase: reverseInventoryUseCase,
    inventoryRepository: inventoryRepository,
  );

  // Terminal Activation Stack: guided enrollment path dependencies. The
  // printer port is resolved from the STORED printer profile (read through
  // PrinterConfigService, offline-first), never from a hard-coded default.
  final activationConfigAdapter = ActivationRequiredConfigAdapter(
    database: database,
  );
  final activationPrinterConfigService = PrinterConfigService(
    database.localConfigDao,
  );
  // Printer port is resolved dynamically per-check inside each runner so a
  // profile configured after app startup is honored without a restart.
  final activationPreOfflineRunner = ActivationPreOfflineRunner(
    database: database,
    configAdapter: activationConfigAdapter,
    terminalIdentityService: terminalIdentityService,
    printerConfigService: activationPrinterConfigService,
  );
  final activationControlledSaleRunner = ActivationControlledSaleRunner(
    database: database,
    salesRepository: salesRepository,
    printerConfigService: activationPrinterConfigService,
  );
  final activationReconnectSyncRunner = ActivationReconnectSyncRunner(
    database: database,
    syncPort: activationSyncPort,
  );
  final activationDiscoveryService = ActivationAttemptDiscoveryService(
    database: database,
    syncPort: activationSyncPort,
    terminalIdentityService: terminalIdentityService,
  );
  final activationVerificationSaleCleanupRunner =
      ActivationVerificationSaleCleanupRunner(
    database: database,
    salesRepository: salesRepository,
  );
  final activationSessionService = ActivationSessionService(
    database: database,
    discoveryService: activationDiscoveryService,
    preOfflineRunner: activationPreOfflineRunner,
    controlledSaleRunner: activationControlledSaleRunner,
    reconnectSyncRunner: activationReconnectSyncRunner,
    cleanupRunner: activationVerificationSaleCleanupRunner,
  );
  // The device-sync bootstrap cannot run at login when no finalized attempt
  // exists yet (closed bootstrap cycle). Trigger it right after activation
  // succeeds so the device credential is provisioned and committed.
  activationSessionService.onActivationComplete = () async {
    try {
      final user = await authRepository.getCurrentUser();
      if (user != null) {
        await deviceSyncBootstrapCoordinator.bootstrap(user: user);
      }
    } catch (e) {
      debugPrint('[ActivationBootstrap] post-activation bootstrap failed: $e');
    }
  };
  // L1-10c: terminal priming before activation prepare(). Uses the same
  // human-authenticated Dio client as DioActivationSyncPort (the trust level
  // of the activation discovery call); the device path is untouched.
  final activationPrimingService = ActivationPrimingService(
    database: database,
    primingPort: DioActivationPrimingPort(dio),
  );

  final connectivityService = NetworkConnectivityService(dio);
  // Issue #924 (T4/D9/D13): the voucher redemption rides the SAME
  // human-authenticated Dio client the activation flow uses (user JWT;
  // the tenant context is credential-derived on the backend), and the
  // durable confirm outbox retries POST /vouchers/confirm after a network
  // failure right after a sale commits. Drains on connectivity regained
  // and once at startup.
  final voucherRedemptionPort = DioVoucherRedemptionPort(dio);
  final promotionValidationPort = DioPromotionValidationPort(dio);
  final voucherConfirmOutbox = VoucherConfirmOutbox(
    dao: database.voucherConfirmOutboxDao,
    port: voucherRedemptionPort,
    terminalIdResolver: () => deviceId,
  );
  voucherConfirmOutbox.start(
    connectivityStream: connectivityService.onConnectivityChanged,
  );
  // NOTE: connectivityService.start() fires GET /v1/health. Like background
  // sync, it must stay gated until the terminal is linked (issue #556):
  // started below, alongside syncService.start(), only when linked.

  final ohacOutboxRegistry = OhacOutboxRegistry();
  final forensicAlertLifecycleOutbox = ForensicAlertLifecycleOutbox(
    dao: database.forensicAlertLifecycleOutboxDao,
    syncDio: syncDio,
  );
  ohacOutboxRegistry.register(forensicAlertLifecycleOutbox);
  final ohacAuthorizationService = OhacAuthorizationService(
    ohacDeliveryDao: database.ohacDeliveryDao,
    ohacOutboxRegistry: ohacOutboxRegistry,
    readPosBuild: readOhacPosBuild,
  );

  final syncService = SyncService(
    auditRepository,
    salesRepository,
    inventoryRepository,
    syncDio,
    database: database,
    connectivityService: connectivityService,
    // Queued-reconciliation identity repair: the sync path backfills
    // legacy pending rows that carry an empty reconciledByUserId with the
    // same acting-operator identity the cash path uses
    // (AuthRepository.getCurrentUser). Optional callback, sync-time call.
    resolveActingUserId: () async => (await authRepository.getCurrentUser())?.id,
    // ENT-04 (catalog §6.3): plan refusals are recorded here and released
    // when the snapshot changes; the UI (ENT-05) watches the same service.
    entitlements: entitlementSnapshotService,
    offlineLicense: offlineLicenseService,
    ohacOutboxRegistry: ohacOutboxRegistry,
  );
  activeSyncService = syncService;

  // Issue #556: pre-auth linking gate, resolved BEFORE any login attempt or
  // backend traffic. Terminals without a stored tenant slug are gated
  // behind terminal linking and background sync stays stopped until the
  // terminal is linked (wiring-only gate; SyncService itself is untouched).
  final storedTenantSlug = await tenantConfigService.getTenantSlug();
  final initialRoute = resolveStartupRoute(storedTenantSlug);
  final isTerminalLinked = initialRoute == '/';
  RetentionMaintenance? retentionMaintenance;
  if (isTerminalLinked) {
    connectivityService.start();
    // ENT-04: load the last stored snapshot (local SQLite, cheap, awaited)
    // and fire-and-forget the backend refresh so the first frame never waits
    // on the network. Both calls swallow their own failures by contract.
    await entitlementSnapshotService.load();
    unawaited(entitlementSnapshotService.refresh());
    await offlineLicenseService.load();
    unawaited(offlineLicenseService.refresh());
    syncService.start();
    forensicAlertLifecycleOutbox.start(
      connectivityStream: connectivityService.onConnectivityChanged,
    );

    // #528 R1+R2: the retention/lifecycle trigger. The purge existed inside
    // DurablePrintService but was never invoked (orphan class) and nothing
    // measured the device lifecycle. Boot + every 24h: purge past the
    // configurable window (strictly preserving DGI invoices and kardex) and
    // log the row counts + DB size (the measurement the issue demands
    // before sizing any threshold). Retention must NEVER block startup —
    // every failure here is logged and swallowed.
    try {
      final retentionPrinterConfig =
          await activationPrinterConfigService.getPrinterConfig();
      final durablePrintService = DurablePrintService(
        database: database,
        printerPort: PrinterResolver.resolve(retentionPrinterConfig),
        auditRepository: auditRepository,
      );
      final retentionInstance = RetentionMaintenance(
        database: database,
        durablePrintService: durablePrintService,
      );
      retentionMaintenance = retentionInstance;
      unawaited(retentionInstance.runOnce(now: DateTime.now()));
      Timer.periodic(
        const Duration(hours: 24),
        (_) => unawaited(retentionInstance.runOnce(now: DateTime.now())),
      );
    } catch (e) {
      developer.log(
        '[RETENTION] wiring skipped: $e',
        name: 'RetentionMaintenance',
      );
    }
  }

  // T1 (OTA automatic discovery): build the OTA coordinator at app-root,
  // BEFORE runApp, so its lifetime is the whole app session and never depends
  // on the terminal-identity settings screen being opened. Offline-first:
  // construction only stores closures and OtaInitial state — no I/O here.
  final otaDependencies = buildOtaDependencies(
    localConfigDao: database.localConfigDao,
    cashierSessionDao: database.cashierSessionDao,
    discoveryDio: dio,
    getStorageDirectory: getApplicationSupportDirectory,
    // The fiscal gate scopes its open-shift lookup to the acting user and
    // this terminal, the same resolution the cash-shift opener uses
    // (deviceId below). Resolved at ACTION time so a login that happens
    // after the coordinator was built is honoured.
    resolveActingUserId: () async => (await authRepository.getCurrentUser())?.id,
    resolveTerminalId: () async => deviceId,
  );

  // T2 (OTA automatic discovery): silent discovery loop. Lifetime is the app
  // session, like the coordinator itself; it owns only scheduling, backoff,
  // and the silent-offer surface. It calls
  // OtaUpdateCoordinator.discoverSilently() and NEVER mutates the interactive
  // OtaUpdateState machine (AC3) — no tick can clobber an in-flight
  // OtaDownloading or flash OtaFailed on a network blip.
  // T3 (AC5): the suppression store is built inside buildOtaDependencies and
  // makes the highest surfaced versionCode survive process restarts.
  final otaDiscoveryService = OtaDiscoveryService(
    otaCoordinator: otaDependencies.otaCoordinator,
    connectivityChanges: connectivityService.onConnectivityChanged,
    offerSuppressionStore: otaDependencies.releaseOfferSuppressionStore,
  );

  // T2: same pre-auth linking gate as connectivityService.start() /
  // syncService.start() above (issue #556): an unlinked terminal has no
  // backend URL and must not poll /v1/releases/latest. The first silent
  // check runs inside start(), satisfying AC1 (one check at process start).
  if (isTerminalLinked) {
    // start() is awaited so the suppression record (T3, AC5) is loaded once
    // before the first check is scheduled; it performs no other I/O.
    await otaDiscoveryService.start();
  }

  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(
          create: (_) => LoginViewModel(
            authRepository,
            resolveTenantSlug: () => tenantConfigService.getTenantSlug(),
            onOnlineLoginSuccess: () async {
              await activationPrimingService.primeIfNeededAfterLogin();
            },
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => LinkTerminalViewModel(
            authRepository,
            deviceId: deviceId,
            persistTenantSlug: (slug) => tenantConfigService.persistTenantSlug(slug),
            persistTenantId: (tenantId) =>
                tenantConfigService.persistTenantId(tenantId),
            hardwareFingerprintService: hardwareFingerprintService,
            terminalIdentityService: terminalIdentityService,
            deviceSyncCredentialStore: deviceSyncStore,
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => LockScreenViewModel(authRepository, database.userDao),
        ),
        ChangeNotifierProvider(
          create: (_) => SupplierViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => WarehouseViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) =>
              InsumoViewModel(inventoryRepository, alertService: alertService),
        ),
        ChangeNotifierProvider(
          create: (_) => PurchaseViewModel(
            inventoryRepository,
            movementEngine,
            regularizationService,
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => ShrinkageViewModel(
            inventoryRepository,
            movementEngine,
            authRepository: authRepository,
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => ForensicAlertViewModel(alertService),
        ),
        ChangeNotifierProvider(
          create: (_) =>
              PhysicalCountViewModel(inventoryRepository, movementEngine),
        ),
        ChangeNotifierProvider(
          create: (_) => KardexViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => ProductionOrderViewModel(
            inventoryRepository,
            movementEngine,
            authRepository: authRepository,
            terminalIdProvider: () => auditRepository.deviceId,
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => UserManagementViewModel(authRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => RecipeViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => InventoryValuationViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => CogsReportViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => StockAlertsViewModel(inventoryRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => DgiReportViewModel(salesRepository, database),
        ),
        ChangeNotifierProvider(
          create: (_) => BusinessProfileViewModel(
            database.localConfigDao,
            inventoryRepository,
            syncService,
            database.fiscalConfigLocalDao,
          ),
          lazy: false,
        ),
        // Company identity parity P4 (S7/L4): the adoption service is wired
        // into the hardware screen so a HUMAN can adopt the company logo.
        // ONE PrinterConfigService is shared between the view model and the
        // adoption service, so the adoption's write lands on the SAME
        // service every read in this screen goes through. The affordance is
        // only reachable when the fiscal snapshot actually carries a cloud
        // logo REFERENCE (canAdoptCompanyLogo): a tenant with no cloud logo
        // sees nothing new here and prints exactly what it printed before
        // this feature existed.
        ChangeNotifierProvider(
          create: (_) {
            final printerConfigService = PrinterConfigService(
              database.localConfigDao,
            );
            return HardwareSettingsViewModel(
              configService: printerConfigService,
              companyLogoAdoption: CompanyLogoAdoptionService(
                database: database,
                configService: printerConfigService,
                logoPort: DioCompanyLogoPort(syncDio),
              ),
            );
          },
        ),
        // T1 (OTA automatic discovery): the coordinator is materialized in
        // main() before runApp and registered as its own app-root provider
        // with lazy: false, so it exists before any screen opens — the
        // discovery timer runs without a human ever opening the
        // terminal-identity settings screen.
        ChangeNotifierProvider<OtaUpdateCoordinator>(
          create: (_) => otaDependencies.otaCoordinator,
          lazy: false,
        ),
        // T3b: register the SAME otaDiscoveryService instance constructed in
        // main() above as an app-root provider so the OTA card can render
        // silently discovered offers. Never a second service or a second
        // discovery cycle.
        ChangeNotifierProvider<OtaDiscoveryService>.value(
          value: otaDiscoveryService,
        ),
        ChangeNotifierProvider(
          create: (context) {
            return TerminalIdentityViewModel(
              configDao: database.localConfigDao,
              printerConfigService:
                  PrinterConfigService(database.localConfigDao),
              apiBaseUrlService: otaDependencies.apiBaseUrlService,
              // Same instance as the app-root provider above — never a
              // second coordinator with a second state machine.
              otaCoordinator: context.read<OtaUpdateCoordinator>(),
              buildTimeApiUrl: buildTimeApiUrl,
            );
          },
        ),
        ChangeNotifierProvider(
          create: (_) => ActivationSessionViewModel(
            sessionService: activationSessionService,
            primingService: activationPrimingService,
            authRepository: authRepository,
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => AuditLogViewModel(auditRepository),
        ),
        ChangeNotifierProvider(create: (_) => SalesHistoryViewModel(database)),
        // SaleViewModel MUST be defined before CashShiftViewModel because
        // CashShiftViewModel's create callback reads SaleViewModel via ctx.read.
        // Construction lives in sale_view_model_wiring.dart so the production
        // wiring test can pin it: a wiring defect is only testable through the
        // exact code path production executes (see that file's header).
        ChangeNotifierProvider(
          create: (_) => buildSaleViewModel(
            salesRepository: salesRepository,
            inventoryRepository: inventoryRepository,
            authRepository: authRepository,
            database: database,
            syncService: syncService,
            deviceId: deviceId,
            licenseService: offlineLicenseService,
            voucherPort: voucherRedemptionPort,
            voucherConfirmOutbox: voucherConfirmOutbox,
            connectivityService: connectivityService,
            promotionValidationPort: promotionValidationPort,
          ),
        ),
        ChangeNotifierProvider(
          create: (ctx) {
            final saleVm = ctx.read<SaleViewModel>();
            final vm = CashShiftViewModel.fromDatabase(
              database: database,
              // Issue #552: the acting user id is resolved from the auth
              // identity source at action time (AuthRepository.getCurrentUser),
              // never from a hard-coded literal.
              authRepository: authRepository,
              auditRepository: auditRepository,
              currentUserRole: saleVm.currentUserRole,
              licenseService: offlineLicenseService,
              // FC-1 (JD-A-002 residual): the cash-shift opener must stamp
              // the SAME terminal the sale path does, or the void guard's
              // scoped session lookup never matches for shifts opened here.
              currentTerminalId: deviceId,
            );
            vm.init();
            return vm;
          },
        ),
        ChangeNotifierProvider(
          create: (_) => TableLayoutViewModel(
            database: database,
            tableOrderService: TableOrderService(database),
          ),
        ),
        ChangeNotifierProvider(
          create: (_) => KitchenDisplayViewModel(
            kitchenOrderService: KitchenOrderService(database),
            tenantConfigService: tenantConfigService,
          ),
        ),
        Provider<AppDatabase>.value(value: database),
        Provider<AuthRepository>.value(value: authRepository),
        Provider<DeviceSyncCredentialStore>.value(value: deviceSyncStore),
        Provider<OhacAuthorizationPort>.value(value: ohacAuthorizationService),
        Provider<ForensicAlertLifecycleOutbox>.value(
          value: forensicAlertLifecycleOutbox,
        ),
        // The INTERFACE, not the implementation: every read in the app asks
        // for `AuditRepository` (`context.read<AuditRepository>()`), and
        // Provider matches by EXACT type. Providing the implementation broke
        // the supervisor override flows in production while the tests kept
        // passing, because the tests wire the interface (the rig caught it:
        // ProviderNotFoundException on the override of the modifier's
        // quantity).
        Provider<AuditRepository>.value(value: auditRepository),
        Provider<AlertService>.value(value: alertService),
        Provider<MovementEngineImpl>.value(value: movementEngine),
        Provider<SalesRepositoryImpl>.value(value: salesRepository),
        Provider<DgiNumberingService>.value(value: numberingService),
        Provider<SyncService>.value(value: syncService),
        Provider<RetentionMaintenance?>.value(value: retentionMaintenance),
        // ENT-05: the plan snapshot the BohRouteGuard reads to decide the
        // premium-locked state. `load()` already ran at startup (before
        // runApp, awaited when linked; failures degrade to `empty()`), so
        // the first frame already knows the plan without blocking the UI.
        Provider<EntitlementSnapshotService>.value(
          value: entitlementSnapshotService,
        ),
        ChangeNotifierProvider<OfflineLicenseService>.value(
          value: offlineLicenseService,
        ),
        Provider<DeviceSyncBootstrapCoordinator>.value(
          value: deviceSyncBootstrapCoordinator,
        ),
        Provider<NetworkConnectivityService>.value(value: connectivityService),
        Provider<TenantConfigService>(
          create: (_) => tenantConfigService,
        ),
        Provider<PrinterConfigService>(
          create: (_) => PrinterConfigService(database.localConfigDao),
        ),
      ],
      child: MyApp(
        alertService: alertService,
        initialRoute: initialRoute,
      ),
    ),
  );
}

ThemeData buildNhilosPosTheme() {
  return ThemeData(
    useMaterial3: true,
    colorScheme: const ColorScheme(
      brightness: Brightness.light,
      primary: NhilosColors.brandPrimary, // Deep Teal (#1E3A40)
      onPrimary: Colors.white,
      primaryContainer: NhilosColors.brandNavy, // Navy (#0F292E)
      onPrimaryContainer: Colors.white,
      secondary: NhilosColors.textSecondary, // Slate 500 (#64748B)
      onSecondary: Colors.white,
      tertiary: NhilosColors.brandNavy,
      onTertiary: Colors.white,
      error: NhilosColors.danger, // Red 600 (#DC2626)
      onError: Colors.white,
      errorContainer: NhilosColors.dangerLight,
      onErrorContainer: NhilosColors.danger,
      surface: NhilosColors.surface, // Pure White
      onSurface: NhilosColors.textPrimary, // Slate 900 (#0F172A)
      surfaceContainerHighest: NhilosColors.neutralGray, // Slate 100 (#F1F5F9)
      onSurfaceVariant: NhilosColors.textSecondary, // Slate 500
      outline: NhilosColors.borderStrong, // Slate 300 (#CBD5E1)
      outlineVariant: NhilosColors.border, // Slate 200 (#E2E8F0)
    ),
    scaffoldBackgroundColor: NhilosColors.background, // Slate 50 (#F8FAFC)
    fontFamily: 'Inter',
    textTheme: const TextTheme(
      headlineLarge: TextStyle(
        fontSize: 32,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.64, // -0.02em
        height: 1.25, // 40px
        color: NhilosColors.textPrimary,
      ),
      headlineMedium: TextStyle(
        fontSize: 24,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.24, // -0.01em
        height: 1.33, // 32px
        color: NhilosColors.textPrimary,
      ),
      bodyLarge: TextStyle(
        fontSize: 18,
        fontWeight: FontWeight.w400,
        height: 1.55, // 28px
        color: NhilosColors.textPrimary,
      ),
      bodyMedium: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w400,
        height: 1.5, // 24px
        color: NhilosColors.textPrimary,
      ),
      labelLarge: TextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w700,
        height: 1.42, // 20px
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        elevation: 0,
        backgroundColor: NhilosColors.brandPrimary,
        foregroundColor: Colors.white,
        minimumSize: const Size(0, 48),
        shape: const RoundedRectangleBorder(
          borderRadius: NhilosRadii.buttonRadius,
        ),
      ),
    ),
    inputDecorationTheme: const InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: NhilosRadii.buttonRadius,
        borderSide: BorderSide(color: NhilosColors.border, width: 1),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: NhilosRadii.buttonRadius,
        borderSide: BorderSide(color: NhilosColors.border, width: 1),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: NhilosRadii.buttonRadius,
        borderSide: BorderSide(color: NhilosColors.brandPrimary, width: 1.5),
      ),
      contentPadding: EdgeInsets.symmetric(
        horizontal: 16,
        vertical: 12,
      ),
    ),
    cardTheme: const CardThemeData(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: NhilosRadii.cardRadius,
        side: BorderSide(color: NhilosColors.border, width: 1),
      ),
      color: Colors.white,
    ),
  );
}

class MyApp extends StatelessWidget {
  final AlertService alertService;
  final String initialRoute;
  const MyApp({super.key, required this.alertService, this.initialRoute = '/'});

  @override
  Widget build(BuildContext context) {
    return InventoryAlertOverlay(
      alertService: alertService,
      child: MaterialApp(
        scaffoldMessengerKey: rootScaffoldMessengerKey,
        title: 'NHILOS POS',
        navigatorObservers: [appRouteObserver],
        theme: buildNhilosPosTheme(),
        initialRoute: initialRoute,
        onGenerateInitialRoutes: (String initialRouteName) {
          // Single-route initial stack: Flutter's default would root the
          // stack at '/', letting back navigation pop '/link' and reveal
          // login on an unlinked terminal (issue #556 gate bypass).
          return resolveInitialRouteStack(initialRouteName).map((name) {
            final builder = _routes[name] ?? _routes['/']!;
            return MaterialPageRoute<void>(builder: builder);
          }).toList();
        },
        routes: _routes,
      ),
    );
  }

  Map<String, WidgetBuilder> get _routes => {
          '/': (context) => const LoginView(),
          linkTerminalRoute: (context) => const LinkTerminalView(),
          '/lock': (context) => const LockScreenView(),
          '/home': (context) => const SaleView(),
          '/sales': (context) => const SaleView(),
          '/inventory/boh': (context) => const BohRouteGuard(
            permission: BohPermission.shell,
            featureLabel: 'Inventario',
            child: BohNavigationShellView(),
          ),
          '/inventory/items': (context) => const BohRouteGuard(
            permission: BohPermission.shell,
            featureLabel: 'Ítems',
            child: InsumoView(),
          ),
          '/inventory/suppliers': (context) => const BohRouteGuard(
            permission: BohPermission.shell,
            featureLabel: 'Proveedores',
            // ENT-05: premium (catalog §3 — suppliers CRUD is deferred but
            // the directory belongs to the retail pack).
            capability: 'inventory.retail',
            child: SupplierView(),
          ),
          '/inventory/warehouses': (context) => const BohRouteGuard(
            permission: BohPermission.shell,
            featureLabel: 'Almacenes',
            child: WarehouseView(),
          ),
          '/inventory/purchases': (context) => const BohRouteGuard(
            permission: BohPermission.purchasesView,
            featureLabel: 'Compras',
            capability: 'inventory.retail',
            child: PurchaseView(),
          ),
          '/inventory/shrinkage': (context) => const BohRouteGuard(
            permission: BohPermission.shrinkageView,
            featureLabel: 'Mermas',
            capability: 'inventory.retail',
            child: ShrinkageView(),
          ),
          '/inventory/alerts': (context) => const BohRouteGuard(
            permission: BohPermission.alertsView,
            featureLabel: 'Alertas',
            capability: 'inventory.retail',
            child: ForensicAlertView(),
          ),
          '/inventory/alerts/stock': (context) => const BohRouteGuard(
            permission: BohPermission.alertsView,
            featureLabel: 'Alertas de Stock',
            capability: 'inventory.retail',
            child: StockAlertsView(),
          ),
          '/inventory/counts': (context) => const BohRouteGuard(
            permission: BohPermission.countsView,
            featureLabel: 'Conteos y ajustes',
            capability: 'inventory.retail',
            child: PhysicalCountView(),
          ),
          '/inventory/kardex': (context) => const BohRouteGuard(
            permission: BohPermission.kardexView,
            featureLabel: 'Kardex',
            capability: 'inventory.retail',
            child: KardexView(),
          ),
          '/inventory/production': (context) => const BohRouteGuard(
            permission: BohPermission.productionView,
            featureLabel: 'Producción',
            capability: 'inventory.cooking',
            child: ProductionOrderView(),
          ),
          '/inventory/recipes': (context) => const BohRouteGuard(
            permission: BohPermission.recipesView,
            featureLabel: 'Recetas',
            capability: 'inventory.cooking',
            child: RecipeView(),
          ),
          '/inventory/reports/valuation': (context) => const BohRouteGuard(
            permission: BohPermission.valuationView,
            featureLabel: 'Existencias & Valorización',
            capability: 'reports.margins',
            child: InventoryValuationView(),
          ),
          '/inventory/reports/cogs': (context) => const BohRouteGuard(
            permission: BohPermission.cogsView,
            featureLabel: 'Costo de Ventas (COGS)',
            capability: 'reports.margins',
            child: CogsReportView(),
          ),
          '/sales/tables': (context) => const TableLayoutView(),
          '/kitchen': (context) => const KitchenDisplayView(),
          '/sales/reports': (context) => const DgiReportView(),
          '/sales/history': (context) => const SalesHistoryView(),
          '/sales/cash': (context) => const CashShiftView(),
          '/identity/users': (context) => const UserManagementView(),
          '/config/profile': (context) => const BusinessProfileView(),
          '/config/hardware': (context) => const HardwareSettingsView(),
          '/config/terminal': (context) => const TerminalIdentityView(),
          '/config/activation': (context) => const ActivationTerminalView(),
          '/identity/audit': (context) => const AuditLogView(),
        };
}

class PlaceholderHome extends StatelessWidget {
  const PlaceholderHome({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('NHILOS POS')),
      body: const Center(child: Text('Bienvenido al Punto de Venta')),
    );
  }
}
