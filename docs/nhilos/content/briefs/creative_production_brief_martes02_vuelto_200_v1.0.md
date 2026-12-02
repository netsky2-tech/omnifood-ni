# CREATIVE PRODUCTION BRIEF

> **Entregable obligatorio pre-render (Separación en 4 Roles Especializados):** Documento consolidado para la Pieza 1 de la semana 01–06 de diciembre de 2026, alineado con `docs/nhilos/content/plan_semana_01_al_06_dic_2026_v1.0.md`.

- **Piece ID / Slug:** `martes02_vuelto_200`
- **Version:** `2.0 (Pivote 100% Digital)`
- **5-Axis Tuple & Upstream Links:** `D2` · `G4` *(diciembre + hora pico en mostrador)* · `T2 → T5 → T4 → Otro` · `CTA: Vuelto (WhatsApp +505 8194 8526)` · Plan: `docs/nhilos/content/plan_semana_01_al_06_dic_2026_v1.0.md` · Línea base Meta/Apify: `docs/nhilos/content/registro_publicaciones.md`
- **Biblioteca de Videos de Referencia:** `C:\Users\Octavio Morales\Pictures\nhilos\referencias\` (WSL2: `/mnt/c/Users/Octavio Morales/Pictures/nhilos/referencias/`) → `Cincuenta pesos no es nada...mp4` (apertura física real `T1` sobre mostrador + transición directa a mecanismo y regreso a mano).
- **Registro de Firmas por Rol (`agent_roles_signoff`):**
  - `Marketing Strategist`: `SIGNED`
  - `Creative Strategist`: `SIGNED`
  - `Art Director`: `SIGNED`
  - `Creative Critic`: `PASS_TO_PRODUCTION`

---

## 1. Estrategia — [Rol: Marketing Strategist]

- **Objetivo de marketing:** Generar mensajes directos por WhatsApp con la palabra clave **`Vuelto`** al **`+505 8194 8526`**, además de guardados y compartidos orgánicos en TikTok (canal principal) e Instagram/Facebook (extensión).
- **Público objetivo:** Dueño-operador de pulpería, cafetería o fritanga en Nicaragua (25–44 años). *Problem-aware*: reconoce la fricción y los errores de dar vuelto manual en fila.
- **Insight del consumidor:** *"Un billete de C$200, monedas y un cajero apurado: ahí se cae la caja."* El dueño no necesita un discurso de software; necesita ver el billete real y el cálculo resuelto en la misma pantalla.
- **Problema o deseo (`D2`):** Vuelto contado a mano bajo presión cuesta tiempo y errores en plena fila. Deseo operativo: calcular el vuelto exacto al instante sin dudar.
- **Mensaje principal:** En el cobro real de C$185 con billete de C$200, la pantalla calcula el vuelto exacto de C$ 15.00 con un toque.
- **Etapa del embudo:** **MOFU** (demostración operativa real con prueba en dispositivo).

---

## 2. Concepto creativo — [Rol: Creative Strategist]

- **Nombre del concepto:** *El vuelto de C$200*
- **Idea central:** Abrir con física pura en mostrador (`T1`: billete real de C$200 + manos separando monedas, cero interfaz en `f0`), cortar al segundo 3 hacia la grabación real del POS (`T5`: `Total C$ 185.00` → chip `C$ 200` → `Vuelto: C$ 15.00` sostenido >2s), cerrar la acción con las monedas exactas en palma (`T1`) y rematar con tarjeta de marca y CTA único a WhatsApp (`Vuelto` al `8194 8526`).
- **Ángulo de comunicación:** Escenario reconocible de mostrador + prueba instantánea sin explicación sobrante.
- **Emoción buscada:** Lucidez práctica y alivio operativo. Cero hype, cero jerga técnica.
- **Diferenciación:** Rompe la monotonía de piezas 100% digitales abriendo con rodaje real cenital en `f0` (`T1`, primera vez que entra en producción real sobre mostrador), respetando la regla de rotación respecto a las piezas digitales previas de la semana 5 (`T2 + T3` / `T2 + T4`).

---

## 3. Guion — [Rol: Creative Strategist]

- **3 alternativas de hook:**
  1. `G4` *(seleccionada)* — **Texto en pantalla:** *"C$200. Y el vuelto contado a mano."* | **Visual Frame 0:** Mano deja billete real de C$200 sobre el mostrador y la otra empieza a separar monedas (`T1`, cero UI).
  2. `G1` — **Texto en pantalla:** *"¿Cuánto vuelto devolvés de C$200 en hora pico?"* | **Visual Frame 0:** Billete de C$200 solo sobre mesa.
  3. `G3` — **Texto en pantalla:** *"C$185 menos C$200 = ¿cuánto en fila?"* | **Visual Frame 0:** Tipografía sobre fondo marino.
- **Hook seleccionado y justificación:** Alternativa 1 (`G4`, textual del `plan_semana_01_al_06_dic_2026_v1.0.md`). Abre `f0` con acción física inmediata (mano dejando billete de C$200) y tensión cotidiana reconocible sin depender de voz ni subtítulos automáticos (`R6`).
- **Desarrollo narrativo:** Conflicto físico en mostrador (`0–3 s`) → demostración real en dispositivo (`3–9 s`, con reset visual en `1.5 s` y corte al segundo `3.0`) → resolución física en palma (`9–13 s`) → tarjeta de cierre (`13–15 s`).
- **Clímax o revelación:** Segundo `5.6–9.0 s` (`f168–f270`): toque al chip `C$ 200` en `Cobro y Facturación` y el recuadro verde salta instantáneamente a **`Vuelto: C$ 15.00`** (`Equivalente en USD: $0.41 USD`), sostenido por `3.4 s` para lectura sin esfuerzo.
- **Resolución:** Monedas entregadas en la palma con texto *"Ni una moneda de más."*
- **CTA:** **`Escribinos Vuelto al 8194 8526`** (único CTA por WhatsApp `+505 8194 8526`, conforme a `plan_semana_01_al_06_dic_2026_v1.0.md`).
- **Tabla de beats (`15.0 s` / `450 frames @ 30fps`, pieza tipográfica sin voz ni subtítulos automáticos):**

| Beat | Ventana (`s` / `frames @30fps`) | Audio / Diseño sonoro | Texto en pantalla | Acción visual |
|---|---|---|---|---|
| `beat_0_hook` | `0.0–3.0s` (`0–90`) | Foley real mostrador + hit sutil `f6` | *"C$200. Y el vuelto contado a mano."* | Mano deja billete de C$200 sobre el mantel; segunda mano entra y separa monedas (`f38` reset zoom `1.0→1.07`) |
| `beat_1_prueba` | `3.0–9.0s` (`90–270`) | Whoosh `f86` + tap `COBRAR` `f100` + tap `C$ 200` `f167` + chime `f169` | — *(la UI habla sola)* | Inset POS real: `CARRITO TOTAL C$ 185.00` → `COBRAR` → `Cobro y Facturación` → chip `C$ 200` → **`Vuelto: C$ 15.00`** sostenido `3.4s` |
| `beat_2_remate` | `9.0–13.0s` (`270–390`) | Whoosh `f268` + foley real de monedas | *"Ni una moneda de más."* | Plano cenital cerrado: monedas colocadas en la palma abierta |
| `beat_3_cta` | `13.0–15.0s` (`390–450`) | Whoosh `f388` + chime cierre `f395` | `NHILOS POS` · *"Escribinos Vuelto al 8194 8526"* | Tarjeta de marca `#003757` con `logo.png` y botón `#00BF81` |

