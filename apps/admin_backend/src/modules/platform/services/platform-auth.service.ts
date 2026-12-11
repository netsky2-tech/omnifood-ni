import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  PLATFORM_JWT_CONFIG,
  type PlatformJwtConfig,
} from '../config/platform-jwt.config';
import {
  PLATFORM_ROLES,
  PlatformAdmin,
  type PlatformRole,
} from '../entities/platform-admin.entity';
import {
  isPlatformRefreshTokenPayload,
  PLATFORM_JWT_TOKEN_TYPES,
} from '../security/platform-jwt-token.types';

const BCRYPT_ROUNDS = 10;
// Constant-time mitigation when the account does not exist or is inactive.
const DUMMY_PASSWORD_HASH =
  '$2b$10$CwTycUXWue0Thq9StjUM0uJ8uP2r4k2y5x0k4c8tX6b3i9s2m7y6q';

export interface PlatformAdminSummary {
  id: string;
  email: string;
  full_name: string;
  role: PlatformRole;
}

export interface PlatformAuthSessionResponse {
  access_token: string;
  refresh_token: string;
  admin: PlatformAdminSummary;
}

export interface PlatformAdminProfileResponse extends PlatformAdminSummary {
  is_active: boolean;
  last_login_at: Date | null;
}

const hashRefreshTokenForStorage = (token: string): Promise<string> => {
  // Pre-hash with SHA-256 (64 hex chars) so bcrypt's 72-byte truncation
  // never causes two JWTs with the same header/sub prefix to collide.
  const digest = createHash('sha256').update(token).digest('hex');
  return bcrypt.hash(digest, BCRYPT_ROUNDS);
};

const verifyRefreshTokenHash = (
  token: string,
  storedHash: string,
): Promise<boolean> => {
  const digest = createHash('sha256').update(token).digest('hex');
  return bcrypt.compare(digest, storedHash);
};

