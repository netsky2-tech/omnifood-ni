# CREATIVE PRODUCTION BRIEF

> **Entregable obligatorio pre-render.** Pieza 3 (reemplazo 100% digital) de la semana 14–20 de diciembre de 2026 (Semana 8), alineada con `docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` y `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md`. Formato **isométrico vectorial plano SVG 2:1 (`T3` / `svg_2_1_fallback` en Remotion) + beat breve de clip físico real reutilizado (`S23 Ultra`) + subtítulos quemados WCAG AA**. Cero rodaje nuevo requerido.

- **Piece ID / Slug:** `sabado19_fila_navidad`
- **Version:** `1.0` (2026-12-19)
- **Fecha objetivo de publicación:** **sábado 19 de diciembre de 2026 · ~7:30–8:00 PM CST** *(nota operativa: salir ~30–60 min después de las 7:00 PM no rompe el bloque nocturno de sábado; registrar la hora exacta CST en `registro_publicaciones.md` para la Semana 1 de 2 de la prueba controlada IG/FB).*
- **5-Axis Tuple & Upstream Links:** `D6` *(La fila se atasca en hora pico — nuevo par con `T3`)* · `G7` *(Número que incomoda: `45 s` vs. `12 s` por cobro en sábado navideño)* · `T3 (isométrico vectorial plano SVG 2:1) → clip real S23 Ultra (prueba) → T4 (verticales/cobertura) → cierre bucle Frame-0` · `CTA: Rapido (WhatsApp +505 8194 8526)` · Estrategia 2026: `docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` · Plan semanal: `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md` · Método: `docs/nhilos/content/nhilos_content_system_v1.0.md` · Claims: `docs/nhilos/branding/claims/product_claim_audit_od02_v1.3.md`.
- **Registro de Firmas por Rol (`agent_roles_signoff`):**
  - `Marketing Strategist`: `SIGNED`
  - `Creative Strategist`: `SIGNED`
  - `Art Director`: `SIGNED`
  - `Creative Critic`: `PASS_TO_PRODUCTION`

---

## 0. Estado de producción (`POST-RENDER QA PASSED`)

**Entregable final renderizado y verificado (`1080×1920`, `30 fps`, `17,33 s` / `520 frames`, `-14.1 LUFS / -1.5 dBFS / LRA 1.9 LU`, `delivery.pass: true`, QA visual de inicio a fin a `360 px` aprobado):**
- **Video final (repo):** `apps/showcase_video/out/sabado19_fila_navidad_final.mp4`
- **Video final (Windows):** `C:\Users\Octavio Morales\Pictures\nhilos\Clips\semana8\nhilos_pos_sabado19_fila_navidad_final.mp4`
- **Composición Remotion:** `Sabado19FilaNavidadReel` (`apps/showcase_video/src/compositions/Sabado19FilaNavidadReel.tsx` + `apps/showcase_video/src/scenes/sabado19_fila_navidad/Sabado19FilaNavidadScene.tsx`).
- **Fondo editorial (Nano Banana `image-generator`):** `apps/showcase_video/public/images/sabado19_editorial_bg.png` (`1080×1920`).
- **Clip real de prueba física (`beat_3_prueba`, `8.47–11.73 s` / `98 frames` = `3,27 s`):** `apps/showcase_video/public/clips/sabado12/beat2_paso2_cobro_vuelto.mp4` (`startFrom={32}`, `playbackRate={1.45}`, muteado, flujo completo `COBRAR → Cobro y Facturación → C$ 500 → Vuelto: C$ 300.00`, etiquetado `"Pantalla real · negocio de ejemplo"`).
- **Cálculos verificados:** cronómetro fijo en `0:45`; `6 × 45 s = 4 min 30 s` (`270 s`); `6 × 12 s = 1 min 12 s` (`72 s`); ahorro `270 − 72 = 198 s = 3 min 18 s`.
- **Audio VO (`edge-tts` + recorte de silencios):** `apps/showcase_video/public/audio/sabado19_vo.mp3` (`es-NI-FedericoNeural`, `17,18 s`, `"En tu celular tocás cobrar…"`) + subtítulos `apps/showcase_video/src/data/sabado19_fila_navidad_captions.json`.
- **Spec de mezcla audio (`9` SFX + ducking `112bpm`):** `scripts/audio/specs/sabado19_fila_navidad.json`.
- **QA visual `360 px` (hoja 1 fps + key frames):** `apps/showcase_video/out/verify/v3/full_timeline_1fps.png`, `f0.png`, `f155.png`, `f215.png`, `f262.png`, `f300.png`, `f338.png`, `f512.png`.
- **Logo y tipografía:** `apps/showcase_video/public/logo.png` + `apps/showcase_video/public/fonts/inter-latin-var.woff2`.

