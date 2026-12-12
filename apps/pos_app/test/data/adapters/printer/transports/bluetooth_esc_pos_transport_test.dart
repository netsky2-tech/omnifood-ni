import 'dart:typed_data';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pos_app/data/adapters/printer/transports/bluetooth_esc_pos_transport.dart';
import 'package:pos_app/domain/ports/esc_pos_transport.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const channel = MethodChannel(BluetoothEscPosTransport.channelName);
  late TestDefaultBinaryMessenger messenger;

  setUp(() {
    messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  });

  tearDown(() {
    messenger.setMockMethodCallHandler(channel, null);
  });

  void mockHandler(Future<Object?> Function(MethodCall call) handler) {
    messenger.setMockMethodCallHandler(channel, handler);
  }

  group('BluetoothEscPosTransport', () {
    test('pairedDevices maps names and filters blank addresses', () async {
      mockHandler((call) async {
        expect(call.method, 'listPairedDevices');
        return [
          {'name': '  Printer 58mm  ', 'address': ' AA:BB:CC:DD:EE:FF '},
          {'name': '   ', 'address': '11:22:33:44:55:66'},
          {'name': 'No address', 'address': '   '},
        ];
      });

      final devices = await BluetoothEscPosTransport.pairedDevices(
        channel: channel,
      );

      expect(devices, hasLength(2));
      expect(devices[0].name, 'Printer 58mm');
      expect(devices[0].address, 'AA:BB:CC:DD:EE:FF');
      expect(devices[1].name, 'Impresora Bluetooth');
    });

    test('requestPermissions returns the platform answer', () async {
      mockHandler((call) async {
        expect(call.method, 'requestPermissions');
        return true;
      });

      expect(
        await BluetoothEscPosTransport.requestPermissions(channel: channel),
        isTrue,
      );
    });

    test('requestPermissions swallows a platform denial', () async {
      mockHandler((call) async {
        throw PlatformException(code: 'PERMISSION_DENIED');
      });

      expect(
        await BluetoothEscPosTransport.requestPermissions(channel: channel),
        isFalse,
      );
    });

    test('send connects then writes the exact bytes', () async {
      final calls = <String>[];
      final written = <int>[];

      mockHandler((call) async {
        calls.add(call.method);
        final arguments = call.arguments as Map<Object?, Object?>;
        if (call.method == 'connect') {
          expect(arguments['address'], 'AA:BB:CC:DD:EE:FF');
          return true;
        }
        if (call.method == 'write') {
          written.addAll(arguments['bytes'] as Uint8List);
          return true;
        }
        fail('unexpected method ${call.method}');
      });

      final transport = BluetoothEscPosTransport(
        address: ' AA:BB:CC:DD:EE:FF ',
        channel: channel,
      );

      await transport.send(const [0x1B, 0x40, 0x0A]);

      expect(calls, ['connect', 'write']);
      expect(written, [0x1B, 0x40, 0x0A]);
    });

    test(
      'send without an address fails offline before touching the platform',
      () async {
        var platformCalled = false;
        mockHandler((call) async {
          platformCalled = true;
          return true;
        });

        final transport = BluetoothEscPosTransport(
          address: '  ',
          channel: channel,
        );

        await expectLater(
          transport.send(const [0x1B, 0x40]),
          throwsA(
            isA<EscPosTransportException>()
                .having((e) => e.isOffline, 'isOffline', isTrue)
                .having(
                  (e) => e.message,
                  'message',
                  contains('dirección configurada'),
                ),
          ),
        );
        expect(platformCalled, isFalse);
      },
    );

    test('send reports a rejected connection as offline', () async {
      mockHandler((call) async {
        if (call.method == 'connect') return false;
        fail('write must not run after a rejected connection');
      });

      final transport = BluetoothEscPosTransport(
        address: 'AA:BB',
        channel: channel,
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

    test('send maps a platform connect failure as offline', () async {
      mockHandler((call) async {
        throw PlatformException(
          code: 'CONNECT_FAILED',
          message: 'No se pudo conectar a la impresora Bluetooth.',
        );
      });

      final transport = BluetoothEscPosTransport(
        address: 'AA:BB',
        channel: channel,
      );

      await expectLater(
        transport.send(const [0x1B, 0x40]),
        throwsA(
          isA<EscPosTransportException>()
              .having((e) => e.isOffline, 'isOffline', isTrue)
              .having(
                (e) => e.message,
                'message',
                'No se pudo conectar a la impresora Bluetooth.',
              ),
        ),
      );
    });

    test('send maps an unexpected platform failure as non-offline', () async {
      mockHandler((call) async {
        throw PlatformException(
          code: 'WRITE_FAILED',
          message: 'Respuesta inválida.',
        );
      });

      final transport = BluetoothEscPosTransport(
        address: 'AA:BB',
        channel: channel,
      );

      await expectLater(
        transport.send(const [0x1B, 0x40]),
        throwsA(
          isA<EscPosTransportException>()
              .having((e) => e.isOffline, 'isOffline', isFalse)
              .having((e) => e.message, 'message', 'Respuesta inválida.'),
        ),
      );
    });

    test('isReachable asks the native link state', () async {
      mockHandler((call) async {
        expect(call.method, 'isConnected');
        return true;
      });

      final transport = BluetoothEscPosTransport(
        address: 'AA:BB',
        channel: channel,
      );

      expect(await transport.isReachable(), isTrue);
    });

    test('dispose swallows a platform failure', () async {
      mockHandler((call) async {
        throw PlatformException(code: 'NOT_CONNECTED');
      });

      final transport = BluetoothEscPosTransport(
        address: 'AA:BB',
        channel: channel,
      );

      await transport.dispose();
    });
  });
}
