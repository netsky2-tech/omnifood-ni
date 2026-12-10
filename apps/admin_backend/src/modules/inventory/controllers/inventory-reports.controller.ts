import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  StreamableFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { InventoryReportsService } from '../services/inventory-reports.service';
import { InventoryValuationService } from '../inventory-valuation.service';
import { TheoreticalCostService } from '../services/theoretical-cost.service';
import {
  ApplyValuationWritedownDto,
  SetMarketPriceDto,
} from '../dto/valuation.dto';
import {
  CountSessionPrintableService,
  type CountSessionSummaryItem,
} from '../services/count-session-printable.service';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import { Roles } from '../../../core/decorators/roles.decorator';
import { UserRole } from '../../identity/entities/user.entity';
import { MovementType } from '../entities/inventory-movement.entity';
import {
  CogsReportDto,
  InventoryAlertsSummaryDto,
  InventoryValuationReportDto,
  KardexReportDto,
  LotExpirationAlertsReportDto,
  ShrinkageSummaryReportDto,
} from '../dto/inventory-reports.dto';
import { CapabilitiesGuard } from '../../entitlements/guards/capabilities.guard';
import { RequireCapability } from '../../entitlements/decorators/require-capability.decorator';

@Controller('inventory/reports')
@UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
@UseInterceptors(TenantInterceptor)
export class InventoryReportsController {
  constructor(
    private readonly reportsService: InventoryReportsService,
    private readonly countSessionPrintableService: CountSessionPrintableService,
    private readonly valuationService: InventoryValuationService,
    private readonly theoreticalCostService: TheoreticalCostService,
  ) {}

