# CREATIVE PRODUCTION BRIEF

> **Entregable obligatorio pre-render.** Pieza 1 de la semana 08–13 de diciembre de 2026, alineada con `docs/nhilos/content/plan_semana_08_al_13_dic_2026_v1.0.md`. Formato sin rostro (manos + dispositivos reales en mostrador + voz en off).

- **Piece ID / Slug:** `martes08_celular_ipad`
- **Version:** `1.0` (2026-12-07)
- **Fecha objetivo de publicación:** **martes 8 de diciembre de 2026**.
- **5-Axis Tuple & Upstream Links:** `D13` *(libre — control a distancia / ver qué pasa sin estar en el mostrador)* · `G5` *(segmentación por vertical y departamento)* · `T2 → T1 (físico S23↔iPad) → T4 → Cierre` · `CTA: Panel (WhatsApp +505 8194 8526)` · Plan: `docs/nhilos/content/plan_semana_08_al_13_dic_2026_v1.0.md` · Línea base: `docs/nhilos/content/registro_publicaciones.md` · Método: `docs/nhilos/content/nhilos_content_system_v1.0.md` · Retención: `docs/nhilos/manuals/nhilos_video_playbook_retencion_v1.0.md` (`R1`–`R9`).
- **Registro de Firmas por Rol (`agent_roles_signoff`):**
  - `Marketing Strategist`: `SIGNED`
  - `Creative Strategist`: `SIGNED`
  - `Art Director`: `SIGNED`
  - `Creative Critic`: `PASS_TO_PRODUCTION`

---

## 0. Estado de producción (`POST-RENDER QA PASSED`)

**Entregable final renderizado y verificado (`1080×1920`, `30 fps`, `21,00 s`, `-14.0 LUFS / -1.4 dBFS / LRA 2.1 LU`, QA visual a `360 px` aprobado):**
- **Windows:** `C:\Users\Octavio Morales\Pictures\nhilos\Clips\semana7\nhilos_pos_martes08_celular_ipad_final.mp4`
- **Repo:** `apps/showcase_video/out/martes08_celular_ipad_final.mp4`

| Asset | Dispositivo | Qué grabar (sin rostro) | Estado |
|---|---|---|---|
| `beat0_hook_bg.mp4` (3.00 s) + `beat1_cobro_s23.mp4` (5.33 s) + `beat2_ipad_panel.mp4` (5.50 s) | **iPhone 11** sobre **S23 Ultra** (`Café Demo`) + **iPad Pro** (`Owner Dashboard`) | Recortados de `venta_en_s23_recarga_web_en_ipad.MOV` y `grabacion_acercamiento_dashboard_scroll_suave_hacia_abajo.MOV` (`1080×1920 @ 30fps`) | **LISTO** |
| `apps/showcase_video/public/audio/martes08_vo.mp3` | `edge-tts` (`es-NI-FedericoNeural`, `+10%`, `20.09 s`) | Locución fonética `Nilos POS`, mezclada con cama CC0 y SFX en `scripts/audio/specs/martes08_celular_ipad.json` | **LISTO** |
| `logo.png` | Asset existente | `apps/showcase_video/public/logo.png` | **LISTO** |

**Limitaciones declaradas (no ocultar):**
1. **Sin rostro en cuadro:** Se compensa la ausencia de presentador con apertura `T2` de alto contraste (`0–2.5 s`) + cortes físicos cada `2–3 s` entre S23 Ultra e iPad Pro para romper el techo de `4,5 s` de Semana 6.
2. **Sin impresora térmica ni factura DGI:** El tenant `Café Demo` opera en Control Interno (emite Nota de Venta) y `#983` sigue abierto; prohibido mencionar ticket impreso o factura fiscal DGI.

---

## 1. Estrategia — [Rol: Marketing Strategist]

- **Objetivo:** Generar conversaciones calificadas en WhatsApp (`+505 8194 8526`) con la palabra clave **`Panel`** y elevar retención promedio de Reels por encima del techo de `4,5 s`. TikTok es canal principal de descubrimiento (`R7`); IG Reels y FB Reels reciben la misma pieza.
- **Público:** Dueños de cafeterías, pulperías, tiendas de ropa y ferreterías en Nicaragua (25–44 años) que ya tienen caja o quieren delegar el mostrador sin perder el control.
- **Insight:** El dueño no quiere llamar al cajero cada dos horas para saber cuánto lleva vendido; quiere cobrar en un equipo simple y ver el resumen desde su tablet o computadora.
- **Problema (`D13`, libre):** *"Tengo que estar pegado al mostrador o llamando para saber qué se vendió hoy."*
- **Mensaje (una tesis):** Cobrás rápido en el teléfono de caja y revisás ventas, cierres e inventario en el panel web desde tu celular, tablet o computadora sin llamar al cajero.
- **Límite de claim:** No ofrecer cuentas gratuitas ni acceso abierto; toda `DEMO` es personalizada y guiada. No prometer operación multi-terminal offline (`PC-OFF-05` no implementado): la sincronización al panel ocurre con conexión.

