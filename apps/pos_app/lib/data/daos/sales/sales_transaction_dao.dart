import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:floor/floor.dart';
import 'package:uuid/uuid.dart';
import '../../models/sales/invoice_entity.dart';
import '../../models/sales/invoice_item_entity.dart';
import '../../models/sales/payment_entity.dart';
import '../../models/inventory/batch_entity.dart';
import '../../models/inventory/insumo_entity.dart';
import '../../../domain/services/inventory/local_fefo_batch_allocator.dart';
import '../../models/inventory/movement_entity.dart';
import '../../models/inventory/kardex_recalculate_queue_entity.dart';
import '../../models/sales/invoice_item_modifier_entity.dart';
import '../../models/audit_log_entity.dart';
import '../../models/customer/customer_point_transaction_entity.dart';
import '../../models/fulfillment/fulfillment_persistence_entities.dart';

@dao
abstract class SalesTransactionDao {
  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertInvoice(InvoiceEntity invoice);

  @Update(onConflict: OnConflictStrategy.replace)
  Future<void> updateInvoice(InvoiceEntity invoice);

  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertInvoiceItems(List<InvoiceItemEntity> items);

  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertInvoiceItemModifiers(
    List<InvoiceItemModifierEntity> modifiers,
  );

  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertPayments(List<PaymentEntity> payments);

  @Query('SELECT * FROM insumos WHERE id = :id')
  Future<InsumoEntity?> getInsumoById(String id);

  @Update(onConflict: OnConflictStrategy.replace)
  Future<void> updateInsumo(InsumoEntity insumo);

  @Query(
    'SELECT * FROM batches WHERE insumo_id = :insumoId AND remaining_stock > 0 ORDER BY expiration_date ASC, id ASC',
  )
  Future<List<BatchEntity>> getActiveBatchesByInsumoId(String insumoId);

  @Update(onConflict: OnConflictStrategy.replace)
  Future<void> updateBatch(BatchEntity batch);

  /// Sale correlation IDs are immutable evidence; replacement could erase
  /// prior sale evidence after stock has changed.
  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertMovement(MovementEntity movement);

  /// #601 (R1): provisional-costing regularization queue rides the same
  /// SQLite transaction as the sale, so checkout rollback also rolls the
  /// queue entry back (Q80: checkout is never blocked by regularization).
  @Insert(onConflict: OnConflictStrategy.replace)
  Future<void> insertKardexRecalculateQueueItem(
      KardexRecalculateQueueEntity item);

  @Insert(onConflict: OnConflictStrategy.replace)
  Future<void> insertAuditLog(AuditLogEntity log);

  @Query('SELECT * FROM invoices WHERE id = :id')
  Future<InvoiceEntity?> getInvoiceById(String id);

  @Query('SELECT * FROM invoices WHERE related_invoice_id = :relatedId')
  Future<List<InvoiceEntity>> getCreditNotesByRelatedId(String relatedId);

  @Query(
    "UPDATE restaurant_tables SET status = 'DISPONIBLE', current_ticket_id = NULL, active_guests = NULL, opened_at = NULL WHERE id = (SELECT table_id FROM hold_tickets WHERE id = :holdTicketId)",
  )
  Future<void> releaseTableForHoldTicket(String holdTicketId);

  @Query('DELETE FROM hold_ticket_items WHERE hold_ticket_id = :holdTicketId')
  Future<void> deleteHoldTicketItemsByTicketId(String holdTicketId);

  @Query('DELETE FROM hold_tickets WHERE id = :holdTicketId')
  Future<void> deleteHoldTicketById(String holdTicketId);

  Future<void> _liquidateHoldTicketInTx(String holdTicketId) async {
    await releaseTableForHoldTicket(holdTicketId);
    await deleteHoldTicketItemsByTicketId(holdTicketId);
    await deleteHoldTicketById(holdTicketId);
  }

  @Query(
    'SELECT COALESCE(MAX(source_sequence), 0) + 1 FROM invoices WHERE terminal_id = :terminalId AND source_sequence > 0',
  )
  Future<int?> getNextInvoiceSourceSequence(String terminalId);

  @Query('UPDATE invoices SET sync_status = :status WHERE id = :id')
  Future<void> updateInvoiceSyncStatus(String id, String status);

