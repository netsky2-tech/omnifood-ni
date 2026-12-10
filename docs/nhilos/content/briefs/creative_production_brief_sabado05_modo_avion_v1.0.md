# CREATIVE PRODUCTION BRIEF

> **Entregable obligatorio pre-render.** Pieza 3 de la semana 01–06 de diciembre de 2026, alineada con `docs/nhilos/content/plan_semana_01_al_06_dic_2026_v1.0.md`. Actualizado tras la captura real en el S23.

- **Piece ID / Slug:** `sabado05_modo_avion`
- **Version:** `1.2` (2026-12-03) — sustituye v1.1. Cambios: toma física real en 4K (`T1`, iPad Pro) activando modo avión + grabación real en el S23 sobre tenant `Café Demo` (`demo-cafe-demo`) con las 12 fotos empaquetadas offline (`C$170.00 → C$200.00 → Vuelto C$30.00`).
- **Fecha objetivo de publicación:** **sábado 5 de diciembre de 2026**.
  > **Corrección de calendario:** el plan rotula esta pieza como *"sábado 6"*, pero el 6/12/2026 cae **domingo** (el 1/12/2026 fue martes). El sábado real es el **5/12**. El resto del plan arrastra el mismo desfase.
- **5-Axis Tuple & Upstream Links:** `D3` *(se cae el internet)* · `G4` *(escenario reconocible)* · `T1 → T5 → T2` · `CTA: Offline (WhatsApp +505 8194 8526)` · Plan: `docs/nhilos/content/plan_semana_01_al_06_dic_2026_v1.0.md` · Línea base: `docs/nhilos/content/registro_publicaciones.md` · Claims: `docs/nhilos/branding/claims/product_claim_audit_od02_v1.3.md` (`PC-OFF-01/02/03`, `OD-02-R03`, `LIM-01`) · Método: `docs/nhilos/content/nhilos_content_system_v1.0.md` · Retención: `docs/nhilos/manuals/nhilos_video_playbook_retencion_v1.0.md` (`R1`–`R8`).
- **Biblioteca de referencia:** `/mnt/c/Users/Octavio Morales/Pictures/nhilos/referencias/` → `¿Cómo funciona mi app.mp4` (objeto real en mano → pantalla → objeto) como referencia de ritmo.
- **Registro de Firmas por Rol (`agent_roles_signoff`):**
  - `Marketing Strategist`: `SIGNED`
  - `Creative Strategist`: `SIGNED`
  - `Art Director`: `SIGNED`
  - `Creative Critic`: `PASS_TO_PRODUCTION` con observaciones en Anexo C

---

## 0. Estado de producción

**La pieza es renderizable.** Los dos clips existen y están verificados contra la base de datos local del dispositivo.

| Asset | Estado | Ruta |
|---|---|---|
| `beat0_airplane_toggle.mp4` — toma física real en 4K (iPad Pro) con match cut completo: catálogo abierto → cortina + Modo Avión ON → cortina cerrada mostrando el mismo catálogo (`1080×1920`, `30 fps`, recorte `1260×2240`, `5.0 s`) | **LISTO** | `apps/showcase_video/public/video/sabado05/beat0_airplane_toggle.mp4` |
| `beat1_screen_offline_sale.mp4` — catálogo con 12 fotos → Capuchino 8oz + Croissant de Mantequilla → carrito C$170 → cobro C$200 → Vuelto C$30 (`1080×2184`, barra de estado y banner DEBUG recortados, ~8.5 s) | **LISTO** | `apps/showcase_video/public/video/sabado05/beat1_screen_offline_sale.mp4` |
| `logo.png` | Disponible | `apps/showcase_video/public/logo.png` |

**Venta verificada (fuente de verdad):**
- Tenant: `demo-cafe-demo` (*Café Demo*), RUC `J0310000000000`, régimen `CUOTA_FIJA`.
- Líneas: **Capuchino 8oz C$ 95.00** + **Croissant de Mantequilla C$ 75.00** = **C$ 170.00**.
- Pago: efectivo **C$ 200.00** · **Vuelto C$ 30.00** · cambio 36.62.
- Resultado: **factura #25** (`4e7e4794-00d4-4c9b-81ee-10c27a7e5891`), `paid`, `sync_status = pending`, `is_canceled = 0`.
- El comprobante se emite como **Nota de Venta** (tenant en Control Interno), nunca "factura fiscal".

