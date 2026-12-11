import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../domain/services/licensing/offline_license_service.dart';

/// Issue #1008 — Non-blocking progressive warning banner shown when the terminal
/// is in `GRACE` status or has `<= warningDays` remaining without syncing.
class OfflineLicenseWarningBanner extends StatelessWidget {
  const OfflineLicenseWarningBanner({super.key});

  @override
  Widget build(BuildContext context) {
    final service = context.watch<OfflineLicenseService?>();
    if (service == null) return const SizedBox.shrink();

    final evaluation = service.evaluate();
    if (!evaluation.isWarning) {
      return const SizedBox.shrink();
    }

    final days = evaluation.remainingDays;
    final daysText = days != null
        ? (days <= 1
            ? 'Queda menos de 1 día de gracia sin conexión.'
            : 'Quedan $days días de gracia sin conexión.')
        : 'Su licencia se encuentra en período de gracia.';

    return Material(
      color: Colors.amber.shade50,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(color: Colors.amber.shade300),
          ),
        ),
        child: Row(
          children: [
            Icon(
              Icons.wifi_off_rounded,
              color: Colors.amber.shade900,
              size: 20,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                '$daysText Conecte el equipo a internet para renovar su licencia.',
                style: TextStyle(
                  color: Colors.amber.shade900,
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
            const SizedBox(width: 12),
            TextButton.icon(
              onPressed: service.isRefreshing ? null : () => service.refresh(),
              icon: const Icon(Icons.sync, size: 16),
              label: Text(service.isRefreshing ? 'Sincronizando...' : 'Sincronizar'),
            ),
          ],
        ),
      ),
    );
  }
}
