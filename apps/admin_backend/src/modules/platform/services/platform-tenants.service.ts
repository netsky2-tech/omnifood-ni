import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { DataSource, QueryFailedError } from 'typeorm';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { assertSeedOutcome } from '../../../scripts/provision-seed-guard';
import { CatalogService } from '../../catalog/catalog.service';
import {
  ADD_ON_CODES,
  CAPABILITY_REGISTRY,
  PLAN_CAPABILITY_MATRIX,
  type SupportTier,
} from '../../entitlements/capability-registry';
import type { EntitlementSnapshotDto } from '../../entitlements/dto/entitlement-snapshot.dto';
import {
  resolveEffectiveCapabilities,
  type ResolvedEntitlements,
} from '../../entitlements/entitlement-resolution';
import { EntitlementOverridesService } from '../../entitlements/entitlement-overrides.service';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import {
  LIMIT_OWNER_ACCOUNTS_KEY,
  LIMIT_TERMINALS_KEY,
  TenantQuotaService,
} from '../../entitlements/tenant-quota.service';
import {
  normalizePlanChange,
  SUBSCRIPTION_STATUSES,
  SUPPORT_TIERS,
  TenantSubscriptionService,
} from '../../entitlements/tenant-subscription.service';
import { SecurityProfile } from '../../identity/entities/security-profile.entity';
import { User, UserRole } from '../../identity/entities/user.entity';
import {
  LicenseOperationRejectedError,
  LicensingService,
} from '../../licensing/licensing.service';
import type { HardwareOwnershipMode } from '../../licensing/licensing.types';
import { DeviceLinkingService } from '../../onboarding/services/device-linking.service';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { normalizeTenantSlug } from '../../tenant/tenant-slug';
import type {
  ChangePlatformSubscriptionDto,
  CreatePlatformTenantDto,
  GeneratePlatformLinkingCodeDto,
  GrantPlatformOverrideDto,
  ListEntitlementHistoryQueryDto,
  ListPlatformTenantsQueryDto,
  PreviewPlanDto,
  PreviewSubscriptionChangeDto,
  RevokePlatformOverrideDto,
  UpdatePlatformLicenseStatusDto,
  UpdatePlatformTenantStatusDto,
  UpsertPlatformTerminalCustodyDto,
} from '../dto/platform-tenants.dto';
import {
  describeResolutionError,
  mapOverrideErrorToHttp,
  mapSubscriptionErrorToHttp,
} from '../errors/platform-entitlement-error.mapper';

const BCRYPT_ROUNDS = 10;
const TERMINAL_GRACE_WINDOW_DAYS = 30;

interface LastActivityRow {
  last_activity_at: Date | string | null;
}

export interface SubscriptionRow {
  id: string;
  plan_code: string;
  status: string;
  starts_at: Date;
  ends_at: Date | null;
  contract_price: string | null;
  currency: string | null;
  support_tier: string;
  add_ons: string[];
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

interface HistorySqlRow {
  id: string;
  change_type: string;
  subscription_id: string | null;
  override_id: string | null;
  capability_key: string | null;
  previous_value_json: Record<string, unknown> | null;
  new_value_json: Record<string, unknown>;
  actor: string;
  reason: string;
  occurred_at: Date;
}

export interface PlatformTenantListItem {
  id: string;
  name: string;
  slug: string;
  ruc: string | null;
  is_active: boolean;
  created_at: Date;
  plan_code: string | null;
  subscription_status: string;
  support_tier: SupportTier;
  add_ons: string[];
  quotas: {
    terminals_used: number;
    terminals_limit: number | null;
    owner_accounts_used: number;
    owner_accounts_limit: number | null;
  };
  quota_alert: boolean;
  active_overrides_count: number;
  last_activity_at: string | null;
}

function isQuotaExceeded(
  used: number,
  limit: number | null | undefined,
): boolean {
  return typeof limit === 'number' && used >= limit;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function mapUniqueConstraintError(error: unknown): Error {
  if (error instanceof QueryFailedError) {
    const driverError = error.driverError as
      { code?: string; constraint?: string } | undefined;
    if (driverError?.code === '23505') {
      const constraint = driverError.constraint ?? '';
      if (constraint.includes('email')) {
        return new ConflictException(
          'Ya existe un usuario registrado con ese correo electrónico.',
        );
      }
      return new ConflictException(
        'Ya existe un comercio registrado con ese nombre o slug.',
      );
    }
  }
  return error instanceof Error
    ? error
    : new Error(typeof error === 'string' ? error : JSON.stringify(error));
}

@Injectable()
export class PlatformTenantsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly entitlements: EntitlementsService,
    private readonly quotas: TenantQuotaService,
    private readonly subscriptions: TenantSubscriptionService,
    private readonly overrides: EntitlementOverridesService,
    private readonly catalogService: CatalogService,
    private readonly licensing: LicensingService,
    private readonly deviceLinking: DeviceLinkingService,
  ) {}

