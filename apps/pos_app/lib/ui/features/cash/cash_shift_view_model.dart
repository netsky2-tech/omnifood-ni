import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';
import '../../../data/database/app_database.dart';
import '../../../data/daos/sales/cashier_session_dao.dart';
import '../../../data/daos/sales/cash_movement_dao.dart';
import '../../../data/daos/sales/payment_dao.dart';
import '../../../data/models/sales/cashier_session_entity.dart';
import '../../../data/models/sales/cash_movement_entity.dart';
import '../../../domain/models/sales/cart_item.dart';
import '../../../domain/models/sales/hold_ticket.dart';
import '../../../domain/models/user.dart';
import '../../../domain/repositories/audit_repository.dart';
import '../../../domain/repositories/auth_repository.dart';
import '../../../domain/services/licensing/offline_license_service.dart';
import '../../../domain/services/sales/table_order_service.dart';
import '../../../domain/services/sales/waiter_settlement_service.dart';

class CashShiftViewModel extends ChangeNotifier {
  final CashierSessionDao sessionDao;
  final CashMovementDao movementDao;
  final PaymentDao? paymentDao;
  final String currentUserId;
  final String currentUserName;
  final String currentTerminalId;

  /// Issue #552: when provided, the acting user id is resolved from the
  /// identity source at action time (same per-action resolution the sale
  /// path uses via AuthRepository.getCurrentUser) instead of trusting a
  /// hard-coded literal captured at construction.
  final AuthRepository? authRepository;
  final AuditRepository? auditRepository;
  final OfflineLicenseService? licenseService;
  UserRole? _currentUserRole;

  /// Issue #940: all open cashier sessions on this terminal. Allows
  /// supervisor surfaces to see and close orphaned shifts from previous
  /// operators.
  List<CashierSessionEntity> _openTerminalShifts = [];
  List<CashierSessionEntity> get openTerminalShifts => _openTerminalShifts;
  bool get hasOrphanShifts =>
      _openTerminalShifts.any((s) => s.id != _activeShift?.id);
  List<CashierSessionEntity> get orphanShifts =>
      _openTerminalShifts.where((s) => s.id != _activeShift?.id).toList();

  /// T8 (cuentas abiertas, INV-16.5): loads THIS device's open accounts
  /// (hold tickets). Optional and null on the plain constructor — an
  /// unwired VM defaults to "no open accounts" so isolated harnesses that
  /// mock DAOs keep closing normally. `fromDatabase` wires it to the same
  /// `TableOrderService.getAllOpenOrders()` source the held-accounts UI
  /// uses: one source of truth for the close gate and the Corte X.
  final Future<List<HoldTicket>> Function()? openAccountsLoader;

  /// Open accounts as of the last verified read; exposed for the UI block
  /// dialog and the Corte X line. The close NEVER trusts this — it
  /// re-queries.
  ///
  /// Fail-closed representation (R1-stale-open-accounts-init, native
  /// review slice F5): `null` means the state could NOT be verified — no
  /// loader wired, or the last read failed. Null is never treated as
  /// "no open accounts"; [hasOpenAccounts] reports true and the close
  /// refuses, so a failed or unwired read can never vouch for a clear
  /// drawer the way a successful empty read does.
  List<HoldTicket>? _openAccounts;

  CashierSessionEntity? _activeShift;
  CashierSessionEntity? _lastClosedShift;
  List<CashMovementEntity> _movements = [];
  int _pendingVouchersCount = 0;
  // Issue #529: net cash-sales totals for the active shift, cached by
  // [refreshSalesCash] and recomputed freshly at close time. `_activeShift`
  // keeps its base expected figure (opening float + manual movements);
  // the sales cash rides on top via [effectiveExpectedNio/Usd].
  double _salesCashNio = 0.0;
  double _salesCashUsd = 0.0;
  bool _isLoading = false;
  String? _errorMessage;

