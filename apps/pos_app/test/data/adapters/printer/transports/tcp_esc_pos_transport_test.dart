import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/adapters/printer/transports/tcp_esc_pos_transport.dart';
import 'package:pos_app/domain/ports/esc_pos_transport.dart';

void main() {
  group('TcpEscPosTransport', () {
    test('send delivers raw bytes to the printer socket', () async {
      final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(server.close);

      final received = <int>[];
      final done = Completer<void>();
      server.listen((client) {
        client.listen(
          received.addAll,
          onDone: done.complete,
          onError: done.completeError,
        );
      });

      final transport = TcpEscPosTransport(
        host: '127.0.0.1',
        port: server.port,
        timeout: const Duration(seconds: 2),
      );

      await transport.send(const [0x1B, 0x40, 0x0A]);
      await done.future;

      expect(received, [0x1B, 0x40, 0x0A]);
    });

    test('isReachable is true when the socket accepts a connection', () async {
      final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(server.close);
      server.listen((client) => client.destroy());

      final transport = TcpEscPosTransport(
        host: '127.0.0.1',
        port: server.port,
        timeout: const Duration(seconds: 2),
      );

      expect(await transport.isReachable(), isTrue);
    });

    test('isReachable is false when no endpoint is configured', () async {
      final transport = TcpEscPosTransport(host: '  ');

      expect(await transport.isReachable(), isFalse);
    });

    test('isReachable is false when the port is closed', () async {
      final probe = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
      final closedPort = probe.port;
      await probe.close();

      final transport = TcpEscPosTransport(
        host: '127.0.0.1',
        port: closedPort,
        timeout: const Duration(seconds: 2),
      );

      expect(await transport.isReachable(), isFalse);
    });

    test(
      'send without a configured IP fails offline with an actionable reason',
      () async {
        final transport = TcpEscPosTransport(host: '');

        await expectLater(
          transport.send(const [0x1B, 0x40]),
          throwsA(
            isA<EscPosTransportException>()
                .having((e) => e.isOffline, 'isOffline', isTrue)
                .having(
                  (e) => e.message,
                  'message',
                  contains('IP configurada'),
                ),
          ),
        );
      },
    );

    test('send to a closed port fails offline', () async {
      final probe = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
      final closedPort = probe.port;
      await probe.close();

      final transport = TcpEscPosTransport(
        host: '127.0.0.1',
        port: closedPort,
        timeout: const Duration(seconds: 2),
      );

      await expectLater(
        transport.send(const [0x1B, 0x40]),
        throwsA(
          isA<EscPosTransportException>().having(
            (e) => e.isOffline,
            'isOffline',
            isTrue,
          ),
        ),
      );
    });
  });
}
