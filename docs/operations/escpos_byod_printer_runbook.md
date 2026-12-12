# Runbook de impresoras ESC/POS BYOD (Bluetooth SPP y red TCP)

Este documento describe cómo se configura y se valida una **impresora térmica externa
genérica ESC/POS** en el POS de OmniFood NI, para terminales Android sin impresora
integrada (BYOD): un celular o tablet comercial con una impresora de 58 mm por Bluetooth,
o un kit de estación con impresora de 80 mm por red.

Complementa —no sustituye— el runbook de hardware integrado
[`q80_ipos_hardware_verification_checklist.md`](./q80_ipos_hardware_verification_checklist.md),
que cubre los terminales con SDK de fabricante (Sunmi V2s, MIRAY Q80/iPOS).

---

## 1. Alcance

**Soportado:**

| Transporte | Driver (`printer_driver_type`) | Uso típico |
|---|---|---|
| Red TCP (`Socket`, puerto 9100 por defecto) | `ESCPOS_NETWORK` | Impresora Ethernet/WiFi en la misma red del terminal |
| Bluetooth Classic SPP (UUID `00001101-…`) | `ESCPOS_BLUETOOTH` | Impresora de 58 mm emparejada al celular o tablet |

**Fuera de alcance de esta entrega:** iOS, Windows, Linux, impresión en la nube, BLE
puro (una impresora que **solo** expone BLE y no SPP no es alcanzable por este
transporte), datáfonos bancarios, KDS y sustitución de los adaptadores Sunmi/iPOS.

**El formato fiscal no cambia.** El adaptador ESC/POS consume el mismo
`ReceiptDocument` y el mismo `ReceiptLayoutFormatter` que los adaptadores de fabricante;
solo agrega el transporte que faltaba. Una impresora rota nunca revierte ni bloquea la
venta en SQLite: el error queda registrado y el ticket se puede reimprimir.

### Perfil típico de la clase (58 mm portátil Bluetooth)

Es contra este perfil que se diseñó el adaptador, no contra una marca:

| Rasgo | Valor de la clase | Cómo lo cubre la app |
|---|---|---|
| Ancho / resolución | 58 mm, 203 dpi, **384 puntos** por línea | `logicalRasterWidth58mm = 384`, 32 columnas Font A |
| Protocolo | ESC/POS (subconjunto), sin acuse de recibo | Se envían comandos estándar y se mide por el resultado del write |
| Transporte | Bluetooth Classic SPP (equipos duales, además de BLE) | `ESCPOS_BLUETOOTH` por RFCOMM |
| Tablas de caracteres | Subconjunto mínimo; **CP437 es el default de fábrica** en la mayoría; tabla 16 a menudo ausente | `printer_code_page`, default **CP850** |
| Modo de doble byte | Muchos firmwares chinos arrancan en Kanji/GB18030 | `FS .` antes de `ESC t n` |
| Búfer de recepción | Pequeño y sin control de flujo | Escritura por bloques de 2 KiB con `flush` y pausa |
| Cortador | **No tiene**: el ticket se arranca a mano | `GS V` es no-op; el feed previo deja margen de arranque |
| Cajón de dinero | **No tiene** puerto RJ11 | El pulso `ESC p` se envía y el resultado dice que no hay confirmación |
| Emparejamiento | Nombre tipo `MTP-II`, PIN `0000` | Se empareja desde Ajustes de Android |

---

## 2. Configuración en la aplicación

Ruta: `Ajustes` → `Hardware de Impresión` → selector de controlador.

1. Elegir **Red TCP/IP** o **Bluetooth ESC/POS**.
2. Red: guardar **IP o host** y **puerto** (9100 por defecto) y usar **Probar conexión**.
   Una conexión exitosa solo prueba que el socket abre; no prueba papel ni cabezal.