  CashShiftViewModel({
    required this.sessionDao,
    required this.movementDao,
    this.paymentDao,
    this.auditRepository,
    // Issue #552: no longer required — callers SHOULD inject authRepository
    // and let the identity source provide the acting user id. Kept as a
    // fallback for direct constructions (widget tests, isolated harnesses).
    this.currentUserId = '',
    this.currentUserName = 'Cajero',
    this.currentTerminalId = 'term-main',
    this.authRepository,
    UserRole? currentUserRole,
    this.openAccountsLoader,
    this.licenseService,
  }) : _currentUserRole = currentUserRole;

  factory CashShiftViewModel.fromDatabase({
    required AppDatabase database,
    String currentUserId = '',
    String currentUserName = 'Cajero',
    // D-15 (JD-A-002): identical default to SaleViewModel's
    // effectiveTerminalId — both session openers must resolve the same
    // terminal or the void guard's scoped session lookup never matches.
    String currentTerminalId = 'TERM-01',
    AuthRepository? authRepository,
    AuditRepository? auditRepository,
    UserRole? currentUserRole,
    OfflineLicenseService? licenseService,
  }) {
    return CashShiftViewModel(
      sessionDao: database.cashierSessionDao,
      movementDao: database.cashMovementDao,
      paymentDao: database.paymentDao,
      auditRepository: auditRepository,
      currentUserId: currentUserId,
      currentUserName: currentUserName,
      currentTerminalId: currentTerminalId,
      authRepository: authRepository,
      currentUserRole: currentUserRole,
      // T8: least invasive seam — the database is already here, so the
      // loader is built from it. Hold tickets never sync (no references in
      // sync_service), so this list is this device's own accounts.
      openAccountsLoader: () => TableOrderService(database).getAllOpenOrders(),
      licenseService: licenseService,
    );
  }

  /// Issue #552: resolves the acting user id. The injected identity source
  /// wins; when it reports no logged-in user, there IS no acting user (the
  /// caller must refuse identity-stamped operations). Falls back to the
  /// constructor value only when no identity source was injected.
  Future<String?> _actingUserId() async {
    final repo = authRepository;
    if (repo != null) {
      final user = await repo.getCurrentUser();
      return user?.id;
    }
    return currentUserId.isNotEmpty ? currentUserId : null;
  }

  /// Round-2 F-5b: the ACTING user's display name, resolved the same way as
  /// [_actingUserId] (the injected identity source wins; the constructor
  /// value is only a fallback). The shift snapshots it at open time.
  Future<String> _actingUserName() async {
    final repo = authRepository;
    if (repo != null) {
      final user = await repo.getCurrentUser();
      final name = user?.name.trim();
      if (name != null && name.isNotEmpty) return name;
    }
    return currentUserName;
  }

  /// Resolves the acting user id at ACTION time — same semantics as
  /// [_actingUserId], exposed publicly for identity-stamped sub-flows
  /// (voucher reconciliation): the injected identity source wins; when it
  /// reports no logged-in user there IS no acting user; the constructor
  /// value is only a fallback when no identity source was injected.
  Future<String?> resolveActingUserId() => _actingUserId();

  CashierSessionEntity? get activeShift => _activeShift;
  CashierSessionEntity? get lastClosedShift => _lastClosedShift;

  /// Issue #529: what the drawer SHOULD contain right now —
  /// opening float + manual movements (already tracked by
  /// `_activeShift.expectedNio/Usd`) + net cash sales of non-canceled
  /// invoices in the shift. Blind-count variance must be measured against
  /// this, not against the base figure.
  double get effectiveExpectedNio =>
      (_activeShift?.expectedNio ?? 0) + _salesCashNio;
  double get effectiveExpectedUsd =>
      (_activeShift?.expectedUsd ?? 0) + _salesCashUsd;

  bool get hasActiveShift => _activeShift != null && !_activeShift!.isClosed;
  List<CashMovementEntity> get movements => List.unmodifiable(_movements);
  int get pendingVouchersCount => _pendingVouchersCount;
  bool get hasPendingVouchers => _pendingVouchersCount > 0;

