# Plan de contenido · 14 al 20 de diciembre de 2026 (Semana 8)

Tres piezas, cadencia Martes · Jueves · Sábado. **Ajuste del 19/12/2026:** la pieza física del sábado (`D15 · T1`, *Mostrador lleno + pedidos de WhatsApp*) se movió al **Martes 22/12 (Semana 9)** porque no se pudieron grabar los recursos físicos a tiempo. Se reemplaza hoy **Sábado 19/12** por una pieza **100% digital (`D6 · G7 · T3`, 0 min de rodaje)** para no romper la cadencia entre el jueves y el martes. Con este cambio, Semana 8 cierra **100% digital (0 min de rodaje físico)** y mantiene la **Semana 1 de 2 de la prueba controlada de horario en Instagram y Facebook (`6:30–7:00 PM CST`)**.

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
  1. **La segmentación ya está resuelta (`~98,4%` Nicaragua, `64–68%` de 25–44 años, `+2` seguidores):** el problema no es alcance ni temática, sino el **corte en `0:02`** por aperturas oscuras/estáticas y Reels de `23 s`. En Semana 8 atacamos esa caída con **tope estricto de `15–18 s`** en ambos Reels, **movimiento e iluminación de alto contraste desde el fotograma `0:00`**, y **carrusel de alta utilidad** para llevar guardados de `~6/1k` hacia `>= 15/1k`. El dolor `libre` **`D10`** se cierra el jueves 17/12; el último dolor `libre` (**`D15`**) se reprograma sin perderlo al **Martes 22/12 (Semana 9)**.
  2. **Prueba controlada de horario IG/FB (Semana 1 de 2):** Publicar exactamente en la ventana **6:30–7:00 PM CST** de forma simultánea en TikTok, Instagram y Facebook, registrando la hora exacta en cada fila de [registro_publicaciones.md](./registro_publicaciones.md) para validar si el bloque nocturno supera en ≥20% el alcance promedio de IG (`13,7`).

---

## 2. Reglas operativas y arquitectura de producción (Semana 8)

> Todas las piezas de esta semana aplican conjuntamente este plan y los lineamientos de [estrategia_integral_marketing_digital_2026_v1.0.md](./estrategia_integral_marketing_digital_2026_v1.0.md).

- **Ventana única de publicación:** **6:30 PM – 7:00 PM CST** simultáneamente en **TikTok, Instagram y Facebook** (campo `hora` obligatorio en el registro semanal).
- **Tope de duración en Reels (`15–18 s` máx.):** Ningún Reel de Semana 8 supera los `18 s` (bajando desde `23 s` para elevar `% visto` y `% completado`).
- **Regla anti-caída `0:00–0:02`:** Prohibido abrir con fondo oscuro, saludos o dispositivos quietos (`frame === 0` sin *fade-in*). En `T2` (Martes 15), cifra grande en movimiento inmediato en `0:00`; en `T3` (Sábado 19, reemplazo 100% digital), **fondo claro de alto contraste con mostrador isométrico plano SVG y fila en movimiento ya en el fotograma `0:00`**, con cambio de estímulo cada `2.5–3.5 s` (`75–105` cuadros a `30 fps`) y bucle final-inicio.
- **TikTok SEO (`0–3 s`):** Incluir la palabra clave objetivo en el audio (`0–3 s`), en el texto del cuadro `0` y al inicio de la descripción, usando `3–5` hashtags específicos (primera frase del caption sin hashtags en IG).
- **Subtítulos, contraste y exportación nativa:** Subtítulos quemados con contraste `>= 4.5:1` (WCAG AA) fuera de zonas seguras (tercio inferior y esquina superior derecha); exportación limpia `1080×1920`, `30 fps`, `H.264` vía FFmpeg sin marcas de agua.
- **Estándar de carrusel (Jue 17/12):** `4:5` (`1080×1350 px`), titulares `48–64 px`, cuerpo `28–36 px`, `10–20` palabras máx. por lámina, contraste `>= 4.5:1` y capa oscura `40–60%` sobre fotografía.
- **Regla de transparencia en UI:** Toda captura o pantalla de ejemplo mostrada debe incluir la etiqueta visible `"pantalla real · negocio de ejemplo"` sin exponer nombres de clientes ni dispositivos reales.
- **Exclusiones activas:**
  - **Sin impresión de ticket físico en papel** hasta cerrar `#983` (adaptador ESC/POS genérico). No prometer impresión física en pantalla ni en copy.
  - **Sin precios públicos fijos** en pantalla ni en copy salvo confirmación explícita.