---

## 1. Estrategia — [Rol: Marketing Strategist]

### Las 4 preguntas estratégicas obligatorias (`social-strategy`)

1. **¿Por qué debería importarle esto a nuestro público?** Porque el último sábado antes de Navidad es el día de mayor saturación en mostrador: cada segundo extra cobrando a mano hace esperar más a la fila y empuja al cliente a irse.
2. **¿Qué problema estamos abordando (`D#`)?** **`D6`** — *"La fila se atasca en hora pico"*.
3. **¿Qué percepción de marca queremos construir?** Autoridad serena, precisión operativa y comprensión real del comercio nicaragüense — sin exageraciones ni trucos de venta.
4. **¿Qué queremos que haga la persona después de ver el contenido?** Enviar la palabra clave **`Rapido`** por WhatsApp al **`+505 8194 8526`** para coordinar una demostración personalizada con sus productos reales (o dejar sus datos en `nhilospos.com/#demo`).

### Objetivos, audiencia y límites de claim

- **Objetivo:** Mantener continuidad de publicación este sábado sin sacrificar calidad de retención, superar la caída en `0:02` (objetivo `>= 38%` visto / `>= 10%` completado sobre `16 s`) y generar al menos `1` conversación entrante con **`Rapido`**.
- **Público:** Dueños y encargados de cafeterías, comedores, pulperías y tiendas en Nicaragua (25–44 años) que atienden hora pico de fin de semana.
- **Ventana de publicación:** Sábado 19/12 **~7:30–8:00 PM CST** simultáneamente en **TikTok, Instagram Reels y Facebook Reels**. Registrar la hora exacta CST y anotar la desviación leve (+30–60 min) en `registro_publicaciones.md`.
- **Límite de claim:**
  - Las cifras `45 s`, `12 s`, `4,5 min` y `1,2 min` son un **ejemplo hipotético ilustrativo** — deben llevar condicional **`si`** y etiqueta `"ejemplo hipotético"`.
  - Toda `DEMO` es **personalizada y guiada** vía WhatsApp **`+505 8194 8526`** / `https://www.nhilospos.com/#demo` (nunca *"acceso directo"* ni *"prueba gratis"*).
  - En horario festivo no se promete respuesta inmediata en segundos.
  - **Sin precios públicos fijos** y **sin mención de impresión de ticket físico en papel** (bloqueado hasta cerrar `#983`).

---

## 2. Concepto creativo — [Rol: Creative Strategist]

- **Concepto:** *45 segundos por cobro en sábado navideño: así se despeja la fila en 3 toques.*
- **Ángulo:** Ruptura de patrón con **escena isométrica clara de alto contraste** (opuesto directo a las aperturas oscuras que dispararon el corte en `0:02`) + *attention reset* en `f45–f60` + contraste visual inmediato *antes (cola roja)* vs. *después (cola verde despejándose)* + prueba física real reutilizada en S23 Ultra.
- **Emoción:** Reconocimiento inmediato del estrés de mostrador lleno → alivio operativo tangible.
- **Rotación verificada:** `D6 × T3` no existe en la matriz (`D6` solo se usó con `T5`); `T3` cumple separación de 2 piezas respecto a `T2` (Mar 15) y `T4` (Jue 17); `G7` no repite al `G2` previo.

