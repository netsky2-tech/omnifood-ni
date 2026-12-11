import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_PLATFORM_ACCESS_TTL_SECONDS,
  DEFAULT_PLATFORM_AUDIENCE,
  DEFAULT_PLATFORM_REFRESH_TTL_SECONDS,
  getPlatformJwtConfig,
} from './platform-jwt.config';

const VALID_SECRET = 'test-platform-jwt-secret-at-least-32-bytes-long';

function makeConfigService(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: <T = string>(key: string): T | undefined =>
      values[key] as T | undefined,
  } as ConfigService;
}

describe('getPlatformJwtConfig', () => {
  it('uses defaults and falls back to JWT_SECRET when PLATFORM_JWT_SECRET is unset', () => {
    const config = getPlatformJwtConfig(
      makeConfigService({
        JWT_SECRET: VALID_SECRET,
        JWT_ISSUER: 'omnifood-admin',
        JWT_AUDIENCE: 'omnifood-pos',
      }),
    );

    expect(config).toEqual({
      secret: VALID_SECRET,
      issuer: 'omnifood-admin',
      audience: DEFAULT_PLATFORM_AUDIENCE,
      accessTokenTtlSeconds: DEFAULT_PLATFORM_ACCESS_TTL_SECONDS,
      refreshTokenTtlSeconds: DEFAULT_PLATFORM_REFRESH_TTL_SECONDS,
      clockToleranceSeconds: 5,
      algorithm: 'HS256',
    });
  });

  it('prefers PLATFORM_JWT_SECRET when provided', () => {
    const customSecret = 'dedicated-platform-secret-at-least-thirty-two-bytes';
    const config = getPlatformJwtConfig(
      makeConfigService({
        JWT_SECRET: VALID_SECRET,
        PLATFORM_JWT_SECRET: customSecret,
        JWT_ISSUER: 'omnifood-admin',
        JWT_AUDIENCE: 'omnifood-pos',
      }),
    );

    expect(config.secret).toBe(customSecret);
  });

  it('rejects audience collision with human JWT_AUDIENCE', () => {
    expect(() =>
      getPlatformJwtConfig(
        makeConfigService({
          JWT_SECRET: VALID_SECRET,
          JWT_ISSUER: 'omnifood-admin',
          JWT_AUDIENCE: 'omnifood-pos',
          PLATFORM_JWT_AUDIENCE: 'omnifood-pos',
        }),
      ),
    ).toThrow('audience must not match human audience');
  });

  it('rejects audience collision with device sync audience', () => {
    expect(() =>
      getPlatformJwtConfig(
        makeConfigService({
          JWT_SECRET: VALID_SECRET,
          JWT_ISSUER: 'omnifood-admin',
          JWT_AUDIENCE: 'omnifood-pos',
          DEVICE_SYNC_JWT_AUDIENCE: 'omnifood-device-sync',
          PLATFORM_JWT_AUDIENCE: 'omnifood-device-sync',
        }),
      ),
    ).toThrow('audience must not match device sync audience');
  });

  it('rejects unsafe or short secrets', () => {
    expect(() =>
      getPlatformJwtConfig(
        makeConfigService({
          JWT_SECRET: 'too-short',
          JWT_ISSUER: 'omnifood-admin',
        }),
      ),
    ).toThrow('Platform JWT configuration is invalid');

    expect(() =>
      getPlatformJwtConfig(
        makeConfigService({
          PLATFORM_JWT_SECRET: 'secretsecretsecretsecretsecretsecret',
          JWT_ISSUER: 'omnifood-admin',
        }),
      ),
    ).toThrow('Platform JWT configuration is invalid');
  });

  it('rejects out-of-bounds TTLs', () => {
    expect(() =>
      getPlatformJwtConfig(
        makeConfigService({
          JWT_SECRET: VALID_SECRET,
          JWT_ISSUER: 'omnifood-admin',
          PLATFORM_JWT_ACCESS_TTL_SECONDS: '30',
        }),
      ),
    ).toThrow('access TTL must be between 60 and 3600 seconds');

    expect(() =>
      getPlatformJwtConfig(
        makeConfigService({
          JWT_SECRET: VALID_SECRET,
          JWT_ISSUER: 'omnifood-admin',
          PLATFORM_JWT_REFRESH_TTL_SECONDS: '100',
        }),
      ),
    ).toThrow('refresh TTL must be between 3600 and 2592000 seconds');
  });
});