---

## 4. Dirección de arte — [Rol: Art Director]

- **Referencias visuales:** Material real de mostrador (`Plano_mostrador_martes_1_dic.mov`, `2160×3840` reencuadrado a `1080×1920` eliminando distracciones del borde inferior) + captura nativa del teléfono Samsung S23 (`grabacion_pago_200_vuelto_15.mp4`, recortando barra de estado Android para mostrar exclusivamente la interfaz real de NHILOS POS).
- **Paleta y composición:**
  - Autoridad `#003757` / `#00253B` · Fricción/Alerta `#F59E0B` · Control/Vuelto/CTA `#00BF81` · Texto `#FFFFFF` / `#C7D7E2`.
  - Tipografía: `Renogare` (titulares `54–60px` sobre `1080w`, legibles a `360px` con scrim `#001F33` al `78%` y borde verde sutil).
  - Zonas seguras estrictas: `top >= 150px` · `bottom >= 320px` · `left/right >= 64px`.
- **Movimiento de cámara:** Panning horizontal suave en `beat_0` (`C$200` → monedas) + micro-zoom `1.0→1.07` en `f45`; zoom progresivo `1.0→1.08` sobre el modal `Vuelto: C$ 15.00` en `beat_1`; plano estable en `beat_2`.
- **Transiciones:** Cortes limpios con crossfade rápido de 4 frames sin flash blanco y transición por `Series` de Remotion.
- **Diseño sonoro:** Mezcla en `scripts/audio/mixer.py` combinando foley real de mostrador/monedas, cama ambiental sutil (`-28 dB`), `deep-whoosh-1` en cambios de beat y tonos sintéticos de toque/resolución normalizados a `-14 LUFS / -1 dBTP / LRA <= 6`.
- **Duración total:** `18.70 s` (`561 frames @ 30fps`, `1080×1920`, H.264 + AAC `-14.1 LUFS / -1.5 dBTP / LRA 2.0 LU`).
- **Salida final:** `apps/showcase_video/out/martes02_vuelto_200_digital_final.mp4`
- **Locución y captions:** `es-NI-FedericoNeural` (`+12%`) + `KineticCaptionBar` (`apps/showcase_video/src/data/martes02_vuelto_200_captions.json`), con `EarlyCtaChip` desde `f12` y etiqueta `Pantalla real · negocio de ejemplo` en Beat 1 (`1080×2184` sin recorte).

