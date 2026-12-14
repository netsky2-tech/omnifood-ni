# Plan de contenido · 14 al 20 de diciembre de 2026 (Semana 8)

Tres piezas, cadencia Martes · Jueves · Sábado. Esta semana cierra el 100% de los dolores `libre` pendientes (`D10` y `D15`), requiere **un solo bloque corto de rodaje físico (25 minutos)** para la pieza del sábado y marca el arranque de la **Semana 1 de 2 de la prueba controlada de horario en Instagram y Facebook (`6:30–7:00 PM CST`)**.

---

## 1. Lectura preliminar de Semana 7 e Hipótesis de Semana 8

- **Datos verificados al 12/12/2026 (corte de detalle TikTok Studio):**
  - **Pieza 1 (Mié 09/12, Reel `00:23` · *Panel*):** `426` vistas (`479` espectadores) · `4,16 s` promedio (`18,1%` visto) · `2,9%` completado · `2` guardados (`4,7/1k`) · `14` me gusta · `0` comentarios · `0` compartidos · `+1` seguidor · **`98,3%` Nicaragua** · **`64%` edad 25–44** · `96,3%` For You. **Diagnóstico crítico:** *"Most viewers stopped watching at 0:02"* — apertura oscura y estática (dos pantallas pequeñas sobre fondo negro sin movimiento en `0:00–0:02`) + duración larga (`23 s`).
  - **Pieza 2 (Vie 11/12, Carrusel 4 láminas · *Contador*, ~17 h):** `336` vistas · `6,73 s` promedio · **`15,0%` completado** (cumple objetivo `>= 15%`) · `2` guardados (`5,95/1k`) · `7` me gusta · `0` comentarios · `0` compartidos · `+1` seguidor · **`98,5%` Nicaragua** · **`68%` edad 25–44** · `98,7%` For You. Su curva horaria muestra el pico real entre las horas `10–14` (7:30–11:30 AM del día siguiente).
  - **Exportación TikTok Studio `Overview.xlsx` (06/12 al 11/12):** `1.050` vistas de video · `5` visitas al perfil · `22` me gusta · `0` comentarios · **`2` compartidos** (pico del 10/12 con `594` vistas, `3` visitas al perfil y `13` likes tras Pieza 1).
- **Lo que queda pendiente para cerrar el lunes 14/12:**
  - La **Pieza 3** (*Cómo pasar del cuaderno a un POS en una tarde*) se publica mañana **domingo 13/12**.
  - El cierre a 48–72 h de la **Pieza 2** (carrusel del 11/12) y las métricas de **Meta Graph API (IG/FB)** antes de emitir los briefs finales.
- **Hipótesis S8 (foco de retención + experimento de horario):**
  1. **La segmentación ya está resuelta (`~98,4%` Nicaragua, `64–68%` de 25–44 años, `+2` seguidores):** el problema no es alcance ni temática, sino el **corte en `0:02`** por aperturas oscuras/estáticas y Reels de `23 s`. En Semana 8 atacamos esa caída con **tope estricto de `15–18 s`** en ambos Reels, **movimiento e iluminación de alto contraste desde el fotograma `0:00`**, y **carrusel de alta utilidad** para llevar guardados de `~6/1k` hacia `>= 15/1k` mientras cerramos los dos dolores `libre` (`D10` y `D15`).
  2. **Prueba controlada de horario IG/FB (Semana 1 de 2):** Publicar exactamente en la ventana **6:30–7:00 PM CST** de forma simultánea en TikTok, Instagram y Facebook, registrando la hora exacta en cada fila de [registro_publicaciones.md](./registro_publicaciones.md) para validar si el bloque nocturno supera en ≥20% el alcance promedio de IG (`13,7`).

---

## 2. Reglas operativas y arquitectura de producción (Semana 8)

