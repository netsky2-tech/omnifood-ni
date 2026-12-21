import 'package:flutter/foundation.dart';
import 'dart:developer' as developer;
import '../../domain/models/auth/terminal_linking.dart';
import '../../domain/models/config/supervision_policy.dart';
import '../../domain/models/user.dart';
import '../../domain/repositories/auth_repository.dart';
import '../daos/user_dao.dart';
import '../daos/security_profile_dao.dart';
import '../models/security_profile_entity.dart';
import '../models/user_entity.dart';
import '../network/unconfigured_backend_interceptor.dart';
import '../services/local_auth_service.dart';
import '../mappers/user_mapper.dart';
import 'tenant_capability_cache.dart';
import '../../domain/security/cloud_credential_coordinator.dart';
import '../../domain/security/cloud_credential_record.dart';
import '../../domain/security/cloud_credentials.dart';
import '../../domain/security/device_sync_bootstrap_coordinator.dart';
import '../../domain/security/device_sync_exceptions.dart';
import '../security/legacy_human_credential_fallback_cleaner.dart';
import '../security/local_totp_seed_cipher.dart';
import '../security/totp_seed_key_provider.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

class AuthRepositoryImpl implements AuthRepository {
  final UserDao _userDao;
  final SecurityProfileDao _securityProfileDao;
  final LocalAuthService _localAuth;
  final Dio _dio;
  final FlutterSecureStorage _storage;
  SharedPreferences? _prefs;
  User? _currentUser;
  String? _accessToken;
  bool _isPendingSync = false;
  DateTime? _lastSyncTimestamp;
  final Map<String, List<DateTime>> _pinFailures = <String, List<DateTime>>{};
  final Map<String, DateTime> _pinLockedUntil = <String, DateTime>{};
  final TotpSeedKeyProvider _totpSeedKeyProvider;
  final TenantCapabilityCache? _capabilityCache;
  final CloudCredentialCoordinator? _credentialCoordinator;
  final DeviceSyncBootstrapCoordinator? _bootstrapCoordinator;
  final LegacyHumanCredentialFallbackCleaner _cleaner;

  /// Dedicated pre-auth client for the linking code claim (issue #556).
  /// In production wiring this is a bare Dio with NO interceptors; when
  /// absent, the shared client is used with its Authorization header
  /// stripped before the call.
  final Dio? _claimDio;

  /// Backoff duration before retrying linking code claim on 5xx or timeout
  /// (issue #653, cold-start mitigation). Defaults to 1 second.
  final Duration _linkingRetryDelay;

  AuthRepositoryImpl(
    this._userDao,
    this._securityProfileDao,
    this._localAuth,
    this._dio, {
    FlutterSecureStorage? storage,
    TotpSeedKeyProvider? totpSeedKeyProvider,
    TenantCapabilityCache? capabilityCache,
    CloudCredentialCoordinator? credentialCoordinator,
    DeviceSyncBootstrapCoordinator? bootstrapCoordinator,
    LegacyHumanCredentialFallbackCleaner? cleaner,
    Dio? claimDio,
    Duration linkingRetryDelay = const Duration(milliseconds: 1000),
  }) : _storage =
           storage ??
           const FlutterSecureStorage(
             aOptions: AndroidOptions(encryptedSharedPreferences: true),
           ),
       _totpSeedKeyProvider =
           totpSeedKeyProvider ?? DeviceBoundTotpSeedKeyProvider(),
       _claimDio = claimDio,
       _linkingRetryDelay = linkingRetryDelay,
       _capabilityCache = capabilityCache,
       _credentialCoordinator = credentialCoordinator,
       _bootstrapCoordinator = bootstrapCoordinator,
       _cleaner = cleaner ?? LegacyHumanCredentialFallbackCleaner();

  String? _lastAuthError;
  bool _isReauthenticationRequired = false;

  @override
  bool get isPendingSync => _isPendingSync;

  @override
  DateTime? get lastSyncTimestamp => _lastSyncTimestamp;

  @override
  String? get lastAuthError => _lastAuthError;

  @override
  bool get isReauthenticationRequired => _isReauthenticationRequired;

  @override
  void notifyReauthenticationRequired() {
    _isReauthenticationRequired = true;
    _lastAuthError =
        'AUTH_BLOCKED: Reautenticación requerida con el servidor nube (HTTP 401/403)';
  }

  DeviceSyncBootstrapCoordinator? get bootstrapCoordinator =>
      _bootstrapCoordinator;

  LegacyHumanCredentialFallbackCleaner get cleaner => _cleaner;

  Future<LocalTotpSeedCipher> _buildTotpSeedCipher() async {
    final keyMaterial = await _totpSeedKeyProvider.getKeyMaterial();
    return LocalTotpSeedCipher(keyMaterial: keyMaterial);
  }

