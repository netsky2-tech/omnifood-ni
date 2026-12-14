# CREATIVE PRODUCTION BRIEF

> **Entregable obligatorio pre-render.** Pieza 3 de la semana 14–20 de diciembre de 2026 (Semana 8), alineada con `docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` y `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md`. Formato sin rostro (manos + dispositivos reales en mostrador + voz en off).

- **Piece ID / Slug:** `sabado19_mostrador_delivery`
- **Version:** `1.0` (2026-12-12)
- **Fecha objetivo de publicación:** **sábado 19 de diciembre de 2026 · 6:30–7:00 PM CST** *(Semana 1 de 2 de prueba controlada IG/FB simultánea con TikTok)*.
- **5-Axis Tuple & Upstream Links:** `D15` *(libre — Los pedidos de delivery se me cruzan)* · `G4` *(Escenario que se reconoce)* · `T1 (físico brillante S23 Ultra Android multi-ángulo) → T4 (verticales/departamentos) → T1 (cierre bucle)` · `CTA: Demo (WhatsApp +505 8194 8526)` · Estrategia 2026: `docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` · Plan semanal: `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md` · Método: `docs/nhilos/content/nhilos_content_system_v1.0.md` · Línea base: `docs/nhilos/content/registro_publicaciones.md` · Claims: `docs/nhilos/branding/claims/product_claim_audit_od02_v1.3.md`.
- **Registro de Firmas por Rol (`agent_roles_signoff`):**
  - `Marketing Strategist`: `SIGNED`
  - `Creative Strategist`: `SIGNED`
  - `Art Director`: `SIGNED`
  - `Creative Critic`: `PASS_TO_SHOOT` *(pre-render pendiente de recibir las 5 tomas grabadas para montaje y QA post-render)*

---

## 0. Estado de producción y Guía Práctica de Grabación (`LISTO PARA GRABAR`)