  @Query(
    'UPDATE inventory_movements SET delivery_state = :state WHERE sale_id = :saleId',
  )
  Future<void> updateMovementsDeliveryStateBySaleId(
    String saleId,
    String state,
  );

  @Query('SELECT * FROM inventory_movements WHERE sale_id = :saleId')
  Future<List<MovementEntity>> getMovementsBySaleId(String saleId);

  /// B1a-2 (D-15): the loyalty reversal rides the void transaction. Insert
  /// is ABORT: a duplicate primary key is a caller bug, never a silent
  /// overwrite of reversal evidence.
  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertPointTransaction(
      CustomerPointTransactionEntity transaction);

  /// Relative delta update: SQLite computes the balance inside the
  /// transaction, so a concurrent adjustment between the sale and the void
  /// cannot be lost (the sale path sets an absolute snapshot; the void must
  /// not).
  @Query(
    'UPDATE customers SET points_balance = points_balance + :delta, '
    'updated_at = :updatedAt WHERE id = :customerId',
  )
  Future<void> applyCustomerPointsDelta(
    String customerId,
    double delta,
    int updatedAt,
  );

  @transaction
  Future<void> executeAckTransaction(
    String invoiceId,
    String syncStatus,
    String deliveryState,
  ) async {
    await updateInvoiceSyncStatus(invoiceId, syncStatus);
    await updateMovementsDeliveryStateBySaleId(invoiceId, deliveryState);
  }
  @Query(
    "UPDATE local_configs SET value = :nextSequence WHERE `key` = 'dgi_current_number'",
  )
  Future<void> advanceDgiCurrentNumber(String nextSequence);

  @Query('SELECT value FROM local_configs WHERE `key` = :key')
  Future<String?> getDgiConfig(String key);

  @Query(
    'SELECT id FROM inventory_movements WHERE source_document_id = :invoiceId AND insumo_id = :insumoId AND origin_movement_id IS NULL ORDER BY timestamp DESC LIMIT 1',
  )
  Future<String?> getOriginalMovementId(String invoiceId, String insumoId);

  @Query(
    'SELECT * FROM fulfillment_outbox_events WHERE tenant_id = :tenantId AND idempotency_key = :idempotencyKey',
  )
  Future<OutboxEventEntity?> findReplay(String tenantId, String idempotencyKey);

  @transaction
  Future<void> executeSaleTransaction(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    bool shouldFail,
  ) async {
    await _persistSale(
      invoice,
      items,
      modifiers,
      payments,
      movements,
      auditLog,
      shouldFail,
    );
  }

  /// Persists a sale and its DGI sequence advancement as one SQLite unit.
  ///
  /// The SQLite transaction reads and advances the configured sequence itself.
  /// The legacy [nextDgiSequence] argument remains positional for existing
  /// callers, but is not trusted as fiscal authority.
  @transaction
  Future<void> executeSaleWithDgiTransaction(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    String nextDgiSequence,
    bool shouldFail,
  ) async {
    await _executeSaleWithDgiBody(
      invoice,
      items,
      modifiers,
      payments,
      movements,
      auditLog,
      null,
      shouldFail,
    );
  }

  /// Atomically persists a sale, advances the DGI sequence, and liquidates
  /// [holdTicketId] (releasing any occupied table and deleting the hold ticket
  /// + its items) inside a single SQLite transaction.
  @transaction
  Future<void> executeSaleWithDgiAndHoldLiquidationTransaction(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    String nextDgiSequence,
    String holdTicketId,
    bool shouldFail,
  ) async {
    await _executeSaleWithDgiBody(
      invoice,
      items,
      modifiers,
      payments,
      movements,
      auditLog,
      holdTicketId,
      shouldFail,
    );
  }