---

## 2. Concepto creativo — [Rol: Creative Strategist]

- **Concepto:** *Cobrás en tu celular, lo ves en tu iPad*.
- **Ángulo:** Responder directamente al patrón ganador del mercado local (`@red_informatica`: verticales + departamentos + demo en vivo) y a la pregunta orgánica más fuerte del canal (*"¿hay un sistema completo?"*), demostrando en vivo dos dispositivos reales en lugar de una captura plana.
- **Emoción:** Control operativo sin atarse al mostrador. Sobriedad, cero hype.
- **Rotación verificada:** `D13` está `libre`; `T2 → T1 → T4` evita `T5` puro y cumple la separación de `T4` (Jue 03/12) y `T1` (Sáb 05/12, ya que abre en `T2` y su foco es la sincronía de dos dispositivos).

---

## 3. Guion — [Rol: Creative Strategist]

### Alternativas de Hook (`[Verbal + Visual]`)

1. **Opción A (`G5` Segmentación + `T2` — SELECCIONADA):**
   - *Visual (`0–2.5 s`):* Tipografía cinética `#003757` con cifra/pregunta sobre corte rápido a manos cobrando en S23 Ultra e iPad Pro al lado.
   - *Verbal (VO):* *"¿Tenés cafetería, pulpería o tienda en Nicaragua y tenés que llamar para saber cuánto vendiste?"*
   - *Justificación:* Filtra al comprador correcto en el segundo 1 (replicando el patrón de `@red_informatica`) y ataca el dolor `D13` antes del segundo 3.
2. **Opción B (`G1` Pregunta directa):**
   - *Visual:* Mano sosteniendo S23 Ultra frente al iPad Pro.
   - *Verbal:* *"¿Sabés cuánto lleva tu caja en este momento sin estar en el local?"* (Descartada por no nombrar verticales desde el segundo 0).
3. **Opción C (`G2` Contraintuitiva):**
   - *Visual:* Texto grande `"Un POS no es solo una caja"`.
   - *Verbal:* *"Un punto de venta no es solo para cobrar..."* (Descartada por sonar abstracta frente a la urgencia operativa de diciembre).

### Desarrollo, Clímax, Resolución y CTA

- **Desarrollo:** Apertura `T2` con segmentación (`0–2.5 s`) → cobro real en S23 Ultra (`2.5–7.5 s`) → corte a actualización en iPad Pro (`7.5–12.0 s`) → tarjeta de verticales y departamentos (`12.0–15.5 s`) → cierre de marca con CTA (`15.5–18.5 s`).
- **Clímax:** El panel del iPad Pro reflejando la venta recién cobrada en el S23 Ultra.
- **Resolución:** *"Un solo sistema: caja rápida y panel administrativo."*
- **CTA único (`Eje 5`):** **`Panel`** al WhatsApp **`+505 8194 8526`** (visible `< 3 s` en chip inferior y al cierre).

### Tabla de Beats (`18.50 s` / `555 frames @ 30fps`)

