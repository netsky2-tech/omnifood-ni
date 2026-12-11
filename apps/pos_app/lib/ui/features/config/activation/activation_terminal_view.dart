import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/localization/label_map.dart';
import '../../../../data/database/app_database.dart';
import '../../../../data/models/activation/activation_check_result_local_entity.dart';
import '../../../../data/services/sync_service.dart';
import 'activation_session_view_model.dart';

/// Read-only snapshot of the tenant's local fiscal series configuration,
/// as persisted in `local_configs`. Raw values exactly as stored: null means
/// the config row is absent, a blank prefix is the legitimate D-21 pure
/// numeric consecutive. The view derives the operator-facing consequence
/// from this snapshot; it never writes configuration.
class ActivationFiscalSeriesSnapshot {
  /// Raw `dgi_prefix` value (null when the row is absent).
  final String? prefix;

  /// Raw `dgi_current_number` value (null when the row is absent).
  final String? currentNumber;

  /// Raw `dgi_cloud_highest_sequence` value (null when the row is absent).
  final String? cloudHighestSequence;

  /// Number of the last locally persisted invoice, exactly as stored (null
  /// when no invoice exists). Mirrors what the DGI numbering service reads
  /// through `_resolveNextSequence` (D-18): the persisted folio is
  /// authoritative over a lagging config cursor, so the notice cannot show
  /// the folio the service will actually emit without it.
  final String? lastInvoiceNumber;

  const ActivationFiscalSeriesSnapshot({
    this.prefix,
    this.currentNumber,
    this.cloudHighestSequence,
    this.lastInvoiceNumber,
  });
}

/// Best-effort, read-only loader for the fiscal series snapshot. Failures
/// are reported to the caller as thrown errors; the screen degrades to a
/// generic warning and never blocks the phase.
typedef ActivationFiscalSeriesLoader
    = Future<ActivationFiscalSeriesSnapshot> Function();

/// Guided terminal-activation screen: an operator completes activation from
/// the terminal itself, phase by phase, driven entirely by the injected
/// [ActivationSessionViewModel]. This surface renders exactly what the view
/// model exposes — it never recomputes checks, never fabricates statuses and
/// never calls the session service directly.
class ActivationTerminalView extends StatefulWidget {
  /// Injectable read-only fiscal series loader (tests inject here; the
  /// default reads the local `local_configs` table). Informational only:
  /// a failing load degrades to a generic warning and never blocks a phase.
  final ActivationFiscalSeriesLoader? loadFiscalSeries;

  const ActivationTerminalView({super.key, this.loadFiscalSeries});

  @override
  State<ActivationTerminalView> createState() =>
      _ActivationTerminalViewState();
}

class _ActivationTerminalViewState extends State<ActivationTerminalView> {
  final TextEditingController _pinController = TextEditingController();

  /// Screen-local flag covering only the initial prepare() round-trip.
  /// Phase ordering, outcomes and refusals live in the view model and in the
  /// session; this flag never gates a phase action.
  bool _isPreparing = true;

  /// Fiscal series snapshot for the phase 2 consequence notice. Null with
  /// [_fiscalSeriesLoadFailed] false means still loading (render nothing);
  /// null with the flag true means the read failed (generic warning).
  ActivationFiscalSeriesSnapshot? _fiscalSeries;
  bool _fiscalSeriesLoadFailed = false;

