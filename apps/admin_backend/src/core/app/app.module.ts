import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { resolveDatabaseConnection } from '../config/database-connection.config';
import { ThrottlerModule } from '@nestjs/throttler';
import { authThrottlers } from '../../modules/identity/security/auth-throttle.config';
import { reportThrottlers } from '../../modules/sales/security/report-throttle.config';
import { redeemThrottlers } from '../../modules/vouchers/security/redeem-throttle.config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { IdentityModule } from '../../modules/identity/identity.module';
import { InventoryModule } from '../../modules/inventory/inventory.module';
import { CatalogModule } from '../../modules/catalog/catalog.module';
import { ModifiersModule } from '../../modules/modifiers/modifiers.module';
import { ModifierGroup } from '../../modules/modifiers/entities/modifier-group.entity';
import { ModifierOption } from '../../modules/modifiers/entities/modifier-option.entity';
import { CategoryModifierGroup } from '../../modules/modifiers/entities/category-modifier-group.entity';
import { ProductModifierGroup } from '../../modules/modifiers/entities/product-modifier-group.entity';
import { SalesModule } from '../../modules/sales/sales.module';
import { NotificationsModule } from '../../modules/notifications/notifications.module';
import { OnboardingModule } from '../../modules/onboarding/onboarding.module';
import { SupervisionModule } from '../../modules/supervision/supervision.module';
import { CustomersModule } from '../../modules/customers/customers.module';
import { Customer } from '../../modules/customers/entities/customer.entity';
import { CustomerPointTransaction } from '../../modules/customers/entities/customer-point-transaction.entity';
import { LoyaltyModule } from '../../modules/loyalty/loyalty.module';
import { LoyaltyProgram } from '../../modules/loyalty/entities/loyalty-program.entity';
import { RewardDefinition } from '../../modules/loyalty/entities/reward-definition.entity';
import { CustomerLoyaltyAccountProjection } from '../../modules/loyalty/entities/customer-loyalty-account-projection.entity';
import { AuditModule } from '../../modules/audit/audit.module';
import { ChangeLog } from '../../modules/audit/entities/change-log.entity';
import { PromotionsModule } from '../../modules/promotions/promotions.module';
import { Promotion as CloudPromotion } from '../../modules/promotions/entities/promotion.entity';
import { PromotionRedemption } from '../../modules/promotions/entities/promotion-redemption.entity';
import { PromotionCodeValidation } from '../../modules/promotions/entities/promotion-code-validation.entity';
import { VouchersModule } from '../../modules/vouchers/vouchers.module';
import { VoucherTemplate } from '../../modules/vouchers/entities/voucher-template.entity';
import { Voucher } from '../../modules/vouchers/entities/voucher.entity';
import { VoucherTransaction } from '../../modules/vouchers/entities/voucher-transaction.entity';
import { FulfillmentModule } from '../../modules/fulfillment/fulfillment.module';
import { TenantTopologyRevision } from '../../modules/fulfillment/entities/tenant-topology-revision.entity';
import { TenantFulfillmentRecord } from '../../modules/fulfillment/entities/tenant-fulfillment-record.entity';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { Tenant } from '../../modules/tenant/entities/tenant.entity';
import { TenantBrandAsset } from '../../modules/tenant/entities/tenant-brand-asset.entity';
import { User } from '../../modules/identity/entities/user.entity';
import { UserSession } from '../../modules/identity/entities/user-session.entity';
import { AuditLog } from '../../modules/identity/entities/audit-log.entity';
import { AuditIntegrityAlert } from '../../modules/identity/entities/audit-integrity-alert.entity';
import { SecurityProfile } from '../../modules/identity/entities/security-profile.entity';
import { Insumo } from '../../modules/inventory/entities/insumo.entity';
import { Product } from '../../modules/inventory/entities/product.entity';
import { Recipe } from '../../modules/inventory/entities/recipe.entity';
import { RecipeVersion } from '../../modules/inventory/entities/recipe-version.entity';
import { RecipeDetail } from '../../modules/inventory/entities/recipe-detail.entity';
import { InventoryMovement } from '../../modules/inventory/entities/inventory-movement.entity';
import { InventorySyncOutbox } from '../../modules/inventory/entities/inventory-sync-outbox.entity';
import { InventorySyncReceipt } from '../../modules/inventory/entities/inventory-sync-receipt.entity';
import { Supplier } from '../../modules/inventory/entities/supplier.entity';
import { Warehouse } from '../../modules/inventory/entities/warehouse.entity';
import { WarehouseInsumoBalance } from '../../modules/inventory/entities/warehouse-insumo-balance.entity';
import { WarehouseTransfer } from '../../modules/inventory/entities/warehouse-transfer.entity';
import { UomConversion } from '../../modules/inventory/entities/uom-conversion.entity';
import { UomCatalogEntry } from '../../modules/inventory/entities/uom-catalog-entry.entity';
import { Batch } from '../../modules/inventory/entities/batch.entity';
import { BatchOutflowTrace } from '../../modules/inventory/entities/batch-outflow-trace.entity';
import { InventoryDivergence } from '../../modules/inventory/entities/inventory-divergence.entity';
import { BcnFxRate } from '../../modules/inventory/entities/bcn-fx-rate.entity';
import { PurchaseDocument } from '../../modules/inventory/entities/purchase-document.entity';
import { ProductionOrder } from '../../modules/inventory/entities/production-order.entity';
import { ProductionOrderLine } from '../../modules/inventory/entities/production-order-line.entity';
import { ProductionBatchHistory } from '../../modules/inventory/entities/production-batch-history.entity';
import { Shrinkage } from '../../modules/inventory/entities/shrinkage.entity';
import { ShrinkageDetail } from '../../modules/inventory/entities/shrinkage-detail.entity';
import { CountSession } from '../../modules/inventory/entities/count-session.entity';
import { CountSessionEntry } from '../../modules/inventory/entities/count-session-entry.entity';
import {
  SystemParametersConfig,
  SystemParametersConfigActiveView,
} from '../../modules/inventory/entities/system-parameters-config.entity';
import { KardexRecalculateQueue } from '../../modules/inventory/entities/kardex-recalculate-queue.entity';
import { KardexCorrection } from '../../modules/inventory/entities/kardex-correction.entity';
import { CatalogValue } from '../../modules/catalog/entities/catalog-value.entity';
import { Invoice } from '../../modules/sales/entities/invoice.entity';
import { InvoiceItem } from '../../modules/sales/entities/invoice-item.entity';
import { Payment } from '../../modules/sales/entities/payment.entity';
import { InvoiceItemModifier } from '../../modules/sales/entities/invoice-item-modifier.entity';
import { CashShiftSession } from '../../modules/sales/entities/cash-shift.entity';
import { CashMovement } from '../../modules/sales/entities/cash-movement.entity';
import { DatafonoEquipo } from '../../modules/sales/entities/datafono-equipo.entity';
import { IndustryTemplate } from '../../modules/onboarding/entities/industry-template.entity';
import { TemplateInsumo } from '../../modules/onboarding/entities/template-insumo.entity';
import { TemplateProduct } from '../../modules/onboarding/entities/template-product.entity';
import { TemplateRecipeItem } from '../../modules/onboarding/entities/template-recipe-item.entity';
import { ImportStaging } from '../../modules/onboarding/entities/import-staging.entity';
import { OnboardingSession } from '../../modules/onboarding/entities/onboarding-session.entity';
import { DeviceLinkingCode } from '../../modules/onboarding/entities/device-linking-code.entity';
import { InstallToken } from '../../modules/onboarding/entities/install-token.entity';
import { TerminalInstallFingerprint } from '../../modules/onboarding/entities/terminal-install-fingerprint.entity';
import { TerminalReactivationChallenge } from '../../modules/onboarding/entities/terminal-reactivation-challenge.entity';
import { TerminalRecoveryCode } from '../../modules/onboarding/entities/terminal-recovery-code.entity';
import { OnboardingIdempotencyRecord } from '../../modules/onboarding/entities/onboarding-idempotency.entity';
import { TemplateApplication } from '../../modules/onboarding/entities/template-application.entity';
import { TemplateSeedLink } from '../../modules/onboarding/entities/template-seed-link.entity';
import { LegacyOnboardingMigrationReceipt } from '../../modules/onboarding/entities/legacy-migration-receipt.entity';
import { FiscalConfigRevision } from '../../modules/onboarding/entities/fiscal-config-revision.entity';
import { VatExonerationCampaign } from '../../modules/onboarding/entities/vat-exoneration-campaign.entity';
import { ActivationAttempt } from '../../modules/onboarding/entities/activation-attempt.entity';
import { ActivationCheckResult } from '../../modules/onboarding/entities/activation-check-result.entity';
import { ActivationFollowUp } from '../../modules/onboarding/entities/activation-follow-up.entity';
import { OnboardingTelemetryEvent } from '../../modules/onboarding/entities/onboarding-telemetry-event.entity';
import { ProductImportSession } from '../../modules/onboarding/entities/product-import-session.entity';
import { LegacyImportIntegrityReport } from '../../modules/onboarding/entities/legacy-import-integrity-report.entity';

