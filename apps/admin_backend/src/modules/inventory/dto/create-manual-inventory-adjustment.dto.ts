import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export const MANUAL_ADJUSTMENT_TYPES = [
  'INITIAL_STOCK',
  'MANUAL_IN',
  'MANUAL_OUT',
] as const;

export type ManualAdjustmentType = (typeof MANUAL_ADJUSTMENT_TYPES)[number];

export class CreateManualInventoryAdjustmentDto {
  @IsUUID()
  insumoId: string;

  @IsIn(MANUAL_ADJUSTMENT_TYPES)
  adjustmentType: ManualAdjustmentType;

  @IsNumber()
  @IsPositive()
  quantity: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCostNio?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(500)
  observation?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(120)
  lotCode?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'receivedDate debe tener formato YYYY-MM-DD',
  })
  receivedDate?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'expirationDate debe tener formato YYYY-MM-DD',
  })
  expirationDate?: string;
}
