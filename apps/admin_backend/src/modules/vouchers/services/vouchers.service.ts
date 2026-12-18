import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { randomUUID } from 'crypto';
import { runInTenantTransaction } from '../../../core/database/tenant-transaction';
import {
  VoucherTemplate,
  VoucherValueType,
} from '../entities/voucher-template.entity';
import {
  Voucher,
  VoucherSource,
  VoucherStatus,
} from '../entities/voucher.entity';
import {
  VoucherActorType,
  VoucherTransaction,
  VoucherTransactionType,
} from '../entities/voucher-transaction.entity';
import {
  CreateVoucherTemplateDto,
  UpdateVoucherTemplateDto,
} from '../dto/create-voucher-template.dto';
import {
  IssueVouchersDto,
  IssueVouchersResponseDto,
  IssuedVoucherDto,
} from '../dto/issue-vouchers.dto';
import {
  ConfirmVoucherDto,
  RedeemVoucherDto,
  VoidVoucherDto,
  VoucherRedemptionDescriptorDto,
} from '../dto/redeem-voucher.dto';
import {
  ListVouchersQueryDto,
  VoucherBatchMetricsDto,
  VoucherListItemDto,
  VoucherListResponseDto,
  VoucherTransactionDto,
} from '../dto/list-vouchers.dto';
import {
  formatVoucherCode,
  generateVoucherCodeBody,
  normalizeVoucherCode,
} from './voucher-codes';
// Reused (never re-implemented): the repo's raw-result normalizer for the
// UPDATE..RETURNING two-element shape of the Postgres driver through
// manager.query.
import { asQueryRows } from '../../onboarding/services/device-linking.service';

/** Bounded whole-batch retries against the per-tenant UNIQUE code conflict. */
const ISSUE_MAX_BATCH_RETRIES = 5;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Issue #924 (D8): the ONE uniform Spanish rejection message of the redeem
 * path. An unknown code, a lazily-expired one, a VOID one, an
 * already-REDEEMED one and a lost race are indistinguishable to the caller
 * — same message, same status — so error probing can never enumerate live
 * vouchers, and the cashier always gets the same actionable copy (S22).
 */
export const VOUCHER_CODE_INVALID_MESSAGE =
  'El código no es válido o ya no está activo';

/**
 * Issue #924 (T3): rejection of a confirm on a voucher without a live hold
 * (elapsed TTL, VOID, EXPIRED or ACTIVE). Distinct from the redeem message
 * because the actionable next step differs: re-scan the code.
 */
export const VOUCHER_CONFIRM_INACTIVE_MESSAGE =
  'El vale no tiene una reserva activa: canjea el código nuevamente';

/** Rejection of a confirm on an already-REDEEMED voucher with another invoice. */
export const VOUCHER_CONFIRM_ALREADY_REDEEMED_MESSAGE =
  'El vale ya fue canjeado con otra factura';

/** Rejection of a confirm when another operation holds a live reservation (D14). */
export const VOUCHER_CONFIRM_HOLD_CONFLICT_MESSAGE =
  'El vale tiene una reserva activa de otra operación';

/** Rejection of a void on a voucher that is neither ACTIVE nor RESERVED. */
export const VOUCHER_VOID_NOT_VOIDABLE_MESSAGE =
  'Solo un vale ACTIVE o RESERVED puede anularse';

/**
 * Issue #924 (D5): TTL of the RESERVED hold, defaulted to FIVE MINUTES —
 * a named constant so the POS contract and the e2e assertions pin one
 * number. The hold expires lazily (S17): nothing scans for it, the next
 * validation returns an elapsed hold to ACTIVE.
 */
export const VOUCHER_REDEMPTION_HOLD_TTL_MS = 5 * 60 * 1000;

/**
 * Issue #1180 (D14): grace window (24 hours from hold expiry) during which
 * a committed invoice's late `POST /vouchers/confirm` can still settle a
 * voucher whose 5-minute hold elapsed (RESERVED with expired `reserved_until`,
 * or ACTIVE after a lazy revert without re-reservation).
 */
export const VOUCHER_LATE_CONFIRM_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Internal sentinel of `redeem`: the voucher expired at validation and the
 * EXPIRED transition (status + ledger row) committed — the uniform
 * rejection is thrown by the service AFTER the transaction commits.
 */
const VOUCHER_EXPIRED_AT_VALIDATION = Symbol('voucher-expired-at-validation');

/**
 * Issue #924 (T2): the voucher engine's template CRUD and batch issuance.
 *
 * Every access runs inside the repo's tenant-bound transaction
 * (runInTenantTransaction → set_config('app.tenant_id', $1, true)), so the
 * RLS policies of 1812300000000-EnforceVouchersRls are the last line of
 * defence — the explicit `tenant_id` filters here are additive, never a
 * replacement for the binding.
 *
 * T2 scope (this task): templates CRUD + POST /vouchers/issue. Redemption
 * (redeem/confirm/void) is T3 and lives nowhere in this module yet.
 */
@Injectable()
export class VouchersService {
  constructor(
    @InjectRepository(VoucherTemplate)
    private readonly voucherTemplateRepository: Repository<VoucherTemplate>,
    // The voucher tables are tenant-RLS protected, so the tenant-bound
    // transaction manager is the only access path; the pooled repositories
    // above stay declared for Nest DI compatibility only (same shape as
    // PromotionsService).
    private readonly dataSource: DataSource,
  ) {}

  // ------------------------------------------------------------------
  // Templates (S6)
  // ------------------------------------------------------------------