---

## 5. Especificaciones técnicas — [Rol: Art Director]

- **Motor:** `Remotion` (`Martes02Vuelto200Reel` en `apps/showcase_video`) + pre-procesado `ffmpeg` + cierre de audio obligatorio en `scripts/audio`.
- **Componentes y assets necesarios:**
  - Logo oficial: `apps/owner_dashboard/public/logo.png` (`apps/showcase_video/public/logo.png`)
  - Clips preparados desde material original del usuario:
    - `apps/showcase_video/public/video/martes02/beat0_counter_open.mp4` (`1080×1920`, `30fps`)
    - `apps/showcase_video/public/video/martes02/beat1_screen_pos.mp4` (`1080×2184`, `30fps`, sin barra de sistema)
    - `apps/showcase_video/public/video/martes02/beat2_palm_coins.mp4` (`1080×1920`, `30fps`)
- **Resolución y formato:** `1080×1920` (9:16), `30 fps`, H.264 `yuv420p` + AAC `48kHz`.
- **Timing en `tokens/brand.ts`:**
  - `martes02Vuelto200Reel`: `450` frames (`90 + 180 + 120 + 60`).
- **Audio execution spec (`audio_execution_spec`):**
  - Archivo spec: `scripts/audio/specs/martes02_vuelto_200.json`
  - Salida final: `apps/showcase_video/out/martes02_vuelto_200_final.mp4`
  - Loudness: `-14 LUFS / -1 dBTP / LRA <= 6`

---

## 6. Validación — [Rol: Creative Critic]

- **Coherencia con la marca:** `PASS` — Tono nicaragüense sobrio (`Escribinos Vuelto`), cero mención a factura fiscal DGI ni impresora térmica (el tenant opera Nota de Venta, no se muestra ticket impreso), cero nombre de cliente real.
- **Calidad del hook:** `PASS` — `f0` es 100% físico (billete real de C$200 + manos), sin interfaz antes del segundo 3 y sin logotipo de apertura.
- **Claridad del mensaje:** `PASS` — Montos exactos y verificados (`C$ 185.00` total → chip `C$ 200` → `Vuelto: C$ 15.00` · `$0.41 USD`), texto tipográfico legible a `360px` sin subtítulos automáticos.
- **Potencial de retención:** `PASS` — Ritmo ágil de `15 s` exactos, cambio visual a `1.5 s`, corte a pantalla al `3.0 s`, sostén `>2 s` en el plano de oro (`Vuelto: C$ 15.00`) y regreso físico al `9.0 s`.
- **Capacidad de generar acción:** `PASS` — CTA único y consistente con el plan semanal: WhatsApp `+505 8194 8526` con palabra clave **`Vuelto`**.
- **Hipótesis que se medirán al publicar:** Retención promedio en TikTok `>= 40%` (`> 6.0 s`), tasa de completado `>= 12%`, y recepción de mensajes en WhatsApp `+505 8194 8526` con la palabra clave **`Vuelto`**.
