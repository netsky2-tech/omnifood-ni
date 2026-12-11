# Creative Production Brief · Jueves 03/12/2026
**Pieza 2 · "Los 5 números del cierre de diciembre"**

- **Versión:** 1.0 (Producción 100% Digital · Carrusel Dual-Formato)
- **Producto:** NHILOS POS
- **Fecha objetivo de publicación:** Jueves 3 de diciembre de 2026
- **Plan de referencia:** `docs/nhilos/content/plan_semana_01_al_06_dic_2026_v1.0.md`
- **Base empírica:** `docs/nhilos/content/registro_publicaciones.md` (corte 30/11/2026 — carrusel DGI alcanzó `17.24` guardados/1k y `71.4%` de búsqueda no-marca)

---

## 1. Estrategia

- **Pilar / Eje:** Control de caja y auditoría operativa en temporada alta (diciembre).
- **Dolor del comprador:** En diciembre el dueño o encargado cierra a las 9:00 PM cansado y revisa solo *"¿cuánto vendí?"*. Si no separa fondo inicial, efectivo esperado, efectivo contado a ciegas, diferencia y documentos emitidos, las fugas de gaveta se descubren tarde o nunca.
- **Objetivo comercial:** Generar guardados (artefacto de referencia) y mensajes directos por WhatsApp con palabra clave única.
- **CTA único (sin variaciones):** **WhatsApp `+505 8194 8526`** · palabra clave **`Cierre`**. Prohibido `"Comenta DEMO"` (0 comentarios comerciales en 30 publicaciones propias y 24 de competidores).
- **Exclusiones obligatorias:**
  - Cero mención o claim de `"Factura Fiscal DGI"` (el tenant demo opera en Control Interno / Notas de Venta).
  - Cero nombres de clientes reales (no `SOHO`).
  - Cero ticket térmico impreso en papel.

---

## 2. Concepto Creativo

- **Tesis:** *"El cierre de caja no es un solo número. Son cinco."*
- **Gancho emocional (Lámina 1):** *"Si esa cuenta te la hace la cabeza a las nueve de la noche, ya perdiste."*
- **Prueba real (Lámina 2):** Captura auténtica de la tabla **Arqueo de Efectivo y Varianzas** del Corte Z (`CAJA-1`, tenant demo `Café Demo NHILOS`, `02/12/2026`) extraída directo del Samsung S23 (`816 × 765 px`), acompañada de la etiqueta obligatoria `Pantalla real · negocio de ejemplo · 02/12/2026`.
- **Artefacto guardable + Cierre (Lámina 3):** Los **5 números exactos verificados del turno** uno por línea con tipografía tabular (`tabular-nums`), seguidos por el lockup sobrio de `NHILOS POS` y la tarjeta CTA verde `#00BF81`.

### Los 5 números verificados en dispositivo (`CAJA-1`, `02/12/2026`)

| # | Métrica | Valor verificado | Fuente en app |
|---|---|---|---|
| 1 | Ventas del turno | `C$ 1,025.00` | `Historial de Ventas` (`#25`–`#29`, 5 ventas en efectivo) |
| 2 | Efectivo esperado | `C$ 1,525.00` | `Saldo Esperado` Corte Z *(incl. fondo C$ 500.00 · + $ 20.00)* |
| 3 | Efectivo contado | `C$ 1,525.00` | `Conteo Ciego` Corte Z *(+ $ 20.00)* |
| 4 | Diferencia | `C$ 0.00` | `Diferencia (Varianza)` Corte Z *(cuadre exacto)* |
| 5 | Documentos emitidos | `5 Notas de Venta` | `Historial de Ventas` (`0` anuladas) |

---

## 3. Guion / Estructura (3 Láminas)

| Lámina | Rol | Contenido exacto en pantalla | Pie |
|---|---|---|---|
| **01** | Gancho (Portada guardable) | Badge `CIERRE DE CAJA · DICIEMBRE` · Titular bicolor: `El cierre de caja no es un solo número.` (blanco) + `Son cinco.` (`#00BF81`) · Subtarjeta con borde ámbar: `"Si esa cuenta te la hace la cabeza a las nueve de la noche, ya perdiste."` | `01 / 03 →` |
| **02** | El Artefacto (Prueba real) | Badge `EL ARTEFACTO · CAJA-1` · Título `02 · REPORTE REAL DE CIERRE` · Captura real `jueves03_cierre_caja01.png` (`Arqueo de Efectivo y Varianzas`) sin recorte interno · Píldora `Pantalla real · negocio de ejemplo · 02/12/2026` | `02 / 03 →` |
| **03** | Los 5 Números + CTA | Badge `LOS 5 NÚMEROS DEL CIERRE` · Tarjeta estructurada con las 5 cifras exactas en `tabular-nums` (`C$ 1,025.00`, `C$ 1,525.00`, `C$ 1,525.00`, `C$ 0.00`, `5 Notas de Venta`) · Lockup `NHILOS POS` (`logo.png`) + tarjeta CTA `#00BF81`: `Escribinos Cierre` · `WhatsApp +505 8194 8526` | `03 / 03` |

---

## 4. Dirección de Arte

- **Paleta oficial:** Fondo radial `#0A4D73 → #003757 → #00253B` con anillos decorativos sutiles (`rgba(0, 191, 129, 0.10)`), acento esmeralda `#00BF81`, acento ámbar `#F59E0B` en subtarjeta de dolor, blanco `#FFFFFF` y texto secundario `#D8E5EE`.
- **Tipografía:** `Inter` (`staticFile('fonts/inter-latin-var.woff2')` cargada vía `@font-face`), con `fontVariantNumeric: 'tabular-nums'` en todas las cifras monetarias y numeradores.
- **Anti-slop:** Cero glow neón en botones CTA, cero subrayados HTML, cero capturas recortadas o estiradas (`4:5` y `9:16` tienen layouts independientes).

---

## 5. Especificaciones Técnicas

- **Composición Instagram / Facebook (`4:5`):** `Jueves03CarruselCierre` (`1080 × 1350 px`, 3 frames, `padding: 74px 84px 62px 84px`).
  - Salida: `apps/showcase_video/out/stills/jueves03_4x5_lamina_{1,2,3}.png`
- **Composición TikTok Photo Mode (`9:16`):** `Jueves03CarruselCierreVertical` (`1080 × 1920 px`, 3 frames, `padding: 140px 128px 340px 84px`).
  - Zonas seguras TikTok verificadas: `top >= 140px`, `right >= 128px`, `bottom >= 340px`.
  - Salida: `apps/showcase_video/out/stills/jueves03_9x16_lamina_{1,2,3}.png`
- **Asset real embebido:** `apps/showcase_video/public/images/jueves03_cierre_caja01.png` (`816 × 765 px`, ratio `1.0667`, `objectFit: 'contain'`).

---

## 6. Validación PRE-RENDER

- [x] Los 5 números proceden de un turno real cerrado en `CAJA-1` (`02/12/2026`), no inventados.
- [x] Sin nombre ni logo de cliente real (`Café Demo NHILOS` en demo, sin `SOHO`).
- [x] Sin claim de `"Factura Fiscal DGI"` ni ticket térmico impreso.
- [x] CTA único `WhatsApp +505 8194 8526` con palabra clave **`Cierre`**.
- [x] Layouts `4:5` y `9:16` separados sin estirar; `Inter` cargada localmente vía `staticFile`.