  // T8 (cuentas abiertas): UI-facing open-account state. A `null` backing
  // list is UNVERIFIED state (see [_openAccounts]): it renders as no
  // accounts anywhere, but the gates treat it as blocking.
  List<HoldTicket> get openAccounts =>
      List.unmodifiable(_openAccounts ?? const <HoldTicket>[]);
  int get openAccountsCount => _openAccounts?.length ?? 0;

  /// True only when a loader read SUCCEEDED. A failed or unwired read
  /// leaves this false, so the pre-gate can distinguish "verified empty"
  /// from "unknown".
  bool get openAccountsVerified => _openAccounts != null;

  /// Whether the close must block. Unverified state blocks too — a read
  /// we could not make is not a clean answer.
  bool get hasOpenAccounts =>
      !openAccountsVerified || _openAccounts!.isNotEmpty;

  /// Pre-invoice gross of the open accounts (never collected, never
  /// invoiced — hold tickets carry no invoice linkage).
  double get openAccountsTotalNio => (_openAccounts ?? const <HoldTicket>[])
      .fold(
          0.0, (sum, t) => sum + t.items.fold(0.0, (s, i) => s + i.grossAmount));

  bool get isLoading => _isLoading;
  String? get errorMessage => _errorMessage;
  UserRole? get currentUserRole => _currentUserRole;

  void setUserRole(UserRole role) {
    _currentUserRole = role;
    notifyListeners();
  }

  /// Issue #529: sums the net cash collected by NON-canceled invoices of
  /// [shiftId], bucketed per currency. For each cash payment the drawer
  /// gained `amount` in `currency` and lost `changeGiven` in
  /// `change_currency` (change may be given in the other currency, so the
  /// buckets are adjusted independently).
  Future<(double, double)> _computeSalesCashTotals(String shiftId) async {
    final dao = paymentDao;
    if (dao == null) return (0.0, 0.0);
    final cashPayments = await dao.getCashPaymentsForShift(shiftId);
    double nio = 0.0;
    double usd = 0.0;
    for (final p in cashPayments) {
      if (p.currency == 'NIO') {
        nio += p.amount;
      } else if (p.currency == 'USD') {
        usd += p.amount;
      }
      if (p.changeGiven > 0) {
        if (p.changeCurrency == 'USD') {
          usd -= p.changeGiven;
        } else {
          nio -= p.changeGiven;
        }
      }
    }
    return (nio, usd);
  }

  /// Issue #529: re-queries the net cash-sales totals so the effective
  /// expected figures reflect sales recorded after the last [init]. Called
  /// before the blind-count dialog evaluates high variance.
  Future<void> refreshSalesCash() async {
    final shift = _activeShift;
    if (shift == null) {
      _salesCashNio = 0.0;
      _salesCashUsd = 0.0;
      return;
    }
    final totals = await _computeSalesCashTotals(shift.id);
    _salesCashNio = totals.$1;
    _salesCashUsd = totals.$2;
    notifyListeners();
  }

