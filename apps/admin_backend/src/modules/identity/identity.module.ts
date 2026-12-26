import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { UserSession } from './entities/user-session.entity';
import { AuditLog } from './entities/audit-log.entity';
import { SecurityProfile } from './entities/security-profile.entity';
import { AuditIntegrityAlert } from './entities/audit-integrity-alert.entity';
import { TenantCapabilityEvent } from './entities/tenant-capability-event.entity';
import { AuthService } from './services/auth.service';
import { AuthAuditService } from './services/auth-audit.service';
import { UserService } from './services/user.service';
import { AuditIntegrityService } from './services/audit-integrity.service';
import { SupervisorOverrideService } from './services/supervisor-override.service';
import { AuditTrailService } from './services/audit-trail.service';
import { AuditMetricsService } from './services/audit-metrics.service';
import { AuditVerificationService } from './services/audit-verification.service';
import { AuthController } from './controllers/auth.controller';
import { AuditController } from './controllers/audit.controller';
import { UsersController } from './controllers/users.controller';
import { CapabilityController } from './controllers/capability.controller';
import { RolesGuard } from './guards/roles.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { TenantCapabilityService } from './services/tenant-capability.service';
import { HumanAuthorizationPepperStartupGuard } from './config/human-authorization-pepper.config';
import { HumanAuthorizationRecoveryTokenController } from './human-authorization/controllers/recovery-token.controller';
import { RecoveryTokenService } from './human-authorization/services/recovery-token.service';
import { HumanAuthorizationMetricsService } from './human-authorization/services/human-authorization-metrics.service';
import { OhacTenantTransaction } from './human-authorization/rls/ohac-tenant-transaction';
// D-18: AuditController's device push route is guarded by SyncTransportGuard,
// which needs DEVICE_SYNC_JWT_CONFIG. The token lives in
// DeviceSyncJwtConfigModule (config only - no TypeORM graph, so the identity
// e2e's fake DataSource keeps working). The guard is provided HERE so Nest
// can resolve it at boot; the identity e2e never caught the missing provider
// because it overrides the guard. Safety: the guard verifies with the
// CONFIG's secret passed explicitly to verifyAsync, so the JwtService it
// injects (IdentityModule's, human-secret defaults) is only a utility - the
// device secret always comes from DEVICE_SYNC_JWT_CONFIG.
import { DeviceSyncJwtConfigModule } from './config/device-sync-jwt.config';
import { SyncTransportGuard } from './guards/sync-transport.guard';
// R3-004: the JwtModule.registerAsync factory and the auth-guard surface
// (AuthGuard, AuthoritativeCurrentUserGuard, CurrentUserAuthorizationService)
// used to be duplicated here and in EntitlementsModule with the same factory
// shape — a license for the two copies to drift. IdentityGuardsModule is the
// single home of that wiring; importing it here keeps this module's exported
// surface identical (JwtModule, IdentityJwtConfigModule, both guards and
// CurrentUserAuthorizationService re-export through it), so consumers see the
// same tokens as before.
import { IdentityGuardsModule } from './guards/identity-guards.module';
// ENT-03b (issue #984): the owner-account quota counts active OWNER users —
// a count that blocks creating or promoting another OWNER only, never login,
// sync or any sale path. The two stateless services are provided DIRECTLY
// instead of importing EntitlementsModule: importing it would pull its
// TypeORM forFeature repositories into this module, and the module-only
// harness (identity.module.spec.ts) overrides repositories one by one on a
// fake DataSource. Both services only need a DataSource, so this is the
// same object graph EntitlementsModule would create.
import { EntitlementsService } from '../entitlements/entitlements.service';
import { TenantQuotaService } from '../entitlements/tenant-quota.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      UserSession,
      AuditLog,
      SecurityProfile,
      AuditIntegrityAlert,
      TenantCapabilityEvent,
    ]),
    IdentityGuardsModule,
    DeviceSyncJwtConfigModule,
  ],
  controllers: [
    AuthController,
    AuditController,
    UsersController,
    CapabilityController,
    HumanAuthorizationRecoveryTokenController,
  ],
  providers: [
    AuthService,
    AuthAuditService,
    UserService,
    AuditIntegrityService,
    SupervisorOverrideService,
    AuditTrailService,
    AuditMetricsService,
    AuditVerificationService,
    RolesGuard,
    PermissionsGuard,
    // D-18: resolve the device transport guard for the audit push route.
    SyncTransportGuard,
    TenantCapabilityService,
    // OHAC recovery lifecycle (design §9): the human routes live here where
    // the human-session guards are registered; the device redeem route in the
    // sales module consumes the exported service. The pepper is validated at
    // bootstrap by the startup guard, never at module compile time.
    OhacTenantTransaction,
    HumanAuthorizationMetricsService,
    RecoveryTokenService,
    HumanAuthorizationPepperStartupGuard,
    // ENT-03b: the OWNER-account quota for UserService (see import note).
    EntitlementsService,
    TenantQuotaService,
  ],
  exports: [
    // R3-004: re-exports JwtModule, IdentityJwtConfigModule, AuthGuard,
    // AuthoritativeCurrentUserGuard and CurrentUserAuthorizationService —
    // exactly the identity surface this module exported before the guard
    // wiring moved into IdentityGuardsModule.
    IdentityGuardsModule,
    AuthService,
    UserService,
    AuditIntegrityService,
    SupervisorOverrideService,
    AuditTrailService,
    AuditMetricsService,
    AuditVerificationService,
    RolesGuard,
    PermissionsGuard,
    TenantCapabilityService,
    RecoveryTokenService,
    HumanAuthorizationMetricsService,
  ],
})
export class IdentityModule {}
