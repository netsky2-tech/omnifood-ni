import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/database/migrations.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

/// Issue #949 (T3/S5): the upgrade path that gives `invoice_items` the
/// nullable `promotion_id` column via `migration90_91`.
///
/// The sync payload is rebuilt from LOCAL SQLite rows at upload time, so the
/// per-line promotion attribution must be persisted too. The column is
/// additive and nullable: historical lines did not carry a promotion id
/// (fiscal facts are never fabricated — same policy as shift_id /
/// applied_promotion_ids / discount_origin_json).
void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  late String dbPath;

  setUp(() async {
    dbPath =
        '${await databaseFactory.getDatabasesPath()}/promotion_id_migration_test.db';
    await databaseFactory.deleteDatabase(dbPath);
  });

  tearDown(() async {
    await databaseFactory.deleteDatabase(dbPath);
  });

  /// Minimal version-90 shape of `invoice_items`: enough columns to insert a
  /// representative legacy row. The migration only appends the one nullable
  /// column.
  Future<dynamic> openV90Database() async {
    final db = await databaseFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 90,
        onCreate: (database, version) async {
          await database.execute('''
            CREATE TABLE invoice_items (
              id TEXT NOT NULL PRIMARY KEY,
              invoice_id TEXT NOT NULL,
              product_id TEXT NOT NULL,
              product_name TEXT NOT NULL,
              quantity REAL NOT NULL,
              unit_price REAL NOT NULL,
              original_tax_rate REAL NOT NULL,
              applied_tax_rate REAL NOT NULL,
              tax_amount REAL NOT NULL,
              total REAL NOT NULL,
              discount REAL NOT NULL,
              variant_id TEXT,
              notes TEXT,
              recipe_version_id TEXT,
              inventory_snapshot_json TEXT,
              inventory_snapshot_version TEXT,
              origin_invoice_item_id TEXT,
              discount_origin_json TEXT
            )
          ''');
        },
      ),
    );
    await db.insert('invoice_items', {
      'id': 'legacy-item-v90',
      'invoice_id': 'inv-legacy-949',
      'product_id': 'prod-burger',
      'product_name': 'Hamburguesa Clásica',
      'quantity': 1.0,
      'unit_price': 120.0,
      'original_tax_rate': 0.15,
      'applied_tax_rate': 0.15,
      'tax_amount': 18.0,
      'total': 138.0,
      'discount': 12.0,
      'discount_origin_json': '{"promotion":12.0}',
    });
    return db;
  }

  test(
      'migration90_91 adds exactly one nullable promotion_id column and is safe to re-run',
      () async {
    final db = await openV90Database();

    await migration90_91.migrate(db);
    // The guarded ADD COLUMN must tolerate a second run: on a real device the
    // migration can be re-invoked after an interrupted upgrade.
    await migration90_91.migrate(db);

    final columns = await db.rawQuery('PRAGMA table_info(invoice_items)');
    final matches = columns.where((c) => c['name'] == 'promotion_id').toList();
    expect(matches, hasLength(1),
        reason: 're-running the migration must not duplicate the column');
    final column = matches.single;
    // Nullable TEXT, no default — full parity with the Floor entity field:
    // a line with no attributable promotion legitimately has null.
    expect(column['type'], 'TEXT');
    expect(column['notnull'], 0);
    expect(column['dflt_value'], isNull);

    await db.close();
  });

  test(
      'migration90_91 leaves pre-existing invoice_items rows intact with a null column',
      () async {
    final db = await openV90Database();

    await migration90_91.migrate(db);

    final rows = await db.query(
      'invoice_items',
      where: 'id = ?',
      whereArgs: ['legacy-item-v90'],
    );
    expect(rows, hasLength(1));
    // The legacy fiscal record is untouched; the new column reads as null.
    expect(rows.first['product_id'], 'prod-burger');
    expect(rows.first['total'], 138.0);
    expect(rows.first['discount'], 12.0);
    expect(rows.first['discount_origin_json'], '{"promotion":12.0}');
    expect(rows.first['promotion_id'], isNull);

    await db.close();
  });

  test('migration90_91 accepts new rows with a promotion id after the upgrade',
      () async {
    final db = await openV90Database();

    await migration90_91.migrate(db);

    await db.insert('invoice_items', {
      'id': 'item-attributed-1',
      'invoice_id': 'inv-legacy-949',
      'product_id': 'prod-burger',
      'product_name': 'Hamburguesa Clásica',
      'quantity': 1.0,
      'unit_price': 120.0,
      'original_tax_rate': 0.15,
      'applied_tax_rate': 0.15,
      'tax_amount': 16.2,
      'total': 124.2,
      'discount': 12.0,
      'discount_origin_json': '{"promotion":12.0}',
      'promotion_id': 'promo-conv-949',
    });

    final rows = await db.query(
      'invoice_items',
      where: 'id = ?',
      whereArgs: ['item-attributed-1'],
    );
    expect(rows, hasLength(1));
    expect(rows.first['promotion_id'], 'promo-conv-949');

    await db.close();
  });

  // Same guard direction as migration88_89 (#1132): with the `invoice_items`
  // table absent (synthetic legacy schemas), the migration completes and
  // creates NOTHING.
  test(
      'migration90_91 completes without throwing when invoice_items does not exist',
      () async {
    final legacyPath =
        '${await databaseFactory.getDatabasesPath()}/promotion_id_no_items_test.db';
    await databaseFactory.deleteDatabase(legacyPath);
    final db = await databaseFactory.openDatabase(
      legacyPath,
      options: OpenDatabaseOptions(
        version: 90,
        onCreate: (database, version) async {
          await database.execute(
            'CREATE TABLE other_table (id TEXT NOT NULL PRIMARY KEY)',
          );
        },
      ),
    );

    await migration90_91.migrate(db);

    final tables = await db.rawQuery(
      "SELECT name FROM sqlite_master WHERE type = 'table' "
      "AND name = 'invoice_items'",
    );
    expect(tables, isEmpty,
        reason: 'a missing invoice_items table must stay missing: the '
            'migration never fabricates fiscal tables');

    await db.close();
    await databaseFactory.deleteDatabase(legacyPath);
  });
}
