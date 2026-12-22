import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  FindOptionsWhere,
  In,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { runInTenantTransaction } from '../../core/database/tenant-transaction';
import {
  RecipeOrigin,
  RecipePublicationState,
  RecipeSuggestionState,
  RecipeVersion,
} from './entities/recipe-version.entity';
import { RecipeDetail } from './entities/recipe-detail.entity';
import { Insumo } from './entities/insumo.entity';
import { Product, ProductType } from './entities/product.entity';
import { UomConversion } from './entities/uom-conversion.entity';
import { SyncRecipeVersionDocumentDto } from './dto/sync-recipe-version-document.dto';
import { RecipeSuggestionListItemDto } from './dto/recipe-version-response.dto';
import { UomConversionCalculator } from './uom-conversion-calculator';
import { resolveUom } from './uom-catalog';

const SCALE_4 = 4;
const POSTGRES_UNIQUE_VIOLATION = '23505';
const round4 = (value: number): number => Number(value.toFixed(SCALE_4));

// Issue #611: only product types the consumption side actually reads may
// carry a recipe. The cloud recipe branch in SaleInventoryOutcomeService
// admits exactly PREPARED | COMPOUND (SIMPLE yields noImpact without an
// explicit insumo mapping), so this set is derived from the same ProductType
// enum to keep the write-side guard and the read-side branch in agreement.
// Single source of truth for the predicate remains the ProductType enum; if
// the outcome service ever widens its branch, this constant must move with
// it (ideally into a shared helper next to the entity).
const RECIPE_ALLOWED_PRODUCT_TYPES: readonly ProductType[] = [
  ProductType.COMPOUND,
  ProductType.PREPARED,
];

export interface RecipeComponentInput {
  insumoId: string;
  grossQuantity: number;
  technicalShrinkPct: number;
  /**
   * R6 (H3): the dashboard sends the component's type, unit and sub-recipe
   * reference; the route used to drop all three, so every component was
   * persisted as INSUMO with a NULL component_uom and a sub-recipe became an
   * insumo that the live sale path could not consume.
   */
  ingredientType?: 'INSUMO' | 'SUB_RECIPE';
  componentUom?: string | null;
  referenceVersionId?: string | null;
  /**
   * Display name of the ingredient at publish time. OPTIONAL and only a
   * fallback: the server resolves the authoritative name from the referenced
   * insumo/product (see `resolveComponentIdentities`). The dashboard used to
   * be the only writer of this snapshot, and it never wrote it — the column
   * stayed NULL and the next edit round-tripped NULL as "" into a
   * `@IsNotEmpty` DTO (400 `components.N.ingredientName should not be
   * empty`). The name is a SNAPSHOT of business data, so the server is its
   * only trustworthy source.
   */
  ingredientName?: string | null;
}

/**
 * One row of the Recetas grid: a product that has an ACTIVE PUBLISHED
 * recipe, with the figures the card renders.
 */
export interface ActiveRecipeSummary {
  productId: string;
  productName: string;
  productUom: string | null;
  recipeVersionId: string;
  versionNumber: number;
  componentCount: number;
  yieldQuantity: number;
  technicalShrinkPct: number;
  versionNote: string | null;
  effectiveAt: Date | null;
}

export interface IngestPosVersionInput {
  tenantId: string;
  dto: SyncRecipeVersionDocumentDto;
}

export interface IngestPosVersionResult {
  recipeVersionId: string;
  replaced: boolean;
}

interface ResolvedRecipeComponent {
  ingredientId: string;
  ingredientName: string;
  ingredientType: string;
  grossQuantity: number;
  grossQuantityInBase: number;
  technicalShrinkPct: number;
  componentUom: string | null;
  referenceVersionId: string | null;
}

interface PreparedRecipeVersionIngestion {
  tenantId: string;
  dto: SyncRecipeVersionDocumentDto;
  yieldQuantity: number;
  publishedAt: Date | null;
  posCreatedAt: Date | null;
}

interface QueryFailedDriverError {
  code?: string;
}

@Injectable()
export class RecipeService {
  constructor(
    @InjectRepository(RecipeVersion)
    private readonly recipeVersionRepo: Repository<RecipeVersion>,
    @InjectRepository(RecipeDetail)
    private readonly recipeDetailRepo: Repository<RecipeDetail>,
    private readonly uomConversionCalculator: UomConversionCalculator,
    private readonly dataSource: DataSource,
  ) {}

