import { sign, verify, type KeyObject } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  LICENSING_CONFIG,
  type LicensingConfig,
} from './config/licensing.config';
import {
  LICENSE_LEASE_ALGORITHM,
  type LicenseLeasePayload,
  type SignedLicenseLeaseDto,
} from './licensing.types';

/**
 * Canonical UTF-8 payload serialization for Ed25519 signing/verification.
 * Must stay byte-for-byte identical between Node backend and Dart POS client.
 */
export function serializeLicenseLeasePayload(
  payload: LicenseLeasePayload,
): string {
  return [
    'NHILOS-LICENSE-LEASE-V1',
    `version=${payload.version}`,
    `keyId=${payload.keyId}`,
    `tenantId=${payload.tenantId}`,
    `terminalId=${payload.terminalId}`,
    `licenseStatus=${payload.licenseStatus}`,
    `ownershipMode=${payload.ownershipMode}`,
    `issuedAt=${payload.issuedAt}`,
    `graceUntil=${payload.graceUntil}`,
    `warningDays=${payload.warningDays}`,
    `leaseVersion=${payload.leaseVersion}`,
    `nonce=${payload.nonce}`,
  ].join('\n');
}

@Injectable()
export class LicenseSigningService {
  constructor(
    @Inject(LICENSING_CONFIG)
    private readonly config: LicensingConfig,
  ) {}

  getKeyId(): string {
    return this.config.keyId;
  }

  getPublicKeyBase64(): string {
    return this.config.publicKeyBase64;
  }

  signLease(payload: LicenseLeasePayload): SignedLicenseLeaseDto {
    const canonical = serializeLicenseLeasePayload(payload);
    const signature = sign(
      null,
      Buffer.from(canonical, 'utf8'),
      this.config.privateKey,
    ).toString('base64');

    return {
      algorithm: LICENSE_LEASE_ALGORITHM,
      payload,
      signature,
    };
  }

  verifyLease(
    signedLease: SignedLicenseLeaseDto,
    publicKey: KeyObject = this.config.publicKey,
  ): boolean {
    if (signedLease.algorithm !== LICENSE_LEASE_ALGORITHM) {
      return false;
    }
    try {
      const canonical = serializeLicenseLeasePayload(signedLease.payload);
      const signatureBytes = Buffer.from(signedLease.signature, 'base64');
      if (signatureBytes.length !== 64) {
        return false;
      }
      return verify(
        null,
        Buffer.from(canonical, 'utf8'),
        publicKey,
        signatureBytes,
      );
    } catch {
      return false;
    }
  }
}
