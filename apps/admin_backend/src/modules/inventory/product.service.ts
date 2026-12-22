import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  Product,
  ProductInventoryPolicy,
  ProductType,
} from './entities/product.entity';
import { Insumo, InsumoCatalogKind } from './entities/insumo.entity';
import { Recipe } from './entities/recipe.entity';
import { RecipeVersion } from './entities/recipe-version.entity';
import { CatalogValue } from '../catalog/entities/catalog-value.entity';
import { CATALOG_TYPE } from '../catalog/catalog-type';
import {
  UnconfiguredConversionError,
  validateInsumoConversion,
} from './uom-catalog';
import { ProductInventoryMappingService } from './services/product-inventory-mapping.service';
import { ProductInventoryMappingVersion } from './entities/product-inventory-mapping-version.entity';
import { UpdateProductInventoryMappingDto } from './dto/update-product-inventory-mapping.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ChangeLogService } from '../audit/change-log.service';

export type ProductWithResalePackaging = Product & {
  purchaseUom?: string | null;
  conversionFactor?: number | null;
};

export interface AuditUser {
  userId: string;
  userEmail?: string;
}

/**
 * §17.6 flexible search (odd/tasks/no-uuid-inputs.md slice S3): the search
 * must be tolerant of case, accents and partial matches across several
 * columns — never an exact id or name. The accent fold is done in SQL with
 * `translate(lower(col), …)`, so NO extension (unaccent) and NO migration
 * are needed; the TS helper below is its exact mirror, char for char, so
 * the bound term and the folded columns always agree. Any change to one
 * side must change both.
 */
const ACCENT_SEARCH_FROM = 'áàäâãéèëêíìïîóòöôõúùüûñç';
const ACCENT_SEARCH_TO = 'aaaaaeeeeiiiiooooouuuunc';

/** SQL-side fold of a column: lower() then the same 24-char accent table. */
function accentFoldSql(column: string): string {
  return `translate(lower(${column}), '${ACCENT_SEARCH_FROM}', '${ACCENT_SEARCH_TO}')`;
}

/** TS-side mirror of accentFoldSql: lowercase + the same 24-char table. */
export function normalizeSearchTerm(term: string): string {
  const lowered = term.toLowerCase();
  return lowered.replace(
    /[áàäâãéèëêíìïîóòöôõúùüûñç]/g,
    (ch) => ACCENT_SEARCH_TO[ACCENT_SEARCH_FROM.indexOf(ch)] ?? ch,
  );
}