> **Nota de rodaje (actualizado 19/12/2026):** Semana 8 **no requiere rodaje físico**. La tabla siguiente queda preservada únicamente como referencia del bloque de 25 min trasladado a **Semana 9 · Martes 22/12** ([plan_semana_21_al_27_dic_2026_v1.0.md](./plan_semana_21_al_27_dic_2026_v1.0.md)).

| Dispositivo | Rol (trasladado a S9 · Mar 22/12) | Configuración obligatoria antes de grabar |
|---|---|---|
| **iPhone 11** | **Cámara A (principal)** — planos a 45° en mano controlada sobre mostrador | `1080p @ 60fps` (o `4K @ 30fps`), **HDR desactivado**, bloqueo AE/AF sobre la pantalla del S23/iPad, lente limpio. |
| **iPad Pro 2018 (3rd Gen)** | **Cámara B cenital fija** (segundo ángulo en Mar 22) u **Owner Dashboard web en Safari** (solo en toma de cierre) | Brillo 85–90%, **No molestar** activo; `pos_app` es solo Android (no corre en iPadOS). |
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
| **Sábado 19/12** *(reemplazo)* | "45 segundos por cobro en sábado navideño: así se despeja la fila en 3 toques" | Continuidad sin Internet y Velocidad | `D6` *(nuevo par con `T3`)* · `G7` · `T3` (isométrico vectorial plano SVG) | `Rapido` | 100% digital (Remotion SVG + audio, 0 rodaje) |

*Cumplimiento de rotación:*
- **Cero pares `(D#, T#)` repetidos:** `D7 × T2` no existe en la matriz (`D7` solo se usó con `T5`), `D10` es `libre` y `D6 × T3` no existe en la matriz (`D6` solo se usó con `T5`).
- **Separación de 2 piezas en tratamientos (`T#`):** `T4` (Vie 11) → `T1` (Dom 13) → **`T2` (Mar 15)** → **`T4` (Jue 17)** → **`T3` (Sáb 19)**.
- **Cero repetición consecutiva de ganchos (`G#`):** `G7` (Vie 11) → `G1` (Dom 13) → **`G3` (Mar 15)** → **`G2` (Jue 17)** → **`G7` (Sáb 19)**.
- **Pieza movida a Semana 9:** `D15 · G4 · T1` (*"Mostrador lleno + pedidos de WhatsApp sin que se crucen"*, CTA `Demo`) pasa intacta al **Martes 22/12** en [plan_semana_21_al_27_dic_2026_v1.0.md](./plan_semana_21_al_27_dic_2026_v1.0.md).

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

### Pieza 3 · Sábado 19/12 · Reel 16 s · "45 segundos por cobro en sábado navideño: así se despeja la fila en 3 toques"

Reemplazo **100% digital (0 min de rodaje físico)** activado el 19/12/2026 para sostener la cadencia antes del martes y capitalizar el pico de fila del último sábado previo a Navidad. Ataca **`D6`** (*"La fila se atasca en hora pico"*) con un par inédito **`D6 × T3`** en **isométrico vectorial plano SVG** (sin `@remotion/three` / WebGL por incompatibilidad con React 19).

- **5 Ejes:** `D6` (*La fila se atasca en hora pico*, nuevo par con `T3`) · `G7` (Número que incomoda: `45 s` vs. `12 s` por cobro en hora pico) · `T3` (Isométrico vectorial plano SVG 2:1 en Remotion + cierre breve `T5` etiquetado `"pantalla real · negocio de ejemplo"`) · `CTA`: `Rapido`.
- **Verificación de las 4 pruebas isométricas (`nhilos_content_system_v1.0.md`):**
  1. **Se puede nombrar:** *"Un mostrador con una caja, un cronómetro de cobro y 6 clientes haciendo fila"* (no es decoración abstracta).
  2. **Muestra un cambio de estado:** Compara **antes** (fila acumulada de 6 personas con cobro manual de `45 s` → espera total `4,5 min`) vs. **después** (flujo en 3 toques con código corto de `12 s` → espera total `1,2 min`, fila despejada).
  3. **Se entiende a `360 px` de ancho:** Fondo claro de alto contraste, siluetas limpias 2:1, un solo cronómetro gigante y contador de fila (`6 → 0`) con relación `>= 4.5:1`.
  4. **Si se quita, se pierde información:** Sin el diagrama animado no se percibe la acumulación exponencial de la cola en hora pico ni la liberación de clientes frente al mostrador.