  getCatalog() {
    return {
      plans: PLAN_CAPABILITY_MATRIX,
      add_ons: ADD_ON_CODES,
      capabilities: CAPABILITY_REGISTRY,
      gateable_keys: CAPABILITY_REGISTRY.filter((cap) => cap.gated).map(
        (cap) => cap.key,
      ),
      subscription_statuses: SUBSCRIPTION_STATUSES,
      support_tiers: SUPPORT_TIERS,
    };
  }

  previewPlan(dto: PreviewPlanDto) {
    const now = new Date();
    try {
      const normalized = normalizePlanChange({
        planCode: dto.plan_code,
        status: dto.status ?? 'active',
        startsAt: now,
        endsAt: null,
        addOns: dto.add_ons ?? [],
        supportTier: dto.support_tier,
        actor: 'preview',
        reason: 'preview',
      });

      const resolved = resolveEffectiveCapabilities({
        subscription: {
          plan_code: normalized.planCode,
          status: normalized.status,
          starts_at: normalized.startsAt,
          ends_at: normalized.endsAt,
          add_ons: [...normalized.addOns],
          support_tier: normalized.supportTier,
        },
        overrides: [],
        now,
      });

      return {
        plan_code: normalized.planCode,
        status: normalized.status,
        support_tier: normalized.supportTier,
        add_ons: normalized.addOns,
        capabilities: resolved.capabilities,
        limits: resolved.limits,
      };
    } catch (error: unknown) {
      const mapped = mapSubscriptionErrorToHttp(error);
      if (mapped !== error) {
        throw mapped;
      }
      const described = describeResolutionError(error);
      throw new BadRequestException(described);
    }
  }

