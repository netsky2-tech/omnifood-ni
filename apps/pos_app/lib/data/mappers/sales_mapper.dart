import 'dart:convert';
import 'dart:developer' as developer;
import 'package:uuid/uuid.dart';
import '../../domain/models/sales/invoice.dart';
import '../../domain/models/sales/invoice_item.dart';
import '../../domain/models/sales/sale_time_inventory_snapshot.dart';
import '../../domain/models/sales/payment.dart';
import '../../domain/models/sales/promotion.dart';
import '../models/sales/invoice_entity.dart';
import '../models/sales/invoice_item_entity.dart';
import '../models/sales/payment_entity.dart';
import '../models/sales/promotion_entity.dart';

import 'package:pos_app/domain/models/sales/cashier_session.dart';
import 'package:pos_app/data/models/sales/cashier_session_entity.dart';

import 'package:pos_app/domain/models/sales/hold_ticket.dart';
import 'package:pos_app/data/models/sales/hold_ticket_entity.dart';
import 'package:pos_app/domain/models/sales/restaurant_area.dart';
import 'package:pos_app/data/models/sales/restaurant_area_entity.dart';
import 'package:pos_app/domain/models/sales/restaurant_table.dart';
import 'package:pos_app/data/models/sales/restaurant_table_entity.dart';
import 'package:pos_app/data/models/sales/invoice_item_modifier_entity.dart';
import 'package:pos_app/domain/models/sales/cart_item.dart';
import 'package:pos_app/domain/models/inventory/product.dart'; // For Modifier

class SalesMapper {
  // --- Promotion ---
  static Promotion toPromotionDomain(PromotionEntity entity) {
    List<int> days = [];
    if (entity.daysOfWeek != null && entity.daysOfWeek!.isNotEmpty) {
      days = entity.daysOfWeek!
          .split(',')
          .map((s) => int.tryParse(s.trim()))
          .whereType<int>()
          .toList();
    }

    return Promotion(
      id: entity.id,
      name: entity.name,
      type: PromotionType.values.firstWhere(
        (e) => e.name == entity.type,
        orElse: () => PromotionType.buyXGetYFree,
      ),
      targetProductId: entity.targetProductId?.isEmpty == true
          ? null
          : entity.targetProductId,
      targetCategoryId: entity.targetCategoryId?.isEmpty == true
          ? null
          : entity.targetCategoryId,
      targetCustomerId: entity.targetCustomerId?.isEmpty == true
          ? null
          : entity.targetCustomerId,
      code: entity.code,
      restrictionType: entity.restrictionType,
      usedCount: entity.usedCount,
      maxUses: entity.maxUses,
      // Issue #1136 (S8/T5): la ventana del cupo cruza SQLite -> dominio
      // tal cual (string ISO-8601, nullable); el engine la interpreta.
      maxUsesPeriod: entity.maxUsesPeriod,
      maxUsesWindowStartedAt: entity.maxUsesWindowStartedAt,
      buyQuantity: entity.buyQuantity,
      getQuantity: entity.getQuantity,
      discountValue: entity.discountValue,
      minOrderAmount: entity.minOrderAmount,
      daysOfWeek: days,
      startTime: entity.startTime,
      endTime: entity.endTime,
      startDate: entity.startDate,
      endDate: entity.endDate,
      priority: entity.priority,
      isStackable: entity.isStackable,
      isActive: entity.isActive,
    );
  }

  static PromotionEntity toPromotionEntity(Promotion domain) {
    return PromotionEntity(
      id: domain.id,
      name: domain.name,
      type: domain.type.name,
      targetProductId: domain.targetProductId,
      targetCategoryId: domain.targetCategoryId,
      targetCustomerId: domain.targetCustomerId,
      code: domain.code,
      restrictionType: domain.restrictionType,
      usedCount: domain.usedCount,
      maxUses: domain.maxUses,
      maxUsesPeriod: domain.maxUsesPeriod,
      maxUsesWindowStartedAt: domain.maxUsesWindowStartedAt,
      buyQuantity: domain.buyQuantity,
      getQuantity: domain.getQuantity,
      discountValue: domain.discountValue,
      minOrderAmount: domain.minOrderAmount,
      daysOfWeek: domain.daysOfWeek.isNotEmpty
          ? domain.daysOfWeek.join(',')
          : null,
      startTime: domain.startTime,
      endTime: domain.endTime,
      startDate: domain.startDate,
      endDate: domain.endDate,
      priority: domain.priority,
      isStackable: domain.isStackable,
      isActive: domain.isActive,
    );
  }

  // --- Restaurant Area ---
  static RestaurantArea toAreaDomain(RestaurantAreaEntity entity) {
    return RestaurantArea(
      id: entity.id,
      name: entity.name,
      displayOrder: entity.displayOrder,
      isActive: entity.isActive,
    );
  }

  static RestaurantAreaEntity toAreaEntity(RestaurantArea domain) {
    return RestaurantAreaEntity(
      id: domain.id,
      name: domain.name,
      displayOrder: domain.displayOrder,
      isActive: domain.isActive,
    );
  }

  // --- Restaurant Table ---
  static RestaurantTable toTableDomain(RestaurantTableEntity entity) {
    return RestaurantTable(
      id: entity.id,
      areaId: entity.areaId,
      tableNumber: entity.tableNumber,
      capacity: entity.capacity,
      status: entity.status,
      currentTicketId: entity.currentTicketId,
      activeGuests: entity.activeGuests,
      openedAt: entity.openedAt != null
          ? DateTime.fromMillisecondsSinceEpoch(entity.openedAt!)
          : null,
    );
  }

