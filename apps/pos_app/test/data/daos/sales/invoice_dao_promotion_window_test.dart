import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/domain/services/sales/promotions_engine.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #1136 (S8/T5): the DAO window-consumption count that feeds the
/// engine's windowed cap gate through the SaleViewModel resolver.
///
/// Real Floor SQLite (no DB mocks): invoices whose `created_at` falls
/// inside the vigente window AND that carry the promotion id in
/// `applied_promotion_ids` or the bearer code in `applied_promotion_codes`
/// count. Everything else (other window, other promotion, prefix collision)
/// does not.
void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late AppDatabase database;

  /// Fixed reference instant: 2026-08-15T03:00Z == 2026-08-14T21:00
  /// Managua. The Managua calendar day is therefore 2026-08-14, and its
  /// window starts at 2026-08-14T06:00Z — TZ-robust for any test host.
  final referenceNow = DateTime.utc(2026, 8, 15, 3, 0);

  /// Epoch millis for an instant expressed as UTC fields, one `dayOffset`
  /// Managua-days before the window start.
  int inWindowMs({int hoursAfterStart = 1, int dayOffset = 0}) {
    final windowStart = DateTime.fromMillisecondsSinceEpoch(
      PromotionsEngine.currentWindowStartMillis(
        maxUsesPeriod: 'day',
        now: referenceNow,
      )!,
      isUtc: true,
    );
    return windowStart
        .add(Duration(hours: hoursAfterStart, days: -dayOffset))
        .millisecondsSinceEpoch;
  }

  Future<void> insertInvoice({
    required String id,
    required int createdAt,
    String? appliedPromotionIds,
    String? appliedPromotionCodes,
    String type = 'regular',
    bool isCanceled = false,
  }) async {
    final invoiceRow = <String, Object?>{
      'id': id,
      'invoice_number': '001-001-01-$id',
      'created_at': createdAt,
      'user_id': 'cashier-1',
      'subtotal': 100.0,
      'total_tax': 15.0,
      'total': 115.0,
      'is_canceled': isCanceled ? 1 : 0,
      'sync_status': 'synced',
      'payment_status': 'paid',
      'type': type,
      'global_tax_override': 0,
      'payment_condition': 'CONTADO',
      'bcn_official_rate': 36.6241,
      'commercial_rate': 36.5,
      'total_usd': 0.0,
    };
    if (appliedPromotionIds != null) {
      invoiceRow['applied_promotion_ids'] = appliedPromotionIds;
    }
    if (appliedPromotionCodes != null) {
      invoiceRow['applied_promotion_codes'] = appliedPromotionCodes;
    }
    await database.database.insert('invoices', invoiceRow);
  }

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await database.close();
  });

  group('InvoiceDao.countInvoicesInPromotionWindow', () {
    test('cuenta las dos facturas del mismo día que aplicaron la promo por id',
        () async {
      await insertInvoice(
        id: 'inv-day-1',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionIds: 'promo-mensual-1',
      );
      await insertInvoice(
        id: 'inv-day-2',
        createdAt: inWindowMs(hoursAfterStart: 2),
        appliedPromotionIds: 'promo-mensual-1,promo-otra',
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-mensual-1',
        'PROMO-MENSUAL-1',
      );
      expect(count, 2);
    });

    test('excluye la factura de otro día (fuera de la ventana)', () async {
      await insertInvoice(
        id: 'inv-window',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionIds: 'promo-mensual-1',
      );
      // Yesterday (Managua): before the current window start.
      await insertInvoice(
        id: 'inv-previous-window',
        createdAt: inWindowMs(hoursAfterStart: 1, dayOffset: 1),
        appliedPromotionIds: 'promo-mensual-1',
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-mensual-1',
        'PROMO-MENSUAL-1',
      );
      expect(count, 1);
    });

    test('cuenta la factura que aplicó la promo por código bearer', () async {
      await insertInvoice(
        id: 'inv-bearer',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionCodes: 'CORPO10',
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-bearer-1',
        // Normalized (the resolver normalizes promo.code) even though the
        // stored code is the same.
        'CORPO10',
      );
      expect(count, 1);
    });

    test('el id nunca matchea por prefijo (delimitado por comas)', () async {
      await insertInvoice(
        id: 'inv-prefix',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionIds: 'promo-mensual-12',
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-mensual-1',
        'PROMO-MENSUAL-1',
      );
      expect(count, 0);
    });

    test('una nota de crédito no cuenta (sólo facturas regulares canjean)',
        () async {
      await insertInvoice(
        id: 'inv-cn',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionIds: 'promo-mensual-1',
        type: 'creditNote',
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-mensual-1',
        'PROMO-MENSUAL-1',
      );
      expect(count, 0);
    });

    test('una factura ANULADA no consume el cupo (S17/D10)', () async {
      // Follow-up #1136: la venta anulada ya no es consumo — el backend
      // excluye sus canjes del gate por período, así que el espejo local
      // la excluye con is_canceled = 0. Su fila histórica sobrevive (el
      // libro del backend es append-only), pero no bloquea al siguiente
      // cliente.
      await insertInvoice(
        id: 'inv-active-window',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionIds: 'promo-mensual-1',
        isCanceled: false,
      );
      await insertInvoice(
        id: 'inv-voided-window',
        createdAt: inWindowMs(hoursAfterStart: 2),
        appliedPromotionIds: 'promo-mensual-1',
        isCanceled: true,
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-mensual-1',
        'PROMO-MENSUAL-1',
      );
      expect(count, 1);
    });

    test('sólo facturas anuladas en la ventana: el conteo es 0 (el cupo queda libre)',
        () async {
      await insertInvoice(
        id: 'inv-voided-bearer',
        createdAt: inWindowMs(hoursAfterStart: 1),
        appliedPromotionCodes: 'CORPO10',
        isCanceled: true,
      );

      final count = await database.invoiceDao.countInvoicesInPromotionWindow(
        inWindowMs(hoursAfterStart: 0),
        'promo-bearer-1',
        'CORPO10',
      );
      expect(count, 0);
    });
  });
}
