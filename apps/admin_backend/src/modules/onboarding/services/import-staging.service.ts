import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  runInTenantTransaction,
  resolveTenantContextId,
} from '../../../core/database/tenant-transaction';
import {
  ImportStaging,
  ImportStagingStatus,
} from '../entities/import-staging.entity';
import { Product } from '../../inventory/entities/product.entity';
import {
  ProductImportSession,
  ProductImportSessionStatus,
} from '../entities/product-import-session.entity';
import {
  LegacyMigrationDecision,
  LegacyOnboardingMigrationReceipt,
} from '../entities/legacy-migration-receipt.entity';
import { CanonicalCsvParserService } from './canonical-csv-parser.service';
import {
  CommitImportDto,
  CommitMode,
  CommitSummaryResponse,
  DuplicatePreviewItem,
  DuplicateResolution,
  ImportPreviewResponse,
  ImportRowDto,
  MigrationDuplicateItem,
  MigrationExecutionType,
  MigrationQualityItem,
  MigrationReportDto,
  MigrationRowErrorItem,
  RowErrorDiagnostic,
  UploadBatchDto,
  UploadRawCsvDto,
  UploadSummaryResponse,
} from '../dto/import-staging.dto';
import {
  OnboardingSessionService,
  OnboardingStartSource,
} from './onboarding-session.service';
import { OnboardingStateReconciler } from './onboarding-state.reconciler';

const CHUNK_SIZE = 100;

interface ValidationResult {
  status: ImportStagingStatus;
  errorMessage: string | null;
  parsedNombre: string | null;
  parsedSku: string | null;
  parsedPrecioVenta: number | null;
  parsedCostoInsumo: number | null;
  parsedCategoria: string | null;
  parsedPorcentajeIva: number | null;
  parsedUom: string | null;
  parsedStockInicial: number | null;
}

@Injectable()
export class ImportStagingService {
  private readonly canonicalParser: CanonicalCsvParserService;

  constructor(
    @InjectRepository(ImportStaging)
    private readonly stagingRepo: Repository<ImportStaging>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly dataSource: DataSource,
    @Optional()
    @InjectRepository(ProductImportSession)
    private readonly sessionRepo?: Repository<ProductImportSession>,
    @Optional()
    @InjectRepository(LegacyOnboardingMigrationReceipt)
    private readonly receiptRepo?: Repository<LegacyOnboardingMigrationReceipt>,
    @Optional()
    canonicalParser?: CanonicalCsvParserService,
    @Optional()
    @Inject(forwardRef(() => OnboardingSessionService))
    private readonly onboardingSessionService?: OnboardingSessionService,
    @Optional()
    @Inject(forwardRef(() => OnboardingStateReconciler))
    private readonly onboardingStateReconciler?: OnboardingStateReconciler,
  ) {
    this.canonicalParser = canonicalParser || new CanonicalCsvParserService();
  }

  private cleanAndParseNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    if (typeof value === 'number') {
      return isNaN(value) ? null : value;
    }
    if (typeof value !== 'string') {
      return null;
    }

    const cleaned = value
      .replace(/C\$/gi, '')
      .replace(/\$/g, '')
      .replace(/NIO/gi, '')
      .replace(/%/g, '')
      .replace(/,/g, '')
      .trim();

    if (!cleaned) return null;