> Todas las piezas de esta semana aplican conjuntamente este plan y los lineamientos de [estrategia_integral_marketing_digital_2026_v1.0.md](./estrategia_integral_marketing_digital_2026_v1.0.md).

- **Ventana única de publicación:** **6:30 PM – 7:00 PM CST** simultáneamente en **TikTok, Instagram y Facebook** (campo `hora` obligatorio en el registro semanal).
- **Tope de duración en Reels (`15–18 s` máx.):** Ningún Reel de Semana 8 supera los `18 s` (bajando desde `23 s` para elevar `% visto` y `% completado`).
- **Regla anti-caída `0:00–0:02`:** Prohibido abrir con fondo oscuro, saludos o dispositivos quietos (`frame === 0` sin *fade-in*). En `T2` (Martes 15), cifra grande en movimiento inmediato en `0:00`; en `T1` (Sábado 19), **luz brillante sobre mesa clara** y mano ya en acción en el fotograma `0:00`, con cambio de estímulo cada `3–4 s` (`90–120` cuadros a `30 fps`) y bucle final-inicio.
- **TikTok SEO (`0–3 s`):** Incluir la palabra clave objetivo en el audio (`0–3 s`), en el texto del cuadro `0` y al inicio de la descripción, usando `3–5` hashtags específicos (primera frase del caption sin hashtags en IG).
- **Subtítulos, contraste y exportación nativa:** Subtítulos quemados con contraste `>= 4.5:1` (WCAG AA) fuera de zonas seguras (tercio inferior y esquina superior derecha); exportación limpia `1080×1920`, `30 fps`, `H.264` vía FFmpeg sin marcas de agua.
- **Estándar de carrusel (Jue 17/12):** `4:5` (`1080×1350 px`), titulares `48–64 px`, cuerpo `28–36 px`, `10–20` palabras máx. por lámina, contraste `>= 4.5:1` y capa oscura `40–60%` sobre fotografía.
- **Regla de transparencia en UI:** Toda captura o pantalla de ejemplo mostrada debe incluir la etiqueta visible `"pantalla real · negocio de ejemplo"` sin exponer nombres de clientes ni dispositivos reales.
- **Exclusiones activas:**
  - **Sin impresión de ticket físico en papel** hasta cerrar `#983` (adaptador ESC/POS genérico). No prometer impresión física en pantalla ni en copy.
  - **Sin precios públicos fijos** en pantalla ni en copy salvo confirmación explícita.

| Dispositivo | Rol en Semana 8 | Configuración obligatoria antes de grabar (Sáb 19/12) |
|---|---|---|
| **iPhone 11** | **Cámara A (principal)** — planos a 45° en mano controlada sobre mostrador | `1080p @ 60fps` (o `4K @ 30fps`), **HDR desactivado**, bloqueo AE/AF sobre la pantalla del S23/iPad, lente limpio. |
| **iPad Pro 2018 (3rd Gen)** | **Cámara B cenital fija** (segundo ángulo en Sáb 19) u **Owner Dashboard web en Safari** (solo en toma de cierre) | Brillo 85–90%, **No molestar** activo; `pos_app` es solo Android (no corre en iPadOS). |
| **Samsung Galaxy S23 Ultra** | **Caja POS Android (`pos_app`)** operando cobro rápido y **Cuentas en espera** | Brillo 100%, **No molestar** activo, **"Mostrar toques"** activado, tenant `Café Demo`. |

---

## 3. Las tres piezas · Semana 8 (Auditoría de 5 Ejes y Rotación)

Referencia de rotación contra el cierre de Semana 7:
- **Viernes 11/12** usó `(D5, G7, T4)`.
- **Domingo 13/12** usará `(D11, G1, T1)`.

