# CREATIVE PRODUCTION BRIEF

> **Entregable obligatorio pre-render.** Pieza 1 de la semana 14–20 de diciembre de 2026 (Semana 8), alineada con `docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` y `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md`. Formato 100% digital (`T2` cinético + `T5` breve real de `Owner Dashboard` + subtítulos quemados WCAG AA).

- **Piece ID / Slug:** `martes15_margen_diciembre`
- **Version:** `1.0` (2026-12-14)
- **Fecha objetivo de publicación:** **martes 15 de diciembre de 2026 · 6:30–7:00 PM CST** *(Semana 1 de 2 de prueba controlada IG/FB simultánea con TikTok)*.
- **5-Axis Tuple & Upstream Links:** `D7` *(No sé si gané o perdí — nuevo par con `T2`)* · `G3` *(Aritmética concreta)* · `T2 (cinético reverse storytelling) → T5 breve (Owner Dashboard) → Cierre bucle` · `CTA: Margen (WhatsApp +505 8194 8526)` · Estrategia 2026: `docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` · Plan semanal: `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md` · Método: `docs/nhilos/content/nhilos_content_system_v1.0.md` · Claims: `docs/nhilos/branding/claims/product_claim_audit_od02_v1.3.md`.
- **Registro de Firmas por Rol (`agent_roles_signoff`):**
  - `Marketing Strategist`: `SIGNED`
  - `Creative Strategist`: `SIGNED`
  - `Art Director`: `SIGNED`
  - `Creative Critic`: `PASS_TO_PRODUCTION`

---

## 0. Estado de producción (`POST-RENDER QA PASSED`)

**Entregable final renderizado y verificado (`1080×1920`, `30 fps`, `17,57 s` / `527 frames`, `-13.9 LUFS / -1.3 dBFS / LRA 2.8 LU`, `delivery.pass: true`, QA visual a `360 px` aprobado):**
- **Video final (repo):** `apps/showcase_video/out/martes15_margen_diciembre_final.mp4`
- **Video final (Windows):** `C:\Users\Octavio Morales\Pictures\nhilos\Clips\semana8\nhilos_pos_martes15_margen_diciembre_final.mp4`
- **Audio VO:** `apps/showcase_video/public/audio/martes15_vo.mp3` (`edge-tts`, `es-NI-FedericoNeural`, fonética `Nilos POS`) + mezcla en `scripts/audio/specs/martes15_margen_diciembre.json`.
- **Video UI real (`T5` breve):** `apps/showcase_video/public/video/martes08/beat2_ipad_panel.mp4` (`startFrom={75}`, recorte limpio sin barra `nip.io`, muteado, con etiqueta `"Pantalla real · negocio de ejemplo"`).
- **Logo oficial:** `apps/showcase_video/public/logo.png` *(existente)*.

---

## 1. Estrategia — [Rol: Marketing Strategist]

- **Objetivo:** Generar conversaciones en WhatsApp (`+505 8194 8526`) con palabra clave **`Margen`** y superar el techo de retención de Reels (`>= 38%` visto / `>= 10%` completado) atacando la caída en `0:02`. Publicación simultánea **6:30–7:00 PM CST** en TikTok, IG Reels y Facebook Reels.
- **Público:** Dueños de cafeterías, pulperías, tiendas de ropa y ferreterías en Nicaragua (25–44 años) en plena quincena de diciembre.
- **Insight:** En diciembre entra bastante efectivo en caja, pero entre vueltos mal dados en dólares, anulaciones sin motivo y salidas de inventario sin registro, el dueño no sabe cuánto quedó libre.
- **Problema (`D7`):** *"Vendí bastante en diciembre, pero no sé si realmente gané o cuánto se fugó."*
- **Mensaje (una tesis):** Si no controlás anulaciones, vueltos y salidas de inventario, podés perder miles de córdobas en una semana aunque la caja se vea llena.
- **Límite de claim:** Toda `DEMO` es personalizada y guiada con los productos del prospecto (cero cuentas gratuitas abiertas). Sin mención de impresora térmica (`#983`), sin precios públicos fijos y sin claims de factura electrónica DGI.

---

## 2. Concepto creativo — [Rol: Creative Strategist]

- **Concepto:** *Vendiste récord en diciembre… ¿y cuánto te quedó libre?*
- **Ángulo:** *Reverse storytelling* desde `frame === 0` (la resta `C$45.000 → −C$3.650 fugados` ya está ocurriendo en el cuadro 0), desglosada en 3 golpes rápidos de `~2 s` cada uno antes de mostrar la prueba breve en `Owner Dashboard`.
- **Emoción:** Lucidez financiera y urgencia serena antes del cierre navideño.
- **Rotación verificada:** `D7 × T2` no existe en la matriz (`D7` solo se usó con `T5`); `T2` cumple separación de 2 piezas respecto a `T4` (Vie 11) y `T1` (Dom 13); `G3` no repite al `G1` previo.

---

