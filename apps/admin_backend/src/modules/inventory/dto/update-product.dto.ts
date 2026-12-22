import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ProductInventoryPolicy,
  ProductType,
} from '../entities/product.entity';

export class UpdateProductDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(32)
  uom?: string;

  @IsOptional()
  @IsEnum(ProductType)
  product_type?: ProductType;

  @IsOptional()
  @IsEnum(ProductInventoryPolicy)
  inventory_policy?: ProductInventoryPolicy;

  @IsOptional()
  @IsEnum(ProductInventoryPolicy)
  inventoryPolicy?: ProductInventoryPolicy;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  category_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  warehouse_id?: string;

  @IsOptional()
  @IsBoolean()
  is_perishable?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sellPrice?: number;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
  @IsString()
  image_url?: string | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(32)
  purchaseUom?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  conversionFactor?: number;
}
