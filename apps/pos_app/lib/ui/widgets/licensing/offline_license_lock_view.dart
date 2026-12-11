import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../domain/models/licensing/license_lease.dart';
import '../../../domain/services/licensing/offline_license_service.dart';

/// Issue #1008 — Lock view shown ONLY when attempting to open a NEW cash shift
/// while the offline license is suspended, expired, tampered, or clock-rolled-back.
///
/// Always preserves DGI read-only escape routes:
/// - `/sales/history` (consulta y reimpresión de facturas emitidas)
/// - `/sales/reports` (reportes DGI)
/// And never blocks closing an already-open shift.
class OfflineLicenseLockView extends StatelessWidget {
  const OfflineLicenseLockView({
    super.key,
    required this.evaluation,
    this.onRetrySync,
  });

  final LicenseEvaluation evaluation;
  final Future<void> Function()? onRetrySync;

  @override
  Widget build(BuildContext context) {
    final service = context.watch<OfflineLicenseService?>();
    final ownership = evaluation.ownershipMode;
    final isLoaned = ownership == HardwareOwnershipMode.loaned;
    final isFinanced = ownership == HardwareOwnershipMode.financed;
    final isClockRollback =
        evaluation.decision == LicenseDecisionKind.blockedClockRollback;
    final isInvalidLease =
        evaluation.decision == LicenseDecisionKind.blockedInvalidLease;

    final String title;
    if (isClockRollback) {
      title = 'Reloj del dispositivo desfasado';
    } else if (isInvalidLease) {
      title = 'Certificado de licencia inválido';
    } else if (isLoaned) {
      title = 'Equipo en comodato / alquiler suspendido';
    } else if (evaluation.decision == LicenseDecisionKind.blockedSuspended) {
      title = 'Licencia de NHILOS POS suspendida';
    } else {
      title = 'Ventana de gracia offline vencida';
    }

    final String subtitle = evaluation.blockingMessage ??
        'No es posible abrir un nuevo turno de caja hasta renovar la licencia.';

    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: Card(
            elevation: 2,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(
                color: isLoaned ? Colors.purple.shade200 : Colors.red.shade200,
              ),
            ),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircleAvatar(
                    radius: 28,
                    backgroundColor:
                        isLoaned ? Colors.purple.shade50 : Colors.red.shade50,
                    child: Icon(
                      isClockRollback
                          ? Icons.schedule_rounded
                          : isLoaned
                              ? Icons.devices_other_rounded
                              : Icons.lock_outline_rounded,
                      size: 30,
                      color: isLoaned
                          ? Colors.purple.shade700
                          : Colors.red.shade700,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    title,
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    subtitle,
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color: Colors.grey.shade700,
                        ),
                  ),
                  if (isLoaned) ...[
                    const SizedBox(height: 14),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: Colors.purple.shade50,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: Colors.purple.shade200),
                      ),
                      child: Text(
                        'Hardware propiedad de NHILOS (Comodato / Alquiler). Para reactivar el servicio o coordinar la devolución del equipo, contacte a soporte@nhilos.com.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: Colors.purple.shade900,
                        ),
                      ),
                    ),
                  ] else if (isFinanced) ...[
                    const SizedBox(height: 14),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: Colors.amber.shade50,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: Colors.amber.shade200),
                      ),
                      child: Text(
                        'Nota contractual: verifique tanto el estado de su suscripción SaaS como las cuotas pendientes de su equipo financiado.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: Colors.amber.shade900,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.blueGrey.shade50,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Text(
                      'Cumplimiento DGI (DT 09-2007): sus facturas emitidas, reimpresiones y reportes históricos siguen disponibles en modo solo lectura.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                  const SizedBox(height: 20),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: (service?.isRefreshing ?? false)
                          ? null
                          : () async {
                              if (onRetrySync != null) {
                                await onRetrySync!();
                              } else if (service != null) {
                                await service.refresh();
                              }
                            },
                      icon: const Icon(Icons.sync),
                      label: Text(
                        (service?.isRefreshing ?? false)
                            ? 'Sincronizando...'
                            : 'Reintentar sincronización',
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    alignment: WrapAlignment.center,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () =>
                            Navigator.of(context).pushNamed('/sales/history'),
                        icon: const Icon(Icons.receipt_long, size: 18),
                        label: const Text('Historial y reimpresión DGI'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () =>
                            Navigator.of(context).pushNamed('/sales/reports'),
                        icon: const Icon(Icons.assessment_outlined, size: 18),
                        label: const Text('Reportes DGI'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
