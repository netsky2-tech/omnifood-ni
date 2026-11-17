import 'dart:typed_data';

import 'package:flutter/services.dart';

import '../../../../domain/ports/esc_pos_transport.dart';

class BluetoothPrinterDevice {
  const BluetoothPrinterDevice({required this.name, required this.address});

  final String name;
  final String address;

  factory BluetoothPrinterDevice.fromMap(Map<Object?, Object?> map) {
    final rawName = (map['name'] as String?)?.trim() ?? '';
    final rawAddress = (map['address'] as String?)?.trim() ?? '';
    return BluetoothPrinterDevice(
      name: rawName.isEmpty ? 'Impresora Bluetooth' : rawName,
      address: rawAddress,
    );
  }
}

class BluetoothEscPosTransport implements EscPosTransport {
  BluetoothEscPosTransport({required this.address, MethodChannel? channel})
    : _channel = channel ?? const MethodChannel(channelName);

  static const String channelName = 'com.nhilos.pos/escpos_bluetooth';

  final String address;
  final MethodChannel _channel;

  bool get hasDevice => address.trim().isNotEmpty;

  static Future<List<BluetoothPrinterDevice>> pairedDevices({
    MethodChannel? channel,
  }) async {
    final messenger = channel ?? const MethodChannel(channelName);
    final raw = await messenger.invokeMethod<List<dynamic>>(
      'listPairedDevices',
    );
    if (raw == null) return const [];
    return raw
        .whereType<Map<Object?, Object?>>()
        .map(BluetoothPrinterDevice.fromMap)
        .where((device) => device.address.isNotEmpty)
        .toList(growable: false);
  }

  static Future<bool> requestPermissions({MethodChannel? channel}) async {
    final messenger = channel ?? const MethodChannel(channelName);
    try {
      return await messenger.invokeMethod<bool>('requestPermissions') ?? false;
    } on PlatformException {
      return false;
    } on MissingPluginException {
      return false;
    }
  }

  @override
  Future<void> send(List<int> bytes) async {
    if (!hasDevice) {
      throw const EscPosTransportException(
        'La impresora Bluetooth no tiene una dirección configurada.',
        isOffline: true,
      );
    }

    try {
      final connected = await _channel.invokeMethod<bool>('connect', {
        'address': address.trim(),
      });
      if (connected != true) {
        throw const EscPosTransportException(
          'No se pudo conectar a la impresora Bluetooth.',
          isOffline: true,
        );
      }

      final written = await _channel.invokeMethod<bool>('write', {
        'bytes': Uint8List.fromList(bytes),
      });
      if (written != true) {
        throw const EscPosTransportException(
          'La impresora Bluetooth no confirmó la recepción de los datos.',
          isOffline: true,
        );
      }
    } on PlatformException catch (error) {
      final isOffline =
          error.code == 'NOT_CONNECTED' || error.code == 'CONNECT_FAILED';
      throw EscPosTransportException(
        error.message ?? 'No se pudo imprimir por Bluetooth.',
        isOffline: isOffline,
      );
    } on MissingPluginException {
      throw const EscPosTransportException(
        'El servicio Bluetooth no está disponible en este dispositivo.',
        isOffline: true,
      );
    }
  }

  @override
  Future<bool> isReachable() async {
    if (!hasDevice) return false;
    try {
      return await _channel.invokeMethod<bool>('isConnected') ?? false;
    } on PlatformException {
      return false;
    } on MissingPluginException {
      return false;
    }
  }

  @override
  Future<void> dispose() async {
    try {
      await _channel.invokeMethod<bool>('disconnect');
    } catch (_) {
      // The transport is already unusable; disposal must not throw.
    }
  }
}