import { InventoryRemediationReceipt } from '../../modules/inventory/entities/inventory-remediation-receipt.entity';
import { ProductInventoryMappingVersion } from '../../modules/inventory/entities/product-inventory-mapping-version.entity';
import { DeviceSyncCredential } from '../../modules/identity/entities/device-sync-credential.entity';
import { DeviceSyncCredentialEvent } from '../../modules/identity/entities/device-sync-credential-event.entity';
import { ForensicAlert } from '../../modules/inventory/entities/forensic-alert.entity';
import { DeviceSyncModule } from '../../modules/identity/device-sync.module';
import { AppRelease } from '../../modules/releases/entities/app-release.entity';
import { PlanCapability } from '../../modules/entitlements/entities/plan-capability.entity';
import { TenantSubscription } from '../../modules/entitlements/entities/tenant-subscription.entity';
import { TenantEntitlementOverride } from '../../modules/entitlements/entities/tenant-entitlement-override.entity';
import { TenantEntitlementChangeHistory } from '../../modules/entitlements/entities/tenant-entitlement-change-history.entity';
import { EntitlementsModule } from '../../modules/entitlements/entitlements.module';
import { ReleasesModule } from '../../modules/releases/releases.module';
import { PlatformAdmin } from '../../modules/platform/entities/platform-admin.entity';
import { PlatformModule } from '../../modules/platform/platform.module';
import { TenantLicenseState } from '../../modules/licensing/entities/tenant-license-state.entity';
import { TenantLicenseEvent } from '../../modules/licensing/entities/tenant-license-event.entity';
import { TerminalHardwareCustody } from '../../modules/licensing/entities/terminal-hardware-custody.entity';
import { LicensingModule } from '../../modules/licensing/licensing.module';
export const getRequiredConfigValue = (
  configService: ConfigService,
  key: string,
): string => {
  const value = configService.get<string>(key)?.trim();
  if (!value) {
    throw new Error(`${key} is required`);
  }
  return value;
};

