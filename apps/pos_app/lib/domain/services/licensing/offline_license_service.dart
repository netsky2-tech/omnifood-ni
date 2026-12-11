import 'dart:convert';
import 'dart:developer' as developer;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import '../../../data/daos/local_config_dao.dart';
import '../../../data/models/local_config_entity.dart';
import '../../models/licensing/license_lease.dart';
import '../../models/licensing/license_lease_verifier.dart';

/// Issue #1008 — Local Ed25519-verified offline license lease cache with
/// monotonic `last_seen_utc` clock-rollback mitigation.
///
/// Storage uses `local_configs` (`license_lease:<tenantId>` and
/// `license_last_seen_utc:<tenantId>`) so no Floor schema migration is needed.
///
/// Invariants:
/// - Never interrupts an already-open shift or an in-progress sale.
/// - Never blocks read-only DGI invoice history, reprinting, or closing an
///   already-open shift.
/// - `load()` and `refresh()` never throw into the UI.
class OfflineLicenseService extends ChangeNotifier {
  OfflineLicenseService({
    required LocalConfigDao configDao,
    required Dio dio,
    required Future<String?> Function() resolveTenantId,
    required Future<String?> Function() resolveTerminalId,
    LicenseLeaseVerifier? verifier,
    DateTime Function()? nowUtc,
  })  : _configDao = configDao,
        _dio = dio,
        _resolveTenantId = resolveTenantId,
        _resolveTerminalId = resolveTerminalId,
        _verifier = verifier ?? LicenseLeaseVerifier(),
        _nowUtc = nowUtc ?? (() => DateTime.now().toUtc());

  static const String leaseKeyPrefix = 'license_lease:';
  static const String lastSeenKeyPrefix = 'license_last_seen_utc:';
  static const String leasePath = '/v1/sync/inbound/license-lease';
  static const Duration clockRollbackTolerance = Duration(minutes: 5);

  final LocalConfigDao _configDao;
  final Dio _dio;
  final Future<String?> Function() _resolveTenantId;
  final Future<String?> Function() _resolveTerminalId;
  final LicenseLeaseVerifier _verifier;
  final DateTime Function() _nowUtc;

  SignedLicenseLease? _lease;
  DateTime? _lastSeenUtc;
  bool _leaseTampered = false;
  bool _isRefreshing = false;

  SignedLicenseLease? get currentLease => _lease;
  DateTime? get lastSeenUtc => _lastSeenUtc;
  bool get isLeaseTampered => _leaseTampered;
  bool get isRefreshing => _isRefreshing;

  Future<void> load() async {
    try {
      final tenantId = (await _resolveTenantId())?.trim();
      final terminalId = (await _resolveTerminalId())?.trim();
      if (tenantId == null ||
          tenantId.isEmpty ||
          terminalId == null ||
          terminalId.isEmpty) {
        _lease = null;
        _lastSeenUtc = null;
        _leaseTampered = false;
        notifyListeners();
        return;
      }

      final lastSeenRow =
          await _configDao.getConfigByKey('$lastSeenKeyPrefix$tenantId');
      _lastSeenUtc = _parseUtc(lastSeenRow?.value);

      final leaseRow =
          await _configDao.getConfigByKey('$leaseKeyPrefix$tenantId');
      final rawLease = leaseRow?.value;
      if (rawLease == null || rawLease.trim().isEmpty) {
        _lease = null;
        _leaseTampered = false;
      } else {
        final parsed = SignedLicenseLease.tryDecodeRaw(rawLease);
        if (parsed == null) {
          _lease = null;
          _leaseTampered = true;
        } else {
          final valid = await _verifier.verify(
            parsed,
            expectedTenantId: tenantId,
            expectedTerminalId: terminalId,
          );
          if (!valid) {
            _lease = null;
            _leaseTampered = true;
          } else {
            _lease = parsed;
            _leaseTampered = false;
          }
        }
      }

      await _advanceLastSeenIfNeeded(tenantId, _nowUtc());
      notifyListeners();
    } catch (e, st) {
      developer.log(
        '[OFFLINE_LICENSE] Failed to load cached lease',
        name: 'OfflineLicenseService',
        error: e,
        stackTrace: st,
      );
    }
  }

  Future<bool> refresh() async {
    if (_isRefreshing) return false;
    _isRefreshing = true;
    notifyListeners();

    try {
      final tenantId = (await _resolveTenantId())?.trim();
      final terminalId = (await _resolveTerminalId())?.trim();
      if (tenantId == null ||
          tenantId.isEmpty ||
          terminalId == null ||
          terminalId.isEmpty) {
        return false;
      }

      final response = await _dio.get<Object?>(leasePath);
      final data = response.data;
      if (data is! Map) {
        return false;
      }

      final parsed = SignedLicenseLease.tryFromJson(
        Map<String, Object?>.from(data),
      );
      if (parsed == null) {
        return false;
      }

      final valid = await _verifier.verify(
        parsed,
        expectedTenantId: tenantId,
        expectedTerminalId: terminalId,
      );
      if (!valid) {
        developer.log(
          '[OFFLINE_LICENSE] Rejected lease with invalid Ed25519 signature',
          name: 'OfflineLicenseService',
        );
        return false;
      }

      // Anti-replay: never accept an older leaseVersion than already cached.
      if (_lease != null &&
          parsed.payload.leaseVersion < _lease!.payload.leaseVersion) {
        developer.log(
          '[OFFLINE_LICENSE] Rejected stale leaseVersion ${parsed.payload.leaseVersion} < ${_lease!.payload.leaseVersion}',
          name: 'OfflineLicenseService',
        );
        return false;
      }

      await _configDao.saveConfig(
        LocalConfigEntity(
          key: '$leaseKeyPrefix$tenantId',
          value: jsonEncode(parsed.toJson()),
          description: 'Signed offline license lease (#1008)',
        ),
      );

      _lease = parsed;
      _leaseTampered = false;

      final anchor = _maxDate(_nowUtc(), parsed.payload.issuedAt);
      await _advanceLastSeenIfNeeded(tenantId, anchor);
      return true;
    } catch (e) {
      developer.log(
        '[OFFLINE_LICENSE] Lease refresh skipped/failed (offline-tolerant): $e',
        name: 'OfflineLicenseService',
      );
      return false;
    } finally {
      _isRefreshing = false;
      notifyListeners();
    }
  }

