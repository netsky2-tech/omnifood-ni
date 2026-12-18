import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import { Promotion, PromotionType } from '../entities/promotion.entity';
import { PromotionCodeValidation } from '../entities/promotion-code-validation.entity';
import {
  buildPromotionActiveWindowStartSql,
  buildPromotionWindowRedemptionCountSql,
  evaluatePromotionCustomerRestriction,
  evaluatePromotionTemporalValidity,
  normalizePromotionCode,
  type PromotionValidationReasonCode,
  resolvePromotionUsageStatus,
} from '../helpers/promotion-eligibility.helper';
import {
  type ValidatedPromotionSnapshotDto,
  type ValidatePromotionCodeDto,
  type ValidatePromotionCodeResponseDto,
} from '../dto/validate-promotion-code.dto';
import { AuditLog } from '../../identity/entities/audit-log.entity';
import { CatalogValue } from '../../catalog/entities/catalog-value.entity';
import { CATALOG_TYPE } from '../../catalog/catalog-type';
import { Customer } from '../../customers/entities/customer.entity';
import { CreatePromotionDto } from '../dto/create-promotion.dto';
import { UpdatePromotionDto } from '../dto/update-promotion.dto';
import {
  PromotionUsageBucketDto,
  PromotionUsageConsumptionDto,
  PromotionUsagePromotionDto,
  PromotionUsageQueryDto,
  PromotionUsageRedemptionDto,
  PromotionUsageReportDto,
  PromotionUsageWindowDto,
} from '../dto/promotion-usage.dto';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { assertCapabilitiesGranted } from '../../entitlements/capability-enforcement';

/** A uuid string only — the same shape the DTOs enforce with @IsUUID. */
const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Issue #1136 (S10, T4): hard row budget of the `redemptions` list. The
 * ledger can grow unbounded, so the endpoint returns the newest N redemptions
 * (ordered by `redeemed_at DESC`) and reports the true size separately in
 * `total_redemptions` — the dashboard never silently truncates.
 */
export const PROMOTION_USAGE_MAX_REDEMPTION_ROWS = 200;

/** Strict calendar-date shape of `from`/`to` (YYYY-MM-DD, the DTO also enforces it). */
const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates the optional `from`/`to` range of the usage report. Both are
 * CALENDAR dates interpreted in the fiscal timezone (America/Managua), so
 * this only accepts exact `YYYY-MM-DD` and rejects well-formed-looking but
 * nonsensical dates (`2026-02-30`) and an inverted range (`from > to`) with
 * a 400 — BEFORE any transaction or SQL ever runs, so an invalid request has
 * zero effects.
 */
export function parsePromotionUsageCalendarRange(
  from?: string | null,
  to?: string | null,
): { from?: string; to?: string } {
  const parsedFrom = parseUsageCalendarDate(from, 'from');
  const parsedTo = parseUsageCalendarDate(to, 'to');
  if (parsedFrom && parsedTo && parsedFrom > parsedTo) {
    throw new BadRequestException(
      '"from" must be on or before "to" (both are YYYY-MM-DD calendar dates in America/Managua)',
    );
  }
  return { from: parsedFrom, to: parsedTo };
}

function parseUsageCalendarDate(
  value: string | null | undefined,
  field: string,
): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (!CALENDAR_DATE_PATTERN.test(value)) {
    throw new BadRequestException(
      `"${field}" must be a calendar date in YYYY-MM-DD format`,
    );
  }
  const [year, month, day] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  const roundTrips =
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day;
  if (!roundTrips) {
    throw new BadRequestException(
      `"${field}" is not a real calendar date: ${value}`,
    );
  }
  return value;
}

@Injectable()
export class PromotionsService {
  constructor(
    @InjectRepository(Promotion)
    private readonly promotionRepository: Repository<Promotion>,
    // Issue #512 slice 6: the promotions table is tenant-RLS protected, so
    // the tenant-bound transaction manager is the only access path to it;
    // the pooled repository above stays declared for Nest DI compatibility
    // only.
    private readonly dataSource: DataSource,
    // ENT-03 (issue #984): the B2B `promotions.convenio` requirement cannot
    // live on a decorator — it depends on the PAYLOAD type, not on the
    // endpoint — so it reuses the same enforcement helper the guard uses.
    private readonly entitlementsService: EntitlementsService,
  ) {}

