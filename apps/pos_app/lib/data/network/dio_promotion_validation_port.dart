import 'package:dio/dio.dart';

import '../../domain/ports/promotion_validation_port.dart';

/// Issue #948 (T5, D6): Dio adapter for `POST /promotions/validate` over the
/// human-authenticated Dio client (same user JWT client as
/// [DioVoucherRedemptionPort]).
///
/// Bounded timeout (<=5s per D6). Maps:
/// - 2xx `valid == true` -> [PromotionValidationValid]
/// - 2xx `valid == false` -> [PromotionValidationRejected] (definitive)
/// - timeout / network / 5xx / 401 / 403 / 429 / unconfigured / malformed ->
///   [PromotionValidationUnavailable] (triggers local fallback with
///   `validationPending: true`).
class DioPromotionValidationPort implements PromotionValidationPort {
  static const Duration validationTimeout = Duration(seconds: 5);

  final Dio _dio;

  DioPromotionValidationPort(this._dio);

  @override
  Future<PromotionValidationOutcome> validate({
    required String code,
    String? customerId,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        // Leading slash: Dio 5 concatenates baseUrl + path literally, and the
        // production baseUrl ('https://api.nhilospos.com/api') has no trailing
        // slash — a relative path would resolve to '/apipromotions/validate'.
        '/promotions/validate',
        data: <String, dynamic>{
          'code': code,
          'customerId': customerId,
        },
        options: Options(
          connectTimeout: validationTimeout,
          sendTimeout: validationTimeout,
          receiveTimeout: validationTimeout,
        ),
      );
      return _parseResponse(response.data);
    } on DioException catch (error) {
      final statusCode = error.response?.statusCode;
      return PromotionValidationUnavailable(
        statusCode != null
            ? 'Validación online no disponible (HTTP $statusCode).'
            : 'Sin conexión para validar el código en línea.',
      );
    } catch (_) {
      return const PromotionValidationUnavailable(
        'Error inesperado al validar el código en línea.',
      );
    }
  }

  PromotionValidationOutcome _parseResponse(Map<String, dynamic>? body) {
    if (body == null) {
      return const PromotionValidationUnavailable(
        'Respuesta vacía del servidor al validar promoción.',
      );
    }
    final valid = body['valid'];
    if (valid is! bool) {
      return const PromotionValidationUnavailable(
        'Respuesta inválida del servidor al validar promoción.',
      );
    }
    final snapshot = PromotionSnapshot.fromJson(
      body['promotion'] is Map<String, dynamic>
          ? body['promotion'] as Map<String, dynamic>
          : null,
    );
    if (valid) {
      if (snapshot == null) {
        return const PromotionValidationUnavailable(
          'Respuesta incompleta del servidor al validar promoción.',
        );
      }
      return PromotionValidationValid(snapshot);
    }

    final reasonCode = body['reasonCode'];
    if (reasonCode is! String || reasonCode.trim().isEmpty) {
      return const PromotionValidationUnavailable(
        'Respuesta de rechazo sin motivo válido del servidor.',
      );
    }
    return PromotionValidationRejected(
      reasonCode: reasonCode.trim(),
      promotion: snapshot,
    );
  }
}
