import 'package:dio/dio.dart';

import '../../domain/ports/voucher_redemption_port.dart';
import 'unconfigured_backend_interceptor.dart';

/// Issue #924 (T4/S10/S22/S23): Dio adapter for the online-authoritative
/// voucher redemption cycle (D9).
///
/// Follows the [DioActivationPrimingPort] conventions: the relative path is
/// issued over the SAME human-authenticated Dio client the activation flow
/// and the cloud auth use (user JWT via CloudAuthInterceptor; the tenant
/// context is credential-derived on the backend by TenantInterceptor), and
/// every failure maps to a NAMED outcome — never a fabricated success:
/// - 2xx            → accepted, the parsed descriptor is the authority.
/// - 4xx            → rejected with the backend's message verbatim (the
///                    uniform rejection, D8).
/// - network/timeout/5xx/unconfigured → OFFLINE (S23: the sale continues
///   without the voucher; there is never a false success and the reservation
///   is never claimed).
class DioVoucherRedemptionPort implements VoucherRedemptionPort {
  final Dio _dio;

  DioVoucherRedemptionPort(this._dio);

  @override
  Future<VoucherRedemptionOutcome> redeem(
    String rawCode, {
    required String idempotencyKey,
    String? terminalId,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        'vouchers/redeem',
        data: <String, dynamic>{
          'code': rawCode,
          'idempotency_key': idempotencyKey,
          if (terminalId != null && terminalId.trim().isNotEmpty)
            'terminal_id': terminalId,
        },
      );
      return _descriptorFrom(response.data, orReject: 'canje');
    } on DioException catch (error) {
      return _outcomeFromError(error);
    }
  }

  @override
  Future<VoucherRedemptionOutcome> confirm({
    required String voucherId,
    required String invoiceId,
    String? terminalId,
    String? redemptionId,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        'vouchers/confirm',
        data: <String, dynamic>{
          'voucher_id': voucherId,
          'invoice_id': invoiceId,
          if (terminalId != null && terminalId.trim().isNotEmpty)
            'terminal_id': terminalId,
          if (redemptionId != null && redemptionId.trim().isNotEmpty)
            'redemption_id': redemptionId,
        },
      );
      return _descriptorFrom(response.data, orReject: 'confirmación');
    } on DioException catch (error) {
      return _outcomeFromError(error);
    }
  }

  /// Builds the ACCEPTED outcome from a 2xx descriptor body. A body the POS
  /// cannot apply (malformed, or a value_type outside the MVP cut, D1) is a
  /// REJECTION — never a fabricated application.
  VoucherRedemptionOutcome _descriptorFrom(
    Map<String, dynamic>? body, {
    required String orReject,
  }) {
    if (body == null) {
      return const VoucherRedemptionRejected(
        'El vale no se pudo aplicar: respuesta incompleta del servidor.',
      );
    }
    final voucherId = body['voucher_id'];
    final code = body['code'];
    final valueType = VoucherValueType.fromWire(body['value_type'] as String?);
    final value = body['value'];
    if (voucherId is! String ||
        voucherId.isEmpty ||
        code is! String ||
        code.isEmpty ||
        valueType == null ||
        value is! num ||
        value <= 0) {
      return VoucherRedemptionRejected(
        'El vale no se pudo aplicar: respuesta incompleta del servidor al $orReject.',
      );
    }
    final minPurchase = body['min_purchase'];
    return VoucherRedemptionAccepted(
      VoucherDescriptor(
        voucherId: voucherId,
        code: code,
        valueType: valueType,
        value: value.toDouble(),
        minPurchase: minPurchase is num && minPurchase > 0
            ? minPurchase.toDouble()
            : null,
        productScope: _stringList(body['product_scope']),
        categoryScope: _stringList(body['category_scope']),
        expiresAt: _date(body['expires_at']),
        reservedUntil: _date(body['reserved_until']),
        redemptionId: body['redemption_id'] is String
            ? body['redemption_id'] as String
            : null,
      ),
    );
  }

  /// Maps any transport failure onto the closed tri-state: a 4xx is the
  /// backend's rejection (its own words, verbatim); everything else —
  /// connection errors, timeouts, unconfigured backend, refresh failures,
  /// 5xx — is the OFFLINE outcome (S23).
  VoucherRedemptionOutcome _outcomeFromError(DioException error) {
    final statusCode = error.response?.statusCode;
    if (statusCode != null && statusCode >= 400 && statusCode < 500) {
      return VoucherRedemptionRejected(_messageFrom(error));
    }
    return VoucherRedemptionOffline(offlineMessage(error));
  }

  /// The backend's own words for a 4xx (mirrors the sibling transport
  /// convention: `message` ?? `error`), with a calm Spanish fallback when
  /// the body is unreadable.
  String _messageFrom(DioException error) {
    final data = error.response?.data;
    if (data is Map) {
      final message = data['message'] ?? data['error'];
      if (message is String && message.trim().isNotEmpty) {
        return message.trim();
      }
      if (message is List && message.isNotEmpty) {
        return message.join('; ');
      }
    }
    return 'El vale no se pudo aplicar. Verificá el código e intentá de nuevo.';
  }

  static List<String>? _stringList(dynamic raw) {
    if (raw is List) {
      return raw.whereType<String>().toList(growable: false);
    }
    return null;
  }

  static DateTime? _date(dynamic raw) =>
      raw is String && raw.isNotEmpty ? DateTime.tryParse(raw) : null;
}

/// The honest Spanish message for ANY offline/transport failure of the
/// voucher redemption (S23): names that the sale continues WITHOUT the vale
/// and that the code was NOT redeemed — cero éxito falso.
String voucherOfflineMessage() =>
    'Sin conexión con el servidor: el vale no fue canjeado y la venta '
    'continúa sin él. Reintentá cuando haya conexión.';

String offlineMessage(Object error) {
  // "Never configured" is not a network failure: the terminal was never
  // provisioned, so the message says exactly that.
  if (error is UnconfiguredBackendException) {
    return 'Este terminal no tiene servidor configurado: el vale no fue '
        'canjeado y la venta continúa sin él.';
  }
  return voucherOfflineMessage();
}