    const parsed = Number(cleaned);
    return isNaN(parsed) ? null : parsed;
  }

  private validateRow(row: ImportRowDto): ValidationResult {
    const rawNombre =
      typeof row.nombre === 'string'
        ? row.nombre.trim()
        : String(row.nombre ?? '').trim();
    if (!rawNombre) {
      return {
        status: ImportStagingStatus.ERROR,
        errorMessage: 'El nombre del producto es obligatorio',
        parsedNombre: null,
        parsedSku: null,
        parsedPrecioVenta: null,
        parsedCostoInsumo: null,
        parsedCategoria: null,
        parsedPorcentajeIva: null,
        parsedUom: null,
        parsedStockInicial: null,
      };
    }

    const parsedPrecio = this.cleanAndParseNumber(row.precioVenta);
    if (parsedPrecio === null) {
      return {
        status: ImportStagingStatus.ERROR,
        errorMessage: `El precio de venta '${String(row.precioVenta)}' no es numérico`,
        parsedNombre: null,
        parsedSku: null,
        parsedPrecioVenta: null,
        parsedCostoInsumo: null,
        parsedCategoria: null,
        parsedPorcentajeIva: null,
        parsedUom: null,
        parsedStockInicial: null,
      };
    }
    if (parsedPrecio < 0) {
      return {
        status: ImportStagingStatus.ERROR,
        errorMessage: 'El precio de venta no puede ser negativo',
        parsedNombre: null,
        parsedSku: null,
        parsedPrecioVenta: null,
        parsedCostoInsumo: null,
        parsedCategoria: null,
        parsedPorcentajeIva: null,
        parsedUom: null,
        parsedStockInicial: null,
      };
    }

    let parsedCosto = 0;
    if (
      row.costoInsumo !== undefined &&
      row.costoInsumo !== null &&
      row.costoInsumo !== ''
    ) {
      const parsed = this.cleanAndParseNumber(row.costoInsumo);
      if (parsed === null) {
        return {
          status: ImportStagingStatus.ERROR,
          errorMessage: `El costo inicial '${String(row.costoInsumo)}' no es numérico`,
          parsedNombre: null,
          parsedSku: null,
          parsedPrecioVenta: null,
          parsedCostoInsumo: null,
          parsedCategoria: null,
          parsedPorcentajeIva: null,
          parsedUom: null,
          parsedStockInicial: null,
        };
      }
      if (parsed < 0) {
        return {
          status: ImportStagingStatus.ERROR,
          errorMessage: 'El costo inicial no puede ser negativo',
          parsedNombre: null,
          parsedSku: null,
          parsedPrecioVenta: null,
          parsedCostoInsumo: null,
          parsedCategoria: null,
          parsedPorcentajeIva: null,
          parsedUom: null,
          parsedStockInicial: null,
        };
      }
      parsedCosto = parsed;
    }

    let parsedStock = 0;
    if (
      row.stockInicial !== undefined &&
      row.stockInicial !== null &&
      row.stockInicial !== ''
    ) {
      const parsed = this.cleanAndParseNumber(row.stockInicial);
      if (parsed === null) {
        return {
          status: ImportStagingStatus.ERROR,
          errorMessage: `El stock inicial '${String(row.stockInicial)}' no es numérico`,
          parsedNombre: null,
          parsedSku: null,
          parsedPrecioVenta: null,
          parsedCostoInsumo: null,
          parsedCategoria: null,
          parsedPorcentajeIva: null,
          parsedUom: null,
          parsedStockInicial: null,
        };
      }
      if (parsed < 0) {
        return {
          status: ImportStagingStatus.ERROR,
          errorMessage: 'El stock inicial no puede ser negativo',
          parsedNombre: null,
          parsedSku: null,
          parsedPrecioVenta: null,
          parsedCostoInsumo: null,
          parsedCategoria: null,
          parsedPorcentajeIva: null,
          parsedUom: null,
          parsedStockInicial: null,
        };
      }
      parsedStock = parsed;
    }

    let parsedIva = 0;
    if (
      row.porcentajeIva !== undefined &&
      row.porcentajeIva !== null &&
      row.porcentajeIva !== ''
    ) {
      const parsed = this.cleanAndParseNumber(row.porcentajeIva);
      if (parsed !== null && parsed >= 0 && parsed <= 100) {
        parsedIva = parsed;
      }
    }

    const parsedSku = row.sku ? String(row.sku).trim() || null : null;
    const parsedCategoria = row.categoria
      ? String(row.categoria).trim() || 'General'
      : 'General';
    const parsedUom = row.uom ? String(row.uom).trim() || 'UN' : 'UN';

    return {
      status: ImportStagingStatus.VALIDO,
      errorMessage: null,
      parsedNombre: rawNombre,
      parsedSku,
      parsedPrecioVenta: parsedPrecio,
      parsedCostoInsumo: parsedCosto,
      parsedCategoria,
      parsedPorcentajeIva: parsedIva,
      parsedUom,
      parsedStockInicial: parsedStock,
    };
  }

  /**
   * Upload and stage raw CSV content (file upload or textarea fallback).
   */
  async uploadRawCsv(
    tenantId: string,
    dto: UploadRawCsvDto,
  ): Promise<UploadSummaryResponse> {
    // Fail closed on a blank tenant before any SQL: the same
    // TenantContextRequiredError contract as the other bound onboarding
    // paths (T2.S2a/S2b/S4a/S4b).
    const trimmedTenant = resolveTenantContextId(tenantId);

    const parsedResult = this.canonicalParser.parseRawCsv(dto.csvContent);
    if (parsedResult.totalRows === 0) {
      throw new BadRequestException(
        'El archivo CSV debe contener al menos una fila para procesar',
      );
    }

    const sessionToken = dto.sessionToken || randomUUID();
    const errors: RowErrorDiagnostic[] = [];

    // ONE tenant-bound transaction: `app.tenant_id` is bound before the first
    // protected access, and every protected-table read/write (staging rows,
    // import session, and the RLS-debt `products` read for duplicate
    // detection) is resolved from the transaction manager, so no write ever
    // mixes pooled and transactional connections. The pooled constructor
    // repositories stay part of the DI surface (S4a precedent) but are never
    // used for protected data.
    await runInTenantTransaction(
      this.dataSource,
      trimmedTenant,
      async (manager: EntityManager) => {
        // Check existing products for duplicate detection
        const existingProducts =
          (await manager.find(Product, {
            where: { tenant_id: trimmedTenant },
          })) || [];

        const stagedEntities: ImportStaging[] = [];

        for (const row of parsedResult.rows) {
          const entity = new ImportStaging();
          entity.tenant_id = trimmedTenant;
          entity.token_sesion_importacion = sessionToken;
          entity.row_ordinal = row.rowOrdinal;
          entity.raw_nombre =
            row.rawValues['nombre'] ||
            row.rawValues['producto'] ||
            row.normalizedValues.nombre;
          entity.raw_sku = row.normalizedValues.sku;
          entity.raw_precio_venta = String(row.normalizedValues.precioVenta);
          entity.raw_costo_insumo = null;
          entity.raw_categoria = row.normalizedValues.categoria;
          entity.raw_porcentaje_iva = String(
            row.normalizedValues.porcentajeIva,
          );
          entity.raw_uom = row.normalizedValues.uom;
          entity.raw_stock_inicial = null;

          entity.parsed_nombre = row.normalizedValues.nombre;
          entity.parsed_sku = row.normalizedValues.sku;
          entity.parsed_precio_venta = row.normalizedValues.precioVenta;
          entity.parsed_costo_insumo = 0;
          entity.parsed_categoria = row.normalizedValues.categoria;
          entity.parsed_porcentaje_iva = row.normalizedValues.porcentajeIva;
          entity.parsed_uom = row.normalizedValues.uom;
          entity.parsed_stock_inicial = 0;

          entity.unsupported_fields =
            row.unsupportedFieldsDetected.length > 0
              ? row.unsupportedFieldsDetected
              : null;
          entity.unknown_columns =
            row.unknownColumns.length > 0 ? row.unknownColumns : null;

          if (!row.isValid) {
            entity.estado_fila = ImportStagingStatus.ERROR;
            entity.mensaje_error_detalle = row.errors.join('; ');
            errors.push({
              rowNumber: row.rowOrdinal,
              rawNombre: entity.raw_nombre || undefined,
              rawSku: entity.raw_sku || undefined,
              reason: entity.mensaje_error_detalle,
            });
          } else {
            entity.estado_fila = ImportStagingStatus.VALIDO;
            entity.mensaje_error_detalle = null;

            // Duplicate preview matching
            const matchingProduct = existingProducts.find(
              (p) =>
                p.name.trim().toLowerCase() ===
                row.normalizedValues.nombre.toLowerCase(),
            );

            if (matchingProduct) {
              entity.matched_by = 'NORMALIZED_NAME';
              entity.target_product_id = matchingProduct.id;

              const fieldsToChange: string[] = [];
              if (
                Number(matchingProduct.sellPrice) !==
                row.normalizedValues.precioVenta
              ) {
                fieldsToChange.push('sellPrice');
              }
              if (matchingProduct.uom !== row.normalizedValues.uom) {
                fieldsToChange.push('uom');
              }
              entity.fields_to_change = fieldsToChange;
            }
          }

          stagedEntities.push(entity);
        }

        // Save in chunks
        for (let i = 0; i < stagedEntities.length; i += CHUNK_SIZE) {
          const chunk = stagedEntities.slice(i, i + CHUNK_SIZE);
          await manager.save(ImportStaging, chunk);
        }

        if (this.sessionRepo) {
          const session = manager.create(ProductImportSession, {
            id: sessionToken,
            tenant_id: trimmedTenant,
            onboarding_session_id: dto.onboardingSessionId || null,
            status:
              parsedResult.validRows > 0
                ? ProductImportSessionStatus.READY
                : ProductImportSessionStatus.FAILED,
            parser_contract_version: parsedResult.contractVersion,
            source_hash: parsedResult.sourceHash,
            file_name: dto.fileName || null,
            total_rows: parsedResult.totalRows,
            valid_rows: parsedResult.validRows,
            error_rows: parsedResult.errorRows,
          });
          await manager.save(ProductImportSession, session);
        }
      },
    );

    return {
      sessionToken,
      totalRows: parsedResult.totalRows,
      validRows: parsedResult.validRows,
      errorRows: parsedResult.errorRows,
      errors,
    };
  }

  /**
   * Returns preview with duplicate matching, target product details, and field diffs.
   */
  async getPreview(
    tenantId: string,
    sessionToken: string,
  ): Promise<ImportPreviewResponse> {
    // Fail closed on a blank tenant before any SQL: the same
    // TenantContextRequiredError contract as the other bound onboarding
    // paths (T2.S2a/S2b/S4a/S4b).
    const trimmedTenant = resolveTenantContextId(tenantId);

    // ONE tenant-bound read transaction: staging rows, the import session and
    // the duplicate target products all resolve from the transaction manager,
    // so the whole preview shares one consistent, RLS-authorized snapshot.
    return runInTenantTransaction(
      this.dataSource,
      trimmedTenant,
      async (manager: EntityManager) => {
        const stagedRows = await manager.find(ImportStaging, {
          where: {
            tenant_id: trimmedTenant,
            token_sesion_importacion: sessionToken,
          },
          order: { row_ordinal: 'ASC' },
        });

        if (!stagedRows || stagedRows.length === 0) {
          throw new NotFoundException(
            `No se encontraron filas en staging para la sesión ${sessionToken}`,
          );
        }

        let session: ProductImportSession | null = null;
        if (this.sessionRepo) {
          session = await manager.findOne(ProductImportSession, {
            where: { tenant_id: trimmedTenant, id: sessionToken },
          });
        }

        const duplicateRows = stagedRows.filter((r) => r.matched_by !== null);
        const duplicates: DuplicatePreviewItem[] = [];

        const unsupportedHeadersSet = new Set<string>();
        const unknownHeadersSet = new Set<string>();

        for (const r of stagedRows) {
          if (r.unsupported_fields) {
            r.unsupported_fields.forEach((f) => unsupportedHeadersSet.add(f));
          }
          if (r.unknown_columns) {
            r.unknown_columns.forEach((c) => unknownHeadersSet.add(c));
          }
        }

        for (const r of duplicateRows) {
          let currentPrice = 0;
          let currentUom = 'UN';
          let targetProductName = r.parsed_nombre || '';

          if (r.target_product_id) {
            const prod = await manager.findOne(Product, {
              where: { tenant_id: trimmedTenant, id: r.target_product_id },
            });
            if (prod) {
              currentPrice = Number(prod.sellPrice) || 0;
              currentUom = prod.uom || 'UN';
              targetProductName = prod.name;
            }
          }

          duplicates.push({
            rowOrdinal: r.row_ordinal,
            productName: r.parsed_nombre || '',
            sku: r.parsed_sku,
            matchedBy:
              (r.matched_by as 'NORMALIZED_NAME' | 'SKU') || 'NORMALIZED_NAME',
            targetProductId: r.target_product_id || '',
            targetProductName,
            currentPrice,
            newPrice: Number(r.parsed_precio_venta) || 0,
            currentUom,
            newUom: r.parsed_uom || 'UN',
            fieldsToChange: r.fields_to_change || [],
            isConflict: !!r.conflict_reason,
            conflictReason: r.conflict_reason || null,
          });
        }

        const validRows = stagedRows.filter(
          (r) => r.estado_fila === ImportStagingStatus.VALIDO,
        ).length;
        const errorRows = stagedRows.filter(
          (r) => r.estado_fila === ImportStagingStatus.ERROR,
        ).length;
        const conflictsCount = duplicates.filter((d) => d.isConflict).length;

        return {
          sessionToken,
          status: session?.status || 'READY',
          parserContractVersion: session?.parser_contract_version || 'v1.0',
          sourceHash: session?.source_hash || '',
          totalRows: stagedRows.length,
          validRows,
          errorRows,
          duplicatesCount: duplicates.length,
          conflictsCount,
          duplicates,
          unsupportedColumns: Array.from(unsupportedHeadersSet),
          unknownColumns: Array.from(unknownHeadersSet),
        };
      },
    );
  }

  async uploadBatch(
    tenantId: string,
    dto: UploadBatchDto,
  ): Promise<UploadSummaryResponse> {
    // Fail closed on a blank tenant before any SQL: the same
    // TenantContextRequiredError contract as the other bound onboarding
    // paths (T2.S2a/S2b/S4a/S4b).
    const trimmedTenant = resolveTenantContextId(tenantId);

    if (!dto.rows || !Array.isArray(dto.rows) || dto.rows.length === 0) {
      throw new BadRequestException(
        'El lote debe contener al menos una fila para procesar',
      );
    }

    const sessionToken = dto.sessionToken || randomUUID();
    const errors: RowErrorDiagnostic[] = [];
    let validCount = 0;
    let errorCount = 0;

    // ONE tenant-bound transaction: `app.tenant_id` is bound before the first
    // protected access, and every protected-table read/write (staging rows,
    // import session, and the RLS-debt `products` read for duplicate
    // detection) is resolved from the transaction manager, so no write ever
    // mixes pooled and transactional connections.
    await runInTenantTransaction(
      this.dataSource,
      trimmedTenant,
      async (manager: EntityManager) => {
        const existingProducts =
          (await manager.find(Product, {
            where: { tenant_id: trimmedTenant },
          })) || [];

        const stagedEntities: ImportStaging[] = [];

        for (let index = 0; index < dto.rows.length; index++) {
          const row = dto.rows[index];
          const validation = this.validateRow(row);

          if (validation.status === ImportStagingStatus.VALIDO) {
            validCount++;
          } else {
            errorCount++;
            errors.push({
              rowNumber: index + 1,
              rawNombre: row.nombre,
              rawSku: row.sku,
              reason: validation.errorMessage || 'Error desconocido de formato',
            });
          }

          const entity = new ImportStaging();
          entity.tenant_id = trimmedTenant;
          entity.token_sesion_importacion = sessionToken;
          entity.row_ordinal = index + 1;
          entity.raw_nombre =
            row.nombre !== undefined ? String(row.nombre) : null;
          entity.raw_sku = row.sku !== undefined ? String(row.sku) : null;
          entity.raw_precio_venta =
            row.precioVenta !== undefined ? String(row.precioVenta) : null;
          entity.raw_costo_insumo =
            row.costoInsumo !== undefined ? String(row.costoInsumo) : null;
          entity.raw_categoria =
            row.categoria !== undefined ? String(row.categoria) : null;
          entity.raw_porcentaje_iva =
            row.porcentajeIva !== undefined ? String(row.porcentajeIva) : null;
          entity.raw_uom = row.uom !== undefined ? String(row.uom) : null;
          entity.raw_stock_inicial =
            row.stockInicial !== undefined ? String(row.stockInicial) : null;

          entity.parsed_nombre = validation.parsedNombre;
          entity.parsed_sku = validation.parsedSku;
          entity.parsed_precio_venta = validation.parsedPrecioVenta;
          entity.parsed_costo_insumo = 0; // AC-24: stock/cost writes neutralized
          entity.parsed_categoria = validation.parsedCategoria;
          entity.parsed_porcentaje_iva = validation.parsedPorcentajeIva;
          entity.parsed_uom = validation.parsedUom;
          entity.parsed_stock_inicial = 0; // AC-24: stock/cost writes neutralized

          entity.estado_fila = validation.status;
          entity.mensaje_error_detalle = validation.errorMessage;

          if (
            validation.status === ImportStagingStatus.VALIDO &&
            validation.parsedNombre
          ) {
            const matching = existingProducts.find(
              (p) =>
                p.name.trim().toLowerCase() ===
                validation.parsedNombre.trim().toLowerCase(),
            );
            if (matching) {
              entity.matched_by = 'NORMALIZED_NAME';
              entity.target_product_id = matching.id;
              const fieldsToChange: string[] = [];
              if (Number(matching.sellPrice) !== validation.parsedPrecioVenta) {
                fieldsToChange.push('sellPrice');
              }
              if (matching.uom !== validation.parsedUom) {
                fieldsToChange.push('uom');
              }
              entity.fields_to_change = fieldsToChange;
            }
          }

          stagedEntities.push(entity);
        }

        // Process chunked storage (CHUNK_SIZE <= 100)
        for (let i = 0; i < stagedEntities.length; i += CHUNK_SIZE) {
          const chunk = stagedEntities.slice(i, i + CHUNK_SIZE);
          await manager.save(ImportStaging, chunk);
        }

        if (this.sessionRepo) {
          const session = manager.create(ProductImportSession, {
            id: sessionToken,
            tenant_id: trimmedTenant,
            onboarding_session_id: dto.onboardingSessionId || null,
            status:
              validCount > 0
                ? ProductImportSessionStatus.READY
                : ProductImportSessionStatus.FAILED,
            parser_contract_version: 'v1.0',
            source_hash: 'batch-json-' + randomUUID(),
            file_name: null,
            total_rows: dto.rows.length,
            valid_rows: validCount,
            error_rows: errorCount,
          });
          await manager.save(ProductImportSession, session);
        }
      },
    );

    return {
      sessionToken,
      totalRows: dto.rows.length,
      validRows: validCount,
      errorRows: errorCount,
      errors,
    };
  }

  async commitImport(
    tenantId: string,
    dto: CommitImportDto,
    executedBy = 'SYSTEM',
  ): Promise<CommitSummaryResponse> {
    // Fail closed on a blank tenant before any SQL: the same
    // TenantContextRequiredError contract as the other bound onboarding
    // paths (T2.S2a/S2b/S4a/S4b).
    const trimmedTenant = resolveTenantContextId(tenantId);

    const mode: CommitMode = dto.mode || 'VALID_ONLY';
    const duplicateResolution: DuplicateResolution =
      dto.duplicatePolicy || dto.duplicateResolution || 'REPLACE';
    const isDryRun = dto.dryRun === true;
    const normalizedActor = executedBy?.trim() || 'SYSTEM';

    // ONE tenant-bound transaction: `app.tenant_id` is bound before the first
    // protected read, and the staging/product/session/receipt reads and
    // writes all resolve from the transaction manager, so the commit and its
    // audit receipt commit or roll back together under FORCED row-level
    // security. The optional-dependency guards below only decide whether the
    // session lifecycle and receipt writes happen at all — the writes
    // themselves are manager-scoped.
    const result = await runInTenantTransaction(
      this.dataSource,
      trimmedTenant,
      async (manager: EntityManager) => {
        const stagedRows = await manager.find(ImportStaging, {
          where: {
            tenant_id: trimmedTenant,
            token_sesion_importacion: dto.sessionToken,
          },
          order: { row_ordinal: 'ASC' },
        });

        if (!stagedRows || stagedRows.length === 0) {
          throw new NotFoundException(
            `No se encontraron filas en staging para la sesión ${dto.sessionToken}`,
          );
        }

        const hasErrors = stagedRows.some(
          (r) => r.estado_fila === ImportStagingStatus.ERROR,
        );
        if (mode === 'ALL_OR_NOTHING' && hasErrors) {
          throw new BadRequestException(
            'El lote de importación contiene errores y el modo es ALL_OR_NOTHING',
          );
        }

        const validRows = stagedRows.filter(
          (r) => r.estado_fila === ImportStagingStatus.VALIDO,
        );

        let productsCreated = 0;
        let productsUpdated = 0;
        let productsSkipped = 0;

        const existingProducts = await manager.find(Product, {
          where: { tenant_id: trimmedTenant },
        });

        if (isDryRun) {
          const simulatedNames = new Set(
            existingProducts.map((p) => p.name.trim().toLowerCase()),
          );
          for (const row of validRows) {
            const productName = (row.parsed_nombre || '').trim();
            const lowerName = productName.toLowerCase();
            if (simulatedNames.has(lowerName)) {
              if (duplicateResolution === 'FAIL') {
                throw new BadRequestException(
                  `Producto duplicado detectado: '${productName}'`,
                );
              }
              if (duplicateResolution === 'SKIP') {
                productsSkipped++;
              } else {
                productsUpdated++;
              }
            } else {
              simulatedNames.add(lowerName);
              productsCreated++;
            }
          }

          const totalSimulated = productsCreated + productsUpdated;
          const migrationReport = this.buildMigrationReportFromRows({
            sessionToken: dto.sessionToken,
            executionType: 'dry_run',
            executedBy: normalizedActor,
            stagedRows,
            totalImported: totalSimulated,
          });

          return {
            sessionToken: dto.sessionToken,
            mode,
            productsCreated,
            productsUpdated,
            productsSkipped,
            totalCommitted: totalSimulated,
            committedAt: new Date(),
            executionType: 'dry_run' as const,
            migrationReport,
          };
        }

        for (const row of validRows) {
          const productName = (row.parsed_nombre || '').trim();
          const existing = existingProducts.find(
            (p) => p.name.trim().toLowerCase() === productName.toLowerCase(),
          );

          if (existing) {
            if (duplicateResolution === 'FAIL') {
              throw new BadRequestException(
                `Producto duplicado detectado: '${productName}'`,
              );
            } else if (duplicateResolution === 'SKIP') {
              productsSkipped++;
              row.estado_fila = ImportStagingStatus.COMMITTED;
              continue;
            } else {
              // REPLACE - Update Product Master fields ONLY.
              // AC-24, AC-52: Denylist: stock, averageCost, Kardex, inventory movements.
              existing.sellPrice =
                row.parsed_precio_venta ?? existing.sellPrice;
              existing.uom = row.parsed_uom || existing.uom;
              await manager.save(Product, existing);
              productsUpdated++;
              row.estado_fila = ImportStagingStatus.COMMITTED;
            }
          } else {
            // CREATE NEW PRODUCT - Product Master only.
            // AC-24: stock and averageCost must be 0 outside of Kardex.
            const newProduct = manager.create(Product, {
              tenant_id: trimmedTenant,
              name: productName,
              sellPrice: row.parsed_precio_venta ?? 0,
              averageCost: 0,
              uom: row.parsed_uom || 'UN',
              stock: 0,
              is_perishable: false,
              is_active: true,
            });
            const savedProduct = await manager.save(Product, newProduct);
            existingProducts.push(savedProduct);
            productsCreated++;
            row.estado_fila = ImportStagingStatus.COMMITTED;
          }
        }

        // Update staging rows status
        for (let i = 0; i < validRows.length; i += CHUNK_SIZE) {
          const chunk = validRows.slice(i, i + CHUNK_SIZE);
          await manager.save(ImportStaging, chunk);
        }

        // Update session lifecycle if repository available
        if (this.sessionRepo) {
          const session = await manager.findOne(ProductImportSession, {
            where: { tenant_id: trimmedTenant, id: dto.sessionToken },
          });
          if (session) {
            session.status = hasErrors
              ? ProductImportSessionStatus.PARTIALLY_COMMITTED
              : ProductImportSessionStatus.COMMITTED;
            session.commit_mode = mode;
            session.duplicate_policy = duplicateResolution;
            session.committed_rows = productsCreated + productsUpdated;
            session.skipped_rows = productsSkipped;
            session.committed_at = new Date();
            await manager.save(ProductImportSession, session);
          }
        }

        // Emit Audit Trail receipt for material catalog commit (ONB1.4I)
        if (this.receiptRepo) {
          const receipt = manager.create(LegacyOnboardingMigrationReceipt, {
            tenant_id: trimmedTenant,
            receipt_type: 'IMPORT_COMMIT',
            target_entity_type: 'PRODUCT_IMPORT_SESSION',
            target_entity_id: dto.sessionToken,
            decision: LegacyMigrationDecision.IMPORT_COMMITTED,
            reason: `Import committed with mode ${mode} and duplicate policy ${duplicateResolution}. Created: ${productsCreated}, Updated: ${productsUpdated}, Skipped: ${productsSkipped}.`,
            evidence_json: {
              sessionToken: dto.sessionToken,
              mode,
              duplicatePolicy: duplicateResolution,
              productsCreated,
              productsUpdated,
              productsSkipped,
              totalCommitted: productsCreated + productsUpdated,
              idempotencyKey: dto.idempotencyKey || null,
            },
            executed_by: normalizedActor,
          });
          await manager.save(LegacyOnboardingMigrationReceipt, receipt);
        }

        const totalCommitted = productsCreated + productsUpdated;
        const migrationReport = this.buildMigrationReportFromRows({
          sessionToken: dto.sessionToken,
          executionType: 'committed',
          executedBy: normalizedActor,
          stagedRows,
          totalImported: totalCommitted,
        });

        return {
          sessionToken: dto.sessionToken,
          mode,
          productsCreated,
          productsUpdated,
          productsSkipped,
          totalCommitted,
          committedAt: new Date(),
          executionType: 'committed' as const,
          migrationReport,
        };
      },
    );

    if (!isDryRun) {
      if (this.onboardingSessionService) {
        await this.onboardingSessionService.ensureOnboardingStarted({
          tenantId: trimmedTenant,
          source: OnboardingStartSource.PRODUCT_IMPORT,
        });
      }
      if (this.onboardingStateReconciler) {
        await this.onboardingStateReconciler.reconcile(trimmedTenant);
      }
    }

    return result;
  }

  async getMigrationReport(
    tenantId: string,
    sessionToken: string,
    executedBy = 'SYSTEM',
  ): Promise<MigrationReportDto> {
    const trimmedTenant = resolveTenantContextId(tenantId);
    const normalizedActor = executedBy?.trim() || 'SYSTEM';

    return runInTenantTransaction(
      this.dataSource,
      trimmedTenant,
      async (manager: EntityManager) => {
        const stagedRows = await manager.find(ImportStaging, {
          where: {
            tenant_id: trimmedTenant,
            token_sesion_importacion: sessionToken,
          },
          order: { row_ordinal: 'ASC', created_at: 'ASC' },
        });

        if (!stagedRows || stagedRows.length === 0) {
          throw new NotFoundException(
            `No se encontraron filas en staging para la sesión ${sessionToken}`,
          );
        }

        let sessionStatus: ProductImportSessionStatus | null = null;
        if (this.sessionRepo) {
          const session = await manager.findOne(ProductImportSession, {
            where: { tenant_id: trimmedTenant, id: sessionToken },
          });
          sessionStatus = session?.status ?? null;
        }

        const hasCommittedRows = stagedRows.some(
          (r) => r.estado_fila === ImportStagingStatus.COMMITTED,
        );
        const isCommitted =
          hasCommittedRows ||
          sessionStatus === ProductImportSessionStatus.COMMITTED ||
          sessionStatus === ProductImportSessionStatus.PARTIALLY_COMMITTED;

        const executionType: MigrationExecutionType = isCommitted
          ? 'committed'
          : 'dry_run';
        const totalImported = isCommitted
          ? stagedRows.filter(
              (r) => r.estado_fila === ImportStagingStatus.COMMITTED,
            ).length
          : stagedRows.filter(
              (r) => r.estado_fila === ImportStagingStatus.VALIDO,
            ).length;

        return this.buildMigrationReportFromRows({
          sessionToken,
          executionType,
          executedBy: normalizedActor,
          stagedRows,
          totalImported,
        });
      },
    );
  }

  private buildMigrationReportFromRows(params: {
    sessionToken: string;
    executionType: MigrationExecutionType;
    executedBy: string;
    stagedRows: ImportStaging[];
    totalImported: number;
  }): MigrationReportDto {
    const rowErrors: MigrationRowErrorItem[] = [];
    const duplicatesDetected: MigrationDuplicateItem[] = [];
    const itemsWithoutCost: MigrationQualityItem[] = [];
    const itemsWithoutCategory: MigrationQualityItem[] = [];
    const stockDiscrepancies: MigrationQualityItem[] = [];
    const seenBatchNames = new Set<string>();
    const seenBatchSkus = new Set<string>();

    params.stagedRows.forEach((row, index) => {
      const rowNumber = row.row_ordinal ?? index + 1;
      const productName =
        (row.parsed_nombre || row.raw_nombre || '').trim() ||
        `Fila ${rowNumber}`;
      const sku = (row.parsed_sku || row.raw_sku || '').trim() || null;

      if (row.estado_fila === ImportStagingStatus.ERROR) {
        const reason =
          row.mensaje_error_detalle?.trim() || 'Error de validación';
        rowErrors.push({
          rowNumber,
          field: this.inferErrorField(reason),
          rawNombre: row.raw_nombre ?? undefined,
          rawSku: row.raw_sku ?? undefined,
          reason,
        });
        return;
      }

      if (row.matched_by && row.target_product_id) {
        duplicatesDetected.push({
          rowNumber,
          productName,
          sku,
          matchedBy: row.matched_by === 'SKU' ? 'SKU' : 'NORMALIZED_NAME',
          targetProductId: row.target_product_id,
          targetProductName: null,
          isConflict: Boolean(row.conflict_reason),
          conflictReason: row.conflict_reason ?? null,
        });
      } else {
        const normName = productName.toLowerCase();
        const normSku = sku ? sku.toLowerCase() : null;
        if (
          seenBatchNames.has(normName) ||
          (normSku !== null && seenBatchSkus.has(normSku))
        ) {
          duplicatesDetected.push({
            rowNumber,
            productName,
            sku,
            matchedBy: 'BATCH_DUPLICATE',
            targetProductId: null,
            targetProductName: null,
            isConflict: false,
            conflictReason: 'Duplicado dentro del mismo lote de importación',
          });
        }
        seenBatchNames.add(normName);
        if (normSku !== null) {
          seenBatchSkus.add(normSku);
        }
      }

      const rawCostStr = row.raw_costo_insumo?.trim() ?? '';
      const parsedCost = rawCostStr === '' ? NaN : Number(rawCostStr);
      if (rawCostStr === '' || Number.isNaN(parsedCost) || parsedCost <= 0) {
        itemsWithoutCost.push({
          rowNumber,
          productName,
          sku,
          detail:
            'Sin costo de insumo registrado; completar vía compra/kardex (R-01/R-02)',
        });
      }

      const categoryVal = (row.raw_categoria || '').trim();
      if (!categoryVal) {
        itemsWithoutCategory.push({
          rowNumber,
          productName,
          sku,
          detail: 'Sin categoría asignada',
        });
      }

      const rawStockStr = row.raw_stock_inicial?.trim() ?? '';
      if (rawStockStr !== '') {
        const parsedStock = Number(rawStockStr);
        if (Number.isNaN(parsedStock) || parsedStock !== 0) {
          stockDiscrepancies.push({
            rowNumber,
            productName,
            sku,
            detail: `Stock inicial informado (${rawStockStr}) no aplicado al catálogo; registrar existencia inicial vía Kardex/Conteo (R-01/R-02)`,
          });
        }
      }
    });

    return {
      sessionToken: params.sessionToken,
      executionType: params.executionType,
      generatedAt: new Date().toISOString(),
      executedBy: params.executedBy,
      totalReceived: params.stagedRows.length,
      totalImported: params.totalImported,
      totalRejected: rowErrors.length,
      duplicatesDetectedCount: duplicatesDetected.length,
      duplicatesDetected,
      itemsWithoutCostCount: itemsWithoutCost.length,
      itemsWithoutCost,
      itemsWithoutCategoryCount: itemsWithoutCategory.length,
      itemsWithoutCategory,
      stockDiscrepanciesCount: stockDiscrepancies.length,
      stockDiscrepancies,
      rowErrors,
    };
  }

  private inferErrorField(reason: string): string {
    const lower = reason.toLowerCase();
    if (lower.includes('nombre')) return 'nombre';
    if (lower.includes('precio')) return 'precioVenta';
    if (lower.includes('iva')) return 'porcentajeIva';
    if (lower.includes('uom') || lower.includes('unidad')) return 'uom';
    if (lower.includes('sku')) return 'sku';
    if (lower.includes('costo')) return 'costoInsumo';
    if (lower.includes('stock')) return 'stockInicial';
    return 'general';
  }

  async getFailedRows(
    tenantId: string,
    sessionToken: string,
  ): Promise<RowErrorDiagnostic[]> {
    // Fail closed on a blank tenant before any SQL: the same
    // TenantContextRequiredError contract as the other bound onboarding
    // paths (T2.S2a/S2b/S4a/S4b).
    const trimmedTenant = resolveTenantContextId(tenantId);

    // ONE tenant-bound read transaction for the protected staging rows.
    return runInTenantTransaction(
      this.dataSource,
      trimmedTenant,
      async (manager: EntityManager) => {
        const rows = await manager.find(ImportStaging, {
          where: {
            tenant_id: trimmedTenant,
            token_sesion_importacion: sessionToken,
          },
          order: { row_ordinal: 'ASC' },
        });

        if (!rows || rows.length === 0) {
          throw new NotFoundException(
            `No se encontraron filas para la sesión de importación '${sessionToken}'`,
          );
        }

        const failedRows = rows.filter(
          (r) => r.estado_fila === ImportStagingStatus.ERROR,
        );

        return failedRows.map((r, idx) => ({
          rowNumber: r.row_ordinal || idx + 1,
          rawNombre: r.raw_nombre || undefined,
          rawSku: r.raw_sku || undefined,
          reason: r.mensaje_error_detalle || 'Error no especificado',
        }));
      },
    );
  }
}
