import '../../models/sales/cart_item.dart';
import '../../models/sales/promotion.dart';

/// Issue #946: por qué un código presentado en caja NO se puede canjear. Cada
/// motivo tiene su propio mensaje operativo en el POS: "no existe", "está
/// inactivo" y "no está vigente" no son la misma conversación con el cliente.
enum PromotionCodeRejection {
  notFound,
  inactive,
  notStarted,
  expired,
  outOfSchedule,
  minOrderNotMet,
  notBearer,
  customerRequired,
  customerMismatch,
  // Issue #947: el cupo de usos del convenio está agotado
  // (usedCount >= maxUses). Valores previos intactos.
  usageLimitReached,
}

/// Resultado de validar un código de promoción en caja. [promotion] viene
/// poblada solo cuando el código es canjeable.
/// Issue #1136 (S8/T5): resolver opcional del consumo en ventana. El caller
/// (SaleViewModel) aporta el conteo de facturas LOCALES que aplicaron la
/// promoción dentro de la ventana vigente (espejo local, query del DAO de
/// facturas con la ventana calculada en hora de Managua). El engine sigue
/// siendo puro: el conteo llega por este parámetro, nunca consulta la base.
typedef WindowUsageCounter = int Function(String promotionId);

class PromotionCodeValidation {
  final Promotion? promotion;
  final PromotionCodeRejection? rejection;

  const PromotionCodeValidation._(this.promotion, this.rejection);

  const PromotionCodeValidation.valid(Promotion promotion)
      : this._(promotion, null);

  const PromotionCodeValidation.rejected(PromotionCodeRejection rejection)
      : this._(null, rejection);

  bool get isValid => promotion != null && rejection == null;
}

class AppliedPromotionInfo {
  final String promotionId;
  final String promotionName;
  final double discountAmount;
  final String? targetProductId;
  final String? targetCategoryId;
  final String? targetCustomerId; // convenio: cliente/empresa a la que aplica
  final String? code; // código corto de referencia del convenio

  const AppliedPromotionInfo({
    required this.promotionId,
    required this.promotionName,
    required this.discountAmount,
    this.targetProductId,
    this.targetCategoryId,
    this.targetCustomerId,
    this.code,
  });
}

class PromotionEvaluationResult {
  final double totalDiscount;
  final Map<String, double> itemDiscounts; // productId -> total discount
  final List<AppliedPromotionInfo> appliedPromotions;

  const PromotionEvaluationResult({
    required this.totalDiscount,
    required this.itemDiscounts,
    required this.appliedPromotions,
  });

  static const empty = PromotionEvaluationResult(
    totalDiscount: 0.0,
    itemDiscounts: {},
    appliedPromotions: [],
  );
}

class PromotionsEngine {
  const PromotionsEngine();

  /// Issue #946: el código portador se compara normalizado (sin espacios en
  /// los extremos y sin distinguir mayúsculas/minúsculas): el cliente dicta
  /// "verano25" en caja y el cupón dice "VERANO25".
  static String normalizeCode(String? code) =>
      (code ?? '').trim().toUpperCase();

  /// Issue #1136 (S8/T5): ventana vigente del cupo, MISMA fórmula del gate
  /// del backend (D7). Nicaragua es UTC-6 fijo sin DST: se resta 6h al
  /// instante UTC, se trunca al día/mes calendario y se suman 6h de vuelta;
  /// el inicio es `GREATEST(truncado, max_uses_window_started_at)` — la
  /// renovación auditable del backend mueve el inicio hacia adelante.
  /// Devuelve epoch millis para la consulta local de consumo, o null cuando
  /// el período no abre ventana (null / desconocido = cupo acumulado, D3:
  /// nunca se inventa una ventana local).
  static int? currentWindowStartMillis({
    String? maxUsesPeriod,
    String? maxUsesWindowStartedAtIso,
    DateTime? now,
  }) {
    final DateTime windowStart;
    switch (maxUsesPeriod) {
      case 'day':
      case 'month':
        final shifted = (now ?? DateTime.now())
            .toUtc()
            .subtract(const Duration(hours: 6));
        final truncated = maxUsesPeriod == 'day'
            ? DateTime.utc(shifted.year, shifted.month, shifted.day)
            : DateTime.utc(shifted.year, shifted.month);
        windowStart = truncated.add(const Duration(hours: 6));
        break;
      default:
        return null;
    }
    final renewed = DateTime.tryParse(maxUsesWindowStartedAtIso ?? '');
    if (renewed == null) {
      return windowStart.millisecondsSinceEpoch;
    }
    final startMs = windowStart.millisecondsSinceEpoch;
    final renewedMs = renewed.toUtc().millisecondsSinceEpoch;
    return renewedMs > startMs ? renewedMs : startMs;
  }

