import 'package:floor/floor.dart';
import '../../models/sales/voucher_confirm_outbox_entity.dart';

/// Issue #924 (T4/D13): storage of the durable voucher-confirm outbox.
@dao
abstract class VoucherConfirmOutboxDao {
  @Query(
    'SELECT * FROM voucher_confirm_outbox WHERE sync_status = \'pending\' ORDER BY created_at ASC',
  )
  Future<List<VoucherConfirmOutboxEntity>> getPendingConfirms();

  @Query('SELECT * FROM voucher_confirm_outbox WHERE invoice_id = :invoiceId')
  Future<VoucherConfirmOutboxEntity?> getByInvoiceId(String invoiceId);

  @Insert(onConflict: OnConflictStrategy.ignore)
  Future<void> insertConfirm(VoucherConfirmOutboxEntity confirm);

  @Query('DELETE FROM voucher_confirm_outbox WHERE id = :id')
  Future<void> deleteById(String id);

  @Query(
    "UPDATE voucher_confirm_outbox SET sync_status = 'rejected', attempts = attempts + 1 WHERE id = :id",
  )
  Future<void> markRejected(String id);

  @Query(
    'UPDATE voucher_confirm_outbox SET attempts = attempts + 1 WHERE id = :id',
  )
  Future<void> incrementAttempts(String id);

  @Query(
    "SELECT * FROM voucher_confirm_outbox WHERE sync_status = 'rejected' ORDER BY created_at DESC",
  )
  Future<List<VoucherConfirmOutboxEntity>> getRejectedConfirms();

  @Query(
    "SELECT COUNT(*) FROM voucher_confirm_outbox WHERE sync_status = 'rejected'",
  )
  Future<int?> countRejected();

  @Query('SELECT COUNT(*) FROM voucher_confirm_outbox WHERE sync_status = \'pending\'')
  Future<int?> countPending();
}
