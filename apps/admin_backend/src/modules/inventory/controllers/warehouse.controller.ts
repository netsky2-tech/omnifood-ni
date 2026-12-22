import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '../../../core/decorators/current-user.decorator';
import { Roles } from '../../../core/decorators/roles.decorator';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { RequireCapability } from '../../entitlements/decorators/require-capability.decorator';
import { CapabilitiesGuard } from '../../entitlements/guards/capabilities.guard';
import { UserRole } from '../../identity/entities/user.entity';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import {
  CreateWarehouseDto,
  CreateWarehouseTransferDto,
  ListWarehouseBalancesQueryDto,
  ListWarehousesQueryDto,
  ListWarehouseTransfersQueryDto,
  UpdateWarehouseDto,
} from '../dto/warehouse.dto';
import { WarehouseService } from '../services/warehouse.service';

@Controller('inventory/warehouses')
@UseInterceptors(TenantInterceptor)
@UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
@Roles(UserRole.OWNER, UserRole.MANAGER)
@RequireCapability('inventory.retail')
export class WarehouseController {
  constructor(private readonly warehouseService: WarehouseService) {}

  private requireTenant(tenantId?: string): string {
    if (!tenantId?.trim()) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return tenantId.trim();
  }

  @Get()
  async listWarehouses(
    @GetTenantId() tenantId: string | undefined,
    @Query() query: ListWarehousesQueryDto,
  ) {
    return this.warehouseService.listWarehouses(
      this.requireTenant(tenantId),
      query.includeInactive ?? false,
    );
  }

  @Post()
  async createWarehouse(
    @GetTenantId() tenantId: string | undefined,
    @Body() dto: CreateWarehouseDto,
  ) {
    return this.warehouseService.createWarehouse(
      this.requireTenant(tenantId),
      dto,
    );
  }

  @Put(':id')
  async updateWarehouse(
    @GetTenantId() tenantId: string | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return this.warehouseService.updateWarehouse(
      this.requireTenant(tenantId),
      id,
      dto,
    );
  }

  @Get('balances')
  async listBalances(
    @GetTenantId() tenantId: string | undefined,
    @Query() query: ListWarehouseBalancesQueryDto,
  ) {
    return this.warehouseService.listBalances(
      this.requireTenant(tenantId),
      query.warehouseId,
    );
  }

  @Get('transfers')
  async listTransfers(
    @GetTenantId() tenantId: string | undefined,
    @Query() query: ListWarehouseTransfersQueryDto,
  ) {
    return this.warehouseService.listTransfers(
      this.requireTenant(tenantId),
      query,
    );
  }

  @Post('transfers')
  async transferStock(
    @GetTenantId() tenantId: string | undefined,
    @Body() dto: CreateWarehouseTransferDto,
    @CurrentUser() user?: CurrentUserPayload,
  ) {
    const actorLabel = user?.email?.trim() || user?.sub?.trim() || 'WEB_ADMIN';
    return this.warehouseService.transferStock(
      this.requireTenant(tenantId),
      dto,
      actorLabel,
    );
  }
}
