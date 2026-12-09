import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../data/daos/local_config_dao.dart';
import '../../../../data/database/app_database.dart';
import '../../../../domain/models/config/tax_regime.dart';

/// Explicit, actionable pre-checkout warning banner shown on the POS sales
/// screen when the tenant operates under a DGI fiscal regime (`CUOTA_FIJA` or
/// `REGIMEN_GENERAL`) and `dgi_current_number` is unconfigured or invalid (< 1).
///
/// Issue #1058: surfaces the missing fiscal sequence BEFORE the operator builds
/// a cart and hits `FiscalSequenceUnconfiguredError` at checkout, with a direct
/// navigation action to *Perfil del Negocio → Datos Fiscales* (`/config/profile`).
class FiscalSequenceUnconfiguredBanner extends StatefulWidget {
  final LocalConfigDao? localConfigDao;
  final VoidCallback? onConfigureTap;

  const FiscalSequenceUnconfiguredBanner({
    super.key,
    this.localConfigDao,
    this.onConfigureTap,
  });

  @override
  State<FiscalSequenceUnconfiguredBanner> createState() =>
      _FiscalSequenceUnconfiguredBannerState();
}

class _FiscalSequenceUnconfiguredBannerState
    extends State<FiscalSequenceUnconfiguredBanner> {
  bool _isUnconfigured = false;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _refreshStatus();
    });
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      _refreshStatus();
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _refreshStatus() async {
    if (!mounted) return;
    try {
      final dao =
          widget.localConfigDao ?? context.read<AppDatabase>().localConfigDao;
      final regimeRow = await dao.getConfigByKey('tax_regime');
      final regime = TaxRegime.fromString(regimeRow?.value);
      if (regime == null || regime.isControlInterno) {
        if (mounted && _isUnconfigured) {
          setState(() => _isUnconfigured = false);
        }
        return;
      }

      final currentRow = await dao.getConfigByKey('dgi_current_number');
      final parsed = int.tryParse(currentRow?.value.trim() ?? '');
      final unconfigured = parsed == null || parsed < 1;
      if (mounted && unconfigured != _isUnconfigured) {
        setState(() => _isUnconfigured = unconfigured);
      }
    } catch (_) {
      // Best-effort check; never crash or block the sales screen.
    }
  }

  Future<void> _handleConfigure() async {
    if (widget.onConfigureTap != null) {
      widget.onConfigureTap!();
      await _refreshStatus();
      return;
    }
    await Navigator.of(context).pushNamed('/config/profile');
    await _refreshStatus();
  }

  @override
  Widget build(BuildContext context) {
    if (!_isUnconfigured) {
      return const SizedBox.shrink();
    }

    return Container(
      key: const Key('fiscal_sequence_unconfigured_banner'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: Colors.amber.shade50,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.amber.shade600, width: 1),
      ),
      child: Row(
        children: [
          Icon(
            Icons.receipt_long_outlined,
            color: Colors.amber.shade900,
            size: 20,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Serie fiscal DGI sin configurar. Configura el consecutivo inicial antes de facturar.',
              style: TextStyle(
                color: Colors.amber.shade900,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(width: 8),
          TextButton(
            key: const Key('fiscal_sequence_configure_button'),
            onPressed: _handleConfigure,
            style: TextButton.styleFrom(
              foregroundColor: Colors.amber.shade900,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: const Text(
              'Datos Fiscales',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
