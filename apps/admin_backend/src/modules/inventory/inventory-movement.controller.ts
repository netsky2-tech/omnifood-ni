import {
  BadRequestException,
  Get,
  Controller,
  Post,
  Put,
  Body,
  Param,
  Query,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
  Req,
} from '@nestjs/common';
import {
  buildTabularExport,
  parseTabularExportFormat,
  toExportStreamableFile,
} from '../../core/reporting/tabular-export';
import { Request } from 'express';
import { randomUUID } from 'crypto';
import { ShrinkageService } from './shrinkage.service';
import { RecipeService } from './recipe.service';
import {
  PurchaseCorrectionDto,
  PurchaseDocumentDto,
} from './dto/purchase-document.dto';
import {
  ManualPurchaseBatchDto,
  ManualPurchaseDto,
} from './dto/purchase-manual.dto';
import { PreviewPurchaseDto } from './dto/preview-purchase.dto';
import {
  CreateSupplierDto,
  UpdateSupplierDto,
  ListSuppliersQueryDto,
  SyncSuppliersBatchDto,
} from './dto/supplier.dto';
import { SyncRecipeVersionDocumentDto } from './dto/sync-recipe-version-document.dto';
import { GetTenantId } from '../../core/decorators/tenant.decorator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '../../core/decorators/current-user.decorator';
import { TenantInterceptor } from '../../core/database/rls.interceptor';
import { SyncTransportGuard } from '../identity/guards/sync-transport.guard';
import type { RequestWithDevicePrincipal } from '../identity/guards/sync-transport.guard';
import { RequireSyncScopes } from '../identity/decorators/sync-scopes.decorator';
import { InventoryPurchaseService } from './inventory-purchase.service';
import { AuthGuard } from '../identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../identity/guards/roles.guard';
import { Roles } from '../../core/decorators/roles.decorator';
import { UserRole } from '../identity/entities/user.entity';
import { FxRateResolverService } from './fx-rate-resolver.service';
import { GetBcnFxRateQueryDto } from './dto/get-bcn-fx-rate-query.dto';
import {
  ExportPurchasesQueryDto,
  ListPurchasesQueryDto,
} from './dto/list-purchases-query.dto';
import {
  serializePurchaseDocument,
  serializePurchaseDocuments,
} from './purchase-document-response';
import { CreateShrinkageDto } from './dto/create-shrinkage.dto';
import { CreateManualCountSessionDto } from './dto/create-manual-count-session.dto';
import { CreateManualInventoryAdjustmentDto } from './dto/create-manual-inventory-adjustment.dto';
import { InventoryAdjustmentService } from './services/inventory-adjustment.service';
import { CountSessionService } from './count-session.service';
import { CountSessionDocumentDto } from './dto/count-session-document.dto';
import { ProductionOrderDocumentDto } from './dto/production-order-document.dto';
import { ProductionService } from './production.service';
import { CapabilitiesGuard } from '../entitlements/guards/capabilities.guard';
import { RequireCapability } from '../entitlements/decorators/require-capability.decorator';

const TERMINAL_IDEMPOTENCY_PREFIX = 'production';

const readAuthenticatedTerminalId = (
  request: RequestWithDevicePrincipal,
): string | undefined => {
  // Device transport: the terminal identity is the device the transport guard
  // authenticated (the device principal), never a claim from a human session.
  const terminalId = request.devicePrincipal?.deviceId;

  return terminalId?.trim() || undefined;
};

const buildProductionIdempotencyKeyForTerminal = (
  idempotencyKey: string,
  terminalId: string,
): string => {
  const segments = idempotencyKey.split(':');
  if (segments.length < 3 || segments[0] !== TERMINAL_IDEMPOTENCY_PREFIX) {
    throw new BadRequestException(
      'production idempotencyKey must use production:{terminalId}:{documentId}',
    );
  }

  return [segments[0], terminalId, ...segments.slice(2)].join(':');
};