  static RestaurantTableEntity toTableEntity(RestaurantTable domain) {
    return RestaurantTableEntity(
      id: domain.id,
      areaId: domain.areaId,
      tableNumber: domain.tableNumber,
      capacity: domain.capacity,
      status: domain.status,
      currentTicketId: domain.currentTicketId,
      activeGuests: domain.activeGuests,
      openedAt: domain.openedAt?.millisecondsSinceEpoch,
    );
  }

  // --- Hold Ticket ---
  static HoldTicket toHoldTicketDomain(
    HoldTicketEntity entity,
    List<HoldTicketItemEntity> itemEntities,
  ) {
    return HoldTicket(
      id: entity.id,
      name: entity.name,
      createdAt: DateTime.fromMillisecondsSinceEpoch(entity.createdAt),
      updatedAt: entity.updatedAt != null
          ? DateTime.fromMillisecondsSinceEpoch(entity.updatedAt!)
          : null,
      tableId: entity.tableId,
      areaId: entity.areaId,
      waiterId: entity.waiterId,
      waiterName: entity.waiterName,
      guestCount: entity.guestCount,
      isGlobalTaxExempt: entity.isGlobalTaxExempt,
      version: entity.version,
      items: itemEntities.map((e) {
        List<Modifier> modifiers = [];
        if (e.modifiersJson != null && e.modifiersJson!.isNotEmpty) {
          try {
            final decoded = jsonDecode(e.modifiersJson!) as List;
            modifiers = decoded
                .map((m) => Modifier.fromJson(m as Map<String, dynamic>))
                .toList();
          } catch (parseError, st) {
            // Re-audit (observability): corrupt modifiers JSON falls back
            // to no modifiers so the sale keeps flowing offline; the
            // fallback must be observable.
            developer.log(
              'Failed to parse modifiers JSON for invoice item '
              '(productId=${e.productId}); falling back to empty modifiers.',
              name: 'SalesMapper',
              level: 900, // WARNING
              error: parseError,
              stackTrace: st,
            );
          }
        }
        return CartItem(
          productId: e.productId,
          productName: e.productName,
          quantity: e.quantity,
          unitPrice: e.unitPrice,
          taxRate: e.taxRate,
          variantId: e.variantId,
          notes: e.notes,
          selectedModifiers: modifiers,
        );
      }).toList(),
    );
  }

  static HoldTicketEntity toHoldTicketEntity(HoldTicket domain) {
    return HoldTicketEntity(
      id: domain.id,
      name: domain.name,
      createdAt: domain.createdAt.millisecondsSinceEpoch,
      updatedAt: domain.updatedAt?.millisecondsSinceEpoch,
      tableId: domain.tableId,
      areaId: domain.areaId,
      waiterId: domain.waiterId,
      waiterName: domain.waiterName,
      guestCount: domain.guestCount,
      isGlobalTaxExempt: domain.isGlobalTaxExempt,
      version: domain.version,
    );
  }

  static List<HoldTicketItemEntity> toHoldTicketItemEntities(
    HoldTicket domain,
  ) {
    return domain.items.map((item) {
      String? modJson;
      if (item.selectedModifiers.isNotEmpty) {
        modJson = jsonEncode(
          item.selectedModifiers.map((m) => m.toJson()).toList(),
        );
      }
      return HoldTicketItemEntity(
        id: const Uuid().v4(),
        holdTicketId: domain.id,
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate,
        variantId: item.variantId,
        notes: item.notes,
        modifiersJson: modJson,
      );
    }).toList();
  }

  // --- Cashier Session ---
  static CashierSession toSessionDomain(CashierSessionEntity entity) {
    return CashierSession(
      id: entity.id,
      userId: entity.userId,
      terminalId: entity.terminalId,
      openedAt: DateTime.fromMillisecondsSinceEpoch(entity.openedAt),
      tipoModelo: entity.tipoModelo == 'CARTERA_MESERO'
          ? CashSessionModel.carteraMesero
          : CashSessionModel.cajaCentral,
      closedAt: entity.closedAt != null
          ? DateTime.fromMillisecondsSinceEpoch(entity.closedAt!)
          : null,
      openingBalance: entity.openingBalanceNio,
      openingBalanceNio: entity.openingBalanceNio,
      openingBalanceUsd: entity.openingBalanceUsd,
      closingBalance: entity.closingCountedNio,
      closingCountedNio: entity.closingCountedNio,
      closingCountedUsd: entity.closingCountedUsd,
      totalSales: entity.totalSales,
      totalExpected: entity.expectedNio,
      expectedNio: entity.expectedNio,
      expectedUsd: entity.expectedUsd,
      differenceNio: entity.differenceNio,
      differenceUsd: entity.differenceUsd,
      zReportSequence: entity.zReportSequence,
      isClosed: entity.isClosed,
      supervisorId: entity.supervisorId,
      notes: entity.notes,
      syncStatus: entity.syncStatus,
    );
  }

