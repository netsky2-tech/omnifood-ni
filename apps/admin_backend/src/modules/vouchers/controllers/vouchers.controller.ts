import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { VouchersService } from '../services/vouchers.service';
import {
  CreateVoucherTemplateDto,
  UpdateVoucherTemplateDto,
} from '../dto/create-voucher-template.dto';
import {
  IssueVouchersDto,
  IssueVouchersResponseDto,
} from '../dto/issue-vouchers.dto';
import {
  ConfirmVoucherDto,
  RedeemVoucherDto,
  VoidVoucherDto,
  VoucherRedemptionDescriptorDto,
} from '../dto/redeem-voucher.dto';
import {
  ListVouchersQueryDto,
  VoucherBatchesQueryDto,
  VoucherBatchMetricsDto,
  VoucherListResponseDto,
  VoucherTransactionDto,
} from '../dto/list-vouchers.dto';
import {
  TENANT_VOUCHER_REDEEM_THROTTLER_NAME,
  VOUCHER_REDEEM_PER_TENANT_LIMIT,
  VOUCHER_REDEEM_TTL_MS,
} from '../security/redeem-throttle.config';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import { Roles } from '../../../core/decorators/roles.decorator';
import { UserRole } from '../../identity/entities/user.entity';
import { CurrentUser } from '../../../core/decorators/current-user.decorator';
import { CapabilitiesGuard } from '../../entitlements/guards/capabilities.guard';
import { RequireCapability } from '../../entitlements/decorators/require-capability.decorator';

/**
 * Issue #924 (T2, D7): the voucher engine HTTP surface.
 *
 * Guard stack copied from PromotionsController (D7): AuthGuard + RolesGuard
 * + CapabilitiesGuard, the TenantInterceptor providing the tenant context,
 * and the SAME transversal `promotions` capability — vouchers are issued by
 * the businesses that already pay for the promotions engine, no new
 * entitlement axis. Writes are OWNER/MANAGER; reads also open to CASHIER.
 *
 * T2 routes: template CRUD (S6/S26) + batch issuance (S8/S19). T3 routes:
 * redeem / confirm / void — the online-authoritative redemption cycle
 * (S10/S14/S20) with the D5 two-step RESERVED hold and the named
 * tenant-scoped throttler on redeem (S16/D8).
 */
@Controller('vouchers')
@UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
@UseInterceptors(TenantInterceptor)
@RequireCapability('promotions')
export class VouchersController {
  constructor(private readonly vouchersService: VouchersService) {}

  private requireTenant(tenantId?: string): string {
    if (!tenantId) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return tenantId;
  }

  // ------------------------------------------------------------------
  // Dashboard reads (T6: S26/S25) — no writes, RLS-bound queries.
  // ------------------------------------------------------------------

  /**
   * GET /vouchers (S26): the "lista de canjes" — issued vouchers with
   * batch/template/status filters and limit/offset pagination. Reads are
   * OWNER/MANAGER/CASHIER (D7); the query runs inside the tenant-bound
   * transaction, so RLS is the last line of defence.
   */
  @Get()
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  async listVouchers(
    @Query() query: ListVouchersQueryDto,
    @GetTenantId() tenantId?: string,
  ): Promise<VoucherListResponseDto> {
    return this.vouchersService.listVouchers(
      this.requireTenant(tenantId),
      query,
    );
  }

  /**
   * GET /vouchers/batches (S26/D2): per-batch metrics (emitidos/canjeados/
   * vencidos/anulados/reservados) with the derivable campaign prefix.
   * Declared BEFORE any `:id` route could shadow it.
   */
  @Get('batches')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  async findBatchMetrics(
    @Query() query: VoucherBatchesQueryDto,
    @GetTenantId() tenantId?: string,
  ): Promise<VoucherBatchMetricsDto[]> {
    return this.vouchersService.findBatchMetrics(
      this.requireTenant(tenantId),
      query.template_id,
    );
  }

  /**
   * GET /vouchers/:id/transactions (S25): the voucher's ledger rows in
   * chronological order. A voucher that is not the tenant's (or unknown)
   * is exactly a 404 under RLS.
   */
  @Get(':id/transactions')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  async findVoucherTransactions(
    @Param('id') id: string,
    @GetTenantId() tenantId?: string,
  ): Promise<VoucherTransactionDto[]> {
    return this.vouchersService.findVoucherTransactions(
      this.requireTenant(tenantId),
      id,
    );
  }

  // ------------------------------------------------------------------
  // Templates (S6)
  // ------------------------------------------------------------------

