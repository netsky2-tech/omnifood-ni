import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  HARDWARE_OWNERSHIP_MODES,
  LICENSE_STATUSES,
  type HardwareOwnershipMode,
  type LicenseStatus,
} from '../../licensing/licensing.types';
import {
  PLAN_CODES,
  type PlanCode,
  type SupportTier,
} from '../../entitlements/capability-registry';
import {
  SUBSCRIPTION_STATUSES,
  SUPPORT_TIERS,
} from '../../entitlements/tenant-subscription.service';

export class PreviewPlanDto {
  @IsIn(PLAN_CODES)
  plan_code!: PlanCode;

  @IsOptional()
  @IsIn(SUBSCRIPTION_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(SUPPORT_TIERS)
  support_tier?: SupportTier;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  add_ons?: string[];
}

export class CreatePlatformTenantDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  ruc?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  owner_name!: string;

  @IsEmail()
  owner_email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  owner_password!: string;

  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'El PIN del propietario debe tener exactamente 6 dígitos.',
  })
  owner_pin!: string;

  @IsIn(PLAN_CODES)
  plan_code!: PlanCode;

  @IsOptional()
  @IsIn(SUPPORT_TIERS)
  support_tier?: SupportTier;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  add_ons?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ListPlatformTenantsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsIn(PLAN_CODES)
  plan?: PlanCode;

  @IsOptional()
  @IsIn([...SUBSCRIPTION_STATUSES, 'sin_plan'])
  status?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  quota_alert?: 'true' | 'false';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class PreviewSubscriptionChangeDto {
  @IsIn(PLAN_CODES)
  plan_code!: PlanCode;

  @IsOptional()
  @IsIn(SUBSCRIPTION_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(SUPPORT_TIERS)
  support_tier?: SupportTier;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  add_ons?: string[];
}

export class ChangePlatformSubscriptionDto {
  @IsIn(PLAN_CODES)
  plan_code!: PlanCode;

  @IsOptional()
  @IsIn(SUBSCRIPTION_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(SUPPORT_TIERS)
  support_tier?: SupportTier;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  add_ons?: string[];

  @IsOptional()
  @IsISO8601()
  starts_at?: string;

  @IsOptional()
  @IsISO8601()
  ends_at?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class GrantPlatformOverrideDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  capability_key!: string;

  @IsObject()
  value_json!: Record<string, unknown>;

  @IsISO8601()
  expires_at!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class RevokePlatformOverrideDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class ListEntitlementHistoryQueryDto {
  @IsOptional()
  @IsIn(['plan', 'override'])
  change_type?: 'plan' | 'override';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  actor?: string;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class UpdatePlatformLicenseStatusDto {
  @IsIn(LICENSE_STATUSES)
  license_status!: LicenseStatus;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  grace_days?: number;

  @IsOptional()
  @IsISO8601()
  grace_override_until?: string | null;
}

export class UpsertPlatformTerminalCustodyDto {
  @IsIn(HARDWARE_OWNERSHIP_MODES)
  ownership_mode!: HardwareOwnershipMode;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  serial_number?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  hardware_model?: string | null;

  @IsOptional()
  @IsISO8601()
  delivered_at?: string | null;

  @IsOptional()
  @IsISO8601()
  returned_at?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  financing_balance_nio?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class CheckSlugAvailabilityQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  slug!: string;
}

export class UpdatePlatformTenantStatusDto {
  @IsBoolean()
  is_active!: boolean;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class GeneratePlatformLinkingCodeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1440)
  expiry_minutes?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  replaces_terminal_id?: string;
}
