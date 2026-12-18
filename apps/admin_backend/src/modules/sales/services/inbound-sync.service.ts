import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ProductInventoryMappingVersion } from '../../inventory/entities/product-inventory-mapping-version.entity';
import { ForensicAlert } from '../../inventory/entities/forensic-alert.entity';
import {
  Product,
  ProductInventoryPolicy,
} from '../../inventory/entities/product.entity';
import { CatalogValue } from '../../catalog/entities/catalog-value.entity';
import { Invoice } from '../entities/invoice.entity';
import { CATALOG_TYPE } from '../../catalog/catalog-type';
import { Insumo } from '../../inventory/entities/insumo.entity';
import { Supplier } from '../../inventory/entities/supplier.entity';
import { Batch } from '../../inventory/entities/batch.entity';
import { Recipe } from '../../inventory/entities/recipe.entity';
import {
  RecipeOrigin,
  RecipePublicationState,
  RecipeSuggestionState,
  RecipeVersion,
} from '../../inventory/entities/recipe-version.entity';
import { RecipeDetail } from '../../inventory/entities/recipe-detail.entity';
import { User } from '../../identity/entities/user.entity';
import { LoyaltyProgram } from '../../loyalty/entities/loyalty-program.entity';
import { RewardDefinition } from '../../loyalty/entities/reward-definition.entity';
import { Promotion } from '../../promotions/entities/promotion.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { ModifierGroup } from '../../modifiers/entities/modifier-group.entity';
import { ModifierOption } from '../../modifiers/entities/modifier-option.entity';
import { CategoryModifierGroup } from '../../modifiers/entities/category-modifier-group.entity';
import { ProductModifierGroup } from '../../modifiers/entities/product-modifier-group.entity';
import {
  InboundSyncQueryDto,
  InboundSyncResponseDto,
  InboundSyncDeltasDto,
  InboundSyncCreditNoteDto,
  InboundSyncVoidedInvoiceDto,
  InboundSyncProductDto,
  InboundSyncCatalogValueDto,
  InboundSyncInsumoDto,
  InboundSyncBatchDto,
  InboundSyncRecipeDto,
  InboundSyncRecipeVersionDto,
  InboundSyncUserDto,
  InboundSyncSupplierDto,
  InboundSyncForensicAlertDto,
  InboundSyncLoyaltyProgramDto,
  InboundSyncLoyaltyRewardDto,
  InboundSyncLoyaltyConfigRecord,
  InboundSyncPromotionDto,
  InboundSyncCustomerDto,
  InboundSyncModifierGroupDto,
  InboundSyncModifierOptionDto,
  InboundSyncCategoryModifierGroupDto,
  InboundSyncProductModifierGroupDto,
  InboundRestaurantAreaDeltaDto,
  InboundRestaurantTableDeltaDto,
} from '../dto/inbound-sync.dto';
import { TenantTopologyRevision } from '../../fulfillment/entities/tenant-topology-revision.entity';
import { readHighestInvoiceSequence } from '../../onboarding/services/fiscal-sequence-watermark';
import {
  FiscalAckDto,
  FiscalConfigSnapshot,
} from '../../onboarding/dto/fiscal-config-version.dto';
import { FiscalConfigVersionService } from '../../onboarding/services/fiscal-config-version.service';
import type { DeviceSyncPrincipal } from '../../identity/security/device-sync-principal';
import { StaffPolicyEpochDeliveryService } from '../../identity/human-authorization/services/staff-policy-epoch-delivery.service';
import { StaffPolicyEpochAcknowledgementService } from '../../identity/human-authorization/services/staff-policy-epoch-acknowledgement.service';
import {
  RecoveryTokenService,
  type RecoveryRedeemOutcome,
} from '../../identity/human-authorization/services/recovery-token.service';
import { OHAC_ERROR_HTTP_STATUS } from '../../identity/human-authorization/contracts/error-codes';
import type { RedeemHumanAuthorizationRecoveryDto } from '../dto/human-authorization-recovery.dto';
import type { AcknowledgeStaffPolicyEpochDto } from '../dto/human-authorization-ack.dto';
import { parseHumanAuthorizationNegotiation } from '../dto/human-authorization-negotiation';
import type { HumanAuthorizationDeliveryDto } from '../dto/inbound-sync.dto';
import type { AcknowledgeStaffPolicyEpochResponseDto } from '../dto/human-authorization-ack.dto';

@Injectable()
export class InboundSyncService {
  private readonly logger = new Logger(InboundSyncService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(CatalogValue)
    private readonly catalogValueRepository: Repository<CatalogValue>,
    @InjectRepository(Insumo)
    private readonly insumoRepository: Repository<Insumo>,
    @InjectRepository(Recipe)
    private readonly recipeRepository: Repository<Recipe>,
    @InjectRepository(RecipeVersion)
    private readonly recipeVersionRepository: Repository<RecipeVersion>,
    @InjectRepository(RecipeDetail)
    private readonly recipeDetailRepository: Repository<RecipeDetail>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Optional()
    @Inject(forwardRef(() => FiscalConfigVersionService))
    private readonly fiscalConfigVersionService?: FiscalConfigVersionService,
    @Optional()
    @InjectRepository(ProductInventoryMappingVersion)
    private readonly mappingVersionRepository?: Repository<ProductInventoryMappingVersion>,
    /**
     * OHAC delivery negotiation (design §11.4 decision 24). The epoch read
     * stays owned by the human-authorization module, which is why this
     * service delegates instead of querying epochs itself, and it is optional
     * so the pull keeps working in compositions that do not wire OHAC.
     */
    @Optional()
    private readonly humanAuthorizationDelivery?: StaffPolicyEpochDeliveryService,
    @Optional()
    private readonly humanAuthorizationAcknowledgement?: StaffPolicyEpochAcknowledgementService,
    /**
     * Recovery-token redemption (design §9). Optional so the inbound sync
     * keeps working in compositions that do not wire OHAC, mirroring the
     * delivery/acknowledgement seams above.
     */
    @Optional()
    private readonly recoveryTokenService?: RecoveryTokenService,
    @Optional()
    @InjectRepository(TenantTopologyRevision)
    private readonly topologyRevisionRepository?: Repository<TenantTopologyRevision>,
  ) {}