**Limitaciones declaradas (no ocultar):**
1. **No se capturó pantalla de comprobante/ticket.** Al cobrar, la app vuelve al carrito vacío. La prueba del guardado local es el carrito vacío + la factura #25 (`pending`) en la base local.
2. **Sin voz y sin subtítulos automáticos** (`R6`). Todo el texto es tipográfico en pantalla.

---

## 1. Estrategia — [Rol: Marketing Strategist]

- **Objetivo:** DMs con la palabra clave **`Offline`** al **`+505 8194 8526`**, y guardados/compartidos. TikTok principal; Instagram y Facebook reciben la misma pieza (`R7`).
- **Público:** dueño-operador de pulpería, cafetería o fritanga en Nicaragua (25–44). *Problem-aware*: ya vivió un corte de internet en plena venta.
- **Insight:** *"Un negocio en Nicaragua no puede parar porque se cayó el internet."* No teme perder conexión: teme no poder cobrar.
- **Problema (`D3`):** se cae la red a mediodía y la caja se detiene. Deseo: cobrar y cerrar igual.
- **Mensaje (una tesis):** con el modo avión activo, la venta se completa en el terminal y el vuelto sale exacto; la nube se pone al día cuando vuelve la señal.
- **Etapa:** MOFU/BOFU — demostración operativa real, no explicación de feature.
- **Límite de claim:** la venta offline aplica al **terminal ya enrolado y con catálogo hidratado**; enrolamiento y cambios de catálogo requieren internet (`OD-02-R03`, `LIM-01`). No se promete multi-terminal sin internet (`PC-OFF-05` no implementado). No decir "el único POS offline".

---

## 2. Concepto creativo — [Rol: Creative Strategist]

- **Concepto:** *Modo avión*.
- **Idea central:** se enciende el modo avión (prueba de estado real) → se completa una venta completa en el terminal → **Vuelto C$ 25.00** sostenido → la venta queda local. Cierre de marca con CTA único.
- **Ángulo:** la prueba no se cuenta, se ve: el ícono de avión, el cobro y el vuelto exacto. Cero jerga técnica.
- **Emoción:** alivio operativo y control. Sobriedad, cero hype.
- **Diferenciación:** prueba real de operación sin red, sobre una venta concreta y verificable.
- **Nota de rotación (declarada):** `T1/T5` repiten la pieza del martes 2 (dos piezas atrás). Se mantiene porque el material es distinto (interruptor de modo avión y venta comidería) y porque `R3` prohíbe abrir con UI de producto. El hook abre con la cortina de ajustes del sistema, no con la UI de NHILOS.

---

## 3. Guion — [Rol: Creative Strategist]

- **Hook seleccionado (`G4`):** texto *"Le apagué el internet."* → *"Y sigo vendiendo."* sobre el modo avión encendiéndose.
- **Desarrollo:** modo avión con match cut (`0–5.0 s`) → venta real y vuelto exacto (`5.0–13.33 s`) → tarjeta resumen (`13.33–16.33 s`) → CTA (`16.33–18.33 s`).
- **Clímax:** **`Vuelto C$ 30.00`** en verde, sostenido ≥2.0 s.
- **Resolución:** *"La venta quedó guardada en el equipo."*
- **CTA único:** **`Escribinos Offline al 8194 8526`**.
- **Tabla de beats (`18.33 s` / `550 frames @30fps`):**