  async findAllTemplates(tenantId: string): Promise<VoucherTemplate[]> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      manager.getRepository(VoucherTemplate).find({
        where: { tenant_id: tenantId },
        order: { created_at: 'DESC' },
      }),
    );
  }

  async findOneTemplate(
    tenantId: string,
    id: string,
  ): Promise<VoucherTemplate> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      this.findTemplateById(manager, tenantId, id),
    );
  }

  async createTemplate(
    tenantId: string,
    dto: CreateVoucherTemplateDto,
  ): Promise<VoucherTemplate> {
    // 400 BEFORE any transaction opens: an invalid template must have zero
    // effects.
    this.assertTemplateValueRules(dto.value_type, dto.value);
    this.assertTemplateValidityPolicy(dto.valid_until, dto.validity_days);
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      manager.getRepository(VoucherTemplate).save(
        manager.getRepository(VoucherTemplate).create({
          ...dto,
          tenant_id: tenantId,
          is_active: true,
          valid_until: dto.valid_until ? new Date(dto.valid_until) : null,
          valid_from: dto.valid_from ? new Date(dto.valid_from) : null,
        }),
      ),
    );
  }

  async updateTemplate(
    tenantId: string,
    id: string,
    dto: UpdateVoucherTemplateDto,
  ): Promise<VoucherTemplate> {
    // One logical unit: the read, the merge and the save share this
    // transaction. The lookup uses the manager-based helper directly, never
    // the public read method, because a tenant-bound transaction is never
    // nested inside another one.
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const template = await this.findTemplateById(manager, tenantId, id);
        Object.assign(template, {
          ...dto,
          ...(dto.valid_until !== undefined
            ? {
                valid_until:
                  dto.valid_until === null ? null : new Date(dto.valid_until),
              }
            : {}),
          ...(dto.valid_from !== undefined
            ? {
                valid_from:
                  dto.valid_from === null ? null : new Date(dto.valid_from),
              }
            : {}),
        });
        // The EFFECTIVE values decide (a PATCH may clear one policy and leave
        // the other), never just the payload.
        this.assertTemplateValueRules(template.value_type, template.value);
        this.assertTemplateValidityPolicy(
          template.valid_until,
          template.validity_days,
        );
        return manager.getRepository(VoucherTemplate).save(template);
      },
    );
  }

  /**
   * DELETE is a DEACTIVATION, never a row removal: an emitted voucher points
   * at its template forever and the dashboard keeps the audit trail (the
   * voucher tables' FK to voucher_templates would also forbid a delete).
   */
  async deactivateTemplate(tenantId: string, id: string): Promise<void> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const template = await this.findTemplateById(manager, tenantId, id);
        template.is_active = false;
        await manager.getRepository(VoucherTemplate).save(template);
      },
    );
  }

  // ------------------------------------------------------------------
  // Batch issuance (S8/S19, D2/D4)
  // ------------------------------------------------------------------

  /**
   * POST /vouchers/issue: mints `quantity` (1..500) unique opaque
   * instruments from ONE tenant-scoped template, in ONE transaction:
   *
   * 1. the template is resolved tenant-bound (unknown → 404, inactive →
   *    400; a foreign tenant's id is exactly unknown — never a cross-tenant
   *    existence oracle);
   * 2. `expires_at` is RESOLVED AT ISSUANCE from the template policy:
   *    valid_until, or issued_at + validity_days, or the EARLIER of the two
   *    when both are defined;
   * 3. N codes are generated with a CSPRNG over the ambiguity-free alphabet
   *    (D4), pre-checked against the tenant's existing codes, and inserted
   *    with ONE batch_id (uuid); a concurrent collision that slips past the
   *    pre-check hits the real UNIQUE (tenant_id, code) index and retries
   *    the WHOLE batch (bounded);
   * 4. one ISSUED ledger row per voucher, attributing the authenticated
   *    principal (actor_id = JWT sub) and the terminal when provided (S9).
   */
  async issue(
    tenantId: string,
    dto: IssueVouchersDto,
    actorUserId?: string,
  ): Promise<IssueVouchersResponseDto> {
    // Fails closed BEFORE any mutation when the actor cannot be attributed:
    // an unattributed issuance would be exactly the untraceable money
    // instrument this ledger exists to prevent (S9/S15).
    if (!actorUserId?.trim()) {
      throw new UnauthorizedException(
        'Actor user id is required to issue vouchers',
      );
    }
    for (let attempt = 0; attempt < ISSUE_MAX_BATCH_RETRIES; attempt++) {
      try {
        return await runInTenantTransaction(
          this.dataSource,
          tenantId,
          async (manager) =>
            this.issueBatch(manager, tenantId, dto, actorUserId),
        );
      } catch (error) {
        // A concurrent issuance landed the same code first: the unique
        // violation aborts the transaction, so the WHOLE batch regenerates
        // (with 25^10 candidate space a collision is a solar-eclipse event,
        // but the retry is still bounded and honest).
        if (
          this.isPerTenantCodeConflict(error) &&
          attempt < ISSUE_MAX_BATCH_RETRIES - 1
        ) {
          continue;
        }
        throw error;
      }
    }
    // Unreachable: the loop returns or throws.
    throw new Error('Voucher code generation failed after retries');
  }

  private async issueBatch(
    manager: EntityManager,
    tenantId: string,
    dto: IssueVouchersDto,
    actorUserId: string,
  ): Promise<IssueVouchersResponseDto> {
    const template = await this.findTemplateById(
      manager,
      tenantId,
      dto.template_id,
    );
    if (!template.is_active) {
      throw new BadRequestException(
        `Voucher template ${dto.template_id} is not active`,
      );
    }

    const issuedAt = new Date();
    const expiresAt = resolveTemplateExpiresAt(template, issuedAt);
    const batchId = randomUUID();
    const prefix = dto.prefix ?? '';

    const codes = await this.generateUniqueCodes(
      manager,
      tenantId,
      dto.quantity,
      prefix,
    );

    const voucherRepo = manager.getRepository(Voucher);
    const vouchers = await voucherRepo.save(
      codes.map((code) =>
        voucherRepo.create({
          tenant_id: tenantId,
          template_id: template.id,
          code,
          status: VoucherStatus.ACTIVE,
          expires_at: expiresAt,
          source: VoucherSource.BATCH,
          batch_id: batchId,
          issued_at: issuedAt,
        }),
      ),
    );

    const ledgerRepo = manager.getRepository(VoucherTransaction);
    await ledgerRepo.save(
      vouchers.map((voucher) =>
        ledgerRepo.create({
          tenant_id: tenantId,
          voucher_id: voucher.id,
          type: VoucherTransactionType.ISSUED,
          actor_type: VoucherActorType.USER,
          actor_id: actorUserId,
          terminal_id: dto.terminal_id ?? null,
        }),
      ),
    );

    const issued: IssuedVoucherDto[] = vouchers.map((voucher) => ({
      id: voucher.id,
      code: formatVoucherCode(voucher.code, prefix.length),
      expires_at: expiresAt ? expiresAt.toISOString() : null,
    }));

    return {
      batch_id: batchId,
      template_id: template.id,
      count: issued.length,
      vouchers: issued,
    };
  }

  /**
   * Generates `count` unique stored codes: prefix + 10 CSPRNG chars (D4).
   * Existing per-tenant codes are filtered OUT with one query per
   * generation wave — a pre-check that shrinks the already-negligible
   * collision probability before the real UNIQUE (tenant_id, code) index
   * has its say.
   */
  private async generateUniqueCodes(
    manager: EntityManager,
    tenantId: string,
    count: number,
    prefix: string,
  ): Promise<string[]> {
    const unique = new Set<string>();
    while (unique.size < count) {
      const missing = count - unique.size;
      const candidates = new Set<string>();
      while (candidates.size < missing) {
        candidates.add(prefix + generateVoucherCodeBody());
      }
      const rows: Array<{ code: string }> = await manager.query(
        `SELECT code FROM vouchers WHERE tenant_id = $1 AND code = ANY($2::text[])`,
        [tenantId, [...candidates]],
      );
      const taken = new Set(rows.map((row) => row.code));
      for (const candidate of candidates) {
        if (!taken.has(candidate)) {
          unique.add(candidate);
        }
      }
    }
    return [...unique];
  }

  private isPerTenantCodeConflict(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }
    const pgError = error as QueryFailedError & {
      code?: string;
      constraint?: string;
      detail?: string;
    };
    return (
      pgError.code === '23505' &&
      (pgError.constraint === 'uq_vouchers_tenant_code' ||
        (pgError.detail ?? '').includes('uq_vouchers_tenant_code'))
    );
  }

  // ------------------------------------------------------------------
  // Dashboard reads (T6: S26/S25)
  // ------------------------------------------------------------------

  /**
   * GET /vouchers (S26, the dashboard's "lista de canjes"): the tenant's
   * issued vouchers with free combination of batch_id / template_id /
   * status filters and limit/offset pagination over a stable
   * most-recent-first order (issued_at DESC, id DESC as the deterministic
   * tiebreak — one batch shares one issued_at). Same shape as the repo's
   * paginated lists (`{ data, total }`, customers.service). Every filter
   * keeps the explicit `tenant_id` scoping; the RLS binding underneath is
   * additive, never a replacement.
   */
  async listVouchers(
    tenantId: string,
    query: ListVouchersQueryDto,
  ): Promise<VoucherListResponseDto> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const qb = manager
          .getRepository(Voucher)
          .createQueryBuilder('v')
          .where('v.tenant_id = :tenantId', { tenantId });
        if (query.batch_id) {
          qb.andWhere('v.batch_id = :batchId', { batchId: query.batch_id });
        }
        if (query.template_id) {
          qb.andWhere('v.template_id = :templateId', {
            templateId: query.template_id,
          });
        }
        if (query.status) {
          qb.andWhere('v.status = :status', { status: query.status });
        }
        qb.orderBy('v.issued_at', 'DESC')
          .addOrderBy('v.id', 'DESC')
          .take(query.limit ?? 20)
          .skip(query.offset ?? 0);
        const [rows, total] = await qb.getManyAndCount();
        return {
          data: rows.map((voucher) => this.toVoucherListItem(voucher)),
          total,
        };
      },
    );
  }

  /**
   * GET /vouchers/batches (S26/D2): the dashboard's per-batch metrics —
   * ONE grouped SQL pass over the tenant's batched vouchers (issued /
   * redeemed / expired / void / reserved), joined to the template for the
   * business-facing name, ordered most-recent batch first.
   *
   * The campaign prefix is DERIVED from the stored codes (D4: a stored
   * code is `[A-Z0-9] prefix + 10 body chars`, so the prefix is the code
   * minus its last 10 chars). The batch shares one prefix exactly when
   * every code yields the same prefix substring — otherwise (mixed or no
   * prefix) the field is null: the dashboard never gets an invented
   * prefix.
   */
  async findBatchMetrics(
    tenantId: string,
    templateId?: string,
  ): Promise<VoucherBatchMetricsDto[]> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const params: unknown[] = [tenantId];
        let templateFilter = '';
        if (templateId) {
          templateFilter = 'AND v.template_id = $2';
          params.push(templateId);
        }
        const rows = asQueryRows<{
          batch_id: string;
          template_id: string;
          template_name: string;
          issued_count: number;
          redeemed_count: number;
          expired_count: number;
          void_count: number;
          reserved_count: number;
          campaign_prefix: string | null;
        }>(
          await manager.query(
            `SELECT v.batch_id,
                   v.template_id,
                   t.name AS template_name,
                   count(*)::int AS issued_count,
                   count(*) FILTER (WHERE v.status = 'REDEEMED')::int AS redeemed_count,
                   count(*) FILTER (WHERE v.status = 'EXPIRED')::int AS expired_count,
                   count(*) FILTER (WHERE v.status = 'VOID')::int AS void_count,
                   count(*) FILTER (WHERE v.status = 'RESERVED')::int AS reserved_count,
                   CASE WHEN count(DISTINCT substring(v.code FROM 1 FOR GREATEST(length(v.code) - 10, 0))) = 1
                        THEN min(substring(v.code FROM 1 FOR GREATEST(length(v.code) - 10, 0)))
                        ELSE NULL END AS campaign_prefix
              FROM vouchers v
              JOIN voucher_templates t
                ON t.tenant_id = v.tenant_id AND t.id = v.template_id
             WHERE v.tenant_id = $1 ${templateFilter}
               AND v.batch_id IS NOT NULL
             GROUP BY v.batch_id, v.template_id, t.name
             ORDER BY max(v.issued_at) DESC, v.batch_id DESC`,
            params,
          ),
        );
        return rows.map((row) => ({
          batch_id: row.batch_id,
          template_id: row.template_id,
          template_name: row.template_name,
          issued_count: row.issued_count,
          redeemed_count: row.redeemed_count,
          expired_count: row.expired_count,
          void_count: row.void_count,
          reserved_count: row.reserved_count,
          // An empty derived prefix means "no campaign prefix": report null,
          // never ''.
          campaign_prefix: row.campaign_prefix || null,
        }));
      },
    );
  }

  /**
   * GET /vouchers/:id/transactions (S9/S25): the voucher's append-only
   * ledger in chronological order (created_at ASC), each row carrying the
   * transition type, its actor (terminal/usuario), the consuming invoice
   * when it has one, and the free metadata (idempotency key, void
   * reason, ...). A voucher that is not the tenant's (RLS makes it
   * indistinguishable from an unknown id) is exactly a 404 — the same
   * message the confirm/void paths already answer, never a cross-tenant
   * existence oracle.
   */
  async findVoucherTransactions(
    tenantId: string,
    voucherId: string,
  ): Promise<VoucherTransactionDto[]> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const voucher = await manager
          .getRepository(Voucher)
          .findOne({ where: { id: voucherId, tenant_id: tenantId } });
        if (!voucher) {
          throw new NotFoundException(`Voucher with ID ${voucherId} not found`);
        }
        const rows = await manager.getRepository(VoucherTransaction).find({
          where: { tenant_id: tenantId, voucher_id: voucherId },
          order: { created_at: 'ASC' },
        });
        return rows.map((row) => ({
          id: row.id,
          type: row.type,
          actor_type: row.actor_type,
          actor_id: row.actor_id ?? null,
          terminal_id: row.terminal_id ?? null,
          invoice_id: row.invoice_id ?? null,
          metadata: row.metadata ?? null,
          created_at: new Date(row.created_at).toISOString(),
        }));
      },
    );
  }

  /** The ONE read-shape mapper of the voucher list (S26/S7). */
  private toVoucherListItem(voucher: Voucher): VoucherListItemDto {
    const isoOrNull = (value?: Date | null): string | null =>
      value ? new Date(value).toISOString() : null;
    return {
      id: voucher.id,
      // Presentation form (D4): dash-grouped, rebuilt on demand; the
      // stored normalized code never leaves the backend.
      code: formatVoucherCode(voucher.code),
      template_id: voucher.template_id,
      batch_id: voucher.batch_id ?? null,
      status: voucher.status,
      expires_at: isoOrNull(voucher.expires_at),
      issued_at: isoOrNull(voucher.issued_at),
      redeemed_at: isoOrNull(voucher.redeemed_at),
      redeemed_invoice_id: voucher.redeemed_invoice_id ?? null,
      redeemed_terminal_id: voucher.redeemed_terminal_id ?? null,
    };
  }

  // ------------------------------------------------------------------
  // Redemption (T3: S10/S14/S15/S17/S20/S21/S22, D5)
  // ------------------------------------------------------------------

  /**
   * POST /vouchers/redeem: online-authoritative validation + reservation
   * (D5 two-step redeem). ONE tenant-bound transaction does everything:
   *
   * 1. the bearer-typed code is NORMALIZED before lookup (D4: uppercase,
   *    dashes/spaces stripped) — the stored form is the only lookup key;
   * 2. an idempotent replay of the SAME idempotency_key against a live hold
   *    returns the SAME reservation result (same redemption_id, same
   *    reserved_until) — no second transition, no second ledger row;
   * 3. expiry is evaluated LAZILY at validation (S17): an ACTIVE voucher
   *    past `expires_at` transitions to EXPIRED with an EXPIRED ledger row
   *    (actor = the principal that hit validation) and is rejected with the
   *    SAME uniform message as an unknown code (S22/D8);
   * 4. an elapsed RESERVED hold (reserved_until < now) is returned to
   *    ACTIVE before the claim — a failed/abandoned sale never burns a
   *    vale (D5). There is no ledger type for the reversion itself (T1's
   *    CHECK admits ISSUED|RESERVED|REDEEMED|EXPIRED|VOID only); the new
   *    RESERVED row's metadata records `previous_hold_expired` so the
   *    revert stays auditable without a schema change;
   * 5. the claim is ONE conditional UPDATE to RESERVED with
   *    reserved_until = now + TTL (VOUCHER_REDEMPTION_HOLD_TTL_MS) that
   *    must affect EXACTLY one row — a concurrent redeem loses the row
   *    (0 rows) and is rejected with the uniform message (S14/S21);
   * 6. one RESERVED ledger row carries the actor (JWT sub) and terminal,
   *    with the idempotency key in its metadata.
   *
   * The lookup runs INSIDE the tenant-bound transaction, so a foreign
   * tenant's code is exactly an unknown code — never a cross-tenant
   * existence oracle (same uniform message, D8).
   */
  async redeem(
    tenantId: string,
    dto: RedeemVoucherDto,
    actorUserId?: string,
  ): Promise<VoucherRedemptionDescriptorDto> {
    // Fails closed BEFORE any mutation when the actor cannot be attributed:
    // an unattributed reservation would be exactly the untraceable money
    // movement this ledger exists to prevent (S9/S15).
    if (!actorUserId?.trim()) {
      throw new UnauthorizedException(
        'Actor user id is required to redeem vouchers',
      );
    }
    const normalizedCode = normalizeVoucherCode(dto.code ?? '');
    // The lazy EXPIRED transition (3) must COMMIT even though the request is
    // rejected — otherwise the rollback would resurrect a voucher that just
    // died and erase its audit row (S15/S17). The transaction returns a
    // sentinel and the uniform rejection is thrown AFTER the commit.
    const outcome = await runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const voucher = await manager
          .getRepository(Voucher)
          .findOne({ where: { tenant_id: tenantId, code: normalizedCode } });
        if (!voucher) {
          this.throwUniformCodeRejection();
        }

        // (2) Lazy expiry at validation (S17, #1179): ACTIVE or RESERVED (live
        // or elapsed hold) past expires_at transitions to EXPIRED in this same
        // request, writes ONE EXPIRED ledger row with actor + terminal,
        // commits, and throws the uniform rejection AFTER commit via sentinel.
        if (
          (voucher.status === VoucherStatus.ACTIVE ||
            voucher.status === VoucherStatus.RESERVED) &&
          voucher.expires_at &&
          voucher.expires_at.getTime() <= Date.now()
        ) {
          const expired = asQueryRows<{ id: string }>(
            await manager.query(
              `UPDATE vouchers
                  SET status = $3, reserved_at = NULL, reserved_until = NULL
                WHERE id = $1
                  AND tenant_id = $2
                  AND status IN ($4, $5)
                  AND expires_at IS NOT NULL
                  AND expires_at <= now()
               RETURNING id`,
              [
                voucher.id,
                tenantId,
                VoucherStatus.EXPIRED,
                VoucherStatus.ACTIVE,
                VoucherStatus.RESERVED,
              ],
            ),
          );
          if (expired.length === 1) {
            const ledgerRepo = manager.getRepository(VoucherTransaction);
            await ledgerRepo.save(
              ledgerRepo.create({
                tenant_id: tenantId,
                voucher_id: voucher.id,
                type: VoucherTransactionType.EXPIRED,
                actor_type: VoucherActorType.USER,
                actor_id: actorUserId,
                terminal_id: dto.terminal_id ?? null,
              }),
            );
          }
          return VOUCHER_EXPIRED_AT_VALIDATION;
        }

        // (3) Idempotent replay against a LIVE hold: the same key returns the
        // original reservation untouched.
        if (
          voucher.status === VoucherStatus.RESERVED &&
          voucher.reserved_until &&
          voucher.reserved_until.getTime() > Date.now()
        ) {
          const prior = asQueryRows<{ id: string }>(
            await manager.query(
              `SELECT id FROM voucher_transactions
            WHERE tenant_id = $1 AND voucher_id = $2 AND type = $3
              AND metadata->>'idempotency_key' = $4
            ORDER BY created_at DESC
            LIMIT 1`,
              [
                tenantId,
                voucher.id,
                VoucherTransactionType.RESERVED,
                dto.idempotency_key,
              ],
            ),
          );
          if (prior.length === 1) {
            const template = await this.findTemplateById(
              manager,
              tenantId,
              voucher.template_id,
            );
            return this.buildRedemptionDescriptor(voucher, template, {
              redemptionId: prior[0]['id'],
            });
          }
          // A LIVE hold claimed with a DIFFERENT key: no double reservation.
          this.throwUniformCodeRejection();
        }

        // (4) Elapsed hold: back to ACTIVE before the claim (D5). A live hold
        // with a different key never reaches this branch (rejected above).
        let hadElapsedHold = false;
        if (voucher.status === VoucherStatus.RESERVED) {
          const reverted = asQueryRows<{ id: string }>(
            await manager.query(
              `UPDATE vouchers
             SET status = $3, reserved_at = NULL, reserved_until = NULL
           WHERE id = $1 AND tenant_id = $2 AND status = $4 AND reserved_until <= now()
           RETURNING id`,
              [
                voucher.id,
                tenantId,
                VoucherStatus.ACTIVE,
                VoucherStatus.RESERVED,
              ],
            ),
          );
          if (reverted.length !== 1) {
            // Raced: another transaction re-reserved (or the read was stale).
            this.throwUniformCodeRejection();
          }
          // Mirror the committed revert on the in-memory row: the ACTIVE check
          // below reads local state, not the database.
          voucher.status = VoucherStatus.ACTIVE;
          voucher.reserved_at = null;
          voucher.reserved_until = null;
          hadElapsedHold = true;
        }
        // Any remaining non-ACTIVE status (REDEEMED | EXPIRED | VOID) is the
        // same uniform rejection (S14/D8).
        if (voucher.status !== VoucherStatus.ACTIVE) {
          this.throwUniformCodeRejection();
        }

        // (5) Atomic claim (S14/S21): ONE conditional UPDATE; exactly one
        // row must flip or the redemption loses.
        const now = new Date();
        const reservedUntil = new Date(
          now.getTime() + VOUCHER_REDEMPTION_HOLD_TTL_MS,
        );
        const claimed = asQueryRows<{ id: string }>(
          await manager.query(
            `UPDATE vouchers
           SET status = $3, reserved_at = $4, reserved_until = $5
         WHERE id = $1 AND tenant_id = $2 AND status = $6
           AND (expires_at IS NULL OR expires_at > now())
         RETURNING id`,
            [
              voucher.id,
              tenantId,
              VoucherStatus.RESERVED,
              now,
              reservedUntil,
              VoucherStatus.ACTIVE,
            ],
          ),
        );
        if (claimed.length !== 1) {
          // If expiry crossed `now()` between the read and the conditional
          // UPDATE, persist EXPIRED + ledger row before rejecting (#1179).
          const expired = asQueryRows<{ id: string }>(
            await manager.query(
              `UPDATE vouchers
                  SET status = $3, reserved_at = NULL, reserved_until = NULL
                WHERE id = $1
                  AND tenant_id = $2
                  AND status IN ($4, $5)
                  AND expires_at IS NOT NULL
                  AND expires_at <= now()
               RETURNING id`,
              [
                voucher.id,
                tenantId,
                VoucherStatus.EXPIRED,
                VoucherStatus.ACTIVE,
                VoucherStatus.RESERVED,
              ],
            ),
          );
          if (expired.length === 1) {
            const ledgerRepo = manager.getRepository(VoucherTransaction);
            await ledgerRepo.save(
              ledgerRepo.create({
                tenant_id: tenantId,
                voucher_id: voucher.id,
                type: VoucherTransactionType.EXPIRED,
                actor_type: VoucherActorType.USER,
                actor_id: actorUserId,
                terminal_id: dto.terminal_id ?? null,
              }),
            );
            return VOUCHER_EXPIRED_AT_VALIDATION;
          }
          // Concurrent claim won: uniform rejection.
          this.throwUniformCodeRejection();
        }

        // (6) RESERVED ledger row: actor + terminal + idempotency key (S25).
        const ledgerRepo = manager.getRepository(VoucherTransaction);
        const reservedLedger = await ledgerRepo.save(
          ledgerRepo.create({
            tenant_id: tenantId,
            voucher_id: voucher.id,
            type: VoucherTransactionType.RESERVED,
            actor_type: VoucherActorType.USER,
            actor_id: actorUserId,
            terminal_id: dto.terminal_id ?? null,
            metadata: {
              idempotency_key: dto.idempotency_key,
              ttl_seconds: Math.round(VOUCHER_REDEMPTION_HOLD_TTL_MS / 1000),
              ...(hadElapsedHold ? { previous_hold_expired: true } : {}),
            },
          }),
        );

        const template = await this.findTemplateById(
          manager,
          tenantId,
          voucher.template_id,
        );
        return this.buildRedemptionDescriptor(
          {
            ...voucher,
            status: VoucherStatus.RESERVED,
            reserved_at: now,
            reserved_until: reservedUntil,
          },
          template,
          { redemptionId: reservedLedger.id },
        );
      },
    );
    if (outcome === VOUCHER_EXPIRED_AT_VALIDATION) {
      // Thrown after the EXPIRED transition committed (S17/S22/D8).
      this.throwUniformCodeRejection();
    }
    return outcome;
  }

  /**
   * POST /vouchers/confirm (D5/D14):
   * - REDEEMED with same invoice_id → idempotent 201; different invoice → 400.
   * - VOID | EXPIRED → 400.
   * - RESERVED with live hold (`reserved_until > now`): confirms atomically;
   *   if `redemption_id` is provided it must match the latest RESERVED ledger
   *   row (prevents stealing another cashier's live hold).
   * - RESERVED with elapsed hold (`reserved_until <= now`) or ACTIVE with a
   *   prior elapsed hold not re-reserved (D14, #1180): accepted within
   *   VOUCHER_LATE_CONFIRM_GRACE_MS (24h from hold expiry) and recorded in the
   *   REDEEMED ledger row with `metadata: { late_confirm: true, previous_hold_expired: true }`.
   */
  async confirm(
    tenantId: string,
    dto: ConfirmVoucherDto,
    actorUserId?: string,
  ): Promise<VoucherRedemptionDescriptorDto> {
    if (!actorUserId?.trim()) {
      throw new UnauthorizedException(
        'Actor user id is required to confirm vouchers',
      );
    }
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const voucher = await manager
          .getRepository(Voucher)
          .findOne({ where: { id: dto.voucher_id, tenant_id: tenantId } });
        if (!voucher) {
          throw new NotFoundException(
            `Voucher with ID ${dto.voucher_id} not found`,
          );
        }
        const template = await this.findTemplateById(
          manager,
          tenantId,
          voucher.template_id,
        );

        // Idempotent success ONLY for the same invoice that consumed it.
        if (voucher.status === VoucherStatus.REDEEMED) {
          if (voucher.redeemed_invoice_id === dto.invoice_id) {
            return this.buildRedemptionDescriptor(voucher, template);
          }
          throw new BadRequestException(
            VOUCHER_CONFIRM_ALREADY_REDEEMED_MESSAGE,
          );
        }
        if (
          voucher.status !== VoucherStatus.RESERVED &&
          voucher.status !== VoucherStatus.ACTIVE
        ) {
          // VOID | EXPIRED: nothing to confirm.
          throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
        }

        const now = new Date();
        let isLateConfirm = false;

        if (voucher.status === VoucherStatus.RESERVED) {
          const hasLiveHold =
            voucher.reserved_until != null &&
            voucher.reserved_until.getTime() > now.getTime();

          if (hasLiveHold) {
            if (dto.redemption_id) {
              const latest = asQueryRows<{ id: string }>(
                await manager.query(
                  `SELECT id FROM voucher_transactions
                    WHERE tenant_id = $1 AND voucher_id = $2 AND type = $3
                    ORDER BY created_at DESC
                    LIMIT 1`,
                  [tenantId, voucher.id, VoucherTransactionType.RESERVED],
                ),
              );
              if (
                latest.length !== 1 ||
                latest[0]['id'] !== dto.redemption_id
              ) {
                throw new BadRequestException(
                  VOUCHER_CONFIRM_HOLD_CONFLICT_MESSAGE,
                );
              }
            }
            const confirmed = asQueryRows<{ id: string }>(
              await manager.query(
                `UPDATE vouchers
                    SET status = $3, redeemed_at = $4, redeemed_invoice_id = $5, redeemed_terminal_id = $6
                  WHERE id = $1 AND tenant_id = $2 AND status = $7 AND reserved_until > now()
                  RETURNING id`,
                [
                  voucher.id,
                  tenantId,
                  VoucherStatus.REDEEMED,
                  now,
                  dto.invoice_id,
                  dto.terminal_id ?? null,
                  VoucherStatus.RESERVED,
                ],
              ),
            );
            if (confirmed.length !== 1) {
              throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
            }
          } else {
            // Elapsed RESERVED hold: allow late confirm within grace window (D14).
            if (dto.redemption_id) {
              const matchingHold = asQueryRows<{ id: string }>(
                await manager.query(
                  `SELECT id FROM voucher_transactions
                    WHERE tenant_id = $1 AND voucher_id = $2 AND type = $3 AND id = $4
                    LIMIT 1`,
                  [
                    tenantId,
                    voucher.id,
                    VoucherTransactionType.RESERVED,
                    dto.redemption_id,
                  ],
                ),
              );
              if (matchingHold.length !== 1) {
                throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
              }
            }
            const graceCutoff = new Date(
              now.getTime() - VOUCHER_LATE_CONFIRM_GRACE_MS,
            );
            const confirmed = asQueryRows<{ id: string }>(
              await manager.query(
                `UPDATE vouchers
                    SET status = $3, redeemed_at = $4, redeemed_invoice_id = $5, redeemed_terminal_id = $6
                  WHERE id = $1
                    AND tenant_id = $2
                    AND status = $7
                    AND reserved_until <= now()
                    AND reserved_until > $8
                  RETURNING id`,
                [
                  voucher.id,
                  tenantId,
                  VoucherStatus.REDEEMED,
                  now,
                  dto.invoice_id,
                  dto.terminal_id ?? null,
                  VoucherStatus.RESERVED,
                  graceCutoff,
                ],
              ),
            );
            if (confirmed.length !== 1) {
              throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
            }
            isLateConfirm = true;
          }
        } else {
          // status === ACTIVE: only allow late confirm if a prior RESERVED
          // hold existed and its expiry is still within the grace window (D14).
          const priorRows = asQueryRows<{
            id: string;
            created_at: Date | string;
            metadata: Record<string, unknown> | null;
          }>(
            await manager.query(
              `SELECT id, created_at, metadata FROM voucher_transactions
                WHERE tenant_id = $1 AND voucher_id = $2 AND type = $3
                ORDER BY created_at DESC
                LIMIT 1`,
              [tenantId, voucher.id, VoucherTransactionType.RESERVED],
            ),
          );
          if (priorRows.length !== 1) {
            throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
          }
          const prior = priorRows[0];
          if (dto.redemption_id && prior['id'] !== dto.redemption_id) {
            throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
          }
          const rawTtlSeconds = prior['metadata']?.['ttl_seconds'];
          const ttlMs =
            typeof rawTtlSeconds === 'number' && rawTtlSeconds > 0
              ? rawTtlSeconds * 1000
              : VOUCHER_REDEMPTION_HOLD_TTL_MS;
          const priorHoldExpiresAtMs =
            new Date(prior['created_at']).getTime() + ttlMs;
          if (
            priorHoldExpiresAtMs <=
            now.getTime() - VOUCHER_LATE_CONFIRM_GRACE_MS
          ) {
            throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
          }

          const confirmed = asQueryRows<{ id: string }>(
            await manager.query(
              `UPDATE vouchers
                  SET status = $3, redeemed_at = $4, redeemed_invoice_id = $5, redeemed_terminal_id = $6
                WHERE id = $1 AND tenant_id = $2 AND status = $7
                RETURNING id`,
              [
                voucher.id,
                tenantId,
                VoucherStatus.REDEEMED,
                now,
                dto.invoice_id,
                dto.terminal_id ?? null,
                VoucherStatus.ACTIVE,
              ],
            ),
          );
          if (confirmed.length !== 1) {
            throw new BadRequestException(VOUCHER_CONFIRM_INACTIVE_MESSAGE);
          }
          isLateConfirm = true;
        }

        const ledgerRepo = manager.getRepository(VoucherTransaction);
        await ledgerRepo.save(
          ledgerRepo.create({
            tenant_id: tenantId,
            voucher_id: voucher.id,
            type: VoucherTransactionType.REDEEMED,
            actor_type: VoucherActorType.USER,
            actor_id: actorUserId,
            terminal_id: dto.terminal_id ?? null,
            invoice_id: dto.invoice_id,
            metadata: isLateConfirm
              ? {
                  late_confirm: true,
                  previous_hold_expired: true,
                  ...(dto.redemption_id
                    ? { redemption_id: dto.redemption_id }
                    : {}),
                }
              : null,
          }),
        );

        return this.buildRedemptionDescriptor(
          {
            ...voucher,
            status: VoucherStatus.REDEEMED,
            redeemed_at: now,
            redeemed_invoice_id: dto.invoice_id,
            redeemed_terminal_id: dto.terminal_id ?? null,
          },
          template,
        );
      },
    );
  }

  /**
   * POST /vouchers/void/:id (OWNER/MANAGER, T3/S25): ACTIVE or RESERVED →
   * VOID with one conditional UPDATE and a VOID ledger row carrying the
   * actor and the optional reason. A REDEEMED voucher is money already
   * spent on an invoice — it can only be reversed through the fiscal
   * document, never silently voided here.
   */
  async voidVoucher(
    tenantId: string,
    voucherId: string,
    dto: VoidVoucherDto,
    actorUserId?: string,
  ): Promise<VoucherRedemptionDescriptorDto> {
    if (!actorUserId?.trim()) {
      throw new UnauthorizedException(
        'Actor user id is required to void vouchers',
      );
    }
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const voucher = await manager
          .getRepository(Voucher)
          .findOne({ where: { id: voucherId, tenant_id: tenantId } });
        if (!voucher) {
          throw new NotFoundException(`Voucher with ID ${voucherId} not found`);
        }
        const template = await this.findTemplateById(
          manager,
          tenantId,
          voucher.template_id,
        );
        if (
          voucher.status !== VoucherStatus.ACTIVE &&
          voucher.status !== VoucherStatus.RESERVED
        ) {
          throw new BadRequestException(VOUCHER_VOID_NOT_VOIDABLE_MESSAGE);
        }

        const voided = asQueryRows<{ id: string }>(
          await manager.query(
            `UPDATE vouchers SET status = $3
          WHERE id = $1 AND tenant_id = $2 AND status IN ($4, $5)
          RETURNING id`,
            [
              voucher.id,
              tenantId,
              VoucherStatus.VOID,
              VoucherStatus.ACTIVE,
              VoucherStatus.RESERVED,
            ],
          ),
        );
        if (voided.length !== 1) {
          throw new BadRequestException(VOUCHER_VOID_NOT_VOIDABLE_MESSAGE);
        }

        const ledgerRepo = manager.getRepository(VoucherTransaction);
        await ledgerRepo.save(
          ledgerRepo.create({
            tenant_id: tenantId,
            voucher_id: voucher.id,
            type: VoucherTransactionType.VOID,
            actor_type: VoucherActorType.USER,
            actor_id: actorUserId,
            metadata: dto.reason ? { reason: dto.reason } : null,
          }),
        );

        return this.buildRedemptionDescriptor(
          { ...voucher, status: VoucherStatus.VOID },
          template,
        );
      },
    );
  }

  /** The ONE uniform redeem rejection (D8): same message, same status. */
  private throwUniformCodeRejection(): never {
    throw new BadRequestException(VOUCHER_CODE_INVALID_MESSAGE);
  }

  /**
   * Builds the application descriptor (S10/S20) the POS applies through the
   * promotions discount path. The code is the dash-grouped presentation
   * form rebuilt on demand (D4); the stored code never leaves the backend.
   * The presentation groups chunks of 4 of the WHOLE stored code — at
   * redeem time the campaign-prefix boundary of the issuing batch is not
   * recoverable from the code alone, and normalization always round-trips.
   */
  private buildRedemptionDescriptor(
    voucher: Voucher,
    template: VoucherTemplate,
    options: { redemptionId?: string } = {},
  ): VoucherRedemptionDescriptorDto {
    const isoOrNull = (value?: Date | null): string | null =>
      value ? new Date(value).toISOString() : null;
    const descriptor: VoucherRedemptionDescriptorDto = {
      voucher_id: voucher.id,
      code: formatVoucherCode(voucher.code),
      status: voucher.status,
      value_type: template.value_type,
      value: template.value,
      min_purchase: template.min_purchase ?? null,
      product_scope: template.product_scope ?? null,
      category_scope: template.category_scope ?? null,
      expires_at: isoOrNull(voucher.expires_at),
      reserved_until: isoOrNull(voucher.reserved_until),
    };
    if (options.redemptionId) {
      descriptor.redemption_id = options.redemptionId;
    }
    if (voucher.status === VoucherStatus.REDEEMED) {
      descriptor.redeemed_at = isoOrNull(voucher.redeemed_at);
      descriptor.redeemed_invoice_id = voucher.redeemed_invoice_id ?? null;
      descriptor.redeemed_terminal_id = voucher.redeemed_terminal_id ?? null;
    }
    return descriptor;
  }

  // ------------------------------------------------------------------
  // Shared helpers
  // ------------------------------------------------------------------

  /**
   * Manager-based read used inside an already-bound transaction. The `where`
   * keeps the explicit `tenant_id` filter: binding is additive, it never
   * replaces the per-query tenant scoping — a foreign tenant's id (or an
   * unknown one) is exactly a 404 with no partial data.
   */
  private async findTemplateById(
    manager: EntityManager,
    tenantId: string,
    id: string,
  ): Promise<VoucherTemplate> {
    const template = await manager
      .getRepository(VoucherTemplate)
      .findOne({ where: { id, tenant_id: tenantId } });
    if (!template) {
      throw new NotFoundException(`Voucher template with ID ${id} not found`);
    }
    return template;
  }

  /** value > 0 always; percentages additionally capped at 100 (S6/D1). */
  private assertTemplateValueRules(
    valueType: VoucherValueType,
    value: number,
  ): void {
    if (!(value > 0)) {
      throw new BadRequestException('value must be greater than 0');
    }
    if (valueType === VoucherValueType.PERCENTAGE_DISCOUNT && value > 100) {
      throw new BadRequestException(
        'A PERCENTAGE_DISCOUNT template cannot exceed 100',
      );
    }
  }

  /**
   * A template without ANY expiry would mint instruments that never die —
   * it must define an absolute `valid_until` OR `validity_days > 0` (or
   * both).
   */
  private assertTemplateValidityPolicy(
    validUntil: string | Date | null | undefined,
    validityDays: number | null | undefined,
  ): void {
    const hasAbsolute = validUntil !== null && validUntil !== undefined;
    const hasRelative = validityDays != null && validityDays > 0;
    if (!hasAbsolute && !hasRelative) {
      throw new BadRequestException(
        'A voucher template must define a validity policy: valid_until or validity_days (or both)',
      );
    }
  }
}

/**
 * Resolves `expires_at` AT ISSUANCE (S8) from the template policy:
 * `valid_until`, or `issued_at + validity_days`, or the EARLIER of the two
 * when both are defined. Returned as null only for a template with no
 * policy at all — which `assertTemplateValidityPolicy` already rejects.
 */
export function resolveTemplateExpiresAt(
  template: Pick<VoucherTemplate, 'valid_until' | 'validity_days'>,
  issuedAt: Date,
): Date | null {
  let expiresAt: Date | null =
    template.valid_until === null || template.valid_until === undefined
      ? null
      : new Date(template.valid_until);
  if (template.validity_days != null && template.validity_days > 0) {
    const relative = new Date(
      issuedAt.getTime() + template.validity_days * MS_PER_DAY,
    );
    if (expiresAt === null || relative < expiresAt) {
      expiresAt = relative;
    }
  }
  return expiresAt;
}
