import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { toCalendarDay } from '../../../core/database/calendar-day';
import {
  CompanyIdentity,
  CompanyIdentityService,
} from '../../tenant/services/company-identity.service';
import { TenantBrandAssetService } from '../../tenant/services/tenant-brand-asset.service';
import { CountSession } from '../entities/count-session.entity';
import { CountSessionEntry } from '../entities/count-session-entry.entity';
import {
  CountSessionPrintDocument,
  CountSessionPrintEntry,
  RenderCountSessionPdfOptions,
  renderCountSessionPdf,
} from './count-session-pdf.renderer';

export interface CountSessionPrintableList {
  readonly buffer: Buffer;
  readonly contentType: string;
  readonly filename: string;
}

export interface CountSessionSummaryItem {
  readonly id: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly status: string;
  readonly notes: string | null;
  readonly cutoffAt: string;
  readonly postedAt: string | null;
  readonly createdAt: string;
  readonly entryCount: number;
  readonly lineCount: number;
  readonly disputedCount: number;
}

export interface ListCountSessionsFilters {
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
}

const toCalendarDayOrNull = (value: Date | null): string | null =>
  value ? toCalendarDay(value.toISOString()) : null;

const parseBoundaryDate = (
  value: string,
  boundary: 'start' | 'end',
): Date | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}${boundary === 'start' ? 'T00:00:00.000-06:00' : 'T23:59:59.999-06:00'}`
    : trimmed;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** Content-Disposition-safe file name: the session id may carry any text. */
const buildFilename = (sessionId: string): string => {
  const sanitized = sessionId
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `conteo-fisico-${sanitized || 'sesion'}.pdf`;
};

/**
 * R19 T3 (S10) — builds the printable, signable count list as a server-side
 * PDF, following the sales export precedent for the pdfkit plumbing while
 * adding what R-05 demands and the precedent lacks: a formal header, per-page
 * signature space and repeated document identity, and S15 absence discipline.
 *
 * S4: the company identity is RESOLVED here through CompanyIdentityService
 * (the tenant-side owner of that data) — this service never queries the
 * tenant row itself and never decides whether an identity field exists.
 *
 * Company identity parity P3, slice 1 (S5): the logo's ORIGINAL is resolved
 * through the same seam (TenantBrandAssetService, same declared-absence
 * discipline) and embedded in the PDF as-is. Absence or an unrenderable
 * logo degrades nothing: the renderer skips it and the document stays
 * formal (S15).
 */
@Injectable()
export class CountSessionPrintableService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly companyIdentityService: CompanyIdentityService,
    private readonly tenantBrandAssetService: TenantBrandAssetService,
  ) {}

  async listCountSessions(
    tenantId: string,
    filters: ListCountSessionsFilters = {},
  ): Promise<CountSessionSummaryItem[]> {
    const rawLimit = filters.limit;
    const safeLimit =
      typeof rawLimit === 'number' && Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500)
        : 100;
    const fromDate = filters.from
      ? parseBoundaryDate(filters.from, 'start')
      : null;
    const toDate = filters.to ? parseBoundaryDate(filters.to, 'end') : null;
    const normalizedTenantId = tenantId.trim();

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const qb = manager
          .getRepository(CountSession)
          .createQueryBuilder('cs')
          .where('cs.tenant_id = :tenantId', { tenantId: normalizedTenantId })
          .orderBy('cs.cutoff_at', 'DESC')
          .addOrderBy('cs.created_at', 'DESC')
          .take(safeLimit);

        if (fromDate) {
          qb.andWhere('cs.cutoff_at >= :fromDate', { fromDate });
        }
        if (toDate) {
          qb.andWhere('cs.cutoff_at <= :toDate', { toDate });
        }

        const sessions = await qb.getMany();
        if (sessions.length === 0) {
          return [];
        }

        const sessionIds = sessions.map((s) => s.id);
        const rawStats = await manager
          .getRepository(CountSessionEntry)
          .createQueryBuilder('entry')
          .select('entry.session_id', 'sessionId')
          .addSelect('COUNT(*)', 'entryCount')
          .addSelect('COUNT(DISTINCT entry.line_id)', 'lineCount')
          .addSelect(
            'SUM(CASE WHEN entry.is_disputed THEN 1 ELSE 0 END)',
            'disputedCount',
          )
          .where('entry.tenant_id = :tenantId', {
            tenantId: normalizedTenantId,
          })
          .andWhere('entry.session_id IN (:...sessionIds)', { sessionIds })
          .groupBy('entry.session_id')
          .getRawMany<{
            sessionId: string;
            entryCount: string | number;
            lineCount: string | number;
            disputedCount: string | number | null;
          }>();

        const statsBySession = new Map(
          rawStats.map((row) => [
            row.sessionId,
            {
              entryCount: Number(row.entryCount) || 0,
              lineCount: Number(row.lineCount) || 0,
              disputedCount: Number(row.disputedCount ?? 0) || 0,
            },
          ]),
        );

        return sessions.map((session) => {
          const stats = statsBySession.get(session.id) ?? {
            entryCount: 0,
            lineCount: 0,
            disputedCount: 0,
          };
          return {
            id: session.id,
            warehouseId: session.warehouse_id,
            warehouseName: session.warehouse_name,
            status: session.status,
            notes: session.notes,
            cutoffAt: session.cutoff_at.toISOString(),
            postedAt: session.posted_at
              ? session.posted_at.toISOString()
              : null,
            createdAt: session.created_at.toISOString(),
            entryCount: stats.entryCount,
            lineCount: stats.lineCount,
            disputedCount: stats.disputedCount,
          };
        });
      },
    );
  }

  async buildPrintableCountList(
    tenantId: string,
    sessionId: string,
    rendererOptions: RenderCountSessionPdfOptions = {},
  ): Promise<CountSessionPrintableList> {
    const id = sessionId?.trim();
    if (!id) {
      throw new NotFoundException(
        `Count session '${sessionId ?? ''}' not found`,
      );
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        // RLS-bound read: the session and its entries resolve inside the
        // tenant's row-security context, so another tenant's session is
        // indistinguishable from a missing one.
        const session = await manager.getRepository(CountSession).findOne({
          where: { tenant_id: tenantId.trim(), id },
        });
        if (!session) {
          throw new NotFoundException(`Count session '${id}' not found`);
        }

        const entries = await manager.getRepository(CountSessionEntry).find({
          where: { tenant_id: tenantId.trim(), session_id: id },
          order: { line_index: 'ASC', entry_index: 'ASC' },
        });

        // S4: one resolved identity, absence declared inside it (S15).
        const identity: CompanyIdentity =
          await this.companyIdentityService.resolveWithinManager(
            manager,
            tenantId,
          );

        // P3 slice 1 (S5): the logo original comes from the SAME transaction
        // and the SAME declared-absence seam; null bytes never reach the
        // renderer — it receives present:false and skips the image.
        const logo = await this.tenantBrandAssetService.resolveWithinManager(
          manager,
          tenantId,
        );

        const buffer = await renderCountSessionPdf(
          this.toPrintDocument(session, entries),
          identity,
          rendererOptions,
          logo,
        );

        return {
          buffer,
          contentType: 'application/pdf',
          filename: buildFilename(id),
        };
      },
    );
  }

  /**
   * Maps the persisted rows onto the print shape. The frozen fields (S12)
   * are printed from the ROWS — never re-read from the catalog — so the
   * sheet reprints identical years later.
   */
  private toPrintDocument(
    session: CountSession,
    entries: CountSessionEntry[],
  ): CountSessionPrintDocument {
    const printEntries: CountSessionPrintEntry[] = entries.map(
      (entry, index) => ({
        position: index + 1,
        insumoName: entry.insumo_name,
        uom: entry.uom,
        theoreticalQuantity: Number(entry.theoretical_quantity),
        countedQuantity: Number(entry.counted_quantity),
        countedAtIso: entry.counted_at ? entry.counted_at.toISOString() : null,
        actorLabel: entry.actor_label,
        notes: entry.notes,
        isDisputed: entry.is_disputed,
        isApproved: entry.is_approved,
      }),
    );

    return {
      sessionId: session.id,
      warehouseName: session.warehouse_name,
      status: session.status,
      cutoffDay: toCalendarDay(session.cutoff_at.toISOString()),
      postedDay: toCalendarDayOrNull(session.posted_at),
      notes: session.notes,
      totalEntries: printEntries.length,
      entries: printEntries,
      generatedAtIso: new Date().toISOString(),
    };
  }
}