**Assets requeridos para pasar a montaje Remotion + audio:**
- **Carpeta destino en Windows:** `C:\Users\Octavio Morales\Pictures\nhilos\Clips\semana8\`
- **Locución (pendiente post-rodaje):** `edge-tts` (`es-NI-FedericoNeural`, fonética `Nilos POS`) + mezcla en `scripts/audio/` (`-14 LUFS / -1 dBTP / LRA <= 6`).
- **Logo oficial:** `apps/showcase_video/public/logo.png` *(existente)*.

### Setup previo obligatorio (5–10 min antes de presionar REC)

1. **Iluminación y superficie (NO NEGOCIABLE):** Grabar con **luz natural de ventana o lámpara blanca/cálida brillante sobre mesa o mostrador claro**. **Prohibido fondo oscuro** *(el diagnóstico S7-P1 demostró caída masiva en `0:02` por apertura oscura/estática)*.
2. **Props físicos (3–4 papelitos escritos a mano):**
   - *"WhatsApp · 2 capuccinos"*
   - *"Delivery · 1 latte + brownie"*
   - *"Mostrador · 1 americano"*
3. **Configuración de dispositivos (roles reales):**
   - **Samsung Galaxy S23 Ultra (Android — `pos_app`):** Ejecuta todo el flujo de **Cuentas en espera** (separar pedido de WhatsApp, cobrar mostrador aparte y retomar el pedido sin cruces). Tenant `Café Demo`, brillo `100%`, **No molestar** activo, **"Mostrar toques"** activado.
   - **iPad Pro 2018 3rd Gen (Cámara B cenital / Owner Dashboard web opcional):** Como **Cámara B cenital fija** para tener un segundo ángulo real en los cortes cada `2.5–3 s`, **u opcionalmente** en la toma final abierto en **Safari (`Owner Dashboard` web)** mostrando las ventas del día cuadradas *(nunca la app POS Android, porque `pos_app` corre solo en Android)*. Brillo `85–90%`, **No molestar** activo.
   - **iPhone 11 (Cámara A principal):** Formato vertical `9:16`, `1080p @ 60fps` (o `4K @ 30fps`), **HDR desactivado**, bloqueo AE/AF tocando la pantalla del S23 antes de grabar, lente limpio.

### Modo Dual de Rodaje (elegir según disponibilidad)

| Modo | Cuándo usarlo | Cómo ejecutarlo |
|---|---|---|
| **Plan A — Con tu amigo en cámara** *(Recomendado · ~15 min)* | Si llega tu amigo | Tu amigo sostiene el **iPhone 11 vertical con ambas manos** (codos pegados al cuerpo, movimientos lentos y firmes) para variar ángulo (`45°` frente, lateral opuesto y close-up) mientras vos operás papelitos + **S23 Ultra** con ambas manos libres. **Bonus opcional (sin rostros):** en Toma 1 o Toma 3, las manos de tu amigo pasan un billete simulando cliente en mostrador. |
| **Plan B — Solo con soporte/trípode** *(~20 min)* | Si grabás solo | Colocás el **iPhone 11 fijo a `45°`** sobre la mesa clara y usás el **iPad Pro como Cámara B cenital fija** encima para obtener dos ángulos reales del S23 Ultra en simultáneo (en Remotion alternamos plano `45°`, cenital y *punch-in* suave `1.0 → 1.15`). |

### Shot List exacta (grabar 5 tomas cortas en un solo bloque)

> **Regla de rodaje:** Grabar `5–8 s` por toma para tener margen limpio de entrada/salida, pero **ejecutar la acción principal en los primeros `2.5–3.0 s`** de cada clip.

| Archivo a guardar | Duración a grabar → Útil | Encuadre | Acción exacta frente a cámara |
|---|---|---|---|
| `toma1_papelitos_caos.MOV` | `5–6 s` → **`2.50 s`** | Plano `45°` brillante sobre mesa clara | **Mid-action open (`frame === 0`):** Los 3 papelitos de WhatsApp están sobre la mesa frente al **S23 Ultra** listo en `Café Demo`; apenas empieza la toma, tu mano entra firme barriendo/apartando los papelitos hacia un lado para revelar el S23 Ultra. |
| `toma2_s23_orden_espera.MOV` | `6–8 s` → **`3.00 s`** | Close-up `45°` sobre **S23 Ultra** | Mano toca 2–3 veces (`Mostrar toques ON`) para marcar un pedido de WhatsApp y guardarlo en **Cuentas en espera** sin cobrarlo todavía. |
| `toma3_s23_cobro_mostrador.MOV` | `6–8 s` → **`3.00 s`** | **Otro ángulo** sobre **S23 Ultra** *(cenital iPad Pro o lateral opuesto con iPhone 11)* | Mano cobra rápidamente una venta distinta de mostrador al cliente de enfrente en 2–3 toques, sin alterar la orden guardada en espera. |
| `toma4_s23_retoma_pedido.MOV` | `6–8 s` → **`3.00 s`** | Close-up frontal sobre **S23 Ultra** | Tocás **Cuentas en espera**, abrís el pedido exacto de WhatsApp (intacto con sus productos) y lo cobrás/despachás sin cruces. |
| `toma5_cierre_bucle.MOV` | `5–6 s` → **`2.50 s`** | Plano general `45°` sobre mesa clara | **S23 Ultra** ordenado (cero papelitos; opcionalmente junto al **iPad Pro** abierto en **Owner Dashboard web** con las ventas del día); mano se retira suavemente del cuadro para enlazar en bucle visual con `toma1`. |

**Limitaciones declaradas (no ocultar):**
1. **Sin rostro en cuadro:** Se compensa con apertura brillante *mid-action* en `frame === 0`, manos reales en movimiento y cortes estrictos cada `2.5–3.0 s`.
2. **Sin impresora térmica ni factura DGI:** `Café Demo` opera en Control Interno (Nota de Venta) y `#983` sigue abierto; prohibido mencionar ticket impreso en papel o factura fiscal DGI.
3. **Sin claim multi-terminal offline (`PC-OFF-05`):** No prometer sincronización entre dispositivos sin conexión; mostrar orden en espera / flujo organizado en mostrador y panel.

