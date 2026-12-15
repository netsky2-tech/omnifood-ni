import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { validate, type ValidationError } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CreatePromotionDto } from '../dto/create-promotion.dto';
import { UpdatePromotionDto } from '../dto/update-promotion.dto';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../../core/database/tenant-transaction';
import { PromotionsService } from './promotions.service';
import { Promotion, PromotionType } from '../entities/promotion.entity';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import { CatalogValue } from '../../catalog/entities/catalog-value.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { CATALOG_TYPE } from '../../catalog/catalog-type';

describe('PromotionsService', () => {
  let service: PromotionsService;
  let repo: {
    find: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  // T0.5'a: target_category_id is a uuid FK to catalog_values
  // (SALES_PRODUCT_CATEGORY); the service validates it inside the same
  // tenant-bound transaction, so the manager must hand out a distinct
  // catalog repository the tests can observe.
  let catalogRepo: { findOne: jest.Mock };
  // The CONVENIO customer target is a FK to customers(tenant_id, id); the
  // service validates it inside the same tenant-bound transaction, so the
  // manager must hand out a distinct customer repository the tests can
  // observe.
  let customerRepo: { findOne: jest.Mock };
  // The tenant-bound transaction fake: the manager hands back the same
  // repository mock the pooled token provides, so the existing behavior
  // assertions keep working unchanged while the guard test below proves the
  // binding itself with isolated instrumented fakes.
  let transactionalManager: {
    query: jest.Mock;
    getRepository: jest.Mock;
  };
  let transactionalDataSource: { transaction: jest.Mock };
  // ENT-03: the service resolves the tenant snapshot when a payload is a
  // B2B convenio; the default mock carries the bundle so existing behavior
  // assertions keep working unchanged.
  let entitlements: { snapshot: jest.Mock };

  const mockPromotion = (overrides: Partial<Promotion> = {}): Promotion =>
    ({
      id: 'promo-uuid-1',
      tenant_id: 'tenant-1',
      name: '2x1 Cerveza Toña',
      type: PromotionType.BUY_X_GET_Y_FREE,
      target_product_id: 'prod-beer',
      buy_quantity: 1,
      get_quantity: 1,
      discount_value: 0,
      min_order_amount: 0,
      priority: 10,
      is_stackable: true,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
      ...overrides,
    }) as Promotion;

  beforeEach(async () => {
    repo = {
      find: jest.fn().mockResolvedValue([mockPromotion()]),
      findOne: jest.fn(),
      create: jest.fn((data: unknown) => data as Promotion),
      save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    };

    catalogRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    customerRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    // ENT-03: default tenant carries promotions + the convenio bundle, so
    // pre-existing tests exercise the same service paths as before.
    entitlements = {
      snapshot: jest.fn().mockResolvedValue({
        capabilities: ['promotions', 'promotions.convenio'],
      }),
    };

    transactionalManager = {
      query: jest.fn(async () => []),
      getRepository: jest.fn((entity: unknown) =>
        entity === CatalogValue
          ? catalogRepo
          : entity === Customer
            ? customerRepo
            : repo,
      ),
    };
    transactionalDataSource = {
      transaction: jest.fn(
        async (work: (manager: unknown) => Promise<unknown>) =>
          work(transactionalManager),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PromotionsService,
        {
          provide: getRepositoryToken(Promotion),
          useValue: repo,
        },
        { provide: DataSource, useValue: transactionalDataSource },
        {
          provide: EntitlementsService,
          useValue: entitlements,
        },
      ],
    }).compile();

    service = module.get<PromotionsService>(PromotionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should find all active promotions for a tenant', async () => {
    const list = await service.findAll('tenant-1');
    expect(list.length).toBe(1);
    expect(list[0].name).toBe('2x1 Cerveza Toña');
    expect(repo.find).toHaveBeenCalledWith({
      where: { tenant_id: 'tenant-1', is_active: true },
      order: { priority: 'DESC', created_at: 'DESC' },
    });
  });

  it('should find promotion by id and tenant', async () => {
    repo.findOne.mockResolvedValue(mockPromotion());
    const promo = await service.findOne('tenant-1', 'promo-uuid-1');
    expect(promo.id).toBe('promo-uuid-1');
  });

  it('should throw NotFoundException when promotion not found', async () => {
    repo.findOne.mockResolvedValue(null);
    await expect(service.findOne('tenant-1', 'non-existent')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should create new promotion with tenant context', async () => {
    const dto = {
      name: '15% Descuento Bebidas',
      type: PromotionType.PERCENTAGE_DISCOUNT,
      target_category_id: '11111111-1111-4111-8111-111111111111',
      discount_value: 15,
      priority: 5,
    };
    catalogRepo.findOne.mockResolvedValueOnce({
      id: dto.target_category_id,
      tenant_id: 'tenant-1',
      catalog_type: CATALOG_TYPE.SALES_PRODUCT_CATEGORY,
    });
    const created = await service.create('tenant-1', dto);
    expect(created.name).toBe('15% Descuento Bebidas');
    expect(created.tenant_id).toBe('tenant-1');
    expect(created.is_active).toBe(true);
    // T0.5'a: the target category was validated inside the SAME tenant-bound
    // transaction, tenant-scoped and restricted to SALES_PRODUCT_CATEGORY.
    expect(catalogRepo.findOne).toHaveBeenCalledWith({
      where: {
        id: dto.target_category_id,
        tenant_id: 'tenant-1',
        catalog_type: CATALOG_TYPE.SALES_PRODUCT_CATEGORY,
      },
    });
  });

  it('should update promotion', async () => {
    repo.findOne.mockResolvedValue(mockPromotion());
    const updated = await service.update('tenant-1', 'promo-uuid-1', {
      priority: 20,
    });
    expect(updated.priority).toBe(20);
  });

  it('should soft delete promotion (is_active = false)', async () => {
    const promo = mockPromotion();
    repo.findOne.mockResolvedValue(promo);
    await service.remove('tenant-1', 'promo-uuid-1');
    expect(promo.is_active).toBe(false);
    expect(repo.save).toHaveBeenCalledWith(promo);
  });

  // T0.5'a: target_category_id is now a uuid referencing
  // catalog_values(tenant_id, id). The DTO accepts UUID strings only, and
  // the service must reject, with a 4xx (never a silent ignore): a
  // non-uuid value, and a uuid that is not a SALES_PRODUCT_CATEGORY row of
  // the caller's tenant (foreign tenant, other catalog type, or missing —
  // all one message, so the endpoint is not a cross-tenant existence
  // oracle).
  describe("target_category_id validation (T0.5'a)", () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';

    it('rejects a non-uuid target_category_id without querying the catalog', async () => {
      await expect(
        service.create('tenant-1', {
          name: 'Promo',
          type: PromotionType.PERCENTAGE_DISCOUNT,
          target_category_id: 'Bebidas',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(catalogRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects a uuid that is not a SALES_PRODUCT_CATEGORY row of the tenant', async () => {
      catalogRepo.findOne.mockResolvedValueOnce(null);
      await expect(
        service.create('tenant-1', {
          name: 'Promo',
          type: PromotionType.PERCENTAGE_DISCOUNT,
          target_category_id: validUuid,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(catalogRepo.findOne).toHaveBeenCalledWith({
        where: {
          id: validUuid,
          tenant_id: 'tenant-1',
          catalog_type: CATALOG_TYPE.SALES_PRODUCT_CATEGORY,
        },
      });
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('validates on update too', async () => {
      repo.findOne.mockResolvedValue(mockPromotion());
      catalogRepo.findOne.mockResolvedValueOnce(null);
      await expect(
        service.update('tenant-1', 'promo-uuid-1', {
          target_category_id: validUuid,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('accepts a valid SALES_PRODUCT_CATEGORY row of the tenant on update', async () => {
      repo.findOne.mockResolvedValue(mockPromotion());
      catalogRepo.findOne.mockResolvedValueOnce({
        id: validUuid,
        tenant_id: 'tenant-1',
        catalog_type: CATALOG_TYPE.SALES_PRODUCT_CATEGORY,
      });
      const updated = await service.update('tenant-1', 'promo-uuid-1', {
        target_category_id: validUuid,
      });
      expect(updated.target_category_id).toBe(validUuid);
    });

    it('never queries the catalog when target_category_id is absent', async () => {
      repo.findOne.mockResolvedValue(mockPromotion());
      await service.update('tenant-1', 'promo-uuid-1', { priority: 20 });
      expect(catalogRepo.findOne).not.toHaveBeenCalled();
    });
  });

  // T0.5'd: an explicit JSON null is a deliberate "no category target"
  // (global on create, clear on update) and must flow to the column, while
  // an empty string stays rejected — the blank-target trap T0.5'a guards.
  describe("target_category_id null contract (T0.5'd)", () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';

    it('accepts target_category_id null on create as a global promotion without querying the catalog', async () => {
      const created = await service.create('tenant-1', {
        name: 'Promo Global',
        type: PromotionType.PERCENTAGE_DISCOUNT,
        target_category_id: null,
      });
      expect(created.target_category_id).toBeNull();
      expect(catalogRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledTimes(1);
    });

    it('clears a previously set target_category_id on update with null', async () => {
      repo.findOne.mockResolvedValue(
        mockPromotion({ target_category_id: validUuid }),
      );
      const updated = await service.update('tenant-1', 'promo-uuid-1', {
        target_category_id: null,
      });
      expect(updated.target_category_id).toBeNull();
      expect(catalogRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledTimes(1);
    });

    it('still rejects an empty-string target_category_id on create', async () => {
      await expect(
        service.create('tenant-1', {
          name: 'Promo',
          type: PromotionType.PERCENTAGE_DISCOUNT,
          target_category_id: '',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(catalogRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('still rejects an empty-string target_category_id on update', async () => {
      repo.findOne.mockResolvedValue(mockPromotion());
      await expect(
        service.update('tenant-1', 'promo-uuid-1', {
          target_category_id: '',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(catalogRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).not.toHaveBeenCalled();
    });
  });

  // Issue #512 T3 slice 6: the promotions table is now tenant-RLS
  // protected, so every promotions access must run inside a tenant-bound
  // transaction. This guard has RUNTIME teeth: it injects a fake DataSource
  // whose transaction() hands back a manager that records the set_config
  // binding and hands out instrumented repositories, while the pooled
  // repository stands beside it as a tripwire. If any bound access is
  // reverted to the pooled repository (while the constructor keeps
  // declaring dataSource), the pooled tripwire records a call and this
  // test fails at runtime, not at compile time.
  describe('tenant transaction binding', () => {
    it('binds the promotions access through the tenant transaction (issue #512 slice 6)', async () => {
      // Pooled tripwires: any call here means an access escaped the bound
      // transaction and would hit RLS on a connection with no tenant bound.
      const pooledPromotion = {
        find: jest.fn(),
        findOne: jest.fn(),
        create: jest.fn(),
        save: jest.fn(),
      };

      // Bound instrumented repository handed out by the transaction manager.
      const boundPromotion = {
        find: jest.fn(),
        findOne: jest.fn(),
        create: jest.fn(),
        save: jest.fn(async (entity: unknown) => entity),
      };

      const setConfigCalls: Array<[string, string[]]> = [];
      const boundManager = {
        query: jest.fn(async (sql: string, params: string[]) => {
          setConfigCalls.push([sql, params]);
          return [];
        }),
        getRepository: jest.fn(() => boundPromotion),
      };
      const boundDataSource = {
        transaction: jest.fn(
          async (work: (manager: unknown) => Promise<unknown>) =>
            work(boundManager),
        ),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          PromotionsService,
          {
            provide: getRepositoryToken(Promotion),
            useValue: pooledPromotion,
          },
          { provide: DataSource, useValue: boundDataSource },
          {
            provide: EntitlementsService,
            useValue: entitlements,
          },
        ],
      }).compile();
      const bound = module.get<PromotionsService>(PromotionsService);

      // Exercise every public method: the two read-only lookups plus the
      // three logical write units (create, update, remove), each of which
      // must be its own transaction.
      boundPromotion.find.mockResolvedValueOnce([]); // findAll
      await bound.findAll('tenant-1');

      boundPromotion.findOne.mockResolvedValueOnce(mockPromotion()); // findOne
      await bound.findOne('tenant-1', 'promo-uuid-1');

      boundPromotion.create.mockReturnValueOnce(
        mockPromotion({ id: 'promo-new' }),
      );
      await bound.create('tenant-1', {
        name: 'Nueva promo',
        type: PromotionType.FIXED_DISCOUNT,
      });

      boundPromotion.findOne.mockResolvedValueOnce(mockPromotion()); // update
      await bound.update('tenant-1', 'promo-uuid-1', { priority: 20 });

      boundPromotion.findOne.mockResolvedValueOnce(mockPromotion()); // remove
      await bound.remove('tenant-1', 'promo-uuid-1');

      // FIVE logical units, FIVE transactions, each binding the tenant
      // context exactly once with the production set_config SQL.
      expect(boundDataSource.transaction).toHaveBeenCalledTimes(5);
      expect(setConfigCalls).toHaveLength(5);
      for (const [sql, params] of setConfigCalls) {
        expect(sql).toBe(TENANT_CONTEXT_SET_CONFIG_SQL);
        expect(params).toEqual(['tenant-1']);
      }

      // Every access resolved through the bound manager's repository:
      // findAll's find, the three findOne lookups (public findOne plus the
      // update and remove units reusing the manager-based helper), create's
      // create, and the three saves (create + update + remove).
      expect(boundPromotion.find).toHaveBeenCalledTimes(1);
      expect(boundPromotion.findOne).toHaveBeenCalledTimes(3);
      expect(boundPromotion.create).toHaveBeenCalledTimes(1);
      expect(boundPromotion.save).toHaveBeenCalledTimes(3);
      // ...and the manager handed out only tenant-bound repositories.
      expect(boundManager.getRepository).toHaveBeenCalledTimes(8);

      // RUNTIME TEETH: the pooled tripwire stayed silent. A reverted access
      // lands here and fails this assertion — no compile error involved.
      expect(pooledPromotion.find).not.toHaveBeenCalled();
      expect(pooledPromotion.findOne).not.toHaveBeenCalled();
      expect(pooledPromotion.create).not.toHaveBeenCalled();
      expect(pooledPromotion.save).not.toHaveBeenCalled();
    });
  });

  describe('CONVENIO scope (commercial agreement bound to one customer)', () => {
    const CUSTOMER_ID = '88888888-8888-4888-8888-888888888888';

    it('creates a convenio for an active customer of the tenant', async () => {
      customerRepo.findOne.mockResolvedValueOnce({
        id: CUSTOMER_ID,
        tenant_id: 'tenant-1',
        is_active: true,
      });

      await service.create('tenant-1', {
        name: 'Convenio ACME',
        type: PromotionType.CONVENIO,
        target_customer_id: CUSTOMER_ID,
        code: 'CONV-A',
        restriction_type: 'customer',
        discount_value: 15,
      });

      expect(customerRepo.findOne).toHaveBeenCalledWith({
        where: { id: CUSTOMER_ID, tenant_id: 'tenant-1', is_active: true },
      });
      expect(repo.save).toHaveBeenCalled();
    });

    it('rejects a convenio whose customer does not exist in this tenant', async () => {
      customerRepo.findOne.mockResolvedValueOnce(null);

      await expect(
        service.create('tenant-1', {
          name: 'Convenio ACME',
          type: PromotionType.CONVENIO,
          target_customer_id: CUSTOMER_ID,
          restriction_type: 'customer',
          discount_value: 15,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects a convenio without a customer (it could never match a sale)', async () => {
      await expect(
        service.create('tenant-1', {
          name: 'Convenio ACME',
          type: PromotionType.CONVENIO,
          restriction_type: 'customer',
          discount_value: 15,
        }),
      ).rejects.toThrow(/requires a target_customer_id/);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects a convenio with a zero discount (the POS engine skips those)', async () => {
      customerRepo.findOne.mockResolvedValueOnce({
        id: CUSTOMER_ID,
        tenant_id: 'tenant-1',
        is_active: true,
      });

      await expect(
        service.create('tenant-1', {
          name: 'Convenio ACME',
          type: PromotionType.CONVENIO,
          target_customer_id: CUSTOMER_ID,
          restriction_type: 'customer',
          discount_value: 0,
        }),
      ).rejects.toThrow(/discount_value greater than 0/);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects a duplicate code inside the same tenant', async () => {
      customerRepo.findOne.mockResolvedValueOnce({
        id: CUSTOMER_ID,
        tenant_id: 'tenant-1',
        is_active: true,
      });
      // The code lookup finds an existing promotion with another id.
      repo.findOne.mockResolvedValueOnce(mockPromotion({ id: 'promo-other' }));

      await expect(
        service.create('tenant-1', {
          name: 'Convenio ACME',
          type: PromotionType.CONVENIO,
          target_customer_id: CUSTOMER_ID,
          code: 'CONV-A',
          restriction_type: 'customer',
          discount_value: 15,
        }),
      ).rejects.toThrow(/already used/);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('lets a promotion keep its own code when it is re-saved', async () => {
      customerRepo.findOne.mockResolvedValueOnce({
        id: CUSTOMER_ID,
        tenant_id: 'tenant-1',
        is_active: true,
      });
      // The code lookup finds the SAME promotion being updated.
      repo.findOne.mockResolvedValueOnce(mockPromotion({ id: 'promo-uuid-1' }));

      await service.update('tenant-1', 'promo-uuid-1', {
        code: 'CONV-A',
      });

      expect(repo.save).toHaveBeenCalled();
    });
  });

  // Issue #946: bearer scope — the code itself is the carrier, so the
  // promotion needs no target_customer_id and any customer can redeem it.
  describe('BEARER scope (code carrier without a linked customer)', () => {
    it('creates a bearer promotion without any target_customer_id', async () => {
      await service.create('tenant-1', {
        name: 'Campana VERANO25',
        type: PromotionType.PERCENTAGE_DISCOUNT,
        code: 'VERANO25',
        restriction_type: 'bearer',
        discount_value: 20,
      });

      // No customer lookup at all: bearer never resolves a customer.
      expect(customerRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalled();
    });

    it('accepts a convenio whose scope is bearer (target_customer_id stays optional)', async () => {
      await service.create('tenant-1', {
        name: 'Convenio abierto',
        type: PromotionType.CONVENIO,
        code: 'ABIERTO10',
        restriction_type: 'bearer',
        discount_value: 10,
      });

      expect(customerRepo.findOne).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalled();
    });

    it('rejects a bearer promotion without a code (nothing to present at the till)', async () => {
      await expect(
        service.create('tenant-1', {
          name: 'Campana sin codigo',
          type: PromotionType.PERCENTAGE_DISCOUNT,
          restriction_type: 'bearer',
          discount_value: 20,
        }),
      ).rejects.toThrow(/requires a code/);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects a bearer promotion that also pins a target_customer_id', async () => {
      // The customer exists, so the rejection is the bearer coherence rule and
      // not the unknown-customer guard.
      customerRepo.findOne.mockResolvedValueOnce({
        id: '88888888-8888-4888-8888-888888888888',
        tenant_id: 'tenant-1',
        is_active: true,
      });

      await expect(
        service.create('tenant-1', {
          name: 'Campana contradictoria',
          type: PromotionType.PERCENTAGE_DISCOUNT,
          code: 'VERANO25',
          restriction_type: 'bearer',
          target_customer_id: '88888888-8888-4888-8888-888888888888',
          discount_value: 20,
        }),
      ).rejects.toThrow(/must not set a target_customer_id/);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('rejects a bearer promotion with a zero discount (the POS engine skips those)', async () => {
      await expect(
        service.create('tenant-1', {
          name: 'Campana sin descuento',
          type: PromotionType.PERCENTAGE_DISCOUNT,
          code: 'CERO',
          restriction_type: 'bearer',
          discount_value: 0,
        }),
      ).rejects.toThrow(/discount_value greater than 0/);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('lets an update switch an existing coded promotion to bearer', async () => {
      repo.findOne.mockResolvedValueOnce(
        mockPromotion({ code: 'VERANO25', restriction_type: 'global' }),
      );

      await service.update('tenant-1', 'promo-uuid-1', {
        restriction_type: 'bearer',
      });

      expect(repo.save).toHaveBeenCalled();
    });

    it('rejects an update that switches to bearer when the promotion has no code', async () => {
      repo.findOne.mockResolvedValueOnce(
        mockPromotion({ code: null, restriction_type: 'global' }),
      );

      await expect(
        service.update('tenant-1', 'promo-uuid-1', {
          restriction_type: 'bearer',
        }),
      ).rejects.toThrow(/requires a code/);
      expect(repo.save).not.toHaveBeenCalled();
    });
  });

  // ENT-03 (issue #984): the B2B convenio gate. The controller decorator
  // covers `promotions`; THIS service check adds `promotions.convenio` when
  // the payload IS a convenio, with the same 403 copy as the guard.
  describe('convenio capability requirement (ENT-03)', () => {
    const CUSTOMER_ID = '88888888-8888-4888-8888-888888888888';

    const convenioDto = {
      name: 'Convenio ACME',
      type: PromotionType.CONVENIO,
      target_customer_id: CUSTOMER_ID,
      code: 'CONV-A',
      restriction_type: 'customer' as const,
      discount_value: 15,
    };

    beforeEach(() => {
      customerRepo.findOne.mockResolvedValue({
        id: CUSTOMER_ID,
        tenant_id: 'tenant-1',
        is_active: true,
      });
    });

    it('denies a convenio CREATE when the tenant lacks the promotions.convenio bundle', async () => {
      entitlements.snapshot.mockResolvedValue({ capabilities: ['promotions'] });

      await expect(
        service.create('tenant-1', { ...convenioDto }),
      ).rejects.toThrow(
        'La función requiere el plan o el complemento que incluye "promotions.convenio". Actualice su plan para usarla.',
      );
      // Fail closed: no row was written.
      expect(repo.save).not.toHaveBeenCalled();
      expect(entitlements.snapshot).toHaveBeenCalledWith('tenant-1');
    });

    it('allows a convenio CREATE when the bundle is active', async () => {
      await expect(
        service.create('tenant-1', { ...convenioDto }),
      ).resolves.toBeTruthy();
      expect(repo.save).toHaveBeenCalled();
    });

    it('denies switching a promotion TO convenio when the bundle is missing', async () => {
      repo.findOne.mockResolvedValueOnce(
        mockPromotion({ type: PromotionType.PERCENTAGE_DISCOUNT }),
      );
      entitlements.snapshot.mockResolvedValue({ capabilities: ['promotions'] });

      await expect(
        service.update('tenant-1', 'promo-uuid-1', {
          type: PromotionType.CONVENIO,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('denies editing an existing convenio when the payload omits its type', async () => {
      // The PATCH that changes only the discount does not resend `type`.
      repo.findOne.mockResolvedValueOnce(
        mockPromotion({ type: PromotionType.CONVENIO }),
      );
      entitlements.snapshot.mockResolvedValue({ capabilities: ['promotions'] });

      await expect(
        service.update('tenant-1', 'promo-uuid-1', {
          name: 'Convenio editado',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('does not consult entitlements for a non-convenio payload', async () => {
      await service.create('tenant-1', {
        name: '2x1',
        type: PromotionType.BUY_X_GET_Y_FREE,
      });
      expect(entitlements.snapshot).not.toHaveBeenCalled();
    });
  });

  // Issue #947 (S3): the usage cap `max_uses`. Nullable — an explicit JSON
  // null or omission means UNLIMITED — and always a positive integer. The
  // service must persist/pass it through without new rules: create spreads
  // the DTO and update Object.assigns it, so the cap reaches the column
  // exactly as sent, including the null that clears it.
  describe('max_uses cap (issue #947, S3)', () => {
    it('persists max_uses on create', async () => {
      const created = await service.create('tenant-1', {
        name: 'Convenio 50 usos',
        type: PromotionType.PERCENTAGE_DISCOUNT,
        max_uses: 50,
      });
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ max_uses: 50 }),
      );
      expect(created.max_uses).toBe(50);
    });

    it('leaves max_uses unset when omitted (unlimited)', async () => {
      const created = await service.create('tenant-1', {
        name: 'Ilimitada',
        type: PromotionType.PERCENTAGE_DISCOUNT,
      });
      const createArg = repo.create.mock.calls[0][0] as Record<string, unknown>;
      expect('max_uses' in createArg).toBe(false);
      expect(created.max_uses).toBeUndefined();
    });

    it('persists an update of max_uses', async () => {
      repo.findOne.mockResolvedValue(mockPromotion());
      const updated = await service.update('tenant-1', 'promo-uuid-1', {
        max_uses: 10,
      });
      expect(updated.max_uses).toBe(10);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ max_uses: 10 }),
      );
    });

    it('clears max_uses back to unlimited with an explicit null', async () => {
      repo.findOne.mockResolvedValue(mockPromotion({ max_uses: 10 }));
      const updated = await service.update('tenant-1', 'promo-uuid-1', {
        max_uses: null,
      });
      expect(updated.max_uses).toBeNull();
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ max_uses: null }),
      );
    });
  });

  // Issue #947 (S3): DTO-level validation of the cap, checked through the
  // same class-validator surface the global ValidationPipe runs. A cap is
  // only meaningful as a positive integer; null and absence mean unlimited
  // and must stay accepted.
  describe('max_uses DTO validation (issue #947)', () => {
    const base = { name: 'Promo', type: 'percentageDiscount' };

    async function maxUsesErrors(
      dtoClass: new () => CreatePromotionDto | UpdatePromotionDto,
      maxUses: unknown,
    ): Promise<ValidationError[]> {
      const dto = plainToInstance(dtoClass as never, {
        ...base,
        max_uses: maxUses,
      });
      return validate(dto as never);
    }

    it.each([0, -1, 'abc', 1.5])(
      'rejects max_uses %p on create and update',
      async (bad) => {
        const createErrors = await maxUsesErrors(CreatePromotionDto, bad);
        expect(createErrors.some((e) => e.property === 'max_uses')).toBe(true);
        const updateErrors = await maxUsesErrors(UpdatePromotionDto, bad);
        expect(updateErrors.some((e) => e.property === 'max_uses')).toBe(true);
      },
    );

    it('accepts a positive integer cap on create and update', async () => {
      expect(await maxUsesErrors(CreatePromotionDto, 50)).toHaveLength(0);
      expect(await maxUsesErrors(UpdatePromotionDto, 50)).toHaveLength(0);
    });

    it('accepts null and absence as unlimited on create and update', async () => {
      expect(await maxUsesErrors(CreatePromotionDto, null)).toHaveLength(0);
      expect(await maxUsesErrors(UpdatePromotionDto, null)).toHaveLength(0);
      const absentCreate = await validate(
        plainToInstance(CreatePromotionDto, base),
      );
      expect(absentCreate).toHaveLength(0);
      const absentUpdate = await validate(
        plainToInstance(UpdatePromotionDto, base),
      );
      expect(absentUpdate).toHaveLength(0);
    });
  });

  // Issue #1136 (S10, T4): the per-tenant/per-promotion usage report.
  describe('getUsageReport (issue #1136 S10)', () => {
    const usagePromotion = (overrides: Partial<Promotion> = {}): Promotion =>
      mockPromotion({
        used_count: 3,
        max_uses: 5,
        max_uses_period: 'month',
        max_uses_window_started_at: new Date('2026-01-15T06:00:00Z'),
        ...overrides,
      });

    const windowRow = () => [
      {
        started_at: new Date('2026-02-01T06:00:00Z'),
        count: '5',
      },
    ];

    const bucketRows = () => [
      // The mock stand-in for the SQL sorts ASC like the real ORDER BY.
      { period_start: '2026-01-01 00:00:00', count: 2 },
      { period_start: '2026-02-01 00:00:00', count: 5 },
    ];

    const listRows = () => [
      {
        invoice_id: 'inv-9',
        invoice_number: '001-001-01-00000009',
        redeemed_at: new Date('2026-02-03T15:00:00Z'),
        source_device_id: 'POS-1',
        source_sequence: '12',
        invoice_is_canceled: false,
      },
      {
        invoice_id: 'inv-4',
        invoice_number: '001-001-01-00000004',
        redeemed_at: new Date('2026-01-20T16:00:00Z'),
        source_device_id: null,
        source_sequence: null,
        // S17/D10: a voided invoice's book row stays listed (audit) and is
        // flagged instead of removed.
        invoice_is_canceled: true,
      },
    ];

    function installReportFixtures(promotion: Promotion): void {
      repo.findOne = jest.fn().mockResolvedValue(promotion);
      transactionalManager.query.mockImplementation(async (sql: string) => {
        // The tenant-bound transaction starts by binding app.tenant_id.
        if (sql === TENANT_CONTEXT_SET_CONFIG_SQL) return [];
        if (sql.includes('GREATEST')) return windowRow();
        if (sql.includes('GROUP BY')) return bucketRows();
        if (sql.includes('LIMIT')) return listRows();
        if (sql.includes('total_redemptions'))
          return [{ total_redemptions: 7 }];
        throw new Error(`unexpected SQL in test: ${sql}`);
      });
    }

    it('rejects a malformed calendar date with 400 before opening any transaction', async () => {
      await expect(
        service.getUsageReport('tenant-1', 'promo-uuid-1', {
          from: '2026-13-01',
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getUsageReport('tenant-1', 'promo-uuid-1', {
          from: 'no-es-fecha',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(transactionalDataSource.transaction).not.toHaveBeenCalled();
    });

    it('rejects a well-formed but nonsensical calendar date (2026-02-30) with 400', async () => {
      await expect(
        service.getUsageReport('tenant-1', 'promo-uuid-1', {
          from: '2026-02-30',
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.getUsageReport('tenant-1', 'promo-uuid-1', {
          to: '2026-02-30',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(transactionalDataSource.transaction).not.toHaveBeenCalled();
    });

    it('rejects from > to with 400 before any transaction and leaves no effects', async () => {
      await expect(
        service.getUsageReport('tenant-1', 'promo-uuid-1', {
          from: '2026-03-01',
          to: '2026-02-01',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(transactionalDataSource.transaction).not.toHaveBeenCalled();
    });

    it('a foreign tenants promotion id is a 404 and NO report query ever runs', async () => {
      repo.findOne = jest.fn().mockResolvedValue(null);
      await expect(
        service.getUsageReport('tenant-1', 'promo-uuid-1', {}),
      ).rejects.toThrow(NotFoundException);
      // Only the transaction's own app.tenant_id binding ran — no report SQL.
      expect(
        transactionalManager.query.mock.calls.filter(
          ([sql]) => sql !== TENANT_CONTEXT_SET_CONFIG_SQL,
        ),
      ).toHaveLength(0);
    });

    it('defaults groupBy to the promotions max_uses_period and computes the window with the gate formula', async () => {
      installReportFixtures(usagePromotion());

      const report = await service.getUsageReport(
        'tenant-1',
        'promo-uuid-1',
        {},
      );

      // The window query received the promotion period as $3 (the default).
      const windowCall = transactionalManager.query.mock.calls.find(([sql]) =>
        String(sql).includes('GREATEST'),
      );
      expect(windowCall?.[1]).toEqual([
        'tenant-1',
        'promo-uuid-1',
        'month',
        expect.anything(),
      ]);
      expect(report.window).toEqual({
        period: 'month',
        started_at: '2026-02-01T06:00:00.000Z',
      });
      expect(report.consumption).toEqual({
        current_window_redemptions: 5,
        max_uses: 5,
        remaining: 0,
        used_count: 3,
      });
    });

    it('an explicit groupBy overrides the default and month buckets are sliced to YYYY-MM', async () => {
      installReportFixtures(usagePromotion({ max_uses_period: 'day' }));

      const report = await service.getUsageReport('tenant-1', 'promo-uuid-1', {
        groupBy: 'month',
      });

      const bucketCall = transactionalManager.query.mock.calls.find(([sql]) =>
        String(sql).includes('GROUP BY'),
      );
      expect(bucketCall?.[1]).toEqual([
        'tenant-1',
        'promo-uuid-1',
        'month',
        null,
        null,
      ]);
      expect(report.buckets.map((b) => b.period_start)).toEqual([
        '2026-01',
        '2026-02',
      ]);
      expect(report.total_redemptions).toBe(7);
      // Verbatim: ventas que usaron el convenio — invoice_number of the REAL
      // invoices, newest first, numeric source_sequence, ISO redeemed_at.
      expect(report.redemptions.map((r) => r.invoice_id)).toEqual([
        'inv-9',
        'inv-4',
      ]);
      expect(report.redemptions[0]).toEqual({
        invoice_id: 'inv-9',
        invoice_number: '001-001-01-00000009',
        redeemed_at: '2026-02-03T15:00:00.000Z',
        source_device_id: 'POS-1',
        source_sequence: 12,
        invoice_is_canceled: false,
      });
      expect(report.redemptions[1].source_sequence).toBeNull();
      expect(report.redemptions[1].source_device_id).toBeNull();
      // S17/D10: the voided invoice's book row is flagged, never dropped.
      expect(report.redemptions[1].invoice_is_canceled).toBe(true);
      // The consumption queries share the gate's is_canceled = false filter
      // (the real behavior is proven against PostgreSQL in the void-quota
      // e2e); the audit list and the all-time total do NOT filter.
      const windowSql = String(
        transactionalManager.query.mock.calls.find(([sql]) =>
          String(sql).includes('GREATEST'),
        )?.[0],
      );
      const bucketSql = String(
        transactionalManager.query.mock.calls.find(([sql]) =>
          String(sql).includes('GROUP BY'),
        )?.[0],
      );
      const listSql = String(
        transactionalManager.query.mock.calls.find(([sql]) =>
          String(sql).includes('LIMIT'),
        )?.[0],
      );
      expect(windowSql).toContain('i.is_canceled = false');
      expect(bucketSql).toContain('i.is_canceled = false');
      expect(listSql).toContain('i.is_canceled AS invoice_is_canceled');
      expect(listSql).not.toContain('AND i.is_canceled = false');
    });

    it('a NULL max_uses_period reports window: null, no window count, and remaining from used_count (accumulated cap)', async () => {
      installReportFixtures(
        usagePromotion({
          max_uses_period: null,
          max_uses_window_started_at: null,
        }),
      );

      const report = await service.getUsageReport(
        'tenant-1',
        'promo-uuid-1',
        {},
      );

      expect(report.window).toBeNull();
      expect(report.consumption.current_window_redemptions).toBeNull();
      expect(report.consumption.max_uses).toBe(5);
      expect(report.consumption.remaining).toBe(2);
      expect(report.consumption.used_count).toBe(3);
      // The gate window SQL is never issued in accumulated mode.
      expect(
        transactionalManager.query.mock.calls.some(([sql]) =>
          String(sql).includes('GREATEST'),
        ),
      ).toBe(false);
    });
  });
});
