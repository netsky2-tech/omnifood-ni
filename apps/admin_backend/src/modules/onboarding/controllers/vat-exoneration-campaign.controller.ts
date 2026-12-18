import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request } from 'express';
import { VatExonerationCampaignService } from '../services/vat-exoneration-campaign.service';
import {
  CreateVatExonerationCampaignDto,
  UpdateVatExonerationCampaignDto,
} from '../dto/vat-exoneration-campaign.dto';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import { PermissionsGuard } from '../../identity/guards/permissions.guard';
import { Roles } from '../../../core/decorators/roles.decorator';
import { RequirePermissions } from '../../identity/decorators/permissions.decorator';
import { AppPermission } from '../../identity/security/permissions.enum';
import { UserRole } from '../../identity/entities/user.entity';

interface RequestWithUser extends Request {
  user?: {
    sub?: string;
    role?: string;
    tenant_id?: string;
    tenantId?: string;
  };
}

@Controller('onboarding/fiscal-exoneration-campaigns')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@UseInterceptors(TenantInterceptor)
export class VatExonerationCampaignController {
  constructor(
    private readonly campaignService: VatExonerationCampaignService,
  ) {}

  private requireTenant(tenantId?: string): string {
    if (!tenantId?.trim()) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return tenantId.trim();
  }

  private requireUser(req: RequestWithUser): string {
    const userId = req.user?.sub?.trim();
    if (!userId) {
      throw new UnauthorizedException('Authenticated user is required');
    }
    return userId;
  }

  @Get()
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  async list(@GetTenantId() tenantId?: string) {
    return this.campaignService.list(this.requireTenant(tenantId));
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_FISCAL_CONFIGURE)
  async create(
    @Body() dto: CreateVatExonerationCampaignDto,
    @Req() req: RequestWithUser,
    @GetTenantId() tenantId?: string,
  ) {
    return this.campaignService.create(
      this.requireTenant(tenantId),
      this.requireUser(req),
      dto,
    );
  }

  @Patch(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_FISCAL_CONFIGURE)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVatExonerationCampaignDto,
    @GetTenantId() tenantId?: string,
  ) {
    return this.campaignService.update(this.requireTenant(tenantId), id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_FISCAL_CONFIGURE)
  async deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @GetTenantId() tenantId?: string,
  ) {
    return this.campaignService.deactivate(this.requireTenant(tenantId), id);
  }
}
