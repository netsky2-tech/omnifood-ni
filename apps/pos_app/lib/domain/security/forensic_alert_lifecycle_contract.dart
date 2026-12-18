import 'dart:convert';
import 'dart:typed_data';

import '../../data/models/human_authorization/assertion_v1.dart';
import '../../data/models/human_authorization/canonical.dart';
import '../../data/models/human_authorization/error_codes.dart';

/// Versioned OHAC operation contract `forensic-alert.lifecycle.v1` (#492, T1/S5).
const String forensicAlertLifecycleOperationType =
    'forensic_alert.lifecycle.transition';
const String forensicAlertLifecycleSchema = 'forensic-alert.lifecycle.v1';
const String forensicAlertLifecyclePermission =
    'inventory.alerts.lifecycle.manage';
const int forensicAlertLifecycleMaxNoteLength = 500;

final RegExp _lowercaseUuidRe = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
);
final RegExp _utcRfc3339SecondsRe = RegExp(
  r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$',
);
final RegExp _positiveDecimalRe = RegExp(r'^[1-9]\d{0,18}$');
final RegExp _sourceVersionRe = RegExp(r'^(local|[0-9]{1,19})$');

/// Normalizes a lifecycle note identically to the backend contract (S6):
/// CRLF/CR → LF, trim, non-empty, max 500 chars, no control chars outside
/// `\n` (0x0A) and `\t` (0x09).
String? normalizeForensicAlertLifecycleNote(String raw) {
  final normalized = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim();
  if (normalized.isEmpty ||
      normalized.length > forensicAlertLifecycleMaxNoteLength) {
    return null;
  }
  for (final code in normalized.codeUnits) {
    if ((code < 0x20 && code != 0x09 && code != 0x0A) || code == 0x7F) {
      return null;
    }
  }
  return normalized;
}

String formatForensicAlertPosActedAt(DateTime instant) {
  final utc = instant.toUtc();
  String two(int value) => value.toString().padLeft(2, '0');
  final year = utc.year.toString().padLeft(4, '0');
  return '$year-${two(utc.month)}-${two(utc.day)}T'
      '${two(utc.hour)}:${two(utc.minute)}:${two(utc.second)}Z';
}

class ForensicAlertLifecycleCanonicalResult {
  final Map<String, String> payload;
  final String digest;

  const ForensicAlertLifecycleCanonicalResult({
    required this.payload,
    required this.digest,
  });
}

ForensicAlertLifecycleCanonicalResult?
    buildForensicAlertLifecycleCanonicalPayload({
  required String lifecycleEventId,
  required String idempotencyKey,
  required String alertId,
  required String requestedTransition,
  required String note,
  required String posActedAt,
  required String localMonotonicSeq,
  required String operatorUserId,
  required String authorizerUserId,
  required String sourceAlertVersion,
}) {
  if (!_lowercaseUuidRe.hasMatch(lifecycleEventId) ||
      !_lowercaseUuidRe.hasMatch(idempotencyKey) ||
      idempotencyKey != lifecycleEventId ||
      !_lowercaseUuidRe.hasMatch(alertId) ||
      !_lowercaseUuidRe.hasMatch(operatorUserId) ||
      !_lowercaseUuidRe.hasMatch(authorizerUserId)) {
    return null;
  }
  if (requestedTransition != 'acknowledged' &&
      requestedTransition != 'resolved') {
    return null;
  }
  if (!_utcRfc3339SecondsRe.hasMatch(posActedAt) ||
      !_positiveDecimalRe.hasMatch(localMonotonicSeq) ||
      !_sourceVersionRe.hasMatch(sourceAlertVersion)) {
    return null;
  }
  final normalizedNote = normalizeForensicAlertLifecycleNote(note);
  if (normalizedNote == null) {
    return null;
  }

  final payload = <String, String>{
    'schema': forensicAlertLifecycleSchema,
    'lifecycleEventId': lifecycleEventId,
    'idempotencyKey': idempotencyKey,
    'alertId': alertId,
    'requestedTransition': requestedTransition,
    'normalizedNote': normalizedNote,
    'posActedAt': posActedAt,
    'localMonotonicSeq': localMonotonicSeq,
    'operatorUserId': operatorUserId,
    'authorizerUserId': authorizerUserId,
    'sourceAlertVersion': sourceAlertVersion,
  };

  final canonical = canonicalizeOhac(
    Uint8List.fromList(utf8.encode(jsonEncode(payload))),
  );
  if (canonical is! OhacSuccess<Uint8List>) {
    return null;
  }
  return ForensicAlertLifecycleCanonicalResult(
    payload: payload,
    digest: ohacDigest(canonical.value),
  );
}

Map<String, dynamic> ohacAssertionV1ToJson(OhacAssertionV1 assertion) =>
    <String, dynamic>{
      'schema': assertion.schema,
      'assertionId': assertion.assertionId,
      'tenantId': assertion.tenantId,
      'terminalId': assertion.terminalId,
      'deviceCredentialId': assertion.deviceCredentialId,
      'deviceCredentialVersion': assertion.deviceCredentialVersion,
      'epochSequence': assertion.epochSequence,
      'epochDigest': assertion.epochDigest,
      'authorizerUserId': assertion.authorizerUserId,
      'operatorUserId': assertion.operatorUserId,
      'authorizerRole': assertion.authorizerRole,
      'permissionsUsed': assertion.permissionsUsed,
      'operationType': assertion.operationType,
      'operationSchema': assertion.operationSchema,
      'operationDigest': assertion.operationDigest,
      'localAuthorizationSequence': assertion.localAuthorizationSequence,
      'localAuditId': assertion.localAuditId,
      'localAuditEntryHash': assertion.localAuditEntryHash,
      'posBuild': assertion.posBuild,
      'policySchema': assertion.policySchema,
      'trustLevel': assertion.trustLevel,
      'authorizedAt': assertion.authorizedAt,
      'digest': assertion.digest,
    };
