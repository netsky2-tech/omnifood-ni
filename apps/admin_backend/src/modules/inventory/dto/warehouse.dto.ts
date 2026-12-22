import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toBoolean = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true || value === 1 || value === '1')
    return true;
  if (value === 'false' || value === false || value === 0 || value === '0')
    return false;
  return value;
};

export class CreateWarehouseDto {
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  name: string;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  description?: string;
}

export class UpdateWarehouseDto {
  @ValidateIf((_obj, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  name?: string;

  @IsOptional()
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsString()
  @Transform(trimString)
  description?: string;

  @IsOptional()
  @ValidateIf((_obj, value) => value !== undefined && value !== null)
  @IsBoolean()
  @Transform(toBoolean)
  isActive?: boolean;
}

export class ListWarehousesQueryDto {
  @IsOptional()
  @IsBoolean()
  @Transform(toBoolean)
  includeInactive?: boolean;
}

export class ListWarehouseBalancesQueryDto {
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class CreateWarehouseTransferDto {
  @IsUUID()
  insumoId: string;

  @IsUUID()
  fromWarehouseId: string;

  @IsUUID()
  toWarehouseId: string;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  quantity: number;

  @IsOptional()
  @IsString()
  @Transform(trimString)
  notes?: string;
}

export class ListWarehouseTransfersQueryDto {
  @IsOptional()
  @IsUUID()
  insumoId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