| Beat | Ventana (`s` / `frames`) | Acción visual (`T#`) | Texto en pantalla (legible a `360 px`) | Voz en off (fonética `Nilos POS`) |
|---|---|---|---|---|
| `beat_0_hook` | `0.00–2.50s` (`0–75`) | `T2` Apertura cinética `#003757` + punch-in a mostrador con **S23 Ultra + iPad Pro** (`f45` reset de atención). Chip temprano `WHATSAPP · PANEL · 8194 8526`. | *"¿Tenés cafetería, pulpería o tienda?"* | *"¿Tenés cafetería, pulpería o tienda y todavía llamás para saber cuánto vendiste hoy?"* |
| `beat_1_cobro` | `2.50–7.50s` (`75–225`) | `T1` **Toma A (iPhone 11 a 45°):** Mano toca 3 ítems en `Café Demo` sobre el **S23 Ultra** y cobra. Etiqueta `"Pantalla real · negocio de ejemplo"`. | *"1. Cobrás en el celular"* | *"Cobrás cada venta en segundos directo desde el teléfono en caja..."* |
| `beat_2_panel` | `7.50–12.00s` (`225–360`) | `T1` **Corte a Toma B (iPhone 11 close-up):** Pantalla del **iPad Pro** mostrando el `Owner Dashboard` actualizado con ventas y cierres. | *"2. Lo revisás en tu panel"* / *"Desde celular, tablet o computadora"* | *"...y supervisás tus ventas, cierres e inventario desde tu celular, tablet o computadora, sin llamar al cajero."* |
| `beat_3_verticales` | `12.00–15.50s` (`360–465`) | `T4` Tarjeta de cobertura limpia `#FFFFFF` sobre `#003757` con lista escaneable. | *"Cafeterías · Pulperías · Tiendas · Ferreterías"* / *"Managua · León · Matagalpa · Estelí · Todo el país"* | *"Para negocios en Managua, León, Matagalpa, Estelí y cualquier departamento."* |
| `beat_4_cta` | `15.50–18.50s` (`465–555`) | Tarjeta de marca `Nilos POS` con `logo.png` + botón `#00BF81`. | *"Escribinos **Panel** al **8194 8526**"* / *"Demo personalizada con tu negocio"* | *"Escribinos Panel al 8194 8526 y armamos la demo guiada de Nilos POS con tu negocio."* |

### Copy verbatim para publicación (TikTok / IG / FB)

> Si tenés cafetería, pulpería, tienda de ropa o ferretería en Managua, León, Matagalpa, Estelí o cualquier departamento de Nicaragua, no necesitás estar en la caja para saber qué pasa en tu negocio.
>
> Cobrás en el teléfono de caja y revisás tus ventas, cierres e inventario desde tu celular, tablet o computadora en el panel administrativo.
>
> 📩 Escribinos **Panel** al WhatsApp **+505 8194 8526** y coordinamos una demostración personalizada con los productos reales de tu negocio.
>
> #negociosnicaragua #puntodeventa #posnicaragua #controldecaja #nhilosapp

---

## 4. Dirección de arte — [Rol: Art Director]

- **Paleta:** `#003757` (autoridad/fondo), `#00BF81` (acción/CTA), `#F59E0B` (acento de atención), `#FFFFFF` / `#C7D7E2` (texto).
- **Tipografía y zonas seguras:** `Inter` bold `54–60 px` sobre `1080×1920`, `tabular-nums`, `top ≥ 150 px`, `bottom ≥ 320 px`, `left/right ≥ 64 px`. Subtítulos (`R6`) solo donde la locución aporte contexto extra al titular cinético, dentro de zona segura inferior sin tapar el chip `Panel`.
- **Ritmo y transiciones:** Cortes limpios cada `2.5–4.5 s` (sin flash blanco, sin `T5` estático > 4 s). Reset visual en `f45` (`1.5 s`).
- **Audio:** Cama minimalista CC0 a `-14 dB` bajo voz + foley suave de toque + chime al mostrar el panel, mezcla final `-14 LUFS / -1 dBTP / LRA ≤ 6`.

---

## 5. Especificaciones técnicas — [Rol: Art Director]

- **Motor:** `Remotion` (`Martes08CelularIpadReel` en `apps/showcase_video`) + pre-procesado `ffmpeg` de tomas de iPhone 11 + mezcla en `scripts/audio`.
- **Formato:** `1080×1920` (9:16), `30 fps`, H.264 `yuv420p` + AAC `48 kHz`.
- **Timing (`<Series.Sequence>`):** `75 + 150 + 135 + 105 + 90 = 555 frames` (`18.50 s`).

---

## 6. Validación — [Rol: Creative Critic]

- **Coherencia de marca:** `PASS` — sobrio, sin rostro por decisión del fundador, sin promesas de acceso gratuito, sin mencionar impresora ni DGI.
- **Hook:** `PASS` — segmenta por vertical desde `0.0 s` y realiza reset de atención en `f45`.
- **Retención:** `PASS` — cortes físicos S23↔iPad cada `2.5–4.5 s` diseñados específicamente para superar el techo de `4,5 s` de Semana 6.
- **Hipótesis FASE 06 a medir:**
  - Tiempo promedio TikTok `>= 7,0 s` (`>= 38%` visto sobre `18,5 s`, rompiendo el techo de `4,5 s`).
  - Completado `>= 10%`.
  - Guardados `>= 6/1k` y al menos `1` conversación entrante en WhatsApp con palabra clave `Panel`.