  @Get('valuation')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): valuation and COGS are `reports.margins`
  // (catalog §3, decisión #2: kardex valorizado va con reports.margins).
  @RequireCapability('reports.margins')
  async getValuationReport(
    @GetTenantId() tenantId: string,
  ): Promise<InventoryValuationReportDto> {
    return this.reportsService.getValuationReport(tenantId);
  }

  /**
   * R8 (H8): the cost/margin surface per dish the theoretical-cost calculator
   * never had. `GET dish-margins` prices every COMPOUND/PREPARED product with
   * an active published recipe; `GET theoretical-cost?productId=` prices one.
   */
  @Get('dish-margins')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): dish cost is a RECIPE feature → `inventory.cooking`,
  // not `reports.margins` — claiming it in two keys was a double-gating hole
  // (catalog v1.1, H3).
  @RequireCapability('inventory.cooking')
  async getDishMargins(
    @GetTenantId() tenantId: string,
    // R28 / M5: the period of the SECOND figure (what the dishes actually
    // cost when they were sold). Without it the surface would compare the
    // recipe of today with the sales of all time.
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<unknown> {
    return this.theoreticalCostService.listDishMargins(tenantId, { from, to });
  }

  @Get('theoretical-cost')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): recipe pricing → `inventory.cooking` (catalog v1.1, H3).
  @RequireCapability('inventory.cooking')
  async getTheoreticalCost(
    @GetTenantId() tenantId: string,
    @Query('productId') productId: string,
  ): Promise<unknown> {
    return this.theoreticalCostService.getProductTheoreticalCost(
      tenantId,
      productId,
    );
  }

  /**
   * R12 (S11): the live entry point the lower-of-cost-or-market capability
   * never had. `setMarketPrice` and `applyLowerOfCostWritedown` were
   * implemented and tested, with no route invoking them, so R-01 (Ley 822
   * art. 44) was not actually delivered by the system.
   */
  @Post('valuation/market-price')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): the market-price write is part of the valuation
  // function → `reports.margins`.
  @RequireCapability('reports.margins')
  async setMarketPrice(
    @GetTenantId() tenantId: string,
    @Body() dto: SetMarketPriceDto,
  ): Promise<unknown> {
    return this.valuationService.setMarketPrice({
      tenantId,
      insumoId: dto.insumoId,
      marketPriceNio: dto.marketPriceNio,
      effectiveDate: dto.effectiveDate,
      sourceNote: dto.sourceNote ?? null,
    });
  }

  @Post('valuation/writedown')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): the lower-of-cost-or-market writedown is part of
  // the valuation function → `reports.margins`.
  @RequireCapability('reports.margins')
  async applyValuationWritedown(
    @GetTenantId() tenantId: string,
    @Body() dto: ApplyValuationWritedownDto,
  ): Promise<unknown> {
    return this.valuationService.applyLowerOfCostWritedown({
      tenantId,
      asOfDate: dto.asOfDate,
    });
  }

  @Get('cogs')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): COGS de inventario → `reports.margins` (decisión #2).
  @RequireCapability('reports.margins')
  async getCogsReport(
    @GetTenantId() tenantId: string,
    @Query('from') fromDate?: string,
    @Query('to') toDate?: string,
  ): Promise<CogsReportDto> {
    return this.reportsService.getCogsReport(tenantId, fromDate, toDate);
  }

  @Get('kardex')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): the movement kardex travels with `inventory.retail`
  // (decisión #2: el kardex de movimientos va con el pack; el valorizado con
  // reports.margins).
  @RequireCapability('inventory.retail')
  async getKardexReport(
    @GetTenantId() tenantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('insumoId') insumoId?: string,
    @Query('type') type?: MovementType,
    @Query('warehouseId') warehouseId?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ): Promise<KardexReportDto> {
    return this.reportsService.getKardexReport(tenantId, {
      from,
      to,
      insumoId,
      type,
      warehouseId,
      limit: limit != null ? Number(limit) : undefined,
      offset: offset != null ? Number(offset) : undefined,
    });
  }

  @Get('alerts')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): inventory alerts → `inventory.retail` (catalog §3).
  @RequireCapability('inventory.retail')
  async getAlertsSummaryReport(
    @GetTenantId() tenantId: string,
  ): Promise<InventoryAlertsSummaryDto> {
    return this.reportsService.getAlertsSummaryReport(tenantId);
  }

  @Get('shrinkage-summary')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): mermas report → `inventory.retail` (catalog §3).
  @RequireCapability('inventory.retail')
  async getShrinkageSummaryReport(
    @GetTenantId() tenantId: string,
    @Query('from') fromDate?: string,
    @Query('to') toDate?: string,
  ): Promise<ShrinkageSummaryReportDto> {
    return this.reportsService.getShrinkageSummaryReport(
      tenantId,
      fromDate,
      toDate,
    );
  }

  @Get('lot-expirations')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984 / #1026): lot expiration alerts → `inventory.retail` (catalog §3).
  @RequireCapability('inventory.retail')
  async getLotExpirationAlertsReport(
    @GetTenantId() tenantId: string,
    @Query('windowDays') windowDays?: string,
    @Query('asOf') asOfDate?: string,
  ): Promise<LotExpirationAlertsReportDto> {
    const parsedWindow =
      windowDays != null && windowDays !== '' ? Number(windowDays) : undefined;
    return this.reportsService.getLotExpirationAlertsReport(tenantId, {
      windowDays: Number.isFinite(parsedWindow) ? parsedWindow : undefined,
      asOfDate,
    });
  }

  @Get('count-sessions')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): counts are a `inventory.retail` function (catalog §3).
  @RequireCapability('inventory.retail')
  async listCountSessions(
    @GetTenantId() tenantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ): Promise<CountSessionSummaryItem[]> {
    return this.countSessionPrintableService.listCountSessions(tenantId, {
      from,
      to,
      limit: limit != null && limit !== '' ? Number(limit) : undefined,
    });
  }

  /**
   * R19 T3 (S10/S14/S15-bis): the persisted count session's printable,
   * signable list as a server-side PDF. Served `inline` (not as a forced
   * download) because the document's purpose is to be printed and signed by
   * hand on every sheet (Reglamento de la Ley 822, art. 33, R-05).
   *
   * Read route on this EXISTING human controller: no new transport-registry
   * declaration is needed (the controller is already classified `human`).
   */
  @Get('count-sessions/:sessionId/printable-list')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): counts are a `inventory.retail` function (catalog §3).
  @RequireCapability('inventory.retail')
  async getCountSessionPrintableList(
    @GetTenantId() tenantId: string,
    @Param('sessionId') sessionId: string,
  ): Promise<StreamableFile> {
    const result =
      await this.countSessionPrintableService.buildPrintableCountList(
        tenantId,
        sessionId,
      );
    // R13 (V12-1): returning a Buffer with a passthrough `@Res` gets
    // JSON-serialized on the wire ({"type":"Buffer","data":[…]}), so the
    // browser received JSON text with a PDF content type. StreamableFile
    // carries the raw bytes and the headers, like the menu-import template.
    return new StreamableFile(result.buffer, {
      type: result.contentType,
      disposition: `inline; filename="${result.filename}"`,
    });
  }
}
