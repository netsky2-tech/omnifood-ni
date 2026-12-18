import { forwardRef, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IndustryTemplate } from './entities/industry-template.entity';
import { TemplateInsumo } from './entities/template-insumo.entity';
import { TemplateProduct } from './entities/template-product.entity';
import { TemplateRecipeItem } from './entities/template-recipe-item.entity';
import { ImportStaging } from './entities/import-staging.entity';
import { OnboardingSession } from './entities/onboarding-session.entity';
import { OnboardingIdempotencyRecord } from './entities/onboarding-idempotency.entity';
import { TemplateApplication } from './entities/template-application.entity';
import { TemplateSeedLink } from './entities/template-seed-link.entity';
import { LegacyOnboardingMigrationReceipt } from './entities/legacy-migration-receipt.entity';
import { ProductImportSession } from './entities/product-import-session.entity';
import { LegacyImportIntegrityReport } from './entities/legacy-import-integrity-report.entity';
import { FiscalConfigRevision } from './entities/fiscal-config-revision.entity';
import { ActivationAttempt } from './entities/activation-attempt.entity';
import { ActivationCheckResult } from './entities/activation-check-result.entity';
import { ActivationFollowUp } from './entities/activation-follow-up.entity';
import { DeviceLinkingCode } from './entities/device-linking-code.entity';
import { InstallToken } from './entities/install-token.entity';
import { TerminalInstallFingerprint } from './entities/terminal-install-fingerprint.entity';
import { TerminalReactivationChallenge } from './entities/terminal-reactivation-challenge.entity';
import { TerminalRecoveryCode } from './entities/terminal-recovery-code.entity';
import { OnboardingTelemetryEvent } from './entities/onboarding-telemetry-event.entity';
import { Tenant } from '../tenant/entities/tenant.entity';
import { User } from '../identity/entities/user.entity';
import {
  SystemParametersConfig,
  SystemParametersConfigActiveView,
} from '../inventory/entities/system-parameters-config.entity';
import { Insumo } from '../inventory/entities/insumo.entity';
import { Product } from '../inventory/entities/product.entity';
import { RecipeVersion } from '../inventory/entities/recipe-version.entity';
import { RecipeDetail } from '../inventory/entities/recipe-detail.entity';
import { Recipe } from '../inventory/entities/recipe.entity';
import { UomConversion } from '../inventory/entities/uom-conversion.entity';
import { Warehouse } from '../inventory/entities/warehouse.entity';
import { Supplier } from '../inventory/entities/supplier.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { Invoice } from '../sales/entities/invoice.entity';
import { InvoiceItem } from '../sales/entities/invoice-item.entity';
import { IndustryTemplateService } from './services/industry-template.service';
import { TemplatePreviewService } from './services/template-preview.service';
import { LegacyTemplateRecipeScanService } from './services/legacy-template-recipe-scan.service';
import { LegacyImportIntegrityReportService } from './services/legacy-import-integrity-report.service';
import { CanonicalCsvParserService } from './services/canonical-csv-parser.service';
import { MenuImportService } from './services/menu-import.service';
import { IndustryTemplateController } from './controllers/industry-template.controller';
import { MenuImportController } from './controllers/menu-import.controller';
import { FiscalSetupService } from './services/fiscal-setup.service';
import { FiscalConfigVersionService } from './services/fiscal-config-version.service';
import { FiscalSetupController } from './controllers/fiscal-setup.controller';
import { VatExonerationCampaignController } from './controllers/vat-exoneration-campaign.controller';
import { VatExonerationCampaign } from './entities/vat-exoneration-campaign.entity';
import { VatExonerationCampaignService } from './services/vat-exoneration-campaign.service';
import { ImportStagingService } from './services/import-staging.service';
import { ImportStagingController } from './controllers/import-staging.controller';
import { OnboardingSessionService } from './services/onboarding-session.service';
import { OnboardingReadinessEvaluator } from './services/onboarding-readiness.evaluator';
import { OnboardingStateReconciler } from './services/onboarding-state.reconciler';
import { OnboardingIdempotencyCoordinator } from './services/onboarding-idempotency.coordinator';
import { OnboardingSessionController } from './controllers/onboarding-session.controller';
import { OnboardingCatalogService } from './services/onboarding-catalog.service';
import { OnboardingCatalogController } from './controllers/onboarding-catalog.controller';
import { ActivationService } from './services/activation.service';
import { ActivationController } from './controllers/activation.controller';
import { DeviceLinkingService } from './services/device-linking.service';
import { DeviceLinkingController } from './controllers/device-linking.controller';
import { DeviceLinkingRateLimiter } from './utils/linking-rate-limiter';
import { TerminalReactivationService } from './services/terminal-reactivation.service';
import { TerminalReactivationController } from './controllers/terminal-reactivation.controller';
import { TerminalReactivationRateLimiter } from './utils/terminal-reactivation-rate-limiter';
import { InstallKitService } from './services/install-kit.service';
import { InstallTokensController } from './controllers/install-tokens.controller';
import { InstallKitController } from './controllers/install-kit.controller';
import { InstallKitRateLimiter } from './utils/install-kit-rate-limiter';
import { TerminalPrimingService } from './services/terminal-priming.service';
import { TerminalPrimingController } from './controllers/terminal-priming.controller';
import { OnboardingTelemetryService } from './telemetry/onboarding-telemetry.service';
import { OnboardingTelemetryController } from './controllers/onboarding-telemetry.controller';
import { OnboardingRolloutController } from './controllers/onboarding-rollout.controller';
import { OnboardingCustomerSaleObserver } from './services/onboarding-customer-sale.observer';
import { OnboardingFeatureRolloutService } from './services/onboarding-feature-rollout.service';
import { IDENTITY_READINESS_PORT } from './ports/identity-readiness.port';
import { FISCAL_READINESS_PORT } from './ports/fiscal-readiness.port';
import { CATALOG_READINESS_PORT } from './ports/catalog-readiness.port';
import { INVENTORY_READINESS_PORT } from './ports/inventory-readiness.port';
import { COSTING_READINESS_PORT } from './ports/costing-readiness.port';
import { OPERATIONS_READINESS_PORT } from './ports/operations-readiness.port';
import { IdentityReadinessAdapter } from './adapters/identity-readiness.adapter';
import { FiscalReadinessAdapter } from './adapters/fiscal-readiness.adapter';
import { CatalogReadinessAdapter } from './adapters/catalog-readiness.adapter';
import { InventoryReadinessAdapter } from './adapters/inventory-readiness.adapter';
import { CostingReadinessAdapter } from './adapters/costing-readiness.adapter';
import { OperationsReadinessAdapter } from './adapters/operations-readiness.adapter';
import { IdentityModule } from '../identity/identity.module';
import { DeviceSyncModule } from '../identity/device-sync.module';
import { FulfillmentModule } from '../fulfillment/fulfillment.module';
import { AuditModule } from '../audit/audit.module';
import { SalesModule } from '../sales/sales.module';
import { TenantModule } from '../tenant/tenant.module';
// ENT-03b (issue #984): provides TenantQuotaService for the terminal seat
// quota enforced at the two enrolment endpoints of ActivationController.
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { ReleasesModule } from '../releases/releases.module';
import { CompanyLogoService } from './services/company-logo.service';
import { CompanyLogoController } from './controllers/company-logo.controller';
import { CompanyLogoDeviceController } from './controllers/company-logo-device.controller';

