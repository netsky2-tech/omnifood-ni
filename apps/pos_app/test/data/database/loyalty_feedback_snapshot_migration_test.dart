import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #954: the upgrade path that gives `invoices` the nullable
/// `loyalty_feedback_json` snapshot column via `migration91_92`.
///
/// The block LEALTAD printed on first issuance must be reproducible on a
/// reprint, to the byte, without ever recomputing it from the customer's
/// CURRENT balance (that would print a false figure on a historical document).
/// The column is additive and nullable: invoices issued before the snapshot
/// existed stay NULL and their reprints keep omitting the block.
void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late String dbPath;

  setUp(() async {
    dbPath =
        '${await databaseFactory.getDatabasesPath()}/loyalty_feedback_snapshot_migration_test.db';
    await databaseFactory.deleteDatabase(dbPath);
  });

  tearDown(() async {
    await databaseFactory.deleteDatabase(dbPath);
  });

  /// Minimal version-91 shape of `invoices`: enough columns to insert a
  /// representative legacy row. The migration only appends the one nullable
  /// column.
  Future<dynamic> openV91Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 91,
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
              tip_amount_nio REAL,
              tip_amount_usd REAL,
              tip_percentage REAL,
              tip_eligible_base_nio REAL,
              applied_promotion_ids TEXT
            )
          ''');
        },
      ),
    );
    await db.insert('invoices', {
      'id': 'inv-legacy-954',
      'number': '001-001-01-00000042',
      'created_at':
          DateTime.parse('2026-10-22T15:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-legacy',
      'subtotal': 100.0,
      'total_tax': 15.0,
      'total': 115.0,
      'is_canceled': 0,
      'sync_status': 'pending',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
      'tip_amount_nio': 0.0,
      'tip_amount_usd': 0.0,
      'tip_percentage': 0.0,
      'tip_eligible_base_nio': 0.0,
    });
    return db;
  }

  test(
      'migration91_92 adds exactly one nullable loyalty_feedback_json column and is safe to re-run',
      () async {
    final db = await openV91Database();

    await migration91_92.migrate(db);
    // The guarded ADD COLUMN must tolerate a second run: on a real device the
    // migration can be re-invoked after an interrupted upgrade.
    await migration91_92.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    final matches =
        columns.where((c) => c['name'] == 'loyalty_feedback_json').toList();
    expect(matches, hasLength(1),
        reason: 're-running the migration must not duplicate the column');
    final column = matches.single;
    // Nullable TEXT, no default — full parity with the Floor entity field:
    // an invoice issued without loyalty feedback legitimately has null.
    expect(column['type'], 'TEXT');
    expect(column['notnull'], 0);
    expect(column['dflt_value'], isNull);

    await db.close();
  });

  test(
      'migration91_92 leaves pre-existing invoices rows intact with a null snapshot',
      () async {
    final db = await openV91Database();

    await migration91_92.migrate(db);

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['inv-legacy-954'],
    );
    expect(rows, hasLength(1));
    // The legacy fiscal record is untouched; the new column reads as null.
    expect(rows.first['number'], '001-001-01-00000042');
    expect(rows.first['subtotal'], 100.0);
    expect(rows.first['total'], 115.0);
    expect(rows.first['loyalty_feedback_json'], isNull);

    await db.close();
  });

  test(
      'migration91_92 accepts new rows with a loyalty snapshot after the upgrade',
      () async {
    final db = await openV91Database();

    await migration91_92.migrate(db);

    const snapshot =
        '{"programs":[{"programId":"p1","unitsEarned":10,"unitsRedeemed":0,"newBalance":120}]}';
    await db.insert('invoices', {
      'id': 'inv-loyal-954',
      'number': '001-001-01-00000043',
      'created_at':
          DateTime.parse('2026-10-22T16:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-1',
      'subtotal': 100.0,
      'total_tax': 15.0,
      'total': 115.0,
      'is_canceled': 0,
      'sync_status': 'pending',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
      'loyalty_feedback_json': snapshot,
    });

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['inv-loyal-954'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['loyalty_feedback_json'], snapshot);

    await db.close();
  });

  // Same guard direction as migration90_91 (#949): with the `invoices` table
  // absent (synthetic legacy schemas), the migration completes and creates
  // NOTHING.
  test(
      'migration91_92 completes without throwing when invoices does not exist',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/loyalty_feedback_no_invoices_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 91,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE other_table (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration91_92.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table' "
      "AND name = 'invoices'",
    );
    expect(tables, isEmpty,
        reason: 'a missing invoices table must stay missing: the '
            'migration never fabricates fiscal tables');

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });
}