  /**
   * Reads the inbound deltas for a tenant.
   *
   * When `entityManager` is supplied (a transaction-bound manager, e.g. from
   * `runInTenantTransaction`), every repository read below resolves through
   * that manager so the queries run on the transaction's own connection and
   * honor its transaction-local `app.tenant_id` RLS binding. For the
   * tenant-protected `products`, `insumos`, `recipes`, `recipe_versions`,
   * `recipe_details` and `users` tables the bound manager is mandatory
   * (issue #512 slice 1 part A for `products`/`insumos`, slice 2 part A for
   * the recipe tables, issue #581 for `users`): calls without one fail closed with a 500 instead of silently
   * reading through pooled repositories that lack the tenant binding.
   * Untenant-protected tables keep the pooled fallback.
   */
  async getInboundDeltas(
    tenantId: string,
    query: InboundSyncQueryDto,
    devicePrincipal?: DeviceSyncPrincipal,
    entityManager?: EntityManager,
  ): Promise<InboundSyncResponseDto> {
    if (!tenantId?.trim()) {
      throw new UnauthorizedException('Tenant ID is required for sync');
    }

    const now = new Date();
    const sinceDate = this.parseSinceDate(query.since, query.sinceVersion);
    const requestedTypes = this.parseRequestedTypes(query.types);
    // Issue #489 D4: the alert cursor is parsed once up front so a malformed
    // value fails the whole pull closed (400) before ANY delta query runs.
    const alertCursorRequest = this.parseAlertCursor(query.alertCursor);

    const includeFiscal =
      requestedTypes.has('fiscal') ||
      requestedTypes.has('fiscal_config') ||
      requestedTypes.has('fiscalconfig') ||
      requestedTypes.has('config');

    let fiscalConfig: FiscalConfigSnapshot | null = null;
    if (includeFiscal && this.fiscalConfigVersionService) {
      try {
        fiscalConfig =
          await this.fiscalConfigVersionService.getFiscalConfigSnapshot(
            tenantId,
          );
      } catch (error) {
        this.logger.warn(
          `Failed to fetch fiscal config snapshot for tenant ${tenantId}: ${error instanceof Error ? error.message : String(error)}`,
        );
        fiscalConfig = null;
      }
    }

    const includeTopology =
      requestedTypes.has('topology') ||
      requestedTypes.has('restaurantareas') ||
      requestedTypes.has('restaurant_areas') ||
      requestedTypes.has('restauranttables') ||
      requestedTypes.has('restaurant_tables');

    const restaurantTopology = includeTopology
      ? await this.runWithSavepoint(entityManager, 'sp_inbound_topology', () =>
          this.fetchRestaurantTopologyDeltas(tenantId, entityManager),
        )
      : null;

    const bcnFx = includeFiscal
      ? await this.runWithSavepoint(entityManager, 'sp_inbound_bcn_fx', () =>
          this.fetchLatestBcnFxRate(entityManager),
        )
      : null;
    const highestSequenceNumber = includeFiscal
      ? await this.runWithSavepoint(
          entityManager,
          'sp_inbound_highest_seq',
          () => this.fetchHighestInvoiceSequenceSafe(tenantId, entityManager),
        )
      : null;

    const loyaltyPrograms = requestedTypes.has('loyaltyprograms')
      ? await this.fetchLoyaltyProgramDeltas(tenantId, sinceDate, entityManager)
      : [];

    // Issue #489 D4: alerts get their own durable cursor. Legacy mode
    // (alertCursor absent) keeps the existing inclusive `created_at` pull;
    // cursor mode filters on `change_seq` and returns its own watermark.
    let alertDeltas: InboundSyncForensicAlertDto[] = [];
    let alertCursor = '0';
    if (requestedTypes.has('alerts')) {
      const alertResult = await this.fetchAlertDeltas(
        tenantId,
        sinceDate,
        alertCursorRequest,
        entityManager,
      );
      alertDeltas = alertResult.alerts;
      alertCursor = alertResult.alertCursor;
    } else if (alertCursorRequest !== null) {
      // The alerts table was not queried: echo the request cursor so an
      // unrequested-type pull still carries a consistent continuation value.
      alertCursor = alertCursorRequest;
    }

    const deltas: InboundSyncDeltasDto = {
      products: requestedTypes.has('products')
        ? await this.fetchProductDeltas(tenantId, sinceDate, entityManager)
        : [],
      catalogValues:
        requestedTypes.has('catalogvalues') ||
        requestedTypes.has('catalog_values') ||
        requestedTypes.has('categories')
          ? await this.fetchCatalogValueDeltas(
              tenantId,
              sinceDate,
              entityManager,
            )
          : [],
      insumos: requestedTypes.has('insumos')
        ? await this.fetchInsumoDeltas(tenantId, sinceDate, entityManager)
        : [],
      suppliers: requestedTypes.has('suppliers')
        ? await this.fetchSupplierDeltas(tenantId, sinceDate, entityManager)
        : [],
      recipes: requestedTypes.has('recipes')
        ? await this.fetchRecipeDeltas(tenantId, sinceDate, entityManager)
        : [],
      recipeVersions:
        requestedTypes.has('recipeversions') ||
        requestedTypes.has('recipe_versions')
          ? await this.fetchRecipeVersionDeltas(
              tenantId,
              sinceDate,
              now,
              entityManager,
            )
          : [],
      users: requestedTypes.has('users')
        ? await this.fetchUserDeltas(tenantId, sinceDate, entityManager)
        : [],
      loyaltyPrograms,
      // T7 (arch §13.5): the same fetched programs/rewards as the tagged
      // configuration stream records, on the reuse-rule generic endpoint.
      loyaltyConfigRecords: this.toLoyaltyConfigRecords(loyaltyPrograms),
      promotions: requestedTypes.has('promotions')
        ? await this.fetchPromotionDeltas(tenantId, sinceDate, entityManager)
        : [],
      customers: requestedTypes.has('customers')
        ? await this.fetchCustomerDeltas(tenantId, sinceDate, entityManager)
        : [],
      modifierGroups:
        requestedTypes.has('modifiergroups') ||
        requestedTypes.has('modifier_groups')
          ? await this.fetchModifierGroupDeltas(tenantId, entityManager)
          : [],
      categoryModifierGroups:
        requestedTypes.has('categorymodifiergroups') ||
        requestedTypes.has('category_modifier_groups')
          ? await this.fetchCategoryModifierGroupDeltas(tenantId, entityManager)
          : [],
      productModifierGroups:
        requestedTypes.has('productmodifiergroups') ||
        requestedTypes.has('product_modifier_groups')
          ? await this.fetchProductModifierGroupDeltas(tenantId, entityManager)
          : [],
      alerts: alertDeltas,
      creditNotes:
        requestedTypes.has('creditnotes') || requestedTypes.has('credit_notes')
          ? await this.fetchCreditNoteDeltas(tenantId, sinceDate, entityManager)
          : [],
      voidedInvoices:
        requestedTypes.has('voidedinvoices') ||
        requestedTypes.has('voided_invoices')
          ? await this.fetchVoidedInvoiceDeltas(
              tenantId,
              sinceDate,
              entityManager,
            )
          : [],
      batches: requestedTypes.has('batches')
        ? await this.fetchBatchDeltas(tenantId, sinceDate, entityManager)
        : [],
      fiscalConfig,
      ...(restaurantTopology
        ? {
            restaurantAreas: restaurantTopology.restaurantAreas,
            restaurantTables: restaurantTopology.restaurantTables,
          }
        : {}),
      ...(bcnFx
        ? {
            bcnOfficialExchangeRate: bcnFx.rate,
            bcnOfficialExchangeRateDate: bcnFx.effectiveDate,
          }
        : {}),
      ...(highestSequenceNumber !== null ? { highestSequenceNumber } : {}),
    };

    const humanAuthorization = await this.resolveHumanAuthorization(
      tenantId,
      query,
      devicePrincipal,
    );

    return {
      status: 'success',
      serverTime: now.toISOString(),
      currentVersion: now.getTime(),
      // Issue #489 D4: always present, decimal string, independent of the
      // shared currentVersion cursor (S5: non-alert deltas are untouched).
      alertCursor,
      deltas,
      fiscalConfig,
      ...(bcnFx
        ? {
            bcnOfficialExchangeRate: bcnFx.rate,
            bcnOfficialExchangeRateDate: bcnFx.effectiveDate,
          }
        : {}),
      ...(highestSequenceNumber !== null ? { highestSequenceNumber } : {}),
      ...(humanAuthorization === undefined ? {} : { humanAuthorization }),
    };
  }

  /**
   * Resolves what this pull answers about the staff policy epoch. The
   * terminal identity comes only from the authenticated device principal,
   * never from the query or the body, because the principal is the canonical
   * enrolled terminal the epoch chain is bound to (design §4.1 rule 2).
   *
   * Nothing is caught here on purpose: an integrity failure must fail the
   * pull closed rather than return a response that would let a terminal treat
   * a corrupt policy as current.
   */
  private async resolveHumanAuthorization(
    tenantId: string,
    query: InboundSyncQueryDto,
    devicePrincipal?: DeviceSyncPrincipal,
  ): Promise<HumanAuthorizationDeliveryDto | undefined> {
    if (!this.humanAuthorizationDelivery || !devicePrincipal) {
      return undefined;
    }
    const negotiation = parseHumanAuthorizationNegotiation(query);
    const result = await this.humanAuthorizationDelivery.negotiate({
      tenantId,
      terminalId: devicePrincipal.deviceId,
      ...negotiation,
    });
    switch (result.result) {
      case 'not-participating':
        // A legacy client: silence is the whole contract here.
        return undefined;
      case 'up-to-date':
        // Current, and the client knows its own floor; an empty epoch would
        // be indistinguishable from a policy to apply.
        return undefined;
      case 'status':
        return { status: result.status };
      case 'deliver':
        return {
          status: 'DELIVER',
          epoch: result.epoch as unknown as Record<string, unknown>,
          sequence: result.sequence,
          digest: result.digest,
        };
    }
  }

  async recordFiscalAck(
    tenantId: string,
    dto: FiscalAckDto,
  ): Promise<{
    status: string;
    acknowledgedRevision: number;
    acknowledgedFingerprint: string;
  }> {
    if (dto.tenantId && dto.tenantId.trim() !== tenantId.trim()) {
      throw new BadRequestException(
        'tenantId in payload does not match auth context',
      );
    }
    if (this.fiscalConfigVersionService) {
      await this.fiscalConfigVersionService.validateIntegrity(
        tenantId,
        dto.revision,
        dto.fingerprint,
      );
    }
    return {
      status: 'success',
      acknowledgedRevision: dto.revision,
      acknowledgedFingerprint: dto.fingerprint,
    };
  }

  /**
   * Records a terminal's acknowledgement of an applied policy epoch (design
   * §5.3). The terminal and tenant come only from the authenticated device
   * principal, so a request body can never acknowledge on behalf of another
   * terminal or tenant.
   *
   * A rejection is answered as a conflict carrying its stable code rather
   * than a 200 with a rejection body: the acknowledgement did not happen, and
   * a terminal must be able to act on that without parsing prose. The code,
   * not the status, is what distinguishes the reasons.
   */
  async acknowledgeStaffPolicyEpoch(
    tenantId: string,
    devicePrincipal: DeviceSyncPrincipal,
    dto: AcknowledgeStaffPolicyEpochDto,
  ): Promise<AcknowledgeStaffPolicyEpochResponseDto> {
    if (!this.humanAuthorizationAcknowledgement) {
      throw new ConflictException({
        status: 'REJECTED',
        resultCode: 'UNAVAILABLE',
        sequence: dto.sequence,
      });
    }
    const outcome = await this.humanAuthorizationAcknowledgement.acknowledge({
      tenantId,
      terminalId: devicePrincipal.deviceId,
      posBuild: dto.posBuild,
      assertionSchema: dto.assertionSchema,
      idempotencyKey: dto.idempotencyKey,
      claim: {
        sequence: dto.sequence,
        digest: dto.digest,
        previousSequence: dto.previousSequence,
        previousDigest: dto.previousDigest,
      },
    });

    if (outcome.status === 'rejected') {
      throw new ConflictException({
        status: 'REJECTED',
        resultCode: outcome.resultCode,
        sequence: outcome.sequence,
      });
    }
    return {
      status: 'ACCEPTED',
      receiptId: outcome.receipt.receiptId,
      sequence: outcome.receipt.sequence,
      digest: outcome.receipt.digest,
      floorSequence: outcome.receipt.floorSequence,
    };
  }