  async createNewVersion(input: {
    tenantId: string;
    productId: string;
    components: RecipeComponentInput[];
    yieldQuantity: number;
    technicalShrinkPct: number;
    versionNote?: string | null;
    effectiveAt?: Date;
  }): Promise<RecipeVersion> {
    const yieldQuantity = round4(input.yieldQuantity);
    if (!Number.isFinite(yieldQuantity) || yieldQuantity <= 0) {
      throw new BadRequestException('yieldQuantity must be > 0 after rounding');
    }

    // Issue #512 slice 2 part A: the draft->active handoff (deactivate prior
    // active version, insert version, insert details) rides one tenant-bound
    // transaction. The context binding happens before the first protected
    // access and repositories resolve from the bound manager. Under FORCE
    // RLS an unbound access would fail closed (zero rows / error), never
    // leak across tenants; the tenant_id predicates stay as defense in
    // depth, not as an RLS substitute.
    return runInTenantTransaction(
      this.dataSource,
      input.tenantId,
      async (manager) => {
        const recipeVersionRepo = manager.getRepository(RecipeVersion);
        const recipeDetailRepo = manager.getRepository(RecipeDetail);

        // Issue #611: type guard rides the same tenant-bound transaction as
        // the write below — no unbound read, no check/write divergence window.
        await this.assertProductTypeSupportsRecipe(
          manager,
          input.tenantId,
          input.productId,
        );

        // R14 (V3): the cycle guard lived only in the POS ingest path, so the
        // dashboard route persisted A -> B -> A (2x 201) and the failure only
        // surfaced at consumption time. Same guard, same transaction, before
        // any write.
        for (const component of input.components) {
          if (component.ingredientType === 'SUB_RECIPE') {
            await this.assertNoCircularDependency(
              manager,
              input.tenantId,
              input.productId,
              component.insumoId,
            );
          }
        }

        const activeVersion = await recipeVersionRepo.findOne({
          where: {
            tenant_id: input.tenantId,
            product_id: input.productId,
            is_active: true,
          },
          order: { version_number: 'DESC' },
        });

        if (activeVersion) {
          activeVersion.is_active = false;
          activeVersion.fecha_fin_vigencia = input.effectiveAt ?? new Date();
          await recipeVersionRepo.save(activeVersion);
        }

        const nextVersionNumber = activeVersion
          ? activeVersion.version_number + 1
          : 1;

        const version = recipeVersionRepo.create({
          tenant_id: input.tenantId,
          product_id: input.productId,
          version_number: nextVersionNumber,
          is_active: true,
          fecha_inicio_vigencia: input.effectiveAt ?? new Date(),
          yield_quantity: yieldQuantity,
          technical_shrink_pct: round4(input.technicalShrinkPct),
          version_note: input.versionNote ?? null,
        });

        const savedVersion = await recipeVersionRepo.save(version);

        // The ingredient name and the default unit are RESOLVED server-side
        // from the referenced insumo / sub-recipe product. The client copy is
        // only a fallback (see `RecipeComponentInput.ingredientName`).
        const identities = await this.resolveComponentIdentities(
          manager,
          input.tenantId,
          input.components,
        );

        const details: RecipeDetail[] = [];
        for (const component of input.components) {
          const identity = identities.get(component.insumoId);
          const ingredientName =
            identity?.name ?? component.ingredientName?.trim() ?? '';

          if (!ingredientName) {
            // The referenced insumo/product is gone AND the client sent no
            // name: the snapshot would be a nameless row, which the next edit
            // cannot render and the DTO cannot accept. Fail loudly instead.
            throw new BadRequestException(
              `El ingrediente ${component.insumoId} no existe en este tenant o no tiene nombre; no se puede guardar la receta.`,
            );
          }

          const ingredientType = component.ingredientType ?? 'INSUMO';
          const effectiveComponentUom =
            ingredientType === 'SUB_RECIPE'
              ? component.componentUom?.trim() || null
              : component.componentUom?.trim() ||
                identity?.consumptionUom ||
                null;

          // P1-8: convert componentUom into the insumo's consumptionUom via
          // tenant UomConversion or universal platform catalog anchors.
          let grossQuantityInBase = round4(component.grossQuantity);
          if (
            ingredientType !== 'SUB_RECIPE' &&
            effectiveComponentUom &&
            identity?.consumptionUom &&
            effectiveComponentUom !== identity.consumptionUom
          ) {
            const insumo = await manager.getRepository(Insumo).findOne({
              where: { id: component.insumoId, tenant_id: input.tenantId },
            });
            if (insumo) {
              grossQuantityInBase = await this.resolveGrossQuantityInBase(
                manager,
                insumo,
                effectiveComponentUom,
                component.grossQuantity,
                ingredientName,
              );
            }
          }

          // P0-1: RecipeDetail.quantity is physical consumption for one sold unit.
          // technicalShrinkPct is already included inside grossQuantity, so we
          // deduct grossQuantityInBase / yieldQuantity to match CostCalculatorService.
          const consumptionQuantity = round4(
            grossQuantityInBase / yieldQuantity,
          );

          details.push(
            recipeDetailRepo.create({
              tenant_id: input.tenantId,
              recipe_version_id: savedVersion.id,
              insumo_id: component.insumoId,
              ingredient_name: ingredientName,
              gross_quantity: round4(component.grossQuantity),
              technical_shrink_pct: round4(component.technicalShrinkPct),
              quantity: consumptionQuantity,
              ingredient_type: ingredientType,
              component_uom: effectiveComponentUom,
              reference_version_id: component.referenceVersionId ?? null,
            }),
          );
        }

        await recipeDetailRepo.save(details);

        return savedVersion;
      },
    );
  }