  @override
  void initState() {
    super.initState();
    // prepare() notifies synchronously; defer it so the first build completes.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _prepare();
      }
    });
  }

  Future<void> _prepare() async {
    final viewModel = context.read<ActivationSessionViewModel>();
    setState(() => _isPreparing = true);
    await viewModel.prepare();
    await _loadFiscalSeries();
    if (mounted) {
      setState(() => _isPreparing = false);
    }
  }

  /// Best-effort read of the local fiscal series. Any failure degrades to
  /// the generic warning; it never crashes the screen and never gates a
  /// phase action.
  Future<void> _loadFiscalSeries() async {
    try {
      final loader =
          widget.loadFiscalSeries ?? _loadFiscalSeriesFromLocalConfig;
      final snapshot = await loader();
      if (!mounted) return;
      setState(() {
        _fiscalSeries = snapshot;
        _fiscalSeriesLoadFailed = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _fiscalSeries = null;
        _fiscalSeriesLoadFailed = true;
      });
    }
  }

  Future<ActivationFiscalSeriesSnapshot>
      _loadFiscalSeriesFromLocalConfig() async {
    final dao = context.read<AppDatabase>().localConfigDao;
    final prefix = await dao.getConfigByKey('dgi_prefix');
    final current = await dao.getConfigByKey('dgi_current_number');
    final cloudHighest =
        await dao.getConfigByKey('dgi_cloud_highest_sequence');
    // D-18: the last persisted invoice is authoritative over a lagging
    // `dgi_current_number` cursor (crash between print and cursor save),
    // so the notice must carry it to derive the real next folio.
    final lastInvoice =
        await context.read<AppDatabase>().invoiceDao.getLastInvoice();
    return ActivationFiscalSeriesSnapshot(
      prefix: prefix?.value,
      currentNumber: current?.value,
      cloudHighestSequence: cloudHighest?.value,
      lastInvoiceNumber: lastInvoice?.number,
    );
  }

  @override
  void dispose() {
    _pinController.dispose();
    super.dispose();
  }

  void _exitWizard(BuildContext context) {
    if (Navigator.of(context).canPop()) {
      Navigator.of(context).pop();
    } else {
      Navigator.of(context).pushReplacementNamed('/home');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Activar Terminal'),
        actions: [
          TextButton.icon(
            key: const Key('activation_exit_button'),
            onPressed: () => _exitWizard(context),
            icon: const Icon(Icons.exit_to_app),
            label: const Text('Salir'),
          ),
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _isPreparing ? null : _prepare,
            tooltip: 'Reintentar preparación',
          ),
        ],
      ),
      body: Consumer<ActivationSessionViewModel>(
        builder: (context, viewModel, child) {
          if (_isPreparing) {
            return const Center(child: CircularProgressIndicator());
          }

          // Activation already completed: show success screen with redirect.
          // Check both the attempt status AND the reconnect result — after
          // phase 3 PASS the attempt row may not be refreshed yet.
          final attemptStatus = viewModel.attempt?.localStatus;
          final reconnectStatus = viewModel.reconnectSyncResult?.attemptStatus;
          if (attemptStatus == 'ACTIVATED' ||
              attemptStatus == 'ACTIVATED_WITH_WARNING' ||
              reconnectStatus == 'ACTIVATED' ||
              reconnectStatus == 'ACTIVATED_WITH_WARNING') {
            final finalStatus =
                (attemptStatus == 'ACTIVATED' || attemptStatus == 'ACTIVATED_WITH_WARNING')
                    ? attemptStatus!
                    : reconnectStatus!;
            return _buildActivationComplete(context, finalStatus);
          }

          return SingleChildScrollView(
            padding: const EdgeInsets.all(16.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _buildPreparationCard(context, viewModel),
                if (viewModel.isAttemptFailed ||
                    viewModel.blockerCode == 'NO_ACTIVE_ATTEMPT') ...[
                  const SizedBox(height: 16),
                  _buildFailedRecoveryCard(context, viewModel),
                ],
                const SizedBox(height: 16),
                _buildPreOfflineCard(context, viewModel),
                const SizedBox(height: 16),
                _buildControlledSaleCard(context, viewModel),
                const SizedBox(height: 16),
                _buildReconnectCard(context, viewModel),
                if (viewModel.errorMessage != null &&
                    viewModel.errorMessage!.trim().isNotEmpty &&
                    !_isErrorAlreadyRenderedInBlockers(viewModel)) ...[
                  const SizedBox(height: 16),
                  _buildErrorCard(context, viewModel.errorMessage!),
                ],
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  key: const Key('activation_exit_resume_button'),
                  onPressed: () => _exitWizard(context),
                  icon: const Icon(Icons.exit_to_app),
                  label: const Text('Salir y continuar después'),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  /// Shown when the attempt is already ACTIVATED or ACTIVATED_WITH_WARNING.
  /// Gives the operator a clear completion state and a path back to the POS
  /// instead of re-showing phase cards that would hit status guards.
  Widget _buildActivationComplete(BuildContext context, String status) {
    final isWarning = status == 'ACTIVATED_WITH_WARNING';
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              isWarning ? Icons.check_circle_outline : Icons.check_circle,
              size: 80,
              color: isWarning ? Colors.amber : Colors.green,
            ),
            const SizedBox(height: 24),
            Text(
              isWarning ? 'Activado con advertencia' : 'Terminal activado',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.bold,
                  ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 12),
            Text(
              isWarning
                  ? 'La activación se completó con una advertencia menor. '
                      'La terminal está lista para operar.'
                  : 'La activación se completó correctamente. '
                      'La terminal está lista para operar.',
              style: Theme.of(context).textTheme.bodyMedium,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 32),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                key: const Key('go_to_pos_button'),
                onPressed: () {
                  // Trigger an immediate sync so the fresh terminal
                  // credentials and any pending outbox items are
                  // propagated to cloud as soon as the POS screen
                  // loads (the periodic 5-minute timer is too slow
                  // for post-activation readiness).
                  context.read<SyncService>().triggerManualSync();
                  Navigator.of(context).pushReplacementNamed('/home');
                },
                icon: const Icon(Icons.point_of_sale),
                label: const Text('Ir al POS'),
                style: ElevatedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 32,
                    vertical: 16,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Preparation outcome: either the resolved attempt (terminal id and
  /// status) or the blocker with its code and human message, exactly as
  /// prepare() reported them.
  Widget _buildPreparationCard(
    BuildContext context,
    ActivationSessionViewModel viewModel,
  ) {
    final attempt = viewModel.attempt;
    final blockerCode = viewModel.blockerCode;
    final blockerMessage = viewModel.blockerMessage;

    return Card(
      key: const Key('activation_preparation_card'),
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Preparación de la activación',
              style: Theme.of(context).textTheme.titleMedium
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            if (blockerCode != null) ...[
              Row(
                children: [
                  Icon(Icons.block, color: Colors.red.shade700, size: 20),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      localize(blockerCode, kActivationBlockerLabels),
                      key: const Key('activation_blocker_code'),
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontFamily: 'monospace',
                        color: Colors.red.shade700,
                      ),
                    ),
                  ),
                ],
              ),
              if (blockerMessage != null) ...[
                const SizedBox(height: 4),
                Text(
                  blockerMessage,
                  key: const Key('activation_blocker_message'),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ] else if (viewModel.isPrepared && attempt != null) ...[
              Row(
                children: [
                  Icon(Icons.verified_outlined,
                      color: Colors.green.shade700, size: 20),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      attempt.candidateTerminalId,
                      key: const Key('activation_terminal_id'),
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                            fontFamily: 'monospace',
                          ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'Estado del intento',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              Text(
                localize(attempt.localStatus, kActivationAttemptStatusLabels),
                key: const Key('activation_attempt_status'),
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
              ),
            ] else ...[
              Text(
                'No hay un intento de activación resuelto para esta terminal.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Phase 1: pre-offline checks. Requires the operator's authorized PIN
  /// entered on screen; the field is obscured and never prefilled. While the
  /// phase has not succeeded — including after a failure — the field stays
  /// available with a cleared value so the operator can fix the cause and
  /// retry with a fresh entry. Once the phase has succeeded the field is no
  /// longer needed and is hidden. The entered PIN is cleared when a run
  /// starts and is never logged, persisted or re-displayed.
  Widget _buildPreOfflineCard(
    BuildContext context,
    ActivationSessionViewModel viewModel,
  ) {
    final outcome = viewModel.preOfflineChecksSucceeded;
    final checks = viewModel.preOfflineChecksResult?.checks ?? const {};
    final blockers = viewModel.preOfflineChecksResult?.blockers ?? const [];
    final pinVisible =
        viewModel.isPrepared && !viewModel.isAttemptFailed && outcome != true;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Fase 1 · Verificaciones previas (sin conexión)',
              style: Theme.of(context).textTheme.titleMedium
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 4),
            Text(
              'Comprueba localmente la identidad de la terminal, la '
              'configuración requerida, el usuario autorizado con su PIN, '
              'la impresora y la durabilidad de la base de datos local.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            if (pinVisible) ...[
              TextField(
                key: const Key('activation_pin_field'),
                controller: _pinController,
                obscureText: true,
                obscuringCharacter: '•',
                keyboardType: TextInputType.number,
                autocorrect: false,
                enableSuggestions: false,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  labelText: 'PIN autorizado',
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  key: const Key('run_pre_offline_button'),
                  onPressed: viewModel
                              .isPhaseLoading(
                                  ActivationSessionPhase.preOfflineChecks) ||
                          _pinController.text.trim().isEmpty
                      ? null
                      : () {
                          // Capture the PIN for this single call and clear the
                          // field immediately: the screen never retains the
                          // credential, not even while the phase runs.
                          final pin = _pinController.text;
                          _pinController.clear();
                          setState(() {});
                          viewModel.runPreOfflineChecks(
                            authorizedUserPin: pin,
                          );
                        },
                  child: viewModel.isPhaseLoading(
                          ActivationSessionPhase.preOfflineChecks)
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Ejecutar verificaciones previas'),
                ),
              ),
            ],
            if (checks.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                'Verificaciones reportadas',
                style: Theme.of(context).textTheme.titleSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              ...checks.entries
                  .map((entry) => _buildCheckRow(entry.key, entry.value.status)),
              if (_hasSimulatedPrinterEvidence(checks)) ...[
                const SizedBox(height: 8),
                Container(
                  key: const Key('pre_offline_mock_printer_warning'),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.amber.withOpacity(0.12),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Colors.amber.shade700),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        Icons.warning_amber_rounded,
                        color: Colors.amber.shade900,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Impresión simulada (driver mock) — no válida para activación en producción',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: Colors.amber.shade900,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
            if (blockers.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                'Impedimentos reportados',
                style: Theme.of(context).textTheme.titleSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              Text(
                blockers.map(_localizeBlocker).join('\n'),
                key: const Key('pre_offline_blockers'),
                style: TextStyle(
                  color: Colors.red.shade700,
                  fontSize: 13,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Phase 2: the controlled offline verification sale. This sale is
  /// recorded locally and does not need the connection; the reconnect phase
  /// follows it. No connectivity state is claimed or verified here.
  ///
  /// The sale also issues a REAL fiscal document that permanently consumes
  /// one DGI consecutive number. The fiscal consequence notice below states
  /// that irreversibility concretely before the operator triggers the phase:
  /// which folio will be emitted, or the bootstrap warning when no series is
  /// configured yet. The notice is informational only — it never blocks or
  /// disables the phase, which must stay executable fully offline.
  Widget _buildControlledSaleCard(
    BuildContext context,
    ActivationSessionViewModel viewModel,
  ) {
    final result = viewModel.controlledSaleResult;
    final checks = result?.checks ?? const {};
    // Issue #957: contract V2 proves the fiscal sequence without selling, so
    // this phase is never a sale and never produces a ticket.
    final isInvoiceFreeContract =
        (viewModel.attempt?.contractVersion ?? 1) >= 2;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isInvoiceFreeContract
                  ? 'Fase 2 · Verificación fiscal sin venta'
                  : 'Fase 2 · Venta de verificación sin conexión',
              style: Theme.of(context).textTheme.titleMedium
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 4),
            Text(
              isInvoiceFreeContract
                  ? 'La verificación se ejecuta localmente y no necesita '
                      'conexión: comprueba el próximo folio disponible sin '
                      'emitir ninguna factura. Después de esta fase sigue la '
                      'reconexión para enviar la evidencia al backend.'
                  : 'La venta de verificación se registra localmente y no '
                      'necesita conexión. Después de esta fase sigue la '
                      'reconexión para enviar la evidencia al backend.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            _buildFiscalConsequenceNotice(
              context,
              isInvoiceFree: isInvoiceFreeContract,
            ),
            if (result != null) ...[
              if (!isInvoiceFreeContract) ...[
                Text(
                  'Ticket de verificación',
                  style: Theme.of(context).textTheme.titleSmall
                      ?.copyWith(fontWeight: FontWeight.bold),
                ),
                SelectableText(
                  result.verificationTicketId ?? '-',
                  key: const Key('verification_ticket_id'),
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontFamily: 'monospace',
                      ),
                ),
              ],
              const SizedBox(height: 4),
              Text(
                'Estado del intento: '
                '${localize(result.attemptStatus, kActivationAttemptStatusLabels)}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              if (checks.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  'Verificaciones reportadas',
                  style: Theme.of(context).textTheme.titleSmall
                      ?.copyWith(fontWeight: FontWeight.bold),
                ),
                ...checks.entries.map(
                    (entry) => _buildCheckRow(entry.key, entry.value.status)),
              ],
              const SizedBox(height: 12),
            ],
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                key: const Key('run_controlled_sale_button'),
                onPressed: _controlledSaleAction(viewModel),
                child: viewModel.isPhaseLoading(
                        ActivationSessionPhase.controlledOfflineSale)
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(
                        isInvoiceFreeContract
                            ? 'Verificar secuencia fiscal'
                            : 'Ejecutar venta de verificación',
                      ),
              ),
            ),
            if (viewModel.preOfflineChecksSucceeded != true) ...[
              const SizedBox(height: 8),
              Text(
                'Disponible cuando la fase 1 termine correctamente.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontStyle: FontStyle.italic,
                    ),
              ),
            ] else if (_controlledSaleAction(viewModel) == null &&
                !viewModel.isPhaseLoading(
                    ActivationSessionPhase.controlledOfflineSale)) ...[
              const SizedBox(height: 8),
              Text(
                'Fase 2 ya completada. Continúe con la fase 3.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontStyle: FontStyle.italic,
                    ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Informational, never-blocking notice of the phase 2 fiscal
  /// consequence. Series configured → the concrete folio exactly as the DGI
  /// numbering service will emit it (prefix + zero-padded 8-digit number, or
  /// the plain consecutivo when the prefix is blank/absent, D-21). No series
  /// yet → the bootstrap warning: it names the cloud continuation when the
  /// tenant already issued invoices in the cloud, and the authorized-start
  /// risk. Local cursor behind the cloud maximum → the lagging-cursor stop:
  /// the runner refuses the sale until support reconciles the sequence, and
  /// the notice says so before the operator triggers the phase (the folio
  /// line stays the notice's only emitted-number claim, D-18). Unreadable
  /// configuration → a generic warning. In every state the phase remains
  /// executable, including fully offline.
  Widget _buildFiscalConsequenceNotice(
    BuildContext context, {
    bool isInvoiceFree = false,
  }) {
    final snapshot = _fiscalSeries;
    if (snapshot == null && !_fiscalSeriesLoadFailed) {
      // Configuration still loading: render nothing rather than inventing
      // a state the data has not confirmed.
      return const SizedBox.shrink();
    }

    final irreversibleStatement = isInvoiceFree
        ? 'Esta fase NO emite ninguna factura ni consume ningún número '
            'consecutivo DGI. Solo comprueba que el próximo folio disponible '
            'sea correcto; el número no queda tomado hasta que se emita una '
            'venta real.'
        : 'Esta fase emite una factura fiscal real que consume un número '
            'consecutivo DGI de forma permanente: no puede deshacerse ni '
            'reutilizarse.';

    final prefix = snapshot?.prefix?.trim() ?? '';
    final configuredCurrent = snapshot == null
        ? null
        : int.tryParse(snapshot.currentNumber?.trim() ?? '');
    final cloudHighest = snapshot == null
        ? null
        : int.tryParse(snapshot.cloudHighestSequence?.trim() ?? '');

    // Same precedence the DGI numbering service applies in
    // `_resolveNextSequence` (D-18): the last persisted invoice is
    // authoritative — when its extracted sequence is at or past the
    // configured cursor, the next folio is `lastSequence + 1` (a crash
    // between printing and the cursor save leaves the cursor lagging, and
    // a number is never reused); otherwise the cursor wins. A missing
    // invoice, or one whose number has no parseable trailing sequence,
    // degrades to the cursor: the service's own parser yields 0 for it,
    // which can never reach a valid cursor (>= 1).
    // The sequence parser mirrors the service's private
    // `_extractSequenceNumber` exactly: the trailing decimal run of the
    // trimmed number, parsed as int, 0 when absent.
    int? currentNumber;
    if (configuredCurrent != null && configuredCurrent >= 1) {
      currentNumber = configuredCurrent;
      final lastInvoiceNumber = snapshot?.lastInvoiceNumber?.trim() ?? '';
      if (lastInvoiceNumber.isNotEmpty) {
        final match = RegExp(r'(\d+)$').firstMatch(lastInvoiceNumber);
        final lastSequence =
            match == null ? 0 : int.tryParse(match.group(1) ?? '') ?? 0;
        if (lastSequence >= configuredCurrent) {
          currentNumber = lastSequence + 1;
        }
      }
    }

    String? folioText;
    String? bootstrapWarning;
    String? genericWarning;
    String? laggingWarning;
    final showFolio = currentNumber != null && currentNumber >= 1;
    if (showFolio) {
      // Same folio format the numbering service emits: the prefix is
      // optional (D-21) and the consecutivo is zero-padded only when a
      // prefix is present.
      final folio = prefix.isEmpty
          ? '$currentNumber'
          : '$prefix${currentNumber.toString().padLeft(8, '0')}';
      folioText = isInvoiceFree
          ? 'Próximo folio disponible (no se consume): $folio'
          : 'Folio que se emitirá: $folio';
    }

    // Exact mirror of the runner's lag check: with a local series row and a
    // cloud maximum already issued, a local cursor below cloudHighest + 1
    // makes the runner REFUSE the sale (it never self-heals — advancing the
    // cursor would fabricate every number in between, the silent clamp DGI
    // audits flag). The operator must read this stop before triggering the
    // phase. An absent or unparseable cursor reads as 0, exactly like the
    // runner's own parse. The text names the two state numbers but never an
    // emitted folio: the folio line above stays the notice's only
    // emitted-number claim, so the two lines can never disagree when a
    // persisted invoice is ahead of the cloud maximum (D-18).
    final phaseVerb = isInvoiceFree ? 'continuar la activación' : 'vender';
    final cloudMax = cloudHighest ?? 0;
    final hasLocalSeriesRow = snapshot != null && snapshot.prefix != null;
    final isCursorLaggingCloud =
        hasLocalSeriesRow && cloudMax > 0 && (configuredCurrent ?? 0) < cloudMax + 1;
    if (isCursorLaggingCloud) {
      // An absent cursor row is not the number zero: naming "(0)" would put a
      // fiscal number in front of the operator that does not exist. Say the
      // cursor is unconfigured instead, while keeping the same refusal.
      laggingWarning = configuredCurrent == null
          ? 'Esta terminal no tiene un consecutivo local configurado, y la '
              'nube ya emitió hasta el número $cloudMax. La activación se '
              'negará a $phaseVerb hasta que la secuencia fiscal se '
              'reconcilie; este estado no se corrige solo. Detenga el '
              'proceso y llame a soporte antes de continuar.'
          : 'El consecutivo local de esta terminal ($configuredCurrent) '
              'está por detrás del último número ya emitido en la nube '
              '($cloudMax). La activación se negará a $phaseVerb hasta que '
              'la secuencia fiscal se reconcilie; este estado no se corrige '
              'solo. Detenga el proceso y llame a soporte antes de '
              'continuar.';
    } else if (!showFolio) {
      if (snapshot != null && snapshot.prefix == null) {
        // Bootstrap case: the activation provisions the series when the
        // prefix row is absent. With cloud history it continues from the
        // cloud's highest issued sequence; a fresh tenant starts at 1.
        if (cloudMax > 0) {
          bootstrapWarning =
              'La serie fiscal no está configurada. La activación '
              'aprovisionará la serie continuando desde el máximo ya '
              'emitido en la nube ($cloudMax), y el próximo folio disponible '
              'será el número ${cloudMax + 1}. Si la autorización DGI del '
              'cliente comienza en otro número, configure primero la serie '
              'fiscal en Configuración del Negocio; de lo contrario, la '
              'primera venta comercial no usará el número inicial '
              'autorizado del cliente.';
        } else {
          bootstrapWarning =
              'La serie fiscal no está configurada. La activación '
              'aprovisionará una serie inicial y el próximo folio disponible '
              'será el número 1. Si la autorización DGI del cliente comienza '
              'en otro número, configure primero la serie fiscal en '
              'Configuración del Negocio; de lo contrario, la primera '
              'venta comercial no será el número autorizado inicial.';
        }
      } else {
        genericWarning =
            'No se pudo determinar la serie fiscal local. Si la autorización '
            'DGI del cliente comienza en otro número, verifique la serie '
            'fiscal en Configuración del Negocio antes de continuar.';
      }
    }

    return Container(
      key: const Key('controlled_sale_fiscal_notice'),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.amber.withOpacity(0.1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.amber.withOpacity(0.5)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.warning_amber_rounded, color: Colors.amber),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  irreversibleStatement,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: Colors.grey.shade800,
                  ),
                ),
                if (folioText != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    folioText,
                    key: const Key('controlled_sale_folio'),
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      fontFamily: 'monospace',
                      color: Colors.grey.shade900,
                    ),
                  ),
                ],
                if (laggingWarning != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    laggingWarning,
                    key: const Key(
                        'controlled_sale_fiscal_lagging_warning'),
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: Colors.red.shade800,
                    ),
                  ),
                ],
                if (bootstrapWarning != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    bootstrapWarning,
                    key: const Key(
                        'controlled_sale_fiscal_unconfigured_warning'),
                    style: TextStyle(
                      fontSize: 13,
                      color: Colors.grey.shade800,
                    ),
                  ),
                ],
                if (genericWarning != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    genericWarning,
                    key: const Key(
                        'controlled_sale_fiscal_generic_warning'),
                    style: TextStyle(
                      fontSize: 13,
                      color: Colors.grey.shade800,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Phase 3: reconnect, send the evidence and surface the backend's
  /// reported final status. Credential provisioning and terminal readiness
  /// are what follow; this screen never claims the device credential was
  /// created unless a runner reported it.
  Widget _buildReconnectCard(
    BuildContext context,
    ActivationSessionViewModel viewModel,
  ) {
    final result = viewModel.reconnectSyncResult;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Fase 3 · Reconexión y finalización',
              style: Theme.of(context).textTheme.titleMedium
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 4),
            Text(
              'Al reconectar, la evidencia de la activación se envía al '
              'backend y este informa el estado final del proceso.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            if (result != null) ...[
              Text(
                'Estado final reportado',
                style: Theme.of(context).textTheme.titleSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              Text(
                localize(result.attemptStatus, kActivationAttemptStatusLabels),
                key: const Key('finalized_status'),
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
              ),
              const SizedBox(height: 4),
              Text(
                'Sobres sincronizados: ${result.syncedEnvelopesCount} · '
                'Pendientes: ${result.pendingEnvelopesCount}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              if (result.backendFinalizeResult != null)
                Text(
                  'Veredicto del backend: '
                  '${localize(result.backendFinalizeResult!.status, kActivationBackendVerdictLabels)}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              const SizedBox(height: 8),
              Container(
                key: const Key('finalization_next_steps'),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.amber.withOpacity(0.1),
                  borderRadius: BorderRadius.circular(8),
                  border:
                      Border.all(color: Colors.amber.withOpacity(0.5)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.info_outline, color: Colors.amber),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'La activación continúa con el aprovisionamiento de '
                        'credenciales del dispositivo y con la confirmación '
                        'de que la terminal está lista para operar.',
                        style: TextStyle(
                          fontSize: 13,
                          color: Colors.grey.shade800,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
            ],
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                key: const Key('run_reconnect_button'),
                onPressed: _reconnectAction(viewModel),
                child: viewModel.isPhaseLoading(
                        ActivationSessionPhase.reconnectSync)
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Reconectar y finalizar'),
              ),
            ),
            if (_reconnectAction(viewModel) == null &&
                !viewModel
                    .isPhaseLoading(ActivationSessionPhase.reconnectSync)) ...[
              const SizedBox(height: 8),
              Container(
                key: const Key('reconnect_disabled_reason'),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.amber.withOpacity(0.1),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: Colors.amber.shade700),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      Icons.info_outline,
                      size: 18,
                      color: Colors.amber.shade900,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _reconnectDisabledReason(viewModel),
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                              color: Colors.amber.shade900,
                              fontWeight: FontWeight.w600,
                            ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// A failed pre-offline phase reports its blockers in the phase card AND in
  /// [ActivationSessionViewModel.errorMessage] (same text, two deliberate
  /// channels). The screen renders a given message once: when the error is
  /// exactly the blockers text already shown in the phase card, the global
  /// error card is skipped.
  bool _isErrorAlreadyRenderedInBlockers(
    ActivationSessionViewModel viewModel,
  ) {
    final error = viewModel.errorMessage;
    if (error == null) return false;
    final blockers = viewModel.preOfflineChecksResult?.blockers ?? const [];
    if (blockers.isEmpty) return false;
    // Compare against the same friendly translation used for errorMessage.
    return error.trim() ==
        ActivationSessionViewModel.friendlyError(blockers).trim();
  }

  /// Localizes one raw runner blocker string. Blockers are reported either
  /// as a bare code (`NO_ACTIVE_ATTEMPT`) or as `CODE: raw detail`; the code
  /// head is translated through [kActivationBlockerLabels] and the reported
  /// detail tail is preserved verbatim so no reported information is lost.
  String _localizeBlocker(String blocker) {
    final separatorIndex = blocker.indexOf(':');
    if (separatorIndex <= 0) {
      return localize(blocker, kActivationBlockerLabels);
    }
    final head = blocker.substring(0, separatorIndex).trim();
    final tail = blocker.substring(separatorIndex + 1).trim();
    final localizedHead = localize(head, kActivationBlockerLabels);
    return tail.isEmpty ? localizedHead : '$localizedHead — $tail';
  }

  /// Issue #961: returns true when any recorded printer check carries evidence
  /// produced by the mock/simulator driver (`driverType == 'MOCK'` or
  /// `simulated == true`). Malformed or absent JSON fails safe to false.
  bool _hasSimulatedPrinterEvidence(
    Map<String, ActivationCheckResultLocalEntity> checks,
  ) {
    const printerCodes = <String>[
      'PRINTER_AVAILABLE',
      'NON_FISCAL_TEST_PRINT',
      'TEST_PRINT',
    ];
    for (final code in printerCodes) {
      final raw = checks[code]?.detailsSanitizedJson;
      if (raw == null || raw.trim().isEmpty) continue;
      try {
        final decoded = jsonDecode(raw);
        if (decoded is! Map) continue;
        if (decoded['simulated'] == true) return true;
        final driver = decoded['driverType'];
        if (driver is String && driver.trim().toUpperCase() == 'MOCK') {
          return true;
        }
      } catch (_) {
        // Ignore non-JSON details; do not crash the view.
      }
    }
    return false;
  }

  /// One row per check the runner actually reported: its localized code and
  /// its localized status. Nothing is invented and no count is fabricated.
  Widget _buildCheckRow(String code, String status) {
    final Color statusColor;
    switch (status) {
      case 'PASS':
        statusColor = Colors.green.shade700;
        break;
      case 'WARNING':
        statusColor = Colors.orange.shade800;
        break;
      case 'FAIL':
        statusColor = Colors.red.shade700;
        break;
      default:
        statusColor = Colors.grey.shade700;
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        key: Key('check_row_$code'),
        children: [
          Expanded(
            child: Text(
              localize(code, kActivationCheckCodeLabels),
              style: const TextStyle(fontFamily: 'monospace'),
            ),
          ),
          Text(
            localize(status, kActivationCheckStatusLabels),
            style: TextStyle(
              color: statusColor,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }

  VoidCallback? _controlledSaleAction(ActivationSessionViewModel viewModel) {
    if (viewModel.preOfflineChecksSucceeded != true ||
        viewModel.isPhaseLoading(ActivationSessionPhase.controlledOfflineSale)) {
      return null;
    }
    // Phase 2 already ran successfully in this session.
    if (viewModel.controlledSaleSucceeded == true) {
      return null;
    }
    // Phase 2 is already complete when the attempt has advanced past
    // LOCAL_ACTIVATION_EVIDENCE_COMPLETE. Re-running it would hit
    // ATTEMPT_NOT_IN_RUNNING.
    final status = viewModel.attempt?.localStatus;
    const phase2Done = {
      'LOCAL_ACTIVATION_EVIDENCE_COMPLETE',
      'SYNC_VERIFICATION_PENDING',
      'EVIDENCE_ACKED',
      'ACTIVATED',
      'ACTIVATED_WITH_WARNING',
    };
    if (status != null && phase2Done.contains(status)) {
      return null;
    }
    return viewModel.executeControlledOfflineSale;
  }

  String _reconnectDisabledReason(ActivationSessionViewModel viewModel) {
    if (viewModel.isAttemptFailed) {
      return 'Intento cerrado por fallo. Configura la impresora si es necesario e inicia un nuevo intento desde la Fase 1.';
    }
    if (viewModel.preOfflineChecksSucceeded != true) {
      return 'Bloqueado: primero completa la Fase 1 (verificaciones previas) y la Fase 2 antes de reconectar y finalizar.';
    }
    return 'Bloqueado: primero completa la Fase 2 (verificación offline) antes de reconectar y finalizar.';
  }

  Widget _buildFailedRecoveryCard(
    BuildContext context,
    ActivationSessionViewModel viewModel,
  ) {
    final isFailed = viewModel.isAttemptFailed;
    return Card(
      key: const Key('activation_failed_recovery_card'),
      color: Colors.orange.shade50,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: Colors.orange.shade400),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.refresh_rounded, color: Colors.orange.shade900),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    isFailed
                        ? 'Intento anterior cerrado'
                        : 'Sin intento de activación activo',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: Colors.orange.shade900,
                        ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              isFailed
                  ? 'El intento anterior falló y quedó cerrado. Si ya corregiste la impresora o la configuración, inicia un nuevo intento desde la Fase 1.'
                  : 'No hay un intento pendiente en el servidor. Podés configurar la impresora o iniciar un nuevo intento de activación desde aquí.',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: Colors.orange.shade900,
                  ),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  key: const Key('activation_open_hardware_button'),
                  onPressed: () =>
                      Navigator.of(context).pushNamed('/config/hardware'),
                  icon: const Icon(Icons.print_outlined),
                  label: const Text('Configurar impresora'),
                ),
                ElevatedButton.icon(
                  key: const Key('activation_restart_attempt_button'),
                  onPressed: viewModel.isRestarting
                      ? null
                      : viewModel.restartActivationAttempt,
                  icon: viewModel.isRestarting
                      ? const SizedBox(
                          height: 16,
                          width: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.restart_alt),
                  label: const Text('Iniciar nuevo intento (Fase 1)'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  VoidCallback? _reconnectAction(ActivationSessionViewModel viewModel) {
    if (viewModel.isAttemptFailed ||
        viewModel.controlledSaleSucceeded != true ||
        viewModel
            .isPhaseLoading(ActivationSessionPhase.reconnectSync)) {
      return null;
    }
    return viewModel.syncActivationEvidence;
  }

  Widget _buildErrorCard(BuildContext context, String errorMessage) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.red.withOpacity(0.08),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.red.withOpacity(0.4)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.error_outline, color: Colors.red.shade700),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              errorMessage,
              key: const Key('activation_error'),
              style: TextStyle(
                fontSize: 13,
                color: Colors.red.shade900,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