@Injectable()
export class ProductService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly changeLogService: ChangeLogService,
    private readonly mappingService?: ProductInventoryMappingService,
  ) {}

  private requireTenant(tenantId: string): string {
    const normalized = tenantId.trim();
    if (!normalized) {
      throw new UnauthorizedException('Tenant context is required');
    }
    return normalized;
  }

  private async withTenantContext<T>(
    tenantId: string,
    operation: (
      repo: Repository<Product>,
      manager: EntityManager,
    ) => Promise<T>,
  ): Promise<T> {
    const normalizedTenantId = this.requireTenant(tenantId);
    const queryRunner = this.dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      await queryRunner.query("SELECT set_config('app.tenant_id', $1, true)", [
        normalizedTenantId,
      ]);
      const tenantRepo = queryRunner.manager.getRepository(Product);
      const result = await operation(tenantRepo, queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async list(
    tenantId: string,
    productType?: ProductType,
    includeInactive = false,
  ): Promise<ProductWithResalePackaging[]> {
    return this.withTenantContext(tenantId, async (repo, manager) => {
      const where: Record<string, unknown> = {
        tenant_id: this.requireTenant(tenantId),
      };
      if (productType) {
        where.product_type = productType;
      }
      if (!includeInactive) {
        where.is_active = true;
      }
      const rows = await repo.find({
        where,
        order: { name: 'ASC' },
      });
      return this.attachResalePackaging(
        manager,
        this.requireTenant(tenantId),
        rows,
      );
    });
  }

  async listPaginated(params: {
    tenantId: string;
    productType?: ProductType;
    includeInactive?: boolean;
    page: number;
    pageSize: number;
    search?: string;
    sortBy?: string;
    sortOrder?: 'ASC' | 'DESC';
  }): Promise<{
    data: Product[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    return this.withTenantContext(params.tenantId, async (repo, manager) => {
      const qb = repo.createQueryBuilder('p');
      qb.where('p.tenant_id = :tenantId', {
        tenantId: this.requireTenant(params.tenantId),
      });

      if (params.productType) {
        qb.andWhere('p.product_type = :productType', {
          productType: params.productType,
        });
      }

      if (!params.includeInactive) {
        qb.andWhere('p.is_active = true');
      }

      if (params.search && params.search.trim().length > 0) {
        // §17.6: flexible search — both sides folded, so 'cafe', 'Café' and
        // 'CAFÉ' all match «Café de Olla». Partial match preserved by the
        // %…% wrapper. Before this change the predicate was plain ILIKE on
        // name/uom, which is case-insensitive and partial but NOT
        // accent-tolerant ('cafe' ILIKE '%café%' is false).
        qb.andWhere(
          `(${accentFoldSql('p.name')} ILIKE :search OR ${accentFoldSql('p.uom')} ILIKE :search)`,
          { search: `%${normalizeSearchTerm(params.search.trim())}%` },
        );
      }

      const allowedSortColumns: Record<string, string> = {
        name: 'p.name',
        sellPrice: 'p.sellPrice',
        stock: 'p.stock',
        createdAt: 'p.created_at',
      };
      const sortCol =
        (params.sortBy && allowedSortColumns[params.sortBy]) || 'p.name';
      const sortDir = params.sortOrder === 'DESC' ? 'DESC' : 'ASC';
      qb.orderBy(sortCol, sortDir);

      const skip = (params.page - 1) * params.pageSize;
      qb.skip(skip).take(params.pageSize);

      const [rawData, total] = await qb.getManyAndCount();
      const data = await this.attachResalePackaging(
        manager,
        this.requireTenant(params.tenantId),
        rawData,
      );
      const totalPages = Math.max(1, Math.ceil(total / params.pageSize));

      return {
        data,
        total,
        page: params.page,
        pageSize: params.pageSize,
        totalPages,
      };
    });
  }

  async findOne(
    id: string,
    tenantId: string,
  ): Promise<ProductWithResalePackaging> {
    return this.withTenantContext(tenantId, async (repo, manager) => {
      const normalizedTenantId = this.requireTenant(tenantId);
      const row = await repo.findOne({
        where: {
          id,
          tenant_id: normalizedTenantId,
        },
      });
      if (!row) {
        throw new NotFoundException(`Product ${id} not found`);
      }
      const [hydrated] = await this.attachResalePackaging(
        manager,
        normalizedTenantId,
        [row],
      );
      return hydrated;
    });
  }

  private async attachResalePackaging(
    manager: EntityManager,
    tenantId: string,
    products: Product[],
  ): Promise<ProductWithResalePackaging[]> {
    const directIds = products
      .filter((p) => p.inventory_policy === ProductInventoryPolicy.DIRECT_STOCK)
      .map((p) => p.id);
    if (directIds.length === 0) {
      return products;
    }

    const backingInsumos = await manager.getRepository(Insumo).find({
      where: {
        tenant_id: tenantId,
        managedProductId: In(directIds),
      },
      select: {
        managedProductId: true,
        purchaseUom: true,
        conversionFactor: true,
      },
    });
    const byProductId = new Map(
      backingInsumos
        .filter((i): i is typeof i & { managedProductId: string } =>
          Boolean(i.managedProductId),
        )
        .map((i) => [i.managedProductId, i]),
    );

    return products.map((product) => {
      const backing = byProductId.get(product.id);
      if (!backing) return product;
      return {
        ...product,
        purchaseUom: backing.purchaseUom,
        conversionFactor: Number(backing.conversionFactor ?? 1),
      };
    });
  }

  private async provisionOrSyncBackingResaleInsumo(
    manager: EntityManager,
    tenantId: string,
    product: Product,
    packaging?: { purchaseUom?: string; conversionFactor?: number },
  ): Promise<Insumo> {
    const insumoRepo = manager.getRepository(Insumo);
    let insumo = await insumoRepo.findOne({
      where: {
        tenant_id: tenantId,
        managedProductId: product.id,
      },
    });

    const isPreviouslyDefaultOneToOne =
      insumo !== null &&
      insumo.purchaseUom === insumo.consumptionUom &&
      Number(insumo.conversionFactor ?? 1) === 1;
    const effectivePurchaseUom =
      packaging?.purchaseUom?.trim() ||
      (insumo && !isPreviouslyDefaultOneToOne
        ? insumo.purchaseUom
        : product.uom);
    const effectiveConversionFactor =
      packaging?.conversionFactor !== undefined
        ? Number(packaging.conversionFactor)
        : insumo
          ? Number(insumo.conversionFactor ?? 1)
          : 1;

    const hasExplicitPackaging =
      packaging?.purchaseUom !== undefined ||
      packaging?.conversionFactor !== undefined;
    if (hasExplicitPackaging) {
      const tenantUoms = await manager.getRepository(CatalogValue).find({
        where: { tenant_id: tenantId, catalog_type: CATALOG_TYPE.UOM },
        select: { code: true },
      });
      try {
        validateInsumoConversion(
          effectivePurchaseUom,
          product.uom,
          effectiveConversionFactor,
          { tenantUomCodes: tenantUoms.map((u) => u.code) },
        );
      } catch (error) {
        if (error instanceof UnconfiguredConversionError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }
    }

    if (!insumo) {
      insumo = insumoRepo.create({
        tenant_id: tenantId,
        managedProductId: product.id,
        catalogKind: InsumoCatalogKind.PRODUCT_RESALE,
        name: product.name,
        purchaseUom: effectivePurchaseUom,
        consumptionUom: product.uom,
        conversionFactor: effectiveConversionFactor,
        is_perishable: product.is_perishable,
        warehouse_id: product.warehouse_id ?? null,
        is_active: product.is_active,
        stock: product.stock ?? 0,
        existenciaActual: product.stock ?? 0,
        averageCost: product.averageCost ?? 0,
      });
    } else {
      insumo.catalogKind = InsumoCatalogKind.PRODUCT_RESALE;
      insumo.name = product.name;
      insumo.purchaseUom = effectivePurchaseUom;
      insumo.consumptionUom = product.uom;
      insumo.conversionFactor = effectiveConversionFactor;
      insumo.is_perishable = product.is_perishable;
      insumo.warehouse_id = product.warehouse_id ?? null;
      insumo.is_active = product.is_active;
    }

    return insumoRepo.save(insumo);
  }

  async create(
    tenantId: string,
    dto: CreateProductDto,
    user?: AuditUser,
  ): Promise<ProductWithResalePackaging> {
    const requestedPolicy =
      dto.inventory_policy ??
      dto.inventoryPolicy ??
      ProductInventoryPolicy.NOT_TRACKED;

    if (
      requestedPolicy === ProductInventoryPolicy.DIRECT_STOCK &&
      dto.product_type !== ProductType.SIMPLE
    ) {
      throw new BadRequestException(
        `inventory_policy DIRECT_STOCK is only allowed for SIMPLE products (received ${dto.product_type})`,
      );
    }

    const result = await this.withTenantContext(
      tenantId,
      async (repo, manager) => {
        const normalizedTenantId = this.requireTenant(tenantId);

        const row = repo.create({
          tenant_id: normalizedTenantId,
          name: dto.name.trim(),
          uom: dto.uom.trim(),
          product_type: dto.product_type,
          inventory_policy: requestedPolicy,
          category_code: dto.category_code?.trim() ?? null,
          warehouse_id: dto.warehouse_id?.trim() ?? null,
          is_perishable: dto.is_perishable ?? false,
          stock: dto.stock ?? 0,
          averageCost: dto.averageCost ?? 0,
          sellPrice: dto.sellPrice ?? 0,
          is_active: dto.is_active ?? true,
          image_url: dto.image_url ?? null,
        });
        let saved = await repo.save(row);

        let backingInsumo: Insumo | null = null;
        if (saved.inventory_policy === ProductInventoryPolicy.DIRECT_STOCK) {
          backingInsumo = await this.provisionOrSyncBackingResaleInsumo(
            manager,
            normalizedTenantId,
            saved,
            {
              purchaseUom: dto.purchaseUom,
              conversionFactor: dto.conversionFactor,
            },
          );
          if (this.mappingService) {
            await this.mappingService.supersede(
              {
                tenantId: normalizedTenantId,
                productId: saved.id,
                insumoId: backingInsumo.id,
                effectiveAt: new Date(),
              },
              manager,
            );
          }
          const mirroredStock = Number(backingInsumo.stock ?? 0);
          const mirroredCost = Number(backingInsumo.averageCost ?? 0);
          if (
            Number(saved.stock ?? 0) !== mirroredStock ||
            Number(saved.averageCost ?? 0) !== mirroredCost
          ) {
            saved.stock = mirroredStock;
            saved.averageCost = mirroredCost;
            saved = await repo.save(saved);
          }
        }

        return backingInsumo
          ? {
              ...saved,
              purchaseUom: backingInsumo.purchaseUom,
              conversionFactor: Number(backingInsumo.conversionFactor ?? 1),
            }
          : saved;
      },
    );

    if (user) {
      await this.changeLogService.log({
        tenantId,
        actor: { userId: user.userId },
        userEmail: user.userEmail,
        action: 'CREATE',
        targetType: 'product',
        targetId: result.id,
        changes: {
          name: result.name,
          product_type: result.product_type,
          ...(result.image_url ? { image_url: '[IMAGE]' } : {}),
        },
      });
    }

    return result;
  }

  async update(
    id: string,
    tenantId: string,
    dto: UpdateProductDto,
    user?: AuditUser,
  ): Promise<ProductWithResalePackaging> {
    const result = await this.withTenantContext(
      tenantId,
      async (repo, manager) => {
        const normalizedTenantId = this.requireTenant(tenantId);
        const row = await repo.findOne({
          where: {
            id,
            tenant_id: normalizedTenantId,
          },
        });
        if (!row) {
          throw new NotFoundException(`Product ${id} not found`);
        }

        const previousPolicy =
          row.inventory_policy ?? ProductInventoryPolicy.NOT_TRACKED;
        const requestedPolicy = dto.inventory_policy ?? dto.inventoryPolicy;
        const nextProductType = dto.product_type ?? row.product_type;
        const nextPolicy = requestedPolicy ?? previousPolicy;

        if (nextPolicy === ProductInventoryPolicy.DIRECT_STOCK) {
          if (nextProductType !== ProductType.SIMPLE) {
            throw new BadRequestException(
              `inventory_policy DIRECT_STOCK is only allowed for SIMPLE products (product ${id} is ${nextProductType})`,
            );
          }
          const existingRecipe = await manager.getRepository(Recipe).findOne({
            where: { productId: id, tenant_id: normalizedTenantId },
          });
          if (existingRecipe) {
            throw new BadRequestException(
              `Product ${id} already has an associated recipe; cannot use DIRECT_STOCK`,
            );
          }
          const activeRecipeVersion = await manager
            .getRepository(RecipeVersion)
            .findOne({
              where: {
                product_id: id,
                tenant_id: normalizedTenantId,
                is_active: true,
              },
            });
          if (activeRecipeVersion) {
            throw new BadRequestException(
              `Product ${id} already has an active recipe version; cannot use DIRECT_STOCK`,
            );
          }
        }

        const changes: Record<string, unknown> = {};
        if (dto.name !== undefined) {
          changes.name = { from: row.name, to: dto.name.trim() };
          row.name = dto.name.trim();
        }
        if (dto.uom !== undefined) {
          changes.uom = { from: row.uom, to: dto.uom.trim() };
          row.uom = dto.uom.trim();
        }
        if (dto.product_type !== undefined) {
          changes.product_type = {
            from: row.product_type,
            to: dto.product_type,
          };
          row.product_type = dto.product_type;
        }
        if (requestedPolicy !== undefined) {
          changes.inventory_policy = {
            from: previousPolicy,
            to: requestedPolicy,
          };
          row.inventory_policy = requestedPolicy;
        }
        if (dto.category_code !== undefined) {
          changes.category_code = {
            from: row.category_code,
            to: dto.category_code?.trim() ?? null,
          };
          row.category_code = dto.category_code?.trim() ?? null;
        }
        if (dto.warehouse_id !== undefined) {
          changes.warehouse_id = {
            from: row.warehouse_id,
            to: dto.warehouse_id?.trim() ?? null,
          };
          row.warehouse_id = dto.warehouse_id?.trim() ?? null;
        }
        if (dto.is_perishable !== undefined) {
          changes.is_perishable = {
            from: row.is_perishable,
            to: dto.is_perishable,
          };
          row.is_perishable = dto.is_perishable;
        }
        if (dto.sellPrice !== undefined) {
          changes.sellPrice = { from: row.sellPrice, to: dto.sellPrice };
          row.sellPrice = dto.sellPrice;
        }
        if (dto.is_active !== undefined) {
          changes.is_active = { from: row.is_active, to: dto.is_active };
          row.is_active = dto.is_active;
        }
        if (dto.image_url !== undefined) {
          changes.image_url = { from: row.image_url, to: dto.image_url };
          row.image_url = dto.image_url;
        }

        let saved = await repo.save(row);

        let backingInsumo: Insumo | null = null;
        if (saved.inventory_policy === ProductInventoryPolicy.DIRECT_STOCK) {
          backingInsumo = await this.provisionOrSyncBackingResaleInsumo(
            manager,
            normalizedTenantId,
            saved,
            {
              purchaseUom: dto.purchaseUom,
              conversionFactor: dto.conversionFactor,
            },
          );
          if (this.mappingService) {
            await this.mappingService.supersede(
              {
                tenantId: normalizedTenantId,
                productId: saved.id,
                insumoId: backingInsumo.id,
                effectiveAt: new Date(),
              },
              manager,
            );
          }
          const mirroredStock = Number(backingInsumo.stock ?? 0);
          const mirroredCost = Number(backingInsumo.averageCost ?? 0);
          if (
            Number(saved.stock ?? 0) !== mirroredStock ||
            Number(saved.averageCost ?? 0) !== mirroredCost
          ) {
            saved.stock = mirroredStock;
            saved.averageCost = mirroredCost;
            saved = await repo.save(saved);
          }
        } else if (
          previousPolicy === ProductInventoryPolicy.DIRECT_STOCK &&
          saved.inventory_policy === ProductInventoryPolicy.NOT_TRACKED &&
          this.mappingService
        ) {
          await this.mappingService.deactivate(
            normalizedTenantId,
            saved.id,
            manager,
          );
        }

        return {
          saved: backingInsumo
            ? {
                ...saved,
                purchaseUom: backingInsumo.purchaseUom,
                conversionFactor: Number(backingInsumo.conversionFactor ?? 1),
              }
            : saved,
          changes,
        };
      },
    );

    if (user && Object.keys(result.changes).length > 0) {
      await this.changeLogService.log({
        tenantId,
        actor: { userId: user.userId },
        userEmail: user.userEmail,
        action: 'UPDATE',
        targetType: 'product',
        targetId: id,
        changes: result.changes,
      });
    }

    return result.saved;
  }

  /**
   * Soft-deactivate (never hard-delete) to preserve historical references.
   */
  async deactivate(
    id: string,
    tenantId: string,
    user?: AuditUser,
  ): Promise<void> {
    await this.withTenantContext(tenantId, async (repo) => {
      const row = await repo.findOne({
        where: {
          id,
          tenant_id: this.requireTenant(tenantId),
        },
      });
      if (!row) {
        throw new NotFoundException(`Product ${id} not found`);
      }
      row.is_active = false;
      await repo.save(row);
    });

    if (user) {
      await this.changeLogService.log({
        tenantId,
        actor: { userId: user.userId },
        userEmail: user.userEmail,
        action: 'DEACTIVATE',
        targetType: 'product',
        targetId: id,
      });
    }
  }

  /**
   * #518 R1: Wire the create/supersede path for resale inventory mapping.
   * Validates:
   * 1. Product exists under tenant.
   * 2. Insumo exists under tenant.
   * 3. Product is not a recipe-bearing type (COMPOUND, PREPARED) and has no active recipe.
   * Then calls ProductInventoryMappingService.supersede().
   */
  async updateInventoryMapping(
    productId: string,
    tenantId: string,
    dto: UpdateProductInventoryMappingDto,
  ): Promise<ProductInventoryMappingVersion> {
    const normalizedTenant = this.requireTenant(tenantId);
    const normalizedInsumoId = dto.insumoId?.trim();

    return await this.withTenantContext(
      normalizedTenant,
      async (productRepo) => {
        const product = await productRepo.findOne({
          where: { id: productId, tenant_id: normalizedTenant },
        });
        if (!product) {
          throw new NotFoundException(`Product ${productId} not found`);
        }

        if (
          product.product_type === ProductType.COMPOUND ||
          product.product_type === ProductType.PREPARED
        ) {
          throw new BadRequestException(
            `Cannot map insumo to product of type ${product.product_type}: recipe-bearing products use BOMs, not direct resale mappings`,
          );
        }

        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        try {
          const insumoRepo = queryRunner.manager.getRepository(Insumo);
          const insumo = await insumoRepo.findOne({
            where: { id: normalizedInsumoId, tenant_id: normalizedTenant },
          });
          if (!insumo) {
            throw new NotFoundException(
              `Insumo ${normalizedInsumoId} not found under tenant ${normalizedTenant}`,
            );
          }

          const recipeRepo = queryRunner.manager.getRepository(Recipe);
          const existingRecipe = await recipeRepo.findOne({
            where: { productId: productId, tenant_id: normalizedTenant },
          });
          if (existingRecipe) {
            throw new BadRequestException(
              `Product ${productId} already has an associated recipe; cannot create direct resale mapping`,
            );
          }
        } finally {
          await queryRunner.release();
        }

        if (!this.mappingService) {
          throw new BadRequestException(
            'ProductInventoryMappingService is not available',
          );
        }

        if (product.inventory_policy !== ProductInventoryPolicy.DIRECT_STOCK) {
          product.inventory_policy = ProductInventoryPolicy.DIRECT_STOCK;
          await productRepo.save(product);
        }

        return await this.mappingService.supersede({
          tenantId: normalizedTenant,
          productId,
          insumoId: normalizedInsumoId,
          effectiveAt: new Date(),
        });
      },
    );
  }
}
