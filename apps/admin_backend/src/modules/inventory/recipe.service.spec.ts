import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../core/database/tenant-transaction';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { RecipeService } from './recipe.service';
import { RecipeVersion } from './entities/recipe-version.entity';
import { RecipeDetail } from './entities/recipe-detail.entity';
import { Insumo } from './entities/insumo.entity';
import { Product } from './entities/product.entity';
import { UomConversion } from './entities/uom-conversion.entity';
import { BomExplosionService } from './bom-explosion.service';
import { SyncRecipeVersionDocumentDto } from './dto/sync-recipe-version-document.dto';
import { UomConversionCalculator } from './uom-conversion-calculator';

const buildDto = (
  overrides: Partial<SyncRecipeVersionDocumentDto> = {},
): SyncRecipeVersionDocumentDto => ({
  id: '00000000-0000-4000-8000-000000000001',
  productId: '00000000-0000-4000-8000-000000000aaa',
  productName: 'Gallopinto',
  versionNumber: 1,
  yieldQuantity: 10,
  technicalShrinkPct: 0,
  createdAt: '2026-06-26T12:00:00.000Z',
  publishedAt: '2026-06-26T12:00:00.000Z',
  components: [
    {
      ingredientId: '00000000-0000-4000-8000-000000000ins',
      ingredientName: 'Arroz',
      ingredientType: 'INSUMO',
      grossQuantity: 5,
      technicalShrinkPct: 0,
      componentUom: 'kg',
    },
  ],
  ...overrides,
});

/**
 * Issue #899: the only documents that still drain through
 * `ingestPosVersion` are replays of already-stored drafts. Specs exercise
 * the surviving replace path through this tenant-draft fixture.
 */
const buildExistingDraft = (): Record<string, unknown> => ({
  id: 'v-existing',
  tenant_id: 'tenant-A',
  pos_document_id: buildDto().id,
  product_id: buildDto().productId,
  product_name: 'Gallopinto',
  version_number: 1,
  yield_quantity: 10,
  technical_shrink_pct: 0,
  publication_state: 'DRAFT',
  published_at: null,
  is_active: false,
  fecha_inicio_vigencia: new Date('2026-06-26T12:00:00.000Z'),
});

