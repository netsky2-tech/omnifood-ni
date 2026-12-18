import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/network/dio_voucher_redemption_port.dart';
import 'package:pos_app/domain/ports/voucher_redemption_port.dart';

/// Issue #924 (T4/S10/S22/S23): the wire outcome mapping of the redemption
/// port. The backend is online-authoritative (D9): 2xx = the descriptor is
/// real, 4xx = the uniform rejection, and ANY transport failure (timeout,
/// connection error, unconfigured backend, 5xx) = the offline outcome —
/// NEVER a false success (S23: cero éxito falso).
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
  final dio = Dio();
  dio.httpClientAdapter = _StubAdapter(respond);
  return dio;
}

const descriptorBody = {
  'voucher_id': 'voucher-uuid-1',
  'code': 'ABCD-EFGH-JK',
  'status': 'RESERVED',
  'value_type': 'PERCENTAGE_DISCOUNT',
  'value': 10,
  'min_purchase': 200,
  'product_scope': null,
  'category_scope': null,
  'expires_at': '2026-12-31T06:00:00.000Z',
  'reserved_until': '2026-12-18T21:00:00.000Z',
  'redemption_id': 'redemption-uuid-1',
};

void main() {
  group('DioVoucherRedemptionPort.redeem — outcome mapping', () {
    test('a 2xx response maps to ACCEPTED with the parsed descriptor', () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async {
          expect(options.path, contains('vouchers/redeem'));
          expect(options.method, 'POST');
          final body = options.data as Map<String, dynamic>;
          expect(body['code'], 'ABCD-EFGH-JK');
          expect(body['idempotency_key'], 'idem-1');
          expect(body['terminal_id'], 'TERM-01');
          return ResponseBody.fromString(
            jsonEncode(descriptorBody),
            201,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }),
      );

      final outcome = await port.redeem(
        'ABCD-EFGH-JK',
        idempotencyKey: 'idem-1',
        terminalId: 'TERM-01',
      );

      expect(outcome, isA<VoucherRedemptionAccepted>());
      final descriptor =
          (outcome as VoucherRedemptionAccepted).descriptor;
      expect(descriptor.voucherId, 'voucher-uuid-1');
      expect(descriptor.code, 'ABCD-EFGH-JK');
      expect(descriptor.valueType, VoucherValueType.percentageDiscount);
      expect(descriptor.value, 10.0);
      expect(descriptor.minPurchase, 200.0);
      expect(descriptor.redemptionId, 'redemption-uuid-1');
      expect(descriptor.expiresAt, isNotNull);
      expect(descriptor.reservedUntil, isNotNull);
    });

    test(
        'a 4xx response maps to REJECTED with the backend uniform message verbatim (S22/D8)',
        () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => ResponseBody.fromString(
              '{"message": "El código no es válido o ya no está activo"}',
              400,
              headers: {
                Headers.contentTypeHeader: [Headers.jsonContentType],
              },
            )),
      );

      final outcome = await port.redeem(
        'XXXX-YYYY-ZZ',
        idempotencyKey: 'idem-2',
      );

      expect(outcome, isA<VoucherRedemptionRejected>());
      expect((outcome as VoucherRedemptionRejected).message,
          'El código no es válido o ya no está activo');
    });

    test(
        'a 4xx without a parseable message still rejects (never fabricates a success)',
        () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => ResponseBody.fromString('oops', 422)),
      );

      final outcome = await port.redeem('XXXX', idempotencyKey: 'idem-3');

      expect(outcome, isA<VoucherRedemptionRejected>());
      expect((outcome as VoucherRedemptionRejected).message, isNotEmpty);
    });

    test('a connection error maps to OFFLINE (S23: the sale continues)', () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async =>
            throw DioException.connectionError(
              requestOptions: options,
              reason: 'network unreachable',
            )),
      );

      final outcome = await port.redeem('ABCD', idempotencyKey: 'idem-4');

      expect(outcome, isA<VoucherRedemptionOffline>());
      expect((outcome as VoucherRedemptionOffline).message, isNotEmpty);
    });

    test('a timeout maps to OFFLINE (S23)', () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => throw DioException(
              requestOptions: options,
              type: DioExceptionType.receiveTimeout,
            )),
      );

      final outcome = await port.redeem('ABCD', idempotencyKey: 'idem-5');

      expect(outcome, isA<VoucherRedemptionOffline>());
    });

    test('a 5xx maps to OFFLINE (server unreachable ≠ rejection)', () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => ResponseBody.fromString('', 503)),
      );

      final outcome = await port.redeem('ABCD', idempotencyKey: 'idem-6');

      expect(outcome, isA<VoucherRedemptionOffline>());
    });

    test('an unknown value_type from a future backend rejects (never applies)',
        () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => ResponseBody.fromString(
              jsonEncode({
                ...descriptorBody,
                'value_type': 'FREE_ITEM',
              }),
              200,
              headers: {
                Headers.contentTypeHeader: [Headers.jsonContentType],
              },
            )),
      );

      final outcome = await port.redeem('ABCD', idempotencyKey: 'idem-7');

      expect(outcome, isA<VoucherRedemptionRejected>());
    });
  });

  group('DioVoucherRedemptionPort.confirm — outcome mapping', () {
    test('a 2xx confirm maps to ACCEPTED with the descriptor', () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async {
          expect(options.path, contains('vouchers/confirm'));
          final body = options.data as Map<String, dynamic>;
          expect(body['voucher_id'], 'voucher-uuid-1');
          expect(body['invoice_id'], 'inv-1');
          expect(body['terminal_id'], 'TERM-01');
          expect(body['redemption_id'], 'redemption-uuid-1');
          return ResponseBody.fromString(
            jsonEncode({
              ...descriptorBody,
              'status': 'REDEEMED',
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }),
      );

      final outcome = await port.confirm(
        voucherId: 'voucher-uuid-1',
        invoiceId: 'inv-1',
        terminalId: 'TERM-01',
        redemptionId: 'redemption-uuid-1',
      );

      expect(outcome, isA<VoucherRedemptionAccepted>());
    });

    test('confirm omits redemption_id when null', () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async {
          final body = options.data as Map<String, dynamic>;
          expect(body.containsKey('redemption_id'), isFalse);
          return ResponseBody.fromString(
            jsonEncode({
              ...descriptorBody,
              'status': 'REDEEMED',
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }),
      );

      final outcome = await port.confirm(
        voucherId: 'voucher-uuid-1',
        invoiceId: 'inv-1',
      );

      expect(outcome, isA<VoucherRedemptionAccepted>());
    });

    test('a 4xx confirm maps to REJECTED (hold elapsed / already consumed)',
        () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => ResponseBody.fromString(
              '{"message": "La reserva del vale ya no está activa. Vuelve a canjear el código."}',
              400,
              headers: {
                Headers.contentTypeHeader: [Headers.jsonContentType],
              },
            )),
      );

      final outcome = await port.confirm(
        voucherId: 'voucher-uuid-1',
        invoiceId: 'inv-1',
      );

      expect(outcome, isA<VoucherRedemptionRejected>());
    });

    test('a connection error on confirm maps to OFFLINE (retried by the outbox)',
        () async {
      final port = DioVoucherRedemptionPort(
        _dioWith((options) async => throw DioException(
              requestOptions: options,
              type: DioExceptionType.connectionTimeout,
            )),
      );

      final outcome = await port.confirm(
        voucherId: 'voucher-uuid-1',
        invoiceId: 'inv-1',
      );

      expect(outcome, isA<VoucherRedemptionOffline>());
    });
  });
}