---

## 1. Estrategia — [Rol: Marketing Strategist]

- **Objetivo:** Generar conversaciones calificadas en WhatsApp (`+505 8194 8526`) con la palabra clave **`Demo`** en el sábado previo a Navidad, y elevar retención de Reels (`>= 38%` visto / `>= 10%` completado) rompiendo la caída en `0:02`. Publicación simultánea **6:30–7:00 PM CST** en TikTok, IG Reels y Facebook Reels (Semana 1 de 2 de prueba controlada de horario).
- **Público:** Dueños y encargados de cafeterías, comedores, pulperías y tiendas en Nicaragua (25–44 años — segmento que concentra `64–68%` de la audiencia validada del canal) que atienden mostrador y reciben pedidos por WhatsApp/delivery al mismo tiempo.
- **Insight:** En sábado pico de diciembre, los pedidos por WhatsApp anotados en papelitos se pierden o se cruzan con la fila del mostrador, generando retrasos, reclamos y ventas mal cobradas.
- **Problema (`D15`, libre):** *"Los pedidos de delivery se me cruzan con la fila del mostrador."*
- **Mensaje (una tesis):** Guardás cada pedido de WhatsApp en **Cuentas en espera** desde tu celular Android mientras seguís cobrando la fila del mostrador, y luego retomás el pedido exacto sin papelitos sueltos ni cruces.
- **Límite de claim:** Toda `DEMO` es personalizada y guiada con el catálogo del prospecto (cero cuentas gratuitas abiertas). No prometer impresión física (`#983`), ni app POS en iOS/iPadOS (`pos_app` es Android), ni sincronización multi-terminal offline (`PC-OFF-05`).

---

## 2. Concepto creativo — [Rol: Creative Strategist]

- **Concepto:** *Mostrador lleno + pedidos de WhatsApp sin que se crucen*.
- **Ángulo:** Contrastar el caos físico real de los papelitos de WhatsApp en sábado navideño con la calma de usar **Cuentas en espera** en el **S23 Ultra (Android)** para atender la fila del mostrador y retomar el pedido pendiente intacto, nombrando verticales y departamentos explícitos de Nicaragua.
- **Emoción:** Alivio operativo y control en hora pico. Sobriedad, cero hype.
- **Referencias visuales (`C:\Users\Octavio Morales\Pictures\nhilos\referencias`):**
  - `compentencia_local.mp4` *(verticales concretas + cobertura nacional en Nicaragua)*.
  - `Tu cajero hace 5 cosas para realizar una veta.mp4` *(ritmo de pasos físicos en mostrador con cortes rápidos y cero relleno)*.
- **Rotación verificada:** `D15` está `libre`; `T1` cumple separación de 2 piezas respecto al Dom 13/12 (`T1` Dom 13 → `T2` Mar 15 → `T4` Jue 17 → `T1` Sáb 19); `G4` no repite al `G2` del jueves 17/12.

---

## 3. Guion — [Rol: Creative Strategist]

### Alternativas de Hook (`[Verbal + Visual]`)

1. **Opción A (`G4` Escenario que se reconoce + *Mid-action open* + TikTok SEO — SELECCIONADA):**
   - *Visual (`0.00–2.50 s`):* Mesa clara bien iluminada; mano barre 3 papelitos de WhatsApp ya en movimiento en `frame === 0` revelando el **S23 Ultra** listo en caja.
   - *Verbal (VO `0–3 s` con keyword SEO):* *"Punto de venta en hora pico: fila en mostrador y pedidos por WhatsApp…"*
   - *Justificación:* Elimina la apertura oscura/estática que causó la caída en `0:02` (S7-P1), coloca `"punto de venta"` en el audio `0–3 s` para TikTok SEO y entra directo en el 30% del conflicto.
2. **Opción B (`G1` Pregunta directa):**
   - *Visual:* S23 Ultra solo en mano.
   - *Verbal:* *"¿Se te cruzan los pedidos de WhatsApp cuando tenés fila?"* (Descartada por repetir `G1` clásico y perder el impacto físico de los papelitos).
