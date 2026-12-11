import 'dart:convert';

import 'package:cryptography/cryptography.dart';

import 'license_lease.dart';

/// Default Ed25519 public key (32-byte raw base64) matching
/// `apps/admin_backend/test/setup-test-env.ts` & `.env.example`.
/// Override in production builds with `--dart-define=LICENSE_PUBLIC_KEY_B64=...`.
const String defaultLicensePublicKeyB64 = String.fromEnvironment(
  'LICENSE_PUBLIC_KEY_B64',
  defaultValue: '2YJVN541gJtPINA6pssZQtv1evfgoAjQ/0mDCEU2/tU=',
);

class LicenseLeaseVerifier {
  LicenseLeaseVerifier({
    String? publicKeyBase64,
    Ed25519? algorithm,
  })  : _publicKeyBase64 = (publicKeyBase64 ?? defaultLicensePublicKeyB64).trim(),
        _ed25519 = algorithm ?? Ed25519();

  final String _publicKeyBase64;
  final Ed25519 _ed25519;

  Future<bool> verify(
    SignedLicenseLease lease, {
    required String expectedTenantId,
    required String expectedTerminalId,
  }) async {
    try {
      if (lease.algorithm != 'Ed25519' || lease.payload.version != 1) {
        return false;
      }
      if (lease.payload.tenantId != expectedTenantId.trim() ||
          lease.payload.terminalId != expectedTerminalId.trim()) {
        return false;
      }

      final pubBytes = base64Decode(_publicKeyBase64);
      if (pubBytes.length != 32) {
        return false;
      }
      final sigBytes = base64Decode(lease.signature);
      if (sigBytes.length != 64) {
        return false;
      }

      final messageBytes = utf8.encode(lease.payload.serializeCanonical());
      final publicKey = SimplePublicKey(pubBytes, type: KeyPairType.ed25519);
      return await _ed25519.verify(
        messageBytes,
        signature: Signature(sigBytes, publicKey: publicKey),
      );
    } catch (_) {
      return false;
    }
  }
}
