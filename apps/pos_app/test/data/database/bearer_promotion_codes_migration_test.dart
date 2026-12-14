import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #946 (T4/S3): the upgrade path that gives `invoices` the nullable
/// `applied_promotion_codes` column via `migration86_87`.
///
/// The column is additive and nullable: historical sales cannot be backfilled
/// because they did not redeem any bearer code (same policy as shift_id /
/// customer_name — fiscal facts are never fabricated).
void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late String dbPath;

  setUp(() async {
    dbPath =
        '${await databaseFactory.getDatabasesPath()}/bearer_codes_migration_test.db';
    await databaseFactory.deleteDatabase(dbPath);
  });

  tearDown(() async {
    await databaseFactory.deleteDatabase(dbPath);
  });

  /// Minimal version-86 shape of `invoices`: enough columns to insert a
  /// representative legacy row. The migration only appends the one nullable
  /// column.
  Future<dynamic> openV86Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 86,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE invoices (
              id TEXT NOT NULL PRIMARY KEY,
              invoice_number TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              user_id TEXT NOT NULL,
              subtotal REAL NOT NULL,
              total_tax REAL NOT NULL,
              total REAL NOT NULL,
              is_canceled INTEGER NOT NULL,
              sync_status TEXT NOT NULL,
              payment_status TEXT NOT NULL,
              type TEXT NOT NULL,
              global_tax_override INTEGER NOT NULL
            )
          ''');
        },
      ),
    );
    await db.insert('invoices', {
      'id': 'legacy-invoice-v86',
      'invoice_number': '001-001-01-00000012',
      'created_at':
          DateTime.parse('2026-03-01T10:00:00Z').millisecondsSinceEpoch,
      'user_id': 'cashier-legacy',
      'subtotal': 100.0,
      'total_tax': 15.0,
      'total': 115.0,
      'is_canceled': 0,
      'sync_status': 'synced',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
    });
    return db;
  }

  test(
      'migration86_87 adds exactly one nullable applied_promotion_codes column and is safe to re-run',
      () async {
    final db = await openV86Database();

    await migration86_87.migrate(db);
    // The guarded ADD COLUMN must tolerate a second run: on a real device the
    // migration can be re-invoked after an interrupted upgrade.
    await migration86_87.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoices)');
    final matches = columns
        .where((c) => c['name'] == 'applied_promotion_codes')
        .toList();
    expect(matches, hasLength(1),
        reason: 're-running the migration must not duplicate the column');
    final column = matches.single;
    // Nullable TEXT, no default — full parity with the Floor entity field:
    // a sale that redeemed no code legitimately has null.
    expect(column['notnull'], 0);
    expect(column['dflt_value'], isNull);

    await db.close();
  });

  test(
      'migration86_87 leaves pre-existing invoices intact with a null code column',
      () async {
    final db = await openV86Database();

    await migration86_87.migrate(db);

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['legacy-invoice-v86'],
    );
    expect(rows, hasLength(1));
    // The legacy fiscal record is untouched; the new column reads as null.
    expect(rows.first['invoice_number'], '001-001-01-00000012');
    expect(rows.first['total'], 115.0);
    expect(rows.first['applied_promotion_codes'], isNull);

    await db.close();
  });

  test('migration86_87 accepts new rows with codes after the upgrade',
      () async {
    final db = await openV86Database();

    await migration86_87.migrate(db);

    await db.insert('invoices', {
      'id': 'bearer-invoice-1',
      'invoice_number': '001-001-01-00000013',
      'created_at': DateTime.now().millisecondsSinceEpoch,
      'user_id': 'cashier-1',
      'subtotal': 200.0,
      'total_tax': 30.0,
      'total': 230.0,
      'is_canceled': 0,
      'sync_status': 'pending',
      'payment_status': 'paid',
      'type': 'regular',
      'global_tax_override': 0,
      'applied_promotion_codes': 'VERANO25,OTRO',
    });

    final rows = await db.query(
      'invoices',
      where: 'id = ?',
      whereArgs: ['bearer-invoice-1'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['applied_promotion_codes'], 'VERANO25,OTRO');

    await db.close();
  });

  // Same guard direction as migration54_55/64_65 (#548): with the `invoices`
  // table absent (synthetic legacy schemas, e.g. the sync_service regression
  // DB), the migration completes and creates NOTHING.
  test(
      'migration86_87 completes without throwing when invoices does not exist',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/bearer_no_invoices_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 86,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE other_table (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration86_87.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    final tableNames = tables.map((row) => row['name'] as String).toSet();
    expect(tableNames, isNot(contains('invoices')));
    expect(tableNames, contains('other_table'));

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });
}