| Fecha (6:30–7:00 PM CST) | Pieza | Pilar | 5 Ejes (`D# · G# · T#`) | Palabra clave (WhatsApp) | Producción |
|---|---|---|---|---|---|
| **Martes 15/12** | "Vendiste récord en diciembre… ¿y cuánto te quedó libre?" | Decisión de Compra, Rentabilidad y Escala | `D7` *(nuevo par con `T2`)* · `G3` · `T2` (cinético con cifras) | `Margen` | 100% Remotion (sin rodaje) |
| **Jueves 17/12** | "4 preguntas que debés hacerle a cualquier POS antes de pagar" | Decisión de Compra, Rentabilidad y Escala | `D10` (**libre**) · `G2` · `T4` (carrusel 6 láminas, 10–20 palabras/lámina) | `Guia` | Diseño + 1 captura limpia + Story IG |
| **Sábado 19/12** | "Mostrador lleno + pedidos de WhatsApp sin que se crucen" | Continuidad sin Internet y Velocidad | `D15` (**libre**) · `G4` · `T1` (multi-dispositivo S23 + iPad + iPhone 11) | `Demo` | 1 bloque físico (25 min) |

*Cumplimiento de rotación:*
- **Cero pares `(D#, T#)` repetidos:** `D7 × T2` no existe en la matriz (`D7` solo se usó con `T5`), `D10` es `libre` y `D15` es `libre`.
- **Separación de 2 piezas en tratamientos (`T#`):** `T4` (Vie 11) → `T1` (Dom 13) → **`T2` (Mar 15)** → **`T4` (Jue 17)** → **`T1` (Sáb 19)**.
- **Cero repetición consecutiva de ganchos (`G#`):** `G7` (Vie 11) → `G1` (Dom 13) → **`G3` (Mar 15)** → **`G2` (Jue 17)** → **`G4` (Sáb 19)**.

---

### Pieza 1 · Martes 15/12 · Reel 15–17 s · "Vendiste récord en diciembre… ¿y cuánto te quedó libre?"

Ataca la resaca de la quincena de diciembre: mucho flujo de efectivo en caja, poca certeza de cuánto quedó realmente neto tras mermas, anulaciones sin control y vueltos mal dados.

- **5 Ejes:** `D7` (*No sé si gané o perdí*, nuevo par con `T2`) · `G3` (Aritmética concreta) · `T2` (Tipografía cinética con cifras en primer plano + cierre breve de prueba en `Owner Dashboard` etiquetado `"pantalla real · negocio de ejemplo"`) · `CTA`: `Margen`.
- **Estructura (16 s · cortes cada `2–3.5 s` + bucle matemático):**
  - `0–2.5 s`: **Reverse storytelling en `frame === 0` (sin *fade-in*) + TikTok SEO + CTA temprano (`R9`):** El cuadro `0` arranca ya ejecutando la resta (`C$45.000 → − C$3.650 fugados`). Audio `0–3 s` con palabra clave: *"Control de caja en diciembre: vendiste C$45.000… pero ¿cuánto te quedó libre?"* Texto `< 3 s`: *"Control de caja · Escribí **Margen** al 8194 8526"*.
  - `2.5–4.5 s`: **Golpe 1 (`T2`, `2 s`):** `− C$1.200` en anulaciones sin motivo (con cambio de escala y pulso de audio).
  - `4.5–6.5 s`: **Golpe 2 (`T2`, `2 s`):** `− C$650` en vueltos mal dados en dólares (cambio de ángulo/color).
  - `6.5–8.5 s`: **Golpe 3 (`T2`, `2 s`):** `− C$1.800` en mercadería sin registro → total: **`C$3.650 fugados en una semana`**.
  - `8.5–12.5 s`: **Mecanismo y prueba (`T5` breve, `4 s`):** Corte limpio a `Owner Dashboard` (`"pantalla real · negocio de ejemplo"`) mostrando ventas netas vs. cierres de caja cuadrados al instante.
  - `12.5–16 s`: **Cierre + bucle a `frame === 0`:** *"Escribí **Margen** al **8194 8526** para tu demo personalizada — y controlá estos → [enlace visual/verbal a `C$45.000`]"*.
  - *Subtítulos quemados (`>= 4.5:1` WCAG AA) fuera del tercio inferior y esquina superior derecha durante los `16 s`.*

