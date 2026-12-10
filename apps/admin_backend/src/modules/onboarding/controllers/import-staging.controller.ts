import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ImportStagingService } from '../services/import-staging.service';
import {
  UploadBatchDto,
  UploadRawCsvDto,
  CommitImportDto,
  MigrationReportDto,
} from '../dto/import-staging.dto';
import {
  buildTabularExport,
  parseTabularExportFormat,
  toExportStreamableFile,
} from '../../../core/reporting/tabular-export';
import { GetTenantId } from '../../../core/decorators/tenant.decorator';
import { TenantInterceptor } from '../../../core/database/rls.interceptor';
import { AuthGuard } from '../../identity/guards/auth.guard';
import { RolesGuard } from '../../identity/guards/roles.guard';
import { PermissionsGuard } from '../../identity/guards/permissions.guard';
import { Roles } from '../../../core/decorators/roles.decorator';
import { RequirePermissions } from '../../identity/decorators/permissions.decorator';
import { AppPermission } from '../../identity/security/permissions.enum';
import { UserRole } from '../../identity/entities/user.entity';
import {
  CANONICAL_COLUMN_NAMES,
  CANONICAL_IMPORT_CONTRACT_V1,
  generateOfficialProductTemplateCsv,
} from '../services/import-contract-version';
import { LegacyImportIntegrityReportService } from '../services/legacy-import-integrity-report.service';

interface RequestWithUser extends Request {
  user?: {
    sub?: string;
    userId?: string;
    email?: string;
    tenantId?: string;
    tenant_id?: string;
    role?: string;
  };
}

interface MigrationReportExportRow {
  section: string;
  rowNumber: number | string;
  field: string;
  productName: string;
  sku: string;
  detail: string;
}

@Controller('onboarding/import')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@UseInterceptors(TenantInterceptor)
export class ImportStagingController {
  constructor(
    private readonly importStagingService: ImportStagingService,
    @Optional()
    private readonly integrityReportService?: LegacyImportIntegrityReportService,
  ) {}

  private requireTenant(tenantId?: string): string {
    if (!tenantId?.trim()) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return tenantId.trim();
  }

  private resolveExecutedBy(req: RequestWithUser): string {
    return (
      req.user?.email?.trim() ||
      req.user?.sub?.trim() ||
      req.user?.userId?.trim() ||
      'SYSTEM'
    );
  }

  /**
   * Returns official template CSV and metadata derived from canonical ImportContractVersion (AC-22).
   */
  @Get('template')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  getOfficialTemplate() {
    return {
      version: CANONICAL_IMPORT_CONTRACT_V1.version,
      encoding: CANONICAL_IMPORT_CONTRACT_V1.encodingPolicy,
      delimiters: CANONICAL_IMPORT_CONTRACT_V1.delimiterPolicy,
      columns: CANONICAL_COLUMN_NAMES,
      requiredColumns: CANONICAL_IMPORT_CONTRACT_V1.requiredColumns,
      templateCsv: generateOfficialProductTemplateCsv(),
    };
  }

  /**
   * Upload batch of products as structured DTO rows (backwards compatibility).
   */
  @Post('upload')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async uploadBatch(
    @Body() dto: UploadBatchDto,
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    return this.importStagingService.uploadBatch(validTenantId, dto);
  }

  /**
   * Upload raw CSV text or file payload parsed server-side by canonical parser (AC-14, AC-15).
   */
  @Post('upload-csv')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async uploadRawCsv(
    @Body() dto: UploadRawCsvDto,
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    return this.importStagingService.uploadRawCsv(validTenantId, dto);
  }

  /**
   * Get duplicate preview and conflict diagnostics before commit (AC-23).
   */
  @Get('preview/:sessionToken')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  async getPreview(
    @Param('sessionToken') sessionToken: string,
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    return this.importStagingService.getPreview(validTenantId, sessionToken);
  }

  /**
   * Commit staged catalog items to live Product Master (AC-19, AC-20, AC-24).
   * Supports dryRun=true for non-mutating simulation + Migration Report.
   */
  @Post('commit')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async commitImport(
    @Body() dto: CommitImportDto,
    @Req() req: RequestWithUser,
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    const executedBy = this.resolveExecutedBy(req);
    return this.importStagingService.commitImport(
      validTenantId,
      dto,
      executedBy,
    );
  }

  /**
   * Structured Migration Report for a staging session (#1039).
   */
  @Get('migration-report/:sessionToken')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  async getMigrationReport(
    @Param('sessionToken') sessionToken: string,
    @Req() req: RequestWithUser,
    @GetTenantId() tenantId?: string,
  ): Promise<MigrationReportDto> {
    const validTenantId = this.requireTenant(tenantId);
    return this.importStagingService.getMigrationReport(
      validTenantId,
      sessionToken,
      this.resolveExecutedBy(req),
    );
  }

