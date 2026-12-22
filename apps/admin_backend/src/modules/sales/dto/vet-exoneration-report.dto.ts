import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

/**
 * #1042 B1: report dates are strict `YYYY-MM-DD` America/Managua calendar
 * keys. Anything else (ISO timestamps, `not-a-date`) must fail validation
 * with 400 BEFORE it reaches the service, so a malformed input can never
 * resolve as an unbounded (full-range) report.
 */
export class VetExonerationReportQueryDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'startDate debe tener formato YYYY-MM-DD.',
  })
  @IsNotEmpty({ message: 'startDate es obligatorio (YYYY-MM-DD).' })
  startDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'endDate debe tener formato YYYY-MM-DD.',
  })
  @IsNotEmpty({ message: 'endDate es obligatorio (YYYY-MM-DD).' })
  endDate!: string;

  @IsOptional()
  @IsString()
  @IsIn(['csv', 'xlsx'], {
    message: "format debe ser 'csv' o 'xlsx'.",
  })
  format?: 'csv' | 'xlsx';
}