### Verificación obligatoria de las 4 Pruebas Isométricas (`nhilos_content_system_v1.0.md`)

| Prueba | Cumplimiento en `sabado19_fila_navidad` | Estado |
|---|---|---|
| **1. Se puede nombrar** | *"Un mostrador con una caja registradora, un cronómetro de cobro y 6 clientes haciendo fila"* — escena comercial concreta, no decoración abstracta. | `PASS` |
| **2. Muestra un cambio de estado** | Pasa de **cobro manual** (`0:45/cliente`, `6` en fila roja, `4,5 min` espera) a **3 toques NHILOS** (`0:12/cliente`, fila verde `6 → 0`, `1,2 min` espera). | `PASS` |
| **3. Se entiende a `360 px` de ancho** | Fondo claro `#F6F8FA`, siluetas SVG 2:1 planas con trazos gruesos, un solo cronómetro grande `tabular-nums` y contador de fila (`6 → 0`) con contraste `>= 4.5:1`. | `PASS` |
| **4. Si se quita, se pierde información** | Sin el diagrama de acumulación vs. descarga no se percibe visualmente cómo `33 s` extra por venta se multiplican por toda la fila en hora pico. | `PASS` |

---

## 3. Guion — [Rol: Creative Strategist]

### Alternativas de Hook (`[Verbal + Visual]`)

1. **Opción A (`G7` Número que incomoda + Ruptura de patrón + TikTok SEO — SELECCIONADA):**
   - *Visual (`frame === 0`, sin fade-in):* Lienzo claro `#F6F8FA` con mostrador isométrico 2:1 SVG ya congestionado (`6` clientes en rojo `#EF4444`), cronómetro gigante ya corriendo en **`0:45`**, badge `"FILA EN CAJA"` y chip temprano `WHATSAPP · RAPIDO · 8194 8526`.
   - *Verbal (VO `0–3 s` con keyword SEO):* *"Fila en hora pico navideña: si cada cobro tarda cuarenta y cinco segundos, el sexto cliente espera cuatro minutos y medio."*
   - *Justificación:* Indexa `"fila en hora pico"` desde el segundo 0, usa fondo claro (corrige caída en `0:02` de S7-P1), planta tensión cuantitativa inmediata y cumple `R9` (`CTA < 3 s`).
2. **Opción B (`G1` Pregunta):** *"¿Cuánto tarda tu cajero en cobrar un café un sábado?"* (Descartada: menos impacto visual en `frame === 0` que el contador de `4,5 min` y repite forma interrogativa sin cifra).
3. **Opción C (`G4` Escenario):** *"Sábado de Navidad, fila hasta la puerta y nadie avanza."* (Descartada: no aporta el número que incomoda `G7` y no fuerza contraste `45 s vs. 12 s`).

### Tabla de Beats (`16,0 s` / `480 frames` @ `30 fps`, cambio de estímulo cada `2.0–3.0 s`)