  static CashierSessionEntity toSessionEntity(CashierSession domain) {
    return CashierSessionEntity(
      id: domain.id,
      userId: domain.userId,
      terminalId: domain.terminalId,
      openedAt: domain.openedAt.millisecondsSinceEpoch,
      tipoModelo: domain.tipoModelo == CashSessionModel.carteraMesero
          ? 'CARTERA_MESERO'
          : 'CAJA_CENTRAL',
      closedAt: domain.closedAt?.millisecondsSinceEpoch,
      openingBalanceNio: domain.openingBalanceNio > 0
          ? domain.openingBalanceNio
          : domain.openingBalance,
      openingBalanceUsd: domain.openingBalanceUsd,
      closingCountedNio: domain.closingCountedNio ?? domain.closingBalance,
      closingCountedUsd: domain.closingCountedUsd,
      expectedNio: domain.expectedNio > 0
          ? domain.expectedNio
          : domain.totalExpected,
      expectedUsd: domain.expectedUsd,
      differenceNio: domain.differenceNio,
      differenceUsd: domain.differenceUsd,
      zReportSequence: domain.zReportSequence,
      isClosed: domain.isClosed,
      supervisorId: domain.supervisorId,
      notes: domain.notes,
      syncStatus: domain.syncStatus,
    );
  }

  // --- Invoice ---
  static Invoice toInvoiceDomain(InvoiceEntity entity) {
    return Invoice(
      id: entity.id,
      number: entity.number,
      createdAt: DateTime.fromMillisecondsSinceEpoch(entity.createdAt),
      userId: entity.userId,
      subtotal: entity.subtotal,
      totalTax: entity.totalTax,
      total: entity.total,
      isCanceled: entity.isCanceled,
      voidReason: entity.voidReason,
      syncStatus: SyncStatus.values.firstWhere(
        (e) => e.name == entity.syncStatus,
        orElse: () => SyncStatus.pending,
      ),
      paymentStatus: PaymentStatus.values.firstWhere(
        (e) => e.name == entity.paymentStatus,
        orElse: () => PaymentStatus.pending,
      ),
      paymentCondition: entity.paymentCondition.trim().toUpperCase() == 'CREDITO'
          ? 'CREDITO'
          : 'CONTADO',
      type: InvoiceType.values.firstWhere(
        (e) => e.name == entity.type,
        orElse: () => InvoiceType.regular,
      ),
      customerId: entity.customerId,
      customerName: entity.customerName,
      customerTaxId: entity.customerTaxId,
      globalTaxOverride: entity.globalTaxOverride,
      relatedInvoiceId: entity.relatedInvoiceId,
      originInvoiceId: entity.originInvoiceId,
      refundReasonPolicy: entity.refundReasonPolicy,
      refundReasonCode: entity.refundReasonCode,
      authorizedByUserId: entity.authorizedByUserId,
      authorizedByRole: entity.authorizedByRole,
      terminalId: entity.terminalId,
      sourceSequence: entity.sourceSequence,
      idempotencyKey: entity.idempotencyKey,
      payloadHash: entity.payloadHash,
      inventoryPolicyVersion: entity.inventoryPolicyVersion,
      inventoryOutcome: entity.inventoryOutcome,
      inventoryOutcomeReason: entity.inventoryOutcomeReason,
      bcnOfficialRate: entity.bcnOfficialRate,
      commercialRate: entity.commercialRate,
      totalUsd: entity.totalUsd,
      shiftId: entity.shiftId,
      localIssueDate: entity.localIssueDate,
      tipAmountNio: entity.tipAmountNio,
      tipAmountUsd: entity.tipAmountUsd,
      tipPercentage: entity.tipPercentage,
      tipEligibleBaseNio: entity.tipEligibleBaseNio,
      contingencyManualSeries: entity.contingencyManualSeries,
      contingencyManualNumber: entity.contingencyManualNumber,
      contingencyManualIssuedAt: entity.contingencyManualIssuedAt,
      appliedPromotionCodes: _parseCodeList(entity.appliedPromotionCodes),
      appliedPromotionIds: _parseCodeList(entity.appliedPromotionIds),
      loyaltyFeedbackJson: entity.loyaltyFeedbackJson,
      // Issue #924 (D13): el registro local del vale viaja de la fila a la
      // factura de dominio (y de vuelta), nunca al payload de sync.
      voucherCode: entity.voucherCode,
      voucherId: entity.voucherId,
      voucherRedemptionId: entity.voucherRedemptionId,
    );
  }