3. **Opción C (`G3` Aritmética):**
   - *Visual:* Texto cinético de órdenes perdidas.
   - *Verbal:* *"3 pedidos cruzados hoy..."* (Descartada porque ya usamos `G3 + T2` el Martes 15/12).

### Desarrollo, Clímax, Resolución y CTA

- **Desarrollo:** *Mid-action open* con papelitos (`0–2.5 s`) → guardar pedido en **Cuentas en espera** en S23 Ultra (`2.5–5.5 s`) → cambio de ángulo cobrando mostrador en S23 (`5.5–8.5 s`) → tarjeta `T4` de verticales y departamentos (`8.5–11.5 s`) → retomar y cobrar el pedido exacto de WhatsApp en S23 (`11.5–14.5 s`) → cierre bucle con CTA (`14.5–17.0 s`).
- **Clímax:** Abrir **Cuentas en espera** en el S23 Ultra y encontrar el pedido de WhatsApp intacto después de haber cobrado al cliente de la fila.
- **Resolución:** *"Mostrador y WhatsApp ordenados en el mismo celular."*
- **CTA único (`Eje 5`):** **`Demo`** al WhatsApp **`+505 8194 8526`** (visible `< 3 s` en chip inferior y al cierre).

### Tabla de Beats (`17.00 s` / `510 frames @ 30fps`)

| Beat | Ventana (`s` / `frames`) | Toma / Acción visual (`T#`) | Texto en pantalla (`360 px`) | Voz en off (fonética `Nilos POS`) |
|---|---|---|---|---|
| `beat_0_hook` | `0.00–2.50 s` (`0–75`) | `T1` **`toma1_papelitos_caos.MOV`:** Mesa clara iluminada; mano barre papelitos en `frame === 0` revelando **S23 Ultra**. Chip `< 3 s`: `WHATSAPP · DEMO · 8194 8526`. | *"Punto de venta · ¿Se te cruzan pedidos?"* | *"Punto de venta en hora pico: fila en mostrador y pedidos por WhatsApp…"* |
| `beat_1_espera` | `2.50–5.50 s` (`75–165`) | `T1` **`toma2_s23_orden_espera.MOV`:** Close-up S23 Ultra guardando el pedido en **Cuentas en espera**. Etiqueta `"Pantalla real · negocio de ejemplo"`. | *"1. Guardás el pedido en espera"* | *"...dejás cada pedido de WhatsApp guardado en cuentas en espera..."* |
| `beat_2_cobro` | `5.50–8.50 s` (`165–255`) | `T1` **`toma3_s23_cobro_mostrador.MOV`:** Otro ángulo (cenital o lateral) sobre S23 Ultra cobrando al cliente de la fila sin tocar la orden pendiente. | *"2. Cobrás la fila sin frenarte"* | *"...seguís cobrando tu mostrador sin perder el ritmo..."* |
| `beat_3_verticales` | `8.50–11.50 s` (`255–345`) | `T4` Tarjeta limpia `#FFFFFF` sobre `#003757` con lista escaneable a `360 px`. | *"Cafeterías · Comedores · Pulperías · Tiendas"* / *"Managua · León · Matagalpa · Estelí"* | *"Para cafeterías, comedores, pulperías y tiendas en toda Nicaragua..."* |
| `beat_4_retoma` | `11.50–14.50 s` (`345–435`) | `T1` **`toma4_s23_retoma_pedido.MOV`:** Close-up S23 Ultra abriendo **Cuentas en espera** y cerrando el pedido exacto de WhatsApp sin cruces. | *"3. Retomás el pedido sin cruces"* | *"...y retomás el pedido exacto sin papelitos sueltos ni cruces."* |
| `beat_5_cta_loop` | `14.50–17.00 s` (`435–510`) | `T1` **`toma5_cierre_bucle.MOV`** + overlay `Nilos POS` (`logo.png`) + botón `#00BF81`. | *"Escribí **Demo** al **8194 8526**"* / *"Demo personalizada con tu catálogo"* | *"Escribí Demo al 8194 8526 para tu demo guiada de Nilos POS y evitá este caos en →"* |