  Future<void> init() async {
    _isLoading = true;
    _errorMessage = null;
    // Fail closed FIRST: until a fresh read proves otherwise the account
    // state is unverified. A failed init must never leave the previous
    // list in place — the UI pre-gate would render it as "no open
    // accounts" and the block could be skipped cosmetically before the
    // close re-checks (R1-stale-open-accounts-init).
    _openAccounts = null;
    notifyListeners();

    try {
      // Issue #552: scope the open-shift lookup to THIS user and terminal.
      final actingUserId = await _actingUserId();
      _activeShift = actingUserId == null
          ? null
          : await sessionDao.getActiveSessionForUserAndTerminal(
              actingUserId,
              currentTerminalId,
            );
      if (_activeShift != null) {
        _movements = await movementDao.getMovementsByShiftId(_activeShift!.id);
        await refreshSalesCash();
      } else {
        _movements = [];
        _salesCashNio = 0.0;
        _salesCashUsd = 0.0;
      }
      // Issue #940: load all open cashier sessions on this terminal to give
      // visibility into orphaned sessions.
      _openTerminalShifts =
          await sessionDao.getOpenSessionsForTerminal(currentTerminalId);
      // T8 (cuentas abiertas): part of the same refresh the close flow
      // performs (showCloseShiftFlow calls init first), so the UI block
      // dialog and the Corte X render the same figure from the same loader.
      // Only a SUCCESSFUL read assigns the list; a throw above leaves the
      // unverified state in place (the catch below records the error).
      _openAccounts =
          openAccountsLoader != null ? await openAccountsLoader!() : null;
      await refreshPendingVouchersCount();
    } catch (e) {
      _errorMessage = 'Error al cargar turno: $e';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> refreshPendingVouchersCount() async {
    if (paymentDao != null) {
      _pendingVouchersCount = (await paymentDao!.countPendingCardPayments()) ?? 0;
      // Issue #74: the re-read above only stored the fresh count — without
      // this notify the badge (cash_shift_view), the 'Vouchers (n)' label
      // and the Corte Z fiscal gate kept rendering the stale value even
      // after a per-voucher refresh while the reconciliation dialog is
      // open. Safe to call from init() too (the finally already notifies).
      notifyListeners();
    }
  }

  Future<bool> openShift({
    required double initialFloatNio,
    required double initialFloatUsd,
    String? notes,
  }) async {
    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      // Issue #552: identity comes from the identity source, mirroring
      // SaleViewModel.openSession's per-action getCurrentUser resolution.
      final actingUserId = await _actingUserId();
      if (actingUserId == null) {
        _errorMessage = 'Debe iniciar sesión para abrir caja.';
        _isLoading = false;
        notifyListeners();
        return false;
      }

      if (_currentUserRole == UserRole.waiter) {
        _errorMessage = 'No tiene permiso para abrir turno de caja.';
        _isLoading = false;
        notifyListeners();
        return false;
      }

      // Issue #1008: verify signed offline license before opening a new shift.
      // Never interrupts an already-open shift or DGI read-only access.
      final licenseEval = licenseService?.evaluate();
      if (licenseEval != null && !licenseEval.isAllowedToOpenShift) {
        _errorMessage = licenseEval.blockingMessage ??
            'No es posible abrir un nuevo turno de caja por estado de licencia.';
        _isLoading = false;
        notifyListeners();
        return false;
      }

      // Issue #552: the duplicate-shift guard is scoped to THIS user and
      // terminal — another cashier's open shift on the same terminal must
      // not block this user from opening their own shift.
      final existing = await sessionDao.getActiveSessionForUserAndTerminal(
        actingUserId,
        currentTerminalId,
      );
      if (existing != null) {
        _errorMessage = 'Ya existe un turno de caja activo en esta terminal.';
        _isLoading = false;
        notifyListeners();
        return false;
      }

      final shiftId = const Uuid().v4();
      final now = DateTime.now().millisecondsSinceEpoch;

      final session = CashierSessionEntity(
        id: shiftId,
        userId: actingUserId,
        // Round-2 F-5b: the Z/X reports render THIS snapshot — the name as it
        // was at the counter — never a lookup that can silently fail.
        cashierName: await _actingUserName(),
        terminalId: currentTerminalId,
        openedAt: now,
        tipoModelo: 'CAJA_CENTRAL',
        openingBalanceNio: initialFloatNio,
        openingBalanceUsd: initialFloatUsd,
        expectedNio: initialFloatNio,
        expectedUsd: initialFloatUsd,
        isClosed: false,
        notes: notes,
        syncStatus: 'pending',
      );

      await sessionDao.insertSession(session);
      _activeShift = session;
      _movements = [];
      _salesCashNio = 0.0;
      _salesCashUsd = 0.0;
      await refreshPendingVouchersCount();
      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _errorMessage = 'Error al abrir turno: $e';
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> recordMovement({
    required String type,
    required double amountNio,
    required double amountUsd,
    required String reason,
    String? authorizedByUserId,
  }) async {
    if (_activeShift == null) {
      _errorMessage = 'No hay turno activo para registrar movimientos.';
      notifyListeners();
      return false;
    }

    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final movementId = const Uuid().v4();
      final now = DateTime.now().millisecondsSinceEpoch;

      final movement = CashMovementEntity(
        id: movementId,
        shiftId: _activeShift!.id,
        terminalId: currentTerminalId,
        type: type,
        amountNio: amountNio,
        amountUsd: amountUsd,
        reason: reason,
        authorizedByUserId: authorizedByUserId,
        timestamp: now,
        syncStatus: 'pending',
      );

      await movementDao.insertMovement(movement);

      final isCredit = type == 'CASH_IN';
      final newExpectedNio = isCredit
          ? _activeShift!.expectedNio + amountNio
          : _activeShift!.expectedNio - amountNio;
      final newExpectedUsd = isCredit
          ? _activeShift!.expectedUsd + amountUsd
          : _activeShift!.expectedUsd - amountUsd;

      final updatedShift = CashierSessionEntity(
        id: _activeShift!.id,
        userId: _activeShift!.userId,
        terminalId: _activeShift!.terminalId,
        openedAt: _activeShift!.openedAt,
        tipoModelo: _activeShift!.tipoModelo,
        closedAt: _activeShift!.closedAt,
        openingBalanceNio: _activeShift!.openingBalanceNio,
        openingBalanceUsd: _activeShift!.openingBalanceUsd,
        closingCountedNio: _activeShift!.closingCountedNio,
        closingCountedUsd: _activeShift!.closingCountedUsd,
        expectedNio: newExpectedNio,
        expectedUsd: newExpectedUsd,
        differenceNio: _activeShift!.differenceNio,
        differenceUsd: _activeShift!.differenceUsd,
        zReportSequence: _activeShift!.zReportSequence,
        isClosed: _activeShift!.isClosed,
        supervisorId: _activeShift!.supervisorId,
        notes: _activeShift!.notes,
        syncStatus: 'pending',
      );

      await sessionDao.updateSession(updatedShift);
      _activeShift = updatedShift;
      _movements = await movementDao.getMovementsByShiftId(_activeShift!.id);

      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _errorMessage = 'Error al registrar movimiento: $e';
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> closeShiftWithBlindCount({
    required double countedNio,
    required double countedUsd,
    String? notes,
    String? supervisorId,
  }) async {
    if (_activeShift == null) {
      _errorMessage = 'No hay turno activo para cerrar.';
      notifyListeners();
      return false;
    }

    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    // T8 (INV-16.5): hard block — the shift cannot close while open
    // accounts exist. Deliberate gate order: open accounts BEFORE pending
    // vouchers, because resolving a tab paid by card creates a pending
    // voucher — the operator clears accounts first and then reconciles the
    // vouchers that action produced.
    //
    // Re-queried HERE, fresh, not trusting the figure the dialog rendered
    // (same freshness argument as the sales-cash re-query inside the try
    // below): an account parked after the last refresh must still block.
    // A blocked close writes NOTHING and consumes no Z number (the
    // sequence is computed after every gate has passed).
    //
    // Fail closed on the wiring itself (R1-open-gate-default / R2-001):
    // an unwired loader cannot verify accounts, so it can never declare
    // "there are no open accounts" — only an explicit empty loader answer
    // may. A fiscal gate must not depend on whether a constructor
    // argument was passed.
    final loader = openAccountsLoader;
    if (loader == null) {
      _isLoading = false;
      _errorMessage =
          'No se pudieron verificar las cuentas abiertas. No se puede emitir el Corte Z Fiscal.';
      notifyListeners();
      return false;
    }
    List<HoldTicket> accounts;
    try {
      accounts = await loader();
    } catch (e) {
      // Fail closed: if the accounts cannot be verified, do not close.
      _isLoading = false;
      _errorMessage = 'No se pudieron verificar las cuentas abiertas: $e';
      notifyListeners();
      return false;
    }
    _openAccounts = accounts;
    if (accounts.isNotEmpty) {
      _isLoading = false;
      _errorMessage =
          'Existen ${accounts.length} cuentas abiertas. Debe cobrarlas o abandonarlas en Ventas en Espera antes de emitir el Corte Z Fiscal.';
      notifyListeners();
      throw OpenTablesPendingException(
        accounts.map((a) => a.name).toList(),
        openAccounts: accounts,
      );
    }

    try {
      // Invariante Fiscal DGI: No emitir Corte Z con vouchers pendientes
      if (paymentDao != null) {
        final pendingCount = (await paymentDao!.countPendingCardPayments()) ?? 0;
        _pendingVouchersCount = pendingCount;
        if (pendingCount > 0) {
          // Round-2 F-5a: one voucher is not "Existen 1 vouchers".
          _errorMessage =
              '${pendingCount == 1 ? 'Existe 1 voucher de tarjeta pendiente' : 'Existen $pendingCount vouchers de tarjeta pendientes'} de conciliar. Debe conciliar todos los vouchers antes de emitir el Corte Z Fiscal.';
          _isLoading = false;
          notifyListeners();
          return false;
        }
      }

      final now = DateTime.now().millisecondsSinceEpoch;
      final closedCount = (await sessionDao.countClosedSessions()) ?? 0;
      final zSequence = closedCount + 1;

      // Issue #529: expected cash includes the net cash sales of
      // non-canceled invoices in this shift, re-queried at close time so
      // sales recorded after the last refresh are not lost. Voiding a paid
      // invoice drops its cash from this sum automatically.
      final salesTotals = await _computeSalesCashTotals(_activeShift!.id);
      final effectiveExpectedNio = _activeShift!.expectedNio + salesTotals.$1;
      final effectiveExpectedUsd = _activeShift!.expectedUsd + salesTotals.$2;

      final diffNio = countedNio - effectiveExpectedNio;
      final diffUsd = countedUsd - effectiveExpectedUsd;

      final closedShift = CashierSessionEntity(
        id: _activeShift!.id,
        userId: _activeShift!.userId,
        terminalId: _activeShift!.terminalId,
        openedAt: _activeShift!.openedAt,
        tipoModelo: _activeShift!.tipoModelo,
        closedAt: now,
        openingBalanceNio: _activeShift!.openingBalanceNio,
        openingBalanceUsd: _activeShift!.openingBalanceUsd,
        closingCountedNio: countedNio,
        closingCountedUsd: countedUsd,
        expectedNio: effectiveExpectedNio,
        expectedUsd: effectiveExpectedUsd,
        differenceNio: diffNio,
        differenceUsd: diffUsd,
        zReportSequence: zSequence,
        isClosed: true,
        supervisorId: supervisorId,
        notes: notes ?? _activeShift!.notes,
        syncStatus: 'pending',
      );

      await sessionDao.updateSession(closedShift);
      _lastClosedShift = closedShift;
      _activeShift = null;
      _movements = [];
      _salesCashNio = 0.0;
      _salesCashUsd = 0.0;

      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _errorMessage = 'Error al cerrar turno: $e';
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  /// Issue #940: allows an authorized supervisor (Owner or Manager) to audit
  /// and close an orphaned or stuck cashier session on this terminal.
  /// Requires a non-empty reason, emits the CRITICAL forensic event
  /// [ADMINISTRATIVE_CLOSE_ORPHAN_SHIFT], computes Z sequence, re-queries
  /// cash sales, and records the supervisor and administrative note.
  Future<bool> closeOrphanShift({
    required String shiftId,
    required String reason,
    required double countedNio,
    required double countedUsd,
    String? notes,
    String? supervisorId,
  }) async {
    final trimmedReason = reason.trim();
    if (trimmedReason.isEmpty) {
      _errorMessage = 'Debe ingresar un motivo para el cierre administrativo.';
      notifyListeners();
      return false;
    }

    final isAuthorizedRole = _currentUserRole == UserRole.owner ||
        _currentUserRole == UserRole.manager;
    if (!isAuthorizedRole) {
      _errorMessage = 'Solo un supervisor o dueño puede cerrar turnos huérfanos.';
      notifyListeners();
      return false;
    }

    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final shift = await sessionDao.getSessionById(shiftId);
      if (shift == null || shift.isClosed) {
        _errorMessage = 'El turno no existe o ya fue cerrado.';
        _isLoading = false;
        notifyListeners();
        return false;
      }

      final actingSupervisor =
          supervisorId ?? await _actingUserId() ?? currentUserId;
      final now = DateTime.now().millisecondsSinceEpoch;
      final closedCount = (await sessionDao.countClosedSessions()) ?? 0;
      final zSequence = closedCount + 1;

      final salesTotals = await _computeSalesCashTotals(shift.id);
      final effectiveExpectedNio = shift.expectedNio + salesTotals.$1;
      final effectiveExpectedUsd = shift.expectedUsd + salesTotals.$2;

      final diffNio = countedNio - effectiveExpectedNio;
      final diffUsd = countedUsd - effectiveExpectedUsd;

      final adminNote = notes != null && notes.trim().isNotEmpty
          ? '[CIERRE ADMINISTRATIVO] Motivo: $trimmedReason - ${notes.trim()}'
          : '[CIERRE ADMINISTRATIVO] Motivo: $trimmedReason';

      final closedShift = CashierSessionEntity(
        id: shift.id,
        userId: shift.userId,
        cashierName: shift.cashierName,
        terminalId: shift.terminalId,
        openedAt: shift.openedAt,
        tipoModelo: shift.tipoModelo,
        closedAt: now,
        openingBalanceNio: shift.openingBalanceNio,
        openingBalanceUsd: shift.openingBalanceUsd,
        closingCountedNio: countedNio,
        closingCountedUsd: countedUsd,
        expectedNio: effectiveExpectedNio,
        expectedUsd: effectiveExpectedUsd,
        differenceNio: diffNio,
        differenceUsd: diffUsd,
        zReportSequence: zSequence,
        isClosed: true,
        supervisorId: actingSupervisor,
        notes: adminNote,
        syncStatus: 'pending',
      );

      await sessionDao.updateSession(closedShift);
      _lastClosedShift = closedShift;

      if (_activeShift?.id == shift.id) {
        _activeShift = null;
        _movements = [];
        _salesCashNio = 0.0;
        _salesCashUsd = 0.0;
      }

      final audit = auditRepository;
      if (audit != null) {
        try {
          await audit.logForensic(
            'ADMINISTRATIVE_CLOSE_ORPHAN_SHIFT',
            metodoAutorizacion: 'SUPERVISOR_OVERRIDE',
            usuarioAutorizadorId: actingSupervisor,
            metadata: jsonEncode({
              'action': 'administrative_close_orphan_shift',
              'shift_id': shift.id,
              'terminal_id': shift.terminalId,
              'original_user_id': shift.userId,
              'supervisor_id': actingSupervisor,
              'reason': trimmedReason,
              'counted_nio': countedNio,
              'counted_usd': countedUsd,
              'diff_nio': diffNio,
              'diff_usd': diffUsd,
              'z_sequence': zSequence,
            }),
          );
        } catch (_) {
          // Forensic log failure must not crash the completed close
        }
      }

      _openTerminalShifts =
          await sessionDao.getOpenSessionsForTerminal(currentTerminalId);
      _isLoading = false;
      notifyListeners();
      return true;
    } catch (e) {
      _errorMessage = 'Error al cerrar turno huérfano: $e';
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  /// Issue #943: Allows a supervisor (Owner or Manager) to perform a bulk
  /// administrative sanitization of all orphaned shifts on this terminal.
  /// Iterates through every orphan shift (open sessions not belonging to the
  /// active shift of the current user), generates consecutive Z reports,
  /// writes individual CRITICAL forensic audit events, sets is_closed=true
  /// and sync_status='pending' so each shift converges cleanly.
  ///
  /// Idempotent: If run when no orphan shifts exist, touches 0 rows and returns 0.
  Future<int> sanitizeAllOrphanShifts({
    required String reason,
    String? supervisorId,
  }) async {
    final trimmedReason = reason.trim();
    if (trimmedReason.length < 4) {
      _errorMessage =
          'Ingrese un motivo descriptivo para el saneamiento (mínimo 4 caracteres).';
      notifyListeners();
      return 0;
    }

    final isAuthorizedRole = _currentUserRole == UserRole.owner ||
        _currentUserRole == UserRole.manager;
    if (!isAuthorizedRole) {
      _errorMessage = 'Solo un supervisor o dueño puede sanear turnos huérfanos.';
      notifyListeners();
      return 0;
    }

    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      _openTerminalShifts =
          await sessionDao.getOpenSessionsForTerminal(currentTerminalId);
      final orphans = List<CashierSessionEntity>.from(orphanShifts);

      if (orphans.isEmpty) {
        _isLoading = false;
        notifyListeners();
        return 0;
      }

      // Sort chronologically so older historical shifts get earlier Z report sequences
      orphans.sort((a, b) => a.openedAt.compareTo(b.openedAt));

      final actingSupervisor =
          supervisorId ?? await _actingUserId() ?? currentUserId;
      int sanitizedCount = 0;

      for (final orphan in orphans) {
        final salesTotals = await _computeSalesCashTotals(orphan.id);
        final effectiveExpectedNio = orphan.expectedNio + salesTotals.$1;
        final effectiveExpectedUsd = orphan.expectedUsd + salesTotals.$2;

        final countedNio = effectiveExpectedNio;
        final countedUsd = effectiveExpectedUsd;

        final now = DateTime.now().millisecondsSinceEpoch;
        final closedCount = (await sessionDao.countClosedSessions()) ?? 0;
        final zSequence = closedCount + 1;

        final adminNote =
            '[SANEAMIENTO ADMINISTRATIVO #943] Motivo: $trimmedReason';

        final closedShift = CashierSessionEntity(
          id: orphan.id,
          userId: orphan.userId,
          cashierName: orphan.cashierName,
          terminalId: orphan.terminalId,
          openedAt: orphan.openedAt,
          tipoModelo: orphan.tipoModelo,
          closedAt: now,
          openingBalanceNio: orphan.openingBalanceNio,
          openingBalanceUsd: orphan.openingBalanceUsd,
          closingCountedNio: countedNio,
          closingCountedUsd: countedUsd,
          expectedNio: effectiveExpectedNio,
          expectedUsd: effectiveExpectedUsd,
          differenceNio: 0.0,
          differenceUsd: 0.0,
          zReportSequence: zSequence,
          isClosed: true,
          supervisorId: actingSupervisor,
          notes: adminNote,
          syncStatus: 'pending',
        );

        await sessionDao.updateSession(closedShift);
        _lastClosedShift = closedShift;

        final audit = auditRepository;
        if (audit != null) {
          try {
            await audit.logForensic(
              'ADMINISTRATIVE_CLOSE_ORPHAN_SHIFT',
              metodoAutorizacion: 'SUPERVISOR_OVERRIDE',
              usuarioAutorizadorId: actingSupervisor,
              metadata: jsonEncode({
                'action': 'bulk_orphan_shift_sanitization',
                'shift_id': orphan.id,
                'terminal_id': orphan.terminalId,
                'original_user_id': orphan.userId,
                'supervisor_id': actingSupervisor,
                'reason': trimmedReason,
                'counted_nio': countedNio,
                'counted_usd': countedUsd,
                'diff_nio': 0.0,
                'diff_usd': 0.0,
                'z_sequence': zSequence,
              }),
            );
          } catch (_) {}
        }

        sanitizedCount++;
      }

      _openTerminalShifts =
          await sessionDao.getOpenSessionsForTerminal(currentTerminalId);
      _isLoading = false;
      notifyListeners();
      return sanitizedCount;
    } catch (e) {
      _errorMessage = 'Error al sanear turnos huérfanos: $e';
      _isLoading = false;
      notifyListeners();
      return 0;
    }
  }
}