  async findAll(tenantId: string): Promise<Promotion[]> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      this.findActiveByTenant(manager, tenantId),
    );
  }

  async findOne(tenantId: string, id: string): Promise<Promotion> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      this.findPromotionById(manager, tenantId, id),
    );
  }

  /**
   * Issue #948 (D1–D8): real-time online validation of a promotion/convenio
   * code presented at POS checkout.
   *
   * Reads current DB state inside a tenant-bound transaction (no cache so
   * `DELETE /promotions/:id` revokes immediately), evaluates existence,
   * active flag, temporal validity, customer restriction, and quota using the
   * shared eligibility helper, and appends one audit row to
   * `promotion_code_validations` in the same transaction.
   */
  async validateCode(
    tenantId: string,
    dto: ValidatePromotionCodeDto,
    actorUserId?: string,
  ): Promise<ValidatePromotionCodeResponseDto> {
    if (!actorUserId?.trim()) {
      throw new UnauthorizedException(
        'Actor user id is required to validate a promotion code',
      );
    }
    const normalizedCode = normalizePromotionCode(dto.code);
    if (!normalizedCode) {
      throw new BadRequestException('code must not be empty');
    }

    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const promotion = await manager
          .createQueryBuilder(Promotion, 'p')
          .where('p.tenant_id = :tenantId', { tenantId })
          .andWhere('UPPER(TRIM(p.code)) = :code', { code: normalizedCode })
          .getOne();

        let reasonCode: PromotionValidationReasonCode | null = null;
        let snapshot: ValidatedPromotionSnapshotDto | null = null;

        if (!promotion) {
          reasonCode = 'PROMOTION_NOT_FOUND';
        } else {
          const usageStatus = await resolvePromotionUsageStatus(
            manager,
            tenantId,
            promotion,
          );
          if (!promotion.is_active) {
            reasonCode = 'PROMOTION_INACTIVE';
          } else {
            reasonCode =
              evaluatePromotionTemporalValidity(promotion) ??
              evaluatePromotionCustomerRestriction(promotion, dto.customerId) ??
              (usageStatus.isQuotaReached ? 'USAGE_LIMIT_REACHED' : null);
          }
          snapshot = this.toValidationSnapshot(
            promotion,
            usageStatus.effectiveUsedCount,
          );
        }

        const auditRepo = manager.getRepository(PromotionCodeValidation);
        await auditRepo.save(
          auditRepo.create({
            tenant_id: tenantId,
            code: normalizedCode,
            customer_id: dto.customerId ?? null,
            outcome: reasonCode === null ? 'valid' : 'rejected',
            reason_code: reasonCode,
            actor_user_id: actorUserId,
          }),
        );

        return {
          valid: reasonCode === null,
          reasonCode,
          promotion: snapshot,
        };
      },
    );
  }

  private toValidationSnapshot(
    promotion: Promotion,
    effectiveUsedCount: number,
  ): ValidatedPromotionSnapshotDto {
    let discountType: ValidatedPromotionSnapshotDto['discountType'];
    switch (promotion.type) {
      case PromotionType.FIXED_DISCOUNT:
        discountType = 'fixed';
        break;
      case PromotionType.BUY_X_GET_Y_FREE:
        discountType = 'buyXGetYFree';
        break;
      case PromotionType.COMBO_PACKAGE:
        discountType = 'combo';
        break;
      case PromotionType.PERCENTAGE_DISCOUNT:
      case PromotionType.CONVENIO:
      default:
        discountType = 'percentage';
        break;
    }

    return {
      id: promotion.id,
      code: promotion.code ?? null,
      name: promotion.name,
      type: promotion.type,
      restrictionType: promotion.restriction_type ?? null,
      targetCustomerId: promotion.target_customer_id ?? null,
      targetProductId: promotion.target_product_id ?? null,
      targetCategoryId: promotion.target_category_id ?? null,
      discountType,
      discountValue: Number(promotion.discount_value ?? 0),
      minPurchase: Number(promotion.min_order_amount ?? 0),
      buyQuantity: Number(promotion.buy_quantity ?? 0),
      getQuantity: Number(promotion.get_quantity ?? 0),
      priority: Number(promotion.priority ?? 0),
      isStackable: promotion.is_stackable === true,
      daysOfWeek: promotion.days_of_week ?? null,
      startTime: promotion.start_time ?? null,
      endTime: promotion.end_time ?? null,
      startDate:
        promotion.start_date !== null && promotion.start_date !== undefined
          ? Number(promotion.start_date)
          : null,
      endDate:
        promotion.end_date !== null && promotion.end_date !== undefined
          ? Number(promotion.end_date)
          : null,
      isActive: promotion.is_active === true,
      maxUses:
        promotion.max_uses !== null && promotion.max_uses !== undefined
          ? Number(promotion.max_uses)
          : null,
      maxUsesPeriod: promotion.max_uses_period ?? null,
      maxUsesWindowStartedAt:
        promotion.max_uses_window_started_at?.toISOString() ?? null,
      usedCount: effectiveUsedCount,
    };
  }

  async create(tenantId: string, dto: CreatePromotionDto): Promise<Promotion> {
    // ENT-03 (issue #984): a tenant without the `promotions.convenio` bundle
    // gets the same clear 403 as the guard — never a convenio row that
    // silently stops applying. Checked BEFORE the write transaction opens.
    if (dto.type === PromotionType.CONVENIO) {
      await this.assertConvenioCapability(tenantId);
    }
    // One logical unit: the validation, the create and the save share this
    // transaction.
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        await this.assertValidTargetCategory(manager, tenantId, dto);
        await this.assertValidTargetCustomer(manager, tenantId, dto);
        await this.assertUniqueCode(manager, tenantId, dto);
        this.assertConvenioIsCoherent(dto);
        const promotion = manager.getRepository(Promotion).create({
          ...dto,
          tenant_id: tenantId,
          is_active: true,
        });
        return manager.getRepository(Promotion).save(promotion);
      },
    );
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdatePromotionDto,
  ): Promise<Promotion> {
    // ENT-03 (issue #984): the EFFECTIVE type decides, not just the payload.
    // Checking only `dto.type` would let a tenant that lost the bundle keep
    // editing an EXISTING convenio (a PATCH that changes the discount does not
    // resend `type`), and a convenio whose terms can be edited by someone who
    // no longer pays for it is the same as granting it. The check therefore
    // runs inside the transaction, right after the row is loaded.
    // One logical unit: the read and the save share this transaction. The
    // lookup uses the manager-based helper directly, never the public read
    // method, because a tenant-bound transaction is never nested inside
    // another one.
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const promotion = await this.findPromotionById(manager, tenantId, id);
        if ((dto.type ?? promotion.type) === PromotionType.CONVENIO) {
          await this.assertConvenioCapability(tenantId);
        }
        // Validated against the CURRENT dto value, inside the same
        // transaction that will persist it.
        await this.assertValidTargetCategory(manager, tenantId, dto);
        await this.assertValidTargetCustomer(manager, tenantId, dto);
        await this.assertUniqueCode(manager, tenantId, dto, id);
        this.assertConvenioIsCoherent(dto, promotion);
        Object.assign(promotion, dto);
        return manager.getRepository(Promotion).save(promotion);
      },
    );
  }

  /**
   * ENT-03 (issue #984): the service-level half of the `promotions.convenio`
   * gate. The `@RequireCapability('promotions')` decorator covers the whole
   * controller; THIS check adds the bundle requirement only when the payload
   * is a B2B convenio, reusing the exact guard logic (same helper, same 403
   * copy) so a tenant without the bundle never gets a convenio row that
   * silently stops applying.
   */
  private async assertConvenioCapability(tenantId: string): Promise<void> {
    const snapshot = await this.entitlementsService.snapshot(tenantId);
    assertCapabilitiesGranted(snapshot.capabilities, ['promotions.convenio']);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    // Soft delete via is_active: the read and the save share this
    // transaction, same manager-based helper as update.
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const promotion = await this.findPromotionById(manager, tenantId, id);
        promotion.is_active = false;
        await manager.getRepository(Promotion).save(promotion);
      },
    );
  }

  /**
   * Issue #1136 (S2/S8, T3): auditable renewal of the usage cap.
   *
   * The original issue case: "hasta 50 descuentos por mes; una vez alcanzado
   * el cupo, el administrador lo renueva". Today that means resetting
   * `used_count` by hand with no trace; this endpoint does it with one:
   *
   * - `used_count` resets to 0 in BOTH modes — period ('day'/'month') and
   *   the accumulated #947 cap (period NULL), where the manual reset was
   *   the only mechanism before;
   * - `max_uses_window_started_at` moves to now(), so the period gate
   *   (recordPromotionRedemptions) counts the ledger from the new start and
   *   the promotion can redeem N times again;
   * - the ledger `promotion_redemptions` is NEVER touched (append-only,
   *   D6): history stays intact, the renewal only moves the window.
   *
   * The reset, the window move and the audit row share the SAME tenant-bound
   * transaction: a renewal without its audit trail can never commit. The
   * audit row follows the existing AuditLog mechanism (same minimal shape
   * and stream-sequence allocation as the loyalty backfill commit;
   * `hash columns carry DB defaults`, no new table, no RLS manifest touch).
   *
   * Fails closed BEFORE any mutation when the actor cannot be attributed:
   * audit_logs.user_id is NOT NULL, and an unattributed renewal would be
   * exactly the un-traceable manual reset this endpoint replaces.
   */
  async renewWindow(
    tenantId: string,
    id: string,
    actorUserId?: string,
  ): Promise<Promotion> {
    if (!actorUserId?.trim()) {
      throw new UnauthorizedException(
        'Actor user id is required to renew a promotion usage cap',
      );
    }
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const promotion = await this.findPromotionById(manager, tenantId, id);
        const previousUsedCount = promotion.used_count;
        const previousWindowStartedAt = promotion.max_uses_window_started_at;
        const renewedAt = new Date();
        promotion.used_count = 0;
        promotion.max_uses_window_started_at = renewedAt;
        await manager.getRepository(Promotion).save(promotion);
        await this.writeRenewalAuditLog(manager, tenantId, actorUserId, {
          promotion_id: promotion.id,
          promotion_name: promotion.name,
          max_uses: promotion.max_uses ?? null,
          max_uses_period: promotion.max_uses_period ?? null,
          previous_used_count: previousUsedCount,
          previous_window_started_at:
            previousWindowStartedAt?.toISOString() ?? null,
          renewed_window_started_at: renewedAt.toISOString(),
        });
        return promotion;
      },
    );
  }

  /**
   * Issue #1136 (S10, T4): the per-tenant/per-promotion usage report —
   * "canjes por período, ventas que usaron el convenio, consumo vs cupo".
   *
   * Everything runs inside ONE tenant-bound transaction (same pattern as
   * every other read here): the promotion lookup is `findOne`-shaped, so a
   * foreign tenant's id (or an unknown one) is exactly a 404 with no partial
   * data, backed by the real `app.tenant_id` RLS binding.
   *
   * The window is computed IN SQL with the SAME formula the cap gate
   * (`recordPromotionRedemptions`) uses —
   * `GREATEST(date_trunc(period, now() AT TIME ZONE 'America/Managua') AT
   * TIME ZONE 'America/Managua', COALESCE(max_uses_window_started_at,
   * '-infinity'))` — so the dashboard can never disagree with the gate about
   * which window is in force; a NULL `max_uses_period` reports `window:
   * null` and consumption grounded in the #947 accumulated `used_count` (D3).
   *
   * Issue #1136 follow-up (S17/D10): CONSUMPTION counts only redemptions of
   * NON-canceled invoices (`JOIN invoices ... AND i.is_canceled = false`, the
   * exact filter the period cap gate uses) — a voided sale no longer consumes
   * quota. The redemption BOOK stays append-only and is never hidden:
   * `redemptions` keeps listing every row (now flagged with
   * `invoice_is_canceled`) and `total_redemptions` stays the all-time count
   * of the book, voided or not.
   *
   * Backdating is NOT possible through this read: every query filters the
   * ledger by the promotion AND tenant, and the response carries plain DTO
   * shapes (no ORM entities leak).
   */
  async getUsageReport(
    tenantId: string,
    id: string,
    query: PromotionUsageQueryDto,
  ): Promise<PromotionUsageReportDto> {
    // 400 BEFORE the transaction for a malformed/nonsensical/inverted range:
    // an invalid request must have no effects at all.
    const range = parsePromotionUsageCalendarRange(query.from, query.to);
    const from = range.from ?? null;
    const to = range.to ?? null;
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const promotion = await this.findPromotionById(manager, tenantId, id);

        // Default bucket size = the window the cap gate itself uses.
        const groupBy = query.groupBy ?? promotion.max_uses_period ?? 'day';

        // The window and the in-window count share one SQL round trip; the
        // formula is verbatim the gate's (issue #1136, D7).
        let window: PromotionUsageWindowDto | null = null;
        let currentWindowRedemptions: number | null = null;
        if (promotion.max_uses_period) {
          const windowStartSql = buildPromotionActiveWindowStartSql(
            '$3::text',
            '$4::timestamptz',
          );
          const countSql = buildPromotionWindowRedemptionCountSql(
            '$1',
            '$2',
            '$3::text',
            '$4::timestamptz',
          );
          const windowResult: unknown = await manager.query(
            `WITH w AS (
               SELECT ${windowStartSql} AS started_at
             )
             SELECT w.started_at,
                    ${countSql} AS count
               FROM w`,
            [
              tenantId,
              id,
              promotion.max_uses_period,
              promotion.max_uses_window_started_at ?? null,
            ],
          );
          const windowRows = Array.isArray(windowResult)
            ? (windowResult as Array<{
                started_at: Date;
                count: string | number;
              }>)
            : [];
          const row = windowRows[0];
          currentWindowRedemptions = row ? Number(row.count) : 0;
          window = row
            ? {
                period: promotion.max_uses_period,
                started_at: new Date(row.started_at).toISOString(),
              }
            : null;
        }

        // Redemptions by period, bucketed in the fiscal timezone. When no
        // range is requested the WHOLE ledger is bucketed ($4/$5 stay NULL
        // and their conditions short-circuit); `to` is inclusive to the end
        // of that local day (the lower bound of the next one).
        // S17/D10: a bucket is CONSUMPTION — only redemptions of non-canceled
        // invoices count here (same filter the period cap gate uses); the
        // book rows of voided sales stay visible in `redemptions`.
        const bucketResult: unknown = await manager.query(
          `SELECT date_trunc($3::text,
                        r.created_at AT TIME ZONE 'America/Managua')::text
                  AS period_start,
             count(*) AS count
        FROM promotion_redemptions r
        JOIN invoices i
          ON i.id = r.invoice_id
         AND i.tenant_id = r.tenant_id
       WHERE r.tenant_id = $1
         AND r.promotion_id = $2
         AND i.is_canceled = false
         AND ($4::date IS NULL
               OR r.created_at >= ($4::date)::timestamp
                                    AT TIME ZONE 'America/Managua')
         AND ($5::date IS NULL
               OR r.created_at < (($5::date + INTERVAL '1 day'))::timestamp
                                    AT TIME ZONE 'America/Managua')
       GROUP BY 1
       ORDER BY 1 ASC`,
          [tenantId, id, groupBy, from, to],
        );
        const bucketRows = Array.isArray(bucketResult)
          ? (bucketResult as Array<{
              period_start: string;
              count: string | number;
            }>)
          : [];
        const buckets: PromotionUsageBucketDto[] = bucketRows.map((row) => ({
          // Local calendar key: YYYY-MM-DD for day buckets, YYYY-MM for
          // month buckets (date_trunc returns the local midnight timestamp).
          period_start:
            groupBy === 'month'
              ? String(row.period_start).slice(0, 7)
              : String(row.period_start).slice(0, 10),
          count: Number(row.count),
        }));

        // The sales that used the promotion: newest first, bounded list, the
        // true size travels separately in total_redemptions. The invoices
        // table is joined read-only (DGI append-only, never modified).
        // S17/D10: the AUDIT list keeps EVERY book row — including voided
        // invoices — and carries `invoice_is_canceled` so the dashboard can
        // show which rows are historical only (they no longer consume:
        // buckets and the window figures exclude them).
        const listResult: unknown = await manager.query(
          `SELECT r.invoice_id,
             i.invoice_number AS invoice_number,
             r.created_at AS redeemed_at,
             r.source_device_id,
             r.source_sequence,
             i.is_canceled AS invoice_is_canceled
        FROM promotion_redemptions r
        JOIN invoices i
          ON i.id = r.invoice_id
         AND i.tenant_id = r.tenant_id
       WHERE r.tenant_id = $1
         AND r.promotion_id = $2
         AND ($3::date IS NULL
               OR r.created_at >= ($3::date)::timestamp
                                    AT TIME ZONE 'America/Managua')
         AND ($4::date IS NULL
               OR r.created_at < (($4::date + INTERVAL '1 day'))::timestamp
                                    AT TIME ZONE 'America/Managua')
       ORDER BY r.created_at DESC, r.invoice_id ASC
       LIMIT ${PROMOTION_USAGE_MAX_REDEMPTION_ROWS}`,
          [tenantId, id, from, to],
        );
        const listRows = Array.isArray(listResult)
          ? (listResult as Array<{
              invoice_id: string;
              invoice_number: string;
              redeemed_at: Date;
              source_device_id: string | null;
              source_sequence: string | number | null;
              invoice_is_canceled: boolean;
            }>)
          : [];
        const redemptions: PromotionUsageRedemptionDto[] = listRows.map(
          (row) => ({
            invoice_id: row.invoice_id,
            invoice_number: row.invoice_number,
            redeemed_at: new Date(row.redeemed_at).toISOString(),
            source_device_id: row.source_device_id ?? null,
            source_sequence:
              row.source_sequence === null || row.source_sequence === undefined
                ? null
                : Number(row.source_sequence),
            invoice_is_canceled: row.invoice_is_canceled === true,
          }),
        );

        const totalResult: unknown = await manager.query(
          `SELECT count(*) AS total_redemptions
        FROM promotion_redemptions
       WHERE tenant_id = $1
         AND promotion_id = $2`,
          [tenantId, id],
        );
        const totalRows = Array.isArray(totalResult)
          ? (totalResult as Array<{ total_redemptions: string | number }>)
          : [];
        const totalRedemptions = Number(totalRows[0]?.total_redemptions ?? 0);

        const maxUses = promotion.max_uses ?? null;
        const consumption: PromotionUsageConsumptionDto = {
          // NULL = the #947 accumulated cap: there is no window to count in
          // (D3) — consumption is grounded in used_count instead.
          current_window_redemptions: currentWindowRedemptions,
          max_uses: maxUses,
          remaining:
            maxUses === null
              ? null
              : Math.max(
                  0,
                  maxUses -
                    (currentWindowRedemptions ?? Number(promotion.used_count)),
                ),
          used_count: Number(promotion.used_count),
        };

        const promotionDto: PromotionUsagePromotionDto = {
          id: promotion.id,
          name: promotion.name,
          max_uses: maxUses,
          max_uses_period: promotion.max_uses_period ?? null,
          max_uses_window_started_at:
            promotion.max_uses_window_started_at?.toISOString() ?? null,
          used_count: Number(promotion.used_count),
        };

        return {
          promotion: promotionDto,
          window,
          consumption,
          total_redemptions: totalRedemptions,
          buckets,
          redemptions,
        };
      },
    );
  }

  /**
   * ONE audit row for the renewal (same minimal shape as the loyalty
   * backfill commit; hash columns carry DB defaults). The stream sequence is
   * allocated like `audit-trail.service` does — the partial unique index
   * uq_audit_stream_sequence_active rejects a SECOND row with the sequence
   * default in the same (tenant, BACKOFFICE, actor) stream.
   */
  private async writeRenewalAuditLog(
    manager: EntityManager,
    tenantId: string,
    actorUserId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    const lastLog = await manager.findOne(AuditLog, {
      where: {
        tenant_id: tenantId,
        device_id: 'BACKOFFICE',
        user_id: actorUserId,
        forensic_status: 'ACTIVE',
      },
      order: { sequence_no: 'DESC' },
    });
    const sequenceNo = lastLog ? Number(lastLog.sequence_no) + 1 : 1;
    const auditLog = manager.create(AuditLog, {
      tenant_id: tenantId,
      user_id: actorUserId,
      device_id: 'BACKOFFICE',
      sequence_no: sequenceNo,
      action: 'PROMOTION_CAP_WINDOW_RENEWED',
      target_type: 'promotion',
      target_id: (metadata['promotion_id'] as string) ?? null,
      metadata,
      timestamp: new Date(),
    });
    await manager.save(AuditLog, auditLog);
  }

  /**
   * T0.5'a: target_category_id is a uuid FK to catalog_values(tenant_id,
   * id). The composite FK alone does NOT restrict the catalog type —
   * catalog_values is shared by four catalog types — so this guard enforces
   * the SALES_PRODUCT_CATEGORY restriction at the service layer, inside the
   * same tenant-bound transaction that persists the promotion.
   *
   * Rejections are 4xx, never a silent ignore, and a foreign tenant's id,
   * another catalog type's id and a nonexistent id all fail with the SAME
   * message: the lookup is tenant-scoped, so nothing here reveals whether a
   * uuid exists under a different tenant (no cross-tenant existence
   * oracle).
   */
  private async assertValidTargetCategory(
    manager: EntityManager,
    tenantId: string,
    dto: CreatePromotionDto | UpdatePromotionDto,
  ): Promise<void> {
    const targetCategoryId = dto.target_category_id;
    // T0.5'd: an explicit null means "no category target" exactly like
    // undefined — global on create, clear on update — and skips the guard.
    // An empty string is still rejected below: it is the blank-target trap
    // T0.5'a protects against, never a valid target.
    if (targetCategoryId === undefined || targetCategoryId === null) {
      return;
    }
    if (!UUID_PATTERN.test(targetCategoryId)) {
      throw new BadRequestException(
        'target_category_id must be a UUID referencing a product category',
      );
    }
    const catalogValue = await manager.getRepository(CatalogValue).findOne({
      where: {
        id: targetCategoryId,
        tenant_id: tenantId,
        catalog_type: CATALOG_TYPE.SALES_PRODUCT_CATEGORY,
      },
    });
    if (!catalogValue) {
      throw new BadRequestException(
        `target_category_id ${targetCategoryId} is not a product category of this tenant`,
      );
    }
  }

  /**
   * Manager-based read used inside an already-bound transaction. Every
   * `where` keeps the explicit `tenant_id` filter: binding is additive, it
   * never replaces the per-query tenant scoping.
   */
  private async findActiveByTenant(
    manager: EntityManager,
    tenantId: string,
  ): Promise<Promotion[]> {
    return manager.getRepository(Promotion).find({
      where: { tenant_id: tenantId, is_active: true },
      order: { priority: 'DESC', created_at: 'DESC' },
    });
  }

  private async findPromotionById(
    manager: EntityManager,
    tenantId: string,
    id: string,
  ): Promise<Promotion> {
    const promotion = await manager.getRepository(Promotion).findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!promotion) {
      throw new NotFoundException(`Promotion with ID ${id} not found`);
    }
    return promotion;
  }

  /**
   * Valida que, si se asigna un target_customer_id, exista un Customer activo
   * en el mismo tenant. El lookup es tenant-scoped: nunca revela si un uuid
   * pertenece a otro tenant.
   */
  private async assertValidTargetCustomer(
    manager: EntityManager,
    tenantId: string,
    dto: CreatePromotionDto | UpdatePromotionDto,
  ): Promise<void> {
    const customerId = dto.target_customer_id;
    if (customerId === undefined || customerId === null) {
      return;
    }
    if (!UUID_PATTERN.test(customerId)) {
      throw new BadRequestException(
        'target_customer_id must be a UUID referencing a customer',
      );
    }
    const customer = await manager.getRepository(Customer).findOne({
      where: {
        id: customerId,
        tenant_id: tenantId,
        is_active: true,
      },
    });
    if (!customer) {
      throw new BadRequestException(
        `target_customer_id ${customerId} is not an active customer of this tenant`,
      );
    }
  }

  /**
   * Valida que el código (`code`) sea único dentro del tenant. En update se
   * excluye la propia promoción (`excludeId`) para permitir re-guardar sin
   * cambios.
   */
  private async assertUniqueCode(
    manager: EntityManager,
    tenantId: string,
    dto: CreatePromotionDto | UpdatePromotionDto,
    excludeId?: string,
  ): Promise<void> {
    const code = dto.code;
    if (code === undefined || code === null || code === '') {
      return;
    }
    const where: Record<string, unknown> = { tenant_id: tenantId, code };
    if (excludeId) {
      // typeorm no soporta "id != excludeId" directamente en where simple;
      // consultamos y descartamos la propia fila.
    }
    const existing = await manager.getRepository(Promotion).findOne({
      where,
    });
    if (existing && existing.id !== excludeId) {
      throw new BadRequestException(
        `The code "${code}" is already used by another promotion in this tenant`,
      );
    }
  }

  /**
   * A convenio must be coherent or it is a silent no-op.
   *
   * Two rules, both enforced here because the POS engine is the only consumer
   * and it cannot ask:
   * - it needs a target_customer_id, otherwise the agreement has no owner and
   *   no line can ever match it;
   * - it needs a discount_value > 0, because the engine applies a convenio as
   *   a percentage and SKIPS it when the value is 0. Creating an active
   *   convenio with a zero value would promise a discount that never
   *   materialises — false certainty about money.
   *
   * Issue #946 (bearer scope): `restriction_type = 'bearer'` replaces the
   * customer link with the `code` as the carrier, so the same incoherence
   * check runs against the CODE instead of the customer:
   * - the code is required and non-blank, because without it there is nothing
   *   for the customer to present at the till;
   * - a target_customer_id is REJECTED, because a promotion that is both
   *   "anyone with the code" and "only this customer" defines no usable rule;
   * - the discount_value must still be > 0 (same false-certainty reason).
   *
   * `existing` is only consulted for the bearer rules (a PATCH may switch the
   * scope without resending the code, or add a customer to a bearer row). The
   * convenio/customer rules stay evaluated on the PAYLOAD, exactly as before.
   */
  private assertConvenioIsCoherent(
    dto: CreatePromotionDto | UpdatePromotionDto,
    existing?: Promotion,
  ): void {
    const effectiveRestriction =
      dto.restriction_type !== undefined
        ? dto.restriction_type
        : existing?.restriction_type;
    const isBearer = effectiveRestriction === 'bearer';
    if (isBearer) {
      const effectiveCode = dto.code !== undefined ? dto.code : existing?.code;
      if (!effectiveCode || effectiveCode.trim() === '') {
        throw new BadRequestException(
          'A bearer promotion requires a code: the code is what the customer presents at the till',
        );
      }
      const effectiveCustomerId =
        dto.target_customer_id !== undefined
          ? dto.target_customer_id
          : existing?.target_customer_id;
      if (effectiveCustomerId) {
        throw new BadRequestException(
          'A bearer promotion must not set a target_customer_id: the code alone defines who can redeem it',
        );
      }
      if (dto.discount_value !== undefined && dto.discount_value <= 0) {
        throw new BadRequestException(
          'A bearer promotion requires a discount_value greater than 0',
        );
      }
    }
    const isConvenio = dto.type === PromotionType.CONVENIO;
    const isCustomerRestricted = dto.restriction_type === 'customer';
    if (!isConvenio && !isCustomerRestricted) {
      return;
    }
    // A bearer convenio has no customer by design: the code is the carrier.
    if (!isBearer && !dto.target_customer_id) {
      throw new BadRequestException(
        'A convenio/customer-restricted promotion requires a target_customer_id',
      );
    }
    if (dto.discount_value !== undefined && dto.discount_value <= 0) {
      throw new BadRequestException(
        'A convenio/customer-restricted promotion requires a discount_value greater than 0',
      );
    }
  }
}