  async createTenant(dto: CreatePlatformTenantDto, actor: string) {
    const trimmedName = dto.name.trim();
    let slug: string;
    try {
      slug = normalizeTenantSlug(dto.slug?.trim() || trimmedName);
    } catch {
      throw new BadRequestException(
        'El slug del comercio no es válido o quedó vacío tras normalizar.',
      );
    }

    const existingSlugTenant = await this.dataSource
      .getRepository(Tenant)
      .findOne({ where: { slug }, select: ['id', 'name', 'slug'] });
    if (existingSlugTenant) {
      throw new ConflictException(
        `El slug "${slug}" ya está en uso por otro comercio. Elija un subdominio distinto.`,
      );
    }

    const ownerEmail = dto.owner_email.trim().toLowerCase();
    const now = new Date();
    const reason =
      dto.reason?.trim() || 'Alta inicial desde Backoffice de Plataforma';

    try {
      normalizePlanChange({
        planCode: dto.plan_code,
        status: 'active',
        startsAt: now,
        endsAt: null,
        addOns: dto.add_ons ?? [],
        supportTier: dto.support_tier,
        actor,
        reason,
      });
    } catch (error: unknown) {
      throw mapSubscriptionErrorToHttp(error);
    }

    const tenantId = randomUUID();
    const passwordHash = await bcrypt.hash(dto.owner_password, BCRYPT_ROUNDS);
    const pinHash = await bcrypt.hash(dto.owner_pin, BCRYPT_ROUNDS);

    let result: {
      tenant: Tenant;
      owner: User;
      subscription: Awaited<
        ReturnType<TenantSubscriptionService['changePlanInTransaction']>
      >;
    };

    try {
      result = await runInTenantTransaction(
        this.dataSource,
        tenantId,
        async (manager) => {
          const tenantRepo = manager.getRepository(Tenant);
          const savedTenant = await tenantRepo.save(
            tenantRepo.create({
              id: tenantId,
              name: trimmedName,
              slug,
              ruc: dto.ruc?.trim() || null,
              is_active: true,
            }),
          );

          const userRepo = manager.getRepository(User);
          const savedOwner = await userRepo.save(
            userRepo.create({
              tenant_id: savedTenant.id,
              name: dto.owner_name.trim(),
              email: ownerEmail,
              role: UserRole.OWNER,
              password_hash: passwordHash,
              is_active: true,
              security_version: 1,
            }),
          );

          const profileRepo = manager.getRepository(SecurityProfile);
          await profileRepo.save(
            profileRepo.create({
              user_id: savedOwner.id,
              pin_hash: pinHash,
              is_pin_enabled: true,
              is_totp_enabled: false,
            }),
          );

          const subscription = await this.subscriptions.changePlanInTransaction(
            manager,
            {
              tenantId: savedTenant.id,
              planCode: dto.plan_code,
              status: 'active',
              startsAt: now,
              addOns: dto.add_ons ?? [],
              supportTier: dto.support_tier,
              actor,
              reason,
              now,
            },
          );

          return {
            tenant: savedTenant,
            owner: savedOwner,
            subscription,
          };
        },
      );
    } catch (error: unknown) {
      const subMapped = mapSubscriptionErrorToHttp(error);
      if (subMapped !== error) {
        throw subMapped;
      }
      throw mapUniqueConstraintError(error);
    }

    const seededCatalogCount = await this.catalogService.seedDefaults(tenantId);
    assertSeedOutcome(tenantId, seededCatalogCount);

    const snapshot = await this.entitlements.snapshot(tenantId);

    return {
      tenant: {
        id: result.tenant.id,
        name: result.tenant.name,
        slug: result.tenant.slug,
        ruc: result.tenant.ruc,
        is_active: result.tenant.is_active,
        created_at: result.tenant.created_at,
      },
      owner: {
        id: result.owner.id,
        name: result.owner.name,
        email: result.owner.email,
        role: result.owner.role,
      },
      subscription: result.subscription,
      snapshot,
      seeded_catalog_count: seededCatalogCount,
    };
  }

  async listTenants(query: ListPlatformTenantsQueryDto) {
    const qb = this.dataSource
      .getRepository(Tenant)
      .createQueryBuilder('t')
      .orderBy('t.created_at', 'DESC');

    const search = query.search?.trim();
    if (search) {
      qb.where(
        "(t.name ILIKE :q OR t.slug ILIKE :q OR COALESCE(t.ruc, '') ILIKE :q)",
        { q: `%${search}%` },
      );
    }

    const tenants = await qb.getMany();
    const now = new Date();

    const enriched: PlatformTenantListItem[] = await Promise.all(
      tenants.map(async (tenant) => {
        const [
          snapshot,
          terminalsUsed,
          ownersUsed,
          overrideRows,
          lastActivityAt,
        ] = await Promise.all([
          this.entitlements.snapshot(tenant.id, now),
          this.quotas.countOccupiedTerminalSeats(tenant.id, now),
          this.quotas.countActiveOwnerAccounts(tenant.id),
          this.overrides.list({ tenantId: tenant.id, now }),
          this.readLastActivityAt(tenant.id),
        ]);

        const terminalsLimit = snapshot.limits[LIMIT_TERMINALS_KEY] ?? null;
        const ownersLimit = snapshot.limits[LIMIT_OWNER_ACCOUNTS_KEY] ?? null;
        const quotaAlert =
          isQuotaExceeded(terminalsUsed, terminalsLimit) ||
          isQuotaExceeded(ownersUsed, ownersLimit);

        return {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          ruc: tenant.ruc,
          is_active: tenant.is_active,
          created_at: tenant.created_at,
          plan_code: snapshot.planCode,
          subscription_status: snapshot.status,
          support_tier: snapshot.supportTier,
          add_ons: snapshot.addOns,
          quotas: {
            terminals_used: terminalsUsed,
            terminals_limit: terminalsLimit,
            owner_accounts_used: ownersUsed,
            owner_accounts_limit: ownersLimit,
          },
          quota_alert: quotaAlert,
          active_overrides_count: overrideRows.filter((row) => row.isActive)
            .length,
          last_activity_at: lastActivityAt,
        };
      }),
    );

    const filtered = enriched.filter((item) => {
      if (query.plan && item.plan_code !== query.plan) return false;
      if (query.status && item.subscription_status !== query.status)
        return false;
      if (query.quota_alert === 'true' && !item.quota_alert) return false;
      if (query.quota_alert === 'false' && item.quota_alert) return false;
      return true;
    });

    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    return {
      total: filtered.length,
      limit,
      offset,
      items: filtered.slice(offset, offset + limit),
    };
  }

