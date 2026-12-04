import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';
import '../services/local_auth_service.dart';
import 'app_database.dart';
import '../models/user_entity.dart';
import '../models/security_profile_entity.dart';
import '../models/catalog/catalog_value_entity.dart';
import '../models/inventory/warehouse_entity.dart';
import '../models/inventory/supplier_entity.dart';
import '../models/inventory/insumo_entity.dart';
import '../models/inventory/product_entity.dart';
import '../models/inventory/uom_conversion_entity.dart';
import '../models/inventory/batch_entity.dart';
import '../models/inventory/recipe_entity.dart';
import '../models/inventory/recipe_version_document_entity.dart';
import '../models/inventory/movement_entity.dart';
import '../models/inventory/movement_sync_state_entity.dart';
import '../models/sales/restaurant_area_entity.dart';
import '../models/sales/restaurant_table_entity.dart';
import '../models/sales/promotion_entity.dart';
import '../models/sales/invoice_entity.dart';
import '../models/sales/invoice_item_entity.dart';
import '../models/sales/payment_entity.dart';
import '../models/audit_log_entity.dart';

class DatabaseSeeder {
  static Future<void> seedAll(AppDatabase database, {bool force = false}) async {
    final localAuth = LocalAuthService();
    final now = DateTime.now();

    // PILOT MODE: Skip ALL local test data seeding.
    // In the founder pilot flow, the POS starts empty and receives
    // products, insumos, recipes, users, and catalog values from the
    // backend via inbound sync after login. Seeding test data with
    // placeholder IDs causes recipe sync failures (product not found).
    if (!force) {
      return;
    }

    // 1. Catalog Values (UOM, Categories, Product Types) - ALWAYS ENSURE PRESENT
    final existingCatalogCount = await database.catalogValueDao.countAll() ?? 0;
    if (force || existingCatalogCount == 0) {
      final catalogValues = <CatalogValueEntity>[
        CatalogValueEntity(id: 'cat-uom-und', catalogType: 'UOM', code: 'UND', name: 'Unidad', sortOrder: 0),
        CatalogValueEntity(id: 'cat-uom-kg', catalogType: 'UOM', code: 'kg', name: 'Kilogramo', sortOrder: 1),
        CatalogValueEntity(id: 'cat-uom-g', catalogType: 'UOM', code: 'g', name: 'Gramo', sortOrder: 2),
        CatalogValueEntity(id: 'cat-uom-lb', catalogType: 'UOM', code: 'lb', name: 'Libra', sortOrder: 3),
        CatalogValueEntity(id: 'cat-uom-oz', catalogType: 'UOM', code: 'oz', name: 'Onza', sortOrder: 4),
        CatalogValueEntity(id: 'cat-uom-l', catalogType: 'UOM', code: 'L', name: 'Litro', sortOrder: 5),
        CatalogValueEntity(id: 'cat-uom-ml', catalogType: 'UOM', code: 'ml', name: 'Mililitro', sortOrder: 6),
        CatalogValueEntity(id: 'cat-uom-gal', catalogType: 'UOM', code: 'gal', name: 'Galón', sortOrder: 7),
        CatalogValueEntity(id: 'cat-uom-saco', catalogType: 'UOM', code: 'saco', name: 'Saco', sortOrder: 8),
        CatalogValueEntity(id: 'cat-uom-paq', catalogType: 'UOM', code: 'paq', name: 'Paquete', sortOrder: 9),
        CatalogValueEntity(id: 'cat-uom-caja', catalogType: 'UOM', code: 'caja', name: 'Caja', sortOrder: 10),
        CatalogValueEntity(id: 'cat-uom-porcion', catalogType: 'UOM', code: 'porcion', name: 'Porción', sortOrder: 11),
        CatalogValueEntity(id: 'cat-pcat-bebidas', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'BEBIDAS', name: 'Bebidas', sortOrder: 1),
        CatalogValueEntity(id: 'cat-pcat-calientes', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'BEB-CAL', name: 'Bebidas Calientes', sortOrder: 2),
        CatalogValueEntity(id: 'cat-pcat-frias', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'BEB-FRI', name: 'Bebidas Frías', sortOrder: 3),
        CatalogValueEntity(id: 'cat-pcat-desayunos', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'DESAYUNOS', name: 'Desayunos', sortOrder: 4),
        CatalogValueEntity(id: 'cat-pcat-comidas', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'COMIDAS', name: 'Comidas', sortOrder: 5),
        CatalogValueEntity(id: 'cat-pcat-postres', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'POSTRES', name: 'Postres', sortOrder: 6),
        CatalogValueEntity(id: 'cat-pcat-snacks', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'SNACKS', name: 'Snacks', sortOrder: 7),
        CatalogValueEntity(id: 'cat-pcat-otros', catalogType: 'SALES_PRODUCT_CATEGORY', code: 'OTROS', name: 'Otros', sortOrder: 8),
        CatalogValueEntity(id: 'cat-ptype-prep', catalogType: 'SALES_PRODUCT_TYPE', code: 'PREPARADO', name: 'Preparado en Barra/Cocina', sortOrder: 1),
        CatalogValueEntity(id: 'cat-ptype-rev', catalogType: 'SALES_PRODUCT_TYPE', code: 'REVENTA', name: 'Reventa Comercial', sortOrder: 2),
      ];
      await database.catalogValueDao.insertCatalogValues(catalogValues);
    }

    // 2. Users & Security Profiles
    final existingUsers = await database.userDao.findAllUsers();
    final adminUser = await database.userDao.findUserByEmail('admin@nhilospos.ni');
    if (force || existingUsers.isEmpty || adminUser == null) {
      final users = <UserEntity>[
        UserEntity(
          id: 'admin-1',
          name: 'Admin Principal',
          role: 'admin',
          pinHash: localAuth.hashPin('1234'),
          isActive: true,
          email: 'admin@nhilospos.ni',
          tenantId: 'pilot-cafe',
        ),
        UserEntity(
          id: 'cajero-1',
          name: 'Carlos Cajero',
          role: 'cashier',
          pinHash: localAuth.hashPin('1111'),
          isActive: true,
          email: 'carlos@nhilospos.ni',
          tenantId: 'pilot-cafe',
        ),
        UserEntity(
          id: 'mesero-1',
          name: 'Mario Mesero',
          role: 'waiter',
          pinHash: localAuth.hashPin('2222'),
          isActive: true,
          email: 'mario@nhilospos.ni',
          tenantId: 'pilot-cafe',
        ),
        UserEntity(
          id: 'cocina-1',
          name: 'Chef Roberto',
          role: 'kitchen',
          pinHash: localAuth.hashPin('3333'),
          isActive: true,
          email: 'roberto@nhilospos.ni',
          tenantId: 'pilot-cafe',
        ),
        UserEntity(
          id: 'super-1',
          name: 'Sofía Supervisora',
          role: 'supervisor',
          pinHash: localAuth.hashPin('9999'),
          isActive: true,
          email: 'sofia@nhilospos.ni',
          tenantId: 'pilot-cafe',
        ),
      ];

      final profiles = <SecurityProfileEntity>[
        SecurityProfileEntity(
          userId: 'admin-1',
          pinHash: localAuth.hashPin('1234'),
          isTotpEnabled: false,
          isPinEnabled: true,
        ),
        SecurityProfileEntity(
          userId: 'cajero-1',
          pinHash: localAuth.hashPin('1111'),
          isTotpEnabled: false,
          isPinEnabled: true,
        ),
        SecurityProfileEntity(
          userId: 'mesero-1',
          pinHash: localAuth.hashPin('2222'),
          isTotpEnabled: false,
          isPinEnabled: true,
        ),
        SecurityProfileEntity(
          userId: 'cocina-1',
          pinHash: localAuth.hashPin('3333'),
          isTotpEnabled: false,
          isPinEnabled: true,
        ),
        SecurityProfileEntity(
          userId: 'super-1',
          pinHash: localAuth.hashPin('9999'),
          isTotpEnabled: false,
          isPinEnabled: true,
        ),
      ];

      await database.userDao.insertUsers(users);
      await database.securityProfileDao.insertProfiles(profiles);
    }

    // 3. Warehouses
    final existingWarehouses = await database.warehouseDao.findAllActiveWarehouses();
    if (force || existingWarehouses.isEmpty) {
      final warehouses = <WarehouseEntity>[
        WarehouseEntity(id: 'a1000000-0000-4000-8000-000000000001', name: 'Almacén Central', description: 'Bodega principal de insumos secos y granos'),
        WarehouseEntity(id: 'a1000000-0000-4000-8000-000000000002', name: 'Barra & Cafetería', description: 'Stock de operación inmediata para baristas'),
        WarehouseEntity(id: 'a1000000-0000-4000-8000-000000000003', name: 'Cocina & BOH', description: 'Almacén de cocina caliente y refrigerados'),
      ];
      await database.warehouseDao.insertWarehouses(warehouses);
    }

    // 4. Suppliers
    final existingSuppliers = await database.supplierDao.findAllActiveSuppliers();
    if (force || existingSuppliers.isEmpty) {
      final suppliers = <SupplierEntity>[
        SupplierEntity(id: 'b1000000-0000-4000-8000-000000000001', name: 'Café Las Flores S.A.', phone: '+505 2278-1111', contactPerson: 'Juan Flores', creditTerms: '30 días'),
        SupplierEntity(id: 'b1000000-0000-4000-8000-000000000002', name: 'Lácteos La Perfecta S.A.', phone: '+505 2249-2222', contactPerson: 'María Gómez', creditTerms: '15 días'),
        SupplierEntity(id: 'b1000000-0000-4000-8000-000000000003', name: 'Granos Básicos Tío Pelón', phone: '+505 2233-4444', contactPerson: 'Pedro Rivas', creditTerms: 'Contado'),
        SupplierEntity(id: 'b1000000-0000-4000-8000-000000000004', name: 'Empaques & Vasos Nicapack', phone: '+505 2255-6666', contactPerson: 'Ana Toruño', creditTerms: '30 días'),
      ];
      await database.supplierDao.insertSuppliers(suppliers);
    }

    // 5. Insumos (Raw Materials)
    final existingInsumos = await database.insumoDao.findAllActiveInsumos();
    if (force || existingInsumos.isEmpty) {
      final insumos = <InsumoEntity>[
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000001', name: 'Café en Grano Matagalpa', consumptionUom: 'kg', warehouseId: 'a1000000-0000-4000-8000-000000000002', stock: 24.5, averageCost: 180.0, parLevel: 30.0, stockMin: 5.0, stockMax: 50.0),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000002', name: 'Leche Entera La Perfecta', consumptionUom: 'L', warehouseId: 'a1000000-0000-4000-8000-000000000002', stock: 38.0, averageCost: 38.0, parLevel: 50.0, stockMin: 10.0, stockMax: 80.0, isPerishable: true),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000003', name: 'Azúcar Sulfitada San Antonio', consumptionUom: 'kg', warehouseId: 'a1000000-0000-4000-8000-000000000002', stock: 48.0, averageCost: 22.0, parLevel: 60.0, stockMin: 10.0, stockMax: 100.0),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000004', name: 'Queso Chontaleño Fresco', consumptionUom: 'kg', warehouseId: 'a1000000-0000-4000-8000-000000000003', stock: 14.0, averageCost: 115.0, parLevel: 20.0, stockMin: 3.0, stockMax: 30.0, isPerishable: true),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000005', name: 'Arroz 80/20 Calidad Superior', consumptionUom: 'kg', warehouseId: 'a1000000-0000-4000-8000-000000000003', stock: 58.0, averageCost: 24.0, parLevel: 80.0, stockMin: 15.0, stockMax: 120.0),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000006', name: 'Frijol Rojo de Seda Nacional', consumptionUom: 'kg', warehouseId: 'a1000000-0000-4000-8000-000000000003', stock: 42.0, averageCost: 36.0, parLevel: 60.0, stockMin: 10.0, stockMax: 90.0),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000007', name: 'Crema Ácida Nicaragüense', consumptionUom: 'L', warehouseId: 'a1000000-0000-4000-8000-000000000003', stock: 11.5, averageCost: 68.0, parLevel: 18.0, stockMin: 3.0, stockMax: 25.0, isPerishable: true),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000008', name: 'Vaso Térmico 12oz con Tapa', consumptionUom: 'UND', warehouseId: 'a1000000-0000-4000-8000-000000000002', stock: 220.0, averageCost: 3.50, parLevel: 350.0, stockMin: 50.0, stockMax: 500.0),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000009', name: 'Vaso Térmico 16oz con Tapa', consumptionUom: 'UND', warehouseId: 'a1000000-0000-4000-8000-000000000002', stock: 175.0, averageCost: 4.20, parLevel: 300.0, stockMin: 40.0, stockMax: 400.0),
        InsumoEntity(id: 'c1000000-0000-4000-8000-000000000010', name: 'Pulpa de Pitahaya Congelada', consumptionUom: 'kg', warehouseId: 'a1000000-0000-4000-8000-000000000002', stock: 12.0, averageCost: 45.0, parLevel: 18.0, stockMin: 3.0, stockMax: 30.0, isPerishable: true),
      ];
      await database.insumoDao.insertInsumos(insumos);
    }

    // 6. Insumo UOM Conversions
    final existingConversions = await database.uomConversionDao.findConversionsByInsumoId('c1000000-0000-4000-8000-000000000001');
    if (force || existingConversions.isEmpty) {
      final conversions = <UomConversionEntity>[
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000001', insumoId: 'c1000000-0000-4000-8000-000000000001', unitName: 'kg', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000002', insumoId: 'c1000000-0000-4000-8000-000000000001', unitName: 'lb', factor: 0.453592),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000003', insumoId: 'c1000000-0000-4000-8000-000000000001', unitName: 'g', factor: 0.001),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000004', insumoId: 'c1000000-0000-4000-8000-000000000001', unitName: 'saco', factor: 45.36),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000005', insumoId: 'c1000000-0000-4000-8000-000000000002', unitName: 'L', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000006', insumoId: 'c1000000-0000-4000-8000-000000000002', unitName: 'ml', factor: 0.001),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000007', insumoId: 'c1000000-0000-4000-8000-000000000002', unitName: 'gal', factor: 3.78541),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000008', insumoId: 'c1000000-0000-4000-8000-000000000002', unitName: 'caja', factor: 12.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000009', insumoId: 'c1000000-0000-4000-8000-000000000003', unitName: 'kg', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000010', insumoId: 'c1000000-0000-4000-8000-000000000003', unitName: 'lb', factor: 0.453592),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000011', insumoId: 'c1000000-0000-4000-8000-000000000003', unitName: 'saco', factor: 50.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000012', insumoId: 'c1000000-0000-4000-8000-000000000004', unitName: 'kg', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000013', insumoId: 'c1000000-0000-4000-8000-000000000004', unitName: 'lb', factor: 0.453592),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000014', insumoId: 'c1000000-0000-4000-8000-000000000005', unitName: 'kg', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000015', insumoId: 'c1000000-0000-4000-8000-000000000005', unitName: 'lb', factor: 0.453592),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000016', insumoId: 'c1000000-0000-4000-8000-000000000005', unitName: 'saco', factor: 45.36),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000017', insumoId: 'c1000000-0000-4000-8000-000000000006', unitName: 'kg', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000018', insumoId: 'c1000000-0000-4000-8000-000000000006', unitName: 'lb', factor: 0.453592),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000019', insumoId: 'c1000000-0000-4000-8000-000000000006', unitName: 'saco', factor: 45.36),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000020', insumoId: 'c1000000-0000-4000-8000-000000000007', unitName: 'L', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000021', insumoId: 'c1000000-0000-4000-8000-000000000007', unitName: 'ml', factor: 0.001),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000022', insumoId: 'c1000000-0000-4000-8000-000000000008', unitName: 'UND', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000023', insumoId: 'c1000000-0000-4000-8000-000000000008', unitName: 'paq', factor: 50.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000024', insumoId: 'c1000000-0000-4000-8000-000000000008', unitName: 'caja', factor: 1000.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000025', insumoId: 'c1000000-0000-4000-8000-000000000009', unitName: 'UND', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000026', insumoId: 'c1000000-0000-4000-8000-000000000009', unitName: 'paq', factor: 50.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000027', insumoId: 'c1000000-0000-4000-8000-000000000009', unitName: 'caja', factor: 1000.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000028', insumoId: 'c1000000-0000-4000-8000-000000000010', unitName: 'kg', factor: 1.0),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000029', insumoId: 'c1000000-0000-4000-8000-000000000010', unitName: 'lb', factor: 0.453592),
        UomConversionEntity(id: 'd1000000-0000-4000-8000-000000000030', insumoId: 'c1000000-0000-4000-8000-000000000010', unitName: 'paq', factor: 1.0),
      ];
      await database.uomConversionDao.insertConversions(conversions);
    }

    // 7. Batches (FIFO Stock Lots for Perishables)
    final existingBatches = await database.batchDao.findActiveBatchesByInsumoId('c1000000-0000-4000-8000-000000000002');
    if (force || existingBatches.isEmpty) {
      final batches = <BatchEntity>[
        BatchEntity(
          id: 'e1000000-0000-4000-8000-000000000001',
          insumoId: 'c1000000-0000-4000-8000-000000000002',
          batchNumber: 'LOTE-LEC-2026-08',
          remainingStock: 38.0,
          receivedDate: now.subtract(const Duration(days: 2)).toIso8601String(),
          expirationDate: now.add(const Duration(days: 12)).toIso8601String(),
          cost: 38.0,
          isSynced: true,
        ),
        BatchEntity(
          id: 'e1000000-0000-4000-8000-000000000002',
          insumoId: 'c1000000-0000-4000-8000-000000000004',
          batchNumber: 'LOTE-QUE-2026-08',
          remainingStock: 14.0,
          receivedDate: now.subtract(const Duration(days: 1)).toIso8601String(),
          expirationDate: now.add(const Duration(days: 8)).toIso8601String(),
          cost: 115.0,
          isSynced: true,
        ),
        BatchEntity(
          id: 'e1000000-0000-4000-8000-000000000003',
          insumoId: 'c1000000-0000-4000-8000-000000000007',
          batchNumber: 'LOTE-CRE-2026-08',
          remainingStock: 11.5,
          receivedDate: now.subtract(const Duration(days: 1)).toIso8601String(),
          expirationDate: now.add(const Duration(days: 15)).toIso8601String(),
          cost: 68.0,
          isSynced: true,
        ),
        BatchEntity(
          id: 'e1000000-0000-4000-8000-000000000004',
          insumoId: 'c1000000-0000-4000-8000-000000000010',
          batchNumber: 'LOTE-PIT-2026-08',
          remainingStock: 12.0,
          receivedDate: now.subtract(const Duration(days: 3)).toIso8601String(),
          expirationDate: now.add(const Duration(days: 45)).toIso8601String(),
          cost: 45.0,
          isSynced: true,
        ),
      ];
      for (final b in batches) {
        await database.batchDao.insertBatch(b);
      }
    }

    // 8. Products, Variants & Modifiers
    final existingProducts = await database.productDao.findAllActiveProducts();
    if (force || existingProducts.isEmpty) {
      final products = <ProductEntity>[
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000001', name: 'Café Americano', uom: 'UND', stock: 100.0, averageCost: 12.50, sellPrice: 60.0, sku: 'CAF-AME-01', category: 'Bebidas Calientes', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000002', name: 'Cappuccino Artesanal', uom: 'UND', stock: 100.0, averageCost: 22.00, sellPrice: 85.0, sku: 'CAF-CAP-01', category: 'Bebidas Calientes', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000003', name: 'Desayuno Típico Nica', uom: 'UND', stock: 50.0, averageCost: 42.00, sellPrice: 130.0, sku: 'DES-TIP-01', category: 'Desayunos', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000004', name: 'Quesillo Doble Especial', uom: 'UND', stock: 50.0, averageCost: 31.00, sellPrice: 95.0, sku: 'COM-QUE-01', category: 'Comidas', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000005', name: 'Nacatamal de Cerdo Tradicional', uom: 'UND', stock: 30.0, averageCost: 48.00, sellPrice: 120.0, sku: 'COM-NAC-01', category: 'Comidas', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000006', name: 'Jugo Natural de Pitahaya', uom: 'UND', stock: 60.0, averageCost: 16.00, sellPrice: 55.0, sku: 'BEB-PIT-01', category: 'Bebidas Frías', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000007', name: 'Pastel Tres Leches Artesanal', uom: 'UND', stock: 25.0, averageCost: 28.00, sellPrice: 90.0, sku: 'POS-3LE-01', category: 'Postres', isPrepared: true),
        ProductEntity(id: 'f1000000-0000-4000-8000-000000000008', name: 'Agua Purificada 600ml', uom: 'UND', stock: 80.0, averageCost: 12.00, sellPrice: 30.0, sku: 'BEB-AGU-01', category: 'Bebidas Frías', isPrepared: false),
      ];
      await database.productDao.insertProducts(products);

      final variants = <ProductVariantEntity>[
        ProductVariantEntity(id: 'a2000000-0000-4000-8000-000000000001', productId: 'f1000000-0000-4000-8000-000000000001', name: '12oz Regular', priceAdjustment: 0.0),
        ProductVariantEntity(id: 'a2000000-0000-4000-8000-000000000002', productId: 'f1000000-0000-4000-8000-000000000001', name: '16oz Grande', priceAdjustment: 25.0),
      ];
      await database.productDao.insertVariants(variants);

      final modifiers = <ProductModifierEntity>[
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000001', productId: 'f1000000-0000-4000-8000-000000000001', name: 'Leche de Almendras', extraPrice: 20.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000002', productId: 'f1000000-0000-4000-8000-000000000001', name: 'Extra Shot Espresso', extraPrice: 15.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000003', productId: 'f1000000-0000-4000-8000-000000000002', name: 'Canela en Polvo', extraPrice: 5.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000004', productId: 'f1000000-0000-4000-8000-000000000002', name: 'Sirope de Vainilla', extraPrice: 15.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000005', productId: 'f1000000-0000-4000-8000-000000000003', name: 'Queso Frito Extra', extraPrice: 25.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000006', productId: 'f1000000-0000-4000-8000-000000000003', name: 'Huevo Extra al Gusto', extraPrice: 15.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000007', productId: 'f1000000-0000-4000-8000-000000000004', name: 'Con Chile Cabro', extraPrice: 0.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000008', productId: 'f1000000-0000-4000-8000-000000000004', name: 'Extra Crema Chontaleña', extraPrice: 15.0),
        ProductModifierEntity(id: 'b2000000-0000-4000-8000-000000000009', productId: 'f1000000-0000-4000-8000-000000000005', name: 'Pan Simple Extra', extraPrice: 10.0),
      ];
      await database.productDao.insertModifiers(modifiers);
    }

    // 9. Recipes & Version Documents
    final existingRecipes = await database.recipeDao.findRecipeByProductId('f1000000-0000-4000-8000-000000000001');
    if (force || existingRecipes.isEmpty) {
      final recipes = <RecipeEntity>[
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000001', productId: 'f1000000-0000-4000-8000-000000000001', ingredientId: 'c1000000-0000-4000-8000-000000000001', ingredientType: 'INSUMO', quantity: 0.018),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000002', productId: 'f1000000-0000-4000-8000-000000000001', ingredientId: 'c1000000-0000-4000-8000-000000000008', ingredientType: 'INSUMO', quantity: 1.0),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000003', productId: 'f1000000-0000-4000-8000-000000000002', ingredientId: 'c1000000-0000-4000-8000-000000000001', ingredientType: 'INSUMO', quantity: 0.018),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000004', productId: 'f1000000-0000-4000-8000-000000000002', ingredientId: 'c1000000-0000-4000-8000-000000000002', ingredientType: 'INSUMO', quantity: 0.20),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000005', productId: 'f1000000-0000-4000-8000-000000000002', ingredientId: 'c1000000-0000-4000-8000-000000000008', ingredientType: 'INSUMO', quantity: 1.0),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000006', productId: 'f1000000-0000-4000-8000-000000000003', ingredientId: 'c1000000-0000-4000-8000-000000000005', ingredientType: 'INSUMO', quantity: 0.15),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000007', productId: 'f1000000-0000-4000-8000-000000000003', ingredientId: 'c1000000-0000-4000-8000-000000000006', ingredientType: 'INSUMO', quantity: 0.10),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000008', productId: 'f1000000-0000-4000-8000-000000000003', ingredientId: 'c1000000-0000-4000-8000-000000000004', ingredientType: 'INSUMO', quantity: 0.08),
        RecipeEntity(id: 'c2000000-0000-4000-8000-000000000009', productId: 'f1000000-0000-4000-8000-000000000003', ingredientId: 'c1000000-0000-4000-8000-000000000007', ingredientType: 'INSUMO', quantity: 0.05),
      ];
      await database.recipeDao.insertRecipes(recipes);

      final recipeDocs = <RecipeVersionDocumentEntity>[
        RecipeVersionDocumentEntity(
          id: 'd2000000-0000-4000-8000-000000000001',
          productId: 'f1000000-0000-4000-8000-000000000001',
          productName: 'Café Americano',
          versionNumber: 1,
          yieldQuantity: 1.0,
          technicalShrinkPct: 2.0,
          createdAt: now.toIso8601String(),
          publishedAt: now.toIso8601String(),
          versionNote: 'Receta estándar 12oz con grano Matagalpa',
          componentsJson: jsonEncode([
            {'ingredient_id': 'c1000000-0000-4000-8000-000000000001', 'ingredient_name': 'Café en Grano Matagalpa', 'ingredient_type': 'INSUMO', 'gross_quantity': 0.018, 'net_quantity': 0.0176, 'technical_shrink_pct': 2.0, 'unit_cost_nio': 180.0, 'component_uom': 'kg'},
            {'ingredient_id': 'c1000000-0000-4000-8000-000000000008', 'ingredient_name': 'Vaso Térmico 12oz', 'ingredient_type': 'INSUMO', 'gross_quantity': 1.0, 'net_quantity': 1.0, 'technical_shrink_pct': 0.0, 'unit_cost_nio': 3.50, 'component_uom': 'UND'},
          ]),
          isSynced: true,
        ),
        RecipeVersionDocumentEntity(
          id: 'd2000000-0000-4000-8000-000000000002',
          productId: 'f1000000-0000-4000-8000-000000000002',
          productName: 'Cappuccino Artesanal',
          versionNumber: 1,
          yieldQuantity: 1.0,
          technicalShrinkPct: 3.0,
          createdAt: now.toIso8601String(),
          publishedAt: now.toIso8601String(),
          versionNote: 'Doble shot y leche texturizada',
          componentsJson: jsonEncode([
            {'ingredient_id': 'c1000000-0000-4000-8000-000000000001', 'ingredient_name': 'Café en Grano Matagalpa', 'ingredient_type': 'INSUMO', 'gross_quantity': 0.018, 'net_quantity': 0.0175, 'technical_shrink_pct': 3.0, 'unit_cost_nio': 180.0, 'component_uom': 'kg'},
            {'ingredient_id': 'c1000000-0000-4000-8000-000000000002', 'ingredient_name': 'Leche Entera La Perfecta', 'ingredient_type': 'INSUMO', 'gross_quantity': 0.20, 'net_quantity': 0.194, 'technical_shrink_pct': 3.0, 'unit_cost_nio': 38.00, 'component_uom': 'L'},
            {'ingredient_id': 'c1000000-0000-4000-8000-000000000008', 'ingredient_name': 'Vaso Térmico 12oz', 'ingredient_type': 'INSUMO', 'gross_quantity': 1.0, 'net_quantity': 1.0, 'technical_shrink_pct': 0.0, 'unit_cost_nio': 3.50, 'component_uom': 'UND'},
          ]),
          isSynced: true,
        ),
      ];
      for (final doc in recipeDocs) {
        await database.recipeVersionDocumentDao.upsertDocument(doc);
      }
    }

    // Auto-migrate any existing legacy recipe documents in SQLite for demo products
    for (final pid in ['f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000004']) {
      final docs = await database.recipeVersionDocumentDao.findByProductId(pid);
      for (final doc in docs) {
        if (doc.componentsJson.contains('raw_material')) {
          final updatedJson = doc.componentsJson.replaceAll('raw_material', 'INSUMO');
          await database.recipeVersionDocumentDao.upsertDocument(
            RecipeVersionDocumentEntity(
              id: doc.id,
              productId: doc.productId,
              productName: doc.productName,
              versionNumber: doc.versionNumber,
              yieldQuantity: doc.yieldQuantity,
              technicalShrinkPct: doc.technicalShrinkPct,
              createdAt: doc.createdAt,
              publishedAt: doc.publishedAt,
              versionNote: doc.versionNote,
              componentsJson: updatedJson,
              isSynced: doc.isSynced,
            ),
          );
        }
      }
    }

    // 8. Areas & Tables
    final existingAreas = await database.restaurantAreaDao.getAllAreas();
    if (force || existingAreas.isEmpty) {
      final areas = <RestaurantAreaEntity>[
        RestaurantAreaEntity(id: 'e2000000-0000-4000-8000-000000000001', name: 'Terraza Food Park', displayOrder: 1, isActive: true),
        RestaurantAreaEntity(id: 'e2000000-0000-4000-8000-000000000002', name: 'Salón Climatizado', displayOrder: 2, isActive: true),
        RestaurantAreaEntity(id: 'e2000000-0000-4000-8000-000000000003', name: 'Barra Barista', displayOrder: 3, isActive: true),
      ];
      await database.restaurantAreaDao.insertAreas(areas);

      final tables = <RestaurantTableEntity>[
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000001', areaId: 'e2000000-0000-4000-8000-000000000001', tableNumber: 'T-01', capacity: 4, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000002', areaId: 'e2000000-0000-4000-8000-000000000001', tableNumber: 'T-02', capacity: 4, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000003', areaId: 'e2000000-0000-4000-8000-000000000001', tableNumber: 'T-03', capacity: 4, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000004', areaId: 'e2000000-0000-4000-8000-000000000001', tableNumber: 'T-04', capacity: 6, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000005', areaId: 'e2000000-0000-4000-8000-000000000002', tableNumber: 'M-01', capacity: 4, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000006', areaId: 'e2000000-0000-4000-8000-000000000002', tableNumber: 'M-02', capacity: 4, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000007', areaId: 'e2000000-0000-4000-8000-000000000002', tableNumber: 'M-03', capacity: 2, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000008', areaId: 'e2000000-0000-4000-8000-000000000002', tableNumber: 'M-04', capacity: 6, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000009', areaId: 'e2000000-0000-4000-8000-000000000003', tableNumber: 'B-01', capacity: 2, status: 'DISPONIBLE'),
        RestaurantTableEntity(id: 'f2000000-0000-4000-8000-000000000010', areaId: 'e2000000-0000-4000-8000-000000000003', tableNumber: 'B-02', capacity: 2, status: 'DISPONIBLE'),
      ];
      await database.restaurantTableDao.insertTables(tables);
    }

    // 9. Promotions
    final existingPromotions = await database.promotionDao.getActivePromotions();
    if (force || existingPromotions.isEmpty) {
      final promotions = <PromotionEntity>[
        PromotionEntity(
          id: 'a3000000-0000-4000-8000-000000000001',
          name: '2x1 en Café Americano',
          type: 'twoForOne',
          targetProductId: 'f1000000-0000-4000-8000-000000000001',
          buyQuantity: 1,
          getQuantity: 1,
          discountValue: 0.0,
          isActive: true,
        ),
        PromotionEntity(
          id: 'a3000000-0000-4000-8000-000000000002',
          name: '10% Descuento en Desayuno',
          type: 'percentageDiscount',
          targetProductId: 'f1000000-0000-4000-8000-000000000003',
          buyQuantity: 1,
          getQuantity: 1,
          discountValue: 10.0,
          isActive: true,
        ),
      ];
      for (final promo in promotions) {
        await database.promotionDao.savePromotion(promo);
      }
    }

    // 10. Kardex Movements
    final existingMovementCount =
        (await database.movementDao.countMovements()) ?? 0;
    if (force || existingMovementCount == 0) {
      final movements = <MovementEntity>[
        MovementEntity(
          id: 'b3000000-0000-4000-8000-000000000001',
          insumoId: 'c1000000-0000-4000-8000-000000000001',
          type: 'PURCHASE_RECEIPT',
          quantity: 25.0,
          previousStock: 0.0,
          newStock: 25.0,
          unitCostNio: 180.0,
          timestamp: now.subtract(const Duration(days: 2)).toIso8601String(),
          reason: 'Compra factura #F-1029 Café Las Flores',
          userId: 'admin-1',
        ),
        MovementEntity(
          id: 'b3000000-0000-4000-8000-000000000002',
          insumoId: 'c1000000-0000-4000-8000-000000000002',
          type: 'PURCHASE_RECEIPT',
          quantity: 40.0,
          previousStock: 0.0,
          newStock: 40.0,
          unitCostNio: 38.0,
          timestamp: now.subtract(const Duration(days: 2)).toIso8601String(),
          reason: 'Compra factura #L-8821 La Perfecta',
          userId: 'admin-1',
        ),
        MovementEntity(
          id: 'b3000000-0000-4000-8000-000000000003',
          insumoId: 'c1000000-0000-4000-8000-000000000001',
          type: 'SALE_DEDUCTION',
          quantity: -0.50,
          previousStock: 25.0,
          newStock: 24.5,
          unitCostNio: 180.0,
          timestamp: now.subtract(const Duration(hours: 4)).toIso8601String(),
          reason: 'Deducción automática por ventas del turno',
          userId: 'cajero-1',
        ),
        MovementEntity(
          id: 'b3000000-0000-4000-8000-000000000004',
          insumoId: 'c1000000-0000-4000-8000-000000000002',
          type: 'SALE_DEDUCTION',
          quantity: -2.0,
          previousStock: 40.0,
          newStock: 38.0,
          unitCostNio: 38.0,
          timestamp: now.subtract(const Duration(hours: 4)).toIso8601String(),
          reason: 'Deducción automática por ventas del turno',
          userId: 'cajero-1',
        ),
      ];
      for (final mov in movements) {
        await database.movementDao.insertMovement(mov);
        await database.movementSyncStateDao.upsertSyncState(
          MovementSyncStateEntity(
            movementId: mov.id,
            syncStatus: 'synced',
            syncedAt: now.toIso8601String(),
          ),
        );
      }
    }

    // 11. Sales Invoices & Payments (History & DGI Report)
    // Disabled dummy seed invoices to avoid collision with real DGI sequences (001-001-01-00000001)
    final existingInvoices = await database.invoiceDao.getAllInvoices();
    if (false && (force || existingInvoices.isEmpty)) {
      final invoices = <InvoiceEntity>[
        InvoiceEntity(
          id: 'c3000000-0000-4000-8000-000000000001',
          number: '001-001-01-00000001',
          createdAt: now.subtract(const Duration(hours: 3)).millisecondsSinceEpoch,
          userId: 'cajero-1',
          subtotal: 150.0,
          totalTax: 22.5,
          total: 172.50,
          isCanceled: false,
          syncStatus: 'synced',
          paymentStatus: 'PAID',
          type: 'regular',
          terminalId: 'term-main',
          sourceSequence: 1,
        ),
        InvoiceEntity(
          id: 'c3000000-0000-4000-8000-000000000002',
          number: '001-001-01-00000002',
          createdAt: now.subtract(const Duration(hours: 2)).millisecondsSinceEpoch,
          userId: 'cajero-1',
          subtotal: 300.0,
          totalTax: 45.0,
          total: 345.00,
          isCanceled: false,
          syncStatus: 'synced',
          paymentStatus: 'PAID',
          type: 'regular',
          terminalId: 'term-main',
          sourceSequence: 2,
        ),
      ];

      for (final inv in invoices) {
        await database.invoiceDao.insertInvoice(inv);
      }

      final invoiceItems = <InvoiceItemEntity>[
        InvoiceItemEntity(
          id: const Uuid().v4(),
          invoiceId: 'c3000000-0000-4000-8000-000000000001',
          productId: 'f1000000-0000-4000-8000-000000000001',
          productName: 'Café Americano',
          quantity: 1.0,
          unitPrice: 60.0,
          originalTaxRate: 0.0,
          appliedTaxRate: 0.0,
          taxAmount: 0.0,
          total: 60.0,
        ),
        InvoiceItemEntity(
          id: const Uuid().v4(),
          invoiceId: 'c3000000-0000-4000-8000-000000000001',
          productId: 'f1000000-0000-4000-8000-000000000007',
          productName: 'Pastel Tres Leches Artesanal',
          quantity: 1.0,
          unitPrice: 90.0,
          originalTaxRate: 0.0,
          appliedTaxRate: 0.0,
          taxAmount: 0.0,
          total: 90.0,
        ),
        InvoiceItemEntity(
          id: const Uuid().v4(),
          invoiceId: 'c3000000-0000-4000-8000-000000000002',
          productId: 'f1000000-0000-4000-8000-000000000002',
          productName: 'Cappuccino Artesanal',
          quantity: 2.0,
          unitPrice: 85.0,
          originalTaxRate: 0.0,
          appliedTaxRate: 0.0,
          taxAmount: 0.0,
          total: 170.0,
        ),
        InvoiceItemEntity(
          id: const Uuid().v4(),
          invoiceId: 'c3000000-0000-4000-8000-000000000002',
          productId: 'f1000000-0000-4000-8000-000000000003',
          productName: 'Desayuno Típico Nica',
          quantity: 1.0,
          unitPrice: 130.0,
          originalTaxRate: 0.0,
          appliedTaxRate: 0.0,
          taxAmount: 0.0,
          total: 130.0,
        ),
      ];
      await database.invoiceItemDao.insertItems(invoiceItems);

      final payments = <PaymentEntity>[
        PaymentEntity(
          id: 'd3000000-0000-4000-8000-000000000001',
          invoiceId: 'c3000000-0000-4000-8000-000000000001',
          method: 'cash',
          amount: 172.50,
          currency: 'NIO',
          exchangeRate: 1.0,
          amountNio: 172.50,
          changeGiven: 27.50,
          changeCurrency: 'NIO',
        ),
        PaymentEntity(
          id: 'd3000000-0000-4000-8000-000000000002',
          invoiceId: 'c3000000-0000-4000-8000-000000000002',
          method: 'card',
          amount: 345.00,
          currency: 'NIO',
          exchangeRate: 1.0,
          amountNio: 345.00,
          bankPos: 'BAC',
          cardBrand: 'VISA',
          voucherCode: '184920',
          reconciliationStatus: 'CONCILIADO',
        ),
      ];
      await database.paymentDao.insertPayments(payments);
    }

    // 12. Audit Logs with Hash Chain
    final existingLogs = await database.auditDao.findAllLogs();
    if (force || existingLogs.isEmpty) {
      final auditEntries = [
        {'action': 'SISTEMA_INICIADO', 'userId': 'admin-1', 'meta': 'Sistema inicializado con base de datos local SQLite.'},
        {'action': 'USUARIO_AUTENTICADO', 'userId': 'cajero-1', 'meta': 'Inicio de sesión exitoso mediante PIN pad.'},
        {'action': 'APERTURA_CAJA', 'userId': 'cajero-1', 'meta': 'Apertura de turno con fondo inicial C\$ 600.00'},
        {'action': 'VENTA_COMPLETADA', 'userId': 'cajero-1', 'meta': 'Factura 001-001-01-00000001 emitida por C\$ 172.50'},
        {'action': 'VENTA_COMPLETADA', 'userId': 'cajero-1', 'meta': 'Factura 001-001-01-00000002 emitida por C\$ 345.00'},
      ];

      String prevHash = 'GENESIS_HASH_00000000000000000000000000000000';
      for (var i = 0; i < auditEntries.length; i++) {
        final entry = auditEntries[i];
        final seq = i + 1;
        final ts = now.subtract(Duration(minutes: (auditEntries.length - i) * 15)).toIso8601String();
        final content = '$seq|$prevHash|${entry['action']}|${entry['userId']}|$ts';
        final entryHash = sha256.convert(utf8.encode(content)).toString();

        await database.auditDao.insertLog(
          AuditLogEntity(
            userId: entry['userId']!,
            action: entry['action']!,
            timestamp: ts,
            deviceId: 'term-main',
            metadata: entry['meta'],
            sequenceNo: seq,
            prevHash: prevHash,
            entryHash: entryHash,
            remoteRefUuid: const Uuid().v4(),
            isSynced: true,
          ),
        );
        prevHash = entryHash;
      }
    }
  }
}