  Future<void> _executeSaleWithDgiBody(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    String? holdTicketId,
    bool shouldFail,
  ) async {
    final current = await getDgiConfig('dgi_current_number');
    final sequence = int.tryParse(current ?? '');
    if (sequence == null || sequence < 1) {
      throw StateError('DGI current number is not configured.');
    }
    // Folio format authority: DgiNumberingServiceImpl (D-21). Empty/blank
    // prefix → plain unpadded decimal folio; present → prefix + 8-digit pad.
    final resolvedPrefix =
        (await getDgiConfig('dgi_prefix'))?.trim() ??
        invoice.number.replaceFirst(RegExp(r'\d+$'), '');
    invoice.number = resolvedPrefix.isEmpty
        ? sequence.toString()
        : '$resolvedPrefix${sequence.toString().padLeft(8, '0')}';
    await _persistSale(
      invoice,
      items,
      modifiers,
      payments,
      movements,
      auditLog,
      false,
    );
    await advanceDgiCurrentNumber((sequence + 1).toString());
    if (holdTicketId != null && holdTicketId.trim().isNotEmpty) {
      await _liquidateHoldTicketInTx(holdTicketId);
    }
    if (shouldFail) {
      throw Exception('Forced failure for testing');
    }
  }

  /// Persists the local checkout aggregate and its replay identity as one
  /// SQLite unit. Every argument is positional because Floor code generation
  /// does not support named transaction arguments.
  @transaction
  Future<void> executeFulfillmentSaleTransaction(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    FulfillmentRecordEntity fulfillment,
    List<PrintJobEntity> printJobs,
    OutboxEventEntity outbox,
    bool shouldFail,
  ) async {
    await _executeFulfillmentSaleBody(
      invoice,
      items,
      modifiers,
      payments,
      movements,
      auditLog,
      fulfillment,
      printJobs,
      outbox,
      null,
      shouldFail,
    );
  }

  /// Atomically persists the local fulfillment checkout aggregate and
  /// liquidates [holdTicketId] inside the same SQLite transaction.
  @transaction
  Future<void> executeFulfillmentSaleWithHoldLiquidationTransaction(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    FulfillmentRecordEntity fulfillment,
    List<PrintJobEntity> printJobs,
    OutboxEventEntity outbox,
    String holdTicketId,
    bool shouldFail,
  ) async {
    await _executeFulfillmentSaleBody(
      invoice,
      items,
      modifiers,
      payments,
      movements,
      auditLog,
      fulfillment,
      printJobs,
      outbox,
      holdTicketId,
      shouldFail,
    );
  }

  Future<void> _executeFulfillmentSaleBody(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    FulfillmentRecordEntity fulfillment,
    List<PrintJobEntity> printJobs,
    OutboxEventEntity outbox,
    String? holdTicketId,
    bool shouldFail,
  ) async {
    final replay = await findReplay(outbox.tenantId, outbox.idempotencyKey);
    if (replay != null) {
      final storedInvoice = await getInvoiceById(invoice.id);
      if (storedInvoice == null ||
          replay.eventId != outbox.eventId ||
          replay.aggregateId != fulfillment.id ||
          fulfillment.saleId != invoice.id ||
          _checkoutHash(
                invoice,
                items,
                modifiers,
                payments,
                movements,
                fulfillment,
                printJobs,
                outbox,
                storedInvoice.number,
              ) !=
              replay.payloadHash) {
        throw StateError('Checkout replay does not match its persisted aggregate.');
      }
      return;
    }

    final current = await getDgiConfig('dgi_current_number');
    final sequence = int.tryParse(current ?? '');
    if (sequence == null || sequence < 1) {
      throw StateError('DGI current number is not configured.');
    }
    // Folio format authority: DgiNumberingServiceImpl (D-21). Empty/blank
    // prefix → plain unpadded decimal folio; present → prefix + 8-digit pad.
    final resolvedPrefix =
        (await getDgiConfig('dgi_prefix'))?.trim() ??
        invoice.number.replaceFirst(RegExp(r'\d+$'), '');
    invoice.number = resolvedPrefix.isEmpty
        ? sequence.toString()
        : '$resolvedPrefix${sequence.toString().padLeft(8, '0')}';
    await _persistSale(invoice, items, modifiers, payments, movements, auditLog, false);
    await advanceDgiCurrentNumber((sequence + 1).toString());
    await insertFulfillment(fulfillment);
    for (final job in printJobs) {
      await insertPrintJob(job);
    }
    await insertOutboxEvent(
      OutboxEventEntity(
        eventId: outbox.eventId,
        tenantId: outbox.tenantId,
        deviceId: outbox.deviceId,
        sourceSequence: outbox.sourceSequence,
        aggregateType: outbox.aggregateType,
        aggregateId: outbox.aggregateId,
        idempotencyKey: outbox.idempotencyKey,
        payloadHash: _checkoutHash(invoice, items, modifiers, payments, movements, fulfillment, printJobs, outbox),
        topologyRevision: outbox.topologyRevision,
        state: outbox.state,
        attempts: outbox.attempts,
      ),
    );
    if (holdTicketId != null && holdTicketId.trim().isNotEmpty) {
      await _liquidateHoldTicketInTx(holdTicketId);
    }
    if (shouldFail) throw Exception('Forced failure for testing');
  }

  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertFulfillment(FulfillmentRecordEntity fulfillment);
  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertPrintJob(PrintJobEntity job);
  @Insert(onConflict: OnConflictStrategy.abort)
  Future<void> insertOutboxEvent(OutboxEventEntity outbox);

