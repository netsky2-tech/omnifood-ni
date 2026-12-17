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

  @Query('SELECT COUNT(*) FROM voucher_confirm_outbox WHERE sync_status = \'pending\'')
  Future<int?> countPending();
}
