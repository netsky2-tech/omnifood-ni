import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { VatExonerationCampaign } from '../entities/vat-exoneration-campaign.entity';
import {
  CreateVatExonerationCampaignDto,
  UpdateVatExonerationCampaignDto,
  VatExonerationCampaignResponseDto,
} from '../dto/vat-exoneration-campaign.dto';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { SystemParametersConfigActiveView } from '../../inventory/entities/system-parameters-config.entity';
import { FISCAL_PARAM_KEYS, FiscalRegime } from './fiscal-setup.service';
import { FiscalConfigVersionService } from './fiscal-config-version.service';
import { MANAGUA_UTC_OFFSET } from '../../../core/reporting/reporting-period';

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function nextCalendarDayIso(dateKey: string): string {
  const match = DATE_ONLY_REGEX.exec(dateKey);
  if (!match) {
    throw new BadRequestException(`Fecha inválida: ${dateKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    throw new BadRequestException(`Fecha inválida: ${dateKey}`);
  }
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const y = String(next.getUTCFullYear()).padStart(4, '0');
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a campaign boundary timestamp.
 *
 * Calendar-only strings (`YYYY-MM-DD`) are interpreted in `America/Managua`
 * (UTC-6, no DST):
 * - `isEnd = false` -> `YYYY-MM-DDT00:00:00.000-06:00` (inclusive start)
 * - `isEnd = true`  -> `(YYYY-MM-DD + 1 day)T00:00:00.000-06:00` (exclusive end)
 *
 * Full ISO-8601 timestamps with time/offset are parsed directly as UTC instants.
 */
export function parseManaguaCampaignBoundary(
  raw: string,
  isEnd: boolean,
): Date {
  const trimmed = raw.trim();
  const dateOnly = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) {
      throw new BadRequestException(`Fecha calendario inválida: '${trimmed}'`);
    }
    const targetDay = isEnd ? nextCalendarDayIso(trimmed) : trimmed;
    return new Date(`${targetDay}T00:00:00.000${MANAGUA_UTC_OFFSET}`);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Timestamp inválido: '${trimmed}'`);
  }
  return parsed;
}