**Copy sugerido (TikTok / IG / FB):**

> Control de caja en diciembre: la caja se mueve rápido, pero vender bastante no significa que te quedó utilidad limpia.
>
> Entre vueltos mal calculados, anulaciones sin registro y salidas de inventario que no se anotan, podés perder miles de córdobas en una sola semana sin notarlo. Pasáselo a tu socio o encargado antes del cierre de quincena.
>
> 📩 Escribinos **Margen** al WhatsApp **+505 8194 8526** y coordinamos una demostración personalizada con los productos y precios reales de tu negocio.
>
> #controldecaja #puntodeventa #negociosnicaragua #emprendedoresnicaragua #nhilosapp

---

### Pieza 2 · Jueves 17/12 · Carrusel 6 láminas · "4 preguntas que debés hacerle a cualquier POS antes de pagar"

Capitaliza el formato carrusel que ya cumplió el objetivo de `15%` completado (`21,75%` en S6 y `15,0%` en S7) atacando el dolor `libre` **`D10`** (*"Si algo falla, ¿quién me responde?"*) sin nombrar competidores ni publicar precios fijos. Se pasa a **6 láminas respirables (`10–20` palabras máx./lámina)** para maximizar lectura, guardados (`>= 15/1k`) y envíos por DM.

- **5 Ejes:** `D10` (**libre**) · `G2` (Afirmación contraintuitiva) · `T4` (Carrusel `4:5` en IG/FB `1080×1350 px` + `9:16` Modo Foto en TikTok; titulares `48–64 px`, cuerpo `28–36 px`, contraste `>= 4.5:1` WCAG AA, capa oscura `40–60%` sobre foto) · `CTA`: `Guia`.
- **Estructura (6 láminas · `10–20` palabras máx. c/u):**
  - **Lámina 1 (Gancho contraintuitivo):** *"Un POS barato sale carísimo un 23 de diciembre. 4 preguntas antes de pagar."*
  - **Lámina 2 (Pregunta 1 — Offline real):** *"1. ¿Sigue cobrando si se va el internet a mediodía? Si depende de la nube, te frena la fila."*
  - **Lámina 3 (Pregunta 2 — Soporte local):** *"2. ¿Quién te responde un sábado en hora pico? Soporte real en Nicaragua, no un ticket para el lunes."*
  - **Lámina 4 (Pregunta 3 — Orden fiscal):** *"3. ¿Entrega reportes ordenados para tu contador? Folios correlativos y cierres listos para validar según DT 09-2007."*
  - **Lámina 5 (Pregunta 4 — Propiedad de datos):** *"4. ¿Podés exportar ventas e inventario en Excel/PDF? Tu información es tuya, no rehén del sistema."*
  - **Lámina 6 (Cierre guardable + CTA único):** *"Guardá esta lista antes de decidir. Escribí **Guia** al **+505 8194 8526** y te enviamos la guía + demo personalizada."*
- **Acción complementaria en IG Stories (jueves noche):** Compartir la Lámina 1 en Historias con sticker de encuesta (*"¿Tu sistema actual cobra sin internet? Sí / No"*) para activar respuestas y conversaciones por DM.

**Copy sugerido (TikTok / IG / FB):**

> Antes de contratar un punto de venta en Nicaragua, revisá si pasa estas 4 pruebas reales de operación.
>
> Comprar solo por el precio más bajo sale caro cuando se cae el internet en hora pico o nadie te contesta un sábado. Mandáselo a tu socio o contador antes de pagar cualquier sistema (validando siempre criterios tributarios con tu contador).
>
> 📩 Escribinos **Guia** al WhatsApp **+505 8194 8526** para recibir la lista completa de evaluación y coordinar una demostración personalizada.
>
> #posnicaragua #puntodeventa #negociosnicaragua #dginicaragua #nhilosapp