  static InvoiceEntity toInvoiceEntity(Invoice domain) {
    return InvoiceEntity(
      id: domain.id,
      number: domain.number,
      createdAt: domain.createdAt.millisecondsSinceEpoch,
      userId: domain.userId,
      subtotal: domain.subtotal,
      totalTax: domain.totalTax,
      total: domain.total,
      isCanceled: domain.isCanceled,
      voidReason: domain.voidReason,
      syncStatus: domain.syncStatus.name,
      paymentStatus: domain.paymentStatus.name,
      paymentCondition: domain.paymentCondition.trim().toUpperCase() == 'CREDITO'
          ? 'CREDITO'
          : 'CONTADO',
      type: domain.type.name,
      customerId: domain.customerId,
      customerName: domain.customerName,
      customerTaxId: domain.customerTaxId,
      globalTaxOverride: domain.globalTaxOverride,
      relatedInvoiceId: domain.relatedInvoiceId,
      originInvoiceId: domain.originInvoiceId,
      refundReasonPolicy: domain.refundReasonPolicy,
      refundReasonCode: domain.refundReasonCode,
      authorizedByUserId: domain.authorizedByUserId,
      authorizedByRole: domain.authorizedByRole,
      terminalId: domain.terminalId,
      sourceSequence: domain.sourceSequence,
      idempotencyKey: domain.idempotencyKey,
      payloadHash: domain.payloadHash,
      inventoryPolicyVersion: domain.inventoryPolicyVersion,
      inventoryOutcome: domain.inventoryOutcome,
      inventoryOutcomeReason: domain.inventoryOutcomeReason,
      bcnOfficialRate: domain.bcnOfficialRate,
      commercialRate: domain.commercialRate,
      totalUsd: domain.totalUsd,
      shiftId: domain.shiftId,
      localIssueDate: domain.localIssueDate,
      tipAmountNio: domain.tipAmountNio,
      tipAmountUsd: domain.tipAmountUsd,
      tipPercentage: domain.tipPercentage,
      tipEligibleBaseNio: domain.tipEligibleBaseNio,
      contingencyManualSeries: domain.contingencyManualSeries,
      contingencyManualNumber: domain.contingencyManualNumber,
      contingencyManualIssuedAt: domain.contingencyManualIssuedAt,
      appliedPromotionCodes: domain.appliedPromotionCodes.isEmpty
          ? null
          : domain.appliedPromotionCodes.join(','),
      // Issue #1132: misma representación que los códigos (lista separada
      // por coma; null = la venta no aplicó ninguna promoción no-bearer).
      appliedPromotionIds: domain.appliedPromotionIds.isEmpty
          ? null
          : domain.appliedPromotionIds.join(','),
      // Issue #954: LOCAL-ONLY snapshot (non-fiscal marketing block). It is
      // deliberately absent from toSyncJson so the sync payload and its hash
      // stay byte-identical (no backend mirror, no contract change).
      loyaltyFeedbackJson: domain.loyaltyFeedbackJson,
      // Issue #924 (D13): LOCAL-ONLY voucher record — absent from toSyncJson
      // by the same hash-safety contract.
      voucherCode: domain.voucherCode,
      voucherId: domain.voucherId,
      voucherRedemptionId: domain.voucherRedemptionId,
    );
  }

  // --- Invoice Item ---
  static InvoiceItem toItemDomain(
    InvoiceItemEntity entity, {
    List<Modifier> modifiers = const [],
  }) {
    return InvoiceItem(
      id: entity.id,
      invoiceId: entity.invoiceId,
      productId: entity.productId,
      productName: entity.productName,
      quantity: entity.quantity,
      unitPrice: entity.unitPrice,
      originalTaxRate: entity.originalTaxRate,
      appliedTaxRate: entity.appliedTaxRate,
      taxAmount: entity.taxAmount,
      total: entity.total,
      discount: entity.discount,
      variantId: entity.variantId,
      notes: entity.notes,
      recipeVersionId: entity.recipeVersionId,
      inventorySnapshot: _snapshotFromEntity(entity),
      inventorySnapshotVersion: entity.inventorySnapshotVersion,
      originInvoiceItemId: entity.originInvoiceItemId,
      selectedModifiers: modifiers,
      discountOrigin: _discountOriginFromEntity(entity),
      // Issue #949: fail-safe decode — anything that is not a non-blank
      // string reads as null. Null = unattributed, never fabricated.
      promotionId: _promotionIdFromEntity(entity),
    );
  }

  static InvoiceItemEntity toItemEntity(InvoiceItem domain) {
    return InvoiceItemEntity(
      id: domain.id,
      invoiceId: domain.invoiceId,
      productId: domain.productId,
      productName: domain.productName,
      quantity: domain.quantity,
      unitPrice: domain.unitPrice,
      originalTaxRate: domain.originalTaxRate,
      appliedTaxRate: domain.appliedTaxRate,
      taxAmount: domain.taxAmount,
      total: domain.total,
      discount: domain.discount,
      variantId: domain.variantId,
      notes: domain.notes,
      recipeVersionId: domain.recipeVersionId,
      inventorySnapshotJson: domain.inventorySnapshot == null
          ? null
          : jsonEncode(domain.inventorySnapshot!.toJson()),
      inventorySnapshotVersion: _snapshotVersion(
        domain.inventorySnapshot,
        domain.inventorySnapshotVersion,
      ),
      originInvoiceItemId: domain.originInvoiceItemId,
      discountOriginJson: domain.discountOrigin == null
          ? null
          : jsonEncode(domain.discountOrigin!),
      promotionId: _promotionIdFromDomain(domain),
    );
  }

  /// Shape of a server promotion id (`@IsUUID('4')` in the sync DTO).
  static final RegExp _promotionUuidShape = RegExp(
    r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
  );

  /// Fail-safe decode of the per-line promotion attribution (#949). The
  /// outbound payload is rebuilt from these rows at upload time, so anything
  /// the backend would reject must never survive a read: only a non-blank
  /// UUID-shaped string is a promotion id; null/blank/invalid reads as null.
  static String? _promotionIdFromEntity(InvoiceItemEntity entity) {
    final raw = entity.promotionId;
    if (raw == null) return null;
    final trimmed = raw.trim();
    return _promotionUuidShape.hasMatch(trimmed) ? trimmed : null;
  }

  /// Encode side of the same contract: null, blank or non-UUID shape persists
  /// as NULL — never an empty string, so legacy rows and unattributed lines
  /// read alike and a corrupt id can never trip the backend whitelist.
  static String? _promotionIdFromDomain(InvoiceItem domain) {
    final raw = domain.promotionId;
    if (raw == null) return null;
    final trimmed = raw.trim();
    return _promotionUuidShape.hasMatch(trimmed) ? trimmed : null;
  }

