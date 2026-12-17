import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { VouchersService } from '../services/vouchers.service';
import {
  CreateVoucherTemplateDto,
  UpdateVoucherTemplateDto,
} from '../dto/create-voucher-template.dto';
import {
  IssueVouchersDto,
  IssueVouchersResponseDto,
} from '../dto/issue-vouchers.dto';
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
 * T2 routes: template CRUD (S6/S26) + batch issuance (S8/S19). The redeem /
 * confirm / void paths are T3 and do not exist here yet.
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