  /// Issue #1136 (S8/T5): el consumo efectivo que evalúa el gate de cupo.
  /// Dos ramas explícitas y documentadas:
  ///  - `maxUsesPeriod` null/ausente/desconocido (o `maxUses` null): regla
  ///    acumulada EXACTA de #947/#1132 — el espejo `usedCount` (D3: ninguna
  ///    promoción existente cambia de semántica).
  ///  - `maxUsesPeriod` 'day'/'month' con `maxUses != null`: el conteo de
  ///    facturas locales dentro de la ventana vigente que aporta el caller
  ///    vía [windowUsageCounter] (el engine sigue siendo puro: no consulta
  ///    la base). Si el resolver no se pasa, cae al espejo `usedCount`
  ///    (documentado) — NUNCA un default silencioso a 0 que permita todo:
  ///    el espejo es el peor caso conocido, no una apertura.
  static int _effectiveUsage(Promotion promo, WindowUsageCounter? counter) {
    final windowed =
        promo.maxUsesPeriod == 'day' || promo.maxUsesPeriod == 'month';
    if (windowed && counter != null) {
      return counter(promo.id);
    }
    return promo.usedCount;
  }

  /// Valida un código presentado en caja (issue #946 / #948): existencia,
  /// estado activo, vigencia (fechas y horario), restricción de cliente (si
  /// [allowCustomerConvenio] está habilitado) y monto mínimo.
  PromotionCodeValidation validateCode({
    required String code,
    required List<Promotion> promotions,
    DateTime? currentTime,
    double? orderTotal,
    String? selectedCustomerId,
    bool allowCustomerConvenio = false,
    // Issue #1136 (S8/T5): conteo de la ventana vigente aportado por el
    // caller. Ausente = cae al espejo `usedCount` (documentado arriba en
    // [_effectiveUsage]); nunca un 0 silencioso.
    WindowUsageCounter? windowUsageCounter,
  }) {
    final normalized = normalizeCode(code);
    if (normalized.isEmpty) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.notFound,
      );
    }

    Promotion? match;
    for (final promo in promotions) {
      if (normalizeCode(promo.code) == normalized) {
        match = promo;
        break;
      }
    }
    if (match == null) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.notFound,
      );
    }
    final isBearer = match.restrictionType == 'bearer';
    final isCustomerConvenio = match.restrictionType == 'customer' ||
        (match.type == PromotionType.convenio && !isBearer);
    if (!allowCustomerConvenio && !isBearer) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.notBearer,
      );
    }
    if (allowCustomerConvenio &&
        !isBearer &&
        !isCustomerConvenio &&
        match.restrictionType != 'global') {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.notBearer,
      );
    }
    if (!match.isActive) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.inactive,
      );
    }
    if (allowCustomerConvenio && isCustomerConvenio) {
      final customerId = selectedCustomerId?.trim() ?? '';
      if (customerId.isEmpty) {
        return const PromotionCodeValidation.rejected(
          PromotionCodeRejection.customerRequired,
        );
      }
      if (match.targetCustomerId == null ||
          customerId != match.targetCustomerId) {
        return const PromotionCodeValidation.rejected(
          PromotionCodeRejection.customerMismatch,
        );
      }
    }

    final now = currentTime ?? DateTime.now();
    final nowMillis = now.millisecondsSinceEpoch;
    if (match.startDate != null && nowMillis < match.startDate!) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.notStarted,
      );
    }
    if (match.endDate != null && nowMillis > match.endDate!) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.expired,
      );
    }
    if (!_isWithinSchedule(match, now)) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.outOfSchedule,
      );
    }
    if (orderTotal != null &&
        match.minOrderAmount > 0 &&
        orderTotal < match.minOrderAmount) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.minOrderNotMet,
      );
    }

    // Issue #947 + #1136: precedencia del rechazo, sin alterar los pares
    // previos: existencia -> portador -> activo -> vigencia (fechas) ->
    // horario -> monto mínimo -> cupo agotado. Un código agotado no se
    // canjea aunque el resto de las condiciones se cumpla: el admin debe
    // renovarlo. El consumo efectivo respeta las dos ramas de cupo:
    // acumulado (espejo usedCount, D3) o ventana vigente (resolver del
    // caller); el mismo copy de rechazo sirve para ambas.
    final usage = _effectiveUsage(match, windowUsageCounter);
    if (match.maxUses != null && usage >= match.maxUses!) {
      return const PromotionCodeValidation.rejected(
        PromotionCodeRejection.usageLimitReached,
      );
    }

    return PromotionCodeValidation.valid(match);
  }

  PromotionEvaluationResult evaluate({
    required List<CartItem> cart,
    required List<Promotion> promotions,
    DateTime? currentTime,
    String? selectedCustomerId, // cliente/empresa seleccionado en la venta
    // Issue #946: códigos que el cliente presentó en caja. Una promoción con
    // restrictionType == 'bearer' se aplica SOLO si su código está aquí; el
    // resto de promociones se evalúa igual que siempre.
    Set<String> presentedCodes = const <String>{},
    // Issue #1136 (S8/T5): ver [validateCode] — consumo en ventana vigente
    // aportado por el caller; ausente = espejo `usedCount` (documentado).
    WindowUsageCounter? windowUsageCounter,
  }) {
    if (cart.isEmpty || promotions.isEmpty) {
      return PromotionEvaluationResult.empty;
    }

    final normalizedPresented =
        presentedCodes.map(normalizeCode).where((c) => c.isNotEmpty).toSet();
    final now = currentTime ?? DateTime.now();
    final grossOrderTotal = cart.fold(
      0.0,
      (sum, i) => sum + (i.unitPrice * i.quantity),
    );

    // Filter active & temporally valid promotions sorted by priority (higher priority first)
    final eligiblePromotions = promotions
        .where((p) => p.isActive)
        .where((p) => _isWithinDateRange(p, now))
        .where((p) => _isWithinSchedule(p, now))
        // Issue #947: un convenio con el cupo agotado no aplica a NINGUNA
        // venta, sea bearer, customer o global/targeted; null = ilimitado
        // (comportamiento exactamente igual al de antes del cupo).
        // Issue #1136 (S8/T5): con ventana ('day'/'month') el consumo es el
        // conteo de la ventana vigente que aporta [windowUsageCounter]; sin
        // ventana o sin resolver, el espejo `usedCount` (D3).
        .where(
          (p) =>
              p.maxUses == null ||
              _effectiveUsage(p, windowUsageCounter) < p.maxUses!,
        )
        .where((p) => p.minOrderAmount <= 0 || grossOrderTotal >= p.minOrderAmount)
        .toList()
      ..sort((a, b) => b.priority.compareTo(a.priority));

    if (eligiblePromotions.isEmpty) {
      return PromotionEvaluationResult.empty;
    }

    double totalDiscount = 0.0;
    final Map<String, double> itemDiscounts = {};
    final List<AppliedPromotionInfo> appliedList = [];

    for (final promo in eligiblePromotions) {
      final isBearer = promo.restrictionType == 'bearer';
      // #946: un código portador nunca se aplica solo. Sin el código
      // presentado la promoción no existe para esta venta, sea cual sea su
      // tipo (un percentageDiscount bearer no es un descuento global).
      if (isBearer &&
          !normalizedPresented.contains(normalizeCode(promo.code))) {
        continue;
      }
      double discountForThisPromo = 0.0;

      switch (promo.type) {
        case PromotionType.buyXGetYFree:
          if (promo.targetProductId != null &&
              (promo.buyQuantity + promo.getQuantity) > 0) {
            final matchingItems = cart.where(
              (i) => i.productId == promo.targetProductId,
            );
            if (matchingItems.isNotEmpty) {
              final totalQty = matchingItems
                  .fold(0.0, (sum, i) => sum + i.quantity)
                  .toInt();
              final setSize = promo.buyQuantity + promo.getQuantity;
              final sets = totalQty ~/ setSize;
              if (sets > 0) {
                final unitPrice = matchingItems.first.unitPrice;
                final discount = sets * promo.getQuantity * unitPrice;
                discountForThisPromo += discount;
                itemDiscounts[promo.targetProductId!] =
                    (itemDiscounts[promo.targetProductId!] ?? 0.0) + discount;
              }
            }
          }
          break;

        case PromotionType.percentageDiscount:
          final pct = (promo.discountValue / 100.0).clamp(0.0, 1.0);
          if (pct > 0) {
            for (final item in cart) {
              final matchesProduct = promo.targetProductId != null &&
                  item.productId == promo.targetProductId;
              // T0.5c strict category identity: a non-null target matches a
              // line iff the ids are exactly equal (no case folding, no
              // trimming, no free-text comparison). A line with a null
              // categoryId matches no non-global promotion.
              final matchesCategory = promo.targetCategoryId != null &&
                  item.categoryId == promo.targetCategoryId;
              final isGlobal = promo.targetProductId == null &&
                  promo.targetCategoryId == null;

              if (matchesProduct || matchesCategory || isGlobal) {
                final lineGross = item.unitPrice * item.quantity;
                final discount = lineGross * pct;
                discountForThisPromo += discount;
                itemDiscounts[item.productId] =
                    (itemDiscounts[item.productId] ?? 0.0) + discount;
              }
            }
          }
          break;

        case PromotionType.fixedDiscount:
          if (promo.discountValue > 0) {
            for (final item in cart) {
              final matchesProduct = promo.targetProductId != null &&
                  item.productId == promo.targetProductId;
              // T0.5c strict category identity (see percentageDiscount): exact
              // id equality only; null line categoryId matches nothing
              // non-global.
              final matchesCategory = promo.targetCategoryId != null &&
                  item.categoryId == promo.targetCategoryId;
              final isGlobal = promo.targetProductId == null &&
                  promo.targetCategoryId == null;

              if (matchesProduct || matchesCategory || isGlobal) {
                final discountPerUnit =
                    promo.discountValue.clamp(0.0, item.unitPrice);
                final discount = discountPerUnit * item.quantity;
                discountForThisPromo += discount;
                itemDiscounts[item.productId] =
                    (itemDiscounts[item.productId] ?? 0.0) + discount;
              }
            }
          }
          break;

        case PromotionType.comboPackage:
          break;

        case PromotionType.convenio:
          // Convenio individual: solo aplica si el cliente seleccionado en
          // la venta es el target del convenio. El descuento se aplica como
          // porcentaje (discountValue = 0..100) sobre las líneas del carrito.
          // #946: un convenio con alcance bearer no tiene cliente: lo canjea
          // cualquiera que presente el código.
          if (!isBearer) {
            final targetCustomerId = promo.targetCustomerId;
            if (targetCustomerId == null || targetCustomerId.isEmpty) break;
            if (selectedCustomerId == null ||
                selectedCustomerId != targetCustomerId) {
              break;
            }
          }
          if (promo.discountValue <= 0 || promo.discountValue > 100) break;

          final pct = (promo.discountValue / 100.0).clamp(0.0, 1.0);
          for (final item in cart) {
            final lineGross = item.unitPrice * item.quantity;
            final discount = lineGross * pct;
            discountForThisPromo += discount;
            itemDiscounts[item.productId] =
                (itemDiscounts[item.productId] ?? 0.0) + discount;
          }
          break;
      }

      if (discountForThisPromo > 0) {
        totalDiscount += discountForThisPromo;
        appliedList.add(
          AppliedPromotionInfo(
            promotionId: promo.id,
            promotionName: promo.name,
            discountAmount: discountForThisPromo,
            targetProductId: promo.targetProductId,
            targetCategoryId: promo.targetCategoryId,
            targetCustomerId: promo.targetCustomerId,
            code: promo.code,
          ),
        );

        // If not stackable, stop evaluating further promotions
        if (!promo.isStackable) {
          break;
        }
      }
    }

    return PromotionEvaluationResult(
      totalDiscount: totalDiscount,
      itemDiscounts: itemDiscounts,
      appliedPromotions: appliedList,
    );
  }

  bool _isWithinDateRange(Promotion promo, DateTime now) {
    final nowMillis = now.millisecondsSinceEpoch;
    if (promo.startDate != null && nowMillis < promo.startDate!) return false;
    if (promo.endDate != null && nowMillis > promo.endDate!) return false;
    return true;
  }

  bool _isWithinSchedule(Promotion promo, DateTime now) {
    if (promo.daysOfWeek.isNotEmpty && !promo.daysOfWeek.contains(now.weekday)) {
      return false;
    }

    if (promo.startTime != null && promo.endTime != null) {
      final currentMinutes = now.hour * 60 + now.minute;
      final start = _parseTimeToMinutes(promo.startTime!);
      final end = _parseTimeToMinutes(promo.endTime!);

      if (start != null && end != null) {
        if (start <= end) {
          return currentMinutes >= start && currentMinutes <= end;
        } else {
          // Overnight window (e.g. 22:00 to 02:00)
          return currentMinutes >= start || currentMinutes <= end;
        }
      }
    }

    return true;
  }

  int? _parseTimeToMinutes(String timeStr) {
    final parts = timeStr.trim().split(':');
    if (parts.length != 2) return null;
    final h = int.tryParse(parts[0]);
    final m = int.tryParse(parts[1]);
    if (h == null || m == null) return null;
    return h * 60 + m;
  }
}