  /**
   * Downloadable Migration Report in CSV, XLSX, or JSON format (#1039).
   */
  @Get('migration-report/:sessionToken/export')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  async exportMigrationReport(
    @Param('sessionToken') sessionToken: string,
    @Query('format') format: string | undefined,
    @Req() req: RequestWithUser,
    @GetTenantId() tenantId?: string,
  ): Promise<StreamableFile> {
    const validTenantId = this.requireTenant(tenantId);
    const normalizedFormat = (format ?? 'csv').trim().toLowerCase();
    const shortToken = sessionToken.slice(0, 8);
    const report = await this.importStagingService.getMigrationReport(
      validTenantId,
      sessionToken,
      this.resolveExecutedBy(req),
    );

    if (normalizedFormat === 'json') {
      const jsonBuffer = Buffer.from(JSON.stringify(report, null, 2), 'utf8');
      return new StreamableFile(jsonBuffer, {
        type: 'application/json; charset=utf-8',
        disposition: `attachment; filename="informe-migracion-${shortToken}.json"`,
        length: jsonBuffer.length,
      });
    }

    if (normalizedFormat !== 'csv' && normalizedFormat !== 'xlsx') {
      throw new BadRequestException(
        `Formato de exportación inválido: '${format}'. Use 'csv', 'xlsx' o 'json'.`,
      );
    }

    const tabularFormat = parseTabularExportFormat(normalizedFormat);
    const rows: MigrationReportExportRow[] = [
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'executionType',
        productName: '',
        sku: '',
        detail:
          report.executionType === 'committed'
            ? 'Importación definitiva'
            : 'Simulación (prueba)',
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'executedBy',
        productName: '',
        sku: '',
        detail: report.executedBy,
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'generatedAt',
        productName: '',
        sku: '',
        detail: report.generatedAt,
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'totalReceived',
        productName: '',
        sku: '',
        detail: String(report.totalReceived),
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'totalImported',
        productName: '',
        sku: '',
        detail: String(report.totalImported),
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'totalRejected',
        productName: '',
        sku: '',
        detail: String(report.totalRejected),
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'duplicatesDetectedCount',
        productName: '',
        sku: '',
        detail: String(report.duplicatesDetectedCount),
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'itemsWithoutCostCount',
        productName: '',
        sku: '',
        detail: String(report.itemsWithoutCostCount),
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'itemsWithoutCategoryCount',
        productName: '',
        sku: '',
        detail: String(report.itemsWithoutCategoryCount),
      },
      {
        section: 'RESUMEN',
        rowNumber: '',
        field: 'stockDiscrepanciesCount',
        productName: '',
        sku: '',
        detail: String(report.stockDiscrepanciesCount),
      },
      ...report.rowErrors.map((err) => ({
        section: 'ERROR_FILA',
        rowNumber: err.rowNumber,
        field: err.field,
        productName: err.rawNombre ?? '',
        sku: err.rawSku ?? '',
        detail: err.reason,
      })),
      ...report.duplicatesDetected.map((dup) => ({
        section: 'DUPLICADO',
        rowNumber: dup.rowNumber,
        field: dup.matchedBy,
        productName: dup.productName,
        sku: dup.sku ?? '',
        detail: dup.conflictReason ?? `Coincidencia (${dup.matchedBy})`,
      })),
      ...report.itemsWithoutCost.map((item) => ({
        section: 'SIN_COSTO',
        rowNumber: item.rowNumber,
        field: 'costoInsumo',
        productName: item.productName,
        sku: item.sku ?? '',
        detail: item.detail,
      })),
      ...report.itemsWithoutCategory.map((item) => ({
        section: 'SIN_CATEGORIA',
        rowNumber: item.rowNumber,
        field: 'categoria',
        productName: item.productName,
        sku: item.sku ?? '',
        detail: item.detail,
      })),
      ...report.stockDiscrepancies.map((item) => ({
        section: 'STOCK_INICIAL',
        rowNumber: item.rowNumber,
        field: 'stockInicial',
        productName: item.productName,
        sku: item.sku ?? '',
        detail: item.detail,
      })),
    ];