  Future<void> normalizeLegacyPlaintextTotpSeeds() async {
    final legacyProfiles = await _securityProfileDao
        .findLegacyPlaintextTotpSeeds();
    if (legacyProfiles.isEmpty) {
      return;
    }

    final LocalTotpSeedCipher totpSeedCipher;
    try {
      totpSeedCipher = await _buildTotpSeedCipher();
    } catch (e) {
      debugPrint(
        '[AuthRepository] Cannot normalize TOTP seeds — cipher unavailable: $e',
      );
      return;
    }
    for (final profile in legacyProfiles) {
      final rawSeed = profile.totpSecretSeed;
      if (rawSeed == null || rawSeed.isEmpty) continue;
      final encryptedSeed = totpSeedCipher.encryptNullable(rawSeed);
      if (encryptedSeed == null || encryptedSeed == rawSeed) {
        throw StateError(
          'Failed to normalize legacy plaintext TOTP seed for user ${profile.userId}',
        );
      }
      await _securityProfileDao.updateTotpSecretSeed(
        profile.userId,
        encryptedSeed,
      );
    }
  }

  Future<void> _saveToken(String token) async {
    _accessToken = token;
    _dio.options.headers['Authorization'] = 'Bearer $token';

    if (_credentialCoordinator != null) {
      // Coordinator is the primary secure store (in-memory when Keystore hung).
      // No SharedPreferences fallback for cloud credentials — security requirement.
      return;
    }

    try {
      await _storage
          .write(key: 'access_token', value: token)
          .timeout(const Duration(milliseconds: 500));
    } catch (e) {
      debugPrint(
        '[AuthRepository] Secure storage falló o timeout, sin fallback cloud: $e',
      );
    }
  }

  @override
  Future<User?> loginOnline(String email, String password, {String? tenantSlug}) async {
    _capabilityCache?.clear();
    _lastAuthError = null;
    _isReauthenticationRequired = false;
    final cleanTenantSlug = tenantSlug?.trim() ?? '';
    if (cleanTenantSlug.isEmpty) {
      _lastAuthError =
          'Terminal no vinculada a un negocio. Vincule la terminal antes de iniciar sesión.';
      debugPrint(
        '[AuthRepository] Online login aborted: missing tenantSlug (fail-closed).',
      );
      return null;
    }
    debugPrint('[AuthRepository] POST /identity/login with email: $email');
    try {
      final loginPayload = <String, dynamic>{
        'email': email,
        'pass': password,
        'tenantSlug': cleanTenantSlug,
      };
      final response = await _dio.post(
        '/identity/login',
        data: loginPayload,
      );

      final user = User.fromJson(response.data['user']);
      final token = response.data['access_token'];
      final refreshToken = response.data['refresh_token'] as String?;

      _currentUser = user;
      _isPendingSync = false;
      debugPrint('[AuthRepository] Saving token...');
      await _saveToken(token);
      if (_credentialCoordinator != null && refreshToken != null) {
        try {
          final intent = await _credentialCoordinator!.reserveIntent();
          await _credentialCoordinator!.commit(
            intent,
            CloudCredentials(
              accessToken: token,
              refreshToken: refreshToken,
              userId: user.id,
              tenantId: (user.tenantId != null && user.tenantId!.isNotEmpty)
                  ? user.tenantId!
                  : 'default-tenant',
              issuedAtUtc: DateTime.now().toUtc(),
            ),
          );
        } catch (e) {
          debugPrint(
            '[AuthRepository] Credential coordinator failed (token already persisted): $e',
          );
        }
      }

      debugPrint('[AuthRepository] Refreshing audit capability...');
      await _refreshAuditCapability(user);
      debugPrint('[AuthRepository] Syncing staff...');
      try {
        await syncStaff();
      } catch (e) {
        debugPrint('[AuthRepository] syncStaff failed but continuing: $e');
      }

      if (user.role == UserRole.owner && _bootstrapCoordinator != null) {
        try {
          await _bootstrapCoordinator!.bootstrap(user: user);
        } catch (e) {
          final exceptionClass = e.runtimeType.toString();
          final errorCode = e is DioException
              ? (e.response?.statusCode != null
                    ? 'HTTP_${e.response!.statusCode}'
                    : e.type.name)
              : (e is DeviceSyncException
                    ? e.runtimeType.toString()
                    : 'UNKNOWN');
          debugPrint(
            '[AuthRepository] Device sync bootstrap failed: [$exceptionClass] $errorCode',
          );
        }
      }

      debugPrint('[AuthRepository] Online login successful for ${user.email}');
      return user;
    } on DioException catch (e) {
      // Unconfigured: not a network failure, but still "cannot reach a
      // server": surface the honest copy, then degrade to local auth.
      final isUnconfigured = e is UnconfiguredBackendException;
      if (isUnconfigured) {
        _lastAuthError =
            'Esta terminal no tiene un servidor configurado. '
            'El inicio de sesión en línea no está disponible.';
        debugPrint(
          '[AuthRepository] Online login on an unconfigured transport: '
          'surfacing the no-server condition, not a network error.',
        );
      }
      final isUnauthorized =
          e.response?.statusCode == 401 || e.response?.statusCode == 403;
      if (isUnauthorized) {
        _lastAuthError =
            'Correo o contraseña incorrectos. Verifique sus credenciales.';
        debugPrint(
          '[AuthRepository] Online login rejected by backend: ${e.response?.statusCode}',
        );
        return null;
      }

      final isFallbackAllowed = isUnconfigured ||
          e.type == DioExceptionType.connectionError ||
          e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.receiveTimeout ||
          e.type == DioExceptionType.sendTimeout ||
          (e.response?.statusCode != null && (e.response!.statusCode! >= 500));

      if (!isFallbackAllowed) {
        final status = e.response?.statusCode;
        final detail = e.message?.trim();
        final hasDetail = detail != null && detail.isNotEmpty;
        _lastAuthError = status != null
            ? 'Error del servidor (HTTP $status): ${e.response?.data ?? (hasDetail ? detail : 'solicitud rechazada')}'
            : (hasDetail
                ? 'Error de red: $detail'
                : 'No se pudo conectar con el servidor. Verifique la red o la configuración.');
        debugPrint(
          '[AuthRepository] Online login failed without fallback eligibility: $e',
        );
        return null;
      }

      final localUser = await _findLocalUserByIdentifier(email);
      if (localUser == null) {
        if (!isUnconfigured) {
          _lastAuthError =
              'Sin conexión al servidor y usuario no encontrado localmente.';
        }
        debugPrint(
          '[AuthRepository] Offline fallback denied: unknown local user',
        );
        return null;
      }

      final profile = await _securityProfileDao.findByUserId(localUser.id);
      final pinHash = profile?.pinHash;
      if (profile == null ||
          !profile.isPinEnabled ||
          pinHash == null ||
          pinHash.isEmpty) {
        if (!isUnconfigured) {
          _lastAuthError =
              'Perfil de seguridad local no disponible para este usuario.';
        }
        debugPrint(
          '[AuthRepository] Offline fallback denied: missing local security profile',
        );
        return null;
      }

      final isPinValid = _localAuth.verifyPin(password, pinHash);
      if (!isPinValid) {
        _lastAuthError = 'Contraseña o PIN local incorrecto.';
        debugPrint(
          '[AuthRepository] Offline fallback denied: invalid local credentials',
        );
        return null;
      }

      _currentUser = localUser.toDomain();
      _isPendingSync = true;
      return _currentUser;
    } catch (e) {
      _lastAuthError = 'Error inesperado: $e';
      debugPrint('[AuthRepository] Online login failed: $e');
      return null;
    }
  }