const bindProductionDocumentTerminal = (
  document: ProductionOrderDocumentDto,
  request: RequestWithDevicePrincipal,
): ProductionOrderDocumentDto => {
  const authenticatedTerminalId = readAuthenticatedTerminalId(request);
  const terminalId = authenticatedTerminalId || document.terminalId?.trim();
  if (!terminalId) {
    throw new BadRequestException(
      'terminalId is required for production order documents (claim or payload)',
    );
  }

  if (!authenticatedTerminalId && document.idempotencyKey?.includes(':')) {
    const segments = document.idempotencyKey.split(':');
    if (segments.length >= 3 && segments[1] !== terminalId) {
      throw new BadRequestException(
        'production terminalId must match the terminal segment in idempotencyKey when no authenticated terminal claim is available',
      );
    }
  }

  const idempotencyKey = document.idempotencyKey?.includes(':')
    ? buildProductionIdempotencyKeyForTerminal(
        document.idempotencyKey,
        terminalId,
      )
    : `production:${terminalId}:${document.id}`;

  return Object.assign(new ProductionOrderDocumentDto(), document, {
    idempotencyKey,
    terminalId,
  });
};

@Controller('inventory')
@UseInterceptors(TenantInterceptor)
export class InventoryMovementController {
  constructor(
    private readonly fxRateResolverService: FxRateResolverService,
    private readonly purchaseService: InventoryPurchaseService,
    private readonly shrinkageService: ShrinkageService,
    private readonly recipeService: RecipeService,
    private readonly countSessionService: CountSessionService,
    private readonly productionService: ProductionService,
    private readonly inventoryAdjustmentService: InventoryAdjustmentService,
  ) {}

  /**
   * Fail-closed tenant binding for the device transport routes: the tenant
   * always comes from the authenticated device principal the transport guard
   * attached, never from a human user. On a valid device token this is always
   * present; the check keeps an unbound request from reaching the services.
   */
  private requireTenant(tenantId?: string): string {
    if (!tenantId?.trim()) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return tenantId.trim();
  }

  // ST-05 (issue #314): the former `GET /inventory/alerts` surface is
  // retired. It answered the stock-summary report shape the POS forensic
  // model cannot consume; forensic alerts now reach terminals only through
  // the device-authenticated `/v1/sync/inbound/deltas` projection. The
  // distinct `/inventory/reports/alerts` report surface remains intact.