| Beat | Ventana (`s` / `frames`) | Diseño sonoro | Texto en pantalla | Acción visual |
|---|---|---|---|---|
| `beat_0_hook` | `0.0–5.00s` (`0–150`) | whoosh de entrada + click de interruptor | *"Le apagué el internet."* → *"Y sigo vendiendo."* | Toma física real en 4K (`T1`): catálogo abierto → mano baja cortina y enciende Modo Avión → cierra cortina mostrando el mismo catálogo con ícono de avión. |
| `beat_1_offline` | `5.00–13.33s` (`150–400`) | taps suaves + chime al aparecer el vuelto | *"Sin red · venta real"* | Match cut al marco de teléfono: catálogo con 12 fotos → Capuchino 8oz + Croissant → carrito C$170 → cobro → **Vuelto C$ 30.00**. Etiqueta `Pantalla real · negocio de ejemplo`. |
| `beat_2_resumen` | `13.33–16.33s` (`400–490`) | chime de resolución | `Venta C$170.00` · `Billete C$200.00` · **`Vuelto exacto C$30.00`** · *"La venta quedó guardada en el equipo."* | Tarjeta guardable `T2`. |
| `beat_3_cta` | `16.33–18.33s` (`490–550`) | whoosh + chime de cierre | `NHILOS POS` · *"Escribinos Offline al 8194 8526"* | Tarjeta de marca `#003757` con `logo.png` y botón `#00BF81`. |

- **Llamado temprano:** chip discreto `WHATSAPP · OFFLINE · 8194 8526` desde `f12`, en zona segura inferior, sin competir con el hook.

---

## 4. Dirección de arte — [Rol: Art Director]

- **Referencias:** cortina de ajustes del S23 (`beat0`, `1080×2316`) + grabación nativa de la venta (`beat1`, `1080×2184`, sin barra de estado ni banner DEBUG).
- **Paleta:** autoridad `#003757` / `#00253B` · continuidad `#F59E0B` · control/CTA `#00BF81` · texto `#FFFFFF` / `#C7D7E2`.
- **Tipografía:** `Inter` (Renogare no está embebida en showcase_video; se usa Inter como en Martes02), titulares `54–60px` sobre `1080w`, legible a `360px` con scrim `#001F33` al 78%.
- **Zonas seguras:** `top ≥ 150px` · `bottom ≥ 320px` · `left/right ≥ 64px`.
- **Movimiento:** punch-in `1.0→1.25` sobre el tile de modo avión en `beat_0`; zoom progresivo sobre el vuelto en `beat_1`; plano estable en `beat_2/3`.
- **Transiciones:** cortes limpios, sin flash blanco.
- **Audio:** cama musical minimalista CC0 (`112bpm-catchy-reverb-synth-loop-wav-1b9408c7.mp3`, `-14 dB`) + foley/taps + whooshes + chime, mezcla final `-14 LUFS / -1 dBTP / LRA ≤ 6`. **Sin voz.**
- **Duración:** `18.33 s` (`550 frames @30fps`), `1080×1920`, H.264 + AAC.
- **Salida:** `apps/showcase_video/out/sabado05_modo_avion_final.mp4`.

---

## 5. Especificaciones técnicas — [Rol: Art Director]

- **Motor:** Remotion (`Sabado05ModoAvionReel` en `apps/showcase_video`) + pre-procesado `ffmpeg` + cierre de audio en `scripts/audio`.
- **Assets:** los dos clips de §0 + `apps/showcase_video/public/logo.png`.
- **Resolución:** `1080×1920` (9:16), `30 fps`, H.264 `yuv420p` + AAC `48 kHz`.
- **Timing:** `sabado05ModoAvionReel: 550` frames (`150 + 250 + 90 + 60`).
- **Audio spec:** `scripts/audio/specs/sabado05_modo_avion.json`.
- **Render:** `pnpm --filter showcase_video render:sabado05` y cierre con `python3 -m scripts.audio.mixer ...`.

---

## 6. Validación — [Rol: Creative Critic]

- **Coherencia de marca:** `PASS` — tono sobrio, cero mención a factura fiscal DGI, cero impresora, cero cliente real.
- **Hook:** `PASS CON CONDICIÓN` — abre con la cortina de ajustes del sistema (auténtica), no con UI de producto; no hay plano físico de mano (declarado en §0).
- **Claridad:** `PASS` — montos verificados contra la DB (`C$175.00` → `C$200` → `Vuelto C$25.00`).
- **Retención:** `PASS` — cambio visual a `1.5 s`, corte a la venta a `3.3 s`, vuelto sostenido `>1.5 s`, cierre limpio.
- **Acción:** `PASS` — CTA único `Offline` al `+505 8194 8526`.
- **Límite de claim:** `PASS` — no se promete enrolamiento ni catálogo offline.
- **Hipótesis a medir:** retención promedio TikTok `≥ 40%` (`>6.0 s`), completado `≥ 12%`, guardados `>5/1k`, DMs con `Offline`.

