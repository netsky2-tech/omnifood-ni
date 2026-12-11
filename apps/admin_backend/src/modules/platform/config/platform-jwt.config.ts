import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import {
  CLOCK_TOLERANCE_SECONDS,
  JWT_ALGORITHM,
  MINIMUM_SECRET_LENGTH,
} from '../../identity/config/identity-jwt.config';
import { DEFAULT_DEVICE_SYNC_AUDIENCE } from '../../identity/config/device-sync-jwt.config';

export const DEFAULT_PLATFORM_ACCESS_TTL_SECONDS = 900;
export const MIN_PLATFORM_ACCESS_TTL_SECONDS = 60;
export const MAX_PLATFORM_ACCESS_TTL_SECONDS = 3600;
export const DEFAULT_PLATFORM_REFRESH_TTL_SECONDS = 604800;
export const MIN_PLATFORM_REFRESH_TTL_SECONDS = 3600;
export const MAX_PLATFORM_REFRESH_TTL_SECONDS = 2592000;
export const DEFAULT_PLATFORM_AUDIENCE = 'omnifood-platform-control-plane';
export const PLATFORM_JWT_CONFIG = Symbol('PLATFORM_JWT_CONFIG');

const PROHIBITED_SECRET_VALUES = [
  'secret',
  'changeme',
  'replaceme',
  'jwtsecret',
  'yoursecretkey',
] as const;

const isUnsafeSecret = (secret: string): boolean => {
  const normalized = secret.toLowerCase().replace(/[-_\s]/g, '');
  return (
    secret !== secret.trim() ||
    new Set(secret).size === 1 ||
    PROHIBITED_SECRET_VALUES.some((value) =>
      new RegExp(`^(?:${value})+$`).test(normalized),
    )
  );
};

const parseBoundedTtl = (
  raw: string | undefined,
  defaultValue: number,
  min: number,
  max: number,
  label: string,
): number => {
  if (raw === undefined) {
    return defaultValue;
  }
  if (!/^\d+$/.test(raw)) {
    throw new Error(
      `Platform JWT configuration is invalid: ${label} TTL must be between ${min} and ${max} seconds`,
    );
  }
  const parsed = Number(raw);
  if (parsed < min || parsed > max) {
    throw new Error(
      `Platform JWT configuration is invalid: ${label} TTL must be between ${min} and ${max} seconds`,
    );
  }
  return parsed;
};

export interface PlatformJwtConfig {
  readonly secret: string;
  readonly issuer: string;
  readonly audience: string;
  readonly accessTokenTtlSeconds: number;
  readonly refreshTokenTtlSeconds: number;
  readonly clockToleranceSeconds: number;
  readonly algorithm: typeof JWT_ALGORITHM;
}

export function getPlatformJwtConfig(
  configService: ConfigService,
): PlatformJwtConfig {
  const configuredPlatformSecret = configService.get<string>(
    'PLATFORM_JWT_SECRET',
  );
  const fallbackSecret = configService.get<string>('JWT_SECRET') ?? '';
  const secret =
    configuredPlatformSecret !== undefined
      ? configuredPlatformSecret
      : fallbackSecret;

  const issuer = configService.get<string>('JWT_ISSUER')?.trim() ?? '';
  const humanAudience = configService.get<string>('JWT_AUDIENCE')?.trim() ?? '';
  const deviceAudience =
    configService.get<string>('DEVICE_SYNC_JWT_AUDIENCE')?.trim() ||
    DEFAULT_DEVICE_SYNC_AUDIENCE;
  const configuredAudience = configService
    .get<string>('PLATFORM_JWT_AUDIENCE')
    ?.trim();
  const audience = configuredAudience || DEFAULT_PLATFORM_AUDIENCE;

  if (humanAudience && audience === humanAudience) {
    throw new Error(
      'Platform JWT configuration is invalid: audience must not match human audience',
    );
  }
  if (audience === deviceAudience) {
    throw new Error(
      'Platform JWT configuration is invalid: audience must not match device sync audience',
    );
  }

  const accessTokenTtlSeconds = parseBoundedTtl(
    configService.get<string>('PLATFORM_JWT_ACCESS_TTL_SECONDS'),
    DEFAULT_PLATFORM_ACCESS_TTL_SECONDS,
    MIN_PLATFORM_ACCESS_TTL_SECONDS,
    MAX_PLATFORM_ACCESS_TTL_SECONDS,
    'access',
  );
  const refreshTokenTtlSeconds = parseBoundedTtl(
    configService.get<string>('PLATFORM_JWT_REFRESH_TTL_SECONDS'),
    DEFAULT_PLATFORM_REFRESH_TTL_SECONDS,
    MIN_PLATFORM_REFRESH_TTL_SECONDS,
    MAX_PLATFORM_REFRESH_TTL_SECONDS,
    'refresh',
  );

  if (
    Buffer.byteLength(secret, 'utf8') < MINIMUM_SECRET_LENGTH ||
    isUnsafeSecret(secret) ||
    !issuer ||
    !audience
  ) {
    throw new Error('Platform JWT configuration is invalid');
  }

  return {
    secret,
    issuer,
    audience,
    accessTokenTtlSeconds,
    refreshTokenTtlSeconds,
    clockToleranceSeconds: CLOCK_TOLERANCE_SECONDS,
    algorithm: JWT_ALGORITHM,
  };
}

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: PLATFORM_JWT_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        getPlatformJwtConfig(configService),
    },
  ],
  exports: [PLATFORM_JWT_CONFIG],
})
export class PlatformJwtConfigModule {}