@Injectable()
export class VatExonerationCampaignService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly fiscalConfigVersionService: FiscalConfigVersionService,
  ) {}

  async list(tenantId: string): Promise<VatExonerationCampaignResponseDto[]> {
    const trimmedTenantId = this.requireTenantId(tenantId);
    return runInTenantTransaction(
      this.dataSource,
      trimmedTenantId,
      async (mgr) => {
        const rows = await mgr.getRepository(VatExonerationCampaign).find({
          where: { tenantId: trimmedTenantId },
          order: { startsAt: 'DESC', createdAt: 'DESC' },
        });
        return rows.map((row) => this.toResponse(row));
      },
    );
  }

  async create(
    tenantId: string,
    userId: string,
    dto: CreateVatExonerationCampaignDto,
  ): Promise<VatExonerationCampaignResponseDto> {
    const trimmedTenantId = this.requireTenantId(tenantId);
    const trimmedUserId = this.requireUserId(userId);
    const acuerdo = this.validateAcuerdo(dto.acuerdoMinisterial);
    this.assertVetConfirmed(dto.vetEnrollmentConfirmed);

    const startsAt = parseManaguaCampaignBoundary(dto.startsAt, false);
    const endsAt = parseManaguaCampaignBoundary(dto.endsAt, true);
    this.assertValidWindow(startsAt, endsAt);

    return runInTenantTransaction(
      this.dataSource,
      trimmedTenantId,
      async (mgr) => {
        await this.assertRegimenGeneral(mgr, trimmedTenantId);
        await this.assertNoOverlap(mgr, trimmedTenantId, startsAt, endsAt);

        const repo = mgr.getRepository(VatExonerationCampaign);
        const created = repo.create({
          tenantId: trimmedTenantId,
          acuerdoMinisterial: acuerdo,
          startsAt,
          endsAt,
          vetEnrollmentConfirmed: true,
          isActive: true,
          createdByUserId: trimmedUserId,
        });
        const saved = await repo.save(created);
        await this.fiscalConfigVersionService.recordRevisionChange(
          trimmedTenantId,
          mgr,
        );
        return this.toResponse(saved);
      },
    );
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateVatExonerationCampaignDto,
  ): Promise<VatExonerationCampaignResponseDto> {
    const trimmedTenantId = this.requireTenantId(tenantId);
    const trimmedId = id?.trim();
    if (!trimmedId) {
      throw new BadRequestException('Campaign ID is required');
    }

    return runInTenantTransaction(
      this.dataSource,
      trimmedTenantId,
      async (mgr) => {
        const repo = mgr.getRepository(VatExonerationCampaign);
        const existing = await repo.findOne({
          where: { id: trimmedId, tenantId: trimmedTenantId },
        });
        if (!existing) {
          throw new NotFoundException(`Campaña '${trimmedId}' no encontrada.`);
        }

        const nextAcuerdo =
          dto.acuerdoMinisterial !== undefined
            ? this.validateAcuerdo(dto.acuerdoMinisterial)
            : existing.acuerdoMinisterial;
        const nextStartsAt =
          dto.startsAt !== undefined
            ? parseManaguaCampaignBoundary(dto.startsAt, false)
            : existing.startsAt;
        const nextEndsAt =
          dto.endsAt !== undefined
            ? parseManaguaCampaignBoundary(dto.endsAt, true)
            : existing.endsAt;
        const nextVetConfirmed =
          dto.vetEnrollmentConfirmed ?? existing.vetEnrollmentConfirmed;
        const nextIsActive = dto.isActive ?? existing.isActive;

        this.assertValidWindow(nextStartsAt, nextEndsAt);

        if (nextIsActive) {
          await this.assertRegimenGeneral(mgr, trimmedTenantId);
          this.assertVetConfirmed(nextVetConfirmed);
          await this.assertNoOverlap(
            mgr,
            trimmedTenantId,
            nextStartsAt,
            nextEndsAt,
            existing.id,
          );
        }

        existing.acuerdoMinisterial = nextAcuerdo;
        existing.startsAt = nextStartsAt;
        existing.endsAt = nextEndsAt;
        existing.vetEnrollmentConfirmed = nextVetConfirmed;
        existing.isActive = nextIsActive;

        const saved = await repo.save(existing);
        await this.fiscalConfigVersionService.recordRevisionChange(
          trimmedTenantId,
          mgr,
        );
        return this.toResponse(saved);
      },
    );
  }

  async deactivate(
    tenantId: string,
    id: string,
  ): Promise<VatExonerationCampaignResponseDto> {
    const trimmedTenantId = this.requireTenantId(tenantId);
    const trimmedId = id?.trim();
    if (!trimmedId) {
      throw new BadRequestException('Campaign ID is required');
    }

    return runInTenantTransaction(
      this.dataSource,
      trimmedTenantId,
      async (mgr) => {
        const repo = mgr.getRepository(VatExonerationCampaign);
        const existing = await repo.findOne({
          where: { id: trimmedId, tenantId: trimmedTenantId },
        });
        if (!existing) {
          throw new NotFoundException(`Campaña '${trimmedId}' no encontrada.`);
        }

        if (existing.isActive) {
          existing.isActive = false;
          const saved = await repo.save(existing);
          await this.fiscalConfigVersionService.recordRevisionChange(
            trimmedTenantId,
            mgr,
          );
          return this.toResponse(saved);
        }

        return this.toResponse(existing);
      },
    );
  }

  private requireTenantId(tenantId: string): string {
    const trimmed = tenantId?.trim();
    if (!trimmed) {
      throw new BadRequestException('Tenant ID is required');
    }
    return trimmed;
  }

  private requireUserId(userId: string): string {
    const trimmed = userId?.trim();
    if (!trimmed) {
      throw new BadRequestException('Authenticated user ID is required');
    }
    return trimmed;
  }

  private validateAcuerdo(raw: string): string {
    const trimmed = raw?.trim() ?? '';
    if (trimmed.length === 0 || trimmed.length > 200) {
      throw new BadRequestException(
        'El Acuerdo Ministerial debe tener entre 1 y 200 caracteres.',
      );
    }
    return trimmed;
  }

  private assertVetConfirmed(confirmed: boolean): void {
    if (confirmed !== true) {
      throw new BadRequestException({
        code: 'VET_ENROLLMENT_REQUIRED',
        message:
          'Debe confirmar la inscripción previa en la VET antes de activar una campaña de exoneración.',
      });
    }
  }

  private assertValidWindow(startsAt: Date, endsAt: Date): void {
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException(
        'La fecha/hora de fin debe ser posterior a la fecha/hora de inicio.',
      );
    }
  }

  private async assertRegimenGeneral(
    manager: EntityManager,
    tenantId: string,
  ): Promise<void> {
    const param = await manager
      .getRepository(SystemParametersConfigActiveView)
      .findOne({
        where: {
          tenant_id: tenantId,
          paramKey: FISCAL_PARAM_KEYS.FISCAL_REGIME,
        },
      });

    const regime = param?.paramValue;
    if (regime !== FiscalRegime.REGIMEN_GENERAL) {
      throw new BadRequestException({
        code: 'NOT_ELIGIBLE_TAX_REGIME',
        message:
          'Las campañas de exoneración temporal de IVA solo aplican a establecimientos en Régimen General.',
      });
    }
  }

  private async assertNoOverlap(
    manager: EntityManager,
    tenantId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<void> {
    const qb = manager
      .getRepository(VatExonerationCampaign)
      .createQueryBuilder('c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .andWhere('c.is_active = true')
      .andWhere('c.starts_at < :endsAt', { endsAt })
      .andWhere('c.ends_at > :startsAt', { startsAt });

    if (excludeId) {
      qb.andWhere('c.id != :excludeId', { excludeId });
    }

    const overlapping = await qb.getOne();
    if (overlapping) {
      throw new BadRequestException({
        code: 'CAMPAIGN_OVERLAP',
        message:
          'Ya existe una campaña activa que se solapa con el rango de fechas indicado.',
      });
    }
  }

  private toResponse(
    row: VatExonerationCampaign,
  ): VatExonerationCampaignResponseDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      acuerdoMinisterial: row.acuerdoMinisterial,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      vetEnrollmentConfirmed: row.vetEnrollmentConfirmed,
      isActive: row.isActive,
      createdByUserId: row.createdByUserId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