---

## Anexo A · Copy de publicación

**Instagram / Facebook (verbatim):**

> Un negocio en Nicaragua no puede parar porque se cayó el internet.
>
> Acá encendí el modo avión a propósito con el catálogo completo con fotos abierto, y la venta se cobró igual: C$170, billete de C$200, vuelto exacto de C$30. La venta queda guardada en el equipo y sube cuando vuelve la señal.
>
> 📩 Escribinos **Offline** al **8194 8526** y te mostramos cómo queda tu caja operando sin conexión.
>
> #PuntoDeVenta #SinInternet #ComercioNicaragua #ControlDeCaja #GestionDeNegocios #NHILOS

**TikTok (verbatim):**

> Le apagué el internet al POS. Y la venta se cobró igual.
>
> C$170, billete de C$200 y vuelto exacto de C$30. La venta queda local y sube cuando vuelve la señal.
>
> Escribinos **Offline** al **8194 8526**.
>
> #negociosnicaragua #puntodeventa #sininternet #offline #nhilosapp

**Portada:** fotograma de ~1.8 s (tile de modo avión encendido) + titular en dos líneas: `MODO AVIÓN` / `Y SIGO VENDIENDO.` Inter blanco, scrim navy al 78%, dentro de zonas seguras.

**Notas de publicación:**
- Un solo CTA. El objetivo es abrir conversación.
- No citar tipo de cambio ni cifras hipotéticas.
- No escribir "factura fiscal": el tenant demo opera **Nota de Venta**.
- No escribir "el único POS offline": Viper POS ya comunica buffer local.

---

## Anexo B · Registro de rodaje (ejecutado 2026-12-03)

**Dispositivo:** Samsung S23 `SM-S918B` (`R5CWB2LQJDJ`), 1080×2316. ADB sobre bundle debug `com.nhilos.pos_app`.

**Toma A — `beat0_airplane_toggle`**
1. Home del S23 → `adb shell cmd statusbar expand-settings` (abre la cortina de ajustes).
2. Tap en el tile de modo avión (bounds `[311,636][538,806]`).
3. Confirmado `airplane_mode_on=1` y etiqueta `Modo Avión`.
4. Recorte final: `2.6 s–6.6 s`, 1080×2316, 30 fps.

**Toma B — `beat1_screen_offline_sale`**
5. App abierta con modo avión activo; badge *"Venta local protegida — 1 pendiente(s)"*.
6. Catálogo → **Gallopinto** (`C$85`) + **Quesillo con Tortilla** (`C$90`) → `VER CARRITO` (`C$175`).
7. `COBRAR` → chip `C$200` → **`Vuelto C$25.00`** → `COBRAR Facturación`.
8. Carrito vacío y contador de pendientes `1 → 2`. Factura **#26** persistida `pending`.
9. Recorte final: `crop=1080:2184:0:132` (quita barra de estado y banner DEBUG), 30 fps.

**Cierre**
10. Exportar, revisar a `360 px`, no publicar si un monto en pantalla no coincide con el copy.
11. Registrar la publicación en `docs/nhilos/content/registro_publicaciones.md` con el copy verbatim y métricas a 48 h.

---

## Anexo C · Observaciones del Creative Critic

1. **Sin footage físico.** El hook es UI auténtica del sistema (modo avión), no un plano T1 de mano. Se acepta y se declara; no se fabrica.
2. **Catálogo sin fotos.** No usar la frase "catálogo con fotos"; el demo carga 12 ítems con íconos.
3. **Sin pantalla de ticket.** La prueba del guardado local es el carrito vacío + pendientes + factura #26; no hay pantalla de comprobante que filmar.
4. **Rotación:** `T1 + T5` repiten el martes 2. Se mantiene por valor de prueba y por `R3`.
5. **Calendario:** corregir las etiquetas del índice semanal (sábado real = 5/12).
