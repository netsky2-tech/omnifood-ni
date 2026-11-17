import 'dart:async';
import 'dart:io';

import '../../../../domain/ports/esc_pos_transport.dart';

class TcpEscPosTransport implements EscPosTransport {
  TcpEscPosTransport({
    required this.host,
    this.port = 9100,
    this.timeout = const Duration(seconds: 5),
  });

  final String host;
  final int port;
  final Duration timeout;

  bool get hasEndpoint => host.trim().isNotEmpty;

  @override
  Future<void> send(List<int> bytes) async {
    if (!hasEndpoint) {
      throw const EscPosTransportException(
        'La impresora de red no tiene una IP configurada.',
        isOffline: true,
      );
    }

    Socket? socket;
    try {
      socket = await Socket.connect(host.trim(), port, timeout: timeout);
      socket.setOption(SocketOption.tcpNoDelay, true);
      socket.add(bytes);
      await socket.flush();
      await socket.close();
    } on SocketException catch (error) {
      throw EscPosTransportException(
        'No se pudo conectar a la impresora ${host.trim()}:$port. '
        'Verifique la IP, el puerto y que la impresora esté encendida. '
        '${error.message}',
        isOffline: true,
      );
    } on TimeoutException {
      throw EscPosTransportException(
        'La impresora ${host.trim()}:$port no respondió a tiempo.',
        isOffline: true,
      );
    } finally {
      socket?.destroy();
    }
  }

  @override
  Future<bool> isReachable() async {
    if (!hasEndpoint) return false;

    Socket? socket;
    try {
      socket = await Socket.connect(host.trim(), port, timeout: timeout);
      return true;
    } on SocketException {
      return false;
    } on TimeoutException {
      return false;
    } finally {
      socket?.destroy();
    }
  }

  @override
  Future<void> dispose() async {}
}
