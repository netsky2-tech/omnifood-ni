import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
} from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { getLicensingConfig } from './config/licensing.config';
import {
  LicenseSigningService,
  serializeLicenseLeasePayload,
} from './license-signing.service';
import {
  LICENSE_LEASE_ALGORITHM,
  LICENSE_LEASE_VERSION,
  type LicenseLeasePayload,
} from './licensing.types';

function makeTestConfigService(overrides: Record<string, string | undefined> = {}): ConfigService {
  const { privateKey } = generateKeyPairSync('ed25519');
  const defaultPem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString()
    .replace(/\n/g, '\\n');

  const env: Record<string, string | undefined> = {
    LICENSE_SIGNING_PRIVATE_KEY_PEM: defaultPem,
    LICENSE_SIGNING_KEY_ID: 'v1',
    LICENSE_DEFAULT_GRACE_DAYS: '15',
    LICENSE_WARNING_DAYS: '5',
    ...overrides,
  };

  return {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
}

function makeSamplePayload(
  overrides: Partial<LicenseLeasePayload> = {},
): LicenseLeasePayload {
  return {
    version: LICENSE_LEASE_VERSION,
    keyId: 'v1',
    tenantId: '11111111-1111-4111-8111-111111111111',
    terminalId: 'pos-term-01',
    licenseStatus: 'ACTIVE',
    ownershipMode: 'BYOD',
    issuedAt: '2026-12-11T17:00:00.000Z',
    graceUntil: '2026-12-26T17:00:00.000Z',
    warningDays: 5,
    leaseVersion: 1,
    nonce: '0123456789abcdef0123456789abcdef',
    ...overrides,
  };
}

describe('LicenseSigningService & LicensingConfig (issue #1008)', () => {
  it('fails closed when LICENSE_SIGNING_PRIVATE_KEY_PEM is missing or invalid', () => {
    expect(() =>
      getLicensingConfig(
        makeTestConfigService({ LICENSE_SIGNING_PRIVATE_KEY_PEM: undefined }),
      ),
    ).toThrow(/LICENSE_SIGNING_PRIVATE_KEY_PEM is required/);

    expect(() =>
      getLicensingConfig(
        makeTestConfigService({ LICENSE_SIGNING_PRIVATE_KEY_PEM: 'not-a-pem' }),
      ),
    ).toThrow(/failed to parse Ed25519 private key/);

    const rsaKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const rsaPem = rsaKey.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect(() =>
      getLicensingConfig(
        makeTestConfigService({ LICENSE_SIGNING_PRIVATE_KEY_PEM: rsaPem }),
      ),
    ).toThrow(/expected ed25519 private key/);
  });

  it('validates bounded graceDays and warningDays', () => {
    expect(() =>
      getLicensingConfig(
        makeTestConfigService({ LICENSE_DEFAULT_GRACE_DAYS: '0' }),
      ),
    ).toThrow(/LICENSE_DEFAULT_GRACE_DAYS/);

    expect(() =>
      getLicensingConfig(makeTestConfigService({ LICENSE_WARNING_DAYS: '31' })),
    ).toThrow(/LICENSE_WARNING_DAYS/);
  });

  it('produces deterministic 12-line canonical payload serialization', () => {
    const payload = makeSamplePayload();
    const canonical = serializeLicenseLeasePayload(payload);
    expect(canonical).toBe(
      [
        'NHILOS-LICENSE-LEASE-V1',
        'version=1',
        'keyId=v1',
        'tenantId=11111111-1111-4111-8111-111111111111',
        'terminalId=pos-term-01',
        'licenseStatus=ACTIVE',
        'ownershipMode=BYOD',
        'issuedAt=2026-12-11T17:00:00.000Z',
        'graceUntil=2026-12-26T17:00:00.000Z',
        'warningDays=5',
        'leaseVersion=1',
        'nonce=0123456789abcdef0123456789abcdef',
      ].join('\n'),
    );
  });

  it('signs and verifies a lease with Ed25519 and exports 32-byte raw public key', () => {
    const config = getLicensingConfig(makeTestConfigService());
    const service = new LicenseSigningService(config);
    const signed = service.signLease(makeSamplePayload());

    expect(signed.algorithm).toBe(LICENSE_LEASE_ALGORITHM);
    expect(Buffer.from(signed.signature, 'base64')).toHaveLength(64);
    expect(Buffer.from(service.getPublicKeyBase64(), 'base64')).toHaveLength(
      32,
    );
    expect(service.verifyLease(signed)).toBe(true);
  });

  it('rejects any tampered field in the payload or wrong public key', () => {
    const config = getLicensingConfig(makeTestConfigService());
    const service = new LicenseSigningService(config);
    const signed = service.signLease(makeSamplePayload());

    const tamperedCases: Array<Partial<LicenseLeasePayload>> = [
      { keyId: 'v2' },
      { tenantId: '22222222-2222-4222-8222-222222222222' },
      { terminalId: 'pos-term-99' },
      { licenseStatus: 'SUSPENDED' },
      { ownershipMode: 'LOANED' },
      { issuedAt: '2026-12-12T17:00:00.000Z' },
      { graceUntil: '2099-12-31T23:59:59.000Z' },
      { warningDays: 30 },
      { leaseVersion: 2 },
      { nonce: 'ffffffffffffffffffffffffffffffff' },
    ];

    for (const patch of tamperedCases) {
      expect(
        service.verifyLease({
          ...signed,
          payload: { ...signed.payload, ...patch },
        }),
      ).toBe(false);
    }

    const otherKey = generateKeyPairSync('ed25519').publicKey;
    expect(service.verifyLease(signed, otherKey)).toBe(false);

    const badAlgorithm = {
      ...signed,
      algorithm: 'HS256' as unknown as typeof LICENSE_LEASE_ALGORITHM,
    };
    expect(service.verifyLease(badAlgorithm)).toBe(false);
  });

  it('derives public key matching independent createPublicKey(privateKey)', () => {
    const { privateKey } = generateKeyPairSync('ed25519');
    const pem = privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();
    const config = getLicensingConfig(
      makeTestConfigService({ LICENSE_SIGNING_PRIVATE_KEY_PEM: pem }),
    );
    const expectedPub = createPublicKey(createPrivateKey(pem))
      .export({ type: 'spki', format: 'der' })
      .subarray(-32)
      .toString('base64');
    expect(config.publicKeyBase64).toBe(expectedPub);
  });
});