  Future<void> _refreshAuditCapability(User user) async {
    final cache = _capabilityCache;
    final tenantId = user.tenantId;
    if (cache == null || tenantId == null || tenantId.isEmpty) {
      cache?.clear();
      return;
    }
    try {
      final response = await _dio.get('/identity/capabilities/audit');
      final data = response.data;
      if (data is! Map) {
        cache.clear();
        return;
      }
      await cache.refresh(
        tenantId: tenantId,
        response: Map<String, Object?>.from(data),
      );
    } catch (_) {
      cache.clear();
    }
  }

  Future<UserEntity?> _findLocalUserByIdentifier(String identifier) async {
    final normalizedIdentifier = identifier.trim().toLowerCase();
    final directByEmail = await _userDao.findUserByEmail(normalizedIdentifier);
    if (directByEmail != null) {
      return directByEmail;
    }

    final allUsers = await _userDao.findAllUsers();
    for (final user in allUsers) {
      final userEmail = user.email?.trim().toLowerCase();
      if (userEmail == null || userEmail.isEmpty || !userEmail.contains('@')) {
        continue;
      }

      final username = userEmail.split('@').first;
      if (username == normalizedIdentifier) {
        return user;
      }
    }

    return null;
  }

  @override
  Future<TerminalLinking> claimLinkingCode(
    String code,
    String deviceId, {
    String? hardwareFingerprint,
  }) async {
    final claimDio = _claimDio ?? _dio;
    // Pre-auth endpoint: never send credentials, even if a stale token sits
    // on the shared client (issue #556).
    claimDio.options.headers.remove('Authorization');
    final trimmedFingerprint = hardwareFingerprint?.trim();

    Response<dynamic>? response;
    DioException? lastDioException;

    bool isRetryable(DioException e) {
      final status = e.response?.statusCode;
      if (status != null && (status >= 500 && status <= 504)) {
        return true;
      }
      return e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.receiveTimeout ||
          e.type == DioExceptionType.sendTimeout;
    }

    // Issue #653: Railway cold-start mitigation. Auto-retry once on 5xx/timeout.
    for (var attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0 && _linkingRetryDelay > Duration.zero) {
        await Future<void>.delayed(_linkingRetryDelay);
      }
      try {
        response = await claimDio.post(
          '/onboarding/activation/link',
          data: <String, dynamic>{
            // Raw user input, trimmed; case normalization is server-side.
            'code': code.trim(),
            'deviceId': deviceId,
            if (trimmedFingerprint != null && trimmedFingerprint.isNotEmpty)
              'hardwareFingerprint': trimmedFingerprint,
          },
        );
        lastDioException = null;
        break;
      } on DioException catch (e) {
        lastDioException = e;
        final status = e.response?.statusCode;
        debugPrint('[LinkClaim] DioException (attempt ${attempt + 1}): '
            'type=${e.type}, status=$status, '
            'message=${e.message}, url=${e.requestOptions.uri}');
        if (e is UnconfiguredBackendException) {
          break;
        }
        if (status == 401 || status == 403 || status == 429) {
          break;
        }
        if (!isRetryable(e)) {
          break;
        }
      } catch (e) {
        debugPrint('[LinkClaim] Unexpected error: $e');
        throw LinkingClaimException(
          'Error de conexión. Verifique su red e intente de nuevo.',
          statusCode: null,
        );
      }
    }