export const getRequiredOnboardingJwtSecret = (
  configService: ConfigService,
): string => {
  const secret = configService.get<string>('JWT_SECRET');
  if (!secret?.trim()) {
    throw new Error('JWT_SECRET is required for OnboardingModule');
  }
  return secret;
};

@Module({
  imports: [
    ConfigModule,
    IdentityModule,
    DeviceSyncModule,
    FulfillmentModule,
    AuditModule,
    forwardRef(() => SalesModule),
    // P3 slice 1: the logo storage seam (TenantBrandAssetService) is
    // tenant-owned; onboarding only orchestrates upload + revision bump.
    TenantModule,
    // ENT-03b: terminal seat quota for the enrolment endpoints.
    EntitlementsModule,
    ReleasesModule,
    TypeOrmModule.forFeature([
      IndustryTemplate,
      TemplateInsumo,
      TemplateProduct,
      TemplateRecipeItem,
      ImportStaging,
      OnboardingSession,
      OnboardingIdempotencyRecord,
      TemplateApplication,
      TemplateSeedLink,
      LegacyOnboardingMigrationReceipt,
      ProductImportSession,
      LegacyImportIntegrityReport,
      FiscalConfigRevision,
      VatExonerationCampaign,
      ActivationAttempt,
      ActivationCheckResult,
      ActivationFollowUp,
      DeviceLinkingCode,
      InstallToken,
      TerminalInstallFingerprint,
      TerminalReactivationChallenge,
      TerminalRecoveryCode,
      OnboardingTelemetryEvent,
      Tenant,
      User,
      SystemParametersConfig,
      SystemParametersConfigActiveView,
      Insumo,
      Product,
      RecipeVersion,
      RecipeDetail,
      Recipe,
      UomConversion,
      Warehouse,
      Supplier,
      InventoryMovement,
      Invoice,
      InvoiceItem,
    ]),
  ],
  controllers: [
    IndustryTemplateController,
    MenuImportController,
    FiscalSetupController,
    VatExonerationCampaignController,
    ImportStagingController,
    OnboardingSessionController,
    OnboardingCatalogController,
    ActivationController,
    DeviceLinkingController,
    TerminalReactivationController,
    InstallTokensController,
    InstallKitController,
    TerminalPrimingController,
    OnboardingTelemetryController,
    OnboardingRolloutController,
    CompanyLogoController,
    // P4 (identidad-empresa-paridad.md, L4): the DEVICE transport a terminal
    // needs to fetch the logo original for human-approved adoption.
    CompanyLogoDeviceController,
  ],
  providers: [
    IndustryTemplateService,
    TemplatePreviewService,
    LegacyTemplateRecipeScanService,
    LegacyImportIntegrityReportService,
    CanonicalCsvParserService,
    MenuImportService,
    FiscalSetupService,
    VatExonerationCampaignService,
    FiscalConfigVersionService,
    CompanyLogoService,
    ImportStagingService,
    OnboardingSessionService,
    OnboardingReadinessEvaluator,
    OnboardingStateReconciler,
    OnboardingIdempotencyCoordinator,
    OnboardingCatalogService,
    ActivationService,
    DeviceLinkingService,
    DeviceLinkingRateLimiter,
    TerminalReactivationService,
    TerminalReactivationRateLimiter,
    InstallKitService,
    InstallKitRateLimiter,
    TerminalPrimingService,
    OnboardingTelemetryService,
    OnboardingCustomerSaleObserver,
    OnboardingFeatureRolloutService,
    {
      provide: IDENTITY_READINESS_PORT,
      useClass: IdentityReadinessAdapter,
    },
    {
      provide: FISCAL_READINESS_PORT,
      useClass: FiscalReadinessAdapter,
    },
    {
      provide: CATALOG_READINESS_PORT,
      useClass: CatalogReadinessAdapter,
    },
    {
      provide: INVENTORY_READINESS_PORT,
      useClass: InventoryReadinessAdapter,
    },
    {
      provide: COSTING_READINESS_PORT,
      useClass: CostingReadinessAdapter,
    },
    {
      provide: OPERATIONS_READINESS_PORT,
      useClass: OperationsReadinessAdapter,
    },
  ],
  exports: [
    IndustryTemplateService,
    TemplatePreviewService,
    LegacyTemplateRecipeScanService,
    LegacyImportIntegrityReportService,
    CanonicalCsvParserService,
    FiscalSetupService,
    VatExonerationCampaignService,
    FiscalConfigVersionService,
    ImportStagingService,
    OnboardingSessionService,
    OnboardingReadinessEvaluator,
    OnboardingStateReconciler,
    OnboardingIdempotencyCoordinator,
    OnboardingCatalogService,
    ActivationService,
    DeviceLinkingService,
    InstallKitService,
    OnboardingTelemetryService,
    OnboardingCustomerSaleObserver,
    OnboardingFeatureRolloutService,
    TypeOrmModule,
  ],
})
export class OnboardingModule {}