  /**
   * Redeems an OHAC recovery token for the authenticated device principal
   * (design §9). Tenant and terminal come only from the principal the
   * transport guard attached — never from the body — so a redemption can
   * only ever bind to the terminal that authenticated. A denial is answered
   * as an HTTP failure carrying its stable §10 code and status mapping, the
   * same way an acknowledgement rejection is answered as a conflict.
   */
  async redeemHumanAuthorizationRecoveryToken(
    tenantId: string,
    devicePrincipal: DeviceSyncPrincipal,
    dto: RedeemHumanAuthorizationRecoveryDto,
  ): Promise<{
    status: 'REDEEMED' | 'REPLAYED';
    tokenId: string;
    terminalId: string;
    redeemedAt: string;
  }> {
    if (!this.recoveryTokenService) {
      throw new HttpException(
        { resultCode: 'OHAC_TEMPORARY_UNAVAILABLE' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const outcome: RecoveryRedeemOutcome =
      await this.recoveryTokenService.redeem({
        tenantId,
        terminalId: devicePrincipal.deviceId,
        credentialId: devicePrincipal.credentialId,
        token: dto.token,
        idempotencyKey: dto.idempotencyKey,
        posBuild: dto.posBuild,
        policySchema: dto.policySchema,
        assertionSchema: dto.assertionSchema,
        integrityClassification: dto.integrityClassification,
        correlationId: dto.correlationId,
        backendBuild: process.env.OMNIFOOD_BACKEND_BUILD ?? '',
      });
    if (outcome.status === 'rejected') {
      throw new HttpException(
        { resultCode: outcome.resultCode },
        OHAC_ERROR_HTTP_STATUS[outcome.resultCode],
      );
    }
    return {
      status: outcome.status === 'replayed' ? 'REPLAYED' : 'REDEEMED',
      tokenId: outcome.receipt.tokenId,
      terminalId: outcome.receipt.terminalId,
      redeemedAt: outcome.receipt.redeemedAt.toISOString(),
    };
  }

  private parseSinceDate(since?: string, sinceVersion?: string): Date | null {
    const candidate = sinceVersion || since;
    if (!candidate || candidate.trim() === '') {
      return null;
    }
    const numeric = Number(candidate);
    if (!isNaN(numeric) && numeric > 0) {
      const date = new Date(numeric);
      if (!isNaN(date.getTime())) {
        return date;
      }
    }
    const date = new Date(candidate);
    if (!isNaN(date.getTime())) {
      return date;
    }
    return null;
  }

  /**
   * #553 part 2 T3a: backoffice-issued credit notes travel to the POS as
   * received documents. Every field is a stored fact read from the row
   * (issue #553 S9): nothing is recomputed, and the origin invoice is
   * referenced by id — the POS resolves its number from its own local
   * records. POS-issued notes never reach the backend (DEC-3 outbound
   * filter), so this channel carries backoffice rows only. The cursor is
   * the row's `updated_at` watermark (inclusive, like the other deltas:
   * the terminal applies each insert-if-absent).
   */
  private async fetchCreditNoteDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncCreditNoteDto[]> {
    if (!entityManager) {
      throw new UnauthorizedException(
        'Inbound credit note sync requires a tenant-bound transaction manager',
      );
    }
    const invoiceRepository = entityManager.getRepository(Invoice);
    const qb = invoiceRepository
      .createQueryBuilder('invoice')
      .where('invoice.tenant_id = :tenantId', { tenantId })
      .andWhere('invoice.type = :type', { type: 'creditNote' });

    if (sinceDate) {
      qb.andWhere('invoice.updated_at >= :sinceDate', { sinceDate });
    }

    qb.orderBy('invoice.updated_at', 'ASC').addOrderBy('invoice.id', 'ASC');

    const rows = await qb.getMany();
    return rows.map((row) => ({
      id: row.id,
      number: row.number,
      originInvoiceId: row.originInvoiceId ?? null,
      subtotal: Number(row.subtotal),
      totalTax: Number(row.totalTax),
      total: Number(row.total),
      refundReasonCode: row.refundReasonCode ?? null,
      refundReasonPolicy: row.refundReasonPolicy ?? null,
      authorizedByUserId: row.authorizedByUserId ?? null,
      authorizedByRole: row.authorizedByRole ?? null,
      isCanceled: row.isCanceled,
      paymentStatus: row.paymentStatus,
      globalTaxOverride: row.globalTaxOverride,
      bcnOfficialRate: Number(row.bcnOfficialRate),
      commercialRate: Number(row.commercialRate),
      totalUsd: Number(row.totalUsd),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    }));
  }

  /**
   * #937 T3: regular invoices voided administratively in the Backoffice.
   * Fetches rows where type = 'regular' AND is_canceled = true.
   * Cursor is `updated_at >= sinceDate`.
   */
  private async fetchVoidedInvoiceDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncVoidedInvoiceDto[]> {
    if (!entityManager) {
      throw new UnauthorizedException(
        'Inbound voided invoices sync requires a tenant-bound transaction manager',
      );
    }
    const invoiceRepository = entityManager.getRepository(Invoice);
    const qb = invoiceRepository
      .createQueryBuilder('invoice')
      .where('invoice.tenant_id = :tenantId', { tenantId })
      .andWhere('invoice.type = :type', { type: 'regular' })
      .andWhere('invoice.is_canceled = true');

    if (sinceDate) {
      qb.andWhere('invoice.updated_at >= :sinceDate', { sinceDate });
    }

    qb.orderBy('invoice.updated_at', 'ASC').addOrderBy('invoice.id', 'ASC');

    const rows = await qb.getMany();
    return rows.map((row) => ({
      id: row.id,
      number: row.number,
      isCanceled: row.isCanceled,
      voidReason: row.voidReason ?? null,
      updatedAt: row.updated_at.toISOString(),
    }));
  }

  private parseRequestedTypes(types?: string): Set<string> {
    if (!types || types.trim() === '') {
      return new Set([
        'products',
        'catalogvalues',
        'catalog_values',
        'categories',
        'insumos',
        'suppliers',
        'recipes',
        'recipeversions',
        'recipe_versions',
        'users',
        'loyaltyprograms',
        'promotions',
        'customers',
        'modifiergroups',
        'modifier_groups',
        'categorymodifiergroups',
        'category_modifier_groups',
        'productmodifiergroups',
        'product_modifier_groups',
        'alerts',
        'creditnotes',
        'credit_notes',
        'voidedinvoices',
        'voided_invoices',
        'batches',
        'fiscal',
        'fiscal_config',
        'fiscalconfig',
        'topology',
        'restaurantareas',
        'restaurant_areas',
        'restauranttables',
        'restaurant_tables',
      ]);
    }
    const tokens = types
      .toLowerCase()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    return new Set(tokens);
  }

  private async fetchRestaurantTopologyDeltas(
    tenantId: string,
    entityManager?: EntityManager,
  ): Promise<{
    restaurantAreas: InboundRestaurantAreaDeltaDto[];
    restaurantTables: InboundRestaurantTableDeltaDto[];
  } | null> {
    const repo =
      entityManager?.getRepository(TenantTopologyRevision) ??
      this.topologyRevisionRepository;
    if (!repo) {
      return null;
    }

    const latest = await repo.findOne({
      where: { tenant_id: tenantId },
      order: { revision: 'DESC' },
    });

    const topology = latest?.topology;
    if (!topology || typeof topology !== 'object') {
      return null;
    }

    const rawMode =
      typeof topology.operationMode === 'string'
        ? topology.operationMode.trim().toUpperCase()
        : '';
    if (rawMode === 'QSR' || rawMode === 'FOOD_PARK') {
      return null;
    }

    const rawAreas = topology.areas;
    if (!Array.isArray(rawAreas)) {
      return null;
    }

    const restaurantAreas: InboundRestaurantAreaDeltaDto[] = [];
    const restaurantTables: InboundRestaurantTableDeltaDto[] = [];

    rawAreas.forEach((rawArea: unknown, index: number) => {
      if (typeof rawArea !== 'object' || rawArea === null) {
        return;
      }
      const area = rawArea as Record<string, unknown>;
      const areaId =
        this.readNonEmptyString(area.id) ?? this.readNonEmptyString(area.code);
      if (!areaId) {
        return;
      }

      const areaName = this.readNonEmptyString(area.name) ?? areaId;
      const displayOrder =
        this.readFiniteNumber(area.sortOrder) ??
        this.readFiniteNumber(area.displayOrder) ??
        index;
      const isActive =
        typeof area.isActive === 'boolean' ? area.isActive : true;

      restaurantAreas.push({
        id: areaId,
        name: areaName,
        displayOrder,
        isActive,
      });

      const rawTables = area.tables;
      if (!Array.isArray(rawTables)) {
        return;
      }

      for (const rawTable of rawTables) {
        if (typeof rawTable !== 'object' || rawTable === null) {
          continue;
        }
        const table = rawTable as Record<string, unknown>;
        const tableId =
          this.readNonEmptyString(table.id) ??
          this.readNonEmptyString(table.code);
        if (!tableId) {
          continue;
        }

        const tableNumber =
          this.readNonEmptyString(table.tableNumber) ??
          this.readNonEmptyString(table.name) ??
          tableId;
        const rawCapacity = this.readFiniteNumber(table.capacity);
        const capacity =
          rawCapacity !== null && rawCapacity > 0 ? Math.trunc(rawCapacity) : 4;

        restaurantTables.push({
          id: tableId,
          areaId,
          tableNumber,
          capacity,
        });
      }
    });

    return { restaurantAreas, restaurantTables };
  }

  private async fetchLatestBcnFxRate(
    entityManager?: EntityManager,
  ): Promise<{ rate: number; effectiveDate: string } | null> {
    const manager = entityManager ?? this.productRepository?.manager;
    if (!manager || typeof manager.query !== 'function') {
      return null;
    }

    const rawRows: unknown = await manager.query(
      'SELECT effective_date, rate_nio FROM inventory_bcn_fx_rates ORDER BY effective_date DESC LIMIT 1',
    );
    const rows = Array.isArray(rawRows)
      ? (rawRows as Array<{ effective_date?: unknown; rate_nio?: unknown }>)
      : [];
    const first = rows[0];
    if (!first) {
      return null;
    }

    const rate = Number(first.rate_nio);
    if (!Number.isFinite(rate) || rate <= 0) {
      return null;
    }

    const rawDate = first.effective_date;
    const effectiveDate =
      rawDate instanceof Date
        ? rawDate.toISOString().slice(0, 10)
        : typeof rawDate === 'string'
          ? rawDate.trim()
          : '';

    return { rate, effectiveDate };
  }

  private async fetchHighestInvoiceSequenceSafe(
    tenantId: string,
    entityManager?: EntityManager,
  ): Promise<number | null> {
    if (!entityManager || typeof entityManager.query !== 'function') {
      return null;
    }
    return readHighestInvoiceSequence(entityManager, tenantId);
  }

  private async runWithSavepoint<T>(
    entityManager: EntityManager | undefined,
    savepointName: string,
    fn: () => Promise<T | null>,
  ): Promise<T | null> {
    if (!entityManager || typeof entityManager.query !== 'function') {
      try {
        return await fn();
      } catch (error) {
        this.logger.warn(
          `Optional inbound read (${savepointName}) skipped: ${error instanceof Error ? error.message : String(error)}`,
        );
        return null;
      }
    }

    let savepointCreated = false;
    try {
      await entityManager.query(`SAVEPOINT ${savepointName}`);
      savepointCreated = true;
    } catch {
      savepointCreated = false;
    }

    try {
      const result = await fn();
      if (savepointCreated) {
        try {
          await entityManager.query(`RELEASE SAVEPOINT ${savepointName}`);
        } catch {
          // Ignore mock or non-transactional release errors.
        }
      }
      return result;
    } catch (error) {
      if (savepointCreated) {
        try {
          await entityManager.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
          await entityManager.query(`RELEASE SAVEPOINT ${savepointName}`);
        } catch {
          // Ignore rollback errors outside an active transaction.
        }
      }
      this.logger.warn(
        `Optional inbound read (${savepointName}) skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private readNonEmptyString(value: unknown): string | null {
    if (typeof value !== 'string') {
      return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private readFiniteNumber(value: unknown): number | null {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : null;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = Number(value.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  private async fetchProductDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncProductDto[]> {
    // Issue #512 slice 1 part A: `products` is tenant-protected, so the read
    // must ride a tenant-bound transaction manager. All production callers
    // (device-credential inbound controllers and terminal priming) supply
    // one; failing closed beats silently reading through a pooled,
    // unbound connection.
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound product sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const productRepository = entityManager.getRepository(Product);
    const qb = productRepository
      .createQueryBuilder('product')
      .where('product.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      // Mapping supersession is a catalog change even when the product row is untouched.
      qb.andWhere(
        `(product.updated_at > :sinceDate OR EXISTS (
        SELECT 1 FROM product_inventory_mapping_versions mapping_cursor
        WHERE mapping_cursor.tenant_id = product.tenant_id
          AND mapping_cursor.product_id = product.id
          AND (mapping_cursor.created_at > :sinceDate OR mapping_cursor.effective_at > :sinceDate OR mapping_cursor.superseded_at > :sinceDate)
      ))`,
        { sinceDate },
      );
    }

    const items = await qb.getMany();
    const now = new Date();
    // The mapping-version read follows the same availability rule as before:
    // when a mapping repository is configured, the read rides the bound
    // transaction connection. The old session-scoped set_config workaround
    // against the pooled manager is gone — the pooled fallback no longer
    // exists for this table.
    const mappingVersionRepository = this.mappingVersionRepository
      ? entityManager.getRepository(ProductInventoryMappingVersion)
      : undefined;
    const mappings = mappingVersionRepository
      ? await mappingVersionRepository
          .createQueryBuilder('m')
          .where('m.tenant_id = :tenantId', { tenantId })
          .andWhere('m.effective_at <= :now', { now })
          .andWhere('(m.superseded_at IS NULL OR m.superseded_at > :now)', {
            now,
          })
          .orderBy('m.effective_at', 'DESC')
          .getMany()
      : [];
    const mappingByProductId = new Map(mappings.map((m) => [m.product_id, m]));

    // T0.5'b: resolve each product's canonical `category_code` to its
    // `catalog_values.id` within the same tenant, so the POS can match
    // promotions by category identity instead of free-text category names.
    // One batched read for the whole page (no N+1), riding the same
    // tenant-bound manager as the product read — the RLS contract does not
    // change. A product whose code is empty or has no catalog row emits
    // null; it never blocks the sync.
    const categoryCodes = new Set<string>();
    for (const item of items) {
      const code = item.category_code?.trim();
      if (code) {
        categoryCodes.add(code);
      }
    }
    const categoryIdByCode = new Map<string, string>();
    const categoryNameByCode = new Map<string, string>();
    if (categoryCodes.size > 0) {
      const categoryRows = await entityManager
        .getRepository(CatalogValue)
        .createQueryBuilder('catalog')
        .where('catalog.tenant_id = :tenantId', { tenantId })
        .andWhere('catalog.catalog_type = :catalogType', {
          catalogType: CATALOG_TYPE.SALES_PRODUCT_CATEGORY,
        })
        .andWhere('catalog.code IN (:...codes)', {
          codes: [...categoryCodes],
        })
        .getMany();
      // No unique constraint guarantees one row per (tenant, type, code),
      // so the same code can legitimately match several rows. Group them
      // and resolve deterministically (created_at, then id) instead of
      // trusting database return order, warning when a code is ambiguous.
      const rowsByCode = new Map<string, CatalogValue[]>();
      for (const row of categoryRows) {
        const candidates = rowsByCode.get(row.code);
        if (candidates) {
          candidates.push(row);
        } else {
          rowsByCode.set(row.code, [row]);
        }
      }
      for (const [code, candidates] of rowsByCode) {
        if (candidates.length > 1) {
          this.logger.warn(
            `Inbound product sync: ${candidates.length} catalog_values rows matched tenant=${tenantId} catalog_type=${CATALOG_TYPE.SALES_PRODUCT_CATEGORY} code=${code}; resolving deterministically by created_at then id`,
          );
        }
        const [chosen] = [...candidates].sort((a, b) => {
          const byCreatedAt =
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
          if (byCreatedAt !== 0) {
            return byCreatedAt;
          }
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
        if (chosen) {
          categoryIdByCode.set(code, chosen.id);
          categoryNameByCode.set(code, chosen.name);
        }
      }
    }

    return items.map((p) => {
      const mapping = mappingByProductId.get(p.id);
      return {
        id: p.id,
        name: p.name,
        uom: p.uom,
        stock: Number(p.stock),
        averageCost: Number(p.averageCost),
        sellPrice: Number(p.sellPrice),
        // Fiscal fields flow from the entity columns to the POS; its fiscal
        // calculator uses the emitted rate as source of truth (Régimen
        // General must not see POS-defaulted 0.0 rates).
        taxRate: Number(p.tax_rate),
        isTaxExempt: p.is_tax_exempt,
        isActive: p.is_active,
        isPerishable: p.is_perishable,
        categoryId: p.category_code?.trim()
          ? (categoryIdByCode.get(p.category_code.trim()) ?? null)
          : null,
        // The terminal needs the human label, not only the opaque catalog id:
        // it renders the category in the sales catalog filter and uses it for
        // the §12.6 glyph fallback. Omitting it left every synced product with
        // an empty category, so both surfaces were dead on the device.
        category: p.category_code?.trim()
          ? (categoryNameByCode.get(p.category_code.trim()) ?? null)
          : null,
        warehouseId: p.warehouse_id ?? null,
        productType: p.product_type,
        inventoryPolicy:
          p.inventory_policy ?? ProductInventoryPolicy.NOT_TRACKED,
        mappingVersionId: mapping ? mapping.id : null,
        insumoId: mapping ? mapping.insumo_id : null,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
        tenantId: p.tenant_id,
        imageUrl: p.image_url ?? null,
        // Issue #899: pull catalog deltas are Dashboard-originated by
        // definition (the Dashboard writes via REST, never via sync); the
        // explicit stamp lets a terminal skip re-persisting what it cannot
        // have authored.
        source: 'DASHBOARD',
      };
    });
  }

  private async fetchCatalogValueDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncCatalogValueDto[]> {
    const catalogValueRepository =
      entityManager?.getRepository(CatalogValue) ?? this.catalogValueRepository;
    const qb = catalogValueRepository
      .createQueryBuilder('catalog')
      .where('catalog.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('catalog.updated_at > :sinceDate', { sinceDate });
    }

    const items = await qb.getMany();
    return items.map((c) => ({
      id: c.id,
      catalogType: c.catalog_type,
      code: c.code,
      name: c.name,
      description: c.description ?? null,
      isActive: c.is_active,
      sortOrder: c.sort_order,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      // Issue #899: Dashboard-originated pull stamp (see fetchProductDeltas).
      source: 'DASHBOARD' as const,
    }));
  }

  private async fetchInsumoDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncInsumoDto[]> {
    // Issue #512 slice 1 part A: `insumos` is tenant-protected — require the
    // bound manager, same as fetchProductDeltas.
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound insumo sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const insumoRepository = entityManager.getRepository(Insumo);
    const qb = insumoRepository
      .createQueryBuilder('insumo')
      .where('insumo.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('insumo.updated_at > :sinceDate', { sinceDate });
    }

    const items = await qb.getMany();

    // FD-02 (openspec/changes/lo-vendible-es-lo-registrable): the LOT
    // availability travels with the insumo delta.
    //
    // WHY: the terminal decides what it can sell, and the cloud decides what
    // it can record — and they were reading two different numbers (the
    // aggregate here, the lots there). The terminal sold what the aggregate
    // promised and the cloud rejected what the lots could not back, which
    // froze the fiscal stream (FD-01). So the cloud publishes the number it
    // will actually draw from, and the terminal applies the SAME rule.
    //
    // An insumo WITHOUT lots keeps the aggregate as its only truth (that is
    // the rule `drawBatchOutflow` already follows), so its lot availability
    // is null and the terminal keeps using the aggregate.
    const lotAvailability = await this.fetchLotAvailability(
      tenantId,
      items.map((i) => i.id),
      entityManager,
    );

    return items.map((i) => ({
      id: i.id,
      name: i.name,
      purchaseUom: i.purchaseUom,
      consumptionUom: i.consumptionUom,
      conversionFactor: Number(i.conversionFactor),
      stock: Number(i.stock),
      averageCost: Number(i.averageCost),
      isActive: i.is_active,
      isPerishable: i.is_perishable,
      negativeStockPolicy: i.negativeStockPolicy,
      // The lot availability (null when the insumo has no lots).
      lotAvailableStock: lotAvailability.get(i.id) ?? null,
      isBatchManaged: lotAvailability.has(i.id),
      // Issue #521 S1: stock alert thresholds ride the incremental insumos
      // delta so the POS can fire low/high stock alerts.
      parLevel: i.parLevel ?? null,
      minStock: i.minStock ?? null,
      maxStock: i.maxStock ?? null,
      tenantId: i.tenant_id,
      createdAt: i.created_at,
      updatedAt: i.updated_at,
    }));
  }

  private async fetchSupplierDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncSupplierDto[]> {
    // Tenant-protected table: require the bound manager, same rule as the
    // insumos and products deltas.
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound supplier sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const supplierRepository = entityManager.getRepository(Supplier);
    const qb = supplierRepository
      .createQueryBuilder('supplier')
      .where('supplier.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('supplier.updated_at > :sinceDate', { sinceDate });
    }

    qb.orderBy('supplier.name', 'ASC');

    const items = await qb.getMany();
    return items.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone ?? null,
      contactPerson: s.contact_person ?? null,
      creditTerms: s.credit_terms ?? null,
      isActive: s.is_active,
      updatedAt: s.updated_at,
    }));
  }

  private async fetchBatchDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncBatchDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound batch sync requires a tenant-bound transaction manager',
      );
    }
    const batchRepository = entityManager.getRepository(Batch);
    const qb = batchRepository
      .createQueryBuilder('batch')
      .where('batch.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('batch.updated_at > :sinceDate', { sinceDate });
    }

    qb.orderBy('batch.expiration_date', 'ASC').addOrderBy(
      'batch.created_at',
      'ASC',
    );

    const items = await qb.getMany();
    return items.map((b) => ({
      id: b.id,
      insumoId: b.insumo_id,
      batchNumber: b.batch_number,
      receivedDate: b.received_date || null,
      expirationDate: b.expiration_date,
      remainingStock: Number(b.remaining_stock),
      cost: Number(b.cost),
    }));
  }

  /**
   * The lot availability per insumo: the sum of the remaining stock of its
   * lots. An insumo that HAS no lot is not in the map — its aggregate is the
   * only truth.
   */
  private async fetchLotAvailability(
    tenantId: string,
    insumoIds: string[],
    entityManager: EntityManager,
  ): Promise<Map<string, number>> {
    if (insumoIds.length === 0) {
      return new Map();
    }

    const rows: unknown = await entityManager.query(
      `
      SELECT insumo_id, SUM(remaining_stock) AS lot_stock
      FROM batches
      WHERE tenant_id = $1 AND insumo_id = ANY($2::uuid[])
      GROUP BY insumo_id
      `,
      [tenantId, insumoIds],
    );

    const availability = new Map<string, number>();
    for (const row of rows as Array<{ insumo_id: string; lot_stock: string }>) {
      availability.set(row.insumo_id, Number(row.lot_stock));
    }
    return availability;
  }

  private async fetchRecipeDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncRecipeDto[]> {
    // Issue #512 slice 2 part A: `recipes` is tenant-protected — require the
    // bound manager, same as fetchProductDeltas. A missing manager fails
    // closed with a 500 instead of silently reading through a pooled,
    // unbound connection (under FORCE RLS an unbound read would return
    // nothing instead of failing loudly).
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound recipe sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const recipeRepository = entityManager.getRepository(Recipe);
    const qb = recipeRepository
      .createQueryBuilder('recipe')
      .where('recipe.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('recipe.updated_at > :sinceDate', { sinceDate });
    }

    const items = await qb.getMany();
    return items.map((r) => ({
      id: r.id,
      productId: r.productId,
      ingredientId: r.ingredientId,
      ingredientType: r.ingredientType,
      quantity: Number(r.quantity),
      tenantId: r.tenant_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      // Issue #899: Dashboard-originated pull stamp (see fetchProductDeltas).
      source: 'DASHBOARD' as const,
    }));
  }

  private async fetchRecipeVersionDeltas(
    tenantId: string,
    sinceDate: Date | null,
    now: Date,
    entityManager?: EntityManager,
  ): Promise<InboundSyncRecipeVersionDto[]> {
    // Issue #512 slice 2 part A: `recipe_versions` (and the `recipe_details`
    // component read inside this fetch) are tenant-protected — require the
    // bound manager, same as fetchProductDeltas. A missing manager fails
    // closed before any SQL instead of silently reading through pooled,
    // unbound repositories.
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound recipe version sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const recipeVersionRepository = entityManager.getRepository(RecipeVersion);
    // The insumo join read is tenant-protected too: it rides the same bound
    // manager, now that one is mandatory for this fetch.
    const insumoRepository = entityManager.getRepository(Insumo);
    const qb = recipeVersionRepository
      .createQueryBuilder('rv')
      .where('rv.tenant_id = :tenantId', { tenantId })
      .andWhere('rv.is_active = true')
      .andWhere('rv.publication_state = :publicationState', {
        publicationState: RecipePublicationState.PUBLISHED,
      })
      // Issue #985: una receta publicada sin fecha de inicio de vigencia es
      // válida y tiene que viajar al terminal. `fecha_inicio_vigencia <= :now`
      // descarta los NULL por la semántica de tres valores de SQL, así que la
      // receta nunca llegaba, la venta se aceptaba como
      // APPLIED_INVENTORY_PENDING y el stock del insumo no se movía en silencio.
      // Misma forma que en sale-inventory-outcome.service.ts.
      .andWhere(
        '(rv.fecha_inicio_vigencia IS NULL OR rv.fecha_inicio_vigencia <= :now)',
        { now },
      )
      .andWhere(
        '(rv.fecha_fin_vigencia IS NULL OR rv.fecha_fin_vigencia > :now)',
        {
          now,
        },
      );

    if (sinceDate) {
      qb.andWhere(
        '(rv.created_at > :sinceDate OR rv.published_at > :sinceDate OR rv.fecha_inicio_vigencia > :sinceDate)',
        { sinceDate },
      );
    }

    const items = await qb.getMany();
    const productIds = new Set<string>();
    for (const version of items) {
      if (productIds.has(version.product_id)) {
        throw new BadRequestException(
          'Ambiguous effective recipe versions are not eligible for inbound sync',
        );
      }
      productIds.add(version.product_id);
    }

    const versionIds = items.map((rv) => rv.id);
    const versionIdSet = new Set(versionIds);
    const recipeDetailRepository = entityManager.getRepository(RecipeDetail);
    const components = versionIds.length
      ? await recipeDetailRepository
          .createQueryBuilder('detail')
          .where('detail.recipe_version_id IN (:...versionIds)', {
            versionIds,
          })
          .getMany()
      : [];
    const componentsByVersionId = new Map<string, RecipeDetail[]>();
    for (const component of components) {
      if (
        component.tenant_id !== tenantId ||
        !versionIdSet.has(component.recipe_version_id)
      ) {
        throw new BadRequestException(
          'Foreign recipe version component is not eligible for inbound sync',
        );
      }
      const matching =
        componentsByVersionId.get(component.recipe_version_id) ?? [];
      matching.push(component);
      componentsByVersionId.set(component.recipe_version_id, matching);
    }

    // R21 / S18: components with ingredient_type === 'SUB_RECIPE' reference
    // a PRODUCT id (the sub-recipe), not an insumo id. Only components of type
    // 'INSUMO' (or untyped legacy rows) are checked against the insumos table.
    const isSubRecipeComponent = (c: RecipeDetail) =>
      c.ingredient_type === 'SUB_RECIPE';
    const insumoComponents = components.filter((c) => !isSubRecipeComponent(c));
    const componentInsumoIds = [
      ...new Set(insumoComponents.map((component) => component.insumo_id)),
    ];
    // Issue #519 U1: these fetched rows are not only the eligibility gate —
    // they are the authority facts the POS hydration needs for every
    // component. The incremental `insumos` delta cannot guarantee that a
    // referenced insumo is in the same page, so each version carries the
    // closure of its own components' insumo facts.
    const componentInsumoFacts = new Map<string, Insumo>();
    if (componentInsumoIds.length) {
      const componentInsumos = await insumoRepository
        .createQueryBuilder('componentInsumo')
        .where('componentInsumo.tenant_id = :tenantId', { tenantId })
        .andWhere('componentInsumo.id IN (:...componentInsumoIds)', {
          componentInsumoIds,
        })
        .getMany();
      const eligibleInsumoIds = new Set(
        componentInsumos
          .filter((insumo) => insumo.tenant_id === tenantId)
          .map((insumo) => insumo.id),
      );
      if (componentInsumoIds.some((id) => !eligibleInsumoIds.has(id))) {
        throw new BadRequestException(
          'Recipe version component insumo is not eligible for inbound sync',
        );
      }
      for (const insumo of componentInsumos) {
        componentInsumoFacts.set(insumo.id, insumo);
        // The POS hydrator rejects an empty `uom`, so an authority row can
        // never be emitted with one: fail closed naming the insumo instead
        // of letting the terminal guess between purchase and consumption.
        if (!insumo.consumptionUom || !insumo.consumptionUom.trim()) {
          throw new BadRequestException(
            `Recipe version component insumo ${insumo.id} has no consumption UOM and is not eligible for inbound sync`,
          );
        }
      }
    }

    return items.map((rv) => {
      const versionComponents = (componentsByVersionId.get(rv.id) ?? []).sort(
        (left, right) => left.id.localeCompare(right.id),
      );
      const versionInsumoIds = [
        ...new Set(
          versionComponents
            .filter((detail) => detail.ingredient_type !== 'SUB_RECIPE')
            .map((detail) => detail.insumo_id),
        ),
      ].sort((left, right) => left.localeCompare(right));
      return {
        id: rv.id,
        // Components link to this immutable identity, never to a mutable Recipe row.
        recipeVersionId: rv.id,
        tenantId: rv.tenant_id,
        productId: rv.product_id,
        recipeDocumentId: rv.pos_document_id ?? null,
        productName: rv.product_name ?? null,
        versionNumber: rv.version_number,
        isActive: rv.is_active,
        publicationState: RecipePublicationState.PUBLISHED,
        effectiveAt: rv.fecha_inicio_vigencia,
        effectiveUntil: rv.fecha_fin_vigencia ?? null,
        yieldQuantity: Number(rv.yield_quantity),
        technicalShrinkPct: Number(rv.technical_shrink_pct),
        versionNote: rv.version_note ?? null,
        publishedAt: rv.published_at ?? null,
        posCreatedAt: rv.pos_created_at ?? null,
        origin: rv.origin ?? RecipeOrigin.MANUAL,
        suggestionState: rv.suggestion_state ?? RecipeSuggestionState.CONFIRMED,
        createdAt: rv.created_at,
        components: versionComponents.map((detail, componentOrdinal) => ({
          id: detail.id,
          tenantId: detail.tenant_id,
          recipeVersionId: detail.recipe_version_id,
          componentOrdinal,
          insumoId: detail.insumo_id,
          quantityPerSaleUnit: Number(detail.quantity),
          grossQuantity: Number(detail.gross_quantity),
          technicalShrinkPct: Number(detail.technical_shrink_pct),
          ingredientName: detail.ingredient_name ?? null,
          ingredientType: detail.ingredient_type,
          componentUom: detail.component_uom ?? null,
          referenceVersionId: detail.reference_version_id ?? null,
        })),
        insumos: versionInsumoIds.map((insumoId) => {
          const insumo = componentInsumoFacts.get(insumoId);
          // Unreachable: the eligibility gate above already threw for any
          // insumo missing from the tenant set.
          if (!insumo) {
            throw new InternalServerErrorException(
              `Recipe version component insumo ${insumoId} is missing from the fetched authority set`,
            );
          }
          // Identity facts only: stock, averageCost and par levels stay in
          // the incremental `insumos` delta.
          //
          // R28 (M4.1): the LIVE state travels with the closure too. The
          // terminal resolves an effect against these rows, and an effect
          // that points at a DEACTIVATED insumo must not apply (the SOHO
          // guarantee, D6). Without the state the terminal sees every
          // insumo as active and applies an effect the cloud refuses — a
          // divergence the sale carries as RECIPE_DEVIATION_MISMATCH.
          return {
            id: insumo.id,
            tenantId: insumo.tenant_id,
            name: insumo.name,
            uom: insumo.consumptionUom,
            isActive: insumo.is_active,
            negativeStockPolicy: insumo.negativeStockPolicy,
          };
        }),
      };
    });
  }

  /**
   * Issue #489 D4: validates the alert cursor a caller sent. `null` means
   * absent — legacy mode. The DTO enforces the same shape at the HTTP
   * boundary; this re-validation keeps direct (non-pipe) callers, e.g.
   * terminal priming, from smuggling a malformed watermark into the query.
   */
  private parseAlertCursor(alertCursor?: string): string | null {
    if (alertCursor === undefined || alertCursor === null) {
      return null;
    }
    if (!/^\d{1,19}$/.test(alertCursor.trim())) {
      throw new BadRequestException(
        'alertCursor must be a decimal sequence watermark (0 to 19 digits)',
      );
    }
    return alertCursor.trim();
  }

  /**
   * One-way cloud-to-POS projection of `forensic_alerts` (ST-05, issue #314).
   * The table carries a tenant RLS policy (issue #512 T3 slice 7), so tenant
   * isolation comes from the bound transaction, the explicit `tenant_id`
   * predicate, and FORCED RLS. The read must ride the bound transaction
   * manager: without one there is no repository to read through (the entity
   * is deliberately not registered forFeature — no module owns it), and an
   * unbound pooled read would bypass tenant isolation. Every production
   * caller (inbound controller, terminal priming) supplies one. Lifecycle
   * state is reported, never fabricated: `resolved_at` is handed over
   * verbatim for the terminal to derive status from.
   *
   * Issue #489 (D2-D4): the incremental cursor is the durable, unique
   * `change_seq` assignment sequence, no longer `created_at` alone.
   * - Cursor mode (`alertCursor` present): strict `change_seq > :alertCursor`
   *   ordered `change_seq ASC` — a stable total order where rows sharing a
   *   timestamp are neither skipped nor replayed, and NO `sinceVersion`
   *   filtering (a backfilled alert with an older `created_at` must still be
   *   delivered). The returned cursor is the last delivered `change_seq`, or
   *   the request cursor echoed when the page is empty.
   * - Legacy mode (`alertCursor` absent, for not-yet-updated POS): the
   *   existing INCLUSIVE `created_at >= :sinceDate` filter, now with the
   *   deterministic `created_at ASC, id ASC` order; the returned cursor is
   *   "0" so the client's next cursor pull replays the history losslessly.
   */
  private async fetchAlertDeltas(
    tenantId: string,
    sinceDate: Date | null,
    alertCursor: string | null,
    entityManager?: EntityManager,
  ): Promise<{ alerts: InboundSyncForensicAlertDto[]; alertCursor: string }> {
    if (!entityManager) {
      return { alerts: [], alertCursor: alertCursor ?? '0' };
    }
    const forensicAlertRepository = entityManager.getRepository(ForensicAlert);
    const qb = forensicAlertRepository
      .createQueryBuilder('alert')
      .where('alert.tenant_id = :tenantId', { tenantId });

    if (alertCursor !== null) {
      // Strict comparison on purpose (D3): change_seq is unique, so an alert
      // is either strictly ahead of the cursor (deliver) or at/below it
      // (already delivered) — overlap is impossible and a retry is exactly
      // the same page.
      qb.andWhere('alert.change_seq > :alertCursor', { alertCursor });
      qb.orderBy('alert.change_seq', 'ASC');
    } else {
      if (sinceDate) {
        // Legacy mode (D4): inclusive on purpose — the terminal applies each
        // delta insert-if-absent, so an alert already delivered re-inserts
        // nothing and overlap is idempotent, while a strict comparison would
        // silently drop an alert created exactly at the watermark.
        qb.andWhere('alert.created_at >= :sinceDate', { sinceDate });
      }
      // Legacy order is a deterministic total order (D2): rows sharing a
      // created_at are separated by id, never by the database's arbitrary
      // return order.
      qb.orderBy('alert.created_at', 'ASC').addOrderBy('alert.id', 'ASC');
    }

    const items = await qb.getMany();
    const alerts = items.map((a) => ({
      id: a.id,
      alertType: a.alert_type,
      severity: a.severity,
      message: a.message,
      actorRole: a.actor_role ?? null,
      status: a.lifecycle_status ?? (a.resolved_at ? 'resolved' : 'active'),
      acknowledgedAt: a.acknowledged_at ?? null,
      resolvedAt: a.resolved_at ?? null,
      createdAt: a.created_at,
    }));
    return {
      alerts,
      // D4: the continuation cursor is the last delivered change_seq in
      // cursor mode (the request cursor echoed when the page is empty), and
      // "0" in legacy mode so the next cursor pull replays from the start.
      alertCursor:
        alertCursor !== null
          ? items.length > 0
            ? String(items[items.length - 1].change_seq)
            : alertCursor
          : '0',
    };
  }

  private async fetchUserDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncUserDto[]> {
    // Issue #581: `users` is a direct:SIUD RLS-forced table, so the read
    // must ride a tenant-bound transaction manager, same as
    // fetchProductDeltas. All production callers (the inbound controller's
    // runInTenantTransaction handler and terminal priming) supply one;
    // failing closed beats silently reading through a pooled, unbound
    // connection that returns zero rows under a NOBYPASSRLS role.
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound user sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const userRepository = entityManager.getRepository(User);
    const qb = userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.security_profile', 'security_profile')
      .addSelect('security_profile.pin_hash')
      .where('user.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere(
        '(user.updated_at > :sinceDate OR security_profile.updated_at > :sinceDate)',
        { sinceDate },
      );
    }

    const items = await qb.getMany();
    return items.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email ?? null,
      role: u.role,
      tenantId: u.tenant_id,
      isActive: u.is_active,
      createdAt: u.created_at,
      updatedAt: u.updated_at,
      securityProfile: u.security_profile
        ? {
            isPinEnabled: u.security_profile.is_pin_enabled,
            isTotpEnabled: u.security_profile.is_totp_enabled,
            pinHash: u.security_profile.pin_hash ?? null,
          }
        : null,
    }));
  }

  /**
   * Slice 5d (finding M1): loyalty programs with their embedded reward
   * closure. Both `loyalty_programs` and `loyalty_rewards` are
   * tenant-protected, so the reads must ride the tenant-bound transaction
   * manager; a missing manager fails closed with a 500 instead of silently
   * reading through a pooled, unbound connection.
   *
   * Shape: one `loyaltyPrograms` key with rewards embedded per program. The
   * incremental cursor matches a program when the program row itself OR any
   * of its rewards changed after `sinceDate`; the returned program then
   * carries its FULL current reward set (not just changed rewards), because
   * the POS upserts rewards with conflict-replace and re-delivery is
   * idempotent, while a partially delivered reward set would leave the
   * terminal applying an inconsistent program.
   */
  private async fetchLoyaltyProgramDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncLoyaltyProgramDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound loyalty program sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const loyaltyProgramRepository =
      entityManager.getRepository(LoyaltyProgram);
    const qb = loyaltyProgramRepository
      .createQueryBuilder('program')
      .where('program.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      // A reward edit is a program change for sync purposes even when the
      // program row itself is untouched.
      qb.andWhere(
        `(program.updated_at > :sinceDate OR EXISTS (
        SELECT 1 FROM loyalty_rewards reward_cursor
        WHERE reward_cursor.tenant_id = program.tenant_id
          AND reward_cursor.loyalty_program_id = program.id
          AND reward_cursor.updated_at > :sinceDate
      ))`,
        { sinceDate },
      );
    }

    const items = await qb.getMany();
    if (!items.length) {
      return [];
    }

    const programIds = items.map((program) => program.id);
    const rewardRepository = entityManager.getRepository(RewardDefinition);
    const rewards = await rewardRepository
      .createQueryBuilder('reward')
      .where('reward.tenant_id = :tenantId', { tenantId })
      .andWhere('reward.loyalty_program_id IN (:...programIds)', {
        programIds,
      })
      .orderBy('reward.presentation_order', 'ASC')
      .addOrderBy('reward.id', 'ASC')
      .getMany();
    const rewardsByProgramId = new Map<string, RewardDefinition[]>();
    for (const reward of rewards) {
      const matching = rewardsByProgramId.get(reward.loyalty_program_id) ?? [];
      matching.push(reward);
      rewardsByProgramId.set(reward.loyalty_program_id, matching);
    }

    return items.map((program) => ({
      id: program.id,
      tenantId: program.tenant_id,
      name: program.name,
      programType: program.program_type,
      status: program.status,
      startsAt: program.starts_at ?? null,
      endsAt: program.ends_at ?? null,
      earningRule: program.earning_rule,
      eligibilityRule: program.eligibility_rule,
      configVersion: program.config_version,
      createdAt: program.created_at,
      updatedAt: program.updated_at,
      rewards: (rewardsByProgramId.get(program.id) ?? []).map((reward) =>
        this.toLoyaltyRewardDto(reward),
      ),
    }));
  }

  /**
   * T7 (arch §13.5): derives the tagged Loyalty configuration stream records
   * from the ALREADY-FETCHED real rows — one PROGRAM_UPSERT per program (with
   * its reward closure embedded, the fail-closed delivery property) and one
   * REWARD_UPSERT per reward. Never fabricated: an empty tenant yields an
   * empty stream.
   */
  private toLoyaltyConfigRecords(
    programs: InboundSyncLoyaltyProgramDto[],
  ): InboundSyncLoyaltyConfigRecord[] {
    const records: InboundSyncLoyaltyConfigRecord[] = [];
    for (const program of programs) {
      records.push({ type: 'PROGRAM_UPSERT', payload: program });
      for (const reward of program.rewards ?? []) {
        records.push({ type: 'REWARD_UPSERT', payload: reward });
      }
    }
    return records;
  }

  private toLoyaltyRewardDto(
    reward: RewardDefinition,
  ): InboundSyncLoyaltyRewardDto {
    return {
      id: reward.id,
      tenantId: reward.tenant_id,
      loyaltyProgramId: reward.loyalty_program_id,
      name: reward.name,
      description: reward.description ?? null,
      rewardType: reward.reward_type,
      costUnits: reward.cost_units,
      benefitConfig: reward.benefit_config,
      status: reward.status,
      startsAt: reward.starts_at ?? null,
      endsAt: reward.ends_at ?? null,
      presentationOrder: reward.presentation_order,
      configVersion: reward.config_version,
      createdAt: reward.created_at,
      updatedAt: reward.updated_at,
    };
  }

  /**
   * Slice 5d (finding M2): promotions delta. `promotions` is
   * tenant-protected — require the bound manager, same as
   * fetchProductDeltas.
   */
  private async fetchPromotionDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncPromotionDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound promotion sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const promotionRepository = entityManager.getRepository(Promotion);
    const qb = promotionRepository
      .createQueryBuilder('promotion')
      .where('promotion.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('promotion.updated_at > :sinceDate', { sinceDate });
    }

    const items = await qb.getMany();
    return items.map((p) => ({
      id: p.id,
      tenantId: p.tenant_id,
      name: p.name,
      type: p.type,
      targetProductId: p.target_product_id ?? null,
      targetCategoryId: p.target_category_id ?? null,
      // Convenio: without this the device cannot bind the discount to the
      // selected customer and the engine silently skips the promotion.
      targetCustomerId: p.target_customer_id ?? null,
      code: p.code ?? null,
      restrictionType: p.restriction_type ?? null,
      usedCount: p.used_count ?? 0,
      // Issue #947: without the cap the device cannot stop applying an
      // exhausted code; the backend's conditional UPDATE stays the
      // authority.
      maxUses: p.max_uses ?? null,
      // Issue #1136 (S8/T5): the cap window rides the delta so the POS
      // mirror evaluates the count inside the CURRENT window (D7:
      // America/Managua calendar truncation, GREATEST with the audited
      // window start). The backend gate stays the authority; this is the
      // mirror the offline terminal evaluates against (S12).
      maxUsesPeriod: p.max_uses_period ?? null,
      maxUsesWindowStartedAt:
        p.max_uses_window_started_at?.toISOString() ?? null,
      buyQuantity: p.buy_quantity,
      getQuantity: p.get_quantity,
      discountValue: Number(p.discount_value),
      minOrderAmount: Number(p.min_order_amount),
      daysOfWeek: p.days_of_week ?? null,
      startTime: p.start_time ?? null,
      endTime: p.end_time ?? null,
      // `bigint` columns surface as strings through the driver: coerce back
      // to the epoch-millis number the POS entity stores.
      startDate: p.start_date != null ? Number(p.start_date) : null,
      endDate: p.end_date != null ? Number(p.end_date) : null,
      priority: p.priority,
      isStackable: p.is_stackable,
      isActive: p.is_active,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    }));
  }

  /**
   * Slice 5d (finding M3): customers delta. `customers` is
   * tenant-protected — require the bound manager, same as
   * fetchProductDeltas.
   */
  private async fetchCustomerDeltas(
    tenantId: string,
    sinceDate: Date | null,
    entityManager?: EntityManager,
  ): Promise<InboundSyncCustomerDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound customer sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const customerRepository = entityManager.getRepository(Customer);
    const qb = customerRepository
      .createQueryBuilder('customer')
      .where('customer.tenant_id = :tenantId', { tenantId });

    if (sinceDate) {
      qb.andWhere('customer.updated_at > :sinceDate', { sinceDate });
    }

    const items = await qb.getMany();
    return items.map((c) => ({
      id: c.id,
      tenantId: c.tenant_id,
      name: c.name,
      taxId: c.tax_id ?? null,
      phone: c.phone ?? null,
      email: c.email ?? null,
      address: c.address ?? null,
      customerType: c.customer_type ?? null,
      pointsBalance: Number(c.points_balance),
      isActive: c.is_active,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    }));
  }

  /**
   * Modifier-groups delta: every group of the tenant with its FULL option
   * closure. These three modifier builders deliberately take NO `sinceDate`
   * and return the COMPLETE tenant state on every sync, gated only by the
   * request type: the attachment tables use HARD DELETE on detach, so an
   * incremental `created_at > since` read could never propagate a removal —
   * the detached row no longer exists to be seen. The tables are small
   * (dozens to hundreds of rows per tenant), so a full snapshot per request
   * is the correct delta semantics here. Inactive groups and options are
   * shipped too: the POS mirrors soft-deletes from tombstones instead of
   * guessing.
   */
  private async fetchModifierGroupDeltas(
    tenantId: string,
    entityManager?: EntityManager,
  ): Promise<InboundSyncModifierGroupDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound modifier group sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const groups = await entityManager
      .getRepository(ModifierGroup)
      .createQueryBuilder('group')
      .where('group.tenant_id = :tenantId', { tenantId })
      .orderBy('group.sort_order', 'ASC')
      .addOrderBy('group.name', 'ASC')
      .addOrderBy('group.id', 'ASC')
      .getMany();
    // One batched read for the whole tenant's options (no N+1), grouped in
    // memory by their parent id.
    const options = await entityManager
      .getRepository(ModifierOption)
      .createQueryBuilder('option')
      .where('option.tenant_id = :tenantId', { tenantId })
      .orderBy('option.sort_order', 'ASC')
      .addOrderBy('option.name', 'ASC')
      .addOrderBy('option.id', 'ASC')
      .getMany();
    const optionsByGroupId = new Map<string, InboundSyncModifierOptionDto[]>();
    for (const option of options) {
      const list = optionsByGroupId.get(option.group_id) ?? [];
      list.push({
        id: option.id,
        groupId: option.group_id,
        name: option.name,
        // `numeric` columns surface as strings through the driver.
        priceDelta: Number(option.price_delta),
        isDefault: option.is_default,
        sortOrder: option.sort_order,
        isActive: option.is_active,
        // R28: the inventory effect travels with the option so the POS can
        // resolve the demand of the line. `NONE` (the default) means the
        // option is price-only, exactly as before R28 — an old terminal
        // simply ignores these fields.
        inventoryEffect: option.inventory_effect ?? 'NONE',
        effectInsumoId: option.effect_insumo_id ?? null,
        effectTargetInsumoId: option.effect_target_insumo_id ?? null,
        effectQuantity:
          option.effect_quantity === null ||
          option.effect_quantity === undefined
            ? null
            : Number(option.effect_quantity),
        effectFactor:
          option.effect_factor === null || option.effect_factor === undefined
            ? null
            : Number(option.effect_factor),
      });
      optionsByGroupId.set(option.group_id, list);
    }
    return groups.map((group) => ({
      id: group.id,
      name: group.name,
      minSelected: group.min_selected,
      maxSelected: group.max_selected,
      allowQuantities: group.allow_quantities,
      sortOrder: group.sort_order,
      isActive: group.is_active,
      options: optionsByGroupId.get(group.id) ?? [],
    }));
  }

  /**
   * Category-attachment delta: full snapshot (see fetchModifierGroupDeltas
   * for why no `sinceDate`). Each row embeds the resolved catalog `code` of
   * its category (`catalog_type = 'SALES_PRODUCT_CATEGORY'`). A join row
   * whose catalog row is missing is impossible via FK, but if it ever
   * happens the row is skipped with a warn — a fabricated code would be
   * worse than a missing attachment.
   */
  private async fetchCategoryModifierGroupDeltas(
    tenantId: string,
    entityManager?: EntityManager,
  ): Promise<InboundSyncCategoryModifierGroupDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound category modifier group sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const attachments = await entityManager
      .getRepository(CategoryModifierGroup)
      .createQueryBuilder('attachment')
      .where('attachment.tenant_id = :tenantId', { tenantId })
      .orderBy('attachment.sort_order', 'ASC')
      .addOrderBy('attachment.id', 'ASC')
      .getMany();
    if (attachments.length === 0) {
      return [];
    }
    // One batched catalog read for the whole page (no N+1).
    const catalogValueIds = [
      ...new Set(attachments.map((attachment) => attachment.catalog_value_id)),
    ];
    const catalogRows = await entityManager
      .getRepository(CatalogValue)
      .createQueryBuilder('catalog')
      .where('catalog.tenant_id = :tenantId', { tenantId })
      .andWhere('catalog.id IN (:...catalogValueIds)', { catalogValueIds })
      .getMany();
    const codeByCatalogValueId = new Map(
      catalogRows.map((row) => [row.id, row.code]),
    );
    const result: InboundSyncCategoryModifierGroupDto[] = [];
    for (const attachment of attachments) {
      const code = codeByCatalogValueId.get(attachment.catalog_value_id);
      if (!code) {
        this.logger.warn(
          `Skipping category modifier attachment ${attachment.id} for tenant ${tenantId}: catalog value ${attachment.catalog_value_id} has no catalog row`,
        );
        continue;
      }
      result.push({
        id: attachment.id,
        catalogValueId: attachment.catalog_value_id,
        catalogCode: code,
        groupId: attachment.group_id,
        sortOrder: attachment.sort_order,
      });
    }
    return result;
  }

  /**
   * Product-attachment delta: full snapshot (see fetchModifierGroupDeltas
   * for why no `sinceDate`).
   */
  private async fetchProductModifierGroupDeltas(
    tenantId: string,
    entityManager?: EntityManager,
  ): Promise<InboundSyncProductModifierGroupDto[]> {
    if (!entityManager) {
      throw new InternalServerErrorException(
        'Inbound product modifier group sync requires a tenant-bound transaction manager (app.tenant_id binding)',
      );
    }
    const attachments = await entityManager
      .getRepository(ProductModifierGroup)
      .createQueryBuilder('attachment')
      .where('attachment.tenant_id = :tenantId', { tenantId })
      .orderBy('attachment.sort_order', 'ASC')
      .addOrderBy('attachment.id', 'ASC')
      .getMany();
    return attachments.map((attachment) => ({
      id: attachment.id,
      productId: attachment.product_id,
      groupId: attachment.group_id,
      sortOrder: attachment.sort_order,
    }));
  }
}