  /**
   * Resolve the authoritative display identity of every component:
   * the referenced insumo (or, for a sub-recipe, the referenced product) and
   * the insumo's own consumption unit.
   *
   * Runs inside the tenant-bound transaction of `createNewVersion`, so the
   * reads are authorized by the same RLS context as the writes and a
   * cross-tenant reference resolves to nothing.
   */
  private async resolveComponentIdentities(
    manager: EntityManager,
    tenantId: string,
    components: RecipeComponentInput[],
  ): Promise<Map<string, { name: string; consumptionUom: string | null }>> {
    const identities = new Map<
      string,
      { name: string; consumptionUom: string | null }
    >();

    const insumoIds = components
      .filter((c) => c.ingredientType !== 'SUB_RECIPE')
      .map((c) => c.insumoId);
    const productIds = components
      .filter((c) => c.ingredientType === 'SUB_RECIPE')
      .map((c) => c.insumoId);

    const [insumos, products] = await Promise.all([
      insumoIds.length > 0
        ? manager.getRepository(Insumo).find({
            where: { tenant_id: tenantId, id: In(insumoIds) },
          })
        : Promise.resolve([] as Insumo[]),
      productIds.length > 0
        ? manager.getRepository(Product).find({
            where: { tenant_id: tenantId, id: In(productIds) },
          })
        : Promise.resolve([] as Product[]),
    ]);

    for (const insumo of insumos) {
      identities.set(insumo.id, {
        name: insumo.name,
        consumptionUom: insumo.consumptionUom ?? null,
      });
    }
    for (const product of products) {
      identities.set(product.id, {
        name: product.name,
        consumptionUom: null,
      });
    }

    return identities;
  }

