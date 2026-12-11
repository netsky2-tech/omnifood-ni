export const LICENSE_STATUSES = ['ACTIVE', 'GRACE', 'SUSPENDED'] as const;
export type LicenseStatus = (typeof LICENSE_STATUSES)[number];

export const HARDWARE_OWNERSHIP_MODES = [
  'BYOD',
  'SOLD',
  'FINANCED',
  'LOANED',
] as const;
export type HardwareOwnershipMode = (typeof HARDWARE_OWNERSHIP_MODES)[number];

export const LICENSE_EVENT_TYPES = [
  'STATUS_CHANGED',
  'CUSTODY_UPDATED',
] as const;
export type LicenseEventType = (typeof LICENSE_EVENT_TYPES)[number];

export const LICENSE_LEASE_VERSION = 1 as const;
export const LICENSE_LEASE_ALGORITHM = 'Ed25519' as const;

export interface LicenseLeasePayload {
  readonly version: typeof LICENSE_LEASE_VERSION;
  readonly keyId: string;
  readonly tenantId: string;
  readonly terminalId: string;
  readonly licenseStatus: LicenseStatus;
  readonly ownershipMode: HardwareOwnershipMode;
  readonly issuedAt: string;
  readonly graceUntil: string;
  readonly warningDays: number;
  readonly leaseVersion: number;
  readonly nonce: string;
}

export interface SignedLicenseLeaseDto {
  readonly algorithm: typeof LICENSE_LEASE_ALGORITHM;
  readonly payload: LicenseLeasePayload;
  readonly signature: string;
}

export function isLicenseStatus(value: unknown): value is LicenseStatus {
  return (
    typeof value === 'string' &&
    (LICENSE_STATUSES as readonly string[]).includes(value)
  );
}

export function isHardwareOwnershipMode(
  value: unknown,
): value is HardwareOwnershipMode {
  return (
    typeof value === 'string' &&
    (HARDWARE_OWNERSHIP_MODES as readonly string[]).includes(value)
  );
}