describe('RecipeService', () => {
  let service: RecipeService;

  const recipeVersionRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const recipeDetailRepo = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
  };

  // Issue #512 slice 1 part A: the ingest transaction resolves product /
  // insumo / UOM repositories from the tenant-bound manager, so the spec
  // keeps dedicated manager-scoped repo mocks.
  const mgrProductRepo = { findOne: jest.fn(), find: jest.fn() };
  const mgrInsumoRepo = { findOne: jest.fn(), find: jest.fn() };
  const mgrUomConversionRepo = { findOne: jest.fn() };

  /**
   * The ids a `where` clause asks for. The service resolves the component
   * identity with `In([...])`, so the mock needs the operator's value to
   * answer with a row per requested id.
   */
  const requestedIds = (where: unknown): string[] => {
    const id = (where as { id?: unknown } | undefined)?.id;
    if (typeof id === 'string') return [id];
    const value = (id as { value?: unknown } | undefined)?.value;
    return Array.isArray(value) ? (value as string[]) : [];
  };

  type CreatedRecord = Record<string, unknown>;
  const createdVersions: CreatedRecord[] = [];
  const createdDetails: CreatedRecord[] = [];
  const savedVersions: CreatedRecord[] = [];

  const productLockQueryBuilder = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
  };

  const manager = {
    findOne: jest.fn(),
    find: jest.fn(),
    query: jest.fn(),
    getRepository: jest.fn(),
    createQueryBuilder: jest.fn(() => productLockQueryBuilder),
    create: jest.fn((entity: unknown, value: CreatedRecord) => {
      if (entity === RecipeVersion) createdVersions.push(value);
      if (entity === RecipeDetail) createdDetails.push(value);
      return value;
    }),
    save: jest.fn((_entity: unknown, value: unknown) => {
      if (
        !Array.isArray(value) &&
        typeof value === 'object' &&
        value !== null
      ) {
        savedVersions.push(value as CreatedRecord);
      }
      return Promise.resolve(
        Array.isArray(value) ? value : { ...(value as object), id: 'v-new' },
      );
    }),
    delete: jest.fn(),
  };

  const dataSource = {
    transaction: jest.fn(
      <T>(cb: (m: typeof manager) => Promise<T>): Promise<T> => cb(manager),
    ),
    // Issue #512 slice 1 part A: spy on the pooled repository path so specs
    // can prove it is never used for products/insumos on bound routes.
    getRepository: jest.fn(),
  };

  const buildTestingModule = async () => {
    jest.clearAllMocks();
    createdVersions.length = 0;
    createdDetails.length = 0;
    savedVersions.length = 0;
    productLockQueryBuilder.setLock.mockClear();
    productLockQueryBuilder.where.mockClear();
    productLockQueryBuilder.andWhere.mockClear();
    productLockQueryBuilder.getOne.mockResolvedValue({
      id: buildDto().productId,
      tenant_id: 'tenant-A',
    });
    manager.getRepository.mockImplementation((entity: unknown) => {
      if (entity === Product) return mgrProductRepo;
      if (entity === Insumo) return mgrInsumoRepo;
      if (entity === UomConversion) return mgrUomConversionRepo;
      if (entity === RecipeVersion) return recipeVersionRepo;
      if (entity === RecipeDetail) return recipeDetailRepo;
      return null;
    });
    // The service resolves the component identity (the authoritative
    // ingredient name) from the referenced insumo / sub-recipe product.
    mgrInsumoRepo.find.mockImplementation((opts: { where?: unknown }) =>
      Promise.resolve(
        requestedIds(opts?.where).map((id) => ({
          id,
          name: `Insumo ${id}`,
          consumptionUom: 'kg',
        })),
      ),
    );
    mgrProductRepo.find.mockImplementation((opts: { where?: unknown }) =>
      Promise.resolve(
        requestedIds(opts?.where).map((id) => ({
          id,
          name: `Producto ${id}`,
          uom: 'und',
        })),
      ),
    );
    manager.query.mockResolvedValue(undefined);
    dataSource.transaction.mockImplementation(
      <T>(cb: (m: typeof manager) => Promise<T>): Promise<T> => cb(manager),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecipeService,
        {
          provide: getRepositoryToken(RecipeVersion),
          useValue: recipeVersionRepo,
        },
        {
          provide: getRepositoryToken(RecipeDetail),
          useValue: recipeDetailRepo,
        },
        UomConversionCalculator,
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    return module.get<RecipeService>(RecipeService);
  };

  beforeEach(async () => {
    service = await buildTestingModule();
  });

  it('creates new immutable recipe version and computes net usable quantity', async () => {
    recipeVersionRepo.findOne.mockResolvedValue({
      id: 'v7',
      version_number: 7,
      is_active: true,
    });
    recipeVersionRepo.create.mockImplementation((value: unknown) => value);
    recipeVersionRepo.save
      .mockResolvedValueOnce({ id: 'v7', is_active: false })
      .mockResolvedValueOnce({ id: 'v8', version_number: 8, is_active: true });
    recipeDetailRepo.create.mockImplementation((value: unknown) => value);
    recipeDetailRepo.save.mockResolvedValue([]);

    await service.createNewVersion({
      tenantId: 'tenant-A',
      productId: 'prod-1',
      components: [
        { insumoId: 'ins-1', grossQuantity: 1, technicalShrinkPct: 15 },
      ],
      yieldQuantity: 10.00006,
      technicalShrinkPct: 12.34567,
      versionNote: 'Ten servings',
    });

    expect(recipeVersionRepo.save).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ is_active: false }),
    );
    expect(recipeVersionRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        version_number: 8,
        is_active: true,
        yield_quantity: 10.0001,
        technical_shrink_pct: 12.3457,
        version_note: 'Ten servings',
      }),
    );
    expect(recipeDetailRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        gross_quantity: 1,
        technical_shrink_pct: 15,
        quantity: 0.1,
      }),
    );

    // Issue #512 slice 2 part A binding guard: reverting createNewVersion to
    // the injected pooled repositories would skip runInTenantTransaction
    // entirely — no transaction opens and no transaction-local set_config
    // binding runs — so the dataSource.transaction and set_config assertions
    // below would fail, and the deactivate/insert handoff would write through
    // unbound pooled repos. The semantic assertions above cannot catch that
    // revert on their own: the manager resolves these same repo mocks, so
    // they stay green either way.
    expect(dataSource.transaction).toHaveBeenCalled();
    expect(manager.getRepository).toHaveBeenCalledWith(RecipeVersion);
    expect(manager.getRepository).toHaveBeenCalledWith(RecipeDetail);
    expect(manager.query).toHaveBeenCalledWith(TENANT_CONTEXT_SET_CONFIG_SQL, [
      'tenant-A',
    ]);
    // The binding precedes the first protected access (the prior-active read).
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      recipeVersionRepo.findOne.mock.invocationCallOrder[0],
    );
  });

  // R14 (V3): the cycle guard lived only in the POS ingest path, so the
  // dashboard route persisted A -> B -> A and the failure only surfaced at
  // consumption time (measured: 2x 201, then 400 circular on close).
  it('rejects a sub-recipe cycle at creation (R14)', async () => {
    recipeVersionRepo.findOne.mockResolvedValue(null);
    recipeVersionRepo.create.mockImplementation((value: unknown) => value);
    recipeVersionRepo.save.mockResolvedValue({
      id: 'rv-new',
      version_number: 1,
      is_active: true,
    });
    recipeDetailRepo.create.mockImplementation((value: unknown) => value);
    recipeDetailRepo.save.mockResolvedValue([]);

    // assertNoCircularDependency walks the ACTIVE PUBLISHED recipes of the
    // referenced product through manager.findOne(RecipeVersion) and
    // manager.find(RecipeDetail). The referenced product already references
    // us: manager.findOne returns its active version and manager.find
    // returns a SUB_RECIPE detail pointing back at prod-1.
    manager.findOne.mockResolvedValue({
      id: 'rv-of-sub',
      product_id: 'prod-sub',
      is_active: true,
    });
    manager.find.mockResolvedValue([
      {
        insumo_id: 'prod-1',
        ingredient_type: 'SUB_RECIPE',
      },
    ]);

    await expect(
      service.createNewVersion({
        tenantId: 'tenant-A',
        productId: 'prod-1',
        components: [
          {
            insumoId: 'prod-sub',
            grossQuantity: 1,
            technicalShrinkPct: 0,
            ingredientType: 'SUB_RECIPE',
          },
        ],
        yieldQuantity: 1,
        technicalShrinkPct: 0,
      }),
    ).rejects.toThrow(/Dependencia circular/);

    expect(recipeDetailRepo.save).not.toHaveBeenCalled();
  });

  it('persists ingredient type, component unit and sub-recipe reference (R6)', async () => {
    recipeVersionRepo.findOne.mockResolvedValue(null);
    recipeVersionRepo.create.mockImplementation((value: unknown) => value);
    recipeVersionRepo.save.mockResolvedValue({
      id: 'rv-sub',
      version_number: 1,
      is_active: true,
    });
    recipeDetailRepo.create.mockImplementation((value: unknown) => value);
    recipeDetailRepo.save.mockResolvedValue([]);
    // R14's guard walks the referenced product's active recipes through
    // manager.findOne / manager.find; no cycle here, so they report none.
    manager.findOne.mockResolvedValue(null);
    manager.find.mockResolvedValue([]);

    await service.createNewVersion({
      tenantId: 'tenant-A',
      productId: 'prod-1',
      components: [
        {
          insumoId: 'prod-sub',
          grossQuantity: 0.5,
          technicalShrinkPct: 0,
          ingredientType: 'SUB_RECIPE',
          componentUom: 'kg',
          referenceVersionId: 'rv-ref',
        },
      ],
      yieldQuantity: 1,
      technicalShrinkPct: 0,
    });

    expect(recipeDetailRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        insumo_id: 'prod-sub',
        ingredient_type: 'SUB_RECIPE',
        component_uom: 'kg',
        reference_version_id: 'rv-ref',
      }),
    );
  });

  // The dashboard write path never persisted `ingredient_name`: the column
  // stayed NULL and the next edit round-tripped NULL as "" into a
  // `@IsNotEmpty` DTO (400 `components.0.ingredientName should not be
  // empty`). The service resolves the name from the referenced insumo /
  // sub-recipe product, so the snapshot is complete even when the client
  // sends nothing.
  it('persists the resolved ingredient name and the insumo consumption unit', async () => {
    recipeVersionRepo.findOne.mockResolvedValue(null);
    recipeVersionRepo.create.mockImplementation((value: unknown) => value);
    recipeVersionRepo.save.mockResolvedValue({
      id: 'rv-named',
      version_number: 1,
      is_active: true,
    });
    recipeDetailRepo.create.mockImplementation((value: unknown) => value);
    recipeDetailRepo.save.mockResolvedValue([]);
    manager.findOne.mockResolvedValue(null);
    manager.find.mockResolvedValue([]);

    await service.createNewVersion({
      tenantId: 'tenant-A',
      productId: 'prod-1',
      components: [
        {
          insumoId: 'ins-1',
          grossQuantity: 2,
          technicalShrinkPct: 0,
          ingredientType: 'INSUMO',
        },
      ],
      yieldQuantity: 1,
      technicalShrinkPct: 0,
    });

    expect(recipeDetailRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        insumo_id: 'ins-1',
        ingredient_name: 'Insumo ins-1',
        component_uom: 'kg',
      }),
    );
  });

  it('falls back to the client name when the referenced insumo is gone', async () => {
    recipeVersionRepo.findOne.mockResolvedValue(null);
    recipeVersionRepo.create.mockImplementation((value: unknown) => value);
    recipeVersionRepo.save.mockResolvedValue({
      id: 'rv-fallback',
      version_number: 1,
      is_active: true,
    });
    recipeDetailRepo.create.mockImplementation((value: unknown) => value);
    recipeDetailRepo.save.mockResolvedValue([]);
    manager.findOne.mockResolvedValue(null);
    manager.find.mockResolvedValue([]);
    mgrInsumoRepo.find.mockResolvedValue([]);

    await service.createNewVersion({
      tenantId: 'tenant-A',
      productId: 'prod-1',
      components: [
        {
          insumoId: 'ins-gone',
          grossQuantity: 2,
          technicalShrinkPct: 0,
          ingredientType: 'INSUMO',
          ingredientName: 'Nombre del cliente',
        },
      ],
      yieldQuantity: 1,
      technicalShrinkPct: 0,
    });

    expect(recipeDetailRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ ingredient_name: 'Nombre del cliente' }),
    );
  });

  it('rejects a yield that becomes nonpositive at persistence precision', async () => {
    await expect(
      service.createNewVersion({
        tenantId: 'tenant-A',
        productId: 'prod-1',
        components: [],
        yieldQuantity: 0.00004,
        technicalShrinkPct: 0,
      }),
    ).rejects.toThrow('yieldQuantity must be > 0 after rounding');
  });

  it('returns deterministic ordered snapshot by insumo id', async () => {
    recipeVersionRepo.findOne.mockResolvedValue({
      id: 'v3',
      product_id: 'prod-1',
    });
    recipeDetailRepo.find.mockResolvedValue([
      { insumo_id: 'ins-9' },
      { insumo_id: 'ins-1' },
    ]);

    await service.getSnapshot('v3', 'tenant-A');

    expect(recipeDetailRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ order: { insumo_id: 'ASC' } }),
    );
  });

  // Issue #512 slice 2 part A binding guard: reverting getSnapshot to the
  // pooled repositories would skip runInTenantTransaction entirely — no
  // transaction opens and no transaction-local set_config binding runs — so
  // the dataSource.transaction and set_config assertions below would fail,
  // and the snapshot would silently return zero rows under FORCE RLS instead
  // of failing loudly.
  it('routes the getSnapshot reads through the tenant-bound transaction (issue #512)', async () => {
    recipeVersionRepo.findOne.mockResolvedValue({
      id: 'v3',
      product_id: 'prod-1',
    });
    recipeDetailRepo.find.mockResolvedValue([{ insumo_id: 'ins-1' }]);

    const snapshot = await service.getSnapshot('v3', 'tenant-A');

    expect(snapshot.recipeVersion).toMatchObject({ id: 'v3' });
    expect(dataSource.transaction).toHaveBeenCalled();
    expect(manager.getRepository).toHaveBeenCalledWith(RecipeVersion);
    expect(manager.getRepository).toHaveBeenCalledWith(RecipeDetail);
    expect(manager.query).toHaveBeenCalledWith(TENANT_CONTEXT_SET_CONFIG_SQL, [
      'tenant-A',
    ]);
    // The binding precedes the first protected access.
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      recipeVersionRepo.findOne.mock.invocationCallOrder[0],
    );
  });

  it('rejects snapshot when recipe version belongs to another product', async () => {
    recipeVersionRepo.findOne.mockResolvedValue({
      id: 'v3',
      product_id: 'prod-other',
    });

    await expect(
      service.getSnapshot('v3', 'tenant-A', 'prod-1'),
    ).rejects.toThrow('does not belong to product prod-1');
    expect(recipeDetailRepo.find).not.toHaveBeenCalled();
  });

  describe('ingestPosVersion', () => {
    // Issue #899 (BOH read-only catalog): the terminal is never a catalog
    // writer. A pos_document_id that was never ingested for the tenant is by
    // definition a terminal-originated catalog write and must be rejected;
    // only replays of already-stored documents drain (idempotent replace).
    it('rejects a NEW recipe version ingestion with CATALOG_READ_ONLY_TERMINAL and creates zero rows', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000ins',
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(null); // document never ingested

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto(),
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto(),
        }),
      ).rejects.toThrow('CATALOG_READ_ONLY_TERMINAL');

      expect(createdVersions).toHaveLength(0);
      expect(manager.delete).not.toHaveBeenCalled();
    });

    // Issue #899: a previously ingested document drains through the replace
    // path — the only surviving ingestion behavior — with the same
    // per-sold-unit quantity normalization the creation path used to apply.
    it('replaces an existing draft document with per-sold-unit quantity details (drain path)', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000ins',
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(buildExistingDraft());

      const result = await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto(),
      });

      expect(result).toEqual({
        recipeVersionId: 'v-existing',
        replaced: true,
      });

      expect(createdVersions).toHaveLength(0);
      expect(createdDetails).toHaveLength(1);
      expect(createdDetails[0]).toMatchObject({
        tenant_id: 'tenant-A',
        insumo_id: '00000000-0000-4000-8000-000000000ins',
        gross_quantity: 5,
        technical_shrink_pct: 0,
        quantity: 0.5, // 5 * (1) / 10
        ingredient_type: 'INSUMO',
        component_uom: 'kg',
      });
    });

    it('rejects a repost that would mutate a published effective version', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue({
        id: 'v-published',
        tenant_id: 'tenant-A',
        pos_document_id: buildDto().id,
        product_id: buildDto().productId,
        publication_state: 'PUBLISHED',
        is_active: true,
        fecha_inicio_vigencia: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({ productName: 'Attempted rewrite' }),
        }),
      ).rejects.toThrow('published or effective');
      expect(manager.save).not.toHaveBeenCalled();
      expect(manager.delete).not.toHaveBeenCalled();
    });

    it('idempotently replaces details when the same pos_document_id is reposted', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      const existing = {
        id: 'v-existing',
        tenant_id: 'tenant-A',
        pos_document_id: buildDto().id,
        product_id: buildDto().productId,
        product_name: 'Old name',
        version_number: 1,
        yield_quantity: 1,
        technical_shrink_pct: 0,
        publication_state: 'DRAFT',
        published_at: null,
        is_active: false,
        fecha_inicio_vigencia: new Date('2026-01-01T00:00:00.000Z'),
      };
      manager.findOne.mockResolvedValue(existing);

      const result = await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto({ productName: 'New name' }),
      });

      expect(result).toEqual({ recipeVersionId: 'v-existing', replaced: true });
      expect(existing.product_name).toBe('New name');
      expect(existing.fecha_inicio_vigencia.toISOString()).toBe(
        '2026-06-26T12:00:00.000Z',
      );
      expect(manager.delete).toHaveBeenCalledWith(RecipeDetail, {
        recipe_version_id: 'v-existing',
        tenant_id: 'tenant-A',
      });
      // The new version row itself is never deleted.
      expect(createdVersions).toHaveLength(0);
    });

    it('locks the product row before mutating active recipe versions', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(buildExistingDraft());

      await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto(),
      });

      expect(manager.createQueryBuilder).toHaveBeenCalledWith(
        Product,
        'product',
      );
      expect(productLockQueryBuilder.setLock).toHaveBeenCalledWith(
        'pessimistic_write',
      );
    });

    it('retries deterministically when a duplicate pos_document_id insert wins a race', async () => {
      const existing = {
        id: 'v-existing',
        tenant_id: 'tenant-A',
        pos_document_id: buildDto().id,
        product_id: buildDto().productId,
        product_name: 'Gallopinto',
        version_number: 1,
        yield_quantity: 10,
        technical_shrink_pct: 0,
        publication_state: 'DRAFT',
        published_at: null,
        is_active: false,
        fecha_inicio_vigencia: new Date('2026-06-26T12:00:00.000Z'),
      };
      const driverError = Object.assign(
        new Error('duplicate key value violates unique constraint'),
        { code: '23505' },
      );

      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      recipeVersionRepo.findOne.mockResolvedValue(existing);
      manager.findOne.mockResolvedValue(existing);
      dataSource.transaction
        .mockRejectedValueOnce(
          new QueryFailedError(
            'INSERT INTO recipe_versions ...',
            [],
            driverError,
          ),
        )
        .mockImplementationOnce(
          <T>(cb: (m: typeof manager) => Promise<T>): Promise<T> => cb(manager),
        );

      const result = await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto(),
      });

      expect(result).toEqual({ recipeVersionId: 'v-existing', replaced: true });
      // Issue #512 slice 2 part A: the error-recovery lookup is bound too, so
      // the sequence is: failed persist tx, bound recovery lookup tx, retry
      // persist tx.
      expect(dataSource.transaction).toHaveBeenCalledTimes(3);
      expect(manager.delete).toHaveBeenCalledWith(RecipeDetail, {
        recipe_version_id: 'v-existing',
        tenant_id: 'tenant-A',
      });
    });

    it('rejects invalid yield / gross / shrink values', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({ yieldQuantity: 0 }),
        }),
      ).rejects.toThrow();

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({
            technicalShrinkPct: 100,
            components: [
              {
                ingredientId: '00000000-0000-4000-8000-000000000ins',
                ingredientName: 'Arroz',
                ingredientType: 'INSUMO',
                grossQuantity: 5,
                technicalShrinkPct: 100,
                componentUom: 'kg',
              },
            ],
          }),
        }),
      ).rejects.toThrow(BadRequestException);

      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        consumptionUom: 'kg',
      });
      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({
            components: [
              {
                ingredientId: '00000000-0000-4000-8000-000000000ins',
                ingredientName: 'Arroz',
                ingredientType: 'INSUMO',
                grossQuantity: 0,
                technicalShrinkPct: 0,
                componentUom: 'kg',
              },
            ],
          }),
        }),
      ).rejects.toThrow('grossQuantity');
    });

    it('replays an already-stored document for the same product without a second row (issue #899 drain)', async () => {
      // Contract test for the gated endpoint: the drain path returns the
      // existing result; no additional RecipeVersion row is created.
      const existing = buildExistingDraft();
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000ins',
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(existing);

      const result = await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto(),
      });

      expect(result).toEqual({ recipeVersionId: 'v-existing', replaced: true });
      expect(createdVersions).toHaveLength(0);
    });

    it('rejects a replay pointing at a different product with BadRequest (issue #899 drain)', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000ins',
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue({
        ...buildExistingDraft(),
        product_id: 'prod-other',
      });

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto(),
        }),
      ).rejects.toThrow(BadRequestException);
      expect(manager.delete).not.toHaveBeenCalled();
      expect(createdVersions).toHaveLength(0);
    });

    it('stores per-sold-unit quantity that BomExplosionService consumes correctly', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(buildExistingDraft());

      await service.ingestPosVersion({
        tenantId: 'tenant-A',
        // yield=10, gross=5 -> per-sold-unit quantity 0.5
        dto: buildDto(),
      });

      const detail = createdDetails[0] as unknown as RecipeDetail;
      const explosion = new BomExplosionService().explode({
        orderQuantity: 2,
        snapshotComponents: [detail],
      });
      // 0.5 * 2 = 1
      expect(explosion.get('00000000-0000-4000-8000-000000000ins')).toBe(1);
    });

    it('successfully ingests valid SUB_RECIPE component and persists with reference version', async () => {
      mgrProductRepo.findOne.mockImplementation(
        async ({ where }: { where: { id: string } }) => {
          return { id: where.id, tenant_id: 'tenant-A' };
        },
      );
      manager.findOne.mockResolvedValue(buildExistingDraft());
      // The circular-dependency walk reads the SUB_RECIPE's published active
      // version details; the replay fixture resolves that lookup, so the
      // detail read must resolve to a closure with no further components.
      manager.find.mockResolvedValue([]);

      await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto({
          components: [
            {
              ingredientId: '00000000-0000-4000-8000-000000000sub',
              ingredientName: 'Salsa sub-receta',
              ingredientType: 'SUB_RECIPE',
              grossQuantity: 0.25,
              technicalShrinkPct: 0,
              componentUom: 'kg',
              referenceVersionId: 'v-sub-1',
            },
          ],
        }),
      });

      const detail = createdDetails[0] as unknown as RecipeDetail;
      expect(detail.ingredient_type).toBe('SUB_RECIPE');
      expect(detail.reference_version_id).toBe('v-sub-1');
      expect(detail.gross_quantity).toBe(0.25);
    });

    it('rejects self-referencing SUB_RECIPE components with circular dependency error', async () => {
      const rootId = buildDto().productId;
      mgrProductRepo.findOne.mockResolvedValue({ id: rootId });

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({
            components: [
              {
                ingredientId: rootId, // self reference!
                ingredientName: 'Same Product',
                ingredientType: 'SUB_RECIPE',
                grossQuantity: 1,
                technicalShrinkPct: 0,
              },
            ],
          }),
        }),
      ).rejects.toThrow('Dependencia circular detectada');
    });

    it('rejects when the insumo is not found for the tenant', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue(null);

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto(),
        }),
      ).rejects.toThrow('not found for tenant');
    });

    it('rejects when the product is not found for the tenant', async () => {
      mgrProductRepo.findOne.mockResolvedValue(null);

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto(),
        }),
      ).rejects.toThrow('Product');
      expect(mgrInsumoRepo.findOne).not.toHaveBeenCalled();
    });

    it('rejects an incompatible componentUom (no positive conversion)', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      mgrUomConversionRepo.findOne.mockResolvedValue(null);

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({
            components: [
              {
                ingredientId: '00000000-0000-4000-8000-000000000ins',
                ingredientName: 'Arroz',
                ingredientType: 'INSUMO',
                grossQuantity: 5,
                technicalShrinkPct: 0,
                // P1-8: lb→kg is now universally compatible via mass anchors;
                // use cross-dimension ml vs kg to verify incompatibility rejection.
                componentUom: 'ml',
              },
            ],
          }),
        }),
      ).rejects.toThrow('not compatible');
    });

    it('rejects a missing componentUom to avoid silent unit corruption', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });

      await expect(
        service.ingestPosVersion({
          tenantId: 'tenant-A',
          dto: buildDto({
            components: [
              {
                ingredientId: '00000000-0000-4000-8000-000000000ins',
                ingredientName: 'Arroz',
                ingredientType: 'INSUMO',
                grossQuantity: 5,
                technicalShrinkPct: 0,
                componentUom: null,
              },
            ],
          }),
        }),
      ).rejects.toThrow('componentUom is required');
    });

    it('accepts a compatible componentUom when a positive conversion exists', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      mgrUomConversionRepo.findOne.mockResolvedValue({ factor: 0.453592 });
      manager.findOne.mockResolvedValue(buildExistingDraft());

      const result = await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto({
          components: [
            {
              ingredientId: '00000000-0000-4000-8000-000000000ins',
              ingredientName: 'Arroz',
              ingredientType: 'INSUMO',
              grossQuantity: 5,
              technicalShrinkPct: 0,
              componentUom: 'lb',
            },
          ],
        }),
      });

      expect(result.replaced).toBe(true);
      const detail = createdDetails[0] as unknown as RecipeDetail;
      expect(detail.component_uom).toBe('lb');
      expect(detail.quantity).toBe(0.2268);
    });

    it('binds the tenant context before the locked product read and keeps validation inside the transaction (issue #512)', async () => {
      mgrProductRepo.findOne.mockResolvedValue({
        id: buildDto().productId,
      });
      mgrInsumoRepo.findOne.mockResolvedValue({
        tenant_id: 'tenant-A',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(buildExistingDraft());

      await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto(),
      });

      // Binding order: transaction-local set_config first, then the
      // pessimistic lock, then validation reads, all on the same manager.
      expect(manager.query).toHaveBeenCalledWith(
        TENANT_CONTEXT_SET_CONFIG_SQL,
        ['tenant-A'],
      );
      expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
        productLockQueryBuilder.getOne.mock.invocationCallOrder.slice(-1)[0],
      );
      expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
        mgrProductRepo.findOne.mock.invocationCallOrder[0],
      );
      expect(manager.getRepository).toHaveBeenCalledWith(Product);
      expect(manager.getRepository).toHaveBeenCalledWith(Insumo);
    });

    it('does not touch the pooled product/insumo repositories during ingest (issue #512)', async () => {
      mgrProductRepo.findOne.mockResolvedValue({ id: buildDto().productId });
      mgrInsumoRepo.findOne.mockResolvedValue({
        id: '00000000-0000-4000-8000-000000000ins',
        tenant_id: 'tenant-A',
        name: 'Arroz',
        consumptionUom: 'kg',
      });
      manager.findOne.mockResolvedValue(buildExistingDraft());

      await service.ingestPosVersion({
        tenantId: 'tenant-A',
        dto: buildDto(),
      });

      // The pooled DataSource-level repository path must never serve a
      // products/insumos read on this route: everything resolves from the
      // tenant-bound manager (whose manager-scoped resolution is asserted
      // in the binding-order spec above).
      expect(dataSource.getRepository).not.toHaveBeenCalled();
      expect(manager.getRepository).toHaveBeenCalledWith(Product);
      expect(manager.getRepository).toHaveBeenCalledWith(Insumo);
    });
  });

  // #523 T4 — the review step needs a list: without a read endpoint there is
  // no way to obtain a recipeVersionId, so the publish route is unreachable
  // from a UI and template suggestions have no exit.
  describe('#523 T4 — listPendingTemplateSuggestions', () => {
    const buildDraft = (
      overrides: Partial<Record<string, unknown>> = {},
    ): Record<string, unknown> => ({
      id: 'rv-draft-1',
      tenant_id: 'tenant-A',
      product_id: 'prod-1',
      product_name: 'Capuchino 8oz',
      version_number: 1,
      is_active: false,
      origin: 'INDUSTRY_TEMPLATE',
      publication_state: 'DRAFT',
      created_at: new Date('2026-01-01'),
      ...overrides,
    });

    it('lists template drafts with component counts and active-published existence', async () => {
      recipeVersionRepo.find
        .mockResolvedValueOnce([
          buildDraft(),
          buildDraft({
            id: 'rv-draft-2',
            product_id: 'prod-2',
            product_name: 'Latte 12oz',
            version_number: 3,
          }),
        ])
        // Second find call: active published versions of the same tenant.
        .mockResolvedValueOnce([{ product_id: 'prod-1' }]);
      recipeDetailRepo.find.mockResolvedValue([
        { recipe_version_id: 'rv-draft-1' },
        { recipe_version_id: 'rv-draft-1' },
        { recipe_version_id: 'rv-draft-2' },
      ]);

      const result = await service.listPendingTemplateSuggestions('tenant-A');

      expect(result).toEqual([
        {
          recipeVersionId: 'rv-draft-1',
          productId: 'prod-1',
          productName: 'Capuchino 8oz',
          versionNumber: 1,
          componentCount: 2,
          hasActivePublishedVersion: true,
        },
        {
          recipeVersionId: 'rv-draft-2',
          productId: 'prod-2',
          productName: 'Latte 12oz',
          versionNumber: 3,
          componentCount: 1,
          hasActivePublishedVersion: false,
        },
      ]);

      // Only template-origin drafts in DRAFT state are suggestions.
      expect(recipeVersionRepo.find).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({
            tenant_id: 'tenant-A',
            origin: 'INDUSTRY_TEMPLATE',
            publication_state: 'DRAFT',
          }),
        }),
      );
    });

    it('returns an empty list and reads nothing else when the tenant has no template drafts', async () => {
      recipeVersionRepo.find.mockResolvedValue([]);

      const result = await service.listPendingTemplateSuggestions('tenant-A');

      expect(result).toEqual([]);
      expect(recipeDetailRepo.find).not.toHaveBeenCalled();
      expect(recipeVersionRepo.find).toHaveBeenCalledTimes(1);
    });

    it('is tenant-scoped: every read rides the bound transaction with the tenant predicate', async () => {
      recipeVersionRepo.find
        .mockResolvedValueOnce([buildDraft()])
        .mockResolvedValueOnce([]);
      recipeDetailRepo.find.mockResolvedValue([]);

      await service.listPendingTemplateSuggestions('tenant-B');

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(manager.getRepository).toHaveBeenCalledWith(RecipeVersion);
      expect(manager.getRepository).toHaveBeenCalledWith(RecipeDetail);
      expect(manager.query).toHaveBeenCalledWith(
        TENANT_CONTEXT_SET_CONFIG_SQL,
        ['tenant-B'],
      );
      // The binding precedes the first protected read.
      expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
        recipeVersionRepo.find.mock.invocationCallOrder[0],
      );
      // Component counts never cross tenants either.
      expect(recipeDetailRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenant_id: 'tenant-B' }),
        }),
      );
      expect(recipeVersionRepo.find).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: expect.objectContaining({ tenant_id: 'tenant-B' }),
        }),
      );
    });
  });

  describe('listProductVersions (round-2 §17.6 slice S3)', () => {
    it('lists every version of the product inside the tenant transaction, newest first, selected columns only', async () => {
      recipeVersionRepo.find.mockResolvedValueOnce([
        { id: 'v3', version_number: 3, is_active: true },
        { id: 'v2', version_number: 2, is_active: false },
        { id: 'v1', version_number: 1, is_active: false },
      ]);

      const versions = await service.listProductVersions(
        'tenant-A',
        'product-1',
      );

      expect(versions.map((v) => v.id)).toEqual(['v3', 'v2', 'v1']);
      expect(recipeVersionRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenant_id: 'tenant-A', product_id: 'product-1' },
          order: { version_number: 'DESC' },
          select: expect.objectContaining({
            id: true,
            version_number: true,
            is_active: true,
          }),
        }),
      );
    });

    it('returns an empty list for a product with no versions', async () => {
      recipeVersionRepo.find.mockResolvedValueOnce([]);

      const versions = await service.listProductVersions(
        'tenant-A',
        'product-404',
      );

      expect(versions).toEqual([]);
    });
  });

  describe('P0-1 gross quantity deduction with technicalShrinkPct', () => {
    it('stores grossQuantity / yieldQuantity in RecipeDetail.quantity regardless of technicalShrinkPct', async () => {
      mgrProductRepo.findOne.mockResolvedValue({
        id: 'prod-burger',
        name: 'Hamburguesa clásica',
        product_type: 'COMPOUND',
      });
      recipeVersionRepo.findOne.mockResolvedValue(null);
      recipeVersionRepo.create.mockImplementation((value: unknown) => value);
      recipeVersionRepo.save.mockResolvedValue({
        id: 'v1',
        version_number: 1,
        is_active: true,
      });
      recipeDetailRepo.create.mockImplementation((value: unknown) => value);
      recipeDetailRepo.save.mockResolvedValue([]);

      await service.createNewVersion({
        tenantId: 'tenant-A',
        productId: 'prod-burger',
        components: [
          { insumoId: 'ins-1', grossQuantity: 200, technicalShrinkPct: 20 },
        ],
        yieldQuantity: 1,
        technicalShrinkPct: 0,
      });

      expect(recipeDetailRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          gross_quantity: 200,
          technical_shrink_pct: 20,
          quantity: 200,
        }),
      );

      await service.createNewVersion({
        tenantId: 'tenant-A',
        productId: 'prod-burger',
        components: [
          { insumoId: 'ins-1', grossQuantity: 200, technicalShrinkPct: 20 },
        ],
        yieldQuantity: 2,
        technicalShrinkPct: 0,
      });

      expect(recipeDetailRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          gross_quantity: 200,
          technical_shrink_pct: 20,
          quantity: 100,
        }),
      );
    });
  });
});