| Beat | Tiempo (`frames`) | Tratamiento | Acción visual y *attention reset* | Voz en off (ES-NI, ritmo ágil) | Texto en pantalla (WCAG AA) |
|---|---|---|---|---|---|
| **`beat_0_hook`** | `0.0–2.5 s` (`0–75 f`) | `T3` (SVG 2:1) | **Cero fade-in.** Mostrador SVG congestionado (`6` personas en rojo), reloj marcando `0:45`. **Reset en `f45–f60` (`1.5–2.0 s`):** pulso rojo en reloj + 6.° cliente cae con rebote + salta etiqueta `4,5 min`. | *"Fila en hora pico navideña: si cada cobro tarda cuarenta y cinco segundos, el sexto cliente espera cuatro minutos y medio."* | `FILA EN CAJA` · `0:45` · `WHATSAPP · RAPIDO · 8194 8526` |
| **`beat_1_dolor`** | `2.5–5.5 s` (`75–165 f`) | `T3` (zoom-in) | Acercamiento `1.22×` al mostrador manual: íconos de cuaderno + calculadora frena el reloj; se arma la fórmula en rojo **`6 × 45 s = 4,5 min`**. | *"Anotar en papel, buscar precio y sacar vuelto a mano te amarra la caja entera."* | `6 personas × 45 s = 4,5 min` *(ejemplo hipotético)* |
| **`beat_2_cambio`** | `5.5–8.5 s` (`165–255 f`) | `T3` (cambio de estado) | Barrido diagonal limpio a verde `#00BF81`: flujo **`Código → Enter → Cobro`**, reloj baja de golpe a **`0:12`**, los `6` clientes salen rápido (`6 → 0`) y muestra **`6 × 12 s = 1,2 min`**. | *"En tres toques bajás el ejemplo a doce segundos y la fila se mueve sola."* | `3 toques · 12 s` · `6 × 12 s = 1,2 min` |
| **`beat_3_prueba`** | `8.5–11.5 s` (`255–345 f`) | Clip físico real (`S23`) | Corte limpio a `clips/sabado12/beat2_paso2_cobro_vuelto.mp4` (muteado, cobro rápido y vuelto exacto en S23 Ultra con encuadre centrado y recorte limpio). | *"Todo desde la misma pantalla en tu celular Android, incluso sin internet."* | Badge superior: `Pantalla real · negocio de ejemplo` |
| **`beat_4_verticales`** | `11.5–14.0 s` (`345–420 f`) | `T4` (tarjeta limpia) | Tarjeta de alto contraste legible a `360 px` con 4 rubros en grilla 2×2 + banda de departamentos. | *"Cafeterías, comedores, pulperías y tiendas en toda Nicaragua."* | `Cafeterías · Comedores · Pulperías · Tiendas` · `Managua · León · Matagalpa · Estelí y todo el país` |
| **`beat_5_cta_loop`** | `14.0–16.0 s` (`420–480 f`) | CTA + Loop `f0` | `logo.png` + pill `#00BF81` **`Escribí Rapido al 8194 8526`**. En `f455–f480` el fondo, la cámara y la silueta del mostrador interpolan exactamente al estado de `frame === 0` (`0:45` + fila roja) para bucle continuo. | *"Escribí Rápido al ocho uno nueve cuatro, ocho cinco dos seis… y no volvás a esta fila."* | `NHILOS POS` · `Escribí Rapido al 8194 8526` · `nhilospos.com/#demo` |

### Copy verbatim para publicación (TikTok / IG / FB)