- **Estructura (`16 s` · cortes cada `2.5–3 s` + bucle matemático):**
  - `0–2.5 s`: **Ruptura de patrón + número en `frame === 0` (sin *fade-in*) + TikTok SEO + CTA temprano (`R9`):** Fondo claro de alto contraste con el mostrador isométrico SVG ya congestionado (6 clientes esperando, reloj marcando `0:45`). Audio `0–3 s`: *"Fila en hora pico navideña: si cada cobro tarda 45 segundos, el sexto cliente espera cuatro minutos y medio."* Texto `< 3 s`: *"Fila en caja · Escribí **Rapido** al 8194 8526"*.
  - `2.5–5.5 s`: **Dolor visual (`3 s`):** La cola isométrica crece mientras el reloj salta (`Cuaderno + calculadora` → búsqueda entre submenús) y aparece en rojo **`6 personas × 45 s = 4,5 min`** *(ejemplo hipotético ilustrativo)*.
  - `5.5–8.5 s`: **Cambio de estado (`3 s`):** Transición limpia del mostrador SVG a flujo NHILOS (`Código corto → Enter → Cobro`) con contador bajando a **`12 s`** y **`6 personas × 12 s = 1,2 min`**, mientras los íconos de cliente salen rápido de la cola.
  - `8.5–11.5 s`: **Prueba real breve (`T5`, `3 s`):** Captura limpia existente de `pos_app` (`"pantalla real · negocio de ejemplo"`) mostrando los 3 toques directos al carrito y cobro con vuelto exacto en la misma pantalla.
  - `11.5–14 s`: **Verticales y cobertura (`T4`, `2.5 s`):** Tarjeta legible a `360 px`: *"Cafeterías · Comedores · Pulperías · Tiendas — Managua, León, Matagalpa, Estelí y todo el país"*.
  - `14–16 s`: **Cierre + bucle a `frame === 0` (`2 s`):** *"Escribí **Rapido** al **8194 8526** para tu demo personalizada — y no volvás a estos → [enlace visual al reloj `0:45` y fila de 6 en `frame === 0`]"*.
  - *Subtítulos quemados (`>= 4.5:1` WCAG AA) fuera del tercio inferior y esquina superior derecha durante los `16 s`.*

**Copy sugerido (TikTok / IG / FB):**

