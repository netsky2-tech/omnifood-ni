import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/app_database.dart';
import 'package:pos_app/data/services/vouchers/voucher_confirm_outbox.dart';
import 'package:pos_app/domain/ports/voucher_redemption_port.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #924 (T4/D13): the REAL durable voucher-confirm outbox against a
/// REAL Floor database. The queue survives a network failure right after
/// commit: the row stays pending on OFFLINE, is dispositioned on terminal
/// outcomes, and a retried commit can never queue the same invoice twice.

class ScriptedPort implements VoucherRedemptionPort {
  ScriptedPort(this.confirmOutcomes);

  final List<VoucherRedemptionOutcome> confirmOutcomes;
  int confirmCalls = 0;
  final List<String> confirmedInvoices = [];

  @override
  Future<VoucherRedemptionOutcome> redeem(
    String rawCode, {
    required String idempotencyKey,
    String? terminalId,
  }) async {
    throw UnimplementedError();
  }

  @override
  Future<VoucherRedemptionOutcome> confirm({
    required String voucherId,
    required String invoiceId,
    String? terminalId,
  }) async {
    confirmCalls++;
    confirmedInvoices.add(invoiceId);
    if (confirmCalls > confirmOutcomes.length) {
      throw StateError('ScriptedPort ran out of confirm outcomes');
    }
    return confirmOutcomes[confirmCalls - 1];
  }
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late AppDatabase database;

  setUp(() async {
    database = await $FloorAppDatabase.inMemoryDatabaseBuilder().build();
  });

  tearDown(() async {
    await database.close();
  });

  VoucherConfirmOutbox buildOutbox(ScriptedPort port) => VoucherConfirmOutbox(
        dao: database.voucherConfirmOutboxDao,
        port: port,
        terminalIdResolver: () => 'TERM-01',
        uuidGen: () => 'outbox-${port.confirmCalls}',
        nowGen: () => 1000 + port.confirmCalls,
      );

  test(
      'an offline confirm right after commit stays pending and drains on the next attempt',
      () async {
    final port = ScriptedPort([
      const VoucherRedemptionOffline('Sin conexión con el servidor'),
      VoucherRedemptionAccepted(
        const VoucherDescriptor(
          voucherId: 'voucher-1',
          code: 'ABCD-EFGH-JK',
          valueType: VoucherValueType.percentageDiscount,
          value: 10,
          minPurchase: null,
          productScope: null,
          categoryScope: null,
          expiresAt: null,
          reservedUntil: null,
          redemptionId: 'r-1',
        ),
      ),
    ]);
    final outbox = buildOutbox(port);

    await outbox.enqueueAndSend(
      voucherId: 'voucher-1',
      invoiceId: 'inv-924',
      voucherCode: 'ABCD-EFGH-JK',
      redemptionId: 'r-1',
      terminalId: 'TERM-01',
    );

    expect(port.confirmCalls, 1,
        reason: 'the enqueue attempts the send immediately');
    var pending = await database.voucherConfirmOutboxDao.getPendingConfirms();
    expect(pending, hasLength(1),
        reason: 'OFFLINE leaves the confirm queued for the retry');

    await outbox.drainPending();
    expect(port.confirmCalls, 2);
    expect(port.confirmedInvoices, ['inv-924', 'inv-924']);
    pending = await database.voucherConfirmOutboxDao.getPendingConfirms();
    expect(pending, isEmpty,
        reason: 'an accepted confirm dispositions the row');
  });

  test(
      'a terminal rejection (hold elapsed) dispositions the row — the committed sale is untouched',
      () async {
    final port = ScriptedPort([
      const VoucherRedemptionRejected(
        'La reserva del vale ya no está activa. Vuelve a canjear el código.',
      ),
    ]);
    final outbox = buildOutbox(port);

    await outbox.enqueueAndSend(
      voucherId: 'voucher-1',
      invoiceId: 'inv-924',
    );

    expect(port.confirmCalls, 1);
    expect(await database.voucherConfirmOutboxDao.getPendingConfirms(),
        isEmpty);
  });

  test('a retried commit can never queue the same invoice twice', () async {
    final port = ScriptedPort([
      const VoucherRedemptionOffline('Sin conexión con el servidor'),
    ]);
    final outbox = buildOutbox(port);

    await outbox.enqueueAndSend(voucherId: 'v', invoiceId: 'inv-924');
    await outbox.enqueueAndSend(voucherId: 'v', invoiceId: 'inv-924');

    final pending = await database.voucherConfirmOutboxDao.getPendingConfirms();
    expect(pending, hasLength(1),
        reason: 'the unique invoice index makes the duplicate a no-op');
  });
}
