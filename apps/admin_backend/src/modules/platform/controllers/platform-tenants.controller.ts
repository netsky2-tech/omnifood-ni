import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../decorators/current-platform-admin.decorator';
import {
  ChangePlatformSubscriptionDto,
  CheckSlugAvailabilityQueryDto,
  CreatePlatformTenantDto,
  GeneratePlatformLinkingCodeDto,
  GrantPlatformOverrideDto,
  ListEntitlementHistoryQueryDto,
  ListPlatformTenantsQueryDto,
  PreviewPlanDto,
  PreviewSubscriptionChangeDto,
  RevokePlatformOverrideDto,
  UpdatePlatformLicenseStatusDto,
  UpdatePlatformTenantStatusDto,
  UpsertPlatformTerminalCustodyDto,
} from '../dto/platform-tenants.dto';
import { PlatformAuthGuard } from '../guards/platform-auth.guard';
import type { PlatformAdminPrincipal } from '../security/platform-jwt-token.types';
import { PlatformTenantsService } from '../services/platform-tenants.service';

@Controller('platform')
@UseGuards(PlatformAuthGuard)
export class PlatformTenantsController {
  constructor(
    private readonly platformTenantsService: PlatformTenantsService,
  ) {}

  @Get('catalog')
  getCatalog() {
    return this.platformTenantsService.getCatalog();
  }

  @Post('tenants/preview')
  @HttpCode(HttpStatus.OK)
  previewPlan(@Body() dto: PreviewPlanDto) {
    return this.platformTenantsService.previewPlan(dto);
  }

  @Post('tenants')
  @HttpCode(HttpStatus.CREATED)
  createTenant(
    @Body() dto: CreatePlatformTenantDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.createTenant(dto, admin.email);
  }

  @Get('tenants')
  listTenants(@Query() query: ListPlatformTenantsQueryDto) {
    return this.platformTenantsService.listTenants(query);
  }

  @Get('tenants/slug-availability')
  checkSlugAvailability(@Query() query: CheckSlugAvailabilityQueryDto) {
    return this.platformTenantsService.checkSlugAvailability(query.slug);
  }

  @Get('tenants/:tenantId')
  getTenantDetail(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    return this.platformTenantsService.getTenantDetail(tenantId);
  }

  @Patch('tenants/:tenantId/status')
  @HttpCode(HttpStatus.OK)
  updateTenantStatus(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: UpdatePlatformTenantStatusDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.updateTenantStatus(
      tenantId,
      dto,
      admin.email,
    );
  }

  @Post('tenants/:tenantId/subscription/preview')
  @HttpCode(HttpStatus.OK)
  previewSubscriptionChange(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: PreviewSubscriptionChangeDto,
  ) {
    return this.platformTenantsService.previewSubscriptionChange(tenantId, dto);
  }

  @Post('tenants/:tenantId/subscription')
  @HttpCode(HttpStatus.OK)
  changeSubscription(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: ChangePlatformSubscriptionDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.changeSubscription(
      tenantId,
      dto,
      admin.email,
    );
  }

  @Post('tenants/:tenantId/overrides')
  @HttpCode(HttpStatus.CREATED)
  grantOverride(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: GrantPlatformOverrideDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.grantOverride(
      tenantId,
      dto,
      admin.email,
    );
  }

  @Post('tenants/:tenantId/overrides/:overrideId/revoke')
  @HttpCode(HttpStatus.OK)
  revokeOverride(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('overrideId', ParseUUIDPipe) overrideId: string,
    @Body() dto: RevokePlatformOverrideDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.revokeOverride(
      tenantId,
      overrideId,
      dto,
      admin.email,
    );
  }

  @Get('tenants/:tenantId/entitlement-history')
  listEntitlementHistory(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: ListEntitlementHistoryQueryDto,
  ) {
    return this.platformTenantsService.listEntitlementHistory(tenantId, query);
  }

  @Post('tenants/:tenantId/license')
  @HttpCode(HttpStatus.OK)
  updateTenantLicense(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: UpdatePlatformLicenseStatusDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.updateTenantLicense(
      tenantId,
      dto,
      admin.email,
    );
  }

  @Get('tenants/:tenantId/license/history')
  listTenantLicenseHistory(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    return this.platformTenantsService.listTenantLicenseHistory(tenantId);
  }

  @Get('tenants/:tenantId/terminals')
  listTenantTerminals(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    return this.platformTenantsService.listTenantTerminals(tenantId);
  }

  @Put('tenants/:tenantId/terminals/:terminalId/custody')
  @HttpCode(HttpStatus.OK)
  upsertTenantTerminalCustody(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('terminalId') terminalId: string,
    @Body() dto: UpsertPlatformTerminalCustodyDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.upsertTenantTerminalCustody(
      tenantId,
      terminalId,
      dto,
      admin.email,
    );
  }

  @Post('tenants/:tenantId/linking-codes')
  @HttpCode(HttpStatus.CREATED)
  generateTenantLinkingCode(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: GeneratePlatformLinkingCodeDto,
    @CurrentPlatformAdmin() admin: PlatformAdminPrincipal,
  ) {
    return this.platformTenantsService.generateTenantLinkingCode(
      tenantId,
      dto,
      admin.email,
    );
  }

  @Get('tenants/:tenantId/linking-codes')
  listTenantLinkingCodes(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    return this.platformTenantsService.listTenantLinkingCodes(tenantId);
  }
}
