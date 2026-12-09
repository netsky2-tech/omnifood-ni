import 'package:dio/dio.dart';

import '../../../domain/models/activation/activation_attempt_snapshot.dart';
import '../../../domain/security/device_sync_credential_coordinator.dart';
import '../../../domain/security/device_sync_credential_record.dart';
import '../../../domain/security/device_sync_exceptions.dart';
import '../../ports/activation_sync_port.dart';

/// Thrown by [DioActivationSyncPort.fetchActiveAttempt] when the backend
/// response for GET /onboarding/activation/attempts/active cannot be parsed
/// into a valid [ActivationAttemptSnapshot]: a non-object body, a JSON string
/// body, a missing/blank hard identity field (id, tenantId,
/// candidateTerminalId), a missing/invalid pinned field (requiredFiscalRevision,
/// requiredFiscalFingerprint, verificationProductId), or a missing/unparseable
/// serverTimeAnchorAt.
///
/// This is deliberately distinct from `null` (the backend reports no active
/// attempt) and from `DioException` (the backend could not be reached), so
/// callers can fail closed with the right named blocker and never confuse
/// "no attempt" with "unusable payload".
class ActivationAttemptPayloadException implements Exception {
  /// Stable machine-readable error code (e.g. `ACTIVE_ATTEMPT_PAYLOAD_MALFORMED`).
  final String code;

  final String message;

  const ActivationAttemptPayloadException(this.code, this.message);

  @override
  String toString() => 'ActivationAttemptPayloadException($code): $message';
}

class DioActivationSyncPort implements ActivationSyncPort {
  final Dio _dio;
  final DeviceSyncCredentialCoordinator? _coordinator;

  DioActivationSyncPort(this._dio, [this._coordinator]);

  @override
  Future<bool> sendCheck({
    required String attemptId,
    required String checkCode,
    required String status,
    String? evidenceType,
    String? evidenceRef,
    String? occurredAt,
    Map<String, dynamic>? details,
    String? tenantId,
    String? terminalId,
  }) async {
    final resolvedTerminalId = terminalId?.trim() ?? '';
    if (attemptId.trim().isEmpty || resolvedTerminalId.isEmpty) return false;
    try {
      final data = <String, dynamic>{
        'checkCode': checkCode,
        'status': status,
        if (evidenceType?.trim().isNotEmpty ?? false)
          'evidenceType': evidenceType,
        if (evidenceRef?.trim().isNotEmpty ?? false) 'evidenceRef': evidenceRef,
        if (occurredAt?.trim().isNotEmpty ?? false) 'occurredAt': occurredAt,
        if (tenantId?.trim().isNotEmpty ?? false)
          'declarativeTenantId': tenantId,
        'declarativeTerminalId': resolvedTerminalId,
      };
      if (details != null) {
        data['detailsSanitizedJson'] = details;
      }
      final response = await _dio.post<dynamic>(
        'onboarding/activation/attempts/${attemptId.trim()}/checks',
        data: data,
        options: Options(headers: {'x-device-terminal-id': resolvedTerminalId}),
      );
      return _isSuccess(response.statusCode);
    } on DioException catch (e) {
      // Server answered (non-2xx): a deterministic rejection, NOT a transport
      // failure — retrying cannot fix it. Surface it typed (F-10f).
      if (e.response != null) {
        throw ActivationDeliveryRejection(
          code: _errorCodeFromResponse(e.response) ?? 'SERVER_REJECTED',
          detail: 'HTTP ${e.response?.statusCode}',
        );
      }
      return false;
    }
  }