---

### Pieza 3 · Sábado 19/12 · Reel 15–18 s · "Mostrador lleno + pedidos de WhatsApp sin que se crucen"

Ataca el último dolor `libre` de la matriz (**`D15`**) justo en el sábado de mayor movimiento previo a Navidad, usando **mid-action open en `frame === 0`** (arranque en pleno caos sobre mesa clara iluminada), cortes estrictos de **`2.5–3.5 s`** y exportación nativa limpia (`1080×1920`, `30 fps`, `H.264`) para TikTok, IG Reels y Facebook Reels.

- **5 Ejes:** `D15` (**libre**: *"Los pedidos de delivery se me cruzan"*) · `G4` (Escenario que se reconoce) · `T1` (Material real físico multi-ángulo sobre **S23 Ultra Android** usando **Cuentas en espera**, filmado con **iPhone 11** + **iPad Pro** como Cámara B cenital opcional en cortes cada `2.5–3.5 s`) · `CTA`: `Demo`.
- **Estructura (17 s · tomas `<= 3.5 s` + bucle):**
  - `0–2.5 s`: **Mid-action open en `frame === 0` (`2.5 s`) + TikTok SEO + CTA temprano (`R9`):** **iPhone 11** plano 45° sobre **mesa clara bien iluminada**; mano en primer plano apartando 3 papelitos de pedidos de WhatsApp ya en movimiento en el cuadro `0` revelando el **S23 Ultra**. Audio `0–3 s`: *"Punto de venta en hora pico: fila en mostrador y pedidos por WhatsApp…"* Texto `< 3 s`: *"¿Se te cruzan pedidos? Escribí **Demo** al 8194 8526"*.
  - `2.5–5.5 s`: **Toma 2 (`3 s`):** Close-up **iPhone 11** a 2–3 toques en **S23 Ultra** guardando el pedido en **Cuentas en espera** (`"pantalla real · negocio de ejemplo"`).
  - `5.5–8.5 s`: **Toma 3 (`3 s`):** Cambio de ángulo (cenital o lateral) sobre **S23 Ultra** cobrando rápido al cliente de la fila sin tocar el pedido pendiente.
  - `8.5–11.5 s`: **Toma 4 (`3 s`):** Tarjeta `T4` legible a `360 px`: *"Cafeterías · Comedores · Pulperías · Tiendas — Managua, León, Matagalpa, Estelí y todo el país"*.
  - `11.5–14.5 s`: **Toma 5 (`3 s`):** Close-up en **S23 Ultra** abriendo **Cuentas en espera** y retomando intacto el pedido de WhatsApp sin cruces.
  - `14.5–17 s`: **Cierre + bucle (`2.5 s`):** Plano general ordenado + CTA final: *"Mirá cómo funciona con tu catálogo → **Demo** al **8194 8526**"*, enlazando visualmente al movimiento inicial de `frame === 0`.
  - *Subtítulos quemados (`>= 4.5:1` WCAG AA) fuera de zonas seguras durante los `17 s`.*

**Copy sugerido (TikTok / IG / FB):**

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

## 4. Checklist de producción (1 bloque corto de 25 min)

