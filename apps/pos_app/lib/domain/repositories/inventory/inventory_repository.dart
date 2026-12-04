import 'package:pos_app/data/database/app_database.dart';
import '../../models/inventory/insumo.dart';
import '../../models/inventory/product.dart';
import '../../models/inventory/batch.dart';
import '../../models/inventory/uom_conversion.dart';
import '../../models/inventory/recipe.dart';
import '../../models/inventory/recipe_version_document.dart';
import '../../models/inventory/count_session_document.dart';
import '../../models/inventory/forensic_alert.dart';
import '../../models/inventory/inventory_movement.dart';
import '../../models/inventory/supplier.dart';
import '../../models/inventory/warehouse.dart';
import '../../models/inventory/purchase.dart';
import '../../models/inventory/production_order_document.dart';
import '../../models/catalog/catalog_value.dart';
import '../../models/catalog/catalog_type.dart';
import '../../../data/models/inventory/kardex_correction_entity.dart';
import '../../../data/models/inventory/kardex_recalculate_queue_entity.dart';

class OfficialBcnRateLookupException implements Exception {
  const OfficialBcnRateLookupException(this.message);

  final String message;

  @override
  String toString() => message;
}

class MovementSyncMetadata {
  const MovementSyncMetadata({
    required this.movementId,
    required this.terminalId,
    required this.flowType,
    required this.localSequence,
    required this.idempotencyKey,
    this.syncStatus = 'pending',
    this.lastResultCode,
    this.lastError,
  });

  final String movementId;
  final String terminalId;
  final String flowType;
  final int localSequence;
  final String idempotencyKey;
  final String syncStatus;
  final String? lastResultCode;
  final String? lastError;

  MovementSyncMetadata copyWith({
    String? syncStatus,
    String? lastResultCode,
    String? lastError,
  }) {
    return MovementSyncMetadata(
      movementId: movementId,
      terminalId: terminalId,
      flowType: flowType,
      localSequence: localSequence,
      idempotencyKey: idempotencyKey,
      syncStatus: syncStatus ?? this.syncStatus,
      lastResultCode: lastResultCode ?? this.lastResultCode,
      lastError: lastError ?? this.lastError,
    );
  }
}

abstract class InventoryRepository {
  AppDatabase get database;

  Future<List<Insumo>> getActiveInsumos();
  Future<Insumo?> getInsumoById(String id);
  Future<List<Insumo>> getInsumosByIds(List<String> ids);
  Future<void> updateInsumoStock(String id, double newStock);
  Future<void> updateInsumoCost(String id, double newCost);
  Future<void> saveInsumo(Insumo insumo);

  // Products
  Future<List<Product>> getActiveProducts();
  Future<Product?> getProductById(String id);
  Future<void> saveProduct(Product product);
  Future<void> saveProductOptions({
    required String productId,
    required List<ProductVariant> variants,
    required List<Modifier> modifiers,
  });

  Future<List<Recipe>> getRecipeByProductId(String productId);
  Future<void> saveRecipe(Recipe recipe);
  Future<void> deleteRecipe(String id);
  Future<void> replaceRecipesForProduct(String productId, List<Recipe> recipes);
  Future<List<RecipeVersionDocument>> getRecipeVersionDocuments(
    String productId,
  );
  Future<String?> getActiveRecipeVersionId(String productId);
  Future<RecipeVersionDocument?> getRecipeVersionDocumentById(String id);
  Future<void> saveRecipeVersionDocument(RecipeVersionDocument document);
  Future<List<RecipeVersionDocument>> getUnsyncedRecipeVersionDocuments();
  Future<void> markRecipeVersionDocumentAsSynced(String id);

  Future<List<CountSessionDocument>> getCountSessionDocuments();
  Future<void> saveCountSessionDocument(CountSessionDocument session);
  Future<List<CountSessionDocument>> getUnsyncedCountSessionDocuments();
  Future<void> markCountSessionDocumentAsSynced(String id);

  Future<void> saveMovement(InventoryMovement movement);
  Future<List<InventoryMovement>> getAllMovements();
  Future<List<InventoryMovement>> getUnsyncedMovements();
  Future<void> markMovementAsSynced(String id);
  Future<void> markMovementAsFailed(String id, {String? error});