  static SaleTimeInventorySnapshot? _snapshotFromEntity(
    InvoiceItemEntity entity,
  ) {
    if (entity.inventorySnapshotJson == null) {
      _snapshotVersion(null, entity.inventorySnapshotVersion);
      return null;
    }
    final snapshot = SaleTimeInventorySnapshot.fromJson(
      Map<String, dynamic>.from(
        jsonDecode(entity.inventorySnapshotJson!) as Map,
      ),
    );
    _snapshotVersion(snapshot, entity.inventorySnapshotVersion);
    return snapshot;
  }

  /// Fail-safe decode keys of the stored LOCAL breakdown. `vale` is the
  /// issue #924 (D13) local-only voucher origin: it round-trips the local
  /// rows so the invoice detail stays 1:1, but the WIRE emission filters it
  /// out (see [_syncSafeDiscountOrigin]) because the backend breakdown CHECK
  /// admits only manual | promotion | loyalty.
  static const _discountOriginKeys = {
    'promotion',
    'manual',
    'loyalty',
    'vale',
  };

  /// Fail-safe decode of the stored breakdown. The outbound payload is
  /// rebuilt from these rows at upload time, so anything the backend would
  /// reject (unknown key, non-positive or non-numeric amount, corrupt JSON)
  /// must never survive a read: keep ONLY the three known keys with a finite
  /// value > 0, ignore the rest, and return null when nothing valid remains.
  /// Null and undefined both stay null — a breakdown is never fabricated.
  static Map<String, double>? _discountOriginFromEntity(
    InvoiceItemEntity entity,
  ) {
    final json = entity.discountOriginJson;
    if (json == null) return null;
    try {
      final decoded = jsonDecode(json);
      if (decoded is! Map) return null;
      Map<String, double>? result;
      for (final entry in decoded.entries) {
        final key = entry.key;
        if (key is! String || !_discountOriginKeys.contains(key)) continue;
        final value = entry.value;
        if (value is! num) continue;
        final amount = value.toDouble();
        if (!amount.isFinite || amount <= 0) continue;
        (result ??= {})[key] = amount;
      }
      return result;
    } catch (parseError, st) {
      developer.log(
        'Failed to parse discount-origin JSON for invoice item '
        '(id=${entity.id}); falling back to null.',
        name: 'SalesMapper',
        level: 900, // WARNING
        error: parseError,
        stackTrace: st,
      );
      return null;
    }
  }

  static String? _snapshotVersion(
    SaleTimeInventorySnapshot? snapshot,
    String? version,
  ) {
    if (snapshot == null && version == null) return null;
    if (snapshot == null || version != 'SALE_TIME_V1') {
      throw ArgumentError('Contradictory sale-time inventory snapshot version');
    }
    return version;
  }

  static List<InvoiceItemModifierEntity> toItemModifierEntities(
    InvoiceItem domain,
  ) {
    return domain.selectedModifiers
        .map(
          (m) => InvoiceItemModifierEntity(
            id: const Uuid().v4(),
            invoiceItemId: domain.id,
            name: m.name,
            extraPrice: m.extraPrice,
            quantity: m.quantity,
            // R28: the option's IDENTITY and its INVENTORY EFFECT are kept
            // with the line. The row's own id stays a local UUID (it is the
            // table's key), but the catalogue option id and the deviation
            // travel in their own columns, so the terminal and the cloud
            // can both say WHICH option was sold and what it did to the
            // stock. A legacy local modifier has neither, and that is
            // recorded as such (null), never invented.
            optionId: m.optionId,
            groupId: m.groupId,
            inventoryEffect: m.hasInventoryEffect ? m.inventoryEffect : null,
            effectInsumoId: m.effectInsumoId,
            effectTargetInsumoId: m.effectTargetInsumoId,
            effectQuantity: m.effectQuantity,
            effectFactor: m.effectFactor,
            // ME-04: the truth of the effect, as the sale knew it. The
            // status and the reason are written at SALE TIME (the resolver
            // is the only place that knows); the source and the
            // authorization come from the register. A line that says
            // APPLIED when the stock did not move would be a lie in the
            // cloud, so nothing here is ever inferred.
            effectStatus: m.effectStatus,
            effectSkipReason: m.effectSkipReason,
            effectQuantitySource: m.effectQuantitySource,
            effectAuthorizedBy: m.effectAuthorizedBy,
            effectAuthorizationMethod: m.effectAuthorizationMethod,
            effectAuthorizationReason: m.effectAuthorizationReason,
          ),
        )
        .toList();
  }

  /// The exact inverse of [toItemModifierEntities]: rebuilds the domain
  /// modifier of a persisted row. It lives here, beside its inverse, so the
  /// push path and the activation-controlled rebuild CANNOT drift apart —
  /// both wire builders must emit identical bytes for the same sale, and a
  /// second copy of this conversion would be a silent way to break that.
  static Modifier toModifierDomain(InvoiceItemModifierEntity row) => Modifier(
        id: row.id,
        name: row.name,
        extraPrice: row.extraPrice,
        quantity: row.quantity,
        optionId: row.optionId,
        groupId: row.groupId,
        inventoryEffect: row.inventoryEffect ?? 'NONE',
        effectInsumoId: row.effectInsumoId,
        effectTargetInsumoId: row.effectTargetInsumoId,
        effectQuantity: row.effectQuantity,
        effectFactor: row.effectFactor,
        // ME-04: the inverse carries the truth back, so a rebuilt line
        // (the activation-controlled rebuild) is byte-identical to the one
        // that was sold.
        effectStatus: row.effectStatus,
        effectSkipReason: row.effectSkipReason,
        effectQuantitySource: row.effectQuantitySource,
        effectAuthorizedBy: row.effectAuthorizedBy,
        effectAuthorizationMethod: row.effectAuthorizationMethod,
        effectAuthorizationReason: row.effectAuthorizationReason,
      );