export const createTypeOrmOptions = (configService: ConfigService) => ({
  type: 'postgres' as const,
  // Existing contract: the serving process requires an explicit DB password in
  // every environment, including local development, so `getRequiredConfigValue`
  // throws before any resolver default can apply.
  //
  // Credentials are resolved by the pure runtime resolver: under
  // NODE_ENV=production it fails closed instead of silently defaulting the
  // serving role to `postgres`/`omnifood`, validates DB_PORT, and never reads
  // the migration-owner credentials (`DB_MIGRATION_*`).
  ...resolveDatabaseConnection({
    role: 'runtime',
    env: {
      NODE_ENV: configService.get<string>('NODE_ENV'),
      DB_HOST: configService.get<string>('DB_HOST'),
      DB_PORT: configService.get<string>('DB_PORT'),
      DB_USERNAME: configService.get<string>('DB_USERNAME'),
      DB_PASSWORD: getRequiredConfigValue(configService, 'DB_PASSWORD'),
      DB_DATABASE: configService.get<string>('DB_DATABASE'),
    },
  }),
  entities: [
    Tenant,
    TenantBrandAsset,
    User,
    UserSession,
    SecurityProfile,
    AuditLog,
    AuditIntegrityAlert,
    Insumo,
    Product,
    Recipe,
    RecipeVersion,
    RecipeDetail,
    InventoryMovement,
    InventorySyncOutbox,
    InventorySyncReceipt,
    Supplier,
    Warehouse,
    WarehouseInsumoBalance,
    WarehouseTransfer,
    UomConversion,
    UomCatalogEntry,
    Batch,
    BatchOutflowTrace,
    // FD-01: the declared differences between a sale and the stock that
    // backed it (the divergence ledger).
    InventoryDivergence,
    BcnFxRate,
    PurchaseDocument,
    ProductionOrder,
    ProductionOrderLine,
    ProductionBatchHistory,
    Shrinkage,
    ShrinkageDetail,
    // R19: the count session document and its append-only counted entries.
    CountSession,
    CountSessionEntry,
    SystemParametersConfig,
    SystemParametersConfigActiveView,
    KardexRecalculateQueue,
    KardexCorrection,
    CatalogValue,
    ModifierGroup,
    ModifierOption,
    CategoryModifierGroup,
    ProductModifierGroup,
    Invoice,
    InvoiceItem,
    Payment,
    InvoiceItemModifier,
    CashShiftSession,
    CashMovement,
    DatafonoEquipo,
    IndustryTemplate,
    TemplateInsumo,
    TemplateProduct,
    TemplateRecipeItem,
    ImportStaging,
    OnboardingSession,
    DeviceLinkingCode,
    InstallToken,
    TerminalInstallFingerprint,
    TerminalReactivationChallenge,
    TerminalRecoveryCode,
    OnboardingIdempotencyRecord,
    TemplateApplication,
    TemplateSeedLink,
    LegacyOnboardingMigrationReceipt,
    FiscalConfigRevision,
    VatExonerationCampaign,
    ActivationAttempt,
    ActivationCheckResult,
    ActivationFollowUp,
    OnboardingTelemetryEvent,
    ProductImportSession,
    LegacyImportIntegrityReport,
    Customer,
    CloudPromotion,
    PromotionRedemption,
    PromotionCodeValidation,
    VoucherTemplate,
    Voucher,
    VoucherTransaction,
    CustomerPointTransaction,
    ChangeLog,
    LoyaltyProgram,
    RewardDefinition,
    CustomerLoyaltyAccountProjection,
    TenantTopologyRevision,
    TenantFulfillmentRecord,
    ProductInventoryMappingVersion,
    InventoryRemediationReceipt,
    DeviceSyncCredential,
    DeviceSyncCredentialEvent,
    ForensicAlert,
    AppRelease,
    // ENT-01 (#984): the plan catalog is GLOBAL (no tenant_id); the other
    // three carry tenant_id and are covered by 1810400000000-CreateEntitlementsTables RLS.
    PlanCapability,
    TenantSubscription,
    TenantEntitlementOverride,
    TenantEntitlementChangeHistory,
    PlatformAdmin,
    TenantLicenseState,
    TenantLicenseEvent,
    TerminalHardwareCustody,
  ],
  synchronize: false,
});

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    // Issue #896: exactly ONE global ThrottlerModule registration. The
    // throttler is @Global and its option tokens are shared, so per-host
    // forRoot calls shadow each other nondeterministically (the login
    // routes resolved the sales report budget and never throttled). Every
    // named throttler (ip, account, tenant-report) registers here once.
    ThrottlerModule.forRoot([
      ...authThrottlers(),
      ...reportThrottlers(),
      // Issue #924 (T3, S16/D8): the named tenant-scoped throttler of
      // POST /vouchers/redeem, in the SINGLE forRoot of the app.
      ...redeemThrottlers(),
    ]),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        createTypeOrmOptions(configService),
    }),
    IdentityModule,
    InventoryModule,
    CatalogModule,
    ModifiersModule,
    SalesModule,
    NotificationsModule,
    OnboardingModule,
    SupervisionModule,
    CustomersModule,
    LoyaltyModule,
    PromotionsModule,
    VouchersModule,
    AuditModule,
    FulfillmentModule,
    DeviceSyncModule,
    ReleasesModule,
    EntitlementsModule,
    PlatformModule,
    LicensingModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
