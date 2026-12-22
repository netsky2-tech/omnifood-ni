import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  PURCHASE_CURRENCY,
  PURCHASE_FX_RATE_MODE,
  resolvePurchaseFxRateMode,
} from './purchase-document.dto';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Human manual purchase entry (owner dashboard, SOHO purchases slice).
 *
 * This DTO is the strict validation wall in FRONT of
 * `InventoryPurchaseService.recordPurchase` — it duplicates none of the
 * SERIALIZABLE/kardex/CPP/unique-invoice logic; it only adapts the web form
 * payload to the same input contract the POS device transport uses
 * (`PurchaseDocumentDto` rules), with two human-route differences:
 * - `id` is generated server-side (randomUUID) — the human form does not
 *   carry a POS document id.
 * - Validation errors are rejected before the service call (§18.4: server
 *   validation remains the authority; this DTO is that authority for the
 *   human transport).
 *
 * Mirrors the backend rules exactly: quantity and unitCost are strictly
 * positive (> 0, @Min(0.0001)), currency is NIO|USD, dates are ISO, and USD
 * purchases with the explicit fx mode require a positive bcnRate.
 */
export class ManualPurchaseDto {
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  insumoId: string;

  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  supplierId: string;

  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  invoiceNumber: string;

  @ValidateIf((dto: ManualPurchaseDto) => dto.fiscalAuthorizationCode != null)
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  fiscalAuthorizationCode?: string;

  @IsNumber()
  @Min(0.0001)
  quantity: number;

  @IsNumber()
  @Min(0.0001)
  unitCost: number;

  @IsIn(Object.values(PURCHASE_CURRENCY))
  currency: 'NIO' | 'USD';

  @IsDateString()
  invoiceDate: string;

  @IsDateString()
  entryTimestamp: string;

  /** R9 (S11): see PurchaseDocumentDto.costIncludesIva. */
  @IsOptional()
  @IsBoolean()
  costIncludesIva?: boolean;

  @IsOptional()
  @IsIn(Object.values(PURCHASE_FX_RATE_MODE))
  fxRateMode?: 'explicit' | 'official';

  @ValidateIf(
    (dto: ManualPurchaseDto) =>
      dto.bcnRate != null ||
      (dto.currency === PURCHASE_CURRENCY.USD &&
        resolvePurchaseFxRateMode(dto.fxRateMode) ===
          PURCHASE_FX_RATE_MODE.EXPLICIT),
  )
  @IsNumber()
  @Min(0.0001)
  bcnRate?: number;

  @ValidateIf((dto: ManualPurchaseDto) => dto.lotCode != null)
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  lotCode?: string;

  @ValidateIf((dto: ManualPurchaseDto) => dto.receivedDate != null)
  @IsDateString()
  receivedDate?: string;

  @ValidateIf((dto: ManualPurchaseDto) => dto.expirationDate != null)
  @IsDateString()
  expirationDate?: string;
}

export class ManualPurchaseBatchLineDto {
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  insumoId: string;

  @IsNumber()
  @Min(0.0001)
  quantity: number;

  @IsNumber()
  @Min(0.0001)
  unitCost: number;

  @IsOptional()
  @IsBoolean()
  costIncludesIva?: boolean;

  @ValidateIf((dto: ManualPurchaseBatchLineDto) => dto.lotCode != null)
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  lotCode?: string;

  @ValidateIf((dto: ManualPurchaseBatchLineDto) => dto.receivedDate != null)
  @IsDateString()
  receivedDate?: string;

  @ValidateIf((dto: ManualPurchaseBatchLineDto) => dto.expirationDate != null)
  @IsDateString()
  expirationDate?: string;
}

/**
 * P1-5: Multi-line manual purchase entry under one supplier invoice.
 * All lines share header fields and execute atomically inside one SERIALIZABLE
 * transaction with deterministic insumo lock ordering.
 */
export class ManualPurchaseBatchDto {
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  supplierId: string;

  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  invoiceNumber: string;

  @ValidateIf(
    (dto: ManualPurchaseBatchDto) => dto.fiscalAuthorizationCode != null,
  )
  @IsString()
  @IsNotEmpty()
  @Transform(trimString)
  fiscalAuthorizationCode?: string;

  @IsIn(Object.values(PURCHASE_CURRENCY))
  currency: 'NIO' | 'USD';

  @IsDateString()
  invoiceDate: string;

  @IsDateString()
  entryTimestamp: string;

  @IsOptional()
  @IsBoolean()
  costIncludesIva?: boolean;

  @IsOptional()
  @IsIn(Object.values(PURCHASE_FX_RATE_MODE))
  fxRateMode?: 'explicit' | 'official';

  @ValidateIf(
    (dto: ManualPurchaseBatchDto) =>
      dto.bcnRate != null ||
      (dto.currency === PURCHASE_CURRENCY.USD &&
        resolvePurchaseFxRateMode(dto.fxRateMode) ===
          PURCHASE_FX_RATE_MODE.EXPLICIT),
  )
  @IsNumber()
  @Min(0.0001)
  bcnRate?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ManualPurchaseBatchLineDto)
  lines: ManualPurchaseBatchLineDto[];
}