@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    @Inject(PLATFORM_JWT_CONFIG)
    private readonly platformJwtConfig: PlatformJwtConfig,
  ) {}

  async login(
    email: string,
    password: string,
  ): Promise<PlatformAuthSessionResponse> {
    const normalizedEmail = email.trim().toLowerCase();
    const repo = this.dataSource.getRepository(PlatformAdmin);

    const admin = await repo
      .createQueryBuilder('admin')
      .where('LOWER(admin.email) = :email', { email: normalizedEmail })
      .getOne();

    const hashToCompare = admin?.password_hash ?? DUMMY_PASSWORD_HASH;
    const passwordMatches = await bcrypt.compare(password, hashToCompare);

    if (
      !admin ||
      !admin.is_active ||
      admin.role !== PLATFORM_ROLES.PLATFORM_ADMIN ||
      !passwordMatches
    ) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const familyId = randomUUID();
    const { accessToken, refreshToken } = await this.signTokenPair(
      admin,
      familyId,
    );

    admin.refresh_token_family_id = familyId;
    admin.refresh_token_hash = await hashRefreshTokenForStorage(refreshToken);
    admin.last_login_at = new Date();
    await repo.save(admin);

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      admin: this.toSummary(admin),
    };
  }

  async refresh(refreshToken: string): Promise<PlatformAuthSessionResponse> {
    let decoded: unknown;
    try {
      decoded = await this.jwtService.verifyAsync(refreshToken, {
        secret: this.platformJwtConfig.secret,
        algorithms: [this.platformJwtConfig.algorithm],
        issuer: this.platformJwtConfig.issuer,
        audience: this.platformJwtConfig.audience,
        clockTolerance: this.platformJwtConfig.clockToleranceSeconds,
      });
    } catch {
      throw new UnauthorizedException('Token de refresco inválido o expirado');
    }

    if (
      !isPlatformRefreshTokenPayload(
        decoded,
        this.platformJwtConfig.issuer,
        this.platformJwtConfig.audience,
      )
    ) {
      throw new UnauthorizedException('Token de refresco inválido o expirado');
    }

    const outcome = await this.dataSource.transaction<
      { kind: 'ok'; session: PlatformAuthSessionResponse } | { kind: 'revoked' }
    >(async (manager) => {
      const repo = manager.getRepository(PlatformAdmin);
      const admin = await repo
        .createQueryBuilder('admin')
        .setLock('pessimistic_write')
        .where('admin.id = :id', { id: decoded.sub })
        .getOne();

      if (
        !admin ||
        !admin.is_active ||
        admin.role !== PLATFORM_ROLES.PLATFORM_ADMIN
      ) {
        return { kind: 'revoked' };
      }

      const familyMatches =
        admin.refresh_token_family_id !== null &&
        admin.refresh_token_family_id === decoded.refresh_token_family_id;
      const tokenMatches =
        admin.refresh_token_hash !== null &&
        (await verifyRefreshTokenHash(refreshToken, admin.refresh_token_hash));

      if (
        !familyMatches ||
        !tokenMatches ||
        admin.refresh_token_family_id === null
      ) {
        // Reuse or family mismatch: commit the revocation and security_version
        // bump before throwing 401 so active access tokens are invalidated.
        admin.refresh_token_hash = null;
        admin.refresh_token_family_id = null;
        admin.security_version += 1;
        await repo.save(admin);
        return { kind: 'revoked' };
      }

      const nextPair = await this.signTokenPair(
        admin,
        admin.refresh_token_family_id,
      );
      admin.refresh_token_hash = await hashRefreshTokenForStorage(
        nextPair.refreshToken,
      );
      await repo.save(admin);

      return {
        kind: 'ok',
        session: {
          access_token: nextPair.accessToken,
          refresh_token: nextPair.refreshToken,
          admin: this.toSummary(admin),
        },
      };
    });

    if (outcome.kind === 'revoked') {
      throw new UnauthorizedException('Sesión de plataforma revocada');
    }

    return outcome.session;
  }

  async logout(adminId: string): Promise<{ ok: true }> {
    await this.dataSource
      .createQueryBuilder()
      .update(PlatformAdmin)
      .set({
        refresh_token_hash: null,
        refresh_token_family_id: null,
        security_version: () => 'security_version + 1',
      })
      .where('id = :id', { id: adminId })
      .execute();

    return { ok: true };
  }

  async getMe(adminId: string): Promise<PlatformAdminProfileResponse> {
    const admin = await this.dataSource
      .getRepository(PlatformAdmin)
      .findOne({ where: { id: adminId } });

    if (!admin || !admin.is_active) {
      throw new UnauthorizedException(
        'Sesión de plataforma revocada o inactiva',
      );
    }

    return {
      ...this.toSummary(admin),
      is_active: admin.is_active,
      last_login_at: admin.last_login_at,
    };
  }

  private async signTokenPair(
    admin: PlatformAdmin,
    familyId: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = await this.jwtService.signAsync(
      {
        sub: admin.id,
        email: admin.email,
        role: admin.role,
        is_active: admin.is_active,
        token_type: PLATFORM_JWT_TOKEN_TYPES.ACCESS,
        security_version: admin.security_version,
      },
      {
        secret: this.platformJwtConfig.secret,
        algorithm: this.platformJwtConfig.algorithm,
        issuer: this.platformJwtConfig.issuer,
        audience: this.platformJwtConfig.audience,
        expiresIn: this.platformJwtConfig.accessTokenTtlSeconds,
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: admin.id,
        token_type: PLATFORM_JWT_TOKEN_TYPES.REFRESH,
        jti: randomUUID(),
        refresh_token_family_id: familyId,
      },
      {
        secret: this.platformJwtConfig.secret,
        algorithm: this.platformJwtConfig.algorithm,
        issuer: this.platformJwtConfig.issuer,
        audience: this.platformJwtConfig.audience,
        expiresIn: this.platformJwtConfig.refreshTokenTtlSeconds,
      },
    );

    return { accessToken, refreshToken };
  }

  private toSummary(admin: PlatformAdmin): PlatformAdminSummary {
    return {
      id: admin.id,
      email: admin.email,
      full_name: admin.full_name,
      role: admin.role,
    };
  }
}