  @Post('purchase')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): the purchase CPP preview belongs to the retail pack.
  @RequireCapability('inventory.retail')
  /**
   * Read-only CPP preview for the owner dashboard's projected-cost card.
   * The DTO is the preview-specific wall WITHOUT `id` (the manual purchase
   * document id is generated server-side at commit — see ManualPurchaseDto)
   * and without the batch fields `buildPreview` never reads. The commit
   * routes (`POST /inventory/purchases` device, `POST /inventory/purchases`
   * /manual` human) keep their own strict DTOs unchanged.
   */
  async previewPurchase(
    @Body() dto: PreviewPurchaseDto,
    @GetTenantId() tenantId: string,
  ) {
    return this.purchaseService.previewPurchase({
      id: undefined,
      tenantId,
      insumoId: dto.insumoId,
      supplierId: dto.supplierId,
      invoiceNumber: dto.invoiceNumber,
      quantity: dto.quantity,
      unitCost: dto.unitCost,
      currency: dto.currency,
      invoiceDate: dto.invoiceDate,
      entryTimestamp: dto.entryTimestamp,
      fxRateMode: dto.fxRateMode,
      bcnRate: dto.bcnRate,
    });
  }

  @Get('fx/bcn')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): the BCN rate exists only to cost purchases → the
  // retail pack travels with it.
  @RequireCapability('inventory.retail')
  async getBcnFxRate(@Query() query: GetBcnFxRateQueryDto) {
    return this.fxRateResolverService.getBcnRateByInvoiceDate(
      query.invoiceDate,
    );
  }

  /**
   * Owner-dashboard purchase history (SOHO readiness). Human oversight read:
   * the tenant comes from the authenticated human session via GetTenantId,
   * and the query runs inside a tenant-bound transaction in the service.
   * Purchase authoring stays on the POS (device transport) — this route only
   * exposes history and costs for the office.
   */
  @Get('purchases')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): purchase history → `inventory.retail` (catalog §3).
  @RequireCapability('inventory.retail')
  async listPurchases(
    @Query() query: ListPurchasesQueryDto,
    @GetTenantId() tenantId: string,
  ) {
    // Response-boundary decimal coercion: the entity's five decimal columns
    // reach Node as driver strings (see purchase-document-response.ts), and
    // the owner panel consumes unit_cost_nio directly.
    return serializePurchaseDocuments(
      await this.purchaseService.listPurchases({
        tenantId,
        startDate: query.startDate,
        endDate: query.endDate,
        supplierId: query.supplierId,
        insumoId: query.insumoId,
        limit: query.limit,
      }),
    );
  }

  @Get('purchases/export')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequireCapability('inventory.retail')
  async exportPurchases(
    @Query() query: ExportPurchasesQueryDto,
    @GetTenantId() tenantId: string,
  ): Promise<StreamableFile> {
    const parsedFormat = parseTabularExportFormat(query.format);
    const docs = serializePurchaseDocuments(
      await this.purchaseService.listPurchases({
        tenantId,
        startDate: query.startDate,
        endDate: query.endDate,
        supplierId: query.supplierId,
        insumoId: query.insumoId,
        limit: query.limit ?? 500,
      }),
    );
    type PurchaseExportRow = (typeof docs)[number];
    const payload = await buildTabularExport<PurchaseExportRow>({
      format: parsedFormat,
      filenameBase: 'historial-compras',
      sheetName: 'Compras',
      columns: [
        {
          key: 'invoiceDate',
          header: 'Fecha Factura',
          width: 14,
          value: (r) => r.invoice_date,
        },
        {
          key: 'invoiceNumber',
          header: 'No. Factura',
          width: 18,
          value: (r) => r.invoice_number,
        },
        {
          key: 'documentType',
          header: 'Tipo Doc.',
          width: 14,
          value: (r) => r.document_type,
        },
        {
          key: 'supplier',
          header: 'Proveedor',
          width: 24,
          value: (r) => r.supplier?.name ?? r.supplier_id,
        },
        {
          key: 'insumo',
          header: 'Insumo',
          width: 26,
          value: (r) => r.insumo?.name ?? r.insumo_id,
        },
        {
          key: 'uom',
          header: 'UoM',
          width: 10,
          value: (r) => r.insumo?.consumptionUom ?? null,
        },
        {
          key: 'quantity',
          header: 'Cantidad',
          numFmt: '#,##0.0000',
          value: (r) => r.quantity,
        },
        {
          key: 'currency',
          header: 'Moneda',
          width: 10,
          value: (r) => r.currency,
        },
        {
          key: 'unitCost',
          header: 'Costo Unit. Orig.',
          numFmt: '#,##0.0000',
          value: (r) => r.unit_cost,
        },
        {
          key: 'unitCostNio',
          header: 'Costo Unit. (NIO)',
          numFmt: '#,##0.0000',
          value: (r) => r.unit_cost_nio,
        },
        {
          key: 'totalNio',
          header: 'Total (NIO)',
          numFmt: '#,##0.00',
          value: (r) => Number((r.quantity * r.unit_cost_nio).toFixed(2)),
        },
        {
          key: 'lotCode',
          header: 'Lote',
          width: 16,
          value: (r) => r.lot_code ?? null,
        },
        {
          key: 'expirationDate',
          header: 'Vencimiento',
          width: 14,
          value: (r) => r.expiration_date ?? null,
        },
      ],
      rows: docs,
    });
    return toExportStreamableFile(payload);
  }

  @Post('purchases')
  // Device transport (ST-03, issue #478): this write is transmitted by the POS
  // background sync pass, where no human session is guaranteed. The
  // AuthoritativeCurrentUserGuard human authorization that used to gate this
  // route is gone: actor authorization is now a declared dependency on the
  // DSI-6/OHAC offline-human-authorization workstream (founder decision,
  // 2026-09-21). Device identity alone is not recorded as sufficient
  // authority; authorization is captured at authoring time, not at transmit
  // time.
  @UseGuards(SyncTransportGuard, CapabilitiesGuard)
  @RequireSyncScopes('sync:push')
  // ENT-03 (issue #984): purchase recording (device sync) → `inventory.retail`.
  // The tenant comes from the device principal, which the guard reads exactly
  // like @GetTenantId does.
  @RequireCapability('inventory.retail')
  async recordPurchase(
    @Body() dto: PurchaseDocumentDto,
    @GetTenantId() tenantId: string,
  ) {
    const result = await this.purchaseService.recordPurchase({
      id: dto.id,
      tenantId,
      insumoId: dto.insumoId,
      supplierId: dto.supplierId,
      invoiceNumber: dto.invoiceNumber,
      fiscalAuthorizationCode: dto.fiscalAuthorizationCode,
      quantity: dto.quantity,
      unitCost: dto.unitCost,
      currency: dto.currency,
      invoiceDate: dto.invoiceDate,
      entryTimestamp: dto.entryTimestamp,
      fxRateMode: dto.fxRateMode,
      bcnRate: dto.bcnRate,
      lotCode: dto.lotCode,
      receivedDate: dto.receivedDate,
      expirationDate: dto.expirationDate,
      costIncludesIva: dto.costIncludesIva,
    });
    // Response-boundary decimal coercion on the exposed document (see
    // purchase-document-response.ts): the decimals were assigned in code,
    // so this is an identity pass-through kept for a uniform wire contract.
    return {
      ...result,
      purchaseDocument: serializePurchaseDocument(result.purchaseDocument),
    };
  }

  @Post('suppliers/sync')
  @UseGuards(SyncTransportGuard, CapabilitiesGuard)
  @RequireSyncScopes('sync:push')
  @RequireCapability('inventory.retail')
  async syncSuppliers(
    @Body() dto: SyncSuppliersBatchDto,
    @GetTenantId() tenantId: string | undefined,
  ) {
    return this.purchaseService.syncSuppliersFromPos(
      this.requireTenant(tenantId),
      dto.suppliers,
    );
  }

  /**
   * Owner-dashboard supplier catalog (SOHO purchases). Human oversight read;
   * the tenant comes from the authenticated human session via GetTenantId.
   * POS-local suppliers do not sync to the cloud yet — see the slice task
   * evidence and `listSuppliers` in the purchase service.
   */
  @Get('suppliers')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): suppliers are a `inventory.retail` function
  // (catalog §3 evidence row).
  @RequireCapability('inventory.retail')
  async listSuppliers(
    @GetTenantId() tenantId: string,
    @Query() query?: ListSuppliersQueryDto,
  ) {
    return this.purchaseService.listSuppliers({
      tenantId,
      includeInactive: query?.includeInactive,
    });
  }

  /**
   * Human supplier creation from the owner dashboard (SOHO purchases). The
   * tenant comes from the authenticated human session, never from the body.
   */
  @Post('suppliers')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): suppliers → `inventory.retail`.
  @RequireCapability('inventory.retail')
  async createSupplier(
    @Body() dto: CreateSupplierDto,
    @GetTenantId() tenantId: string,
  ) {
    return this.purchaseService.createSupplier({
      tenantId,
      name: dto.name,
      phone: dto.phone,
      contactPerson: dto.contactPerson,
      creditTerms: dto.creditTerms,
    });
  }

  /**
   * Human supplier update from the owner dashboard (SOHO purchases, BXW-001).
   * Modifies contact info, credit terms, name, or active status.
   */
  @Put('suppliers/:id')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): suppliers → `inventory.retail`.
  @RequireCapability('inventory.retail')
  async updateSupplier(
    @Param('id') id: string,
    @Body() dto: UpdateSupplierDto,
    @GetTenantId() tenantId: string,
  ) {
    return this.purchaseService.updateSupplier({
      id,
      tenantId,
      name: dto.name,
      phone: dto.phone,
      contactPerson: dto.contactPerson,
      creditTerms: dto.creditTerms,
      isActive: dto.isActive,
    });
  }

  /**
   * Human manual purchase entry (SOHO purchases, founder decision
   * 2026-09-30): the owner registers a received/known purchase from the web.
   * NO purchase-order lifecycle. This reuses `recordPurchase` unchanged —
   * the SERIALIZABLE transaction, unique supplier+invoice guard, kardex
   * movement, batch tracking and CPP projection all run on the same code
   * path as the POS device transport. Differences: the document id is
   * generated server-side, the tenant comes from the human session, the
   * strict DTO validation wall is `ManualPurchaseDto`, and conflict/not-found
   * errors reach the owner in business Spanish without raw UUIDs (standard
   * §22/§39.1) via the `messageLocale` parameter — the domain rule itself
   * stays shared with the device path in `recordPurchase`.
   */
  @Post('purchases/manual')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): manual purchase entry → `inventory.retail`.
  @RequireCapability('inventory.retail')
  async recordManualPurchase(
    @Body() dto: ManualPurchaseDto,
    @GetTenantId() tenantId: string,
  ) {
    const result = await this.purchaseService.recordPurchase({
      id: randomUUID(),
      tenantId,
      insumoId: dto.insumoId,
      supplierId: dto.supplierId,
      invoiceNumber: dto.invoiceNumber,
      fiscalAuthorizationCode: dto.fiscalAuthorizationCode,
      quantity: dto.quantity,
      unitCost: dto.unitCost,
      currency: dto.currency,
      invoiceDate: dto.invoiceDate,
      entryTimestamp: dto.entryTimestamp,
      fxRateMode: dto.fxRateMode,
      bcnRate: dto.bcnRate,
      lotCode: dto.lotCode,
      receivedDate: dto.receivedDate,
      expirationDate: dto.expirationDate,
      costIncludesIva: dto.costIncludesIva,
      messageLocale: 'es',
    });
    // Same identity pass-through as the device write path above.
    return {
      ...result,
      purchaseDocument: serializePurchaseDocument(result.purchaseDocument),
    };
  }

  /**
   * P1-5: multi-line manual purchase entry under one supplier invoice.
   * Executes all lines atomically inside a single SERIALIZABLE transaction.
   */
  @Post('purchases/manual/batch')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequireCapability('inventory.retail')
  async recordManualPurchaseBatch(
    @Body() dto: ManualPurchaseBatchDto,
    @GetTenantId() tenantId: string,
  ) {
    const result = await this.purchaseService.recordManualPurchaseBatch({
      tenantId,
      supplierId: dto.supplierId,
      invoiceNumber: dto.invoiceNumber,
      fiscalAuthorizationCode: dto.fiscalAuthorizationCode,
      currency: dto.currency,
      invoiceDate: dto.invoiceDate,
      entryTimestamp: dto.entryTimestamp,
      fxRateMode: dto.fxRateMode,
      bcnRate: dto.bcnRate,
      costIncludesIva: dto.costIncludesIva,
      lines: dto.lines,
      messageLocale: 'es',
    });
    return {
      ...result,
      lines: result.lines.map((line) => ({
        ...line,
        purchaseDocument: serializePurchaseDocument(line.purchaseDocument),
      })),
    };
  }

  @Post('purchases/:id/correction')
  @UseGuards(
    AuthGuard,
    AuthoritativeCurrentUserGuard,
    RolesGuard,
    CapabilitiesGuard,
  )
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  // ENT-03 (issue #984): purchase corrections → `inventory.retail`.
  @RequireCapability('inventory.retail')
  async correctPurchase(
    @Param('id') id: string,
    @Body() dto: PurchaseCorrectionDto,
    @GetTenantId() tenantId: string,
  ) {
    const result = await this.purchaseService.correctPurchase({
      tenantId,
      purchaseDocumentId: id,
      reason: dto.reason,
    });
    // Same identity pass-through as the write paths above, on the exposed
    // correction document.
    return {
      ...result,
      correctionDocument: serializePurchaseDocument(result.correctionDocument),
    };
  }

  @Post('shrinkage/manual')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequireCapability('inventory.retail')
  async recordManualShrinkage(
    @Body() dto: CreateShrinkageDto,
    @GetTenantId() tenantId: string | undefined,
  ) {
    const boundTenantId = this.requireTenant(tenantId);
    if (dto.targetType === 'PRODUCT') {
      return this.shrinkageService.recordProductShrinkage(boundTenantId, {
        productId: dto.productId ?? '',
        quantity: dto.quantity,
        reason: dto.reason,
        observation: dto.observation,
        recipeVersionId: dto.recipeVersionId,
      });
    }

    return this.shrinkageService.recordShrinkage(
      boundTenantId,
      dto.insumoId,
      dto.quantity,
      dto.reason,
      dto.observation,
    );
  }

  @Post('count-sessions/manual')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequireCapability('inventory.retail')
  async createManualCountSession(
    @Body() dto: CreateManualCountSessionDto,
    @GetTenantId() tenantId: string | undefined,
    @CurrentUser() user?: CurrentUserPayload,
  ) {
    const boundTenantId = this.requireTenant(tenantId);
    const actorLabel = user?.email?.trim() || user?.sub?.trim() || 'WEB_ADMIN';
    return this.countSessionService.createManualCountSession({
      tenantId: boundTenantId,
      actorLabel,
      dto,
    });
  }

  @Post('adjustments/manual')
  @UseGuards(AuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @RequireCapability('inventory.retail')
  async recordManualAdjustment(
    @Body() dto: CreateManualInventoryAdjustmentDto,
    @GetTenantId() tenantId: string | undefined,
    @CurrentUser() user?: CurrentUserPayload,
  ) {
    const boundTenantId = this.requireTenant(tenantId);
    const actorLabel = user?.email?.trim() || user?.sub?.trim() || 'WEB_ADMIN';
    return this.inventoryAdjustmentService.recordManualAdjustment(
      boundTenantId,
      dto,
      actorLabel,
    );
  }

  @Post('shrinkage')
  @UseGuards(SyncTransportGuard, CapabilitiesGuard)
  @RequireSyncScopes('sync:push')
  // ENT-03 (issue #984): waste/shrinkage writes → `inventory.retail`
  // (catalog §3: mermas).
  @RequireCapability('inventory.retail')
  async recordShrinkage(
    @Body() dto: CreateShrinkageDto,
    @GetTenantId() tenantId: string | undefined,
  ) {
    // Device transport only: the tenant identity comes from the device
    // principal the guard validated, never from a human user or the body.
    // Issue #512: the insumos/products tables are tenant-protected, so the
    // shrinkage write runs inside a tenant-bound transaction; the bound
    // tenant id must be threaded in here and fail closed when missing.
    const boundTenantId = this.requireTenant(tenantId);
    if (dto.targetType === 'PRODUCT') {
      return this.shrinkageService.recordProductShrinkage(boundTenantId, {
        productId: dto.productId ?? '',
        quantity: dto.quantity,
        reason: dto.reason,
        observation: dto.observation,
        recipeVersionId: dto.recipeVersionId,
      });
    }

    return this.shrinkageService.recordShrinkage(
      boundTenantId,
      dto.insumoId,
      dto.quantity,
      dto.reason,
      dto.observation,
    );
  }

  @Post('count-sessions')
  // Device transport (ST-04, issue #445): this write is transmitted by the POS
  // background sync pass, where no human session is guaranteed. The
  // AuthoritativeCurrentUserGuard human authorization that a human route
  // would carry is absent: actor authorization is a declared dependency on
  // the DSI-6/OHAC offline-human-authorization workstream (founder decision,
  // 2026-09-21). Device identity alone is not recorded as sufficient
  // authority; authorization is captured at authoring time, not at transmit
  // time.
  @UseGuards(SyncTransportGuard, CapabilitiesGuard)
  @RequireSyncScopes('sync:push')
  // ENT-03 (issue #984): counts → `inventory.retail` (catalog §3: conteos).
  @RequireCapability('inventory.retail')
  async recordCountSession(
    @Body() dto: CountSessionDocumentDto,
    @GetTenantId() tenantId: string | undefined,
  ) {
    return this.countSessionService.replayCountSession({
      tenantId: this.requireTenant(tenantId),
      document: dto,
    });
  }

  @Post('production-orders/close')
  // Device transport (ST-03, issue #478): this write is transmitted by the POS
  // background sync pass, where no human session is guaranteed. The
  // AuthoritativeCurrentUserGuard human authorization that used to gate this
  // route is gone: actor authorization is now a declared dependency on the
  // DSI-6/OHAC offline-human-authorization workstream (founder decision,
  // 2026-09-21). Device identity alone is not recorded as sufficient
  // authority; authorization is captured at authoring time, not at transmit
  // time. The terminal is bound from the authenticated device principal.
  @UseGuards(SyncTransportGuard, CapabilitiesGuard)
  @RequireSyncScopes('sync:push')
  // ENT-03 (issue #984): production close is a COOKING function (catalog §3
  // lists producción under `inventory.cooking`, evidence
  // inventory-movement.controller.ts:441), so it travels with the cooking
  // pack — NOT with inventory.retail.
  @RequireCapability('inventory.cooking')
  async closeProductionOrder(
    @Body() dto: ProductionOrderDocumentDto,
    @GetTenantId() tenantId: string,
    @Req() request: RequestWithDevicePrincipal,
  ) {
    return this.productionService.replayProductionClose({
      tenantId,
      document: bindProductionDocumentTerminal(dto, request),
    });
  }

  @Post('recipes/versions')
  // Device transport (ST-03, issue #478): this write is transmitted by the POS
  // background sync pass, where no human session is guaranteed. The
  // AuthoritativeCurrentUserGuard human authorization that used to gate this
  // route is gone: actor authorization is now a declared dependency on the
  // DSI-6/OHAC offline-human-authorization workstream (founder decision,
  // 2026-09-21). Device identity alone is not recorded as sufficient
  // authority; authorization is captured at authoring time, not at transmit
  // time.
  @UseGuards(SyncTransportGuard, CapabilitiesGuard)
  @RequireSyncScopes('sync:push')
  // ENT-03 (issue #984): recipe version sync is a COOKING function (catalog
  // §3: recetas), NOT inventory.retail.
  @RequireCapability('inventory.cooking')
  async ingestRecipeVersion(
    @Body() dto: SyncRecipeVersionDocumentDto,
    @GetTenantId() tenantId: string,
  ) {
    console.log(
      '[RECIPE-VERSION] tenantId=%s dto.id=%s productId=%s components=%d',
      tenantId,
      dto.id,
      dto.productId,
      dto.components?.length,
    );
    try {
      const result = await this.recipeService.ingestPosVersion({
        tenantId,
        dto,
      });
      console.log(
        '[RECIPE-VERSION] SUCCESS recipeVersionId=%s',
        result?.recipeVersionId,
      );
      return result;
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : 'Unknown';
      const errMessage =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : JSON.stringify(err);
      console.error('[RECIPE-VERSION] ERROR %s: %s', errName, errMessage);
      throw err;
    }
  }
}
