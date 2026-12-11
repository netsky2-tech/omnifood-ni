import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { DataSource } from 'typeorm';
import {
  IDENTITY_JWT_CONFIG,
  type IdentityJwtConfig,
} from '../../identity/config/identity-jwt.config';
import { isAccessTokenPayload } from '../../identity/security/jwt-token.types';
import {
  PLATFORM_JWT_CONFIG,
  type PlatformJwtConfig,
} from '../config/platform-jwt.config';
import {
  PLATFORM_ROLES,
  PlatformAdmin,
} from '../entities/platform-admin.entity';
import {
  isPlatformAccessTokenPayload,
  type PlatformAdminPrincipal,
} from '../security/platform-jwt-token.types';

export interface RequestWithPlatformAdmin extends Request {
  platformAdmin?: PlatformAdminPrincipal;
}

@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @Inject(PLATFORM_JWT_CONFIG)
    private readonly platformJwtConfig: PlatformJwtConfig,
    @Inject(IDENTITY_JWT_CONFIG)
    private readonly identityJwtConfig: IdentityJwtConfig,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithPlatformAdmin>();
    const token = this.extractTokenFromHeader(request);
    if (!token) {
      throw new UnauthorizedException('Token de acceso requerido');
    }

    let decodedPlatform: unknown;
    try {
      decodedPlatform = await this.jwtService.verifyAsync(token, {
        secret: this.platformJwtConfig.secret,
        algorithms: [this.platformJwtConfig.algorithm],
        issuer: this.platformJwtConfig.issuer,
        audience: this.platformJwtConfig.audience,
        clockTolerance: this.platformJwtConfig.clockToleranceSeconds,
      });
    } catch {
      // Distinguish a valid tenant human session (403 Forbidden) from an
      // invalid/expired token (401 Unauthorized).
      if (await this.isValidTenantAccessToken(token)) {
        throw new ForbiddenException(
          'Se requieren permisos de administrador de plataforma',
        );
      }
      throw new UnauthorizedException(
        'Token de plataforma inválido o expirado',
      );
    }

    if (
      !isPlatformAccessTokenPayload(
        decodedPlatform,
        this.platformJwtConfig.issuer,
        this.platformJwtConfig.audience,
      )
    ) {
      throw new UnauthorizedException(
        'Token de plataforma inválido o expirado',
      );
    }

    const admin = await this.dataSource
      .getRepository(PlatformAdmin)
      .findOne({ where: { id: decodedPlatform.sub } });

    if (
      !admin ||
      !admin.is_active ||
      admin.role !== PLATFORM_ROLES.PLATFORM_ADMIN ||
      admin.security_version !== decodedPlatform.security_version
    ) {
      throw new UnauthorizedException(
        'Sesión de plataforma revocada o inactiva',
      );
    }

    request.platformAdmin = {
      sub: admin.id,
      email: admin.email,
      full_name: admin.full_name,
      role: admin.role,
      is_active: admin.is_active,
      security_version: admin.security_version,
    };

    return true;
  }

  private async isValidTenantAccessToken(token: string): Promise<boolean> {
    try {
      const decoded: unknown = await this.jwtService.verifyAsync(token, {
        secret: this.identityJwtConfig.secret,
        algorithms: [this.identityJwtConfig.algorithm],
        issuer: this.identityJwtConfig.issuer,
        audience: this.identityJwtConfig.audience,
        clockTolerance: this.identityJwtConfig.clockToleranceSeconds,
      });
      return isAccessTokenPayload(
        decoded,
        this.identityJwtConfig.issuer,
        this.identityJwtConfig.audience,
      );
    } catch {
      return false;
    }
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' && token ? token : undefined;
  }
}
