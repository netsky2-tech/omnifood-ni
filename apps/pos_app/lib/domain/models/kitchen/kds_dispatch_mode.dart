import '../config/tenant_operation_mode.dart';

/// Controls how kitchen orders leave the KDS screen upon completion.
///
/// - [autoDispatchOnComplete]: Food Park / QSR default — when the cook marks an
///   order (or all its items) ready, it is immediately marked `ENTREGADO` and
///   cleared from the active KDS queue without an extra bump step.
/// - [explicitDispatch]: Restaurant / Hybrid default — keeps the full
///   `PENDIENTE -> EN_PREPARACION -> LISTO -> ENTREGADO` lifecycle.
enum KdsDispatchMode {
  autoDispatchOnComplete('AUTO_DISPATCH', 'Auto-despacho'),
  explicitDispatch('EXPLICIT_DISPATCH', 'Despacho explícito');

  const KdsDispatchMode(this.code, this.displayName);

  final String code;
  final String displayName;

  bool get isAutoDispatch => this == KdsDispatchMode.autoDispatchOnComplete;

  static KdsDispatchMode defaultForOperationMode(TenantOperationMode mode) {
    switch (mode) {
      case TenantOperationMode.foodparkQsr:
        return KdsDispatchMode.autoDispatchOnComplete;
      case TenantOperationMode.restaurant:
      case TenantOperationMode.hybrid:
        return KdsDispatchMode.explicitDispatch;
    }
  }

  static KdsDispatchMode? tryParse(String? raw) {
    if (raw == null) return null;
    final normalized = raw.trim().toUpperCase();
    if (normalized.isEmpty) return null;
    for (final mode in KdsDispatchMode.values) {
      if (mode.code == normalized || mode.name.toUpperCase() == normalized) {
        return mode;
      }
    }
    return null;
  }
}
