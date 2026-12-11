import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { RequestWithPlatformAdmin } from '../guards/platform-auth.guard';
import type { PlatformAdminPrincipal } from '../security/platform-jwt-token.types';

export const CurrentPlatformAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): PlatformAdminPrincipal => {
    const request = ctx.switchToHttp().getRequest<RequestWithPlatformAdmin>();
    if (!request.platformAdmin) {
      throw new UnauthorizedException('Sesión de plataforma no autenticada');
    }
    return request.platformAdmin;
  },
);