3. Bluetooth:
   - Emparejar la impresora primero en `Ajustes` de Android (el POS **no** hace
     descubrimiento, solo lista equipos ya emparejados).
   - Conceder el permiso de Bluetooth cuando Android lo pida
     (`BLUETOOTH_CONNECT` en Android 12+; en versiones anteriores el permiso se concede
     en la instalación).
   - Pulsar **Buscar emparejadas** y seleccionar el equipo.
4. Elegir **ancho de papel** (58 mm → 32 columnas; 80 mm → 40 columnas).
5. Elegir **tabla de caracteres** (ver sección 3).
6. Ejecutar **Impresión de prueba**. La prueba usa el ancho y la tabla configurados y
   muestra la línea de caracteres `ÁÉÍÓÚ áéíóú Ññ ¿? ¡!`.

### Claves persistidas (`local_configs`)

| Clave | Valores |
|---|---|
| `printer_driver_type` | `ESCPOS_NETWORK`, `ESCPOS_BLUETOOTH` (además de los existentes) |
| `printer_network_ip`, `printer_network_port` | Host y puerto TCP |
| `printer_bluetooth_address`, `printer_bluetooth_name` | MAC y nombre visible del equipo emparejado |
| `printer_paper_width_mm` | `58` o `80` |
| `printer_code_page` | `WPC1252` (por defecto), `CP850`, `CP437` |

Una terminal configurada por una versión anterior que tuviera `ESCPOS_NETWORK`
persistido sin IP sigue funcionando: la pantalla la muestra como no alcanzable con la
causa accionable, en lugar de ocultarla.

---

## 3. Tabla de caracteres (code page)

ESC/POS no transmite Unicode: la impresora decodifica cada byte con una de sus tablas
internas, seleccionada por `ESC t n`. Los mismos bytes pueden imprimir letras distintas
en dos impresoras. Por eso la tabla es parte del perfil del terminal.

Antes de seleccionar la tabla, el adaptador envía `FS .` (`0x1C 0x2E`): cancela el modo
de doble byte (Kanji/GB18030) en el que muchos firmwares chinos arrancan, y sin eso la
tabla de un byte se ignora. En modelos no CJK el comando se descarta.

| Tabla | `ESC t` | Cobertura en el ticket |
|---|---|---|
| `CP850` (por defecto) | 2 | Cubre **todos** los acentos, `ñ`, `¿¡`, `°`, `ª`, `º` **y** `Á Í Ó Ú`. Sus bytes para ese conjunto son idénticos a los de CP437 |
| `CP437` | 0 | Es el default de fábrica de la mayoría de equipos; **no tiene** `Á Í Ó Ú` (sí `É`), esas vocales se imprimen como `?` |
| `WPC1252` | 16 | Idéntica a Latin-1 en `0xA0`–`0xFF`; usarla **solo** si el manual del equipo documenta la tabla 16 |

Por qué CP850 y no WPC1252: un equipo de bajo costo que ignora `ESC t 16` imprime los
bytes Latin-1 a través de CP437 y los acentos salen como otras letras (`á` → `ß`). Con
CP850, si el equipo ignora `ESC t 2` y queda en CP437, el ticket en español sigue
saliendo correcto porque ambos conjuntos comparten los mismos bytes.

**Síntoma → acción**

- Acentos correctos, símbolos raros en su lugar → la impresora no está usando la tabla
  configurada; probar `CP850` y luego `CP437`.
- Letras correctas pero `?` en nombres en mayúscula con acento → la impresora solo ofrece
  `CP437`, que no tiene `Á Í Ó Ú` (sí `É`). Es una limitación de la tabla, no del ticket.
- Texto cortado o desalineado en 80 mm → el ancho de papel configurado no coincide con el
  rollo instalado.

---

## 4. Qué informa y qué no informa el transporte

La conexión ESC/POS genérica solo sabe si el enlace (socket TCP o SPP) está disponible.

- `ready` en la pantalla significa **enlace establecido**. La pantalla lo dice
  explícitamente y pide revisar el rollo antes de cobrar.
- **No** se reporta estado de papel, temperatura de cabezal ni cola de impresión: el
  adaptador no inventa esas señales cuando el modelo no responde a `DLE EOT n`.