    if (lastDioException != null) {
      final e = lastDioException;
      final status = e.response?.statusCode;
      if (e is UnconfiguredBackendException) {
        // No socket was ever opened: there is no server URL to connect to,
        // so a network check cannot fix this. Reuse the honest condition
        // already shipped on the server configuration screen.
        throw const LinkingClaimException(
          'Esta terminal no tiene un servidor configurado. Las ventas '
          'siguen funcionando sin conexión, pero la sincronización no '
          'está disponible.',
        );
      }
      if (status == 401 || status == 403) {
        // Backend collapses unknown/expired/claimed/revoked codes into one
        // 401: surface a single generic failure, never enumerate.
        throw LinkingClaimException(
          'Código de vinculación inválido o expirado. Solicite uno nuevo.',
          statusCode: status,
        );
      }
      if (status == 429) {
        throw LinkingClaimException(
          'Demasiados intentos, aguarde un momento.',
          statusCode: status,
        );
      }
      // Issue #653: distinguish cold-start server initialization/crash from
      // client network problem.
      if (status != null && status >= 500 && status <= 504) {
        throw LinkingClaimException(
          'El servidor está iniciando o temporalmente no disponible. Intente de nuevo en unos momentos.',
          statusCode: status,
        );
      }
      throw LinkingClaimException(
        'Error de conexión. Verifique su red e intente de nuevo.',
        statusCode: status,
      );
    }