  Future<void> _persistSale(
    InvoiceEntity invoice,
    List<InvoiceItemEntity> items,
    List<InvoiceItemModifierEntity> modifiers,
    List<PaymentEntity> payments,
    List<MovementEntity> movements,
    AuditLogEntity? auditLog,
    bool shouldFail,
  ) async {
    // 1. Credit Note Validation
    if (invoice.type == 'creditNote' && invoice.relatedInvoiceId != null) {
      final original = await getInvoiceById(invoice.relatedInvoiceId!);
      if (original == null) {
        throw Exception('Original invoice not found');
      }

      final existingCreditNotes = await getCreditNotesByRelatedId(
        invoice.relatedInvoiceId!,
      );
      final double existingTotal = existingCreditNotes.fold(
        0,
        (sum, cn) => sum + cn.total,
      );

      // We use a small epsilon for double comparison if needed, but here simple sum
      if ((existingTotal + invoice.total).abs() > original.total.abs() + 0.01) {
        throw Exception('Credit note total exceeds original invoice total');
      }
    }

    // 2. Insert Invoice
    await insertInvoice(invoice);
    await insertInvoiceItems(items);
    if (modifiers.isNotEmpty) {
      await insertInvoiceItemModifiers(modifiers);
    }
    await insertPayments(payments);

    // 3. Inventory Movements — K2 (#524): deterministic (insumoId, id) order
    // so multi-line sales over the same insumo chain
    // previousStock[n] == newStock[n-1] inside this transaction.
    final orderedMovements = [...movements]
      ..sort((a, b) {
        final insumoComp = a.insumoId.compareTo(b.insumoId);
        if (insumoComp != 0) return insumoComp;
        return a.id.compareTo(b.id);
      });
    for (final movement in orderedMovements) {
      final insumo = await getInsumoById(movement.insumoId);
      if (insumo == null) {
        throw StateError(
          'Required movement insumo not found: ${movement.insumoId}',
        );
      }
      final newStock =
          insumo.stock + movement.quantity; // quantity is negative for sales
      String? resolvedBatchDeductions = movement.batch_deductions;
      double? nextLotAvailableStock = insumo.lotAvailableStock;
      if (movement.quantity < 0) {
        final activeBatches = await getActiveBatchesByInsumoId(
          movement.insumoId,
        );
        if (activeBatches.isNotEmpty) {
          final todayIso = movement.timestamp.length >= 10
              ? movement.timestamp.substring(0, 10)
              : DateTime.now().toIso8601String().substring(0, 10);
          final allocation = LocalFefoBatchAllocator.allocate(
            activeBatches: activeBatches,
            quantityToDeduct: -movement.quantity,
            todayIso: todayIso,
          );
          for (final updatedBatch in allocation.updatedBatches) {
            await updateBatch(updatedBatch);
          }
          if (resolvedBatchDeductions == null ||
              resolvedBatchDeductions.isEmpty) {
            resolvedBatchDeductions = allocation.toDeductionsJson();
          }
          if (insumo.lotAvailableStock != null) {
            final adjusted = insumo.lotAvailableStock! - allocation.totalDeducted;
            nextLotAvailableStock = adjusted < 0 ? 0.0 : adjusted;
          }
        } else if (insumo.lotAvailableStock != null) {
          final adjusted = insumo.lotAvailableStock! + movement.quantity;
          nextLotAvailableStock = adjusted < 0 ? 0.0 : adjusted;
        }
      }
      await updateInsumo(
        InsumoEntity(
          id: insumo.id,
          name: insumo.name,
          consumptionUom: insumo.consumptionUom,
          purchaseUom: insumo.purchaseUom,
          conversionFactor: insumo.conversionFactor,
          warehouseId: insumo.warehouseId,
          isPerishable: insumo.isPerishable,
          stock: newStock,
          averageCost: insumo.averageCost,
          parLevel: insumo.parLevel,
          stockMin: insumo.stockMin,
          stockMax: insumo.stockMax,
          isActive: insumo.isActive,
          negativeStockPolicy: insumo.negativeStockPolicy,
          lotAvailableStock: nextLotAvailableStock,
          isBatchManaged: insumo.isBatchManaged,
        ),
      );
      // #601 (R1): a sale occurring with zero or negative stock cannot carry
      // a final weighted-average cost, so its movement is recorded with
      // PROVISIONAL costing (10) and enqueued into kardex_recalculate_queue
      // ATOMICALLY (same transaction). A replenishment purchase later
      // recalculates it into an immutable kardex_corrections row.
      final isProvisional = insumo.stock <= 0 || newStock < 0;
      final estadoCosteo =
          isProvisional ? 10 : movement.estadoCosteo;
      // K1 (#524): persist the real transition, not the frozen zeros; the
      // input `movements` stay untouched so the replay payload hash is
      // identical between first execution and replay checks.
      await insertMovement(
        MovementEntity(
          id: movement.id,
          insumoId: movement.insumoId,
          type: movement.type,
          quantity: movement.quantity,
          previousStock: insumo.stock,
          newStock: newStock,
          timestamp: movement.timestamp,
          reason: movement.reason,
          userId: movement.userId,
          unitCostNio: isProvisional
              ? (movement.unitCostNio ?? insumo.averageCost)
              : movement.unitCostNio,
          sourceDocumentType: movement.sourceDocumentType,
          sourceDocumentId: movement.sourceDocumentId,
          originMovementId: movement.originMovementId,
          originInvoiceItemId: movement.originInvoiceItemId,
          // ignore: non_constant_identifier_names
          batch_deductions: resolvedBatchDeductions,
          estadoCosteo: estadoCosteo,
          intentosCount: movement.intentosCount,
          bloqueoMotivo: movement.bloqueoMotivo,
          autorizadoPorUsuarioId: movement.autorizadoPorUsuarioId,
          fechaAutorizacion: movement.fechaAutorizacion,
          deliveryOwner: movement.deliveryOwner,
          deliveryState: movement.deliveryState,
          saleId: movement.saleId,
          saleCorrelationId: movement.saleCorrelationId,
        ),
      );
      if (isProvisional) {
        final queueItem = KardexRecalculateQueueEntity(
          id: const Uuid().v4(),
          insumoId: movement.insumoId,
          originMovementId: movement.id,
          triggerMovementId: '',
          status: 'PENDING',
          attempts: 0,
          createdAt: movement.timestamp,
          updatedAt: movement.timestamp,
        );
        await insertKardexRecalculateQueueItem(queueItem);
      }
    }

    // 4. Audit Log
    if (auditLog != null) {
      await insertAuditLog(auditLog);
    }

    // 5. Force failure for testing
    if (shouldFail) {
      throw Exception('Forced failure for testing');
    }
  }