  /**
   * Every product that has an ACTIVE PUBLISHED recipe version, with the
   * figures the Recetas grid needs: version number, ingredient count, yield
   * and the product's own UoM.
   *
   * The grid used to ask for the active recipe of the SELECTED product only,
   * so every other card claimed "no recipe" (and offered "Crear Receta" for a
   * product that already had one). One query for the whole tenant replaces
   * that per-card guess.
   */
  async listActiveRecipeSummaries(
    tenantId: string,
  ): Promise<ActiveRecipeSummary[]> {
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const versions = await manager.getRepository(RecipeVersion).find({
          where: {
            tenant_id: tenantId,
            is_active: true,
            publication_state: RecipePublicationState.PUBLISHED,
          },
          order: { product_id: 'ASC' },
        });

        if (versions.length === 0) {
          return [];
        }

        const versionIds = versions.map((v) => v.id);
        const details = await manager.getRepository(RecipeDetail).find({
          where: { tenant_id: tenantId, recipe_version_id: In(versionIds) },
          select: { recipe_version_id: true },
        });
        const componentCountByVersion = new Map<string, number>();
        for (const detail of details) {
          componentCountByVersion.set(
            detail.recipe_version_id,
            (componentCountByVersion.get(detail.recipe_version_id) ?? 0) + 1,
          );
        }

        const products = await manager.getRepository(Product).find({
          where: {
            tenant_id: tenantId,
            id: In(versions.map((v) => v.product_id)),
          },
          select: { id: true, name: true, uom: true },
        });
        const productById = new Map(products.map((p) => [p.id, p]));

        return versions.map((version) => {
          const product = productById.get(version.product_id);
          return {
            productId: version.product_id,
            productName:
              product?.name ?? version.product_name ?? version.product_id,
            productUom: product?.uom ?? null,
            recipeVersionId: version.id,
            versionNumber: version.version_number,
            componentCount: componentCountByVersion.get(version.id) ?? 0,
            yieldQuantity: Number(version.yield_quantity ?? 1),
            technicalShrinkPct: Number(version.technical_shrink_pct ?? 0),
            versionNote: version.version_note ?? null,
            effectiveAt: version.fecha_inicio_vigencia ?? null,
          };
        });
      },
    );
  }

  async findActiveVersion(
    tenantId: string,
    productId: string,
  ): Promise<RecipeVersion | null> {
    // Issue #512 slice 2 part A: bound read (fail closed, not leak, under
    // FORCE RLS when unbound).
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      manager.getRepository(RecipeVersion).findOne({
        where: {
          tenant_id: tenantId,
          product_id: productId,
          is_active: true,
          publication_state: RecipePublicationState.PUBLISHED,
        },
        order: { version_number: 'DESC' },
      }),
    );
  }

  /**
   * Round-2 §17.6 slice S3: every version of one product, newest first, for
   * the SUB_RECIPE "Versión de Referencia" selector. Recipe versions are
   * historical references (rows are never deleted), so the selector lists
   * ALL of them — an unpublished or deactivated version is still a legitimate
   * reference for a sub-recipe that was built against it. Selected columns
   * only: the selector needs identity, version number, vigencia and the
   * note, never the full recipe body.
   */
  async listProductVersions(
    tenantId: string,
    productId: string,
  ): Promise<RecipeVersion[]> {
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      manager.getRepository(RecipeVersion).find({
        where: { tenant_id: tenantId, product_id: productId },
        order: { version_number: 'DESC' },
        select: {
          id: true,
          product_id: true,
          version_number: true,
          is_active: true,
          version_note: true,
          fecha_inicio_vigencia: true,
          fecha_fin_vigencia: true,
          published_at: true,
        },
      }),
    );
  }

  async publishDraftVersion(
    tenantId: string,
    recipeVersionId: string,
  ): Promise<RecipeVersion> {
    // Issue #512 slice 2 part A: draft publication reads the draft,
    // deactivates the prior active version and saves the published draft in
    // one tenant-bound transaction with repositories resolved from the bound
    // manager, preserving the draft/active lifecycle semantics.
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const recipeVersionRepo = manager.getRepository(RecipeVersion);

        const draft = await recipeVersionRepo.findOne({
          where: { id: recipeVersionId, tenant_id: tenantId },
        });

        if (!draft) {
          throw new NotFoundException(
            `Recipe version ${recipeVersionId} not found`,
          );
        }

        if (
          draft.publication_state === RecipePublicationState.PUBLISHED &&
          draft.is_active
        ) {
          return draft;
        }

        // Issue #611: the draft is about to become the live recipe, so the
        // product type is validated inside this same tenant-bound
        // transaction, before the prior active version is deactivated.
        await this.assertProductTypeSupportsRecipe(
          manager,
          tenantId,
          draft.product_id,
        );

        // Deactivate prior active version for this product
        const priorActive = await recipeVersionRepo.findOne({
          where: {
            tenant_id: tenantId,
            product_id: draft.product_id,
            is_active: true,
          },
          order: { version_number: 'DESC' },
        });

        if (priorActive && priorActive.id !== draft.id) {
          priorActive.is_active = false;
          priorActive.fecha_fin_vigencia = new Date();
          await recipeVersionRepo.save(priorActive);
        }

        draft.is_active = true;
        draft.publication_state = RecipePublicationState.PUBLISHED;
        draft.suggestion_state = RecipeSuggestionState.CONFIRMED;
        draft.published_at = new Date();
        draft.fecha_inicio_vigencia = draft.fecha_inicio_vigencia ?? new Date();

        return recipeVersionRepo.save(draft);
      },
    );
  }

  async listPendingTemplateSuggestions(
    tenantId: string,
  ): Promise<RecipeSuggestionListItemDto[]> {
    // #523 T4: the review step's read side. Template suggestions are recipe
    // versions with origin INDUSTRY_TEMPLATE still in DRAFT state; without
    // this list there is no way to obtain a recipeVersionId, so the publish
    // route is unreachable from a UI. Every read rides the tenant-bound
    // transaction and carries the tenant_id predicate (defense in depth
    // under FORCE RLS), so another tenant's rows can never leak.
    return runInTenantTransaction(this.dataSource, tenantId, (manager) =>
      this.loadPendingSuggestions(manager, tenantId),
    );
  }

  private async loadPendingSuggestions(
    manager: EntityManager,
    tenantId: string,
  ): Promise<RecipeSuggestionListItemDto[]> {
    const recipeVersionRepo = manager.getRepository(RecipeVersion);
    const recipeDetailRepo = manager.getRepository(RecipeDetail);

    const drafts = await recipeVersionRepo.find({
      where: {
        tenant_id: tenantId,
        origin: RecipeOrigin.INDUSTRY_TEMPLATE,
        publication_state: RecipePublicationState.DRAFT,
      },
      order: { created_at: 'DESC' },
    });

    if (drafts.length === 0) {
      return [];
    }

    const draftIds = drafts.map((draft) => draft.id);
    const draftProductIds = [...new Set(drafts.map((d) => d.product_id))];

    const details = await recipeDetailRepo.find({
      where: { tenant_id: tenantId, recipe_version_id: In(draftIds) },
    });
    const componentCounts = new Map<string, number>();
    for (const detail of details) {
      componentCounts.set(
        detail.recipe_version_id,
        (componentCounts.get(detail.recipe_version_id) ?? 0) + 1,
      );
    }

    const activePublished = await recipeVersionRepo.find({
      where: {
        tenant_id: tenantId,
        product_id: In(draftProductIds),
        is_active: true,
        publication_state: RecipePublicationState.PUBLISHED,
      },
    });
    const productsWithActivePublished = new Set(
      activePublished.map((version) => version.product_id),
    );

    return drafts.map((draft) => ({
      recipeVersionId: draft.id,
      productId: draft.product_id,
      productName: draft.product_name ?? '',
      versionNumber: draft.version_number,
      componentCount: componentCounts.get(draft.id) ?? 0,
      hasActivePublishedVersion: productsWithActivePublished.has(
        draft.product_id,
      ),
    }));
  }

  async getSnapshot(
    recipeVersionId: string,
    tenantId: string,
    productId?: string,
  ): Promise<{
    recipeVersion: RecipeVersion;
    components: RecipeDetail[];
  }> {
    // Issue #512 slice 2 part A: snapshot reads (version + components) ride
    // one tenant-bound transaction; unbound access under FORCE RLS fails
    // closed (zero rows / error), it is not a cross-tenant leak.
    return runInTenantTransaction(
      this.dataSource,
      tenantId,
      async (manager) => {
        const recipeVersion = await manager
          .getRepository(RecipeVersion)
          .findOne({
            where: { id: recipeVersionId, tenant_id: tenantId },
          });

        if (!recipeVersion) {
          throw new NotFoundException(
            `Recipe version ${recipeVersionId} not found`,
          );
        }

        if (productId && recipeVersion.product_id !== productId) {
          throw new BadRequestException(
            `Recipe version ${recipeVersionId} does not belong to product ${productId}`,
          );
        }

        const components = await manager.getRepository(RecipeDetail).find({
          where: {
            recipe_version_id: recipeVersion.id,
            tenant_id: tenantId,
          },
          order: { insumo_id: 'ASC' },
        });

        return { recipeVersion, components };
      },
    );
  }

  /**
   * R4 (S7): the components of a product's active PUBLISHED recipe, which is
   * what the recursive BOM explosion needs to descend through a SUB_RECIPE
   * component (a component whose `insumo_id` is another product's id).
   *
   * A missing active recipe is a DATA error, not an empty recipe: the parent
   * recipe references a product that cannot be consumed. Throwing names it
   * instead of silently dropping the sub-recipe's ingredients.
   */
  async getComponentsForActiveProduct(
    tenantId: string,
    productId: string,
  ): Promise<RecipeDetail[]> {
    const version = await this.findActiveVersion(tenantId, productId);
    if (!version) {
      throw new NotFoundException(
        `Product ${productId} does not have an active published recipe required by a SUB_RECIPE component`,
      );
    }

    const { components } = await this.getSnapshot(
      version.id,
      tenantId,
      productId,
    );

    return components;
  }

  /**
   * Ingest a POS recipe-version document posted to
   * `POST /inventory/recipes/versions`.
   *
   * Scope (this cleanup slice):
   * - INSUMO components are persisted tenant-scoped. SUB_RECIPE components are
   *   rejected with `BadRequestException` (full multi-level versioned BOM
   *   ingestion is deferred — rejecting is the safe, non-corrupting choice).
   * - `componentUom` (when present) is validated against the insumo base
   *   consumption UOM or a registered positive conversion; incompatible or
   *   missing `componentUom` values are rejected to avoid silent stock-unit
   *   corruption.
   * - Read-only catalog gate (issue #899): the terminal is never a catalog
   *   writer. A pos_document_id never ingested for the tenant is rejected
   *   with `ForbiddenException` (machine code `CATALOG_READ_ONLY_TERMINAL`);
   *   only replays of already-stored documents drain through the idempotent
   *   replace path below.
   * - Idempotent by (tenant_id, pos_document_id): reposting the same document
   *   transactionally replaces the version snapshot + details without
   *   duplicating rows and without deleting prior versions (DGI/audit).
   * - `RecipeDetail.quantity` is normalized to per-sold-unit consumption
   *   `gross * (1 - shrink / 100) / yield` so `BomExplosionService.explode`
   *   (quantity * orderQuantity) yields the correct consumed stock.
   */
  async ingestPosVersion(
    input: IngestPosVersionInput,
  ): Promise<IngestPosVersionResult> {
    const { tenantId, dto } = input;

    const normalizedYieldQuantity = round4(dto.yieldQuantity);
    if (
      !Number.isFinite(normalizedYieldQuantity) ||
      normalizedYieldQuantity <= 0
    ) {
      throw new BadRequestException('yieldQuantity must be > 0 after rounding');
    }

    this.assertVersionShrink(dto.technicalShrinkPct, 'version');

    if (dto.components.length === 0) {
      throw new BadRequestException(
        'Recipe version requires at least one component',
      );
    }

    // Resolve INSUMO components + validate UOM inside the tenant-bound
    // transaction (issue #512 slice 1 part A): every touch of `products` and
    // `insumos` must ride the bound manager, so the validation reads moved
    // from the pooled pre-read phase into `persistPosVersion`.
    const preparedInput: PreparedRecipeVersionIngestion = {
      tenantId,
      dto,
      yieldQuantity: normalizedYieldQuantity,
      publishedAt: this.parseDate(dto.publishedAt),
      posCreatedAt: this.parseDate(dto.createdAt),
    };

    try {
      return await this.persistPosVersion(preparedInput);
    } catch (error) {
      if (!this.isUniqueViolation(error)) {
        throw error;
      }

      // Issue #512 slice 2 part A: the error-recovery lookup is also a
      // protected access, so it rides its own tenant-bound transaction
      // instead of the pooled repository.
      const existing = await runInTenantTransaction(
        this.dataSource,
        tenantId,
        (manager) =>
          manager.getRepository(RecipeVersion).findOne({
            where: {
              tenant_id: tenantId,
              pos_document_id: dto.id,
            },
          }),
      );

      if (!existing) {
        throw error;
      }

      if (existing.product_id !== dto.productId) {
        throw new BadRequestException(
          `Recipe version document ${dto.id} already exists for product ${existing.product_id}, not ${dto.productId}`,
        );
      }

      return this.persistPosVersion(preparedInput);
    }
  }

  private async persistPosVersion(
    input: PreparedRecipeVersionIngestion,
  ): Promise<IngestPosVersionResult> {
    const where: FindOptionsWhere<RecipeVersion> = {
      tenant_id: input.tenantId,
      pos_document_id: input.dto.id,
    };

    // Issue #512 slice 1 part A: one tenant-bound transaction covers the
    // pessimistic product lock, the validation reads (`products`, `insumos`,
    // `uom_conversions`), and every version write. The binding is issued
    // before the first access, and the lock stays the first row-level
    // statement exactly as before.
    return runInTenantTransaction(
      this.dataSource,
      input.tenantId,
      async (manager) => {
        // runInTenantTransaction has already bound the transaction-local
        // tenant context on this manager before the first access.
        await this.lockProductForVersionIngestion(
          manager,
          input.tenantId,
          input.dto.productId,
        );

        await this.assertProductExistsForTenant(
          manager,
          input.tenantId,
          input.dto.productId,
        );
        const resolvedComponents = await this.resolveAndValidateComponents(
          input.tenantId,
          input.dto,
          manager,
        );

        const existing = await manager.findOne(RecipeVersion, { where });

        if (!existing) {
          // Issue #899 (BOH read-only catalog): the terminal is never a
          // catalog writer. This endpoint is only fed by the POS background
          // sync pass, so a pos_document_id that was never ingested for the
          // tenant is by definition a terminal-originated catalog write.
          // Recipe versions are managed from the Dashboard; only replays of
          // already-stored documents drain through the replace path below so
          // already-queued terminal documents do not poison the sync loop.
          throw new ForbiddenException(
            'CATALOG_READ_ONLY_TERMINAL: Recipe versions are managed from the Dashboard; the POS terminal cannot create catalog data.',
          );
        }

        return this.replaceExistingVersion(
          manager,
          existing,
          input,
          resolvedComponents,
        );
      },
    );
  }

  private async lockProductForVersionIngestion(
    manager: EntityManager,
    tenantId: string,
    productId: string,
  ): Promise<void> {
    const lockedProduct = await manager
      .createQueryBuilder(Product, 'product')
      .setLock('pessimistic_write')
      .where('product.id = :productId', { productId })
      .andWhere('product.tenant_id = :tenantId', { tenantId })
      .getOne();

    if (!lockedProduct) {
      throw new BadRequestException(
        `Product ${productId} not found for tenant`,
      );
    }
  }

  private async replaceExistingVersion(
    manager: EntityManager,
    existing: RecipeVersion,
    input: PreparedRecipeVersionIngestion,
    resolvedComponents: ResolvedRecipeComponent[],
  ): Promise<IngestPosVersionResult> {
    if (existing.product_id !== input.dto.productId) {
      throw new BadRequestException(
        `Recipe version document ${input.dto.id} already exists for product ${existing.product_id}, not ${input.dto.productId}`,
      );
    }

    // A POS document ID becomes immutable authority once it is published or
    // effective. Legacy/ambiguous state is rejected rather than guessed as a
    // draft; only an explicitly unpublished, inactive draft may be edited.
    if (
      existing.publication_state !== RecipePublicationState.DRAFT ||
      existing.published_at !== null ||
      existing.is_active === true
    ) {
      throw new BadRequestException(
        `Recipe version document ${input.dto.id} is published or effective and cannot be replaced`,
      );
    }

    existing.product_name = input.dto.productName;
    existing.version_number = input.dto.versionNumber;
    existing.yield_quantity = input.yieldQuantity;
    existing.technical_shrink_pct = round4(input.dto.technicalShrinkPct);
    existing.version_note = input.dto.versionNote ?? null;
    existing.pos_created_at = input.posCreatedAt;
    existing.published_at = input.publishedAt;
    existing.fecha_inicio_vigencia =
      input.publishedAt ?? existing.fecha_inicio_vigencia ?? new Date();

    await manager.save(RecipeVersion, existing);
    await manager.delete(RecipeDetail, {
      recipe_version_id: existing.id,
      tenant_id: input.tenantId,
    });
    await this.saveRecipeDetails(
      manager,
      existing.id,
      input,
      resolvedComponents,
    );

    return {
      recipeVersionId: existing.id,
      replaced: true,
    };
  }

  private async saveRecipeDetails(
    manager: EntityManager,
    recipeVersionId: string,
    input: PreparedRecipeVersionIngestion,
    resolvedComponents: ResolvedRecipeComponent[],
  ): Promise<void> {
    const details = resolvedComponents.map((component) =>
      manager.create(RecipeDetail, {
        tenant_id: input.tenantId,
        recipe_version_id: recipeVersionId,
        insumo_id: component.ingredientId,
        gross_quantity: round4(component.grossQuantity),
        technical_shrink_pct: round4(component.technicalShrinkPct),
        quantity: round4(component.grossQuantityInBase / input.yieldQuantity),
        ingredient_name: component.ingredientName,
        ingredient_type: component.ingredientType,
        component_uom: component.componentUom ?? null,
        reference_version_id: component.referenceVersionId ?? null,
      }),
    );

    await manager.save(RecipeDetail, details);
  }

  private assertVersionShrink(value: number, label: string): void {
    if (!Number.isFinite(value) || value < 0 || value >= 100) {
      throw new BadRequestException(
        `technicalShrinkPct for ${label} must be >= 0 and < 100`,
      );
    }
  }

  private parseDate(value: string | null | undefined): Date | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    return parsed;
  }

  /**
   * Issue #611: a recipe version must never become live on a product no
   * consumption branch reads. Both consumption branches key off
   * `product.product_type`; only PREPARED | COMPOUND reach the recipe branch
   * in SaleInventoryOutcomeService. Must be called inside the caller's
   * tenant-bound transaction so the check and the write see the same data.
   *
   * A missing product row preserves the pre-existing behaviour (the callers
   * never treated absence as an error here); only an existing row with a
   * non-recipe type is rejected.
   *
   * The message is operator-facing UI text (neutral Spanish, usted): it names
   * the product and points to the catalog fix. It must never be machine-read
   * (no reasonCode, invoice field, or snapshot payload).
   */
  private async assertProductTypeSupportsRecipe(
    manager: EntityManager,
    tenantId: string,
    productId: string,
  ): Promise<void> {
    const product = await manager.getRepository(Product).findOne({
      where: { id: productId, tenant_id: tenantId },
      select: { id: true, name: true, product_type: true },
    });

    if (!product) {
      return;
    }

    if (!RECIPE_ALLOWED_PRODUCT_TYPES.includes(product.product_type)) {
      throw new BadRequestException(
        `El producto "${product.name}" es de tipo ${product.product_type} y no admite recetas: una receta requiere un producto de tipo Compuesto o Preparado. Corrija el tipo del producto en Catálogo → tipo de producto.`,
      );
    }
  }

  private async assertProductExistsForTenant(
    manager: EntityManager,
    tenantId: string,
    productId: string,
  ): Promise<void> {
    const product = await manager.getRepository(Product).findOne({
      where: { id: productId, tenant_id: tenantId },
      select: { id: true },
    });

    if (!product) {
      throw new BadRequestException(
        `Product ${productId} not found for tenant`,
      );
    }
  }

  private async resolveAndValidateComponents(
    tenantId: string,
    dto: SyncRecipeVersionDocumentDto,
    manager: EntityManager,
  ): Promise<ResolvedRecipeComponent[]> {
    const resolved: ResolvedRecipeComponent[] = [];

    const seenIngredientIds = new Set<string>();

    for (const [index, component] of dto.components.entries()) {
      const label = `component[${index}]`;

      this.assertVersionShrink(component.technicalShrinkPct, label);
      if (
        !Number.isFinite(component.grossQuantity) ||
        component.grossQuantity <= 0
      ) {
        throw new BadRequestException(`grossQuantity for ${label} must be > 0`);
      }

      if (seenIngredientIds.has(component.ingredientId)) {
        throw new BadRequestException(
          `Duplicate ingredientId ${component.ingredientId} in recipe version`,
        );
      }
      seenIngredientIds.add(component.ingredientId);

      if (component.ingredientType === 'SUB_RECIPE') {
        const subProduct = await manager.getRepository(Product).findOne({
          where: { id: component.ingredientId, tenant_id: tenantId },
        });

        if (!subProduct) {
          throw new BadRequestException(
            `Sub-recipe product ${component.ingredientId} not found for tenant (${label})`,
          );
        }

        await this.assertNoCircularDependency(
          manager,
          tenantId,
          dto.productId,
          component.ingredientId,
        );

        resolved.push({
          ingredientId: component.ingredientId,
          ingredientName: component.ingredientName,
          ingredientType: 'SUB_RECIPE',
          grossQuantity: component.grossQuantity,
          grossQuantityInBase: component.grossQuantity,
          technicalShrinkPct: component.technicalShrinkPct,
          componentUom: component.componentUom?.trim() || null,
          referenceVersionId: component.referenceVersionId ?? null,
        });
        continue;
      }

      const insumo = await manager.getRepository(Insumo).findOne({
        where: { id: component.ingredientId, tenant_id: tenantId },
      });

      if (!insumo) {
        throw new BadRequestException(
          `Insumo ${component.ingredientId} not found for tenant (component ${label})`,
        );
      }

      const componentUom = component.componentUom?.trim() || null;
      if (!componentUom) {
        throw new BadRequestException(
          `componentUom is required for INSUMO components (${label})`,
        );
      }

      const grossQuantityInBase = await this.resolveGrossQuantityInBase(
        manager,
        insumo,
        componentUom,
        component.grossQuantity,
        label,
      );

      resolved.push({
        ingredientId: component.ingredientId,
        ingredientName: component.ingredientName,
        ingredientType: component.ingredientType,
        grossQuantity: component.grossQuantity,
        grossQuantityInBase,
        technicalShrinkPct: component.technicalShrinkPct,
        componentUom,
        referenceVersionId: component.referenceVersionId ?? null,
      });
    }

    return resolved;
  }

  private async resolveGrossQuantityInBase(
    manager: EntityManager,
    insumo: Insumo,
    componentUom: string,
    grossQuantity: number,
    label: string,
  ): Promise<number> {
    if (componentUom === insumo.consumptionUom) {
      return round4(grossQuantity);
    }

    const conversion = await manager.getRepository(UomConversion).findOne({
      where: {
        tenant_id: insumo.tenant_id,
        insumo_id: insumo.id,
        unit_name: componentUom,
      },
    });

    if (!conversion || conversion.factor <= 0) {
      // P1-8: fallback to platform universal UoM catalog when both units share
      // the same measurable dimension (mass, volume, count) and anchor factors.
      const sourceUom = resolveUom(componentUom);
      const targetUom = resolveUom(insumo.consumptionUom);
      if (
        sourceUom &&
        targetUom &&
        sourceUom.dimension === targetUom.dimension &&
        sourceUom.factorToAnchor !== null &&
        targetUom.factorToAnchor !== null &&
        targetUom.factorToAnchor > 0
      ) {
        const factor = sourceUom.factorToAnchor / targetUom.factorToAnchor;
        return this.uomConversionCalculator.toInventoryBaseQuantity(
          grossQuantity,
          factor,
        );
      }
      throw new BadRequestException(
        `componentUom '${componentUom}' is not compatible with insumo '${insumo.name}' base consumption UOM '${insumo.consumptionUom}' (no positive conversion registered) (${label})`,
      );
    }

    return this.uomConversionCalculator.toInventoryBaseQuantity(
      grossQuantity,
      Number(conversion.factor),
    );
  }

  private async assertNoCircularDependency(
    manager: EntityManager,
    tenantId: string,
    rootProductId: string,
    subRecipeProductId: string,
  ): Promise<void> {
    if (rootProductId === subRecipeProductId) {
      throw new BadRequestException(
        `Dependencia circular detectada: el producto no puede contenerse a sí mismo como sub-receta`,
      );
    }

    const visited = new Set<string>([rootProductId]);
    const queue = [subRecipeProductId];

    while (queue.length > 0) {
      const currentId = queue.shift();
      if (currentId === rootProductId) {
        throw new BadRequestException(
          `Dependencia circular detectada en receta: ${rootProductId} -> ... -> ${subRecipeProductId} -> ${rootProductId}`,
        );
      }

      if (visited.has(currentId)) {
        continue;
      }
      visited.add(currentId);

      const activeVersion = await manager.findOne(RecipeVersion, {
        where: {
          tenant_id: tenantId,
          product_id: currentId,
          is_active: true,
          publication_state: RecipePublicationState.PUBLISHED,
        },
        order: { version_number: 'DESC' },
      });
      if (activeVersion) {
        const details = await manager.find(RecipeDetail, {
          where: {
            recipe_version_id: activeVersion.id,
            tenant_id: tenantId,
            ingredient_type: 'SUB_RECIPE',
          },
        });

        for (const detail of details) {
          queue.push(detail.insumo_id);
        }
      }
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }

    const driverError = (
      error as QueryFailedError & { driverError?: QueryFailedDriverError }
    ).driverError;

    return driverError?.code === POSTGRES_UNIQUE_VIOLATION;
  }
}
