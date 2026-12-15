import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/models/sales/promotion_entity.dart';
import 'package:pos_app/data/mappers/sales_mapper.dart';
import 'package:pos_app/domain/models/sales/promotion.dart';

void main() {
  late AppDatabase database;

  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await database.close();
  });

  group('PromotionDao - Floor SQLite Integration Tests', () {
    test('inserta, recupera por prioridad y filtra promociones activas', () async {
      final p1 = PromotionEntity(
        id: 'p-1',
        name: 'Promo 10% Bebidas',
        type: 'percentageDiscount',
        targetCategoryId: 'Bebidas',
        discountValue: 10.0,
        priority: 5,
        isActive: true,
      );

      final p2 = PromotionEntity(
        id: 'p-2',
        name: '2x1 Cerveza',
        type: 'buyXGetYFree',
        targetProductId: 'prod-beer',
        buyQuantity: 1,
        getQuantity: 1,
        priority: 10, // Mayor prioridad
        isActive: true,
      );

      final pInactive = PromotionEntity(
        id: 'p-3',
        name: 'Promo Inactiva',
        type: 'fixedDiscount',
        targetProductId: 'prod-other',
        discountValue: 20.0,
        priority: 1,
        isActive: false,
      );

      await database.promotionDao.savePromotions([p1, p2, pInactive]);

      final activeList = await database.promotionDao.getActivePromotions();
      expect(activeList.length, equals(2));
      // Debe venir ordenado por prioridad DESC (primero p-2 con prioridad 10)
      expect(activeList.first.id, equals('p-2'));
      expect(activeList.last.id, equals('p-1'));
    });

    test('filtra promociones por target_product_id y target_category_id', () async {
      final pProduct = PromotionEntity(
        id: 'p-prod',
        name: 'Descuento Hamburguesa',
        type: 'fixedDiscount',
        targetProductId: 'prod-burger',
        discountValue: 25.0,
        isActive: true,
      );

      final pCat = PromotionEntity(
        id: 'p-cat',
        name: 'Descuento Comida',
        type: 'percentageDiscount',
        targetCategoryId: 'Comida',
        discountValue: 15.0,
        isActive: true,
      );

      await database.promotionDao.savePromotion(pProduct);
      await database.promotionDao.savePromotion(pCat);

      final byProduct = await database.promotionDao.getPromotionsByProduct('prod-burger');
      expect(byProduct.length, equals(1));
      expect(byProduct.first.name, equals('Descuento Hamburguesa'));

      // T0.5c: getPromotionsByCategory was deleted (zero callers — the engine
      // now matches promotions strictly by category id in memory, never via a
      // free-text category DAO lookup).
    });

    test('SalesMapper convierte bidireccionalmente todos los campos de Promotion', () {
      final domain = const Promotion(
        id: 'p-full',
        name: 'Happy Hour Viernes y Sábados',
        type: PromotionType.buyXGetYFree,
        targetProductId: 'prod-cocktail',
        targetCategoryId: 'Licores',
        buyQuantity: 1,
        getQuantity: 1,
        discountValue: 0.0,
        minOrderAmount: 200.0,
        daysOfWeek: [5, 6],
        startTime: '18:00',
        endTime: '21:00',
        startDate: 1760000000000,
        endDate: 1770000000000,
        priority: 8,
        isStackable: false,
        isActive: true,
      );

      final entity = SalesMapper.toPromotionEntity(domain);
      expect(entity.id, equals('p-full'));
      expect(entity.daysOfWeek, equals('5,6'));
      expect(entity.startTime, equals('18:00'));
      expect(entity.endTime, equals('21:00'));
      expect(entity.isStackable, isFalse);

      final roundtrip = SalesMapper.toPromotionDomain(entity);
      expect(roundtrip, equals(domain));
    });

    // Regression: dashboard stored '' instead of null for unset targets before
    // the PromotionForm fix. A blank-string targetProductId/targetCategoryId
    // must map to null so the POS engine's isGlobal check works correctly.
    test('SalesMapper trata targetProductId y targetCategoryId vacíos como null (regresión)', () {
      final entityWithBlankTargets = PromotionEntity(
        id: 'p-blank',
        name: '10% Global',
        type: 'percentageDiscount',
        targetProductId: '',   // blank stored by dashboard before fix
        targetCategoryId: '',  // blank stored by dashboard before fix
        discountValue: 10.0,
        isActive: true,
      );

      final domain = SalesMapper.toPromotionDomain(entityWithBlankTargets);

      // Both blank strings must become null so isGlobal evaluates to true
      // in the PromotionsEngine and the discount applies to every cart line.
      expect(domain.targetProductId, isNull);
      expect(domain.targetCategoryId, isNull);
    });

    // Convenio comercial: el vínculo con el cliente, el código y el alcance
    // deben sobrevivir el round-trip entity -> dominio, o el engine recibe
    // una promoción sin target y nunca la aplica.
    test('SalesMapper preserva los campos del convenio en ambas direcciones', () {
      const domain = Promotion(
        id: 'promo-conv-1',
        name: 'Convenio ACME',
        type: PromotionType.convenio,
        targetCustomerId: 'cust-acme',
        code: 'CONV-ACME',
        restrictionType: 'customer',
        usedCount: 7,
        discountValue: 15.0,
        isActive: true,
      );

      final entity = SalesMapper.toPromotionEntity(domain);
      expect(entity.type, 'convenio');
      expect(entity.targetCustomerId, 'cust-acme');
      expect(entity.code, 'CONV-ACME');
      expect(entity.restrictionType, 'customer');
      expect(entity.usedCount, 7);

      final roundtrip = SalesMapper.toPromotionDomain(entity);
      expect(roundtrip, equals(domain));
    });

    test('SalesMapper trata targetCustomerId vacío como null (no convenio)', () {
      final entity = PromotionEntity(
        id: 'promo-conv-blank',
        name: 'Convenio sin cliente',
        type: 'convenio',
        targetCustomerId: '',
        discountValue: 15.0,
        isActive: true,
      );

      final domain = SalesMapper.toPromotionDomain(entity);

      expect(domain.targetCustomerId, isNull);
    });

    test('persiste y recupera un convenio desde SQLite', () async {
      final convenio = PromotionEntity(
        id: 'promo-conv-db',
        name: 'Convenio ACME',
        type: 'convenio',
        targetCustomerId: 'cust-acme',
        code: 'CONV-ACME',
        restrictionType: 'customer',
        usedCount: 2,
        discountValue: 15.0,
        priority: 10,
        isActive: true,
      );

      await database.promotionDao.savePromotion(convenio);
      final saved = await database.promotionDao.getAllPromotions();

      expect(saved, hasLength(1));
      expect(saved.first.targetCustomerId, 'cust-acme');
      expect(saved.first.code, 'CONV-ACME');
      expect(saved.first.restrictionType, 'customer');
      expect(saved.first.usedCount, 2);
    });

    // Issue #947: el cupo (max_uses) debe sobrevivir el round-trip SQLite con
    // valor y con null (null = ilimitado), en la entidad y en el mapper.
    test('round-trip de max_uses con valor y con null (#947)', () async {
      final conCupo = PromotionEntity(
        id: 'promo-cupo-50',
        name: 'Convenio 50 usos',
        type: 'percentageDiscount',
        code: 'CORPO10',
        restrictionType: 'bearer',
        usedCount: 12,
        maxUses: 50,
        discountValue: 10.0,
        isActive: true,
      );
      final sinCupo = PromotionEntity(
        id: 'promo-sin-cupo',
        name: 'Promo ilimitada',
        type: 'percentageDiscount',
        discountValue: 5.0,
        isActive: true,
      );

      await database.promotionDao.savePromotions([conCupo, sinCupo]);
      final saved = await database.promotionDao.getAllPromotions();

      expect(saved, hasLength(2));
      final recuperadoConCupo = saved.firstWhere((p) => p.id == 'promo-cupo-50');
      expect(recuperadoConCupo.maxUses, 50);
      expect(recuperadoConCupo.usedCount, 12);

      final recuperadoSinCupo = saved.firstWhere((p) => p.id == 'promo-sin-cupo');
      expect(recuperadoSinCupo.maxUses, isNull);
    });

    test('SalesMapper preserva maxUses en ambas direcciones (#947)', () {
      const domain = Promotion(
        id: 'promo-cupo-mapper',
        name: 'Convenio 50 usos',
        type: PromotionType.convenio,
        targetCustomerId: 'cust-acme',
        code: 'CORPO10',
        restrictionType: 'bearer',
        usedCount: 12,
        maxUses: 50,
        discountValue: 10.0,
        isActive: true,
      );

      final entity = SalesMapper.toPromotionEntity(domain);
      expect(entity.maxUses, 50);

      final roundtrip = SalesMapper.toPromotionDomain(entity);
      expect(roundtrip, equals(domain));

      // Y sin cupo: null debe llegar como null a la entidad.
      const sinCupo = Promotion(
        id: 'promo-sin-cupo-mapper',
        name: 'Ilimitada',
        type: PromotionType.percentageDiscount,
        discountValue: 5.0,
      );
      expect(SalesMapper.toPromotionEntity(sinCupo).maxUses, isNull);
    });
  });
}
