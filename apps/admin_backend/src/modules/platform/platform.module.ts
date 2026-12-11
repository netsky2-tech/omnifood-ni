import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityGuardsModule } from '../identity/guards/identity-guards.module';
import { PlatformJwtConfigModule } from './config/platform-jwt.config';
import { PlatformAuthController } from './controllers/platform-auth.controller';
import { PlatformAdmin } from './entities/platform-admin.entity';
import { PlatformAuthGuard } from './guards/platform-auth.guard';
import { PlatformAuthService } from './services/platform-auth.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PlatformAdmin]),
    PlatformJwtConfigModule,
    IdentityGuardsModule,
  ],
  controllers: [PlatformAuthController],
  providers: [PlatformAuthService, PlatformAuthGuard],
  exports: [PlatformJwtConfigModule, PlatformAuthService, PlatformAuthGuard],
})
export class PlatformModule {}