  async getTenantDetail(tenantId: string) {
    const tenant = await this.requireTenant(tenantId);
    const now = new Date();

    const [
      currentSubscription,
      lastActivityAt,
      snapshot,
      terminalsUsed,
      ownersUsed,
      overrideRows,
      licenseState,
      custodyRows,
    ] = await Promise.all([
      this.readCurrentSubscriptionRow(tenantId),
      this.readLastActivityAt(tenantId),
      this.entitlements.snapshot(tenantId, now),
      this.quotas.countOccupiedTerminalSeats(tenantId, now),
      this.quotas.countActiveOwnerAccounts(tenantId),
      this.overrides.list({ tenantId, now }),
      this.licensing.getTenantLicenseState(tenantId),
      this.licensing.listTerminalCustody(tenantId),
    ]);

    const ownershipCounts: Record<HardwareOwnershipMode, number> = {
      BYOD: 0,
      SOLD: 0,
      FINANCED: 0,
      LOANED: 0,
    };
    let financedBalanceTotal = 0;
    for (const row of custodyRows) {
      ownershipCounts[row.ownershipMode] += 1;
      if (row.financingBalanceNio !== null) {
        const parsed = Number(row.financingBalanceNio);
        if (Number.isFinite(parsed)) {
          financedBalanceTotal += parsed;
        }
      }
    }

    const terminalsLimit = snapshot.limits[LIMIT_TERMINALS_KEY] ?? null;
    const ownersLimit = snapshot.limits[LIMIT_OWNER_ACCOUNTS_KEY] ?? null;

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        ruc: tenant.ruc,
        phone: tenant.phone,
        email: tenant.email,
        address: tenant.address,
        is_active: tenant.is_active,
        created_at: tenant.created_at,
        updated_at: tenant.updated_at,
      },
      current_subscription: currentSubscription,
      snapshot,
      quotas: {
        terminals: {
          used: terminalsUsed,
          limit: terminalsLimit,
          grace_window_days: TERMINAL_GRACE_WINDOW_DAYS,
          exceeded: isQuotaExceeded(terminalsUsed, terminalsLimit),
        },
        owner_accounts: {
          used: ownersUsed,
          limit: ownersLimit,
          exceeded: isQuotaExceeded(ownersUsed, ownersLimit),
        },
      },
      active_overrides: overrideRows.filter((row) => row.isActive),
      operations: {
        last_activity_at: lastActivityAt,
        offline_license: {
          license_status: licenseState.licenseStatus,
          grace_days: licenseState.graceDays,
          grace_override_until: licenseState.graceOverrideUntil
            ? licenseState.graceOverrideUntil.toISOString()
            : null,
          suspended_at: licenseState.suspendedAt
            ? licenseState.suspendedAt.toISOString()
            : null,
          lease_version: licenseState.leaseVersion,
          reason: licenseState.reason,
          updated_by: licenseState.updatedBy,
          updated_at: licenseState.updatedAt
            ? licenseState.updatedAt.toISOString()
            : null,
          is_configured: licenseState.isConfigured,
        },
        hardware_ownership: {
          total_registered: custodyRows.length,
          counts: ownershipCounts,
          financed_balance_total_nio: Number(financedBalanceTotal.toFixed(2)),
        },
      },
    };
  }

  async previewSubscriptionChange(
    tenantId: string,
    dto: PreviewSubscriptionChangeDto,
  ) {
    await this.requireTenant(tenantId);
    const now = new Date();
    const [current, overrideRows] = await Promise.all([
      this.entitlements.snapshot(tenantId, now),
      this.overrides.list({ tenantId, now }),
    ]);

    const activeOverrides = overrideRows
      .filter((row) => row.isActive)
      .map((row) => ({
        capability_key: row.capabilityKey,
        value_json: row.valueJson,
        expires_at: row.expiresAt,
      }));

    try {
      const normalized = normalizePlanChange({
        planCode: dto.plan_code,
        status: dto.status ?? 'active',
        startsAt: now,
        endsAt: null,
        addOns: dto.add_ons ?? [],
        supportTier: dto.support_tier,
        actor: 'preview',
        reason: 'preview',
      });

      const resolved = resolveEffectiveCapabilities({
        subscription: {
          plan_code: normalized.planCode,
          status: normalized.status,
          starts_at: normalized.startsAt,
          ends_at: normalized.endsAt,
          add_ons: [...normalized.addOns],
          support_tier: normalized.supportTier,
        },
        overrides: activeOverrides,
        now,
      });

      const diff = computeSnapshotDiff(current, resolved);

      return {
        valid: true as const,
        current,
        proposed: {
          planCode: resolved.planCode,
          status: resolved.status,
          supportTier: resolved.supportTier,
          addOns: resolved.addOns,
          capabilities: resolved.capabilities,
          limits: resolved.limits,
        },
        diff,
      };
    } catch (error: unknown) {
      const described = describeResolutionError(error);
      return {
        valid: false as const,
        error_code: described.code,
        message: described.message,
        current,
      };
    }
  }

  async changeSubscription(
    tenantId: string,
    dto: ChangePlatformSubscriptionDto,
    actor: string,
  ) {
    await this.requireTenant(tenantId);

    try {
      const subscription = await this.subscriptions.changePlan({
        tenantId,
        planCode: dto.plan_code,
        status: dto.status ?? 'active',
        startsAt: dto.starts_at ? new Date(dto.starts_at) : new Date(),
        endsAt: dto.ends_at ? new Date(dto.ends_at) : null,
        addOns: dto.add_ons ?? [],
        supportTier: dto.support_tier,
        actor,
        reason: dto.reason,
      });

      const snapshot = await this.entitlements.snapshot(tenantId);
      return { subscription, snapshot };
    } catch (error: unknown) {
      throw mapSubscriptionErrorToHttp(error);
    }
  }

  async grantOverride(
    tenantId: string,
    dto: GrantPlatformOverrideDto,
    actor: string,
  ) {
    await this.requireTenant(tenantId);

    try {
      const override = await this.overrides.grant({
        tenantId,
        capabilityKey: dto.capability_key,
        valueJson: dto.value_json,
        actor,
        reason: dto.reason,
        expiresAt: new Date(dto.expires_at),
        now: new Date(),
      });

      const snapshot = await this.entitlements.snapshot(tenantId);
      return { override, snapshot };
    } catch (error: unknown) {
      throw mapOverrideErrorToHttp(error);
    }
  }

  async revokeOverride(
    tenantId: string,
    overrideId: string,
    dto: RevokePlatformOverrideDto,
    actor: string,
  ) {
    await this.requireTenant(tenantId);

    try {
      const revoked = await this.overrides.revoke({
        tenantId,
        overrideId,
        actor,
        reason: dto.reason,
      });

      const snapshot = await this.entitlements.snapshot(tenantId);
      return { revoked, snapshot };
    } catch (error: unknown) {
      throw mapOverrideErrorToHttp(error);
    }
  }

  async listEntitlementHistory(
    tenantId: string,
    query: ListEntitlementHistoryQueryDto,
  ) {
    await this.requireTenant(tenantId);
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);

    const rows = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const params: unknown[] = [tenantId];
        const clauses: string[] = ['tenant_id = $1'];

        if (query.change_type) {
          params.push(query.change_type);
          clauses.push(`change_type = $${params.length}`);
        }
        if (query.actor?.trim()) {
          params.push(`%${query.actor.trim()}%`);
          clauses.push(`actor ILIKE $${params.length}`);
        }
        if (query.from) {
          params.push(new Date(query.from));
          clauses.push(`occurred_at >= $${params.length}`);
        }
        if (query.to) {
          params.push(new Date(query.to));
          clauses.push(`occurred_at <= $${params.length}`);
        }

        params.push(limit);

        return manager.query<HistorySqlRow[]>(
          `SELECT id, change_type, subscription_id, override_id, capability_key,
                  previous_value_json, new_value_json, actor, reason, occurred_at
             FROM tenant_entitlement_change_history
            WHERE ${clauses.join(' AND ')}
            ORDER BY occurred_at DESC, id DESC
            LIMIT $${params.length}`,
          params,
        );
      },
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        change_type: row.change_type,
        subscription_id: row.subscription_id,
        override_id: row.override_id,
        capability_key: row.capability_key,
        previous_value_json: row.previous_value_json,
        new_value_json: row.new_value_json,
        actor: row.actor,
        reason: row.reason,
        occurred_at: row.occurred_at,
      })),
    };
  }

  private async requireTenant(tenantId: string): Promise<Tenant> {
    const tenant = await this.dataSource
      .getRepository(Tenant)
      .findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Comercio no encontrado.');
    }
    return tenant;
  }

  private async readLastActivityAt(tenantId: string): Promise<string | null> {
    const rows = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.query<LastActivityRow[]>(
          `SELECT MAX(GREATEST(issued_at, COALESCE(rotated_at, issued_at))) AS last_activity_at
             FROM device_sync_credentials
            WHERE tenant_id = $1 AND revoked_at IS NULL`,
          [tenantId],
        ),
    );
    return toIsoOrNull(rows[0]?.last_activity_at);
  }

  private async readCurrentSubscriptionRow(
    tenantId: string,
  ): Promise<SubscriptionRow | null> {
    const rows = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      (manager) =>
        manager.query<SubscriptionRow[]>(
          `SELECT id, plan_code, status, starts_at, ends_at, contract_price,
                  currency, support_tier, add_ons, notes, created_at, updated_at
             FROM tenant_subscription
            WHERE tenant_id = $1
            ORDER BY starts_at DESC, created_at DESC, id DESC
            LIMIT 1`,
          [tenantId],
        ),
    );
    return rows[0] ?? null;
  }

  async updateTenantLicense(
    tenantId: string,
    dto: UpdatePlatformLicenseStatusDto,
    actor: string,
  ) {
    await this.requireTenant(tenantId);
    try {
      const updated = await this.licensing.setTenantLicenseStatus({
        tenantId,
        licenseStatus: dto.license_status,
        actor,
        reason: dto.reason,
        graceDays: dto.grace_days,
        graceOverrideUntil:
          dto.grace_override_until === undefined
            ? undefined
            : dto.grace_override_until === null
              ? null
              : new Date(dto.grace_override_until),
      });
      return {
        tenant_id: updated.tenantId,
        license_status: updated.licenseStatus,
        grace_days: updated.graceDays,
        grace_override_until: updated.graceOverrideUntil
          ? updated.graceOverrideUntil.toISOString()
          : null,
        suspended_at: updated.suspendedAt
          ? updated.suspendedAt.toISOString()
          : null,
        lease_version: updated.leaseVersion,
        reason: updated.reason,
        updated_by: updated.updatedBy,
        updated_at: updated.updatedAt ? updated.updatedAt.toISOString() : null,
        is_configured: updated.isConfigured,
      };
    } catch (error) {
      if (error instanceof LicenseOperationRejectedError) {
        throw new BadRequestException({
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }

  async listTenantLicenseHistory(tenantId: string) {
    await this.requireTenant(tenantId);
    const events = await this.licensing.listLicenseEvents(tenantId, 100);
    return {
      items: events.map((event) => ({
        id: event.id,
        event_type: event.eventType,
        previous_status: event.previousStatus,
        new_status: event.newStatus,
        terminal_id: event.terminalId,
        actor: event.actor,
        reason: event.reason,
        metadata_json: event.metadataJson,
        occurred_at: event.occurredAt.toISOString(),
      })),
    };
  }

  async listTenantTerminals(tenantId: string) {
    await this.requireTenant(tenantId);
    const [custodyRows, activatedRows] = await Promise.all([
      this.licensing.listTerminalCustody(tenantId),
      runInTenantTransaction(this.dataSource, tenantId, (manager) =>
        manager.query<
          Array<{ terminal_id: string; last_seen_at: Date | null }>
        >(
          `SELECT DISTINCT ON (trusted_terminal_id)
                  trusted_terminal_id AS terminal_id,
                  completed_at AS last_seen_at
             FROM onboarding_activation_attempts
            WHERE tenant_id = $1
              AND trusted_terminal_id IS NOT NULL
              AND trusted_terminal_id <> ''
            ORDER BY trusted_terminal_id, completed_at DESC NULLS LAST`,
          [tenantId],
        ),
      ),
    ]);

    const custodyByTerminal = new Map(
      custodyRows.map((row) => [row.terminalId, row]),
    );
    const activatedByTerminal = new Map(
      activatedRows.map((row) => [
        row.terminal_id,
        toIsoOrNull(row.last_seen_at),
      ]),
    );

    const allTerminalIds = Array.from(
      new Set([...custodyByTerminal.keys(), ...activatedByTerminal.keys()]),
    ).sort();

    return {
      items: allTerminalIds.map((terminalId) => {
        const custody = custodyByTerminal.get(terminalId);
        return {
          terminal_id: terminalId,
          activated: activatedByTerminal.has(terminalId),
          last_activated_at: activatedByTerminal.get(terminalId) ?? null,
          ownership_mode: custody?.ownershipMode ?? 'BYOD',
          is_custody_registered: Boolean(custody),
          serial_number: custody?.serialNumber ?? null,
          hardware_model: custody?.hardwareModel ?? null,
          delivered_at: custody?.deliveredAt
            ? custody.deliveredAt.toISOString()
            : null,
          returned_at: custody?.returnedAt
            ? custody.returnedAt.toISOString()
            : null,
          financing_balance_nio:
            custody?.financingBalanceNio !== null &&
            custody?.financingBalanceNio !== undefined
              ? Number(custody.financingBalanceNio)
              : null,
          notes: custody?.notes ?? null,
          updated_by: custody?.updatedBy ?? null,
          updated_at: custody?.updatedAt
            ? custody.updatedAt.toISOString()
            : null,
        };
      }),
    };
  }

  async upsertTenantTerminalCustody(
    tenantId: string,
    terminalId: string,
    dto: UpsertPlatformTerminalCustodyDto,
    actor: string,
  ) {
    await this.requireTenant(tenantId);
    try {
      const saved = await this.licensing.upsertTerminalCustody({
        tenantId,
        terminalId,
        ownershipMode: dto.ownership_mode,
        actor,
        reason: dto.reason,
        serialNumber: dto.serial_number,
        hardwareModel: dto.hardware_model,
        deliveredAt:
          dto.delivered_at === undefined
            ? undefined
            : dto.delivered_at === null
              ? null
              : new Date(dto.delivered_at),
        returnedAt:
          dto.returned_at === undefined
            ? undefined
            : dto.returned_at === null
              ? null
              : new Date(dto.returned_at),
        financingBalanceNio: dto.financing_balance_nio,
        notes: dto.notes,
      });

      return {
        terminal_id: saved.terminalId,
        ownership_mode: saved.ownershipMode,
        serial_number: saved.serialNumber,
        hardware_model: saved.hardwareModel,
        delivered_at: saved.deliveredAt
          ? saved.deliveredAt.toISOString()
          : null,
        returned_at: saved.returnedAt ? saved.returnedAt.toISOString() : null,
        financing_balance_nio:
          saved.financingBalanceNio !== null
            ? Number(saved.financingBalanceNio)
            : null,
        notes: saved.notes,
        updated_by: saved.updatedBy,
        updated_at: saved.updatedAt.toISOString(),
      };
    } catch (error) {
      if (error instanceof LicenseOperationRejectedError) {
        throw new BadRequestException({
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }

  async checkSlugAvailability(rawSlug: string) {
    let slug: string;
    try {
      slug = normalizeTenantSlug(rawSlug);
    } catch {
      throw new BadRequestException('El slug ingresado no es válido.');
    }

    const existing = await this.dataSource.getRepository(Tenant).findOne({
      where: { slug },
      select: ['id', 'name', 'slug'],
    });

    return {
      slug,
      available: !existing,
      conflict_tenant_name: existing?.name ?? null,
    };
  }

  async updateTenantStatus(
    tenantId: string,
    dto: UpdatePlatformTenantStatusDto,
    actor: string,
  ) {
    const tenant = await this.requireTenant(tenantId);
    tenant.is_active = dto.is_active;
    const saved = await this.dataSource.getRepository(Tenant).save(tenant);

    return {
      id: saved.id,
      name: saved.name,
      slug: saved.slug,
      is_active: saved.is_active,
      updated_at: saved.updated_at.toISOString(),
      actor,
      reason: dto.reason.trim(),
    };
  }

  async generateTenantLinkingCode(
    tenantId: string,
    dto: GeneratePlatformLinkingCodeDto,
    actor: string,
  ) {
    const tenant = await this.requireTenant(tenantId);
    const result = await this.deviceLinking.generateLinkingCode(
      tenantId,
      `platform:${actor}`,
      {
        expiryMinutes: dto.expiry_minutes,
        replacesTerminalId: dto.replaces_terminal_id,
      },
    );

    return {
      code: result.code,
      expires_at: result.expiresAt.toISOString(),
      tenant_id: tenant.id,
      slug: tenant.slug,
    };
  }

  async listTenantLinkingCodes(tenantId: string) {
    await this.requireTenant(tenantId);
    const items = await this.deviceLinking.listLinkingCodes(tenantId);
    return { items };
  }
}

function computeSnapshotDiff(
  current: EntitlementSnapshotDto,
  proposed: ResolvedEntitlements,
): {
  gained_capabilities: string[];
  lost_capabilities: string[];
  limit_changes: Array<{
    key: string;
    before: number | null;
    after: number | null;
  }>;
} {
  const currentSet = new Set(current.capabilities);
  const proposedSet = new Set(proposed.capabilities);
  const gained_capabilities = Array.from(proposedSet)
    .filter((key) => !currentSet.has(key))
    .sort();
  const lost_capabilities = Array.from(currentSet)
    .filter((key) => !proposedSet.has(key))
    .sort();

  const allLimitKeys = new Set([
    ...Object.keys(current.limits),
    ...Object.keys(proposed.limits),
  ]);
  const limit_changes: Array<{
    key: string;
    before: number | null;
    after: number | null;
  }> = [];

  for (const key of Array.from(allLimitKeys).sort()) {
    const before = current.limits[key] ?? null;
    const after = proposed.limits[key] ?? null;
    if (before !== after) {
      limit_changes.push({ key, before, after });
    }
  }

  return {
    gained_capabilities,
    lost_capabilities,
    limit_changes,
  };
}
