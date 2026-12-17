import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #924 (T4/D13): the upgrade path that gives `invoices` the nullable
/// local voucher columns (`voucher_code`, `voucher_id`,
/// `voucher_redemption_id`) AND creates the durable confirm outbox table
/// (`voucher_confirm_outbox`) whose queued rows retry
/// `POST /vouchers/confirm` after a network failure right after commit.
///
/// The columns are additive and nullable and LOCAL-ONLY (D13): they never
/// travel in SalesMapper.toSyncJson. Legacy invoices stay NULL — a fiscal
/// fact is never fabricated (same policy as shift_id / applied_promotion_ids).
void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late String dbPath;

  setUp(() async {
    dbPath =
        '${await databaseFactory.getDatabasesPath()}/voucher_fields_migration_test.db';
    await databaseFactory.deleteDatabase(dbPath);
  });

  tearDown(() async {
    await databaseFactory.deleteDatabase(dbPath);
  });

  /// Minimal version-92 shape of `invoices`: enough columns to insert a
  /// representative legacy row. The migration only appends nullable columns.
  Future<dynamic> openV92Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 92,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE invoices (
              id TEXT NOT NULL PRIMARY KEY,
              number TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              user_id TEXT NOT NULL,
              subtotal REAL NOT NULL,
              total_tax REAL NOT NULL,
              total REAL NOT NULL,
              is_canceled INTEGER NOT NULL,
              sync_status TEXT NOT NULL,
              payment_status TEXT NOT NULL,
              type TEXT NOT NULL,
              global_tax_override INTEGER NOT NULL,
              applied_promotion_ids TEXT
            )
          ''');
        },
      ),
    );
    await db.insert('invoices', {
      'id': 'inv-legacy-924',
      'number': '001-001-01-00000042',
      'created_at':
          DateTime.parse('2026-10-22T15:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-legacy',
      'subtotal': 100.0,
      'total_tax': 0.0,
      'total': 100.0,
      'is_canceled': 0,
      'sync_status': 'pending',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
    });
    return db;
  }

  const voucherColumns = ['voucher_code', 'voucher_id', 'voucher_redemption_id'];

  test(
      'migration92_93 adds exactly the three nullable voucher columns and is safe to re-run',
      () async {
    final db = await openV92Database();

    await migration92_93.migrate(db);
    // The guarded ADD COLUMN must tolerate a second run: on a real device the
    // migration can be re-invoked after an interrupted upgrade.
    await migration92_93.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    for (final name in voucherColumns) {
      final matches = columns.where((c) => c['name'] == name).toList();
      expect(matches, hasLength(1),
          reason: 're-running the migration must not duplicate $name');
      final column = matches.single;
      // Nullable TEXT, no default — full parity with the Floor entity field:
      // an invoice issued without a vale legitimately has null.
      expect(column['type'], 'TEXT', reason: name);
      expect(column['notnull'], 0, reason: name);
      expect(column['dflt_value'], isNull, reason: name);
    }

    await db.close();
  });

  test(
      'migration92_93 leaves pre-existing invoices rows intact with null voucher columns',
      () async {
    final db = await openV92Database();

    await migration92_93.migrate(db);

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['inv-legacy-924'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['number'], '001-001-01-00000042');
    expect(rows.first['total'], 100.0);
    for (final name in voucherColumns) {
      expect(rows.first[name], isNull, reason: name);
    }

    await db.close();
  });

  test(
      'migration92_93 creates the voucher_confirm_outbox table and accepts queued confirms',
      () async {
    final db = await openV92Database();

    await migration92_93.migrate(db);

    // One confirm per invoice: the unique index makes a duplicate enqueue a
    // no-op, so a retried commit cannot queue the same confirm twice.
    await db.insert('voucher_confirm_outbox', {
      'id': 'outbox-1',
      'voucher_id': 'voucher-uuid-1',
      'voucher_code': 'ABCD-EFGH-JK',
      'invoice_id': 'inv-legacy-924',
      'created_at': 1000,
      'sync_status': 'pending',
      'attempts': 0,
    });
    final rows =
        await db.query('voucher_confirm_outbox', where: 'id = ?', whereArgs: [
      'outbox-1',
    ]);
    expect(rows, hasLength(1));
    expect(rows.first['invoice_id'], 'inv-legacy-924');
    expect(rows.first['sync_status'], 'pending');

    await db.close();
  });
}