> Fila en hora pico navideña: si cada cobro tarda 45 segundos entre anotar, buscar precio y sacar vuelto a mano, el sexto cliente ya lleva más de cuatro minutos esperando.
>
> En este ejemplo hipotético ves la diferencia visual de despejar el mostrador en 3 toques desde la misma pantalla (sin cambiar de aplicación ni depender de internet). Pasáselo a quien atiende tu caja este fin de semana.
>
> Para cafeterías, comedores, pulperías y tiendas en Managua, León, Matagalpa, Estelí o cualquier departamento de Nicaragua.
>
> 📩 Escribinos **Rapido** al WhatsApp **+505 8194 8526** y coordinamos una demostración personalizada con los productos reales de tu negocio. *(En horario festivo te respondemos al siguiente bloque hábil; también podés dejar tus datos en nhilospos.com/#demo).*
>
> #puntodeventa #negociosnicaragua #cafeteriasnicaragua #controldecaja #nhilosapp

*(Nota: la pieza original `D15 · G4 · T1`, **"Mostrador lleno + pedidos de WhatsApp sin que se crucen"**, se trasladó sin cambios al **Martes 22/12** en [plan_semana_21_al_27_dic_2026_v1.0.md](./plan_semana_21_al_27_dic_2026_v1.0.md).)*

---

## 4. Checklist de producción (100% digital, 0 min de rodaje)

1. **Pieza 1 · Martes 15/12 (`T2` digital, sin rodaje):** Renderizar en Remotion y exportar con FFmpeg (`1080×1920`, `30 fps`, `H.264`, sin marcas de agua) con **tope `<= 17 s`**, verificar resta animada en `frame === 0` sin *fade-in*, cortes cada `2–3.5 s`, subtítulos quemados `>= 4.5:1` fuera de zonas seguras, bucle final-inicio, legibilidad a `360 px` y etiqueta `"pantalla real · negocio de ejemplo"`.
2. **Pieza 2 · Jueves 17/12 (`T4` carrusel de 6 láminas, sin rodaje):** Diseñar las **6 láminas** en `1080×1350` (`4:5` para IG/FB) y adaptar a `1080×1920` (`9:16` para TikTok Modo Foto), cumpliendo `10–20` palabras máx./lámina, titulares `48–64 px`, cuerpo `28–36 px`, contraste `>= 4.5:1` y margen seguro de `120 px`. Programar Story en IG el jueves noche con encuesta interactiva.
3. **Pieza 3 · Sábado 19/12 (`T3` isométrico SVG digital, reemplazo sin rodaje, `16 s`):** Construir la escena SVG 2:1 en Remotion (mostrador + caja + cola `6 → 0` + reloj `0:45 → 0:12`), reutilizar captura existente de `pos_app` (`"pantalla real · negocio de ejemplo"`) para el beat de prueba `8.5–11.5 s`, mezclar locución/SFX con `scripts/audio` (`-14 LUFS / -1 dBTP / LRA <= 6`) y exportar variante limpia `1080×1920`, `30 fps`, `H.264` vía FFmpeg con subtítulos quemados `>= 4.5:1` y verificación a `360 px`. *(El rodaje físico de `D15 · T1` pasa al Martes 22/12 en Semana 9).*

---

## 5. Seguimiento semanal (Prueba controlada IG/FB · Semana 1 de 2)

> Todas las piezas de esta semana se publican en la ventana **6:30–7:00 PM CST** de forma simultánea en TikTok, IG y FB. El campo **Hora exacta CST** es obligatorio para validar el experimento.
> **Regla de escala (pauta pagada):** Evaluar impulso con pauta únicamente sobre piezas que validen primero en orgánico retención (`>= 35%` visto o `>= 15%` completado) y señales de valor (`guardados`/`compartidos`).

| Fecha | Hora exacta CST (obligatoria) | Pieza | Red | DMs / WhatsApp | Demos agendadas |
|---|---|---|---|---|---|
| Martes 15/12 | `6:30 PM CST (en ventana)` | Margen real en diciembre (`Margen`) | TikTok / IG / FB | `0` | `0` |
| Jueves 17/12 | `6:30 PM CST (en ventana)` | 4 preguntas antes de pagar un POS (`Guia`) | TikTok / IG / FB | `0` | `0` |
| Sábado 19/12 | `8:36 PM CST TikTok / 9:05 PM CST IG y FB (fuera de ventana 6:30–7:00 PM)` | Fila en sábado navideño `0:45 → 0:12` (`Rapido`, reemplazo `T3` + clip real S23) | TikTok / IG / FB | `0` | `0` |

---

## 6. Briefs de producción

| Pieza | Brief | Estado |
|---|---|---|
| **Martes 15/12 · Margen diciembre** | [creative_production_brief_martes15_margen_diciembre_v1.0.md](./briefs/creative_production_brief_martes15_margen_diciembre_v1.0.md) | **POST-RENDER QA PASSED** (`17,57 s`, `-13.9 LUFS`, listo para publicar) |
| **Jueves 17/12 · 4 preguntas POS** | [creative_production_brief_jueves17_4_preguntas_pos_v1.0.md](./briefs/creative_production_brief_jueves17_4_preguntas_pos_v1.0.md) | **POST-RENDER QA PASSED** (7 láminas `4:5` + `9:16`, portada sin logo + tabla guardable, listo para publicar) |
| **Sábado 19/12 · Fila en sábado navideño (`D6 · T3`)** | [creative_production_brief_sabado19_fila_navidad_v1.0.md](./briefs/creative_production_brief_sabado19_fila_navidad_v1.0.md) | **POST-RENDER QA PASSED** (`17,33 s`, `-14.1 LUFS`, `-1.5 dBFS`, `LRA 1.9 LU`, S23 completo + matemática exacta) |

> **Pieza reprogramada:** [creative_production_brief_sabado19_mostrador_delivery_v1.0.md](./briefs/creative_production_brief_sabado19_mostrador_delivery_v1.0.md) (`D15 · G4 · T1`, *Mostrador lleno + pedidos de WhatsApp*, listo para grabar) se movió sin cambios a **Semana 9 · Martes 22/12** ([plan_semana_21_al_27_dic_2026_v1.0.md](./plan_semana_21_al_27_dic_2026_v1.0.md)).