> Fila en hora pico navideña: si cada cobro tarda 45 segundos entre anotar, buscar precio y sacar vuelto a mano, el sexto cliente ya lleva más de cuatro minutos esperando.
>
> En este ejemplo hipotético ves la diferencia visual de despejar el mostrador en 3 toques desde la misma pantalla (sin cambiar de aplicación ni depender de internet). Pasáselo a quien atiende tu caja este fin de semana.
>
> Para cafeterías, comedores, pulperías y tiendas en Managua, León, Matagalpa, Estelí o cualquier departamento de Nicaragua.
>
> 📩 Escribinos **Rapido** al WhatsApp **+505 8194 8526** y coordinamos una demostración personalizada con los productos reales de tu negocio. *(En horario festivo te respondemos al siguiente bloque hábil; también podés dejar tus datos en nhilospos.com/#demo).*
>
> #puntodeventa #negociosnicaragua #cafeteriasnicaragua #controldecaja #nhilosapp

---

## 4. Dirección de arte — [Rol: Art Director]

- **Referencias visuales internas:** Ritmo de cortes y tipografía `tabular-nums` de `martes15_margen_diciembre` (`17,57 s`), clip real de cobro de `sabado12_cuaderno_a_pos`, contraste editorial claro para romper el techo de `0:02` detectado en `S7-P1`.
- **Paleta (lienzo claro anti-caída `0:02`):**
  - Fondo principal beats `0, 1, 2, 4, 5`: `#F6F8FA` / `#FFFFFF` con grilla isométrica sutil `#DCE5EE`.
  - Autoridad / texto principal: `#00253B` / `#003757` (contraste `> 12:1` sobre `#F6F8FA`).
  - Acción / estado NHILOS / CTA: `#00BF81` (con texto `#001D14` o `#FFFFFF` en pill oscuro `#00253B` para cumplir `>= 4.5:1` WCAG AA).
  - Alerta / fila saturada: `#EF4444` (rojo legible) y `#F59E0B` (transición/tiempo).
  - Subtítulos quemados (`KineticCaptionBar`): pill `#001523` al `92%` opacidad, texto `#FFFFFF`, palabra activa `#00BF81`, trazo limpio.
- **Tipografía y zonas seguras (`1080×1920`):** `Inter` bold / black con `tabular-nums`; márgenes seguros estrictos: `top >= 150 px`, `bottom >= 320 px`, `right >= 120 px`, `left >= 64 px`. `KineticCaptionBar` en `bottomPx={330}`.
- **Cámara, movimiento y transiciones:**
  - `frame === 0`: sin *fade-in*, ya en acción y movimiento (`0:45` parpadeando, cola roja viva).
  - *Attention reset* obligatorio en `f45–f60` (`1.5–2.0 s`): escala `1.0 → 1.12 → 1.0` en reloj + rebote *spring* en 6.° cliente + aparición de `4,5 min`.
  - Cortes rápidos cada `2.0–3.0 s` (`60–90 f`), transiciones concéntricas `absolute inset-0` sin pantallas negras ni flashes.
  - Bucle matemático en `f455–f480`: interpolación de escala, color de fondo (`#F6F8FA`) y geometría SVG de mostrador hacia las coordenadas exactas de `frame === 0`.
- **Diseño sonoro (`scripts/audio`):**
  - Voz en off: `edge-tts` (`es-NI-FedericoNeural`, velocidad ligera `+6%` para caber limpio en `15.6 s` con fonética `"Nilos POS"`).
  - SFX `uisfx` sutiles: `tick` en reloj (`f0–f60`), `pop/impact` en `f48` (`4,5 min`), `whoosh` en cambio de estado (`f165`), 3 `clicks` rápidos de cobro (`f180, f195, f210`), `chime` suave en CTA (`f420`).
  - Cama musical opcional muy baja (`-24 dB`) o solo SFX + VO si mejora claridad; normalización final `-14 LUFS / -1 dBTP / LRA <= 6`.

---

## 5. Especificaciones técnicas — [Rol: Art Director]

- **`motor`:** `Remotion` (`Sabado19FilaNavidadReel` en `apps/showcase_video`).
- **`threejs_execution_spec`:** `disabled` → **`svg_2_1_fallback`** dentro de Remotion (por incompatibilidad de `@remotion/three` / `@react-three/fiber` v8 con React 19 y mayor nitidez a `360 px`).
- **`remotion_execution_spec`:**
  - Resolución y cadencia: `1080×1920` (`9:16`), `30 fps`, `480 frames` (`16,0 s`).
  - Exportación limpia nativa: H.264 `yuv420p`, AAC `48 kHz`, CRF `18–20`, cero marcas de agua (apto para TikTok, IG Reels y Facebook Reels).
  - Física de resortes: `spring({ damping: 14, stiffness: 190, mass: 0.8 })` para pops de clientes/badges; `interpolate(..., { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })` para contadores y bucle `f455–f480`.
  - Estructura de `<Series.Sequence>` / `<Sequence>`: `0–75`, `75–165`, `165–255`, `255–345`, `345–420`, `420–480`.
  - **`layer_stack_order`** (de abajo hacia arriba):
    1. Lienzo claro `#F6F8FA` + grilla isométrica sutil (o clip real S23 en `beat_3_prueba`).
    2. Escena isométrica vectorial plana SVG 2:1 (`Counter`, `Register`, `QueuePeople[6]`, `Stopwatch`).
    3. Tarjetas de cifras / verticales (`T2` / `T4`).
    4. Badge superior de contexto + chip temprano `WHATSAPP · RAPIDO · 8194 8526` (`f0–f75`) / `"Pantalla real · negocio de ejemplo"` (`f255–f345`).
    5. `KineticCaptionBar` (`bottomPx={330}`, contraste `>= 4.5:1`).
- **`audio_execution_spec`:**
  - Spec JSON: `scripts/audio/specs/sabado19_fila_navidad.json`.
  - TTS: `edge-tts --voice es-NI-FedericoNeural --rate="+6%"` → `sabado19_vo.mp3` + `.vtt`.
  - Mezcla y QA: `python3 -m scripts.audio.mixer scripts/audio/specs/sabado19_fila_navidad.json --out <render>` y `python3 -m scripts.audio.qa <render> --json`.
- **QA visual pre-publicación (obligatorio):** extraer fotogramas `f0`, `f50`, `f120`, `f210`, `f300`, `f380`, `f460` escalados a `360 px` de ancho y verificar lectura, safe zones, contraste y ausencia de recortes/pantallas negras.

---

## 6. Validación — [Rol: Creative Critic]

### Auditoría de las 6 Compuertas (`nhilos_content_system_v1.0.md`)

1. **Primer segundo con conflicto, cifra o pregunta (sin logotipo):** `PASS` — lienzo claro, fila roja de 6 personas y cronómetro `0:45` vivos en `frame === 0`.
2. **Desenlace entendible antes del segundo 3:** `PASS` — la pérdida de tiempo por cobro (`45 s → 4,5 min` para el 6.° cliente) se entiende en `0–2.5 s`.
3. **Llamado visible antes del segundo 3 (`R9`):** `PASS` — chip `WHATSAPP · RAPIDO · 8194 8526` visible desde `f0` y repetido al cierre.
4. **Cada beat aporta una idea nueva:** `PASS` — tensión (`0–2.5 s`) → causa manual (`2.5–5.5 s`) → cambio de estado `3 toques / 12 s` (`5.5–8.5 s`) → prueba real S23 (`8.5–11.5 s`) → verticales/país (`11.5–14 s`) → CTA + bucle (`14–16 s`).
5. **Ninguna afirmación sin respaldo / claims limpios:** `PASS` — matemática `45 s / 12 s` rotulada como *"ejemplo hipotético"* con condicional *"si"*, clip real etiquetado `"Pantalla real · negocio de ejemplo"`, sin precios fijos, sin ticket impreso (`#983`), sin *"prueba gratis"* ni *"acceso directo"*.
6. **Último fotograma enlaza con el primero:** `PASS` — `f455–f480` interpola hacia el mostrador claro y la cola roja de `frame === 0`.

### Hipótesis medibles FASE 06 (corte 48–72 h en `registro_publicaciones.md`)

- **Retención TikTok:** tiempo promedio `>= 6,0 s` (`>= 38%` visto sobre `16 s`, superando el `4,16 s` de S7-P1) y completado `>= 10%`.
- **Señal de caída `0:02`:** validar si el lienzo claro + SVG en movimiento desde `frame === 0` reduce el abandono temprano frente a la apertura oscura anterior.
- **Valor y conversación:** `>= 6` guardados/compartidos por `1.000` vistas y al menos `1` mensaje entrante a WhatsApp con palabra clave **`Rapido`**.
- **Registro de horario:** anotar la **hora exacta CST** de publicación (~7:30–8:00 PM) y marcar cualquier diferencia frente a la ventana `6:30–7:00 PM` de Semana 8.