    const payload = await buildTabularExport<MigrationReportExportRow>({
      format: tabularFormat,
      filenameBase: `informe-migracion-${shortToken}`,
      sheetName: 'Informe Migracion',
      columns: [
        {
          key: 'section',
          header: 'Sección',
          width: 16,
          value: (r) => r.section,
        },
        {
          key: 'rowNumber',
          header: 'Fila',
          width: 10,
          value: (r) => r.rowNumber,
        },
        { key: 'field', header: 'Campo', width: 24, value: (r) => r.field },
        {
          key: 'productName',
          header: 'Producto',
          width: 28,
          value: (r) => r.productName,
        },
        { key: 'sku', header: 'SKU', width: 16, value: (r) => r.sku },
        {
          key: 'detail',
          header: 'Detalle / Valor',
          width: 52,
          value: (r) => r.detail,
        },
      ],
      rows,
    });

    return toExportStreamableFile(payload);
  }

  /**
   * Get diagnostic report of failed rows for a session (AC-21).
   */
  @Get('errors/:sessionToken')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  async getFailedRows(
    @Param('sessionToken') sessionToken: string,
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    return this.importStagingService.getFailedRows(validTenantId, sessionToken);
  }

  /**
   * Export diagnostic report of failed rows as CSV file (AC-21).
   */
  @Get('errors/:sessionToken/csv')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequirePermissions(AppPermission.ONBOARDING_READ)
  async exportFailedRowsCsv(
    @Param('sessionToken') sessionToken: string,
    @Res() res: Response,
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    const errors = await this.importStagingService.getFailedRows(
      validTenantId,
      sessionToken,
    );

    const headers = [
      'fila',
      'nombre_suministrado',
      'sku_suministrado',
      'motivo_error',
    ];
    const lines = [headers.join(',')];

    for (const err of errors) {
      const escapedNombre = `"${(err.rawNombre || '').replace(/"/g, '""')}"`;
      const escapedSku = `"${(err.rawSku || '').replace(/"/g, '""')}"`;
      const escapedReason = `"${(err.reason || '').replace(/"/g, '""')}"`;
      lines.push(
        [err.rowNumber, escapedNombre, escapedSku, escapedReason].join(','),
      );
    }

    const csvOutput = lines.join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="errores_importacion_${sessionToken}.csv"`,
    );
    return res.status(200).send(csvOutput);
  }

  /**
   * Run forensic integrity scan for legacy unbacked stock/cost writes (ONB1.4H).
   */
  @Post('integrity-scan')
  @Roles(UserRole.OWNER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async runIntegrityScan(@GetTenantId() tenantId?: string) {
    const validTenantId = this.requireTenant(tenantId);
    if (!this.integrityReportService) {
      throw new UnauthorizedException('Integrity report service unavailable');
    }
    return this.integrityReportService.generateIntegrityReport(validTenantId);
  }

  /**
   * Expire and reject legacy incompatible staging sessions (ONB1.4H).
   */
  @Post('expire-legacy-staging')
  @Roles(UserRole.OWNER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async expireLegacyStaging(@GetTenantId() tenantId?: string) {
    const validTenantId = this.requireTenant(tenantId);
    if (!this.integrityReportService) {
      throw new UnauthorizedException('Integrity report service unavailable');
    }
    return this.integrityReportService.expireIncompatibleLegacyStaging(
      validTenantId,
    );
  }

  /**
   * Remediate a LegacyImportIntegrityReport using an inventory command/Kardex ref (ONB1.10A).
   */
  @Post('integrity-reports/:id/remediate')
  @Roles(UserRole.OWNER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async remediateReport(
    @Req() req: RequestWithUser,
    @Param('id') reportId: string,
    @Body() body: { inventoryCommandRef: string },
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    if (!this.integrityReportService) {
      throw new UnauthorizedException('Integrity report service unavailable');
    }
    const actorId = req.user?.sub ?? req.user?.userId;
    return this.integrityReportService.remediateReportWithInventoryCommand(
      validTenantId,
      reportId,
      body?.inventoryCommandRef,
      actorId,
    );
  }

  /**
   * Accept a LegacyImportIntegrityReport as-is with substantive rationale (ONB1.10A).
   */
  @Post('integrity-reports/:id/accept-as-is')
  @Roles(UserRole.OWNER)
  @RequirePermissions(AppPermission.ONBOARDING_PRODUCT_IMPORT_MANAGE)
  async acceptReportAsIs(
    @Req() req: RequestWithUser,
    @Param('id') reportId: string,
    @Body() body: { rationale: string },
    @GetTenantId() tenantId?: string,
  ) {
    const validTenantId = this.requireTenant(tenantId);
    if (!this.integrityReportService) {
      throw new UnauthorizedException('Integrity report service unavailable');
    }
    const actorId = req.user?.sub ?? req.user?.userId;
    return this.integrityReportService.acceptReportAsIs(
      validTenantId,
      reportId,
      body?.rationale,
      actorId,
    );
  }
}
