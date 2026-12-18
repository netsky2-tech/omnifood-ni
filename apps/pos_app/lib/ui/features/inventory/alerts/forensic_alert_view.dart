import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:pos_app/core/localization/label_map.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_entity.dart';
import 'package:pos_app/data/models/inventory/forensic_alert_lifecycle_outbox_entity.dart';
import 'package:pos_app/data/services/inventory/forensic_alert_lifecycle_outbox.dart';
import 'package:pos_app/domain/models/inventory/forensic_alert.dart';
import 'package:pos_app/domain/repositories/auth_repository.dart';
import 'package:pos_app/domain/security/device_sync_credential_store.dart';
import 'package:pos_app/domain/security/forensic_alert_lifecycle_contract.dart';
import 'package:pos_app/domain/security/ohac_authorization_port.dart';
import 'package:pos_app/domain/services/alerts/alert_service.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

import 'forensic_alert_view_model.dart';

class ForensicAlertView extends StatelessWidget {
  const ForensicAlertView({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Alertas')),
      body: Consumer<ForensicAlertViewModel>(
        builder: (context, viewModel, child) {
          return Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Bandeja persistente de alertas.',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'Las alertas se conservan entre reinicios, registran su ciclo de vida operativo y mantienen el enlace con el movimiento o documento origen.',
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          children: [
                            FilterChip(
                              label: const Text('Activas'),
                              selected: viewModel.filter == AlertStatusFilter.active,
                              onSelected: (_) => viewModel.setFilter(AlertStatusFilter.active),
                            ),
                            FilterChip(
                              label: const Text('Reconocidas'),
                              selected: viewModel.filter == AlertStatusFilter.acknowledged,
                              onSelected: (_) => viewModel.setFilter(AlertStatusFilter.acknowledged),
                            ),
                            FilterChip(
                              label: const Text('Todas'),
                              selected: viewModel.filter == AlertStatusFilter.all,
                              onSelected: (_) => viewModel.setFilter(AlertStatusFilter.all),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                _QuarantineBanner(outbox: _tryRead<ForensicAlertLifecycleOutbox>(context)),
                Expanded(
                  child: viewModel.visibleAlerts.isEmpty
                      ? const _EmptyForensicAlertState()
                      : ListView.separated(
                          itemCount: viewModel.visibleAlerts.length,
                          separatorBuilder: (context, index) => const SizedBox(height: 12),
                          itemBuilder: (context, index) {
                            final alert = viewModel.visibleAlerts[index];
                            final status = viewModel.statusFor(alert);
                            return _ForensicAlertCard(
                              alert: alert,
                              status: status,
                              // #492 fix (S4): lifecycle actions only for
                              // states that may advance. 'Resuelta' and
                              // 'Reemplazada' (system-only) expose no
                              // acknowledge/resolve action, preventing a
                              // rank 3 -> 2 local regression.
                              onAcknowledge: status == 'Activa'
                                  ? () => _showLifecycleDialog(
                                      context,
                                      alert: alert,
                                      requestedTransition: 'acknowledged',
                                      title: 'Reconocer alerta',
                                      confirmLabel:
                                          'CONFIRMAR RECONOCIMIENTO',
                                    )
                                  : null,
                              onResolve: status == 'Activa' ||
                                      status == 'Reconocida'
                                  ? () => _showLifecycleDialog(
                                      context,
                                      alert: alert,
                                      requestedTransition: 'resolved',
                                      title: 'Resolver alerta',
                                      confirmLabel: 'CONFIRMAR RESOLUCIÓN',
                                    )
                                  : null,
                            );
                          },
                        ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  static T? _tryRead<T>(BuildContext context) {
    try {
      return Provider.of<T>(context, listen: false);
    } catch (_) {
      return null;
    }
  }

  Future<void> _showLifecycleDialog(
    BuildContext context, {
    required ForensicAlert alert,
    required String requestedTransition,
    required String title,
    required String confirmLabel,
  }) {
    final noteController = TextEditingController();
    final pinController = TextEditingController();
    String? errorText;
    bool submitting = false;

    return showDialog<void>(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (dialogContext, setState) {
            return Dialog(
              insetPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 24,
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      title,
                      style: Theme.of(dialogContext).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: noteController,
                      maxLength: forensicAlertLifecycleMaxNoteLength,
                      decoration: const InputDecoration(
                        labelText: 'Nota operativa (obligatoria)',
                      ),
                      maxLines: 3,
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: pinController,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'PIN de autorización (OWNER / MANAGER)',
                      ),
                    ),
                    if (errorText != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        errorText!,
                        style: TextStyle(
                          color: Theme.of(dialogContext).colorScheme.error,
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    OutlinedButton(
                      onPressed: submitting
                          ? null
                          : () => Navigator.of(dialogContext).pop(),
                      child: const Text('Cancelar'),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: submitting
                          ? null
                          : () async {
                              final normalizedNote =
                                  normalizeForensicAlertLifecycleNote(
                                noteController.text,
                              );
                              if (normalizedNote == null) {
                                setState(() {
                                  errorText =
                                      'Ingresá una nota operativa válida (1 a 500 caracteres).';
                                });
                                return;
                              }
                              final pin = pinController.text.trim();
                              if (pin.isEmpty) {
                                setState(() {
                                  errorText =
                                      'Ingresá el PIN del autorizador para continuar.';
                                });
                                return;
                              }

                              setState(() {
                                submitting = true;
                                errorText = null;
                              });

                              final authRepo =
                                  _tryRead<AuthRepository>(context);
                              final currentUser =
                                  await authRepo?.getCurrentUser();
                              if (currentUser == null) {
                                setState(() {
                                  submitting = false;
                                  errorText =
                                      'Sesión humana requerida para registrar la transición.';
                                });
                                return;
                              }

                              final ohacPort =
                                  _tryRead<OhacAuthorizationPort>(context);
                              final outbox =
                                  _tryRead<ForensicAlertLifecycleOutbox>(
                                context,
                              );
                              final credStore =
                                  _tryRead<DeviceSyncCredentialStore>(context);

                              // #492 fix (S3): fail closed. Without the full
                              // OHAC stack (authorization port, lifecycle
                              // outbox, device sync credential store) no
                              // local-only lifecycle transition is ever
                              // persisted; the operator sees an error and the
                              // alert state stays untouched.
                              if (ohacPort == null ||
                                  outbox == null ||
                                  credStore == null) {
                                setState(() {
                                  submitting = false;
                                  errorText =
                                      'Autorización OHAC no disponible.';
                                });
                                return;
                              }

                              {
                                final credential =
                                    await credStore.readCredential();
                                if (credential == null) {
                                  setState(() {
                                    submitting = false;
                                    errorText =
                                        'Terminal sin credencial de sincronización activa.';
                                  });
                                  return;
                                }

                                final now = DateTime.now().toUtc();
                                final posActedAt =
                                    formatForensicAlertPosActedAt(now);
                                final eventId = const Uuid().v4().toLowerCase();
                                final localSeq =
                                    await outbox.nextLocalMonotonicSeq();
                                final canonical =
                                    buildForensicAlertLifecycleCanonicalPayload(
                                  lifecycleEventId: eventId,
                                  idempotencyKey: eventId,
                                  alertId: alert.id.toLowerCase(),
                                  requestedTransition: requestedTransition,
                                  note: normalizedNote,
                                  posActedAt: posActedAt,
                                  localMonotonicSeq: localSeq.toString(),
                                  operatorUserId: currentUser.id.toLowerCase(),
                                  authorizerUserId:
                                      currentUser.id.toLowerCase(),
                                  sourceAlertVersion: 'local',
                                );
                                if (canonical == null) {
                                  setState(() {
                                    submitting = false;
                                    errorText =
                                        'No se pudo construir la operación canónica.';
                                  });
                                  return;
                                }

                                final authOutcome =
                                    await ohacPort.authorizeOperation(
                                  OhacAuthorizationRequest(
                                    tenantId: credential.tenantId.toLowerCase(),
                                    terminalId: credential.deviceId,
                                    userId: currentUser.id.toLowerCase(),
                                    operatorUserId:
                                        currentUser.id.toLowerCase(),
                                    pin: pin,
                                    outboxId: outbox.outboxId,
                                    deviceCredentialId:
                                        credential.credentialId.toLowerCase(),
                                    deviceCredentialVersion:
                                        credential.credentialVersion.toString(),
                                    permissionsUsed: const [
                                      forensicAlertLifecyclePermission,
                                    ],
                                    operationType:
                                        forensicAlertLifecycleOperationType,
                                    operationSchema:
                                        forensicAlertLifecycleSchema,
                                    operationDigest: canonical.digest,
                                  ),
                                );

                                if (authOutcome is OhacAssertionDenied) {
                                  setState(() {
                                    submitting = false;
                                    errorText =
                                        'Autorización denegada (${authOutcome.reason}).';
                                  });
                                  return;
                                }

                                final assertion =
                                    (authOutcome as OhacAssertionAuthorized)
                                        .assertion;
                                final updatedAlert = ForensicAlertEntity(
                                  id: alert.id,
                                  alertType: alert.alertType,
                                  severity: alert.severity,
                                  message: alert.message,
                                  createdAt: alert.createdAt.toIso8601String(),
                                  status: requestedTransition,
                                  note: normalizedNote,
                                  actorLabel: currentUser.id,
                                  actedAt: posActedAt,
                                  sourceMovementId: alert.sourceMovementId,
                                  sourceDocumentId: alert.sourceDocumentId,
                                  sourceDocumentType: alert.sourceDocumentType,
                                  metadataJson: alert.metadata == null
                                      ? null
                                      : jsonEncode(alert.metadata),
                                  isSynced: false,
                                  acknowledgedAt:
                                      requestedTransition == 'acknowledged'
                                          ? posActedAt
                                          : null,
                                  acknowledgedNote:
                                      requestedTransition == 'acknowledged'
                                          ? normalizedNote
                                          : null,
                                  resolvedAt: requestedTransition == 'resolved'
                                      ? posActedAt
                                      : null,
                                  resolvedNote:
                                      requestedTransition == 'resolved'
                                          ? normalizedNote
                                          : null,
                                  lastLifecycleEventId: eventId,
                                );
                                final outboxRow =
                                    ForensicAlertLifecycleOutboxEntity(
                                  id: eventId,
                                  idempotencyKey: eventId,
                                  alertId: alert.id,
                                  requestedTransition: requestedTransition,
                                  normalizedNote: normalizedNote,
                                  posActedAt: posActedAt,
                                  localMonotonicSeq: localSeq,
                                  operatorUserId: currentUser.id.toLowerCase(),
                                  authorizerUserId:
                                      assertion.authorizerUserId,
                                  sourceAlertVersion: 'local',
                                  operationDigest: canonical.digest,
                                  assertionId: assertion.assertionId,
                                  localAuthorizationSequence: int.parse(
                                    assertion.localAuthorizationSequence,
                                  ),
                                  assertionJson: jsonEncode(
                                    ohacAssertionV1ToJson(assertion),
                                  ),
                                  createdAt: now.millisecondsSinceEpoch,
                                );

                                await outbox.applyLocalTransitionAndEnqueue(
                                  updatedAlert: updatedAlert,
                                  outboxEvent: outboxRow,
                                );
                                if (context.mounted) {
                                  await _tryRead<AlertService>(context)
                                      ?.hydrateInbox();
                                }
                                unawaited(outbox.drainSafely('local action'));
                              }

                              if (dialogContext.mounted) {
                                Navigator.of(dialogContext).pop();
                              }
                            },
                      child: Text(confirmLabel),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }
}

class _QuarantineBanner extends StatelessWidget {
  const _QuarantineBanner({required this.outbox});

  final ForensicAlertLifecycleOutbox? outbox;

  @override
  Widget build(BuildContext context) {
    if (outbox == null) return const SizedBox.shrink();
    return FutureBuilder<int>(
      future: outbox!.countQuarantined(),
      builder: (context, snapshot) {
        final count = snapshot.data ?? 0;
        if (count == 0) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: MaterialBanner(
            backgroundColor: Theme.of(context).colorScheme.errorContainer,
            content: Text(
              '$count evento(s) de ciclo de vida en cuarentena local por rechazo permanente del servidor. Revisá con administración.',
            ),
            actions: const [SizedBox.shrink()],
          ),
        );
      },
    );
  }
}

class _EmptyForensicAlertState extends StatelessWidget {
  const _EmptyForensicAlertState();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.notifications_none, size: 56, color: Theme.of(context).colorScheme.outline),
          const SizedBox(height: 12),
          Text(
            'Todavía no hay alertas activas para esta tienda.',
            style: Theme.of(context).textTheme.titleMedium,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 8),
          const Text(
            'Cuando el flujo local o el backend detecten señales, van a quedar visibles acá hasta que se reconozcan, resuelvan o sean reemplazadas.',
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }
}

class _ForensicAlertCard extends StatelessWidget {
  const _ForensicAlertCard({
    required this.alert,
    required this.status,
    required this.onAcknowledge,
    required this.onResolve,
  });

  final ForensicAlert alert;
  final String status;
  final VoidCallback? onAcknowledge;
  final VoidCallback? onResolve;

  @override
  Widget build(BuildContext context) {
    final metadata = alert.metadata ?? const <String, dynamic>{};
    final createdAt = DateFormat('yyyy-MM-dd HH:mm').format(alert.createdAt.toLocal());

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                Chip(label: Text(localize(alert.severity, kForensicSeverityLabels))),
                Chip(label: Text(localize(alert.alertType, kForensicAlertTypeLabels))),
                // Lifecycle status arrives already localized from the view
                // model's `statusFor`; kept as-is (copy mirrored in
                // kForensicAlertStatusLabels).
                Chip(label: Text(status)),
              ],
            ),
            const SizedBox(height: 12),
            Text(alert.message, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Text('Detectada: $createdAt'),
            if (metadata['item'] != null) Text('Ítem: ${metadata['item']}'),
            if (metadata['movementType'] != null)
              Text('Movimiento: ${localize(metadata['movementType'].toString(), kForensicMovementTypeLabels)}'),
            if (metadata['currentStock'] != null)
              Text(
                'Stock actual: ${metadata['currentStock']}',
                style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
              ),
            if (metadata['parLevel'] != null)
              Text(
                'PAR: ${metadata['parLevel']}',
                style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
              ),
            if (metadata['originDocument'] != null) Text('Origen: ${metadata['originDocument']}'),
            if (alert.sourceMovementId != null || metadata['sourceMovementId'] != null)
              Text('Movimiento origen: ${alert.sourceMovementId ?? metadata['sourceMovementId']}'),
            if (alert.sourceDocumentType != null || alert.sourceDocumentId != null)
              Text(
                'Documento origen: ${alert.sourceDocumentType ?? 'N/D'} · ${alert.sourceDocumentId ?? 'N/D'}',
              ),
            if (alert.note?.trim().isNotEmpty == true) Text(alert.note!.trim()),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                // #492 fix (S4): an alert that cannot advance a lifecycle
                // state ('Resuelta', 'Reemplazada') renders no lifecycle
                // action at all — not even a disabled one.
                if (onResolve != null)
                  TextButton(
                    onPressed: onResolve,
                    child: const Text('RESOLVER'),
                  ),
                if (onResolve != null && onAcknowledge != null)
                  const SizedBox(width: 8),
                if (onAcknowledge != null)
                  ElevatedButton(
                    onPressed: onAcknowledge,
                    child: const Text('RECONOCER'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