    final data = Map<String, dynamic>.from(response!.data as Map);
    final rawChallengeId = data['reactivationChallengeId']?.toString().trim();
    return TerminalLinking(
      tenantId: (data['tenantId'] ?? '').toString(),
      slug: (data['slug'] ?? '').toString(),
      deviceId: (data['deviceId'] ?? deviceId).toString(),
      linkedAt: data['linkedAt']?.toString(),
      reactivationChallengeId:
          (rawChallengeId != null && rawChallengeId.isNotEmpty)
              ? rawChallengeId
              : null,
    );
  }

  Dio _preAuthOnboardingDio() {
    final client = _claimDio ?? _dio;
    client.options.headers.remove('Authorization');
    return client;
  }

  TerminalReactivationException _mapReactivationDioError(DioException e) {
    final status = e.response?.statusCode;
    if (e is UnconfiguredBackendException) {
      return const TerminalReactivationException(
        'Esta terminal no tiene un servidor configurado. Las ventas '
        'siguen funcionando sin conexión, pero la sincronización no '
        'está disponible.',
        code: 'UNCONFIGURED_BACKEND',
      );
    }

    String? backendCode;
    final rawData = e.response?.data;
    if (rawData is Map) {
      final codeVal = rawData['code'];
      if (codeVal is String && codeVal.trim().isNotEmpty) {
        backendCode = codeVal.trim();
      }
    }

    switch (backendCode) {
      case 'REACTIVATION_APPROVAL_REQUIRED':
        return TerminalReactivationException(
          'Esperando aprobación desde el panel del negocio o ingresá tu código de recuperación de 6 dígitos.',
          code: backendCode,
          statusCode: status,
        );
      case 'INVALID_RECOVERY_CODE':
        return TerminalReactivationException(
          'Código de recuperación inválido o ya utilizado.',
          code: backendCode,
          statusCode: status,
        );
      case 'REACTIVATION_CHALLENGE_EXPIRED':
        return TerminalReactivationException(
          'La solicitud expiró. Tocá «Buscar nuevamente» para generar una nueva.',
          code: backendCode,
          statusCode: status,
        );
      case 'HARDWARE_FINGERPRINT_MISMATCH':
        return TerminalReactivationException(
          'Este dispositivo no coincide con la solicitud de reactivación.',
          code: backendCode,
          statusCode: status,
        );
      case 'TERMINAL_CREDENTIAL_REVOKED':
        return TerminalReactivationException(
          'La credencial de esta terminal fue revocada y no puede reactivarse.',
          code: backendCode,
          statusCode: status,
        );
      case 'RATE_LIMIT_EXCEEDED':
        return TerminalReactivationException(
          'Demasiados intentos, aguarde un momento.',
          code: backendCode,
          statusCode: status,
        );
    }

    if (status == 429) {
      return TerminalReactivationException(
        'Demasiados intentos, aguarde un momento.',
        code: backendCode ?? 'RATE_LIMIT_EXCEEDED',
        statusCode: status,
      );
    }
    if (status != null && status >= 500 && status <= 504) {
      return TerminalReactivationException(
        'El servidor está iniciando o temporalmente no disponible. Intente de nuevo en unos momentos.',
        code: backendCode,
        statusCode: status,
      );
    }

    return TerminalReactivationException(
      'Error de conexión. Verifique su red e intente de nuevo.',
      code: backendCode,
      statusCode: status,
    );
  }

  @override
  Future<DeviceReactivationLookupResult> lookupReactivationDevice(
    String hardwareFingerprint,
  ) async {
    final client = _preAuthOnboardingDio();
    try {
      final response = await client.post(
        '/onboarding/activation/device-lookup',
        data: <String, dynamic>{
          'hardwareFingerprint': hardwareFingerprint.trim(),
        },
      );
      final data = Map<String, dynamic>.from(response.data as Map);
      final found = data['found'] == true;
      if (!found) {
        return const DeviceReactivationLookupResult.notFound();
      }
      final rawExpiresAt = data['expiresAt']?.toString();
      final expiresAt = rawExpiresAt != null && rawExpiresAt.isNotEmpty
          ? DateTime.tryParse(rawExpiresAt)?.toUtc()
          : null;
      return DeviceReactivationLookupResult(
        found: true,
        recoveryChallengeId: data['recoveryChallengeId']?.toString(),
        status: data['status']?.toString(),
        maskedHint: data['maskedHint']?.toString(),
        expiresAt: expiresAt,
      );
    } on DioException catch (e) {
      throw _mapReactivationDioError(e);
    } catch (_) {
      throw const TerminalReactivationException(
        'No se pudo verificar si esta terminal estuvo vinculada.',
      );
    }
  }

  @override
  Future<CompletedReactivationResult> completeReactivation({
    required String challengeId,
    required String hardwareFingerprint,
    String? recoveryCode,
  }) async {
    final client = _preAuthOnboardingDio();
    final trimmedRecoveryCode = recoveryCode?.trim();
    try {
      final response = await client.post(
        '/onboarding/activation/reactivation/$challengeId/complete',
        data: <String, dynamic>{
          'hardwareFingerprint': hardwareFingerprint.trim(),
          if (trimmedRecoveryCode != null && trimmedRecoveryCode.isNotEmpty)
            'recoveryCode': trimmedRecoveryCode,
        },
      );
      final data = Map<String, dynamic>.from(response.data as Map);
      final expiresAtRaw = (data['expiresAt'] ?? '').toString();
      final parsedExpiresAt = DateTime.parse(expiresAtRaw).toUtc();
      return CompletedReactivationResult(
        tenantId: (data['tenantId'] ?? '').toString(),
        slug: (data['slug'] ?? '').toString(),
        terminalId: (data['terminalId'] ?? '').toString(),
        activationAttemptId: (data['activationAttemptId'] ?? '').toString(),
        credentialId: (data['credentialId'] ?? '').toString(),
        version: (data['version'] as num).toInt(),
        renewalSecret: (data['renewalSecret'] ?? '').toString(),
        expiresAt: parsedExpiresAt,
        previousVersion: (data['previousVersion'] as num?)?.toInt() ?? 0,
      );
    } on DioException catch (e) {
      throw _mapReactivationDioError(e);
    } catch (_) {
      throw const TerminalReactivationException(
        'No se pudo completar la reactivación de la terminal.',
      );
    }
  }

  @override
  Future<void> confirmReactivationCredential({
    required String challengeId,
    required String credentialId,
    required int version,
    required String renewalSecret,
  }) async {
    final client = _preAuthOnboardingDio();
    try {
      await client.post(
        '/onboarding/activation/reactivation/$challengeId/confirm',
        data: <String, dynamic>{
          'credentialId': credentialId,
          'version': version,
          'renewalSecret': renewalSecret,
        },
      );
    } on DioException catch (e) {
      throw _mapReactivationDioError(e);
    } catch (_) {
      throw const TerminalReactivationException(
        'No se pudo confirmar la credencial reactivada.',
      );
    }
  }

  @override
  Future<void> syncStaff() async {
    try {
      await normalizeLegacyPlaintextTotpSeeds();

      LocalTotpSeedCipher? totpSeedCipher;
      try {
        totpSeedCipher = await _buildTotpSeedCipher();
      } catch (e) {
        debugPrint(
          '[AuthRepository] TOTP cipher unavailable — profiles will lack seed encryption: $e',
        );
      }

      debugPrint('[AuthRepository] Syncing staff members...');
      final response = await _dio.get(
        '/identity/staff',
        options: Options(
          headers: const {'x-offline-sync-scope': 'pos-auth-continuity'},
        ),
      );
      final payload = response.data;
      final List<dynamic> staffJson;
      DateTime? parsedSnapshot;

      if (payload is Map<String, dynamic>) {
        final metadata = payload['metadata'];
        if (metadata is Map<String, dynamic>) {
          final snapshotRaw = metadata['snapshot_timestamp'];
          if (snapshotRaw is String && snapshotRaw.isNotEmpty) {
            parsedSnapshot = DateTime.tryParse(snapshotRaw);
          }
        }
        final wrappedStaff = payload['staff'];
        staffJson = wrappedStaff is List<dynamic> ? wrappedStaff : <dynamic>[];
      } else if (payload is List<dynamic>) {
        staffJson = payload;
      } else {
        staffJson = <dynamic>[];
      }

      final users = staffJson
          .map((raw) => Map<String, dynamic>.from(raw as Map))
          .map((json) {
            final sanitized = Map<String, dynamic>.from(json)
              ..remove('security_profile');
            sanitized['pin_hash'] = '';
            return User.fromJson(sanitized);
          })
          .toList();
      final entities = users.map((u) => u.toEntity()).toList();

      // Issue #944: the staff endpoint runs on the USER channel, where the
      // backend masks `pin_hash`/`totp_secret_seed` for every user the
      // requester may not read (a cashier may not read another cashier's
      // hash — see `getStaffForSync` in the backend auth service). The DEVICE
      // channel is the authoritative source for those secrets: it ships the
      // real hashes for the whole tenant staff. So a masked value here is a
      // fact about the REQUESTER, not about the user — writing it over the
      // local row destroyed the hash the device channel had delivered and the
      // cashier could not log in offline anymore. The local value is kept
      // instead, and a null is only written when the payload states the
      // secret is not enabled (or the user has no profile row at all).
      final existingProfiles = await _securityProfileDao.findAll();
      final existingByUserId = <String, SecurityProfileEntity>{
        for (final profile in existingProfiles) profile.userId: profile,
      };

      final profiles = staffJson
          .map((raw) => Map<String, dynamic>.from(raw as Map))
          .map((json) {
            final profile = json['security_profile'] as Map<String, dynamic>?;
            final rawSeed = profile?['totp_secret_seed'] as String?;
            final userId = (profile?['user_id'] ?? json['id']) as String;
            final isPinEnabled =
                (profile?['is_pin_enabled'] as bool?) ?? true;
            final isTotpEnabled =
                (profile?['is_totp_enabled'] as bool?) ?? false;
            final existing = existingByUserId[userId];

            return SecurityProfileEntity(
              userId: userId,
              pinHash: _resolveSyncedSecret(
                incoming: profile?['pin_hash'] as String?,
                existing: existing?.pinHash,
                enabled: isPinEnabled,
                hasProfile: profile != null,
              ),
              totpSecretSeed: _resolveSyncedSecret(
                incoming: totpSeedCipher != null
                    ? totpSeedCipher.encryptNullable(rawSeed)
                    : rawSeed,
                existing: existing?.totpSecretSeed,
                enabled: isTotpEnabled,
                hasProfile: profile != null,
              ),
              isTotpEnabled: isTotpEnabled,
              isPinEnabled: isPinEnabled,
            );
          })
          .toList();

      await _userDao.deleteAllUsers();
      await _securityProfileDao.deleteAll();
      await _userDao.insertUsers(entities);
      await _securityProfileDao.insertProfiles(profiles);
      _lastSyncTimestamp = parsedSnapshot;
      _isPendingSync = false;
      debugPrint(
        '[AuthRepository] Synced ${entities.length} staff members to local DB',
      );
    } catch (e) {
      debugPrint('[AuthRepository] Failed to sync staff: $e');
    }
  }

  /// Resolves one secret field (`pin_hash`, `totp_secret_seed`) when a staff
  /// payload is merged over the locally stored profile.
  ///
  /// The staff endpoint runs on the USER channel, where the backend masks
  /// those secrets for every user the requester may not read. A masked value
  /// is a fact about the REQUESTER, not about the user, so it must never
  /// overwrite the value the DEVICE channel delivered — that channel is the
  /// authoritative source for the tenant's staff secrets.
  ///
  /// A null is written only when the payload states the secret is not
  /// enabled, or when the user has no profile row on the server at all: in
  /// both cases the absence IS the authoritative fact.
  static String? _resolveSyncedSecret({
    required String? incoming,
    required String? existing,
    required bool enabled,
    required bool hasProfile,
  }) {
    if (incoming != null && incoming.isNotEmpty) return incoming;
    if (!hasProfile) return null;
    if (enabled) return existing;
    return null;
  }

  @override
  Future<User?> loginOffline(String userIdOrEmail, String pin) async {
    _capabilityCache?.clear();
    debugPrint(
      '[AuthRepository] Attempting offline login for user: $userIdOrEmail',
    );

    var entity = await _userDao.findUserById(userIdOrEmail);
    entity ??= await _findLocalUserByIdentifier(userIdOrEmail);
    if (entity == null) return null;

    final profile = await _securityProfileDao.findByUserId(entity.id);
    if (profile == null || !profile.isPinEnabled) {
      return null;
    }

    try {
      final pinHash = profile.pinHash;
      if (pinHash != null && pinHash.isNotEmpty) {
        final isPinValid = _localAuth.verifyPin(pin, pinHash);
        if (isPinValid) {
          _currentUser = entity.toDomain();
          return _currentUser;
        }
      }
    } catch (e) {
      debugPrint('[AuthRepository] Exception during PIN verification: $e');
    }
    return null;
  }

  /// Identifies who a credential belongs to, from the LOCAL staff template.
  ///
  /// The operator types their PIN: the terminal checks it against the
  /// downloaded security profiles and says who it is. Nobody transcribes an
  /// identifier, and the answer is available with the WiFi down.
  ///
  /// When [userId] is given, the credential is checked against THAT person
  /// only — the case where the same PIN is shared by more than one member of
  /// the staff and the operator had to say which one they are.
  @override
  Future<List<CredentialMatch>> identifyByCredential({
    required String credential,
    required SupervisionPolicy policy,
    String? userId,
  }) async {
    final normalized = credential.trim();
    if (normalized.isEmpty) return const [];
    final userEntities = await _userDao.findAllUsers();
    final users = userEntities
        .map((entity) => entity.toDomain())
        .toList(growable: false);
    final candidates = userId == null
        ? users
        : users.where((user) => user.id == userId).toList(growable: false);
    final matches = <CredentialMatch>[];
    for (final user in candidates) {
      if (!user.isActive) continue;
      final profile = await _securityProfileDao.findByUserId(user.id);
      if (profile == null) continue;
      if (!profile.isPinEnabled) continue;
      final hash = profile.pinHash;
      if (hash == null || hash.isEmpty) continue;
      if (!_localAuth.verifyPin(normalized, hash)) continue;
      matches.add(
        CredentialMatch.of(
          user,
          isAuthorizingRole: policy.authorizes(user.role.name),
        ),
      );
    }
    return matches;
  }

  @override
  Future<bool> authorizeOverride({
    required String supervisorId,
    String? pin,
    String? totpCode,
  }) async {
    if (pin == null && totpCode == null) return false;

    await normalizeLegacyPlaintextTotpSeeds();

    final profile = await _securityProfileDao.findByUserId(supervisorId);
    if (profile == null) return false;

    final now = DateTime.now();
    final lockedUntil = _pinLockedUntil[supervisorId];
    final pinLocked = lockedUntil != null && now.isBefore(lockedUntil);

    if (pin != null &&
        profile.isPinEnabled &&
        profile.pinHash != null &&
        !pinLocked) {
      if (_localAuth.verifyPin(pin, profile.pinHash!)) {
        _pinFailures.remove(supervisorId);
        _pinLockedUntil.remove(supervisorId);
        return true;
      }
      _registerPinFailure(supervisorId, now);
    }

    if (totpCode != null &&
        profile.isTotpEnabled &&
        profile.totpSecretSeed != null) {
      try {
        final totpSeedCipher = await _buildTotpSeedCipher();
        final decryptedSeed = totpSeedCipher.decryptNullable(
          profile.totpSecretSeed,
        );
        if (decryptedSeed != null &&
            _localAuth.verifyTotp(totpCode, decryptedSeed)) {
          return true;
        }
      } catch (e) {
        debugPrint(
          '[AuthRepository] TOTP verification unavailable — cipher build failed: $e',
        );
      }
    }

    return false;
  }

  void _registerPinFailure(String supervisorId, DateTime now) {
    final windowStart = now.subtract(const Duration(seconds: 60));
    final failures = (_pinFailures[supervisorId] ?? <DateTime>[])
        .where((attempt) => attempt.isAfter(windowStart))
        .toList();
    failures.add(now);
    _pinFailures[supervisorId] = failures;

    if (failures.length >= 3) {
      _pinLockedUntil[supervisorId] = now.add(const Duration(minutes: 5));
      _pinFailures[supervisorId] = <DateTime>[];
    }
  }

  @override
  Future<User?> getCurrentUser() async {
    return _currentUser;
  }

  @override
  Future<String?> getAccessToken() async {
    if (_credentialCoordinator != null) {
      try {
        final recovery = await _credentialCoordinator!.recover();
        final creds = recovery.record?.credentials;
        if (creds != null &&
            recovery.record?.credentialState == CredentialState.active) {
          _accessToken = creds.accessToken;
          return _accessToken;
        }
      } catch (_) {
        // Coordinator threw — no cloud credentials available
      }
      _accessToken = null;
      return null;
    }

    if (_accessToken != null) return _accessToken;

    _prefs ??= await SharedPreferences.getInstance();
    if (_prefs?.getBool('legacy_token_revoked') == true) {
      _accessToken = null;
      return null;
    }

    try {
      _accessToken = await _storage
          .read(key: 'access_token')
          .timeout(const Duration(milliseconds: 300));
    } catch (e) {
      debugPrint('[AuthRepository] Error o timeout leyendo secure storage: $e');
    }
    // No SharedPreferences fallback for cloud credentials — security requirement.
    // Cold start with hung Keystore = no cloud credentials available.
    return _accessToken;
  }

  @override
  Future<void> logout() async {
    _isReauthenticationRequired = false;
    _capabilityCache?.clear();
    _currentUser = null;
    _accessToken = null;
    _dio.options.headers.remove('Authorization');

    if (_credentialCoordinator != null) {
      try {
        await _credentialCoordinator!.clear();
      } catch (e) {
        debugPrint('[AuthRepository] Credential coordinator clear failed: $e');
      }
    } else {
      try {
        await _storage.delete(key: 'access_token');
      } catch (e) {
        debugPrint(
          '[AuthRepository] Error borrando secure storage en logout: $e',
        );
        try {
          _prefs ??= await SharedPreferences.getInstance();
          await _prefs?.setBool('legacy_token_revoked', true);
        } catch (e, st) {
          // Re-audit (observability): the legacy_token_revoked flag is a
          // security-hygiene marker; failing to persist it silently would
          // hide a revoked-but-unmarked legacy token.
          developer.log(
            'Failed to persist legacy_token_revoked flag after secure '
            'storage delete failure.',
            name: 'AuthRepository',
            level: 900, // WARNING
            error: e,
            stackTrace: st,
          );
        }
      }
    }

    await _cleaner.clean();
  }

  @override
  Future<List<User>> getAllUsers() async {
    final entities = await _userDao.findAllUsers();
    return entities.map((e) => e.toDomain()).toList();
  }

  @override
  Future<void> saveUser(User user, {String? pin}) async {
    // If a new pin is provided, save it to SecurityProfile
    if (pin != null && pin.isNotEmpty) {
      final finalPinHash = _localAuth.hashPin(pin);

      var profile = await _securityProfileDao.findByUserId(user.id);
      if (profile != null) {
        await _securityProfileDao.insertProfiles([
          SecurityProfileEntity(
            userId: profile.userId,
            pinHash: finalPinHash,
            totpSecretSeed: profile.totpSecretSeed,
            isTotpEnabled: profile.isTotpEnabled,
            isPinEnabled: true,
          ),
        ]);
      } else {
        await _securityProfileDao.insertProfiles([
          SecurityProfileEntity(
            userId: user.id,
            pinHash: finalPinHash,
            isTotpEnabled: false,
            isPinEnabled: true,
          ),
        ]);
      }
    }

    await _userDao.insertUsers([user.toEntity()]);
  }

  @override
  Future<void> deleteUser(String userId) async {
    final user = await _userDao.findUserById(userId);
    if (user != null) {
      // In a real multi-tenant app, we might just mark as inactive
      // but here we follow the request.
      await _userDao.insertUsers([
        UserEntity(
          id: user.id,
          name: user.name,
          role: user.role,
          pinHash: user.pinHash,
          isActive: false, // Soft delete
          email: user.email,
          tenantId: user.tenantId,
        ),
      ]);
    }
  }
}