1. **Pieza 1 · Martes 15/12 (`T2` digital, sin rodaje):** Renderizar en Remotion y exportar con FFmpeg (`1080×1920`, `30 fps`, `H.264`, sin marcas de agua) con **tope `<= 17 s`**, verificar resta animada en `frame === 0` sin *fade-in*, cortes cada `2–3.5 s`, subtítulos quemados `>= 4.5:1` fuera de zonas seguras, bucle final-inicio, legibilidad a `360 px` y etiqueta `"pantalla real · negocio de ejemplo"`.
2. **Pieza 2 · Jueves 17/12 (`T4` carrusel de 6 láminas, sin rodaje):** Diseñar las **6 láminas** en `1080×1350` (`4:5` para IG/FB) y adaptar a `1080×1920` (`9:16` para TikTok Modo Foto), cumpliendo `10–20` palabras máx./lámina, titulares `48–64 px`, cuerpo `28–36 px`, contraste `>= 4.5:1` y margen seguro de `120 px`. Programar Story en IG el jueves noche con encuesta interactiva.
3. **Pieza 3 · Sábado 19/12 (`T1` físico, 25 min totales, tope `<= 18 s`):**
   - **Preparación (10 min):** Grabar con **luz de día o lámpara brillante sobre superficie clara (nunca fondo oscuro)**. Activar `Café Demo` en **S23 Ultra** (brillo 100%, No molestar ON, Mostrar toques ON). Si usás el **iPad Pro**, colocarlo como **Cámara B cenital** (o en Safari `Owner Dashboard` solo para la toma de cierre). Limpiar lentes del **iPhone 11**, apagar HDR y bloquear AE/AF.
   - **Rodaje (15 min):** Grabar las 5 tomas cortas (`2.5–3.0 s` útiles c/u) sobre **S23 Ultra**: (1) *mid-action open* barriendo papelitos de WhatsApp, (2) guardar pedido en **Cuentas en espera**, (3) otro ángulo cobrando fila del mostrador, (4) retomar pedido exacto de **Cuentas en espera**, (5) plano general de cierre para bucle. Exportar variante limpia `1080×1920 30 fps H.264` con subtítulos quemados `>= 4.5:1` para TikTok, IG Reels y Facebook Reels.

---

## 5. Seguimiento semanal (Prueba controlada IG/FB · Semana 1 de 2)

> Todas las piezas de esta semana se publican en la ventana **6:30–7:00 PM CST** de forma simultánea en TikTok, IG y FB. El campo **Hora exacta CST** es obligatorio para validar el experimento.
> **Regla de escala (pauta pagada):** Evaluar impulso con pauta únicamente sobre piezas que validen primero en orgánico retención (`>= 35%` visto o `>= 15%` completado) y señales de valor (`guardados`/`compartidos`).

| Fecha | Hora exacta CST (obligatoria) | Pieza | Red | DMs / WhatsApp | Demos agendadas |
|---|---|---|---|---|---|
| Martes 15/12 | `pendiente` | Margen real en diciembre (`Margen`) | TikTok / IG / FB | `n/d` | `n/d` |
| Jueves 17/12 | `pendiente` | 4 preguntas antes de pagar un POS (`Guia`) | TikTok / IG / FB | `n/d` | `n/d` |
| Sábado 19/12 | `pendiente` | Mostrador lleno + pedidos WhatsApp (`Demo`) | TikTok / IG / FB | `n/d` | `n/d` |

---

## 6. Briefs de producción

| Pieza | Brief | Estado |
|---|---|---|
| **Martes 15/12 · Margen diciembre** | [creative_production_brief_martes15_margen_diciembre_v1.0.md](./briefs/creative_production_brief_martes15_margen_diciembre_v1.0.md) | **POST-RENDER QA PASSED** (`17,57 s`, `-13.9 LUFS`, listo para publicar) |
| **Jueves 17/12 · 4 preguntas POS** | [creative_production_brief_jueves17_4_preguntas_pos_v1.0.md](./briefs/creative_production_brief_jueves17_4_preguntas_pos_v1.0.md) | **POST-RENDER QA PASSED** (7 láminas `4:5` + `9:16`, portada sin logo + tabla guardable, listo para publicar) |
| **Sábado 19/12 · Mostrador + Delivery** | [creative_production_brief_sabado19_mostrador_delivery_v1.0.md](./briefs/creative_production_brief_sabado19_mostrador_delivery_v1.0.md) | **Listo para grabar** (Plan A con amigo / Plan B solo · S23 + iPad + iPhone 11) |