  /// Terminal rejection: the cloud refused this record with a 4xx that
  /// retrying cannot fix. It must stop being re-sent, and it must NOT stop
  /// the rest of the outbox (see [MovementSyncStateStatus.rejected]).
  Future<void> markMovementAsRejected(String id, {String? error});

  // Suppliers
  Future<List<Supplier>> getActiveSuppliers();
  Future<void> saveSupplier(Supplier supplier);

  // Warehouses
  Future<List<Warehouse>> getActiveWarehouses();
  Future<void> saveWarehouse(Warehouse warehouse);

  // Batch Tracking
  Future<List<Batch>> getBatchesByInsumoId(String insumoId);
  Future<void> saveBatch(Batch batch);

  // UOM Conversions
  Future<List<UomConversion>> getConversionsByInsumoId(String insumoId);
  Future<void> saveConversion(UomConversion conversion);
  Future<void> deleteConversion(String id);

  // Administrable master catalogs (offline mirror of the Admin backend).
  // Values are tenant-administrable; types are protocol invariants.
  Future<List<CatalogValue>> getActiveCatalog(CatalogType type);
  Future<List<CatalogValue>> getAllCatalog(CatalogType type);
  Future<CatalogValue?> findCatalogByCode(CatalogType type, String code);
  Future<void> upsertCatalogValues(List<CatalogValue> values);
  Future<void> setCatalogActive(String id, bool isActive);
  Future<int> countCatalogValues();

  // Purchases
  Future<void> savePurchase(Purchase purchase);
  Future<void> queuePurchaseSync(Purchase purchase);
  Future<List<Purchase>> getPurchaseHistory();
  Future<List<Purchase>> getUnsyncedPurchases();
  Future<void> markPurchaseAsSynced(String id);
  Future<double> fetchOfficialBcnRateByInvoiceDate(DateTime invoiceDate);
  Future<double> getCachedOfficialBcnRate();

  Future<List<ForensicAlert>> getForensicAlerts();
  Future<void> saveForensicAlert(ForensicAlert alert);
  Future<List<ForensicAlert>> getUnsyncedForensicAlerts();
  Future<void> markForensicAlertAsSynced(String id);

  Future<List<ProductionOrderDocument>> getProductionOrderDocuments();
  Future<int> reserveProductionSourceSequence(String terminalId);
  Future<void> saveProductionOrderDocument(ProductionOrderDocument document);
  Future<void> saveProductionCloseTransaction(
    ProductionOrderDocument document,
    List<InventoryMovement> movements, {
    bool debugFailAfterWrites = false,
  });
  Future<List<ProductionOrderDocument>> getUnsyncedProductionOrders();
  Future<void> markProductionOrderDocumentAsSynced(String id);

  // Batch 6b Kardex Retrocalculation
  Future<List<KardexCorrectionEntity>> getKardexCorrections();
  Future<List<KardexRecalculateQueueEntity>> getPendingKardexQueue();
}

abstract class InventorySyncMetadataRepository {
  Future<List<MovementSyncMetadata>> reserveMovementSyncMetadata(
    List<String> movementIds, {
    required String terminalId,
    required String flowType,
  });

  Future<void> recordMovementRetryState(
    String movementId, {
    required String resultCode,
    String? error,
  });
}

/// Opt-in bounded movement queries (#528 R4) so callers avoid loading the
/// entire `inventory_movements` ledger into memory while preserving existing
/// `InventoryRepository` test fakes.
abstract class BoundedMovementRepository {
  Future<InventoryMovement?> getMovementById(String id);

  Future<List<InventoryMovement>> getMovementsPage({
    required int limit,
    int offset = 0,
  });

  Future<List<InventoryMovement>> getMovementsByDateRange({
    required DateTime from,
    required DateTime to,
    required int limit,
    int offset = 0,
  });

  Future<List<InventoryMovement>> getUnsyncedGenericOutboxMovementsLimited(
    int limit,
  );

  Future<int> countUnsyncedGenericOutboxMovements();
}
