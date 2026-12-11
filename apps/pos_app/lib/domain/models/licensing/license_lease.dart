import 'dart:convert';

enum LicenseStatus {
  active('ACTIVE'),
  grace('GRACE'),
  suspended('SUSPENDED');

  const LicenseStatus(this.wireValue);
  final String wireValue;

  static LicenseStatus? tryParse(Object? raw) {
    if (raw is! String) return null;
    for (final value in values) {
      if (value.wireValue == raw.trim()) return value;
    }
    return null;
  }
}

enum HardwareOwnershipMode {
  byod('BYOD'),
  sold('SOLD'),
  financed('FINANCED'),
  loaned('LOANED');

  const HardwareOwnershipMode(this.wireValue);
  final String wireValue;

  static HardwareOwnershipMode? tryParse(Object? raw) {
    if (raw is! String) return null;
    for (final value in values) {
      if (value.wireValue == raw.trim()) return value;
    }
    return null;
  }
}

enum LicenseDecisionKind {
  allowed,
  warning,
  blockedSuspended,
  blockedGraceExpired,
  blockedClockRollback,
  blockedInvalidLease,
}

class LicenseLeasePayload {
  const LicenseLeasePayload({
    required this.version,
    required this.keyId,
    required this.tenantId,
    required this.terminalId,
    required this.licenseStatus,
    required this.ownershipMode,
    required this.issuedAtRaw,
    required this.graceUntilRaw,
    required this.issuedAt,
    required this.graceUntil,
    required this.warningDays,
    required this.leaseVersion,
    required this.nonce,
  });

  final int version;
  final String keyId;
  final String tenantId;
  final String terminalId;
  final LicenseStatus licenseStatus;
  final HardwareOwnershipMode ownershipMode;
  final String issuedAtRaw;
  final String graceUntilRaw;
  final DateTime issuedAt;
  final DateTime graceUntil;
  final int warningDays;
  final int leaseVersion;
  final String nonce;

  /// Canonical 12-line UTF-8 payload matching
  /// `apps/admin_backend/src/modules/licensing/license-signing.service.ts`.
  String serializeCanonical() {
    return [
      'NHILOS-LICENSE-LEASE-V1',
      'version=$version',
      'keyId=$keyId',
      'tenantId=$tenantId',
      'terminalId=$terminalId',
      'licenseStatus=${licenseStatus.wireValue}',
      'ownershipMode=${ownershipMode.wireValue}',
      'issuedAt=$issuedAtRaw',
      'graceUntil=$graceUntilRaw',
      'warningDays=$warningDays',
      'leaseVersion=$leaseVersion',
      'nonce=$nonce',
    ].join('\n');
  }

  static LicenseLeasePayload? tryFromJson(Map<String, Object?> json) {
    final version = _asInt(json['version']);
    final keyId = _asNonEmptyString(json['keyId']);
    final tenantId = _asNonEmptyString(json['tenantId']);
    final terminalId = _asNonEmptyString(json['terminalId']);
    final status = LicenseStatus.tryParse(json['licenseStatus']);
    final ownership = HardwareOwnershipMode.tryParse(json['ownershipMode']);
    final issuedAtRaw = _asNonEmptyString(json['issuedAt']);
    final graceUntilRaw = _asNonEmptyString(json['graceUntil']);
    final warningDays = _asInt(json['warningDays']);
    final leaseVersion = _asInt(json['leaseVersion']);
    final nonce = _asNonEmptyString(json['nonce']);

    if (version == null ||
        keyId == null ||
        tenantId == null ||
        terminalId == null ||
        status == null ||
        ownership == null ||
        issuedAtRaw == null ||
        graceUntilRaw == null ||
        warningDays == null ||
        leaseVersion == null ||
        nonce == null) {
      return null;
    }

    final issuedAt = DateTime.tryParse(issuedAtRaw)?.toUtc();
    final graceUntil = DateTime.tryParse(graceUntilRaw)?.toUtc();
    if (issuedAt == null || graceUntil == null) {
      return null;
    }

    return LicenseLeasePayload(
      version: version,
      keyId: keyId,
      tenantId: tenantId,
      terminalId: terminalId,
      licenseStatus: status,
      ownershipMode: ownership,
      issuedAtRaw: issuedAtRaw,
      graceUntilRaw: graceUntilRaw,
      issuedAt: issuedAt,
      graceUntil: graceUntil,
      warningDays: warningDays,
      leaseVersion: leaseVersion,
      nonce: nonce,
    );
  }

  Map<String, Object?> toJson() => {
        'version': version,
        'keyId': keyId,
        'tenantId': tenantId,
        'terminalId': terminalId,
        'licenseStatus': licenseStatus.wireValue,
        'ownershipMode': ownershipMode.wireValue,
        'issuedAt': issuedAtRaw,
        'graceUntil': graceUntilRaw,
        'warningDays': warningDays,
        'leaseVersion': leaseVersion,
        'nonce': nonce,
      };
}

class SignedLicenseLease {
  const SignedLicenseLease({
    required this.algorithm,
    required this.payload,
    required this.signature,
  });

  final String algorithm;
  final LicenseLeasePayload payload;
  final String signature;

  static SignedLicenseLease? tryFromJson(Map<String, Object?> json) {
    final algorithm = _asNonEmptyString(json['algorithm']);
    final signature = _asNonEmptyString(json['signature']);
    final rawPayload = json['payload'];
    if (algorithm == null || signature == null || rawPayload is! Map) {
      return null;
    }
    final payload = LicenseLeasePayload.tryFromJson(
      Map<String, Object?>.from(rawPayload),
    );
    if (payload == null) {
      return null;
    }
    return SignedLicenseLease(
      algorithm: algorithm,
      payload: payload,
      signature: signature,
    );
  }

  static SignedLicenseLease? tryDecodeRaw(String raw) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return null;
      return tryFromJson(Map<String, Object?>.from(decoded));
    } catch (_) {
      return null;
    }
  }

  Map<String, Object?> toJson() => {
        'algorithm': algorithm,
        'payload': payload.toJson(),
        'signature': signature,
      };
}

class LicenseEvaluation {
  const LicenseEvaluation({
    required this.decision,
    required this.ownershipMode,
    this.remainingDays,
    this.graceUntil,
    this.blockingMessage,
  });

  final LicenseDecisionKind decision;
  final HardwareOwnershipMode ownershipMode;
  final int? remainingDays;
  final DateTime? graceUntil;
  final String? blockingMessage;

  bool get isAllowedToOpenShift =>
      decision == LicenseDecisionKind.allowed ||
      decision == LicenseDecisionKind.warning;

  bool get isWarning => decision == LicenseDecisionKind.warning;
}

int? _asInt(Object? raw) {
  if (raw is int) return raw;
  if (raw is num && raw == raw.toInt()) return raw.toInt();
  return null;
}

String? _asNonEmptyString(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}
