export type LicenseStatus = "ACTIVE" | "GRACE" | "SUSPENDED";
export type HardwareOwnershipMode = "BYOD" | "SOLD" | "FINANCED" | "LOANED";

export interface PlatformOfflineLicenseSummary {
  license_status: LicenseStatus;
  grace_days: number;
  grace_override_until: string | null;
  suspended_at: string | null;
  lease_version: number;
  reason: string | null;
  updated_by: string;
  updated_at: string | null;
  is_configured: boolean;
}

export interface PlatformHardwareOwnershipSummary {
  total_registered: number;
  counts: Record<HardwareOwnershipMode, number>;
  financed_balance_total_nio: number;
}

export interface PlatformTerminalCustodyItem {
  terminal_id: string;
  activated: boolean;
  last_activated_at: string | null;
  ownership_mode: HardwareOwnershipMode;
  is_custody_registered: boolean;
  serial_number: string | null;
  hardware_model: string | null;
  delivered_at: string | null;
  returned_at: string | null;
  financing_balance_nio: number | null;
  notes: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

export interface PlatformLicenseEventItem {
  id: string;
  event_type: "STATUS_CHANGED" | "CUSTODY_UPDATED";
  previous_status: LicenseStatus | null;
  new_status: LicenseStatus | null;
  terminal_id: string | null;
  actor: string;
  reason: string;
  metadata_json: Record<string, unknown>;
  occurred_at: string;
}

export type PlanCode = "ESENCIAL" | "OPERACION" | "PRO";
export type SupportTier = "standard" | "priority";
export type SubscriptionStatus = "active" | "suspended" | "expired";
export type EntitlementStatus = SubscriptionStatus | "sin_plan";

export interface PlatformAdminSummary {
  id: string;
  email: string;
  full_name: string;
  role: "PLATFORM_ADMIN";
}

export interface PlatformAdminProfile extends PlatformAdminSummary {
  is_active: boolean;
  last_login_at: string | null;
}

export interface PlatformAuthSession {
  access_token: string;
  refresh_token: string;
  admin: PlatformAdminSummary;
}

export interface PlatformPlanDefinition {
  planCode: PlanCode;
  includedFlags: string[];
  includedLimits: Record<string, number | null>;
  includedPackCount: number;
  supportTier: SupportTier;
}

export interface PlatformAddOnDefinition {
  code: string;
  grants?: string[];
  packOf?: string;
  requires?: string;
  limitKey?: string;
  increment?: number;
}

export interface PlatformCapabilityDefinition {
  key: string;
  type: "flag" | "limit";
  area: "nucleus" | "pack" | "transversal" | "limit";
  gated: boolean;
  requires?: string;
}

export interface PlatformCatalog {
  plans: PlatformPlanDefinition[];
  add_ons: PlatformAddOnDefinition[];
  capabilities: PlatformCapabilityDefinition[];
  gateable_keys: string[];
  subscription_statuses: SubscriptionStatus[];
  support_tiers: SupportTier[];
}

export interface PlatformPlanPreview {
  plan_code: PlanCode;
  status: SubscriptionStatus;
  support_tier: SupportTier;
  add_ons: string[];
  capabilities: string[];
  limits: Record<string, number | null>;
}

export interface PlatformEntitlementSnapshot {
  version: number;
  planCode: string | null;
  status: EntitlementStatus;
  supportTier: SupportTier;
  capabilities: string[];
  limits: Record<string, number | null>;
  addOns: string[];
  issuedAt: string;
  expiresAt: string;
}

export interface PlatformTenantListItem {
  id: string;
  name: string;
  slug: string;
  ruc: string | null;
  is_active: boolean;
  created_at: string;
  plan_code: string | null;
  subscription_status: EntitlementStatus;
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

export interface PlatformTenantListResponse {
  total: number;
  limit: number;
  offset: number;
  items: PlatformTenantListItem[];
}

export interface PlatformOverrideRow {
  id: string;
  capabilityKey: string;
  valueJson: Record<string, unknown>;
  actor: string;
  reason: string;
  expiresAt: string;
  createdAt: string;
  isActive: boolean;
}

export interface PlatformTenantDetail {
  tenant: {
    id: string;
    name: string;
    slug: string;
    ruc: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
  };
  current_subscription: {
    id: string;
    plan_code: string;
    status: SubscriptionStatus;
    starts_at: string;
    ends_at: string | null;
    contract_price: string | null;
    currency: string | null;
    support_tier: SupportTier;
    add_ons: string[];
    notes: string | null;
    created_at: string;
    updated_at: string;
  } | null;
  snapshot: PlatformEntitlementSnapshot;
  quotas: {
    terminals: {
      used: number;
      limit: number | null;
      grace_window_days: number;
      exceeded: boolean;
    };
    owner_accounts: {
      used: number;
      limit: number | null;
      exceeded: boolean;
    };
  };
  active_overrides: PlatformOverrideRow[];
  operations: {
    last_activity_at: string | null;
    offline_license: PlatformOfflineLicenseSummary | null;
    hardware_ownership: PlatformHardwareOwnershipSummary | null;
  };
}

export interface CreatePlatformTenantPayload {
  name: string;
  slug?: string;
  ruc?: string;
  owner_name: string;
  owner_email: string;
  owner_password: string;
  owner_pin: string;
  plan_code: PlanCode;
  support_tier?: SupportTier;
  add_ons?: string[];
  reason?: string;
}

export interface CreatePlatformTenantResponse {
  tenant: {
    id: string;
    name: string;
    slug: string;
    ruc: string | null;
    is_active: boolean;
    created_at: string;
  };
  owner: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
  subscription: {
    subscriptionId: string;
    planCode: PlanCode;
    status: string;
    startsAt: string;
    endsAt: string | null;
    addOns: string[];
    supportTier: SupportTier;
  };
  snapshot: PlatformEntitlementSnapshot;
  seeded_catalog_count: number;
}

export type PlatformSubscriptionPreviewResponse =
  | {
      valid: true;
      current: PlatformEntitlementSnapshot;
      proposed: {
        planCode: string | null;
        status: EntitlementStatus;
        supportTier: SupportTier;
        addOns: string[];
        capabilities: string[];
        limits: Record<string, number | null>;
      };
      diff: {
        gained_capabilities: string[];
        lost_capabilities: string[];
        limit_changes: Array<{
          key: string;
          before: number | null;
          after: number | null;
        }>;
      };
    }
  | {
      valid: false;
      error_code: string;
      message: string;
      current: PlatformEntitlementSnapshot;
    };

export interface PlatformEntitlementHistoryItem {
  id: string;
  change_type: "plan" | "override";
  subscription_id: string | null;
  override_id: string | null;
  capability_key: string | null;
  previous_value_json: Record<string, unknown> | null;
  new_value_json: Record<string, unknown>;
  actor: string;
  reason: string;
  occurred_at: string;
}

export interface PlatformSlugAvailability {
  slug: string;
  available: boolean;
  conflict_tenant_name: string | null;
}

export interface PlatformTenantStatusResponse {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  updated_at: string;
  actor: string;
  reason: string;
}

export interface PlatformLinkingCodeItem {
  id: string;
  status: "ACTIVE" | "CLAIMED" | "EXPIRED" | "REVOKED";
  deviceId: string | null;
  replacesTerminalId: string | null;
  expiresAt: string;
  claimedAt: string | null;
  createdAt: string;
}

export interface PlatformGeneratedLinkingCode {
  code: string;
  expires_at: string;
  tenant_id: string;
  slug: string;
}
