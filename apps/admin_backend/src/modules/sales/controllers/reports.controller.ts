import {
  Controller,
  Get,
  Query,
  StreamableFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import { Roles } from '../../../core/decorators/roles.decorator';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { UserRole } from '../../identity/entities/user.entity';
import { SalesReportsService } from '../services/sales-reports.service';
import { FiscalReportsService } from '../services/fiscal-reports.service';
import { SalesExportService } from '../services/sales-export.service';
import { VetExonerationReportService } from '../services/vet-exoneration-report.service';
import { VetExonerationReportQueryDto } from '../dto/vet-exoneration-report.dto';
import {
  CashierPerformanceItemDto,
  CashierPerformanceQueryDto,
  CashierPerformanceReportDto,
  ExportCashierPerformanceQueryDto,
  ExportLowRotationQueryDto,
  CorporateMetricsQueryDto,
  CorporateMetricsReportDto,
  ConvenioReportQueryDto,
  ConvenioReportDto,
  DailySeriesQueryDto,
  DailySeriesReportDto,
  HourlySalesQueryDto,
  HourlySalesReportDto,
  LowRotationProductItemDto,
  LowRotationQueryDto,
  LowRotationReportDto,
  SalesDashboardQueryDto,
  SalesDashboardReportDto,
  TopProductsQueryDto,
  TopProductsReportDto,
} from '../dto/sales-reports.dto';
import {
  FiscalSequenceAuditReportDto,
  MonthlyFiscalSummaryQueryDto,
  MonthlyFiscalSummaryReportDto,
  SequenceAuditQueryDto,
  VoidedInvoicesQueryDto,
  VoidedInvoicesReportDto,
  XReportDto,
  XReportQueryDto,
  ZReportDto,
  ZReportQueryDto,
} from '../dto/fiscal-reports.dto';
import {
  ExportCorporateMetricsQueryDto,
  ExportResult,
  ExportSalesBookQueryDto,
  ExportZReportsQueryDto,
  SalesBookExportDto,
  ZReportsExportDto,
} from '../dto/sales-export.dto';
import {
  REPORTS_PER_TENANT_LIMIT,
  REPORT_THROTTLE_TTL_MS,
  TENANT_REPORT_THROTTLER_NAME,
} from '../security/report-throttle.config';
import {
  buildTabularExport,
  parseTabularExportFormat,
  toExportStreamableFile,
} from '../../../core/reporting/tabular-export';

/**
 * Wraps a non-JSON export in a StreamableFile.
 *
 * Returning the raw Buffer is NOT equivalent: Nest's Express adapter checks
 * `isObject(body)` and anything that is an object — Buffers included — goes
 * through `res.json(body)`. The download then arrives as
 * `{"type":"Buffer","data":[80,75,3,4,...]}` with the xlsx/pdf content type,
 * so Excel and every PDF reader reject it as a corrupt file. StreamableFile is
 * the supported way to push bytes and still carry type/disposition headers.
 */
function toAttachment(result: ExportResult<unknown>): StreamableFile {
  const body = result.buffer ?? Buffer.from(result.content ?? '', 'utf8');
  return new StreamableFile(body, {
    type: result.contentType,
    disposition: `attachment; filename="${result.filename}"`,
    length: body.length,
  });
}

@Controller('sales/reports')
@UseGuards(AuthGuard, AuthoritativeCurrentUserGuard, RolesGuard)
@UseInterceptors(TenantInterceptor)
export class ReportsController {
  constructor(
    private readonly salesReportsService: SalesReportsService,
    private readonly fiscalReportsService: FiscalReportsService,
    private readonly salesExportService: SalesExportService,
    private readonly vetExonerationReportService: VetExonerationReportService,
  ) {}

  @Get('dashboard')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getDashboard(
    @GetTenantId() tenantId: string,
    @Query() query: SalesDashboardQueryDto,
  ): Promise<SalesDashboardReportDto> {
    return this.salesReportsService.getDashboard(tenantId, query);
  }

  @Get('dashboard/daily-series')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getDashboardDailySeries(
    @GetTenantId() tenantId: string,
    @Query() query: DailySeriesQueryDto,
  ): Promise<DailySeriesReportDto> {
    return this.salesReportsService.getDashboardDailySeries(tenantId, query);
  }

  @Get('hourly-sales')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getHourlySales(
    @GetTenantId() tenantId: string,
    @Query() query: HourlySalesQueryDto,
  ): Promise<HourlySalesReportDto> {
    return this.salesReportsService.getHourlySales(tenantId, query);
  }

  @Get('top-products')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getTopProducts(
    @GetTenantId() tenantId: string,
    @Query() query: TopProductsQueryDto,
  ): Promise<TopProductsReportDto> {
    return this.salesReportsService.getTopProducts(tenantId, query);
  }

  @Get('low-rotation')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getLowRotation(
    @GetTenantId() tenantId: string,
    @Query() query: LowRotationQueryDto,
  ): Promise<LowRotationReportDto> {
    return this.salesReportsService.getLowRotationReport(tenantId, query);
  }

  @Get('export/low-rotation')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async exportLowRotation(
    @GetTenantId() tenantId: string,
    @Query() query: ExportLowRotationQueryDto,
  ): Promise<StreamableFile> {
    const parsedFormat = parseTabularExportFormat(query.format);
    const report = await this.salesReportsService.getLowRotationReport(
      tenantId,
      query,
    );
    const segment = query.segment ?? 'all';
    const rows: LowRotationProductItemDto[] =
      segment === 'zero_sales'
        ? report.zeroSalesProducts
        : segment === 'low_rotation'
          ? report.lowRotationProducts
          : [...report.zeroSalesProducts, ...report.lowRotationProducts];

    const payload = await buildTabularExport<LowRotationProductItemDto>({
      format: parsedFormat,
      filenameBase: 'baja-rotacion-sin-ventas',
      sheetName: 'Baja Rotacion',
      columns: [
        {
          key: 'rotationStatus',
          header: 'Estado',
          width: 16,
          value: (r) =>
            r.rotationStatus === 'ZERO_SALES' ? 'Sin ventas' : 'Baja rotación',
        },
        {
          key: 'productName',
          header: 'Producto',
          width: 28,
          value: (r) => r.productName,
        },
        {
          key: 'categoryLabel',
          header: 'Categoría',
          width: 20,
          value: (r) => r.categoryLabel ?? r.categoryCode ?? '',
        },
        {
          key: 'unitsSold',
          header: 'Unidades Vendidas',
          numFmt: '#,##0.00',
          value: (r) => r.unitsSold,
        },
        {
          key: 'netRevenueNio',
          header: 'Ingreso Neto (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.netRevenueNio,
        },
        {
          key: 'lastSoldAt',
          header: 'Última Venta',
          width: 22,
          value: (r) =>
            r.lastSoldAt ? r.lastSoldAt.slice(0, 10) : 'Nunca vendido',
        },
        {
          key: 'daysSinceLastSale',
          header: 'Días Sin Vender',
          numFmt: '#,##0',
          value: (r) => r.daysSinceLastSale ?? '',
        },
        {
          key: 'currentStock',
          header: 'Stock Actual',
          numFmt: '#,##0.00',
          value: (r) => r.currentStock ?? '',
        },
        {
          key: 'unitCostNio',
          header: 'Costo Unitario (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.unitCostNio ?? '',
        },
        {
          key: 'immobilizedCapitalNio',
          header: 'Capital Inmovilizado (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.immobilizedCapitalNio ?? '',
        },
      ],
      rows,
    });
    return toExportStreamableFile(payload);
  }

  @Get('cashier-performance')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getCashierPerformance(
    @GetTenantId() tenantId: string,
    @Query() query: CashierPerformanceQueryDto,
  ): Promise<CashierPerformanceReportDto> {
    return this.salesReportsService.getCashierPerformance(tenantId, query);
  }

  @Get('export/cashier-performance')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async exportCashierPerformance(
    @GetTenantId() tenantId: string,
    @Query() query: ExportCashierPerformanceQueryDto,
  ): Promise<StreamableFile> {
    const parsedFormat = parseTabularExportFormat(query.format);
    const report = await this.salesReportsService.getCashierPerformance(
      tenantId,
      query,
    );
    const payload = await buildTabularExport<CashierPerformanceItemDto>({
      format: parsedFormat,
      filenameBase: 'desempeno-cajeros',
      sheetName: 'Cajeros',
      columns: [
        {
          key: 'cashierName',
          header: 'Cajero',
          width: 26,
          value: (r) => r.cashierName,
        },
        {
          key: 'invoiceCount',
          header: 'Facturas',
          numFmt: '#,##0',
          value: (r) => r.invoiceCount,
        },
        {
          key: 'totalSales',
          header: 'Ventas Netas (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.totalSales,
        },
        {
          key: 'ticketAverage',
          header: 'Ticket Promedio (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.ticketAverage,
        },
        {
          key: 'voidCount',
          header: 'Anulaciones',
          numFmt: '#,##0',
          value: (r) => r.voidCount,
        },
        {
          key: 'voidAmountNio',
          header: 'Monto Anulado (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.voidAmountNio,
        },
        {
          key: 'shiftCount',
          header: 'Turnos Cerrados',
          numFmt: '#,##0',
          value: (r) => r.shiftCount,
        },
        {
          key: 'shiftsWithDiscrepancyCount',
          header: 'Turnos con Diferencia',
          numFmt: '#,##0',
          value: (r) => r.shiftsWithDiscrepancyCount,
        },
        {
          key: 'cashDiscrepancyNetNio',
          header: 'Diferencia Neta (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.cashDiscrepancyNetNio,
        },
        {
          key: 'cashDiscrepancyAbsNio',
          header: 'Diferencia Abs. (NIO)',
          numFmt: '#,##0.00',
          value: (r) => r.cashDiscrepancyAbsNio,
        },
      ],
      rows: report.cashiers,
    });
    return toExportStreamableFile(payload);
  }

  @Get('corporate-metrics')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async getCorporateMetrics(
    @GetTenantId() tenantId: string,
    @Query() query: CorporateMetricsQueryDto,
  ): Promise<CorporateMetricsReportDto> {
    return this.salesReportsService.getCorporateMetrics(tenantId, query);
  }

  // Issue #949 (S7/D1): convenio consumption aggregation by promotion and
  // customer. Mirrors the corporate-metrics decorators exactly (roles,
  // tenant-budgeted throttle); no capability decorator here — the reports
  // controller forbids it on these paths (entitlements-fiscal-paths.spec).
  @Get('convenios')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async getConvenioReport(
    @GetTenantId() tenantId: string,
    @Query() query: ConvenioReportQueryDto,
  ): Promise<ConvenioReportDto> {
    return this.salesReportsService.getConvenioReport(tenantId, query);
  }

  // T5 (S5, OWASP API6:2023): heavy fiscal/report reads are limited per
  // TENANT (not per IP — food-park devices share one egress IP) at a
  // generous 30 req/min; the tracker mirrors @GetTenantId(). Method-level
  // ThrottlerGuard runs after the class guards, so only authenticated,
  // role-authorized requests consume the tenant budget.
  @Get('fiscal/monthly-summary')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async getMonthlyFiscalSummary(
    @GetTenantId() tenantId: string,
    @Query() query: MonthlyFiscalSummaryQueryDto,
  ): Promise<MonthlyFiscalSummaryReportDto> {
    return this.fiscalReportsService.getMonthlySummary(tenantId, query);
  }

  @Get('fiscal/voided-invoices')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async getVoidedInvoices(
    @GetTenantId() tenantId: string,
    @Query() query: VoidedInvoicesQueryDto,
  ): Promise<VoidedInvoicesReportDto> {
    return this.fiscalReportsService.getVoidedInvoices(tenantId, query);
  }

  @Get('fiscal/sequence-audit')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async getSequenceAudit(
    @GetTenantId() tenantId: string,
    @Query() query: SequenceAuditQueryDto,
  ): Promise<FiscalSequenceAuditReportDto> {
    return this.fiscalReportsService.getSequenceAudit(tenantId, query);
  }

  @Get('export/sales-book')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async exportSalesBook(
    @GetTenantId() tenantId: string,
    @Query() query: ExportSalesBookQueryDto,
  ): Promise<SalesBookExportDto | StreamableFile> {
    const result = await this.salesExportService.exportSalesBook(
      tenantId,
      query,
    );
    if (result.format === 'json') {
      return result.data;
    }
    return toAttachment(result);
  }

  @Get('vet-exoneration')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async getVetExonerationReport(
    @GetTenantId() tenantId: string,
    @Query() query: VetExonerationReportQueryDto,
  ): Promise<StreamableFile> {
    const payload = await this.vetExonerationReportService.exportReport(
      tenantId,
      query,
    );
    return toExportStreamableFile(payload);
  }

  @Get('export/z-reports')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async exportZReports(
    @GetTenantId() tenantId: string,
    @Query() query: ExportZReportsQueryDto,
  ): Promise<ZReportsExportDto | StreamableFile> {
    const result = await this.salesExportService.exportZReports(
      tenantId,
      query,
    );
    if (result.format === 'json') {
      return result.data;
    }
    return toAttachment(result);
  }

  @Get('export/corporate-metrics')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [TENANT_REPORT_THROTTLER_NAME]: {
      limit: REPORTS_PER_TENANT_LIMIT,
      ttl: REPORT_THROTTLE_TTL_MS,
    },
  })
  async exportCorporateMetrics(
    @GetTenantId() tenantId: string,
    @Query() query: ExportCorporateMetricsQueryDto,
  ): Promise<CorporateMetricsReportDto | StreamableFile> {
    const result = await this.salesExportService.exportCorporateMetrics(
      tenantId,
      query,
    );
    if (result.format === 'json') {
      return result.data;
    }
    return toAttachment(result);
  }

  /**
   * G1 (issue #522 Finding 1): real Corte X — partial reading of the
   * tenant's OPEN shift(s), explicitly non-closing (`closesShift: false`).
   * Tenant scoping rides TenantInterceptor + @GetTenantId; aggregation is
   * keyed on the shift, never on a fiscal day (open question P8).
   * DEC-03's manager-PIN-on-variance is a close-flow concern, not this
   * report. RBAC: OWNER/MANAGER only (unchanged from the stub).
   */
  @Get('x')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getXReport(
    @GetTenantId() tenantId: string,
    @Query() query: XReportQueryDto,
  ): Promise<XReportDto> {
    return this.salesExportService.getXReport(tenantId, query);
  }

  /**
   * G1 (issue #522 Finding 1): real Corte Z — definitive close view for
   * CLOSED shifts in the date range, with the DEC-04 reconciliation
   * blocker as a per-shift SIGNAL (reporting never hard-fails; the hard
   * block belongs to CashShiftService.closeShiftWithZReport). Shares the
   * single getZReportRows aggregation path with export/z-reports. RBAC:
   * OWNER/MANAGER only (unchanged from the stub).
   */
  @Get('z')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  async getZReport(
    @GetTenantId() tenantId: string,
    @Query() query: ZReportQueryDto,
  ): Promise<ZReportDto> {
    return this.salesExportService.getZReport(tenantId, query);
  }
}
