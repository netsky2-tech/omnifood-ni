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
import { PromotionsService } from '../services/promotions.service';
import { CreatePromotionDto } from '../dto/create-promotion.dto';
import { UpdatePromotionDto } from '../dto/update-promotion.dto';
import {
  ValidatePromotionCodeDto,
  ValidatePromotionCodeResponseDto,
} from '../dto/validate-promotion-code.dto';
import {
  PromotionUsageQueryDto,
  PromotionUsageReportDto,
} from '../dto/promotion-usage.dto';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import { Roles } from '../../../core/decorators/roles.decorator';
import { UserRole } from '../../identity/entities/user.entity';
import { CurrentUser } from '../../../core/decorators/current-user.decorator';
import { CapabilitiesGuard } from '../../entitlements/guards/capabilities.guard';
import { RequireCapability } from '../../entitlements/decorators/require-capability.decorator';

@Controller('promotions')
@UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
@UseInterceptors(TenantInterceptor)
// ENT-03 (issue #984): promotions is a transversal premium capability
// (catalog §3/§4) — every verb of this controller is gated. The B2B
// `promotions.convenio` requirement is enforced in the service, not here.
@RequireCapability('promotions')
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  private requireTenant(tenantId?: string): string {
    if (!tenantId) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return tenantId;
  }

  @Get()
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER, UserRole.WAITER)
  async findAll(@GetTenantId() tenantId?: string) {
    return this.promotionsService.findAll(this.requireTenant(tenantId));
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER, UserRole.WAITER)
  async findOne(@Param('id') id: string, @GetTenantId() tenantId?: string) {
    return this.promotionsService.findOne(this.requireTenant(tenantId), id);
  }

  // Issue #1136 (S10, T4): the per-promotion usage report (canjes por
  // período, ventas que usaron el convenio, consumo vs cupo). Read-only —
  // the SAME read roles as `findOne` above — and the same `:id/<action>`
  // route convention as `renew-window`. The service owns the tenant-scoped
  // lookup (foreign tenant id = 404, no partial data) inside the same
  // tenant-bound transaction shape as every other read.
  @Get(':id/usage')
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER, UserRole.WAITER)
  async usage(
    @Param('id') id: string,
    @Query() query: PromotionUsageQueryDto,
    @GetTenantId() tenantId?: string,
  ): Promise<PromotionUsageReportDto> {
    return this.promotionsService.getUsageReport(
      this.requireTenant(tenantId),
      id,
      query,
    );
  }

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.OWNER, UserRole.MANAGER, UserRole.CASHIER, UserRole.WAITER)
  async validate(
    @Body() dto: ValidatePromotionCodeDto,
    @GetTenantId() tenantId?: string,
    @CurrentUser('sub') actorUserId?: string,
  ): Promise<ValidatePromotionCodeResponseDto> {
    return this.promotionsService.validateCode(
      this.requireTenant(tenantId),
      dto,
      actorUserId,
    );
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async create(
    @Body() dto: CreatePromotionDto,
    @GetTenantId() tenantId?: string,
  ) {
    return this.promotionsService.create(this.requireTenant(tenantId), dto);
  }

  @Patch(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePromotionDto,
    @GetTenantId() tenantId?: string,
  ) {
    return this.promotionsService.update(this.requireTenant(tenantId), id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async remove(@Param('id') id: string, @GetTenantId() tenantId?: string) {
    await this.promotionsService.remove(this.requireTenant(tenantId), id);
    return { success: true };
  }

  // Issue #1136 (S2/S8, T3): auditable renewal of the usage cap — the same
  // write permission and tenant context as the update route above, and the
  // repo's `:id/<action>` POST convention (cash-shift close, recipe publish).
  // The actor travels in the JWT (`sub`) so the audit row is attributed.
  @Post(':id/renew-window')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async renewWindow(
    @Param('id') id: string,
    @GetTenantId() tenantId?: string,
    @CurrentUser('sub') actorUserId?: string,
  ) {
    return this.promotionsService.renewWindow(
      this.requireTenant(tenantId),
      id,
      actorUserId,
    );
  }
}