  @override
  Future<bool> sendFirstSaleClaim({
    required String attemptId,
    required Map<String, dynamic> claimPayload,
  }) async {
    final terminalId = (claimPayload['declarativeTerminalId'] as String? ?? '')
        .trim();
    if (attemptId.trim().isEmpty || terminalId.isEmpty) {
      // ignore: avoid_print
      print('[FirstSaleClaim] REJECT: attemptId=$attemptId terminalId=$terminalId');
      return false;
    }
    try {
      final response = await _dio.post<dynamic>(
        'onboarding/activation/attempts/${attemptId.trim()}/first-sale-claim',
        data: claimPayload,
        options: Options(headers: {'x-device-terminal-id': terminalId}),
      );
      // ignore: avoid_print
      print('[FirstSaleClaim] status=${response.statusCode}');
      return _isSuccess(response.statusCode);
    } on DioException catch (e) {
      // ignore: avoid_print
      print('[FirstSaleClaim] DioException: type=${e.type} status=${e.response?.statusCode}');
      // ignore: avoid_print
      print('[FirstSaleClaim] responseBody=${e.response?.data}');
      // Server answered (non-2xx): deterministic rejection (F-10f).
      if (e.response != null) {
        throw ActivationDeliveryRejection(
          code: _errorCodeFromResponse(e.response) ?? 'SERVER_REJECTED',
          detail: 'HTTP ${e.response?.statusCode}',
        );
      }
      return false;
    }
  }

  @override
  Future<bool> sendVerificationSale({
    required String attemptId,
    required Map<String, dynamic> salePayload,
  }) async {
    final terminalId = (salePayload['terminalId'] as String? ?? '').trim();
    final sourceDeviceId = (salePayload['sourceDeviceId'] as String? ?? '')
        .trim();
    if (attemptId.trim().isEmpty ||
        terminalId.isEmpty ||
        terminalId != sourceDeviceId) {
      // ignore: avoid_print
      print('[VerifSale] REJECT: attemptId=$attemptId terminalId=$terminalId sourceDeviceId=$sourceDeviceId');
      return false;
    }
    try {
      final response = await _dio.post<dynamic>(
        'onboarding/activation/attempts/${attemptId.trim()}/verification-sale',
        data: salePayload,
        options: Options(headers: {'x-device-terminal-id': terminalId}),
      );
      // ignore: avoid_print
      print('[VerifSale] status=${response.statusCode} body=${response.data}');
      if (!_isSuccess(response.statusCode)) return false;

      // Backend syncBatch returns HTTP 201 even when individual records are
      // REJECTED (e.g. unique constraint violation). Inspect the results array:
      // if any record was rejected, the verification sale was NOT persisted.
      // A record-level rejection is a deterministic, non-retryable rejection,
      // so it is THROWN typed (F-10f) instead of conflated with `false`.
      final data = response.data;
      if (data is Map) {
        final results = data['results'] as List<dynamic>?;
        if (results != null && results.isNotEmpty) {
          Map<dynamic, dynamic>? firstRejected;
          for (final r in results) {
            if (r is Map) {
              final status = r['status'] as String?;
              if (status == 'REJECTED' ||
                  status == 'IDEMPOTENCY_MISMATCH' ||
                  status == 'BLOCKED_BY_PRIOR_FAILURE') {
                firstRejected = r;
                break;
              }
            }
          }
          if (firstRejected != null) {
            // ignore: avoid_print
            print('[VerifSale] Record was REJECTED by backend syncBatch');
            final recordCode =
                (firstRejected['code'] as String?)?.trim() ?? '';
            throw ActivationDeliveryRejection(
              code:
                  recordCode.isEmpty ? 'RECORD_REJECTED' : recordCode,
              detail: firstRejected['status'] as String?,
            );
          }
        }
      }

      return true;
    } on DioException catch (e) {
      // ignore: avoid_print
      print('[VerifSale] DioException: status=${e.response?.statusCode} body=${e.response?.data}');
      // Server answered (non-2xx): deterministic rejection, NOT a transport
      // failure (F-10f). No response → genuine transport failure → false.
      if (e.response != null) {
        throw ActivationDeliveryRejection(
          code: _errorCodeFromResponse(e.response) ?? 'SERVER_REJECTED',
          detail: 'HTTP ${e.response?.statusCode}',
        );
      }
      return false;
    }
  }

