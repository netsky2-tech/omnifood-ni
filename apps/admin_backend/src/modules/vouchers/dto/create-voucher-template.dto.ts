import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  VoucherUsagePolicy,
  VoucherValueType,
} from '../entities/voucher-template.entity';

/**
 * Issue #924 (S6, D1/T2): creation payload of a voucher template. The MVP
 * value types are ONLY PERCENTAGE_DISCOUNT | FIXED_DISCOUNT (D1) and the
 * usage policy is ONLY single_use (D3) — the DB CHECKs of
 * 1812200000000-CreateVouchers admit nothing else and neither does this DTO.
 *
 * Cross-field rules that class-validator cannot express on one field are
 * enforced in the service BEFORE any write:
 * - value > 0, and value <= 100 when value_type = PERCENTAGE_DISCOUNT;
 * - min_purchase >= 0 (also declared here with @Min(0));
 * - at least one validity policy: absolute valid_until OR validity_days > 0
 *   (or both).
 */
export class CreateVoucherTemplateDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsIn([VoucherValueType.PERCENTAGE_DISCOUNT, VoucherValueType.FIXED_DISCOUNT])
  value_type: VoucherValueType;

  // The strict bounds (> 0, <= 100 for percentages) are service-level:
  // percentages are capped at 100 and any value at > 0, both with clear 400
  // copies, before a transaction ever opens.
  @IsNumber()
  value: number;

  // Compra mínima para canjear. A JSON null (u omitirlo) = sin mínimo.
  @IsOptional()
  @IsNumber()
  @Min(0)
  min_purchase?: number | null;

  // Scope de productos/categorías: listas de ids. NULL = aplica a todo.
  @IsOptional()
  @IsString({ each: true })
  product_scope?: string[] | null;

  @IsOptional()
  @IsString({ each: true })
  category_scope?: string[] | null;

  // Ventana absoluta (opcional). ISO 8601.
  @IsOptional()
  @IsDateString()
  valid_from?: string | null;

  // Vencimiento absoluto (opcional). Una plantilla debe definir AL MENOS una
  // política de vigencia (valid_until o validity_days); el servicio lo
  // exige antes de escribir.
  @IsOptional()
  @IsDateString()
  valid_until?: string | null;

  // Vigencia relativa en días desde la emisión (opcional, > 0).
  @IsOptional()
  @IsInt()
  @Min(1)
  validity_days?: number | null;

  @IsOptional()
  @IsIn([VoucherUsagePolicy.SINGLE_USE])
  usage_policy?: VoucherUsagePolicy;
}

/** Reusable validator set for the optional template fields of a PATCH. */
export class UpdateVoucherTemplateDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsIn([VoucherValueType.PERCENTAGE_DISCOUNT, VoucherValueType.FIXED_DISCOUNT])
  value_type?: VoucherValueType;

  @IsOptional()
  @IsNumber()
  value?: number;

  // Un JSON null (u omitirlo) significa "sin mínimo" (limpia el campo).
  @IsOptional()
  @IsNumber()
  @Min(0)
  min_purchase?: number | null;

  @IsOptional()
  @IsString({ each: true })
  product_scope?: string[] | null;

  @IsOptional()
  @IsString({ each: true })
  category_scope?: string[] | null;

  @IsOptional()
  @IsDateString()
  valid_from?: string | null;

  // Un JSON null limpia la ventana absoluta; si también se limpia
  // validity_days la plantilla quedaría sin política de vigencia y el
  // servicio lo rechaza evaluando los valores EFECTIVOS (no solo el payload).
  @IsOptional()
  @IsDateString()
  valid_until?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  validity_days?: number | null;

  @IsOptional()
  @IsIn([VoucherUsagePolicy.SINGLE_USE])
  usage_policy?: VoucherUsagePolicy;

  // Desactivación/activación explícita sin pasar por DELETE.
  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
