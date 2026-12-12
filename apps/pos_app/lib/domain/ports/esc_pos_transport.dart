class EscPosTransportException implements Exception {
  const EscPosTransportException(this.message, {this.isOffline = false});

  final String message;
  final bool isOffline;

  @override
  String toString() => message;
}

abstract class EscPosTransport {
  Future<void> send(List<int> bytes);

  Future<bool> isReachable();

  Future<void> dispose();
}