  /// Best-effort extraction of the backend's machine error code from a
  /// response body (commonly under `code` or `error`).
  String? _errorCodeFromResponse(Response<dynamic>? response) {
    final data = response?.data;
    if (data is Map) {
      final code = data['code'] ?? data['error'];
      if (code is String && code.trim().isNotEmpty) return code.trim();
    }
    return null;
  }

  @override
  Future<FinalizeActivationResult> finalizeActivation({
    required String tenantId,
    required String attemptId,
  }) async {
    if (tenantId.trim().isEmpty || attemptId.trim().isEmpty) {
      return const FinalizeActivationResult(
        isSuccess: false,
        status: 'NETWORK_ERROR',
        failureCode: 'ACTIVATION_IDENTITY_MISSING',
      );
    }
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        'onboarding/activation/attempts/${attemptId.trim()}/finalize',
      );
      final data = response.data;
      if (!_isSuccess(response.statusCode) || data == null) {
        return const FinalizeActivationResult(
          isSuccess: false,
          status: 'NETWORK_ERROR',
          failureCode: 'FINALIZE_UNACKNOWLEDGED',
        );
      }
      final status = data['status'] as String? ?? 'FAIL';
      return FinalizeActivationResult(
        isSuccess:
            status == 'PASS' ||
            status == 'PASS_WITH_WARNING' ||
            status == 'FAIL',
        status: status,
        failureCode: data['failureCode'] as String?,
        warningsCount: data['warningsCount'] as int? ?? 0,
      );
    } on DioException {
      return const FinalizeActivationResult(
        isSuccess: false,
        status: 'NETWORK_ERROR',
        failureCode: 'FINALIZE_NETWORK_ERROR',
      );
    }
  }

  @override
  Future<ActivationAttemptSnapshot?> fetchActiveAttempt() async {
    final response = await _dio.get<dynamic>(
      'onboarding/activation/attempts/active',
    );
    if (!_isSuccess(response.statusCode)) return null;
    final raw = response.data;
    // A null (JSON `null`) or blank body means the backend reports no active
    // attempt for the authenticated tenant — distinct from an unusable payload.
    if (raw == null || (raw is String && raw.trim().isEmpty)) return null;
    return _parseAttemptSnapshot(raw);
  }

  @override
  Future<ActivationAttemptSnapshot> startNewAttempt({
    required String candidateTerminalId,
  }) async {
    final response = await _dio.post<dynamic>(
      'onboarding/activation/attempts',
      data: <String, dynamic>{
        'candidateTerminalId': candidateTerminalId.trim(),
      },
    );
    if (!_isSuccess(response.statusCode)) {
      throw ActivationAttemptPayloadException(
        'START_ATTEMPT_FAILED',
        'Backend returned HTTP ${response.statusCode} when starting attempt',
      );
    }
    return _parseAttemptSnapshot(response.data);
  }

  ActivationAttemptSnapshot _parseAttemptSnapshot(dynamic raw) {
    if (raw is! Map) {
      // Covers JSON string bodies and any other non-object shape.
      throw const ActivationAttemptPayloadException(
        'ACTIVE_ATTEMPT_PAYLOAD_MALFORMED',
        'Server returned a non-object active activation attempt payload',
      );
    }

    final data = Map<String, dynamic>.from(raw);
    final attemptId = (data['id'] as String?)?.trim() ?? '';
    final tenantId = (data['tenantId'] as String?)?.trim() ?? '';
    final candidateTerminalId =
        (data['candidateTerminalId'] as String?)?.trim() ?? '';
    if (attemptId.isEmpty || tenantId.isEmpty || candidateTerminalId.isEmpty) {
      throw const ActivationAttemptPayloadException(
        'ACTIVE_ATTEMPT_IDENTITY_MISSING',
        'Active activation attempt payload is missing id, tenantId, or candidateTerminalId',
      );
    }

    // Pinned configuration is never defaulted: a missing or invalid pinned
    // field must fail closed at parse time instead of surfacing one phase
    // later as a confusing REQUIRED_CONFIG_LOCAL.
    final requiredFiscalRevision = data['requiredFiscalRevision'];
    if (requiredFiscalRevision is! num) {
      throw const ActivationAttemptPayloadException(
        'ACTIVE_ATTEMPT_PINNED_FIELD_INVALID',
        'Active activation attempt payload is missing or has an invalid requiredFiscalRevision',
      );
    }
    final requiredFiscalFingerprint =
        (data['requiredFiscalFingerprint'] as String?)?.trim() ?? '';
    if (requiredFiscalFingerprint.isEmpty) {
      throw const ActivationAttemptPayloadException(
        'ACTIVE_ATTEMPT_PINNED_FIELD_INVALID',
        'Active activation attempt payload is missing or has a blank requiredFiscalFingerprint',
      );
    }
    final verificationProductId =
        (data['verificationProductId'] as String?)?.trim() ?? '';
    if (verificationProductId.isEmpty) {
      throw const ActivationAttemptPayloadException(
        'ACTIVE_ATTEMPT_PINNED_FIELD_INVALID',
        'Active activation attempt payload is missing or has a blank verificationProductId',
      );
    }

    // The server time anchor is the backend's server_time_anchor_at value; it
    // must be present and parseable. Local time is never substituted.
    final serverTimeAnchorRaw = data['serverTimeAnchorAt'];
    final serverTimeAnchor =
        serverTimeAnchorRaw is String ? serverTimeAnchorRaw.trim() : '';
    if (serverTimeAnchor.isEmpty ||
        DateTime.tryParse(serverTimeAnchor) == null) {
      throw const ActivationAttemptPayloadException(
        'ACTIVE_ATTEMPT_SERVER_TIME_ANCHOR_INVALID',
        'Active activation attempt payload is missing or has an unparseable serverTimeAnchorAt',
      );
    }

    return ActivationAttemptSnapshot(
      attemptId: attemptId,
      tenantId: tenantId,
      candidateTerminalId: candidateTerminalId,
      requiredFiscalRevision: requiredFiscalRevision.toInt(),
      requiredFiscalFingerprint: requiredFiscalFingerprint,
      verificationProductId: verificationProductId,
      contractVersion: _parseContractVersion(data['contractVersion']),
      assignedAt: (data['startedAt'] as String?)?.trim() ?? '',
      serverTimeAnchorAt: serverTimeAnchor,
    );
  }

  /// Contract version is additive: an older backend that predates it simply
  /// omits the field, and the attempt is treated as legacy V1. A present but
  /// unusable value fails closed to V1 rather than inventing a newer contract.
  int _parseContractVersion(Object? raw) {
    if (raw is num && raw.toInt() >= 2) return raw.toInt();
    return 1;
  }

  bool _isSuccess(int? statusCode) =>
      statusCode != null && statusCode >= 200 && statusCode < 300;

  @override
  Future<DeviceSyncCredentialRecord> provisionDeviceSyncCredential({
    required String attemptId,
    required String expectedDeviceId,
  }) async {
    final cleanAttemptId = attemptId.trim();
    final cleanExpectedDeviceId = expectedDeviceId.trim();
    if (cleanAttemptId.isEmpty || cleanExpectedDeviceId.isEmpty) {
      throw ArgumentError('attemptId and expectedDeviceId must not be blank');
    }

    Response<dynamic> response;
    try {
      response = await _dio.post<dynamic>(
        'onboarding/activation/attempts/$cleanAttemptId/device-sync-credential',
      );
    } on DioException catch (e) {
      final statusCode = e.response?.statusCode;
      final errorData = e.response?.data;
      final errorCode = errorData is Map
          ? errorData['code'] ?? errorData['error']
          : null;

      if (statusCode == 409 && errorCode == 'DEVICE_RECOVERY_REQUIRED') {
        throw DeviceSyncRecoveryRequiredException(
          errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'Device credential requires explicit recovery; auto-bootstrap is blocked',
        );
      }
      if (statusCode == 401 && errorCode == 'DEVICE_REVOKED') {
        throw DeviceSyncRevokedException(
          reason: errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'REVOKED',
        );
      }
      rethrow;
    }

    final raw = response.data;
    if (raw is! Map) {
      throw const DeviceSyncMalformedResponseException(
        'Server returned non-object credential provisioning payload',
      );
    }

    final data = Map<String, dynamic>.from(raw);
    if (data.containsKey('renewalCredentialExpiresAt') &&
        !data.containsKey('expiresAt')) {
      data['expiresAt'] = data['renewalCredentialExpiresAt'];
      data.remove('renewalCredentialExpiresAt');
    }
    data.remove('status');

    final record = DeviceSyncCredentialRecord.fromJson(data);

    if (record.deviceId.trim() != cleanExpectedDeviceId) {
      throw StateError(
        'Provisioned device ID (${record.deviceId}) does not match expected terminal identity ($cleanExpectedDeviceId)',
      );
    }

    return record;
  }

  @override
  Future<DeviceSyncCredentialRecord> provisionBootstrapDeviceSyncCredential({
    required String deviceId,
  }) async {
    final cleanDeviceId = deviceId.trim();
    if (cleanDeviceId.isEmpty) {
      throw ArgumentError('deviceId must not be blank');
    }

    Response<dynamic> response;
    try {
      final reqUrl = '${_dio.options.baseUrl}onboarding/activation/device-sync-credential';
      final reqHeaders = Map<String, dynamic>.from(_dio.options.headers);
      // ignore: avoid_print
      print('[Bootstrap] REQUEST url=$reqUrl headers=${reqHeaders.keys.toList()}');
      response = await _dio.post<dynamic>(
        'onboarding/activation/device-sync-credential',
        data: {'deviceId': cleanDeviceId},
      );
      // ignore: avoid_print
      print('[Bootstrap] status=${response.statusCode}');
    } on DioException catch (e) {
      // ignore: avoid_print
      print('[Bootstrap] FAIL type=${e.type} status=${e.response?.statusCode} url=${e.requestOptions.uri} data=${e.response?.data}');
      final statusCode = e.response?.statusCode;
      final errorData = e.response?.data;
      final errorCode = errorData is Map
          ? errorData['code'] ?? errorData['error']
          : null;

      if (statusCode == 409 && errorCode == 'DEVICE_RECOVERY_REQUIRED') {
        throw DeviceSyncRecoveryRequiredException(
          errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'Device credential requires explicit recovery; auto-bootstrap is blocked',
        );
      }
      if (statusCode == 401 && errorCode == 'DEVICE_REVOKED') {
        throw DeviceSyncRevokedException(
          reason: errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'REVOKED',
        );
      }
      rethrow;
    }

    final raw = response.data;
    if (raw is! Map) {
      throw const DeviceSyncMalformedResponseException(
        'Server returned non-object credential provisioning payload',
      );
    }

    final data = Map<String, dynamic>.from(raw);
    if (data.containsKey('renewalCredentialExpiresAt') &&
        !data.containsKey('expiresAt')) {
      data['expiresAt'] = data['renewalCredentialExpiresAt'];
      data.remove('renewalCredentialExpiresAt');
    }
    data.remove('status');

    final record = DeviceSyncCredentialRecord.fromJson(data);

    if (record.deviceId.trim() != cleanDeviceId) {
      throw StateError(
        'Provisioned device ID (${record.deviceId}) does not match expected terminal identity ($cleanDeviceId)',
      );
    }

    return record;
  }

  @override
  Future<DeviceSyncCredentialRecord> confirmDeviceSyncCredential({
    required String attemptId,
    required String credentialId,
    required String deviceId,
    required int credentialVersion,
    required String renewalSecret,
  }) async {
    final cleanAttemptId = attemptId.trim();
    if (cleanAttemptId.isEmpty) {
      throw ArgumentError('attemptId must not be blank');
    }

    try {
      final response = await _dio.post<dynamic>(
        'onboarding/activation/attempts/$cleanAttemptId/device-sync-credential/confirm',
        data: {
          'credentialId': credentialId,
          'deviceId': deviceId,
          'credentialVersion': credentialVersion,
          'renewalSecret': renewalSecret,
        },
      );

      final raw = response.data;
      if (raw is! Map) {
        throw const DeviceSyncMalformedResponseException(
          'Server returned non-object credential confirm payload',
        );
      }

      final data = Map<String, dynamic>.from(raw);
      if (data.containsKey('renewalCredentialExpiresAt') &&
          !data.containsKey('expiresAt')) {
        data['expiresAt'] = data['renewalCredentialExpiresAt'];
        data.remove('renewalCredentialExpiresAt');
      }
      data.remove('status');

      if (!data.containsKey('renewalSecret') || data['renewalSecret'] == null) {
        data['renewalSecret'] = renewalSecret;
      }

      return DeviceSyncCredentialRecord.fromJson(data);
    } on DioException catch (e) {
      final statusCode = e.response?.statusCode;
      final errorData = e.response?.data;
      final errorCode = errorData is Map
          ? errorData['code'] ?? errorData['error']
          : null;

      if (statusCode == 409 && errorCode == 'DEVICE_RECOVERY_REQUIRED') {
        throw DeviceSyncRecoveryRequiredException(
          errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'Device credential requires explicit recovery; auto-bootstrap is blocked',
        );
      }
      if (statusCode == 401 && errorCode == 'DEVICE_REVOKED') {
        throw DeviceSyncRevokedException(
          reason: errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'REVOKED',
        );
      }
      rethrow;
    }
  }

  @override
  Future<DeviceSyncCredentialRecord> confirmBootstrapDeviceSyncCredential({
    required String credentialId,
    required String deviceId,
    required int credentialVersion,
    required String renewalSecret,
  }) async {
    final cleanDeviceId = deviceId.trim();
    if (cleanDeviceId.isEmpty) {
      throw ArgumentError('deviceId must not be blank');
    }

    try {
      // ignore: avoid_print
      print('[BootstrapConfirm] POST confirm credentialId=$credentialId deviceId=$cleanDeviceId');
      final response = await _dio.post<dynamic>(
        'onboarding/activation/device-sync-credential/confirm',
        data: {
          'credentialId': credentialId,
          'deviceId': cleanDeviceId,
          'credentialVersion': credentialVersion,
          'renewalSecret': renewalSecret,
        },
      );
      // ignore: avoid_print
      print('[BootstrapConfirm] status=${response.statusCode}');

      final raw = response.data;
      if (raw is! Map) {
        throw const DeviceSyncMalformedResponseException(
          'Server returned non-object credential confirm payload',
        );
      }

      final data = Map<String, dynamic>.from(raw);
      if (data.containsKey('renewalCredentialExpiresAt') &&
          !data.containsKey('expiresAt')) {
        data['expiresAt'] = data['renewalCredentialExpiresAt'];
        data.remove('renewalCredentialExpiresAt');
      }
      data.remove('status');

      if (!data.containsKey('renewalSecret') || data['renewalSecret'] == null) {
        data['renewalSecret'] = renewalSecret;
      }

      return DeviceSyncCredentialRecord.fromJson(data);
    } on DioException catch (e) {
      final statusCode = e.response?.statusCode;
      final errorData = e.response?.data;
      final errorCode = errorData is Map
          ? errorData['code'] ?? errorData['error']
          : null;

      if (statusCode == 409 && errorCode == 'DEVICE_RECOVERY_REQUIRED') {
        throw DeviceSyncRecoveryRequiredException(
          errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'Device credential requires explicit recovery; auto-bootstrap is blocked',
        );
      }
      if (statusCode == 401 && errorCode == 'DEVICE_REVOKED') {
        throw DeviceSyncRevokedException(
          reason: errorData is Map && errorData['message'] != null
              ? errorData['message'].toString()
              : 'REVOKED',
        );
      }
      rethrow;
    }
  }
}
