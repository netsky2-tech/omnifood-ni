import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogModule } from '../catalog/catalog.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { IdentityGuardsModule } from '../identity/guards/identity-guards.module';
import { LicensingModule } from '../licensing/licensing.module';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { PlatformJwtConfigModule } from './config/platform-jwt.config';
import { PlatformAuthController } from './controllers/platform-auth.controller';
import { PlatformTenantsController } from './controllers/platform-tenants.controller';
import { PlatformAdmin } from './entities/platform-admin.entity';
import { PlatformAuthGuard } from './guards/platform-auth.guard';
import { PlatformAuthService } from './services/platform-auth.service';
import { PlatformTenantsService } from './services/platform-tenants.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PlatformAdmin]),
    PlatformJwtConfigModule,
    IdentityGuardsModule,
    EntitlementsModule,
    CatalogModule,
    LicensingModule,
    OnboardingModule,
  ],
  controllers: [PlatformAuthController, PlatformTenantsController],
  providers: [PlatformAuthService, PlatformAuthGuard, PlatformTenantsService],
  exports: [
    PlatformJwtConfigModule,
    PlatformAuthService,
    PlatformAuthGuard,
    PlatformTenantsService,
  ],
})
export class PlatformModule {}