  @Post('templates')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async createTemplate(
    @Body() dto: CreateVoucherTemplateDto,
    @GetTenantId() tenantId?: string,
  ) {
    return this.vouchersService.createTemplate(
      this.requireTenant(tenantId),
      dto,
    );
  }

  @Get('templates')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  async findAllTemplates(@GetTenantId() tenantId?: string) {
    return this.vouchersService.findAllTemplates(this.requireTenant(tenantId));
  }

  @Get('templates/:id')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  async findOneTemplate(
    @Param('id') id: string,
    @GetTenantId() tenantId?: string,
  ) {
    return this.vouchersService.findOneTemplate(
      this.requireTenant(tenantId),
      id,
    );
  }

  @Patch('templates/:id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async updateTemplate(
    @Param('id') id: string,
    @Body() dto: UpdateVoucherTemplateDto,
    @GetTenantId() tenantId?: string,
  ) {
    return this.vouchersService.updateTemplate(
      this.requireTenant(tenantId),
      id,
      dto,
    );
  }

  // DELETE is a DEACTIVATION (is_active = false): vouchers never lose their
  // template and the ledger never loses its trail.
  @Delete('templates/:id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async deactivateTemplate(
    @Param('id') id: string,
    @GetTenantId() tenantId?: string,
  ) {
    await this.vouchersService.deactivateTemplate(
      this.requireTenant(tenantId),
      id,
    );
    return { success: true };
  }

  // ------------------------------------------------------------------
  // Redemption (T3: S10/S14/S15/S16/S17/S20/S21/S22/S25)
  // ------------------------------------------------------------------

  /**
   * POST /vouchers/redeem (S10/D5): validates and RESERVES the voucher,
   * returning the descriptor the POS applies through the promotions path.
   * Rate-limited per tenant with the named `tenant-voucher-redeem`
   * throttler (S16/D8) — the code-validation surface is exactly where code
   * guessing pays. CASHIER can redeem (it is the checkout operation of the
   * POS, S27); the guard stack and capability stay T2's (D7).
   */
  @Post('redeem')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_VOUCHER_REDEEM_THROTTLER_NAME]: {
      limit: VOUCHER_REDEEM_PER_TENANT_LIMIT,
      ttl: VOUCHER_REDEEM_TTL_MS,
    },
  })
  async redeem(
    @Body() dto: RedeemVoucherDto,
    @GetTenantId() tenantId?: string,
    @CurrentUser('sub') actorUserId?: string,
  ): Promise<VoucherRedemptionDescriptorDto> {
    // The actor travels in the JWT (`sub`) so every RESERVED ledger row is
    // attributed (S9/S15); the terminal travels in the body.
    return this.vouchersService.redeem(
      this.requireTenant(tenantId),
      dto,
      actorUserId,
    );
  }

  /**
   * POST /vouchers/confirm (D5): RESERVED → REDEEMED once the invoice
   * commits. Same checkout-facing roles as redeem (the POS terminal that
   * holds the reservation confirms it).
   */
  @Post('confirm')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER)
  async confirm(
    @Body() dto: ConfirmVoucherDto,
    @GetTenantId() tenantId?: string,
    @CurrentUser('sub') actorUserId?: string,
  ): Promise<VoucherRedemptionDescriptorDto> {
    return this.vouchersService.confirm(
      this.requireTenant(tenantId),
      dto,
      actorUserId,
    );
  }

  /**
   * POST /vouchers/void/:id: ACTIVE or RESERVED → VOID (T3/S25).
   * OWNER/MANAGER only — voiding a money instrument is an operator
   * decision, never a cashier one.
   */
  @Post('void/:id')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async voidVoucher(
    @Param('id') id: string,
    @Body() dto: VoidVoucherDto,
    @GetTenantId() tenantId?: string,
    @CurrentUser('sub') actorUserId?: string,
  ): Promise<VoucherRedemptionDescriptorDto> {
    return this.vouchersService.voidVoucher(
      this.requireTenant(tenantId),
      id,
      dto,
      actorUserId,
    );
  }

  // ------------------------------------------------------------------
  // Batch issuance (S8/S19)
  // ------------------------------------------------------------------

  @Post('issue')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async issue(
    @Body() dto: IssueVouchersDto,
    @GetTenantId() tenantId?: string,
    @CurrentUser('sub') actorUserId?: string,
  ): Promise<IssueVouchersResponseDto> {
    // The actor travels in the JWT (`sub`) so every ISSUED ledger row is
    // attributed (S9/S15); the terminal (when provided) travels in the body.
    return this.vouchersService.issue(
      this.requireTenant(tenantId),
      dto,
      actorUserId,
    );
  }
}
