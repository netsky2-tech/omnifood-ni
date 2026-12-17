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
import { formatVoucherCode, generateVoucherCodeBody } from './voucher-codes';

/** Bounded whole-batch retries against the per-tenant UNIQUE code conflict. */
const ISSUE_MAX_BATCH_RETRIES = 5;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
