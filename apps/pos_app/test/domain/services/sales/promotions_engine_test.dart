import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/models/inventory/product.dart';
import 'package:pos_app/domain/models/sales/promotion.dart';
import 'package:pos_app/domain/services/sales/promotions_engine.dart';

void main() {
  late PromotionsEngine engine;

  final pBeer = const Product(
    id: 'prod-beer',
    name: 'Cerveza Toña',
    uom: 'UND',
    stock: 50,
    averageCost: 30,
    sellPrice: 60,
    category: 'Bebidas',
    categoryId: 'cat-bebidas-uuid',
  );

  final pBurger = const Product(
    id: 'prod-burger',
    name: 'Hamburguesa Doble Carne',
    uom: 'UND',
    stock: 20,
    averageCost: 80,
    sellPrice: 150,
    category: 'Comida',
    categoryId: 'cat-comida-uuid',
  );

  final pWings = const Product(
    id: 'prod-wings',
    name: 'Alitas BBQ',
    uom: 'UND',
    stock: 30,
    averageCost: 70,
    sellPrice: 120,
    category: 'Comida',
    categoryId: 'cat-comida-uuid',
  );

  CartItem item(Product p, double qty) => CartItem(
        productId: p.id,
        productName: p.name,
        unitPrice: p.sellPrice,
        taxRate: 0.15,
        category: p.category,
        categoryId: p.categoryId,
        quantity: qty,
      );

  setUp(() {
    engine = const PromotionsEngine();
  });

  group('PromotionsEngine - 2x1 / BuyXGetYFree Triangulation', () {
    final promo2x1 = const Promotion(
      id: 'promo-2x1-beer',
      name: '2x1 en Cerveza Toña',
      type: PromotionType.buyXGetYFree,
      targetProductId: 'prod-beer',
      buyQuantity: 1,
      getQuantity: 1, // Buy 1 Get 1 Free -> each pair gets 1 free (60 C$)
    );

    test('aplica 0 descuento cuando no se alcanza la cantidad mínima', () {
      final cart = [item(pBeer, 1)];
      final result = engine.evaluate(cart: cart, promotions: [promo2x1]);

      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });

    test('aplica 1 ítem gratis con 2 unidades en carrito (2x1 exacto)', () {
      final cart = [item(pBeer, 2)];
      final result = engine.evaluate(cart: cart, promotions: [promo2x1]);

      expect(result.totalDiscount, equals(60.0));
      expect(result.appliedPromotions.length, equals(1));
      expect(result.appliedPromotions.first.promotionId, equals('promo-2x1-beer'));
      expect(result.appliedPromotions.first.discountAmount, equals(60.0));
    });

    test('aplica 2 ítems gratis con 5 unidades en carrito (2 pares calificados + 1 sobrante)', () {
      final cart = [item(pBeer, 5)];
      final result = engine.evaluate(cart: cart, promotions: [promo2x1]);

      expect(result.totalDiscount, equals(120.0)); // 2 * 60 C$
    });

    test('triangula promoción 3x2 (Buy 2 Get 1 Free)', () {
      final promo3x2 = const Promotion(
        id: 'promo-3x2-wings',
        name: '3x2 en Alitas BBQ',
        type: PromotionType.buyXGetYFree,
        targetProductId: 'prod-wings',
        buyQuantity: 2,
        getQuantity: 1,
      );

      final cart2 = [item(pWings, 2)];
      expect(engine.evaluate(cart: cart2, promotions: [promo3x2]).totalDiscount, equals(0.0));

      final cart3 = [item(pWings, 3)];
      expect(engine.evaluate(cart: cart3, promotions: [promo3x2]).totalDiscount, equals(120.0));

      final cart7 = [item(pWings, 7)];
      expect(engine.evaluate(cart: cart7, promotions: [promo3x2]).totalDiscount, equals(240.0)); // 2 sets * 120
    });
  });

  group('PromotionsEngine - Percentage Discount Triangulation', () {
    test('aplica porcentaje de descuento en producto específico (20% en Hamburguesas)', () {
      final promo20 = const Promotion(
        id: 'promo-20-burger',
        name: '20% en Hamburguesas',
        type: PromotionType.percentageDiscount,
        targetProductId: 'prod-burger',
        discountValue: 20.0, // 20%
      );

      final cart = [item(pBurger, 2)]; // 2 * 150 = 300 C$
      final result = engine.evaluate(cart: cart, promotions: [promo20]);

      expect(result.totalDiscount, equals(60.0)); // 20% de 300 = 60 C$
    });

    test('aplica porcentaje de descuento por categoría (10% en toda la categoría Bebidas)', () {
      final promoCat = const Promotion(
        id: 'promo-10-drinks',
        name: '10% en Bebidas',
        type: PromotionType.percentageDiscount,
        targetCategoryId: 'cat-bebidas-uuid',
        discountValue: 10.0,
      );

      final cart = [
        item(pBeer, 4), // 4 * 60 = 240 C$ -> 24 C$ desc
        item(pBurger, 1), // 150 C$ (Comida, no califica)
      ];
      final result = engine.evaluate(cart: cart, promotions: [promoCat]);

      expect(result.totalDiscount, equals(24.0));
    });
  });

  group('PromotionsEngine - Fixed Amount Discount Triangulation', () {
    test('aplica descuento fijo en córdobas por producto', () {
      final promoFixed = const Promotion(
        id: 'promo-fixed-30',
        name: 'C\$30 de descuento en Hamburguesa',
        type: PromotionType.fixedDiscount,
        targetProductId: 'prod-burger',
        discountValue: 30.0,
      );

      final cart = [item(pBurger, 2)];
      final result = engine.evaluate(cart: cart, promotions: [promoFixed]);

      expect(result.totalDiscount, equals(60.0)); // 2 * 30 C$
    });

    test('el descuento fijo nunca supera el precio unitario del producto', () {
      final promoOver = const Promotion(
        id: 'promo-fixed-over',
        name: 'C\$100 de descuento en Cerveza',
        type: PromotionType.fixedDiscount,
        targetProductId: 'prod-beer',
        discountValue: 100.0, // Precio es 60
      );

      final cart = [item(pBeer, 1)];
      final result = engine.evaluate(cart: cart, promotions: [promoOver]);

      expect(result.totalDiscount, equals(60.0)); // Tope en 60 C$
    });
  });

  group('PromotionsEngine - Happy Hour & Schedule Triangulation', () {
    final happyHourPromo = const Promotion(
      id: 'promo-happy-hour',
      name: 'Happy Hour Cervezas 2x1',
      type: PromotionType.buyXGetYFree,
      targetProductId: 'prod-beer',
      buyQuantity: 1,
      getQuantity: 1,
      daysOfWeek: [5, 6], // Viernes y Sábado
      startTime: '17:00',
      endTime: '20:00',
    );

    test('aplica promoción dentro del horario y día válido (Viernes 18:30)', () {
      final friday1830 = DateTime(2026, 8, 28, 18, 30); // 2026-08-28 es Viernes (weekday 5)
      final cart = [item(pBeer, 2)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [happyHourPromo],
        currentTime: friday1830,
      );

      expect(result.totalDiscount, equals(60.0));
      expect(result.appliedPromotions, isNotEmpty);
    });

    test('rechaza promoción fuera de la ventana horaria (Viernes 21:05)', () {
      final friday2105 = DateTime(2026, 8, 28, 21, 5);
      final cart = [item(pBeer, 2)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [happyHourPromo],
        currentTime: friday2105,
      );

      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });

    test('rechaza promoción en día no configurado (Jueves 18:30)', () {
      final thursday1830 = DateTime(2026, 8, 27, 18, 30); // Jueves (weekday 4)
      final cart = [item(pBeer, 2)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [happyHourPromo],
        currentTime: thursday1830,
      );

      expect(result.totalDiscount, equals(0.0));
    });
  });

  group('PromotionsEngine - Minimum Order Amount & Stacking Rules', () {
    test('requiere monto mínimo de compra antes de aplicar el descuento', () {
      final promoMin = const Promotion(
        id: 'promo-min-order',
        name: '15% en compras mayores a C\$300',
        type: PromotionType.percentageDiscount,
        targetCategoryId: 'cat-comida-uuid',
        discountValue: 15.0,
        minOrderAmount: 300.0,
      );

      // Carrito con 150 C$ (< 300)
      final cartSmall = [item(pBurger, 1)];
      expect(engine.evaluate(cart: cartSmall, promotions: [promoMin]).totalDiscount, equals(0.0));

      // Carrito con 420 C$ (>= 300)
      final cartLarge = [
        item(pBurger, 2), // 300
        item(pWings, 1),  // 120
      ];
      final res = engine.evaluate(cart: cartLarge, promotions: [promoMin]);
      expect(res.totalDiscount, equals(63.0)); // 15% de 420 = 63.0 C$
    });

    test('promociones inactivas son ignoradas', () {
      final promoDisabled = const Promotion(
        id: 'promo-disabled',
        name: 'Inactiva',
        type: PromotionType.percentageDiscount,
        targetProductId: 'prod-burger',
        discountValue: 50.0,
        isActive: false,
      );

      final cart = [item(pBurger, 2)];
      expect(engine.evaluate(cart: cart, promotions: [promoDisabled]).totalDiscount, equals(0.0));
    });
  });

  group('PromotionsEngine - Strict category identity (T0.5c)', () {
    final promoByCat = const Promotion(
      id: 'promo-cat-strict',
      name: '10% Bebidas (id estricto)',
      type: PromotionType.percentageDiscount,
      targetCategoryId: 'cat-bebidas-uuid',
      discountValue: 10.0,
    );

    test('matchea una línea cuyo categoryId es exactamente igual al target', () {
      final cart = [item(pBeer, 2)]; // 2 * 60 = 120 C$
      final result = engine.evaluate(cart: cart, promotions: [promoByCat]);

      expect(result.totalDiscount, equals(12.0));
    });

    test('no matchea una línea con un categoryId distinto', () {
      final cart = [item(pBurger, 2)]; // cat-comida-uuid != cat-bebidas-uuid
      final result = engine.evaluate(cart: cart, promotions: [promoByCat]);

      expect(result.totalDiscount, equals(0.0));
    });

    test('no matchea una línea con categoryId null', () {
      final line = item(pBeer, 2).copyWith(categoryId: null);
      final result = engine.evaluate(cart: [line], promotions: [promoByCat]);

      expect(result.totalDiscount, equals(0.0));
    });

    test('no matchea cuando el id solo difiere en mayúsculas/minúsculas', () {
      // El mundo viejo foldaba a minúsculas (string match difuso). T0.5c exige
      // igualdad exacta por id: sin case folding, sin trimming.
      final promoLowerCase = promoByCat.copyWith(targetCategoryId: 'cat-bebidas-uuid'.toUpperCase());
      final cart = [item(pBeer, 2)];
      final result = engine.evaluate(cart: cart, promotions: [promoLowerCase]);

      expect(result.totalDiscount, equals(0.0));
    });

    test('una promoción global (target null) matchea toda línea, incluso con categoryId null', () {
      const globalPromo = Promotion(
        id: 'promo-global',
        name: '5% en todo',
        type: PromotionType.percentageDiscount,
        discountValue: 5.0,
      );

      final withCategory = item(pBeer, 2); // 120 C$ -> 6 C$
      final withoutCategory = item(pBurger, 2).copyWith(categoryId: null); // 300 C$ -> 15 C$
      final result = engine.evaluate(
        cart: [withCategory, withoutCategory],
        promotions: [globalPromo],
      );

      expect(result.totalDiscount, equals(21.0));
    });

    test('el descuento fijo también respeta la identidad estricta de categoría', () {
      final promoFixed = const Promotion(
        id: 'promo-fixed-cat',
        name: 'C\$10 en Bebidas',
        type: PromotionType.fixedDiscount,
        targetCategoryId: 'cat-bebidas-uuid',
        discountValue: 10.0,
      );

      final match = engine.evaluate(cart: [item(pBeer, 1)], promotions: [promoFixed]);
      final noMatch = engine.evaluate(cart: [item(pBurger, 1)], promotions: [promoFixed]);

      expect(match.totalDiscount, equals(10.0));
      expect(noMatch.totalDiscount, equals(0.0));
    });
  });

  group('PromotionsEngine - DGI Fiscal Impact Calculation', () {
    test('calcula correctamente subtotal bruto, descuentos, subtotal neto e IVA 15%', () {
      final promo = const Promotion(
        id: 'promo-20-burger',
        name: '20% Descuento',
        type: PromotionType.percentageDiscount,
        targetProductId: 'prod-burger',
        discountValue: 20.0,
      );

      final cart = [
        item(pBurger, 2), // Bruto: 300 C$, Descuento: 60 C$ -> Neto: 240 C$
        item(pBeer, 1),   // Bruto: 60 C$, Descuento: 0 -> Neto: 60 C$
      ];

      final evaluation = engine.evaluate(cart: cart, promotions: [promo]);

      final grossSubtotal = cart.fold(0.0, (sum, i) => sum + (i.unitPrice * i.quantity)); // 360 C$
      final totalDiscount = evaluation.totalDiscount; // 60 C$
      final netSubtotal = grossSubtotal - totalDiscount; // 300 C$
      final vatAmount = netSubtotal * 0.15; // 45 C$
      final totalInvoice = netSubtotal + vatAmount; // 345 C$

      expect(grossSubtotal, equals(360.0));
      expect(totalDiscount, equals(60.0));
      expect(netSubtotal, equals(300.0));
      expect(vatAmount, equals(45.0));
      expect(totalInvoice, equals(345.0));
    });
  });

  // Issue #946: bearer scope — the code is the carrier. A bearer promotion
  // must NEVER auto-apply: it applies only when its code was presented at the
  // till, and it never asks for a customer.
  group('PromotionsEngine - alcance bearer (codigo portador)', () {
    final promoBearer = Promotion(
      id: 'promo-bearer-verano',
      name: 'Campana VERANO25',
      type: PromotionType.percentageDiscount,
      code: 'VERANO25',
      restrictionType: 'bearer',
      discountValue: 20.0,
    );

    test('no se aplica sola cuando el codigo no fue presentado', () {
      final cart = [item(pBurger, 1)];
      final result = engine.evaluate(cart: cart, promotions: [promoBearer]);

      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });

    test('aplica el 20% cuando el codigo fue presentado', () {
      final cart = [item(pBurger, 1)]; // 150 C$ -> 30 C$ de descuento
      final result = engine.evaluate(
        cart: cart,
        promotions: [promoBearer],
        presentedCodes: {'VERANO25'},
      );

      expect(result.totalDiscount, equals(30.0));
      expect(result.appliedPromotions.length, equals(1));
      expect(result.appliedPromotions.first.code, equals('VERANO25'));
    });

    test('el codigo presentado se normaliza (espacios y mayusculas)', () {
      final cart = [item(pBurger, 1)];
      final result = engine.evaluate(
        cart: cart,
        promotions: [promoBearer],
        presentedCodes: {'  verano25 '},
      );

      expect(result.totalDiscount, equals(30.0));
    });

    test('un convenio bearer se aplica sin cliente seleccionado', () {
      final promoConvenioBearer = Promotion(
        id: 'promo-convenio-abierto',
        name: 'Convenio abierto',
        type: PromotionType.convenio,
        code: 'ABIERTO10',
        restrictionType: 'bearer',
        discountValue: 10.0,
      );
      final cart = [item(pBurger, 1)]; // 150 C$ -> 15 C$
      final result = engine.evaluate(
        cart: cart,
        promotions: [promoConvenioBearer],
        presentedCodes: {'ABIERTO10'},
      );

      expect(result.totalDiscount, equals(15.0));
    });

    test('validateCode reporta la existencia, el estado activo y la vigencia', () {
      final now = DateTime(2026, 12, 14, 12);

      expect(
        engine
            .validateCode(
              code: 'VERANO25',
              promotions: [promoBearer],
              currentTime: now,
            )
            .isValid,
        isTrue,
      );
      expect(
        engine
            .validateCode(code: 'NOEXISTE', promotions: [promoBearer], currentTime: now)
            .rejection,
        equals(PromotionCodeRejection.notFound),
      );
      expect(
        engine
            .validateCode(
              code: 'VERANO25',
              promotions: [promoBearer.copyWith(isActive: false)],
              currentTime: now,
            )
            .rejection,
        equals(PromotionCodeRejection.inactive),
      );
      expect(
        engine
            .validateCode(
              code: 'VERANO25',
              promotions: [
                promoBearer.copyWith(
                  startDate: now.add(const Duration(days: 1)).millisecondsSinceEpoch,
                ),
              ],
              currentTime: now,
            )
            .rejection,
        equals(PromotionCodeRejection.notStarted),
      );
      expect(
        engine
            .validateCode(
              code: 'VERANO25',
              promotions: [
                promoBearer.copyWith(
                  endDate: now.subtract(const Duration(days: 1)).millisecondsSinceEpoch,
                ),
              ],
              currentTime: now,
            )
            .rejection,
        equals(PromotionCodeRejection.expired),
      );
      // Un código de una promoción global/customer no es canjeable en caja.
      expect(
        engine
            .validateCode(
              code: 'SOLO-CLIENTE',
              promotions: [
                promoBearer.copyWith(
                  code: 'SOLO-CLIENTE',
                  restrictionType: 'customer',
                ),
              ],
              currentTime: now,
            )
            .rejection,
        equals(PromotionCodeRejection.notBearer),
      );
    });
  });

  // Issue #947: cupo máximo de usos (max_uses). Un convenio con el cupo
  // agotado (usedCount >= maxUses) deja de aplicarse; null = ilimitado y se
  // comporta exactamente como hoy.
  group('PromotionsEngine - cupo max_uses (issue #947)', () {
    Promotion bearerWithCap({required int usedCount, int? maxUses}) =>
        Promotion(
          id: 'promo-cupo-1',
          name: 'Convenio Corporativo 50',
          type: PromotionType.percentageDiscount,
          code: 'CORPO10',
          restrictionType: 'bearer',
          usedCount: usedCount,
          maxUses: maxUses,
          discountValue: 10.0,
        );

    test('maxUses null aplica sin límite (comportamiento actual intacto)', () {
      final promo = bearerWithCap(usedCount: 999999, maxUses: null);
      final cart = [item(pBurger, 1)]; // 150 C$ -> 15 C$

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
      );

      expect(result.totalDiscount, equals(15.0));
      expect(result.appliedPromotions, hasLength(1));
    });

    test('usedCount < maxUses todavía aplica', () {
      final promo = bearerWithCap(usedCount: 49, maxUses: 50);
      final cart = [item(pBurger, 1)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
      );

      expect(result.totalDiscount, equals(15.0));
      expect(result.appliedPromotions, hasLength(1));
    });

    test('usedCount == maxUses: validateCode rechaza con usageLimitReached y evaluate no descuenta', () {
      final promo = bearerWithCap(usedCount: 50, maxUses: 50);
      final cart = [item(pBurger, 1)];

      final validation = engine.validateCode(
        code: 'CORPO10',
        promotions: [promo],
      );
      expect(validation.isValid, isFalse);
      expect(validation.rejection, equals(PromotionCodeRejection.usageLimitReached));
      expect(validation.promotion, isNull);

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
      );
      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
      expect(result.itemDiscounts, isEmpty);
    });

    test('usedCount > maxUses: igual rechazo y cero descuento', () {
      final promo = bearerWithCap(usedCount: 51, maxUses: 50);
      final cart = [item(pBurger, 1)];

      final validation = engine.validateCode(
        code: 'CORPO10',
        promotions: [promo],
      );
      expect(validation.rejection, equals(PromotionCodeRejection.usageLimitReached));

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
      );
      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });

    test('un convenio agotado no bloquea otras promociones válidas del mismo carrito', () {
      final agotado = bearerWithCap(usedCount: 50, maxUses: 50);
      final vigente = const Promotion(
        id: 'promo-categoria-10',
        name: '10% en Comida',
        type: PromotionType.percentageDiscount,
        targetCategoryId: 'cat-comida-uuid',
        discountValue: 10.0,
      );
      final cart = [item(pBurger, 1)]; // 150 C$: vigente da 15 C$

      final result = engine.evaluate(
        cart: cart,
        promotions: [agotado, vigente],
        presentedCodes: {'CORPO10'},
      );

      expect(result.totalDiscount, equals(15.0));
      expect(result.appliedPromotions.map((p) => p.promotionId), ['promo-categoria-10']);
    });

    test('cupo agotado excluye también promociones globales y de convenio customer', () {
      final globalAgotada = const Promotion(
        id: 'promo-global-agotada',
        name: '10% global agotada',
        type: PromotionType.percentageDiscount,
        usedCount: 3,
        maxUses: 3,
        discountValue: 10.0,
      );
      final convenioCustomerAgotado = const Promotion(
        id: 'promo-conv-customer-agotado',
        name: 'Convenio ACME agotado',
        type: PromotionType.convenio,
        targetCustomerId: 'cust-acme',
        restrictionType: 'customer',
        usedCount: 10,
        maxUses: 10,
        discountValue: 50.0,
      );
      final cart = [item(pBurger, 1)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [globalAgotada, convenioCustomerAgotado],
        selectedCustomerId: 'cust-acme',
      );

      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });

    test('bearer presentado con cupo agotado: rechazo y cero descuento', () {
      final promo = bearerWithCap(usedCount: 50, maxUses: 50);
      final cart = [item(pBurger, 1)];

      final validation = engine.validateCode(
        code: 'corpo10', // normalizado
        promotions: [promo],
      );
      expect(validation.rejection, equals(PromotionCodeRejection.usageLimitReached));

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'corpo10'},
      );
      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });
  });

  group('PromotionsEngine - cupo por período (issue #1136, S8/T5)', () {
    Promotion windowed({
      required String? period,
      required int usedCount,
      int? maxUses,
      String? windowStartedAt,
    }) =>
        Promotion(
          id: 'promo-ventana-1',
          name: 'Convenio mensual ACME',
          type: PromotionType.percentageDiscount,
          code: 'CORPO10',
          restrictionType: 'bearer',
          usedCount: usedCount,
          maxUses: maxUses,
          maxUsesPeriod: period,
          maxUsesWindowStartedAt: windowStartedAt,
          discountValue: 10.0,
        );

    test(
        'rama período: consumo en ventana >= maxUses rechaza usageLimitReached (validateCode + evaluate)',
        () {
      // El espejo usedCount está viejo (2), pero el conteo fresco de la
      // ventana ya llegó al tope (2 de 2).
      final promo = windowed(
        period: 'month',
        usedCount: 2,
        maxUses: 2,
      );
      final cart = [item(pBurger, 1)];

      final validation = engine.validateCode(
        code: 'CORPO10',
        promotions: [promo],
        windowUsageCounter: (id) => 2,
      );
      expect(validation.isValid, isFalse);
      expect(
          validation.rejection, equals(PromotionCodeRejection.usageLimitReached));
      expect(validation.promotion, isNull);

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
        windowUsageCounter: (id) => 2,
      );
      expect(result.totalDiscount, equals(0.0));
      expect(result.appliedPromotions, isEmpty);
    });

    test('rama período: consumo en ventana < maxUses aplica y descuenta', () {
      final promo = windowed(period: 'day', usedCount: 999, maxUses: 2);
      final cart = [item(pBurger, 1)]; // 150 C$ -> 15 C$

      final validation = engine.validateCode(
        code: 'CORPO10',
        promotions: [promo],
        windowUsageCounter: (id) => 1,
      );
      expect(validation.isValid, isTrue);
      expect(validation.promotion, isNotNull);

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
        windowUsageCounter: (id) => 1,
      );
      expect(result.totalDiscount, equals(15.0));
      expect(result.appliedPromotions, hasLength(1));
    });

    test(
        'fallback al espejo: período con resolver ausente usa usedCount (nunca 0 silencioso)',
        () {
      final agotada = windowed(period: 'day', usedCount: 2, maxUses: 2);
      final vigente = windowed(period: 'day', usedCount: 1, maxUses: 2);
      final cart = [item(pBurger, 1)];

      final validationAgotada = engine.validateCode(
        code: 'CORPO10',
        promotions: [agotada],
      );
      expect(validationAgotada.rejection,
          equals(PromotionCodeRejection.usageLimitReached));

      final resultVigente = engine.evaluate(
        cart: cart,
        promotions: [vigente],
        presentedCodes: {'CORPO10'},
      );
      expect(resultVigente.totalDiscount, equals(15.0));
    });

    test('maxUsesPeriod con maxUses null no aplica tope (ilimitada)', () {
      final promo = windowed(period: 'month', usedCount: 999999, maxUses: null);
      final cart = [item(pBurger, 1)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
        windowUsageCounter: (id) => 999999,
      );
      expect(result.totalDiscount, equals(15.0));
      expect(result.appliedPromotions, hasLength(1));
    });

    test('período no reconocido conserva la rama acumulada (D3, espejo)', () {
      // Un valor que no sea 'day'/'month' (sólo puede llegar de un delta
      // corrupto): cae a la rama acumulada con el espejo usedCount.
      final promo = windowed(period: 'week', usedCount: 1, maxUses: 2);
      final cart = [item(pBurger, 1)];

      final result = engine.evaluate(
        cart: cart,
        promotions: [promo],
        presentedCodes: {'CORPO10'},
        windowUsageCounter: (id) => 999,
      );
      // El resolver NO debe usarse para un período desconocido: el conteo
      // es el espejo (1 < 2) => aplica.
      expect(result.totalDiscount, equals(15.0));
    });

    test('currentWindowStartMillis trunca a día calendario en hora de Managua',
        () {
      // 2026-08-15T03:00Z == 2026-08-14T21:00 en Managua: el día calendario
      // vigente es 2026-08-14, cuyo inicio local es 2026-08-14T06:00Z.
      final startMs = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'day',
        now: DateTime.utc(2026, 8, 15, 3, 0),
      );
      expect(
        DateTime.fromMillisecondsSinceEpoch(startMs!, isUtc: true),
        equals(DateTime.utc(2026, 8, 14, 6, 0)),
      );
    });

    test('currentWindowStartMillis trunca a mes calendario en hora de Managua',
        () {
      // 2026-01-01T02:00Z == 2025-12-31T20:00 en Managua: el mes vigente es
      // diciembre 2025.
      final startMs = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'month',
        now: DateTime.utc(2026, 1, 1, 2, 0),
      );
      expect(
        DateTime.fromMillisecondsSinceEpoch(startMs!, isUtc: true),
        equals(DateTime.utc(2025, 12, 1, 6, 0)),
      );
    });

    test(
        'currentWindowStartMillis es GREATEST(truncado, renovación) — la renovación auditable mueve el inicio adelante (D7)',
        () {
      final calendarStart = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'day',
        now: DateTime.utc(2026, 8, 15, 3, 0),
      );
      // Renovación posterior al truncado calendario: gana la renovación.
      final renewed = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'day',
        maxUsesWindowStartedAtIso: '2026-08-14T12:00:00.000Z',
        now: DateTime.utc(2026, 8, 15, 3, 0),
      );
      expect(renewed, greaterThan(calendarStart!));
      // Renovación ANTERIOR al truncado: gana el calendario (rollover
      // automático al cambiar el día).
      final oldRenewal = PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'day',
        maxUsesWindowStartedAtIso: '2026-08-01T12:00:00.000Z',
        now: DateTime.utc(2026, 8, 15, 3, 0),
      );
      expect(oldRenewal, equals(calendarStart));
    });

    test('currentWindowStartMillis devuelve null para período acumulado', () {
      expect(
        PromotionsEngine.currentWindowStartMillis(
          maxUsesPeriod: null,
          now: DateTime.utc(2026, 8, 15, 3, 0),
        ),
        isNull,
      );
      expect(
        PromotionsEngine.currentWindowStartMillis(
          maxUsesPeriod: 'week',
          now: DateTime.utc(2026, 8, 15, 3, 0),
        ),
        isNull,
      );
    });
  });
}
