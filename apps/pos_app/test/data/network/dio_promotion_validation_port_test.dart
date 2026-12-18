import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/core/config/production_transport_config.dart';
import 'package:pos_app/data/network/dio_promotion_validation_port.dart';
import 'package:pos_app/data/network/unconfigured_backend_interceptor.dart';
import 'package:pos_app/data/services/api_base_url_service.dart';
import 'package:pos_app/domain/models/sales/promotion.dart';
import 'package:pos_app/domain/ports/promotion_validation_port.dart';

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this._respond);

  final Future<ResponseBody> Function(RequestOptions options) _respond;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      _respond(options);
}

Dio _dioWith(Future<ResponseBody> Function(RequestOptions options) respond) {
  // Mirrors the production transport options (connect/send/receive = 15s) so
  // the per-call <=5s validation timeout is proven to override them.
  final dio = Dio(
    productionTransportOptions('https://api.nhilospos.com/api'),
  );
  dio.httpClientAdapter = _StubAdapter(respond);
  return dio;
}

Map<String, dynamic> _snapshotJson({
  String id = 'promo-1',
  String code = 'ALFA10',
  bool isActive = true,
}) =>
    {
      'id': id,
      'code': code,
      'name': 'Convenio Alfa',
      'type': 'convenio',
      'restrictionType': 'customer',
      'targetCustomerId': 'cust-1',
      'discountType': 'percentage',
      'discountValue': 10,
      'minPurchase': 0,
      'startDate': null,
      'endDate': null,
      'isActive': isActive,
      'maxUses': 5,
      'maxUsesPeriod': 'month',
      'usedCount': 1,
    };

void main() {
  group('DioPromotionValidationPort.validate — D6 outcome mapping', () {
    test('200 valid=true maps to PromotionValidationValid with snapshot',
        () async {
      final port = DioPromotionValidationPort(
        _dioWith((options) async {
          expect(
            options.uri.toString(),
            'https://api.nhilospos.com/api/promotions/validate',
          );
          expect(options.method, 'POST');
          final body = options.data as Map<String, dynamic>;
          expect(body['code'], 'ALFA10');
          expect(body['customerId'], 'cust-1');
          expect(
            options.connectTimeout,
            DioPromotionValidationPort.validationTimeout,
          );
          expect(
            options.sendTimeout,
            DioPromotionValidationPort.validationTimeout,
          );
          expect(
            options.receiveTimeout,
            DioPromotionValidationPort.validationTimeout,
          );
          return ResponseBody.fromString(
            jsonEncode({
              'valid': true,
              'reasonCode': null,
              'promotion': _snapshotJson(),
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }),
      );

      final outcome = await port.validate(code: 'ALFA10', customerId: 'cust-1');
      expect(outcome, isA<PromotionValidationValid>());
      final valid = outcome as PromotionValidationValid;
      expect(valid.promotion.id, 'promo-1');
      expect(valid.promotion.code, 'ALFA10');
      expect(valid.promotion.type, PromotionType.convenio);
      expect(valid.promotion.discountValue, 10.0);
      expect(valid.promotion.maxUses, 5);
      expect(valid.promotion.maxUsesPeriod, 'month');
      expect(valid.promotion.usedCount, 1);
    });

    test('200 valid=false maps to PromotionValidationRejected with reasonCode',
        () async {
      final port = DioPromotionValidationPort(
        _dioWith((_) async {
          return ResponseBody.fromString(
            jsonEncode({
              'valid': false,
              'reasonCode': 'PROMOTION_INACTIVE',
              'promotion': _snapshotJson(isActive: false),
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }),
      );

      final outcome = await port.validate(code: 'ALFA10', customerId: 'cust-1');
      expect(outcome, isA<PromotionValidationRejected>());
      final rejected = outcome as PromotionValidationRejected;
      expect(rejected.reasonCode, 'PROMOTION_INACTIVE');
      expect(rejected.promotion?.id, 'promo-1');
      expect(rejected.promotion?.isActive, isFalse);
    });

    for (final status in [401, 403, 429, 500, 503]) {
      test('HTTP $status maps to PromotionValidationUnavailable (triggers D6 local fallback)',
          () async {
        final port = DioPromotionValidationPort(
          _dioWith((options) async {
            throw DioException(
              requestOptions: options,
              type: DioExceptionType.badResponse,
              response: Response(requestOptions: options, statusCode: status),
            );
          }),
        );

        final outcome = await port.validate(code: 'ALFA10');
        expect(outcome, isA<PromotionValidationUnavailable>());
      });
    }

    test('timeout and connection error map to PromotionValidationUnavailable',
        () async {
      final timeoutPort = DioPromotionValidationPort(
        _dioWith((options) async {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.receiveTimeout,
          );
        }),
      );
      expect(
        await timeoutPort.validate(code: 'ALFA10'),
        isA<PromotionValidationUnavailable>(),
      );

      final networkPort = DioPromotionValidationPort(
        _dioWith((options) async {
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
          );
        }),
      );
      expect(
        await networkPort.validate(code: 'ALFA10'),
        isA<PromotionValidationUnavailable>(),
      );
    });

    test('UnconfiguredBackendException maps to PromotionValidationUnavailable',
        () async {
      final port = DioPromotionValidationPort(
        _dioWith((options) async {
          throw UnconfiguredBackendException(
            options,
            ApiBaseUrlSource.unconfigured,
          );
        }),
      );
      expect(
        await port.validate(code: 'ALFA10'),
        isA<PromotionValidationUnavailable>(),
      );
    });

    test('malformed 200 payload maps to PromotionValidationUnavailable',
        () async {
      final port = DioPromotionValidationPort(
        _dioWith((_) async {
          return ResponseBody.fromString(
            jsonEncode({'valid': true, 'promotion': null}),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }),
      );
      expect(
        await port.validate(code: 'ALFA10'),
        isA<PromotionValidationUnavailable>(),
      );
    });
  });
}