## 3. Guion — [Rol: Creative Strategist]

### Alternativas de Hook (`[Verbal + Visual]`)

1. **Opción A (`G3` Aritmética + *Reverse storytelling* + TikTok SEO — SELECCIONADA):**
   - *Visual (`frame === 0`):* Sin *fade-in*; cifra gigante `C$45.000` ya restando `− C$3.650` sobre fondo `#00253B` de alto contraste + badge `"CONTROL DE CAJA"`.
   - *Verbal (VO `0–3 s` con keyword SEO):* *"Control de caja en diciembre: vendiste cuarenta y cinco mil córdobas… pero ¿cuánto te quedó libre?"*
   - *Justificación:* Rompe la caída de `0:02` (S7-P1) con movimiento y conflicto numérico desde el cuadro 0, e indexa `"control de caja"` en audio, cuadro 0 y copy.
2. **Opción B (`G1` Pregunta):** *"¿Sabés cuánto ganaste esta quincena?"* (Descartada por carecer de cifra concreta de impacto).
3. **Opción C (`G2` Contraintuitiva):** *"Vender más no es ganar más."* (Descartada por sonar genérica frente a `G3`).

### Tabla de Beats (`<= 17.5 s` @ `30fps`, sincronizada a VO real)

- `beat_0_hook` (`T2`): Resta en vivo `C$45.000 → − C$3.650` + chip temprano `WHATSAPP · MARGEN · 8194 8526`.
- `beat_1_fuga1` (`T2`, ~2 s): `− C$1.200` en anulaciones sin motivo.
- `beat_2_fuga2` (`T2`, ~2 s): `− C$650` en vueltos mal dados en dólares.
- `beat_3_fuga3` (`T2`, ~2.5 s): `− C$1.800` en mercadería sin registro → total `− C$3.650 / semana`.
- `beat_4_prueba` (`T5` breve, ~3.5 s): `Owner Dashboard` real (`"Pantalla real · negocio de ejemplo"`) con ventas, cierres e inventario al instante.
- `beat_5_cta_loop` (Cierre bucle, ~3 s): `NHILOS POS` (`logo.png`) + botón `#00BF81` `Escribí Margen al 8194 8526` + transición de cierre enlazada al cuadro 0.

### Copy verbatim para publicación (TikTok / IG / FB)

> Control de caja en diciembre: la caja se mueve rápido, pero vender bastante no significa que te quedó utilidad limpia.
>
> Entre vueltos mal calculados, anulaciones sin registro y salidas de inventario que no se anotan, podés perder miles de córdobas en una sola semana sin notarlo. Pasáselo a tu socio o encargado antes del cierre de quincena.
>
> 📩 Escribinos **Margen** al WhatsApp **+505 8194 8526** y coordinamos una demostración personalizada con los productos y precios reales de tu negocio.
>
> #controldecaja #puntodeventa #negociosnicaragua #emprendedoresnicaragua #nhilosapp

---

## 4. Dirección de arte — [Rol: Art Director]

- **Paleta:** `#00253B` / `#003757` (fondo autoridad), `#00BF81` (acción/CTA), `#F59E0B` (alerta), `#EF4444` (fuga en rojo legible), `#FFFFFF` / `#C7D7E2` (texto).
- **Tipografía y zonas seguras:** `Inter` bold `tabular-nums`, `top >= 150 px`, `bottom >= 320 px`, `right >= 120 px`, `left >= 64 px`.
- **Subtítulos quemados (`>= 4.5:1` WCAG AA):** `KineticCaptionBar` a `bottomPx={330}` con pill `#001523` al 90%, palabra activa `#00BF81`, legibilidad verificada a `360 px`.
- **Ritmo y bucle:** `frame === 0` sin *fade-in*; cortes cada `2.0–3.5 s`; bucle final-inicio; mezcla final `-14 LUFS / -1 dBTP / LRA <= 6`.

---

## 5. Especificaciones técnicas — [Rol: Art Director]

- **Motor:** `Remotion` (`Martes15MargenDiciembreReel` en `apps/showcase_video`) + mezcla `scripts/audio/mixer.py`.
- **Formato:** `1080×1920` (`9:16`), `30 fps`, H.264 `yuv420p`, AAC `48 kHz`, cero marcas de agua.

---

## 6. Validación — [Rol: Creative Critic]

- **Coherencia / Hook / Retención / Claims:** `PASS_TO_PRODUCTION` — abre en acción numérica en `frame === 0`, cada beat cambia de estímulo cada `2–3.5 s`, subtítulos quemados WCAG AA y sin promesas fuera de `OD-02`.
- **Hipótesis FASE 06 a medir:**
  - Tiempo promedio TikTok `>= 6,5 s` (`>= 38%` visto sobre `~16–17 s`, rompiendo el `4,16 s` de S7-P1).
  - Completado `>= 10%` y guardados/compartidos `>= 6/1k`.
  - Al menos `1` conversación entrante en WhatsApp con palabra clave `Margen`.