  /// Records a monotonic timestamp forward (never backward) so an operator
  /// cannot turn back the device clock to extend an expired grace window.
  Future<void> recordMonotonicActivity() async {
    try {
      final tenantId = (await _resolveTenantId())?.trim();
      if (tenantId == null || tenantId.isEmpty) return;
      await _advanceLastSeenIfNeeded(tenantId, _nowUtc());
    } catch (_) {
      // Never block operational flows on telemetry write failure.
    }
  }

  LicenseEvaluation evaluate({DateTime? nowUtc}) {
    final now = (nowUtc ?? _nowUtc()).toUtc();
    final lease = _lease;
    final ownership =
        lease?.payload.ownershipMode ?? HardwareOwnershipMode.byod;

    if (_leaseTampered) {
      return LicenseEvaluation(
        decision: LicenseDecisionKind.blockedInvalidLease,
        ownershipMode: ownership,
        blockingMessage:
            'El certificado de licencia local fue alterado o no es válido. Conecte el equipo a internet y sincronice para restaurar la licencia.',
      );
    }

    // Before first sync on a newly linked terminal, never block offline.
    if (lease == null) {
      return const LicenseEvaluation(
        decision: LicenseDecisionKind.allowed,
        ownershipMode: HardwareOwnershipMode.byod,
      );
    }

    if (_lastSeenUtc != null &&
        now.isBefore(_lastSeenUtc!.subtract(clockRollbackTolerance))) {
      return LicenseEvaluation(
        decision: LicenseDecisionKind.blockedClockRollback,
        ownershipMode: ownership,
        graceUntil: lease.payload.graceUntil,
        blockingMessage:
            'Se detectó un retroceso en el reloj del dispositivo. Ajuste la fecha y hora automática del equipo y sincronice para abrir un nuevo turno.',
      );
    }

    final payload = lease.payload;

    if (payload.licenseStatus == LicenseStatus.suspended) {
      return LicenseEvaluation(
        decision: LicenseDecisionKind.blockedSuspended,
        ownershipMode: ownership,
        graceUntil: payload.graceUntil,
        blockingMessage: _suspendedMessage(ownership),
      );
    }

    if (now.isAfter(payload.graceUntil)) {
      return LicenseEvaluation(
        decision: LicenseDecisionKind.blockedGraceExpired,
        ownershipMode: ownership,
        remainingDays: 0,
        graceUntil: payload.graceUntil,
        blockingMessage:
            'La ventana de gracia sin conexión venció. Conecte el equipo a internet y sincronice para renovar su licencia y abrir un nuevo turno.',
      );
    }

    final remainingHours = payload.graceUntil.difference(now).inHours;
    final remainingDays =
        remainingHours <= 0 ? 1 : (remainingHours / 24).ceil();

    if (payload.licenseStatus == LicenseStatus.grace ||
        remainingDays <= payload.warningDays) {
      return LicenseEvaluation(
        decision: LicenseDecisionKind.warning,
        ownershipMode: ownership,
        remainingDays: remainingDays,
        graceUntil: payload.graceUntil,
      );
    }

    return LicenseEvaluation(
      decision: LicenseDecisionKind.allowed,
      ownershipMode: ownership,
      remainingDays: remainingDays,
      graceUntil: payload.graceUntil,
    );
  }

  String _suspendedMessage(HardwareOwnershipMode ownership) {
    if (ownership == HardwareOwnershipMode.loaned) {
      return 'Servicio suspendido por morosidad. Este equipo está asignado en comodato/alquiler por NHILOS; regularice su cuenta o coordine la devolución.';
    }
    if (ownership == HardwareOwnershipMode.financed) {
      return 'Licencia de NHILOS POS suspendida por morosidad. Regularice su suscripción y verifique su saldo de financiamiento de hardware para abrir nuevos turnos.';
    }
    return 'Licencia de NHILOS POS suspendida por morosidad. Regularice su pago y sincronice el equipo para abrir nuevos turnos.';
  }

  Future<void> _advanceLastSeenIfNeeded(
    String tenantId,
    DateTime candidateUtc,
  ) async {
    final normalized = candidateUtc.toUtc();
    if (_lastSeenUtc != null && !normalized.isAfter(_lastSeenUtc!)) {
      return;
    }
    _lastSeenUtc = normalized;
    await _configDao.saveConfig(
      LocalConfigEntity(
        key: '$lastSeenKeyPrefix$tenantId',
        value: normalized.toIso8601String(),
        description: 'Monotonic UTC anchor for offline license (#1008)',
      ),
    );
  }

  DateTime? _parseUtc(String? raw) {
    if (raw == null || raw.trim().isEmpty) return null;
    return DateTime.tryParse(raw.trim())?.toUtc();
  }

  DateTime _maxDate(DateTime a, DateTime b) => a.isAfter(b) ? a : b;
}