  // --- Payment ---
  static Payment toPaymentDomain(PaymentEntity entity) {
    return Payment(
      id: entity.id,
      invoiceId: entity.invoiceId,
      method: PaymentMethod.values.firstWhere(
        (e) => e.name == entity.method,
        orElse: () => PaymentMethod.cash,
      ),
      amount: entity.amount,
      currency: entity.currency,
      exchangeRate: entity.exchangeRate,
      amountNio: entity.amountNio,
      changeGiven: entity.changeGiven,
      changeCurrency: entity.changeCurrency,
      voucherCode: entity.voucherCode,
      cardBrand: entity.cardBrand,
      cardType: entity.cardType,
      bankPos: entity.bankPos,
      reconciliationStatus: entity.reconciliationStatus,
      last4: entity.last4,
      batchNumber: entity.batchNumber,
      reconciledAt: entity.reconciledAt != null
          ? DateTime.fromMillisecondsSinceEpoch(entity.reconciledAt!)
          : null,
      reconciledByUserId: entity.reconciledByUserId,
      createdAt: entity.createdAt != null
          ? DateTime.fromMillisecondsSinceEpoch(entity.createdAt!)
          : null,
    );
  }

  static PaymentEntity toPaymentEntity(Payment domain) {
    return PaymentEntity(
      id: domain.id,
      invoiceId: domain.invoiceId,
      method: domain.method.name,
      amount: domain.amount,
      currency: domain.currency,
      exchangeRate: domain.exchangeRate,
      amountNio: domain.amountNio,
      changeGiven: domain.changeGiven,
      changeCurrency: domain.changeCurrency,
      voucherCode: domain.voucherCode,
      cardBrand: domain.cardBrand,
      cardType: domain.cardType,
      bankPos: domain.bankPos,
      reconciliationStatus: domain.reconciliationStatus,
      last4: domain.last4,
      batchNumber: domain.batchNumber,
      reconciledAt: domain.reconciledAt?.millisecondsSinceEpoch,
      reconciledByUserId: domain.reconciledByUserId,
      createdAt: domain.createdAt?.millisecondsSinceEpoch,
    );
  }

  /// Wire emission of one line's LOCAL breakdown (sync path). Filters the
  /// local-only «vale» origin (D13) — the backend breakdown CHECK admits
  /// only manual | promotion | loyalty, and a rejected sale would quarantine
  /// the whole document (the D-10 outbox-never-drains family). Returns null
  /// when nothing wire-safe remains, so the key is omitted entirely.
  static Map<String, double>? _syncSafeDiscountOrigin(Map<String, double>? origin) {
    if (origin == null) return null;
    final filtered = <String, double>{
      for (final entry in origin.entries)
        if (_discountOriginWireKeys.contains(entry.key)) entry.key: entry.value,
    };
    return filtered.isEmpty ? null : filtered;
  }

  /// The three wire-safe breakdown keys of the backend CHECK.
  static const _discountOriginWireKeys = {'promotion', 'manual', 'loyalty'};