### Copy verbatim para publicación (TikTok / IG / FB)

> Punto de venta en hora pico de Navidad: tenés clientes esperando en mostrador y al mismo tiempo te entran pedidos por WhatsApp o delivery.
>
> Si anotás en papelitos sueltos, terminás entregando tarde o cruzando órdenes. Con NHILOS dejás cada pedido de WhatsApp en Cuentas en espera desde tu celular Android mientras seguís cobrando la fila del mostrador y lo retomás intacto al despachar. Compartilo con quien atiende tu mostrador este fin de semana.
>
> Para cafeterías, comedores, pulperías y tiendas en Managua, León, Matagalpa, Estelí o cualquier departamento de Nicaragua.
>
> 📩 Escribinos **Demo** al WhatsApp **+505 8194 8526** y coordinamos una demostración personalizada con tu catálogo real.
>
> #puntodeventa #negociosnicaragua #deliverynicaragua #cafeteriasnicaragua #nhilosapp

---

## 4. Dirección de arte — [Rol: Art Director]

- **Paleta:** `#003757` (autoridad/tarjetas), `#00BF81` (acción/CTA), `#F59E0B` (acento de atención), `#FFFFFF` / `#F8FAFC` (texto y mesa clara).
- **Tipografía y zonas seguras:** `Inter` / `Poppins` bold `54–60 px` sobre `1080×1920`, `top >= 150 px`, `bottom >= 320 px`, `right >= 120 px`, `left >= 64 px`.
- **Subtítulos quemados (`>= 4.5:1` WCAG AA):** Obligatorios durante los `17.00 s` con contorno oscuro grueso o pill semitransparente `#003757` al 85% fuera de zonas seguras (sin tapar el chip inferior `Demo`).
- **Ritmo y bucle:** Cortes estrictos cada `2.50–3.00 s` (`75–90` frames a `30 fps`, cero tomas estáticas > 3.5 s). La frase final y el retiro de mano de `beat_5` enlazan en bucle con el movimiento inicial de `beat_0`.
- **Audio:** Cama rítmica CC0 ligera a `-14 dB` bajo voz + *whoosh* corto al barrer papelitos + *click* suave en toques S23, mezcla final `-14 LUFS / -1 dBTP / LRA <= 6`.

---

## 5. Especificaciones técnicas — [Rol: Art Director]

- **Motor:** `Remotion` (`Sabado19MostradorDeliveryReel` en `apps/showcase_video`) + pre-procesado `ffmpeg` de las 5 tomas de iPhone 11 + mezcla en `scripts/audio`.
- **Formato de exportación nativa limpia:** `1080×1920` (`9:16`), `30 fps`, `H.264` `yuv420p` + AAC `48 kHz`, **cero marcas de agua** para distribución nativa simultánea en TikTok, IG Reels y Facebook Reels.
- **Timing (`<Series.Sequence>`):** `75 + 90 + 90 + 90 + 90 + 75 = 510 frames` (`17.00 s`).

---

## 6. Validación — [Rol: Creative Critic]

- **Coherencia de marca:** `PASS` — sobrio, sin rostro, sin promesas de acceso gratuito, sin mencionar impresora ni factura DGI.
- **Hook `0:00–0:02` (anti-caída S7-P1):** `PASS` — mesa clara iluminada + acción física de mano barriendo papelitos desde `frame === 0` + keyword SEO en audio `0–3 s`.
- **Retención:** `PASS` — duración contenida en `17.00 s` con cortes de `2.5–3.0 s` y bucle final-inicio.
- **Hipótesis FASE 06 a medir:**
  - Tiempo promedio TikTok `>= 6,5 s` (`>= 38%` visto sobre `17,0 s`, superando el `4,16 s` de S7-P1).
  - Completado `>= 10%`.
  - Guardados/compartidos `>= 6/1k` y al menos `1` conversación entrante en WhatsApp con palabra clave `Demo`.
