import 'package:floor/floor.dart';
import '../../models/sales/invoice_entity.dart';

@dao
abstract class InvoiceDao {
  @Query('SELECT * FROM invoices WHERE id = :id')
  Future<InvoiceEntity?> getInvoiceById(String id);

  @Query('SELECT * FROM invoices WHERE invoice_number = :number')
  Future<InvoiceEntity?> getInvoiceByNumber(String number);

  @Query('SELECT * FROM invoices ORDER BY created_at DESC')
  Future<List<InvoiceEntity>> getAllInvoices();

  @Query('SELECT * FROM invoices WHERE sync_status = :status')
  Future<List<InvoiceEntity>> getInvoicesBySyncStatus(String status);

  @Query(
    'SELECT * FROM invoices WHERE created_at >= :startTime AND created_at <= :endTime',
  )
  Future<List<InvoiceEntity>> getInvoicesByTimeRange(
    int startTime,
    int endTime,
  );

  @Query(
    'SELECT * FROM invoices WHERE user_id = :userId ORDER BY created_at DESC',
  )
  Future<List<InvoiceEntity>> getInvoicesByUserId(String userId);

  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertInvoice(InvoiceEntity invoice);

  @Update(onConflict: OnConflictStrategy.replace)
  Future<void> updateInvoice(InvoiceEntity invoice);

  @Query("SELECT COALESCE(MAX(invoice_number), '') FROM invoices")
  Future<String?> getLastInvoiceNumber();
  @Query('SELECT * FROM invoices ORDER BY created_at DESC LIMIT 1')
  Future<InvoiceEntity?> getLastInvoice();

  @Query('UPDATE invoices SET sync_status = :status WHERE id IN (:ids)')
  Future<void> updateSyncStatusForIds(List<String> ids, String status);

  @Query('SELECT * FROM invoices WHERE idempotency_key = :key')
  Future<InvoiceEntity?> getInvoiceByIdempotencyKey(String key);

  @Query(
    "SELECT COUNT(*) FROM invoices WHERE inventory_outcome = 'APPLIED_INVENTORY_PENDING'",
  )
  Future<int?> getInventoryEnrichmentPendingCount();

  /// FD-01: the sales the cloud applied while DECLARING that part of the
  /// stock was not backed. The terminal does not block them (the invoice is
  /// in the cloud and the difference is reconciled in the backoffice) — it
  /// only shows the operator that there is something to reconcile.
  @Query(
    "SELECT COUNT(*) FROM invoices WHERE cloud_inventory_outcome = 'APPLIED_WITH_DIVERGENCE'",
  )
  Future<int?> getInventoryDivergenceCount();

  @Query(
    'UPDATE invoices SET cloud_inventory_outcome = :outcome WHERE id = :invoiceId',
  )
  Future<void> updateCloudInventoryOutcome(
    String invoiceId,
    String outcome,
  );

  /// Issue #954: snapshot JSON del bloque LEALTAD impreso en la primera
  /// emisión. LOCAL-ONLY: no viaja en el payload de sync, y en la reimpresión
  /// se lee tal cual — jamás se recalcula con el saldo ACTUAL del cliente.
  /// La fila nace con NULL (Floor exige parámetros no-nullable): una venta sin
  /// bloque de lealtad simplemente no llama a este update.
  @Query(
    'UPDATE invoices SET loyalty_feedback_json = :snapshotJson WHERE id = :invoiceId',
  )
  Future<void> updateLoyaltyFeedbackJson(
    String invoiceId,
    String snapshotJson,
  );

  /// Issue #1136 (S8/T5): conteo de facturas LOCALES que aplicaron una
  /// promoción dentro de la ventana vigente del cupo — el espejo con el
  /// que el POS evalúa el gate cuando el `max_uses_period` es 'day'/'month'
  /// (D7). `windowStartMs` lo calcula el caller con
  /// [PromotionsEngine.currentWindowStartMillis] (hora de Managua, UTC-6
  /// fijo, MISMA fórmula del gate del backend). Sólo facturas regulares
  /// cuentan: es el único tipo que registra canje en el backend
  /// (`promotion_redemptions`). Las listas de ids/códigos van separadas
  /// por comas (sin espacios: `join(',')`) y se matchean delimitadas para
  /// que 'promo-1' nunca matchee 'promo-12'; los códigos portadores se
  /// persisten normalizados a mayúsculas en el apply. Sin REPLACE en el
  /// SQL: el parser de queries de Floor trata REPLACE como keyword
  /// reservada (REPLACE INTO) y la consulta devolvería vacío en silencio.
  ///
  /// Issue #1136 follow-up (S17/D10): una factura ANULADA
  /// (`is_canceled = 1`) ya no consume cupo ni cuenta como consumo — el
  /// backend excluye sus canjes del gate por período y del reporte — así
  /// que el espejo local filtra `is_canceled = 0` con la MISMA semántica:
  /// la venta anulada libera el cupo en el terminal también, y el libro
  /// append-only del backend conserva la fila histórica del canje.
  @Query(
    "SELECT COUNT(*) FROM invoices "
    "WHERE type = 'regular' "
    "AND is_canceled = 0 "
    "AND created_at >= :windowStartMs "
    "AND ("
    "  (applied_promotion_ids IS NOT NULL AND (',' || applied_promotion_ids || ',') LIKE '%,' || :promotionId || ',%') "
    "  OR "
    "  (applied_promotion_codes IS NOT NULL AND :promotionCode != '' AND (',' || UPPER(applied_promotion_codes) || ',') LIKE '%,' || UPPER(:promotionCode) || ',%')"
    ")",
  )
  Future<int?> countInvoicesInPromotionWindow(
    int windowStartMs,
    String promotionId,
    String promotionCode,
  );
}