  /// Atomically persists a sale void/cancellation in a single Floor
  /// transaction.
  ///
  /// Combines, in one commit-or-rollback unit:
  /// 1. compensating reversal [movements] + the matching insumo stock
  ///    updates (read fresh inside the tx to avoid stale writes),
  /// 2. the invoice `isCanceled` flag flip ([canceledInvoice]) — never a
  ///    delete, per DGI Disposición Técnica 09-2007 (invoices are
  ///    cancelled, not erased),
  /// 3. the optional forensic hash-chained [auditLog].
  ///
  /// If any inner DAO write fails, Floor rolls back the whole unit so no
  /// partial reversal/cancellation/audit state is ever persisted.
  ///
  /// Positional arguments are mandatory for `@transaction` in this repo:
  /// named arguments break the generated `.g.dart` code.
  ///
  /// [shouldFail] mirrors [executeSaleTransaction]'s hook: when true, the
  /// method throws AFTER every inner write has run, so the real-DB
  /// integrity tests can prove Floor rolls the whole unit back. Production
  /// callers always pass `false`.
  @transaction
  Future<void> executeVoidTransaction(
    List<MovementEntity> movements,
    InvoiceEntity canceledInvoice,
    AuditLogEntity? auditLog,
    bool shouldFail,

    /// T5/B5 (arch §4.3): compensating per-movement loyalty reversals,
    /// inserted and applied to the customer balance INSIDE this same unit so
    /// a points failure rolls back the void exactly like a stock failure
    /// does. Empty → no-op (the invoice has no customer or no point
    /// transactions). The timestamp must be non-null exactly when the list
    /// is non-empty.
    List<CustomerPointTransactionEntity> loyaltyReversals,
    int? loyaltyReversalUpdatedAt,
  ) async {
    // 1. Reversal movements + insumo stock updates. K2 (#524): the same
    // deterministic (insumoId, id) order as the sale path so a multi-line
    // void chains previousStock[n] == newStock[n-1] inside this transaction.
    final orderedMovements = [...movements]
      ..sort((a, b) {
        final insumoComp = a.insumoId.compareTo(b.insumoId);
        if (insumoComp != 0) return insumoComp;
        return a.id.compareTo(b.id);
      });
    for (final movement in orderedMovements) {
      final originMovementId =
          movement.originMovementId ??
          await getOriginalMovementId(canceledInvoice.id, movement.insumoId);
      if (originMovementId == null &&
          movement.sourceDocumentId == canceledInvoice.id) {
        throw StateError(
          'Cancellation reversal requires an original movement.',
        );
      }
      if (originMovementId != null) {
        movement.originMovementId = originMovementId;
      }
      final insumo = await getInsumoById(movement.insumoId);
      if (insumo != null) {
        // Re-compute from the fresh row read inside the tx (positive
        // quantity for reversals adds stock back). This mirrors
        // executeSaleTransaction and keeps reads/writes consistent within
        // the same begin/commit boundary.
        final newStock = insumo.stock + movement.quantity;
        await updateInsumo(
          InsumoEntity(
            id: insumo.id,
            name: insumo.name,
            consumptionUom: insumo.consumptionUom,
            purchaseUom: insumo.purchaseUom,
            conversionFactor: insumo.conversionFactor,
            warehouseId: insumo.warehouseId,
            isPerishable: insumo.isPerishable,
            stock: newStock,
            averageCost: insumo.averageCost,
            parLevel: insumo.parLevel,
            stockMin: insumo.stockMin,
            stockMax: insumo.stockMax,
            isActive: insumo.isActive,
            negativeStockPolicy: insumo.negativeStockPolicy,
            lotAvailableStock: insumo.lotAvailableStock,
            isBatchManaged: insumo.isBatchManaged,
          ),
        );
        // K1 (#524): persist the real reversal transition, not zeros. The
        // inserted copy carries the fresh balance; the caller's movement
        // objects only gain the resolved originMovementId, as before.
        await insertMovement(
          movement.copyWith(previousStock: insumo.stock, newStock: newStock),
        );
      }
    }

    // 2. Cancel the invoice (UPDATE only — never DELETE; DGI compliance).
    await updateInvoice(canceledInvoice);

    // 2b. Loyalty reversals (T5/B5, arch §4.3): atomic with the
    // cancellation. A points failure must roll back the void like a stock
    // failure does. Each original movement gets its own REVERSAL row
    // (append-only, linked by reversal_of_transaction_id); the customer
    // balance takes the NET delta of the batch in ONE relative update, so a
    // concurrent adjustment cannot be lost.
    if (loyaltyReversals.isNotEmpty && loyaltyReversalUpdatedAt != null) {
      var netDelta = 0.0;
      for (final reversal in loyaltyReversals) {
        await insertPointTransaction(reversal);
        netDelta += reversal.points;
      }
      await applyCustomerPointsDelta(
        loyaltyReversals.first.customerId,
        netDelta,
        loyaltyReversalUpdatedAt,
      );
    } else if (loyaltyReversals.isNotEmpty || loyaltyReversalUpdatedAt != null) {
      throw StateError(
        'Loyalty reversals require rows and their timestamp together.',
      );
    }

    // 3. Forensic audit log — persisted atomically with the cancellation.
    if (auditLog != null) {
      await insertAuditLog(auditLog);
    }

    // 4. Force failure for testing (production callers pass false).
    if (shouldFail) {
      throw Exception('Forced failure for testing');
    }
  }
}

