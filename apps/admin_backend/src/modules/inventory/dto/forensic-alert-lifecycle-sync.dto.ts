import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsObject,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import type { ForensicAlertProjectedStatus } from '../contracts/forensic-alert-lifecycle.v1';

export class ForensicAlertLifecycleOperationDto {
  @IsUUID()
  lifecycleEventId!: string;

  @IsUUID()
  idempotencyKey!: string;

  @IsUUID()
  alertId!: string;

  @IsString()
  requestedTransition!: string;

  @IsString()
  note!: string;

  @IsString()
  posActedAt!: string;

  @IsString()
  localMonotonicSeq!: string;

  @IsUUID()
  operatorUserId!: string;

  @IsUUID()
  authorizerUserId!: string;

  @IsString()
  sourceAlertVersion!: string;
}

export class ForensicAlertLifecycleSyncRecordDto {
  @IsObject()
  @ValidateNested()
  @Type(() => ForensicAlertLifecycleOperationDto)
  operation!: ForensicAlertLifecycleOperationDto;

  @IsObject()
  assertion!: Record<string, unknown>;
}

export class ForensicAlertLifecycleSyncBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ForensicAlertLifecycleSyncRecordDto)
  events!: ForensicAlertLifecycleSyncRecordDto[];
}

export type ForensicAlertLifecycleReceiptOutcome =
  | 'applied'
  | 'accepted_no_effect'
  | 'retryable'
  | 'rejected_permanent';

export interface ForensicAlertLifecycleReceiptDto {
  readonly lifecycleEventId: string;
  readonly idempotencyKey: string;
  readonly outcome: ForensicAlertLifecycleReceiptOutcome;
  readonly reasonCode: string | null;
  readonly projectedStatus: ForensicAlertProjectedStatus | null;
  readonly acceptanceSeq: string | null;
}

export interface ForensicAlertLifecycleSyncBatchResponseDto {
  readonly receipts: readonly ForensicAlertLifecycleReceiptDto[];
}