- **Gaveta:** la prueba envía el pulso y responde en ámbar "pulso enviado, el transporte no
  confirma si la gaveta abrió". Verde solo lo da un adaptador que sí pueda confirmarlo.
- El simulador (`MOCK`) sigue siendo un doble de prueba y nunca debe usarse como
  evidencia de una impresión física exitosa.

---

## 5. Prueba manual sin impresora (servidor TCP local)

Para verificar el transporte de red y los bytes enviados sin hardware:

```bash
# En el host de desarrollo: escuchar en 9100 y volcar los bytes recibidos
nc -l -p 9100 | xxd | head -40
```

En el terminal, configurar `IP` = la del host y `puerto` = `9100`, luego
`Probar conexión` y `Impresión de prueba`. En el volcado deben aparecer, en orden:

1. `1b 40` — `ESC @` (reset)
2. `1c 2e` — `FS .` (cancela el modo de doble byte)
3. `1b 74 02` — `ESC t 2` (tabla CP850; `10` para WPC1252, `00` para CP437)
4. Texto del ticket y comandos de formato (`1b 61`, `1b 45`, `1d 21`)
5. `1d 56 42 00` — corte. En un equipo sin cortador es un no-op: el ticket se arranca a mano
6. `1b 70 00 19 fa` — pulso de gaveta, solo al probar la gaveta o al cobrar en efectivo

---

## 6. Checklist de aceptación física (ESP-05, pendiente)

Ninguna casilla se marca sin hardware real. Registrar por impresora:

| Campo | Valor |
|---|---|
| Modelo | |
| Serie | |
| Firmware | |
| Ancho de papel | 58 mm / 80 mm |
| Transporte validado | Bluetooth SPP / TCP |
| Tabla de caracteres que funcionó | WPC1252 / CP850 / CP437 |

Pruebas obligatorias por equipo:

- [ ] Factura fiscal completa, legible y sin desalineación.
- [ ] Comanda de cocina con modificadores.
- [ ] Corte X y corte Z.
- [ ] Logo raster (si el perfil lo tiene habilitado).
- [ ] Acentos y `ñ` correctos en la línea de caracteres de la prueba, incluidos `Á Í Ó Ú`
      en mayúscula.
- [ ] Ticket largo (factura con muchos ítems) y ticket con logo: no se pierde el final del
      ticket (búfer del equipo).
- [ ] Ticket impreso y arrancado a mano sin que el equipo se erosione ni se trabe (equipos
      sin cortador).
- [ ] Apertura de gaveta por pulso (`ESC p`), con el fallo visible si la gaveta no responde.
- [ ] Desconexión durante la venta: la venta se completa y el error de impresión es visible.
- [ ] Reconexión y reimpresión sin reiniciar la aplicación.

---

## 7. Riesgos conocidos

- Firmware distinto entre Xprinter, GOOJPRT y clones: el mismo comando puede comportarse
  distinto, en especial el corte y la gaveta.
- Equipos que solo exponen BLE no se pueden usar con este transporte. La clase portátil
  suele ser dual (SPP + BLE); un equipo puramente BLE requeriría un transporte GATT.
- Tablas de caracteres: si el equipo ignora `ESC t`, la app depende de que su tabla por
  defecto sea CP437 o CP850, que es el caso de esta clase pero no de toda impresora.
- Firmware en modo de doble byte (Kanji/GB18030): mitigado con `FS .`; si un modelo no lo
  implementa, el síntoma es texto chino en lugar de latino.
- Ancho de papel mal configurado (58 vs 80 mm): alinea el layout, no el cabezal.
- Android 12+ exige `BLUETOOTH_CONNECT`; sin él, listar o conectar falla con un mensaje
  de permiso.
- El emparejamiento previo es responsabilidad del operador: el POS no descubre equipos.
- No hay cortador en esta clase: el operador debe arrancar el ticket; la app deja el margen
  de feed antes del corte.
