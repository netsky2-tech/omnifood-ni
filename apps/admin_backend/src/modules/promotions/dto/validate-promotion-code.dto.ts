import {
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PromotionType } from '../entities/promotion.entity';
import { type PromotionValidationReasonCode } from '../helpers/promotion-eligibility.helper';

/**
 * Request body for `POST /promotions/validate` (issue #948, D1).
 * Code travels in the JSON body (never in query strings) to avoid leaking
 * promotional codes into HTTP access logs.
 */
export class ValidatePromotionCodeDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(128)
  code: string;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  customerId?: string | null;
}

export interface ValidatedPromotionSnapshotDto {
  id: string;
  code: string | null;
  name: string;
  type: PromotionType;
  restrictionType: 'global' | 'customer' | 'bearer' | null;
  targetCustomerId: string | null;
  targetProductId: string | null;
  targetCategoryId: string | null;
  discountType: 'percentage' | 'fixed' | 'buyXGetYFree' | 'combo';
  discountValue: number;
  minPurchase: number;
  buyQuantity: number;
  getQuantity: number;
  priority: number;
  isStackable: boolean;
  daysOfWeek: string[] | null;
  startTime: string | null;
  endTime: string | null;
  startDate: number | null;
  endDate: number | null;
  isActive: boolean;
  maxUses: number | null;
  maxUsesPeriod: 'day' | 'month' | null;
  maxUsesWindowStartedAt: string | null;
  usedCount: number;
}

export interface ValidatePromotionCodeResponseDto {
  valid: boolean;
  reasonCode: PromotionValidationReasonCode | null;
  promotion: ValidatedPromotionSnapshotDto | null;
}