String _checkoutHash(
  InvoiceEntity invoice,
  List<InvoiceItemEntity> items,
  List<InvoiceItemModifierEntity> modifiers,
  List<PaymentEntity> payments,
  List<MovementEntity> movements,
  FulfillmentRecordEntity fulfillment,
  List<PrintJobEntity> printJobs,
  OutboxEventEntity outbox,
  [String? persistedNumber]
) {
  List<T> ordered<T>(List<T> values, String Function(T) id) => [...values]
    ..sort((left, right) => id(left).compareTo(id(right)));
  final canonical = <Object?>[
    ['invoice', invoice.id, persistedNumber ?? invoice.number, invoice.createdAt, invoice.userId, invoice.subtotal, invoice.totalTax, invoice.total, invoice.isCanceled, invoice.voidReason, invoice.syncStatus, invoice.paymentStatus, invoice.customerId, invoice.globalTaxOverride, invoice.type, invoice.relatedInvoiceId, invoice.originInvoiceId, invoice.refundReasonPolicy, invoice.refundReasonCode, invoice.authorizedByUserId, invoice.authorizedByRole, invoice.terminalId, invoice.sourceSequence, invoice.idempotencyKey, invoice.bcnOfficialRate, invoice.commercialRate, invoice.totalUsd],
    for (final item in ordered(items, (item) => item.id)) ['item', item.id, item.invoiceId, item.productId, item.productName, item.quantity, item.unitPrice, item.originalTaxRate, item.appliedTaxRate, item.taxAmount, item.total, item.discount, item.variantId, item.notes, item.recipeVersionId, item.originInvoiceItemId],
    for (final modifier in ordered(modifiers, (modifier) => modifier.id)) ['modifier', modifier.id, modifier.invoiceItemId, modifier.name, modifier.extraPrice],
    for (final payment in ordered(payments, (payment) => payment.id)) ['payment', payment.id, payment.invoiceId, payment.method, payment.amount, payment.currency, payment.exchangeRate, payment.amountNio, payment.changeGiven, payment.changeCurrency, payment.voucherCode, payment.cardBrand, payment.cardType, payment.bankPos, payment.reconciliationStatus, payment.last4, payment.batchNumber, payment.reconciledAt, payment.reconciledByUserId, payment.createdAt],
    for (final movement in ordered(movements, (movement) => movement.id)) ['movement', movement.id, movement.insumoId, movement.type, movement.quantity, movement.previousStock, movement.newStock, movement.timestamp, movement.reason, movement.userId, movement.unitCostNio, movement.sourceDocumentType, movement.sourceDocumentId, movement.originMovementId, movement.originInvoiceItemId, movement.batch_deductions, movement.estadoCosteo, movement.intentosCount, movement.bloqueoMotivo, movement.autorizadoPorUsuarioId, movement.fechaAutorizacion],
    ['fulfillment', fulfillment.id, fulfillment.tenantId, fulfillment.saleId, fulfillment.topologySnapshotId, fulfillment.topologyRevision, fulfillment.channel, fulfillment.routeState, fulfillment.deliveryState, fulfillment.linesPayload],
    for (final job in ordered(printJobs, (job) => job.id)) ['print', job.id, job.tenantId, job.fulfillmentId, job.documentKind, job.sequence, job.payload, job.state, job.retryCount, job.idempotencyKey],
    ['outbox', outbox.eventId, outbox.tenantId, outbox.deviceId, outbox.sourceSequence, outbox.aggregateType, outbox.aggregateId, outbox.idempotencyKey, outbox.topologyRevision, outbox.state, outbox.attempts],
  ];
  return sha256.convert(utf8.encode(jsonEncode(canonical))).toString();
}
