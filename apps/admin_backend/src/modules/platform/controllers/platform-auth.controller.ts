import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentPlatformAdmin } from '../decorators/current-platform-admin.decorator';
import { PlatformLoginDto, PlatformRefreshDto } from '../dto/platform-auth.dto';
import { PlatformAuthGuard } from '../guards/platform-auth.guard';
import type { PlatformAdminPrincipal } from '../security/platform-jwt-token.types';
import { PlatformAuthService } from '../services/platform-auth.service';

@Controller('platform/auth')
export class PlatformAuthController {
  constructor(private readonly platformAuthService: PlatformAuthService) {}

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: PlatformLoginDto) {
    return this.platformAuthService.login(dto.email, dto.password);
  }

  @Post('refresh')
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: PlatformRefreshDto) {
    return this.platformAuthService.refresh(dto.refresh_token);
  }

  @Post('logout')
  @UseGuards(PlatformAuthGuard)
  @HttpCode(HttpStatus.OK)
  logout(@CurrentPlatformAdmin() admin: PlatformAdminPrincipal) {
    return this.platformAuthService.logout(admin.sub);
  }

  @Get('me')
  @UseGuards(PlatformAuthGuard)
  me(@CurrentPlatformAdmin() admin: PlatformAdminPrincipal) {
    return this.platformAuthService.getMe(admin.sub);
  }
}
