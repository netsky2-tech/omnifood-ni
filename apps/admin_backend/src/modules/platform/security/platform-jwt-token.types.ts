import {
  PLATFORM_ROLES,
  PlatformRole,
} from '../entities/platform-admin.entity';

export const PLATFORM_JWT_TOKEN_TYPES = {
  ACCESS: 'platform_access',
  REFRESH: 'platform_refresh',
} as const;

export type PlatformJwtTokenType =
  (typeof PLATFORM_JWT_TOKEN_TYPES)[keyof typeof PLATFORM_JWT_TOKEN_TYPES];

export interface PlatformJwtAccessPayload {
  sub: string;
  email: string;
  role: PlatformRole;
  is_active: boolean;
  token_type: typeof PLATFORM_JWT_TOKEN_TYPES.ACCESS;
  security_version: number;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export interface PlatformJwtRefreshPayload {
  sub: string;
  token_type: typeof PLATFORM_JWT_TOKEN_TYPES.REFRESH;
  jti: string;
  refresh_token_family_id: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export interface PlatformAdminPrincipal {
  sub: string;
  email: string;
  full_name: string;
  role: PlatformRole;
  is_active: boolean;
  security_version: number;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export const isPlatformAccessTokenPayload = (
  value: unknown,
  issuer: string,
  audience: string,
): value is PlatformJwtAccessPayload => {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return (
    isNonEmptyString(payload.sub) &&
    isNonEmptyString(payload.email) &&
    payload.role === PLATFORM_ROLES.PLATFORM_ADMIN &&
    payload.is_active === true &&
    payload.token_type === PLATFORM_JWT_TOKEN_TYPES.ACCESS &&
    Number.isInteger(payload.security_version) &&
    (payload.security_version as number) >= 1 &&
    payload.iss === issuer &&
    payload.aud === audience &&
    Number.isFinite(payload.iat) &&
    Number.isFinite(payload.exp)
  );
};

export const isPlatformRefreshTokenPayload = (
  value: unknown,
  issuer: string,
  audience: string,
): value is PlatformJwtRefreshPayload => {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return (
    isNonEmptyString(payload.sub) &&
    payload.token_type === PLATFORM_JWT_TOKEN_TYPES.REFRESH &&
    isNonEmptyString(payload.jti) &&
    isNonEmptyString(payload.refresh_token_family_id) &&
    payload.iss === issuer &&
    payload.aud === audience &&
    Number.isFinite(payload.iat) &&
    Number.isFinite(payload.exp)
  );
};

export const isPlatformRefreshTokenPayloadForSubject = (
  value: unknown,
  adminId: string,
  issuer: string,
  audience: string,
): value is PlatformJwtRefreshPayload =>
  isPlatformRefreshTokenPayload(value, issuer, audience) &&
  value.sub === adminId;
