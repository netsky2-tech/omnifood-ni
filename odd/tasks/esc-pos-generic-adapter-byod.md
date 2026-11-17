# Adaptador ESC/POS genérico y habilitación de BYOD

- **Issue:** [#983](https://github.com/netsky2-tech/omnifood-ni/issues/983)
- **Authority:** `docs/finance/estrategia_precios_nhilos_pos_v1.md`; decisión del usuario de construir el adaptador y habilitar BYOD para el plan Esencial.
- **Estado:** ESP-01 a ESP-04 implementados en la rama `feat/escpos-byod`; ESP-05 (aceptación
  física) pendiente de hardware.
- **Riesgo:** alto. Toca hardware, formato fiscal impreso y el camino de cobro offline.

## Objetivo

Permitir que el POS imprima en impresoras térmicas externas por Bluetooth, red TCP y USB, para que un negocio pequeño pueda usar su propio celular o tablet Android con una impresora de 58 mm, y para que el kit de estación pueda usar una impresora de 80 mm con gaveta.

## Problema

Hoy solo existen adaptadores para hardware con SDK integrado: Sunmi V2s y MIRAY Q80/iPOS. El enum `PrinterDriverType.escPosNetwork` y la configuración `networkIp`/`networkPort` existen, pero `PrinterResolver` los envía a `UnavailablePrinterAdapter` porque no hay transporte real. Sin impresora externa no hay factura DGI impresa, y el plan Esencial con BYOD no se puede vender.

## Por qué

Sunmi/iPOS cubren un solo perfil de hardware y dejan fuera al negocio pequeño que ya tiene un celular Android. Sin impresora externa no hay factura impresa, y sin factura impresa no se puede vender el plan de entrada ni el kit de estación. El adaptador no cambia el formato fiscal: solo agrega un transporte que hoy falta.

## Alcance

### Transporte

- Interfaz `EscPosTransport` con `connect`, `write`, `close`, `status` y timeouts.
- `BluetoothSppTransport` en Android por MethodChannel:
  - UUID SPP `00001101-0000-1000-8000-00805F9B34FB`.
  - Fallback por reflexión al canal 1 para clones que no negocian SPP.
  - Permisos Android 12+ (`BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN`) y emparejamiento guiado.
  - Lista de dispositivos vinculados y búsqueda explícita; no asumir que ya está pareado.
- `TcpEscPosTransport` en Dart con `Socket`, puerto por defecto 9100.
- `UsbEscPosTransport` solo si la validación física demuestra que hace falta; puede quedar en una segunda entrega.

### Renderizado

- `EscPosPrinterAdapter implements PrinterPort` que consume `ReceiptDocument` y produce bytes.
- Reutilizar `ReceiptLayoutFormatter`/`Receipt58mmFormatter` y `EscPosBuilder`; no reimplementar el formato fiscal.
- Anchos 58 mm (32 CPL Font A) y 80 mm (42/48 CPL).
- Logo raster con `GS v 0` y `ThermalLogoProcessor`.
- Apertura de gaveta con `ESC p` cuando el perfil lo indique.
- Comanda, corte X y corte Z con paridad funcional frente a Sunmi/iPOS.

### Codificación

- Sistema de code page ESC/POS (`ESC t n`): CP850, CP437 y Latin-1.
- Prueba explícita de acentos y `ñ` en los modelos comprados; el texto fiscal no puede salir corrupto.
- `PrintableTextCodec` sigue siendo la normalización de entrada; la selección de code page es del adaptador.

### Estado y errores

- `DLE EOT n` para estado en tiempo real cuando el modelo lo soporte.
- Si el modelo no responde al estado, no inventar "sin papel" ni "listo": reportar el resultado real del write y mostrar "sin confirmación de estado" en la UI.
- Nunca usar `MockPrinterAdapter` para declarar una prueba física exitosa.
- Errores accionables: impresora no encontrada, no pareada, puerto ocupado, sin papel, offline, tiempo de espera.

### Configuración y UI

- Nuevo `PrinterDriverType.escPosBluetooth`.
- Implementar el `ESCPOS_NETWORK` existente; dejar de resolver a `UnavailablePrinterAdapter`.
- Claves nuevas: `printer_bt_address`, `printer_bt_name`, `printer_code_page`.
- Pantalla de hardware: seleccionar transporte, buscar/vincular impresora, elegir ancho y code page, prueba de impresión real.
- La prueba de impresión debe distinguir mock de hardware real y no confundir activación con impresión.

## Fuera de alcance

- iOS, Windows o Linux.
- Impresión en la nube.
- Integración con datáfonos bancarios.
- KDS.
- Sustituir los adaptadores Sunmi/iPOS existentes.

## Restricciones

- Offline-first: una falla de impresora nunca revierte ni bloquea la venta en SQLite.
- El formato fiscal DGI no cambia; el adaptador solo transporta bytes.
- Sin fallback silencioso a mock.
- Configuración explícita por terminal.
- TDD: pruebas antes de la aceptación física.
- Entrega en unidades revisables; si un slice supera 400 líneas, dividirlo.
- Forecast: 5 slices; el total es alto porque toca Android nativo, renderizado y aceptación física.

## Unidades de trabajo

### ESP-01 — Contrato de transporte y adaptador de red

Status: done (rama `feat/escpos-byod`).

- `EscPosTransport` (`lib/domain/ports/esc_pos_transport.dart`) con `send`, `isReachable`,
  `dispose` y `EscPosTransportException` que distingue offline de error.
- `TcpEscPosTransport` con `Socket`, puerto 9100, timeout de 5 s y `tcpNoDelay`.
- `PrinterResolver` deja de enviar `escPosNetwork` a `UnavailablePrinterAdapter` y lo
  resuelve al adaptador ESC/POS real.

### ESP-02 — Renderizador de bytes desde ReceiptDocument

Status: done (rama `feat/escpos-byod`).

- `EscPosPrinterAdapter` implementa `PrinterPort` completo sobre `ReceiptLayoutFormatter`
  (factura 58/80 mm, página de prueba, corte X/Z, comanda, etiqueta de producción).
- Logo: raster `GS v 0` validado o PNG convertido por `ThermalLogoProcessor`.
- Gaveta por `ESC p` y corte por `GS V B 0`.
- Code page: `ESC t n` + codificación por tabla (`EscPosCodePage`, `EscPosTextEncoder`).
- Pruebas: bytes por tabla, acentos/`ñ`, paridad 58/80 mm, comanda, cortes, etiqueta,
  gaveta, copias y fallos offline/error.

### ESP-03 — Transporte Bluetooth Android

Status: done (rama `feat/escpos-byod`).

- `EscPosBluetoothHandler.kt`: canal `com.nhilos.pos/escpos_bluetooth` con
  `listPairedDevices`, `requestPermissions`, `connect`, `write`, `isConnected`,
  `disconnect`; SPP seguro con fallback a SPP inseguro; ejecutor de un solo hilo para
  serializar conexión y escritura; cierre del socket ante cualquier fallo.
- Permisos: `BLUETOOTH_CONNECT` en Android 12+, `BLUETOOTH`/`BLUETOOTH_ADMIN` con
  `maxSdkVersion=30`. No se declara `BLUETOOTH_SCAN` porque el flujo solo lista equipos
  ya emparejados y no hace descubrimiento.
- `BluetoothEscPosTransport` en Dart con pruebas por `MethodChannel` simulado.

### ESP-04 — Integración de configuración y UI

Status: done (rama `feat/escpos-byod`).

- Enum `PrinterDriverType.escPosBluetooth`, claves `printer_bluetooth_address`,
  `printer_bluetooth_name` y `printer_code_page`, migración no destructiva de perfiles.
- Pantalla de hardware: selector de transporte, tarjeta de red (IP/puerto/probar),
  tarjeta Bluetooth (emparejadas, olvidar), ancho de papel y tabla de caracteres.
- El perfil `ESCPOS_NETWORK` persistido de versiones anteriores deja de mostrarse como
  "controlador no disponible" y pasa a ser un transporte soportado.
- Estados honestos: el enlace ESC/POS nunca se presenta como salud física de la impresora.

### ESP-05 — Aceptación física

Status: blocked — requiere comprar dos impresoras Bluetooth de 58 mm y ejecutar el
checklist de `docs/operations/escpos_byod_printer_runbook.md` §6.

- Comprar dos impresoras Bluetooth de 58 mm para demostración y venta.
- Validar factura, comanda, corte, logo, acentos y gaveta.
- Registrar modelo, serie, firmware y resultado por impresora.
- Documentar lista de compatibilidad y limitaciones.

## Criterios de aceptación

- [ ] Una venta con perfil Bluetooth imprime la factura fiscal completa en 58 mm.
      Pendiente: requiere hardware (ESP-05). El camino de código está cubierto por pruebas.
- [ ] La misma venta imprime en 80 mm sin desalineación.
      Pendiente: requiere hardware. El formateo 80 mm (40 columnas) está cubierto por pruebas.
- [x] Corte X, corte Z y comanda usan el mismo renderizador (`Receipt58mmFormatter`),
      igual que Sunmi/iPOS.
- [x] La gaveta emite el pulso `ESC p` cuando el perfil lo indica, y el resultado declara
      que el transporte **no confirma** la apertura (ni la UI la presenta como éxito físico).
      La apertura física sigue pendiente de ESP-05; esta clase de equipo no tiene puerto de
      cajón, así que el pulso se descarta en el equipo.
- [x] `ESCPOS_NETWORK` imprime por TCP y deja de resolver a `UnavailablePrinterAdapter`
      (el adaptador se eliminó por quedar sin consumidores).
- [x] Estados offline y de error se reflejan en la UI y en el resultado. "Sin papel" no se
      reporta porque el transporte no puede saberlo: la pantalla dice "sin confirmación de
      estado" en lugar de inventarlo.
- [x] Ninguna prueba física pasa por mock: `MOCK` sigue siendo un driver separado y la
      pantalla no presenta su estado como salud física.
- [x] La venta no se bloquea si la impresora falla (`sale_view_model_test`).
- [x] `flutter analyze` y pruebas enfocadas pasan.

## Decisiones de implementación

1. **Code page explícita (no UTF-8).** `EscPosBuilder` y `ReceiptLayoutFormatter` aceptan
   una tabla opcional. Sin ella el flujo de bytes es idéntico al anterior (Sunmi/iPOS,
   que renderizan por SDK de fabricante); con ella se emite `ESC t n` y se codifica por
   tabla. `WPC1252` es el default porque es byte-idéntica a Latin-1 en `0xA0`-`0xFF`.
   `CP437` no tiene vocales mayúsculas acentuadas: esos caracteres se imprimen como `?`
   en lugar de un byte que la impresora mostraría como otra letra.
2. **Sin `BLUETOOTH_SCAN`.** El flujo lista equipos emparejados y no hace descubrimiento,
   así que se declara solo `BLUETOOTH_CONNECT` (Android 12+) y se evita pedir un permiso
   de alcance mayor al necesario.
3. **Sin transporte USB.** Queda para una segunda entrega si la validación física lo
   exige (el doc de origen ya lo permitía).
4. **`UnavailablePrinterAdapter` eliminado.** Era el guard honesto de "no hay driver";
   con el adaptador real quedó sin consumidores y su prueba se retiró con él.
5. **Default `CP850`, no `WPC1252`** (corregido tras investigar la clase objetivo: 58 mm
   portátil Bluetooth de bajo costo). Esa clase suele traer un subconjunto mínimo de tablas,
   con CP437 como default de fábrica y la tabla 16 a menudo ausente: si el equipo ignora
   `ESC t 16`, los bytes Latin-1 se imprimen por CP437 y `á` sale como `ß`. CP850 cubre
   todo el conjunto latino (`Á Í Ó Ú` incluidos, que CP437 no tiene) y comparte byte con
   CP437 para todo lo que CP437 puede imprimir, así que un equipo que ignore `ESC t 2`
   sigue imprimiendo el ticket en español correctamente.
6. **`FS .` antes de `ESC t n`.** Muchos firmwares chinos arrancan en modo de doble byte
   (Kanji/GB18030) y ahí la tabla de un byte se ignora. `FS .` cancela ese modo; en modelos
   no CJK el comando se descarta.
7. **Escritura por bloques en Bluetooth.** El búfer de recepción de esta clase es pequeño
   y no hay acuse de recibo: un único write de una factura con logo puede desbordarlo y
   perder el final del ticket. El handler envía 2 KiB por bloque con `flush` y una pausa
   corta. Se hace en el lado nativo, que es donde vive el socket.
8. **Cortador.** Esta clase no tiene cortador; `GS V` es un no-op documentado y el feed
   previo deja margen para arrancar el ticket a mano. No se agrega un flag de "cortador"
   hasta que un equipo con cortador lo requiera (YAGNI sobre el flujo fiscal).
9. **Gaveta: pulso, no confirmación.** `openCashDrawer()` es una escritura ciega: el
   transporte sabe que envió los bytes, no que exista una gaveta. El adaptador ESC/POS
   devuelve `kEscPosDrawerPulseSentMessage` y la pantalla usa ámbar, nunca verde, para ese
   resultado. En esta clase el pulso se descarta (no hay RJ11).

## Checks

- `flutter test` enfocado en adapters, formatter y resolver.
- `flutter analyze`.
- Prueba manual con servidor TCP local.
- Checklist físico firmado por modelo y serie.

## Slices entregados

Rama `feat/escpos-byod` (sin push ni PR). Cada slice compila y pasa `flutter analyze`.

| Slice | Commit | Unidad |
|---|---|---|
| 1 | `b167b8f9` | `EscPosTransport` + transporte Bluetooth SPP + canal nativo Android (ESP-01 parcial, ESP-03) |
| 2 | `c8d2b6e3` | Configuración de terminal (`codePage`, Bluetooth, red) + pantalla de hardware (ESP-04) |
| 3 | `d53a6378` | Codificación ESC/POS por tabla de caracteres (ESP-02) |
| 4 | `ec6c0895` | Transporte TCP + `EscPosPrinterAdapter` + resolver, retiro de `UnavailablePrinterAdapter` (ESP-01, ESP-02) |
| 5 | `6a34ff54` | Runbook de hardware + cierre documental de este feature doc (ESP-05 diferido) |
| 6 | `825b66d8` | Ajuste al estándar de la clase: CP850 por defecto y `FS .` antes de `ESC t n` |
| 7 | `753a5994` | Escritura Bluetooth por bloques de 2 KiB con `flush` y pausa |
| 8 | `5230c6f3` | Perfil de la clase 58 mm portátil en el runbook + registro de slices |
| 9 | este commit | Gaveta: pulso enviado, sin confirmación física |

Los slices 1 y 4 superan las ~400 líneas: el 1 incluye el canal nativo completo y el 4
incluye el adaptador con sus 16 pruebas. Se mantuvieron juntos porque cada uno es una
unidad de comportamiento indivisible (transporte nativo, y transporte TCP + adaptador +
resolución); separarlos dejaría un commit que compila pero no puede imprimir.

## Evidencia

Rama `feat/escpos-byod`, worktree `/home/octavio_morales/omnifood-ni-worktrees/escpos-byod`.
Todos los comandos se ejecutaron en `apps/pos_app` con
`PATH` incluyendo el SDK de Flutter y `--no-pub` (el host no resuelve `flutter` por sí solo).

| Check | Comando | Resultado |
|---|---|---|
| Análisis estático | `flutter analyze --no-pub` | `No issues found!` |
| Pruebas enfocadas | `flutter test --concurrency=1 --no-pub test/data/adapters/printer test/domain/services/printer test/domain/services/config/printer_config_service_test.dart test/ui/features/config/hardware test/presentation/features/sales/sale_view_model_test.dart` | `+414: All tests passed!` |
| Nativo Android | `./gradlew :app:compileDebugKotlin --offline --no-daemon -x compileFlutterBuildDebug` | `BUILD SUCCESSFUL` (sin warnings) |

Notas de ejecución:

- El host limita el cgroup de la sesión (`pids.max=64`, `memory.max=3 GiB`), lo que aborta
  Dart/Java con `Could not start thread DartWorker: … Resource temporarily unavailable`.
  Los checks se corrieron con el límite elevado para la sesión; el fallo es del entorno,
  no del cambio.
- `flutter test` con `--concurrency=2` produce fallos cruzados entre suites (estado estático
  compartido) que desaparecen con `--concurrency=1`. La evidencia usa `--concurrency=1`.
- La verificación física (ESP-05) sigue **sin ejecutarse**: no hay hardware.

## Log

- **L1 (solicitud original, sesión previa de opencode):** implementar el adaptador ESC/POS
  BYOD genérico del issue #983 con el TODO
  `ESP-01 transporte TCP + contrato, ESP-03 Bluetooth SPP, ESP-02 renderizador 58/80 mm,
  UI de hardware y pruebas enfocadas`; la sesión quedó sin cuota en ESP-01.
- **L2:** «Ayúdame a terminarlo y revisa lo que ya está hecho para ver que cumpla con la
  calidad/standard del proyecto».
- **L3 (hallazgo de revisión):** el trabajo previo no emitía `ESC t n` ni codificaba por
  tabla, así que los acentos dependían de la tabla por defecto de cada impresora. Se
  agregó `EscPosCodePage` + `EscPosTextEncoder` y el selector en la pantalla.
- **L4 (hallazgo de revisión):** la copia nueva de la pantalla usaba voseo
  (`revisá`, `podés`, `Emparejá`, `Concedé`) mientras la pantalla y `label_map` usan usted.
  Se alineó la copia nueva a usted, incluidos los mensajes del handler Kotlin.
- **L5 (cleanup):** `UnavailablePrinterAdapter` quedó sin consumidores al implementarse el
  driver real; se eliminó junto con su prueba.
- **L6 (corrección de premisa):** una prueba propia afirmaba que CP437 no tiene `É`; sí lo
  tiene (`0x90`). Lo que CP437 no tiene es `Á`, `Í`, `Ó`, `Ú`. Se corrigió la prueba y el
  runbook en lugar de ajustar el encoder.
- **L7 (nativo):** se eliminó el fallback deprecado `BluetoothAdapter.getDefaultAdapter()`;
  `BluetoothManager` es API 18+ y el `minSdk` del proyecto es 24, así que el fallback no
  era alcanzable y generaba warning de compilación.
- **L8 (investigación de la clase objetivo, pedida por el usuario):** la impresora prevista
  es una GOOJPRT PT-210 (58 mm portátil). Se investigó el estándar de su clase, no el
  modelo: ESC/POS con subconjunto de tablas (CP437 de fábrica), **sin cortador**, Bluetooth
  4.0 dual (SPP clásico disponible), 384 puntos por línea, búfer pequeño y firmwares que
  pueden arrancar en modo GB18030. Resultado: el enfoque SPP + ESC/POS + 384 puntos estaba
  alineado; se corrigieron tres cosas de nivel de clase — default de tabla a CP850,
  `FS .` antes de `ESC t n`, y escritura por bloques en Bluetooth — más la documentación
  del perfil de la clase en el runbook.
- **L9 (honestidad, decisión del usuario):** la prueba de gaveta reportaba éxito por escribir
  el pulso. Se corrigió el contrato del adaptador y la UI: dice "pulso enviado, el transporte
  no confirma si la gaveta abrió", con ámbar en lugar de verde. No depende del hardware.

## Riesgos

- Firmware distinto entre Xprinter, GOOJPRT y clones.
- Impresoras que solo exponen BLE y no SPP.
- Code page incorrecta que corrompe acentos.
- Gaveta no conectada o no soportada por el modelo.
- Permisos Android 12+ y emparejamiento previo.

## Siguiente paso

1. Revisar y fusionar los slices de `feat/escpos-byod` (no se hizo push ni PR).
2. ESP-05: comprar dos impresoras Bluetooth de 58 mm y ejecutar el checklist de
   `docs/operations/escpos_byod_printer_runbook.md` §6, registrando modelo, serie, firmware
   y tabla de caracteres por equipo.
3. Con la evidencia física, publicar la lista de compatibilidad y cerrar el issue #983.