  static Map<String, dynamic> toSyncJson(
    Invoice invoice,
    List<InvoiceItem> items,
    List<Payment> payments,
  ) {
    for (final item in items) {
      _snapshotVersion(item.inventorySnapshot, item.inventorySnapshotVersion);
    }
    return {
      'id': invoice.id,
      'number': invoice.number,
      'createdAt': invoice.createdAt.toUtc().toIso8601String(),
      'userId': invoice.userId,
      'subtotal': invoice.subtotal,
      'totalTax': invoice.totalTax,
      'total': invoice.total,
      // D-6: the fx-rate fiscal snapshot travels as issued so the cloud
      // mirrors the conversion actually applied at checkout.
      // commercialRate is the APPLIED conversion (the BCN rate in
      // BCN_OFFICIAL checkout mode, the commercial rate otherwise) — the
      // office's rate configuration itself lives in local_configs and the
      // business-profile mirror, never on the invoice. bcnOfficialRate is
      // the BCN configuration snapshot. Non-nullable domain fields
      // (invoice.dart defaults) — always emitted, never omitted, or the
      // backend silently writes its 36.5/0.0 column defaults and
      // credit-note re-derivations propagate the wrong rate.
      'bcnOfficialRate': invoice.bcnOfficialRate,
      'commercialRate': invoice.commercialRate,
      'totalUsd': invoice.totalUsd,
      'isCanceled': invoice.isCanceled,
      'voidReason': invoice.voidReason,
      'syncStatus': invoice.syncStatus.name,
      'paymentStatus': invoice.paymentStatus.name,
      // #539 S4 (DT 09-2007 1.7/1.8): emit paymentCondition only when non-default
      // ('CREDITO') so pre-existing CONTADO outbox payload hashes stay byte-identical
      // (same hash-safety contract as customerName/customerTaxId). Backend defaults
      // omitted paymentCondition to 'CONTADO'.
      if (invoice.paymentCondition.trim().toUpperCase() == 'CREDITO')
        'paymentCondition': 'CREDITO',
      'type': invoice.type.name,
      'customerId': invoice.customerId,
      // odd/factura-con-nombre: the customer snapshot keys are emitted ONLY
      // when populated. The backend idempotency receipt hashes the transformed
      // DTO with stableStringify (invoices.service.ts), which filters
      // `undefined` but KEEPS `null`, and the outbox re-serializes from the
      // entity on every retry. An unconditional `"customerName": null` would
      // change the payload hash of every anonymous sale already receipted
      // before this feature shipped: a retried event would be answered
      // IDEMPOTENCY_MISMATCH (CRITICAL_PAYLOAD_MISMATCH, retryable: false)
      // and the fiscal document would never reach the cloud mirror (the
      // D-10 outbox-never-drains family). A null/blank snapshot emits NO key
      // at all so the anonymous payload stays byte-identical to the
      // pre-feature shape; the backend hash retaining nulls is intentional
      // (existing receipts for voidReason/shiftId/tipAmount* depend on it) —
      // do not "fix" stableStringify there. A sale that actually carries a
      // name/tax id cannot have been receipted before the feature, so
      // emitting the populated key is hash-safe.
      if (invoice.customerName?.trim().isNotEmpty ?? false)
        'customerName': invoice.customerName,
      if (invoice.customerTaxId?.trim().isNotEmpty ?? false)
        'customerTaxId': invoice.customerTaxId,
      'globalTaxOverride': invoice.globalTaxOverride,
      'relatedInvoiceId': invoice.relatedInvoiceId,
      // #551: the shift-membership facts travel so the backend can enforce
      // voidability on its own calendar. Null travels as null (the
      // relatedInvoiceId convention) — never fabricated.
      'shiftId': invoice.shiftId,
      'localIssueDate': invoice.localIssueDate,
      // Batch 7 Slice 2 (PRD §21 / §33.4 / AD-10): the voluntary tip
      // snapshot travels as issued so the backend mirrors the fiscal
      // document. Null travels as null (the shiftId convention) — never
      // fabricated or recomputed.
      'tipAmountNio': invoice.tipAmountNio,
      'tipAmountUsd': invoice.tipAmountUsd,
      'tipPercentage': invoice.tipPercentage,
      'tipEligibleBaseNio': invoice.tipEligibleBaseNio,
      if (invoice.originInvoiceId?.isNotEmpty ?? false)
        'originInvoiceId': invoice.originInvoiceId,
      if (invoice.refundReasonPolicy?.isNotEmpty ?? false)
        'refundReasonPolicy': invoice.refundReasonPolicy,
      if (invoice.refundReasonCode?.isNotEmpty ?? false)
        'refundReasonCode': invoice.refundReasonCode,
      if (invoice.authorizedByUserId?.isNotEmpty ?? false)
        'authorizedByUserId': invoice.authorizedByUserId,
      if (invoice.authorizedByRole?.isNotEmpty ?? false)
        'authorizedByRole': invoice.authorizedByRole,
      // #539 S3 (DT 09-2007 3.3.a/3.3.b): emit contingency manual fields
      // ONLY when non-null/non-blank so non-contingency sales keep
      // byte-identical payload hashes.
      if (invoice.contingencyManualSeries?.trim().isNotEmpty ?? false)
        'contingencyManualSeries': invoice.contingencyManualSeries!.trim(),
      if (invoice.contingencyManualNumber?.trim().isNotEmpty ?? false)
        'contingencyManualNumber': invoice.contingencyManualNumber!.trim(),
      if (invoice.contingencyManualIssuedAt?.trim().isNotEmpty ?? false)
        'contingencyManualIssuedAt': invoice.contingencyManualIssuedAt!.trim(),
      // Issue #946: códigos portadores canjeados. Se emite SOLO cuando hay
      // alguno, por el mismo contrato hash-safe que customerName: un payload
      // de venta sin códigos debe quedar byte-idéntico al de antes de la
      // feature, o un evento reintentado respondería IDEMPOTENCY_MISMATCH.
      if (invoice.appliedPromotionCodes.isNotEmpty)
        'appliedPromotionCodes': invoice.appliedPromotionCodes,
      // Issue #1132 (opción B): ids de las promociones aplicadas no-bearer.
      // MISMA regla hash-safe que appliedPromotionCodes: la key se omite
      // cuando la lista está vacía, para que una venta sin ids quede
      // byte-idéntica y un evento reintentado no responda
      // IDEMPOTENCY_MISMATCH.
      if (invoice.appliedPromotionIds.isNotEmpty)
        'appliedPromotionIds': invoice.appliedPromotionIds,
      'terminalId': invoice.terminalId ?? 'term-main',
      'documentType': invoice.type == InvoiceType.creditNote
          ? 'CREDIT_NOTE'
          : 'SALE',
      'sourceSequence': invoice.sourceSequence ?? 1,
      'idempotencyKey': (invoice.idempotencyKey?.isNotEmpty ?? false)
          ? invoice.idempotencyKey
          : 'sale:${invoice.terminalId ?? 'term-main'}:${invoice.id}',
      'payloadHash': invoice.payloadHash,
      if (invoice.inventoryPolicyVersion != null)
        'inventoryPolicyVersion': invoice.inventoryPolicyVersion,
      if (invoice.inventoryOutcome != null)
        'inventoryOutcome': invoice.inventoryOutcome,
      if (invoice.inventoryOutcomeReason != null)
        'inventoryOutcomeReason': invoice.inventoryOutcomeReason,
      'items': items
          .map(
            (item) => {
              'id': item.id,
              'productId': item.productId,
              'productName': item.productName,
              'quantity': item.quantity,
              'unitPrice': item.unitPrice,
              'originalTaxRate': item.originalTaxRate,
              'appliedTaxRate': item.appliedTaxRate,
              'taxAmount': item.taxAmount,
              'total': item.total,
              'discount': item.discount,
              // SOHO P3: the per-line discount-origin breakdown (wire keys
              // promotion | manual | loyalty, positive amounts only). Emitted
              // ONLY when populated — omitted entirely, never emitted as
              // null — so a legacy sale and a legacy credit-note replay stay
              // byte-identical: the credit-note conflict hash covers this
              // field and old terminals must keep hashing identically.
              // Issue #924 (D13): the local-only «vale» origin is FILTERED
              // OUT here (not just absent): a line with vale + wire-safe
              // origins emits only the wire-safe ones, and a vale-only line
              // emits no key at all, so the payload never carries a key the
              // backend breakdown CHECK would reject.
              if (_syncSafeDiscountOrigin(item.discountOrigin) != null)
                'discountOrigin': _syncSafeDiscountOrigin(item.discountOrigin),
              // Issue #949 (D6): per-line promotion attribution. Emitted
              // ONLY when populated — omitted entirely, never emitted as
              // null — under the SAME hash-safety contract as #1132's
              // appliedPromotionIds: a legacy/unattributed line must keep
              // its payload byte-identical or a retried outbox event would
              // be answered IDEMPOTENCY_MISMATCH.
              if (item.promotionId != null && item.promotionId!.trim().isNotEmpty)
                'promotionId': item.promotionId,
              'variantId': item.variantId,
              'notes': item.notes,
              'recipeVersionId': item.recipeVersionId,
              if (item.inventorySnapshot != null)
                'inventorySnapshotVersion': _snapshotVersion(
                  item.inventorySnapshot,
                  item.inventorySnapshotVersion,
                ),
              if (item.inventorySnapshot != null)
                'inventorySnapshot': item.inventorySnapshot!.toJson(),
              'originInvoiceItemId': item.originInvoiceItemId,
              'modifiers': item.selectedModifiers
                  .map(
                    (m) => {
                      'name': m.name,
                      'extraPrice': m.extraPrice,
                      'quantity': m.quantity,
                      // R28: the option's identity and its inventory
                      // effect. The fields are sent ONLY when they exist,
                      // so a line whose option is price-only (or comes from
                      // the legacy local modifiers) keeps the exact wire
                      // shape it had before, and the cloud's DTO — whose new
                      // fields are all optional — accepts it unchanged.
                      if (m.optionId != null) 'optionId': m.optionId,
                      if (m.groupId != null) 'groupId': m.groupId,
                      if (m.hasInventoryEffect) ...{
                        'inventoryEffect': m.inventoryEffect,
                        if (m.effectInsumoId != null)
                          'effectInsumoId': m.effectInsumoId,
                        if (m.effectTargetInsumoId != null)
                          'effectTargetInsumoId': m.effectTargetInsumoId,
                        if (m.effectQuantity != null)
                          'effectQuantity': m.effectQuantity,
                        if (m.effectFactor != null)
                          'effectFactor': m.effectFactor,
                        // ME-04: the TRUTH of the effect travels with the
                        // line, so a sold extra whose effect did not touch
                        // the stock is reconcilable in the cloud and not
                        // only visible at the register.
                        //
                        // The fields are sent ONLY when they exist, so a
                        // line whose terminal says nothing about the effect
                        // (a legacy line, a price-only option) keeps the
                        // exact wire shape it had before — the credit-note
                        // conflict hash covers these bytes.
                        if (m.effectStatus != null)
                          'effectStatus': m.effectStatus,
                        if (m.effectSkipReason != null)
                          'effectSkipReason': m.effectSkipReason,
                        if (m.effectQuantitySource != null)
                          'effectQuantitySource': m.effectQuantitySource,
                        if (m.effectAuthorizedBy != null)
                          'effectAuthorizedBy': m.effectAuthorizedBy,
                        if (m.effectAuthorizationMethod != null)
                          'effectAuthorizationMethod':
                              m.effectAuthorizationMethod,
                        if (m.effectAuthorizationReason != null)
                          'effectAuthorizationReason':
                              m.effectAuthorizationReason,
                      },
                    },
                  )
                  .toList(),
            },
          )
          .toList(),
      'payments': payments.map((payment) {
        return {
          'id': payment.id,
          'method': payment.method.name,
          'amount': payment.amount,
          'currency': payment.currency,
          'exchangeRate': payment.exchangeRate,
          'amountNio': payment.amountNio,
          'changeGiven': payment.changeGiven,
          'changeCurrency': payment.changeCurrency,
          'voucherCode': payment.voucherCode,
          'cardBrand': payment.cardBrand,
          'cardType': payment.cardType,
          'bankPos': payment.bankPos,
          'reconciliationStatus': payment.reconciliationStatus,
          'last4': payment.last4,
          'batchNumber': payment.batchNumber,
          'reconciledAt': payment.reconciledAt?.toUtc().toIso8601String(),
          'reconciledByUserId': payment.reconciledByUserId,
        };
      }).toList(),
    };
  }
}

/// Issue #946: la entidad persiste los códigos canjeados como lista separada
/// por coma; null/'' significa "esta venta no canjeó ningún código".
List<String> _parseCodeList(String? raw) {
  if (raw == null || raw.trim().isEmpty) return const <String>[];
  return raw
      .split(',')
      .map((code) => code.trim())
      .where((code) => code.isNotEmpty)
      .toList(growable: false);
}
