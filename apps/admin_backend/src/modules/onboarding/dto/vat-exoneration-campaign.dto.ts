import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateVatExonerationCampaignDto {
  @IsString()
  @IsNotEmpty({ message: 'El número de Acuerdo Ministerial es obligatorio.' })
  @MaxLength(200, {
    message: 'El Acuerdo Ministerial no puede exceder 200 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  acuerdoMinisterial!: string;

  @IsString()
  @IsNotEmpty({ message: 'La fecha/hora de inicio es obligatoria.' })
  startsAt!: string;

  @IsString()
  @IsNotEmpty({ message: 'La fecha/hora de fin es obligatoria.' })
  endsAt!: string;

  @IsBoolean({
    message: 'Debe confirmar la inscripción en la VET.',
  })
  vetEnrollmentConfirmed!: boolean;
}

export class UpdateVatExonerationCampaignDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({
    message: 'El número de Acuerdo Ministerial no puede estar vacío.',
  })
  @MaxLength(200, {
    message: 'El Acuerdo Ministerial no puede exceder 200 caracteres.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  acuerdoMinisterial?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  startsAt?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  vetEnrollmentConfirmed?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export interface VatExonerationCampaignResponseDto {
  id: string;
  tenantId: string;
  acuerdoMinisterial: string;
  startsAt: string;
  endsAt: string;
  vetEnrollmentConfirmed: boolean;
  isActive: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}
