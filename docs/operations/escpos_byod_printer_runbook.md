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

| Tabla | `ESC t` | Cobertura en el ticket |
|---|---|---|
| `WPC1252` (por defecto) | 16 | Idéntica a Latin-1 en `0xA0`–`0xFF`: cubre **todos** los acentos, `ñ`, `¿¡`, `°`, `ª`, `º` |
| `CP850` | 2 | Cubre todo el conjunto latino del ticket con otros bytes |
| `CP437` | 0 | **No tiene** `Á Í Ó Ú` (sí `É`); esas vocales se imprimen como `?` |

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
2. `1b 74 10` — `ESC t 16` (tabla WPC1252; `02` para CP850, `00` para CP437)
3. Texto del ticket y comandos de formato (`1b 61`, `1b 45`, `1d 21`)
4. `1d 56 42 00` — corte de papel
5. `1b 70 00 19 fa` — pulso de gaveta, solo al probar la gaveta o al cobrar en efectivo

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
- [ ] Acentos y `ñ` correctos en la línea de caracteres de la prueba.
- [ ] Apertura de gaveta por pulso (`ESC p`), con el fallo visible si la gaveta no responde.
- [ ] Desconexión durante la venta: la venta se completa y el error de impresión es visible.
- [ ] Reconexión y reimpresión sin reiniciar la aplicación.

---

## 7. Riesgos conocidos

- Firmware distinto entre Xprinter, GOOJPRT y clones: el mismo comando puede comportarse
  distinto, en especial el corte y la gaveta.
- Impresoras que solo exponen BLE no se pueden usar con este transporte.
- Android 12+ exige `BLUETOOTH_CONNECT`; sin él, listar o conectar falla con un mensaje
  de permiso.
- El emparejamiento previo es responsabilidad del operador: el POS no descubre equipos.
