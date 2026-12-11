import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

export const DEFAULT_LICENSE_SIGNING_KEY_ID = 'v1';
export const DEFAULT_LICENSE_GRACE_DAYS = 15;
export const MIN_LICENSE_GRACE_DAYS = 1;
export const MAX_LICENSE_GRACE_DAYS = 90;
export const DEFAULT_LICENSE_WARNING_DAYS = 5;
export const MIN_LICENSE_WARNING_DAYS = 1;
export const MAX_LICENSE_WARNING_DAYS = 30;
export const DEFAULT_LICENSE_GRACE_STATUS_DAYS = 7;

export const LICENSING_CONFIG = Symbol('LICENSING_CONFIG');

export interface LicensingConfig {
  readonly keyId: string;
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
  readonly publicKeyBase64: string;
  readonly defaultGraceDays: number;
  readonly warningDays: number;
}

function parseBoundedInt(
  raw: string | undefined,
  defaultValue: number,
  min: number,
  max: number,
  envName: string,
): number {
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Licensing configuration is invalid: ${envName} must be an integer between ${min} and ${max}`,
    );
  }
  const parsed = Number(trimmed);
  if (parsed < min || parsed > max) {
    throw new Error(
      `Licensing configuration is invalid: ${envName} must be an integer between ${min} and ${max}`,
    );
  }
  return parsed;
}

export function getLicensingConfig(
  configService: ConfigService,
): LicensingConfig {
  const rawPem = configService.get<string>('LICENSE_SIGNING_PRIVATE_KEY_PEM');
  if (!rawPem || !rawPem.trim()) {
    throw new Error(
      'Licensing configuration is invalid: LICENSE_SIGNING_PRIVATE_KEY_PEM is required',
    );
  }

  const normalizedPem = rawPem.replace(/\\n/g, '\n').trim();
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey({ key: normalizedPem, format: 'pem' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Licensing configuration is invalid: failed to parse Ed25519 private key (${message})`,
    );
  }

  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error(
      `Licensing configuration is invalid: expected ed25519 private key, got ${privateKey.asymmetricKeyType ?? 'unknown'}`,
    );
  }

  const publicKey = createPublicKey(privateKey);
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const rawPublicKey = spkiDer.subarray(-32);
  const publicKeyBase64 = rawPublicKey.toString('base64');

  const keyId =
    configService.get<string>('LICENSE_SIGNING_KEY_ID')?.trim() ||
    DEFAULT_LICENSE_SIGNING_KEY_ID;

  const defaultGraceDays = parseBoundedInt(
    configService.get<string>('LICENSE_DEFAULT_GRACE_DAYS'),
    DEFAULT_LICENSE_GRACE_DAYS,
    MIN_LICENSE_GRACE_DAYS,
    MAX_LICENSE_GRACE_DAYS,
    'LICENSE_DEFAULT_GRACE_DAYS',
  );

  const warningDays = parseBoundedInt(
    configService.get<string>('LICENSE_WARNING_DAYS'),
    DEFAULT_LICENSE_WARNING_DAYS,
    MIN_LICENSE_WARNING_DAYS,
    MAX_LICENSE_WARNING_DAYS,
    'LICENSE_WARNING_DAYS',
  );

  return {
    keyId,
    privateKey,
    publicKey,
    publicKeyBase64,
    defaultGraceDays,
    warningDays,
  };
}

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: LICENSING_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        getLicensingConfig(configService),
    },
  ],
  exports: [LICENSING_CONFIG],
})
export class LicensingConfigModule {}
