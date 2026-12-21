# Plan de contenido · 28 de diciembre de 2026 al 3 de enero de 2027 (Semana 10)

Tres piezas, cadencia Martes · Jueves · Sábado, **con producción física multi-dispositivo real y listas para dejarlas pre-programadas** durante Fin de Año. Requiere **1 solo bloque combinado de 40 min** (rodaje real para `T1`, foto física para `T4` y close-up real contando billetes + arqueo ciego para `T2`), con contingencia digital documentada si las fiestas impiden grabar. Cierra el año fiscal con rigor normativo (**Ley 822 art. 44 / Reglamento art. 33**), entrega un artefacto guardable para arrancar 2027 ordenado y abre enero con un golpe aritmético de control de caja.

---

## 1. Contexto de Semana 10 (Cierre de año fiscal y arranque 2027 · rodaje en lote de 40 min)

- **Decisión estratégica (no volver a puro digital):** Los datos de Semanas 5–7 confirman que las piezas **100% digitales chocaron con el techo de `4,5 s`**, mientras que las escenas físicas reales sobre mostrador generan mayor credibilidad, alcance relativo en IG/FB y prueba tangible del producto. Que haya fiestas no significa dejar las grabaciones de lado: se concentra todo en **1 bloque corto de 40 min** (entre el 26 y el 28/12 AM, o adelantado junto con la sesión de Semana 9) y luego las 3 piezas se dejan programadas en piloto automático. *(Contingencia: si algún día festivo impide sacar el recurso físico, se avisa y se cambia ese beat puntual a captura UI limpia o formato digital).*
- **Estado de la matriz `D1..D15`:** Con `D10` (Jue 17/12) y `D15` (Mar 22/12) ya cubiertos, los **15 dolores** tienen al menos una publicación. Por eso Semana 10 aplica estrictamente la regla de rotación de [nhilos_content_system_v1.0.md](./nhilos_content_system_v1.0.md): volver a dolores ya usados **únicamente con un tratamiento visual (`T#`) que nunca se les aplicó** (`D5 × T1`, `D11 × T4`, `D1 × T2`).
- **Lectura pendiente al regreso (semana del 4 de enero):** Cerrar el veredicto de la **prueba controlada de horario IG/FB (Semanas 8 y 9)** en [registro_publicaciones.md](./registro_publicaciones.md) comparando el alcance promedio nocturno contra el baseline `13,7` (marcando los confounds de Nochebuena `24/12` y Fin de Año `31/12`).

---

## 2. Reglas operativas, programación anticipada y set de dispositivos (1 bloque de 40 min)

> Todas las piezas de esta semana aplican conjuntamente este plan y los lineamientos de [estrategia_integral_marketing_digital_2026_v1.0.md](./estrategia_integral_marketing_digital_2026_v1.0.md).

- **Programación anticipada (en lote antes del 28/12):**
  - **IG / FB:** Cargar las tres piezas en **Meta Business Suite**.
  - **TikTok:** Cargar los dos Reels (`1080×1920`, `30 fps`, `H.264`) y el carrusel Modo Foto (`9:16`, `1080×1920`) en **TikTok Studio Web**.
  - **WhatsApp Business:** Mantener activo el mensaje de ausencia/saludo automático apuntando a `https://www.nhilospos.com/#demo` para no prometer respuesta instantánea en días festivos.
- **Ventana de publicación y nota de Fin de Año (`Jue 31/12`):**
  - **Martes 29/12 y Sábado 02/01/2027:** Mantener **`6:30 PM – 7:00 PM CST`** simultáneamente en TikTok, IG y FB.
  - **Jueves 31/12 (Fin de Año):** Por defecto `6:30 PM CST`; si se prefiere evitar la hora de la cena familiar de Fin de Año, programar en ventana opcional de mediodía **`11:30 AM – 12:30 PM CST`** y registrar la **hora exacta CST** en [registro_publicaciones.md](./registro_publicaciones.md) junto con el confound festivo.
- **Tope de duración en Reels (`15–18 s` máx.):** Acción o cifra en **`frame === 0`** (sin *fade-in*, fondo claro de alto contraste), cambios de estímulo cada `2.5–3.5 s` (`75–105` cuadros a `30 fps`) y bucle final-inicio.
- **TikTok SEO (`0–3 s`):** Palabra clave objetivo en audio (`0–3 s`), texto de cuadro `0` y arranque de descripción + `3–5` hashtags específicos (primera frase del caption sin hashtags en IG).
- **Subtítulos, contraste y exportación:** Subtítulos quemados `>= 4.5:1` (WCAG AA) fuera del tercio inferior y esquina superior derecha; exportación limpia `1080×1920`, `30 fps`, `H.264` vía FFmpeg sin marcas de agua.
- **Estándar de carrusel (Jue 31/12):** `6` láminas `4:5` (`1080×1350 px`) IG/FB + `9:16` (`1080×1920 px`) TikTok Modo Foto; titulares `48–64 px`, cuerpo `28–36 px`, `10–20` palabras máx./lámina, contraste `>= 4.5:1`, capa oscura `40–60%` sobre foto.
- **Transparencia en UI y exclusiones activas:**
  - Etiqueta visible `"pantalla real · negocio de ejemplo"` en toda captura de ejemplo.
  - **Sin impresión de ticket físico en papel** hasta cerrar `#983` (adaptador ESC/POS genérico).
  - **Sin precios públicos fijos** en pantalla ni en copy.
  - **Estándar comercial `DEMO`:** solo demo personalizada guiada vía `+505 8194 8526` / `https://www.nhilospos.com/#demo` (nunca *"acceso directo"* ni *"prueba gratis"*).

### Set de dispositivos (bloque único de 40 min · 26–28/12 AM)

| Dispositivo | Rol en Semana 10 (`Mar 29` + `Jue 31` + `Sáb 02/01`) | Configuración obligatoria antes de grabar |
|---|---|---|
| **iPhone 11** | **Cámara A (principal)** — video 45° para Mar 29 (`T1` conteo físico + iPad Pro), **foto real** para Jue 31 (`T4` cuaderno vs. POS) y close-up físico de billetes + arqueo ciego para Sáb 02/01 (`T2`) | `1080p @ 60fps` (o `4K @ 30fps`), **HDR desactivado**, bloqueo AE/AF sobre la pantalla del S23/iPad, lente limpio. |
| **iPad Pro 2018 (3rd Gen)** | **Pantalla viva del Owner Dashboard** mostrando Kardex/conteo de inventario en Safari (Mar 29) y junto al S23 en la foto de Jue 31; o Cámara B cenital fija opcional | Brillo 85–90%, **No molestar** activo, sesión `Café Demo`; `pos_app` es solo Android (no corre en iPadOS). |
| **Samsung Galaxy S23 Ultra** | **Caja POS Android (`pos_app`)** junto al iPad en la foto de Jue 31 y cerrando **arqueo ciego** con billetes reales en Sáb 02/01 | Brillo 100%, **No molestar** activo, **"Mostrar toques"** activado, tenant `Café Demo`. |

---

## 3. Las tres piezas · Semana 10 (Auditoría de 5 Ejes y Rotación)

Referencia de rotación contra el cierre de Semana 9:
- **Jueves 24/12** usó `(D9, G2, T4)`.
- **Sábado 26/12** usó `(D4, G3, T2)`.

| Fecha (CST) | Pieza | Pilar | 5 Ejes (`D# · G# · T#`) | Palabra clave (WhatsApp) | Producción |
|---|---|---|---|---|---|
| **Martes 29/12** *(6:30 PM)* | "31 de diciembre: ¿tu inventario físico cuadra con lo que vendiste?" | Control de Caja y Fugas | `D5` *(nuevo par con `T1`)* · `G1` · `T1` (físico multi-dispositivo: conteo + iPad Pro Kardex) | `Kardex` | Físico real `T1` (Toma A · 15 min, pre-programada) |
| **Jueves 31/12** *(6:30 PM u opcional 11:30 AM–12:30 PM)* | "Checklist para arrancar 2027 sin perder plata en caja ni depender del cuaderno" | Decisión de Compra, Rentabilidad y Escala | `D11` *(nuevo par con `T4`)* · `G6` · `T4` (carrusel **4 láminas** `4:5` + `9:16` con foto real) | `Enero` | Diseño + foto real S23/iPad (Toma B · 5 min, reprogramar) |
| **Sábado 02/01/2027** *(6:30 PM)* | "Si tu caja descuadra C$80 al día, en 2027 regalás C$28.800 sin notarlo" | Control de Caja y Fugas | `D1` *(nuevo par con `T2`)* · `G7` · `T2` (cinético **sobre billetes reales desde `0:00`**) | `Arqueo` | Remotion + close-up físico billetes/S23 desde `frame === 0` |

*Cumplimiento de rotación:*
- **Cero pares `(D#, T#)` repetidos:** `D5 × T1` no existe en la matriz (`D5` solo se usó con `T5` y `T4`); `D11 × T4` no existe (`D11` solo se usó con `T1`); `D1 × T2` no existe (`D1` solo se usó con `T5` y `T4`).
- **Separación de 2 piezas en tratamientos (`T#`):** `T1` (Mar 22) → `T4` (Jue 24) → `T2` (Sáb 26) → **`T1` (Mar 29)** → **`T4` (Jue 31)** → **`T2` (Sáb 02/01)**.
- **Cero repetición consecutiva de ganchos (`G#`):** `G2` (Jue 24) → `G3` (Sáb 26) → **`G1` (Mar 29)** → **`G6` (Jue 31)** → **`G7` (Sáb 02/01)**.

---

### Pieza 1 · Martes 29/12 · Reel 16 s · "31 de diciembre: ¿tu inventario físico cuadra con lo que vendiste?"

Ataca la ansiedad real del cierre anual de inventario (**`D5`**) a 48 horas del 31 de diciembre con **material físico real (`T1`)**, apoyado en la base normativa real de Nicaragua (**Ley 822 art. 44 / Reglamento art. 33**: listas de inventario físico firmadas y fechadas por página por quienes contaron, valoradas sin exceder costo o mercado).

- **5 Ejes:** `D5` (*La mercadería desaparece y no sé cuándo*, nuevo par con `T1`) · `G1` (Pregunta en segunda persona) · `T1` (Material real físico multi-dispositivo: manos contando productos + hoja física de conteo en mesa clara + **iPad Pro** mostrando Kardex real en Owner Dashboard, filmado con **iPhone 11**) · `CTA`: `Kardex`.
- **Estructura (`16 s` · tomas `<= 3.5 s` + bucle matemático):**
  - `0–2.5 s`: **Mid-action open en `frame === 0` (sin *fade-in*) + TikTok SEO + CTA temprano (`R9`):** **iPhone 11** a 45° sobre **mesa clara bien iluminada**; mano ya en movimiento contando unidades/productos junto a una hoja impresa de conteo con la cifra en rojo **`Sistema: 9 vs. Físico: 7`**. Audio `0–3 s`: *"Inventario físico de fin de año: ¿lo que tenés en bodega cuadra con lo que vendiste?"* Texto `< 3 s`: *"Inventario 31/12 · Escribí **Kardex** al 8194 8526"*.
  - `2.5–5.5 s`: **Toma 2 (`3 s`):** Corte rápido a close-up de la hoja física con la marca `−2` sin registro (merma, consumo interno o error de cobro).
  - `5.5–8.5 s`: **Base normativa (`3 s`):** Tarjeta limpia legible a `360 px`: *"Cierre anual (Ley 822 art. 44 / Regl. art. 33): listas físicas firmadas y fechadas por página · al menor entre costo o mercado."* *(Nota: validá criterios tributarios con tu contador).*
  - `8.5–12 s`: **Toma 3 — Prueba física en iPad Pro (`3.5 s`):** Mano deslizando en el **iPad Pro** sobre la mesa el módulo de inventario/Kardex en `Owner Dashboard` (`"pantalla real · negocio de ejemplo"`) mostrando entradas, salidas y ajustes con responsable.
  - `12–14 s`: **Verticales y cobertura (`2 s`):** *"Pulperías · Cafeterías · Comedores · Tiendas en toda Nicaragua"*.
  - `14–16 s`: **Cierre + bucle a `frame === 0` (`2 s`):** *"Escribí **Kardex** al **8194 8526** para tu demo personalizada — y evitá este desfase → [enlace visual al conteo en mesa de `frame === 0`]"*.
  - *Subtítulos quemados (`>= 4.5:1` WCAG AA) fuera de zonas seguras durante los `16 s`.*

**Copy sugerido · TikTok:**

> Inventario físico de fin de año en Nicaragua: ¿lo que tenés en bodega cuadra con lo que vendiste? Con Ley 822 art. 44 necesitás listas fechadas y firmadas, y sin Kardex diario las diferencias saltan hasta el 31.
>
> 💬 ¿Tu inventario de diciembre cuadra o siempre falta mercadería? Comentá tu rubro.
> 📲 Escribí **Kardex** al **+505 8194 8526**.
>
> #inventario #negociosnicaragua #dginicaragua #puntodeventa #nhilosapp

**Copy sugerido · Instagram / Facebook:**

> Cuando llega el 31 de diciembre y contás bodega, ¿tu inventario físico cuadra con lo que según vos vendiste?
>
> En Nicaragua (Ley 822 art. 44 y su Reglamento art. 33), el inventario físico de cierre exige listas fechadas y firmadas por página por quienes contaron, valoradas al menor entre costo o mercado. Si las salidas y mermas no quedan registradas día a día, el desfase te golpea al cierre (validá siempre criterios tributarios con tu contador). Enviáselo por DM a tu encargado de bodega.
>
> 💬 ¿Tu inventario de diciembre te cuadra o siempre falta mercadería? Comentá tu rubro (pulpería, cafetería, tienda, comedor).
>
> 📩 Escribinos **Kardex** al WhatsApp **+505 8194 8526** para coordinar una demostración personalizada con tus productos reales (en días festivos respondemos al siguiente bloque hábil, o dejá tus datos en nhilospos.com/#demo).
>
> #inventario #negociosnicaragua #dginicaragua #puntodeventa #nhilosapp

**Primer comentario fijado (TikTok / IG / FB):**
> Del 1 al 10, ¿qué tan cuadrado cierra tu inventario este 31 de diciembre? Comentá el número y tu rubro 👇 *(verificar en TikTok Studio Web que los 5 hashtags queden guardados).*

---

### Pieza 2 · Jueves 31/12 · Carrusel 4 láminas · "Checklist para arrancar 2027 sin perder plata en caja ni depender del cuaderno"

Artefacto guardable de Fin de Año (**`T4`**, recortado a **4 láminas** según evidencia S8: `15–21,75%` completado en `3–4` láminas vs. `4,8%` en `7` láminas) con el **checklist en la Lámina 2** para convertir la intención típica del 31/12 en conversaciones reales (**`D11`**) la primera semana de enero.

- **5 Ejes:** `D11` (*¿Y si quiero cambiar del sistema que ya tengo o del cuaderno?*, nuevo par con `T4`) · `G6` (Promesa de futuro concreta: arrancar enero ordenado) · `T4` (Carrusel **4 láminas** `4:5` en IG/FB `1080×1350 px` + `9:16` Modo Foto en TikTok; foto real S23 Ultra + iPad Pro en portada) · `CTA`: `Enero`.
- **Estructura (4 láminas · artefacto guardable al frente):**
  - **Lámina 1 (Gancho · foto real cuaderno vs. S23/iPad):** *"Arrancá 2027 sin depender del cuaderno. Tu punto de venta listo en enero sin frenar ventas."* *(Foto real con iPhone 11 + capa oscura, etiquetada `"pantalla real · negocio de ejemplo"`).*
  - **Lámina 2 (Checklist 2027 en 1 pantalla):** *"Guardá estos 4 pasos para tu primer lunes:"* (`01` Top 20 productos · `02` Fondo inicial + conteo al 31/12 · `03` Claves separadas + vuelto C$/USD · `04` Prueba de cobro en modo avión)
  - **Lámina 3 (El error más común):** *"Querer cargar todo el catálogo el día uno. Frenás tus ventas una semana, te saturás y volvés al cuaderno."*
  - **Lámina 4 (CTA único):** *"Arrancá 2027 con cuentas claras desde el día uno. Escribí **Enero** al **+505 8194 8526**."*
- **Nota de horario festivo:** Programar en Meta Business Suite y TikTok Studio Web a las `6:30 PM CST` (u opcional `11:30 AM – 12:30 PM CST` si se quiere evitar la hora de la cena). Registrar **hora exacta CST** y **confound: Fin de Año (31/12)** en [registro_publicaciones.md](./registro_publicaciones.md).

**Copy sugerido · TikTok:**

> Checklist para dejar el cuaderno y ordenar tu punto de venta en enero 2027 sin frenar ventas. Guardá los 4 pasos de la lámina 2 para tu primer lunes.
>
> 💬 ¿Arrancás 2027 en cuaderno o ya usás sistema? Comentá `CUADERNO` o `SISTEMA`.
> 📲 Demo para enero: escribí **Enero** al **+505 8194 8526**.
>
> #negociosnicaragua #emprendedoresnicaragua #puntodeventa #controldecaja #nhilosapp

**Copy sugerido · Instagram / Facebook:**

> Si una de tus metas para 2027 es dejar el cuaderno o cambiar el sistema que ya te queda corto, no necesitás cerrar tu negocio una semana para ordenarlo.
>
> Guardá la lámina 2 o mandásela por DM a tu socio: top 20 productos, fondo inicial y conteo al 31/12, claves separadas con vuelto exacto en C$/USD y prueba de cobro en modo avión.
>
> 💬 ¿Seguís en cuaderno o ya usás sistema? Comentá `CUADERNO` o `SISTEMA` para mandarte la recomendación según tu punto de partida.
>
> 📩 Escribinos **Enero** al WhatsApp **+505 8194 8526** para agendar tu demostración personalizada la primera semana de enero (en días festivos respondemos al siguiente bloque hábil, o dejá tus datos en nhilospos.com/#demo).
>
> #negociosnicaragua #emprendedoresnicaragua #puntodeventa #controldecaja #nhilosapp

**Primer comentario fijado (TikTok / IG / FB):**
> ¿En 2027 arrancás en `CUADERNO` o con `SISTEMA`? 👇 Guardá la lámina 2 para tu primer lunes de enero *(verificar en TikTok Studio Web que los 5 hashtags queden guardados).*

---

### Pieza 3 · Sábado 02/01/2027 · Reel 16 s · "Si tu caja descuadra C$80 al día, en 2027 regalás C$28.800 sin notarlo"

Apertura del año nuevo con golpe aritmético de impacto (**`D1 × T2`**) + **prueba física real con billetes y arqueo ciego en S23 Ultra**, usando el condicional honesto **`si`** en pantalla y copy (ejemplo hipotético: `C$80/día × 360 días = C$28.800/año`).

- **5 Ejes:** `D1` (*El efectivo no cuadra al cerrar*, nuevo par con `T2`) · `G7` (Número que incomoda: `C$28.800/año`) · `T2` (Tipografía cinética con cifras + beat de **prueba física real** filmado con iPhone 11 contando billetes en córdobas + **arqueo ciego** en S23 Ultra etiquetado `"pantalla real · negocio de ejemplo"`) · `CTA`: `Arqueo`.
- **Estructura (`16 s` · cortes cada `2.5–3 s` + bucle matemático):**
  - `0–2.5 s`: **Resultado primero + billetes reales en `frame === 0` (optimización S8 anti-scroll `0:01–0:02`):** El clip físico **`beat2_billetes.mp4`** (manos contando córdobas reales) corre en bucle de fondo con scrim oscuro de alto contraste (`>= 4.5:1`) debajo del titular blanco y la cifra gigante **`− C$28.800`**. Audio `0–3 s`: *"Cierre de caja en 2027: si tu gaveta descuadra apenas ochenta córdobas al día, en el año se te van veintiocho mil ochocientos."* Texto `< 3 s`: *"Arqueo ciego · Escribí **Arqueo** al 8194 8526"*.
  - `2.5–5.5 s`: **Desglose rápido (`3 s`):** **`C$80`** parece poquito (*"redondeo, un refresco no anotado, un vuelto rápido"*), pero en **`30 días = C$2.400`** y en **`360 días = C$28.800`** *(cálculo hipotético)*.
  - `5.5–8.5 s`: **Causa raíz (`3 s`):** Comparación visual limpia: **`Saldo visible`** (*se ajusta para que "cuadre"*) vs. **`Arqueo ciego`** (*contás tu efectivo primero; la diferencia real queda firmada*).
  - `8.5–12 s`: **Prueba física real (`T1` breve, `3.5 s`):** Close-up real grabado con **iPhone 11** sobre mesa clara: manos contando billetes reales de córdobas e ingresando el conteo en **arqueo ciego** en **S23 Ultra (`Café Demo`)** sin ver el saldo esperado antes de confirmar (`"pantalla real · negocio de ejemplo"`). *(Contingencia si no se logra grabar: usar captura UI limpia existente).*
  - `12–14 s`: **Verticales y cobertura (`2 s`):** *"Cafeterías · Comedores · Pulperías · Tiendas en toda Nicaragua"*.
  - `14–16 s`: **Cierre + bucle a `frame === 0` (`2 s`):** *"Escribí **Arqueo** al **8194 8526** para tu demo personalizada — y cortá estos → [enlace visual a `C$80 × 360 = C$28.800`]"*.
  - *Subtítulos quemados (`>= 4.5:1` WCAG AA) fuera de zonas seguras durante los `16 s`.*

**Copy sugerido · TikTok:**

> Cierre de caja en 2027: si tu gaveta descuadra C$80 diarios, en 30 días son C$2.400 y en el año C$28.800 sin reporte (ejemplo hipotético). Con arqueo ciego el cajero cuenta el efectivo sin ver la meta antes.
>
> 💬 En tu cierre hoy, ¿hacen arqueo ciego o ven el saldo antes? Comentá `CIEGO` o `VISIBLE`.
> 📲 Escribí **Arqueo** al **+505 8194 8526**.
>
> #controldecaja #negociosnicaragua #puntodeventa #emprendedoresnicaragua #nhilosapp

**Copy sugerido · Instagram / Facebook:**

> Un descuadre de apenas C$80 al día parece poquito cuando cerrás cansado, pero en 30 días son C$2.400 y en 360 días de operación son C$28.800 que se fugan sin quedar en ningún reporte (ejemplo hipotético).
>
> Cuando el cajero ve la meta en pantalla antes de contar su efectivo, las diferencias se maquillan. Con arqueo ciego cuenta primero lo que hay en gaveta y vos revisás la diferencia exacta por turno. Enviáselo por DM a tu socio para arrancar 2027 con cuentas claras.
>
> 💬 En tu cierre de hoy, ¿tu cajero ve el saldo esperado antes de contar o hace arqueo ciego? Comentá `CIEGO` o `VISIBLE`.
>
> 📩 Escribinos **Arqueo** al WhatsApp **+505 8194 8526** para coordinar una demostración personalizada con los productos reales de tu negocio (o dejá tus datos en nhilospos.com/#demo).
>
> #controldecaja #negociosnicaragua #puntodeventa #emprendedoresnicaragua #nhilosapp

**Primer comentario fijado (TikTok / IG / FB):**
> ¿Cómo cierran caja en tu negocio hoy: arqueo `CIEGO` o saldo `VISIBLE`? 👇 *(verificar en TikTok Studio Web que los 5 hashtags queden guardados).*

---

## 4. Checklist de producción (1 bloque físico de 40 min) y programación anticipada

1. **Preparación única (10 min · entre el 26 y el 28/12 AM, o adelantada con S9):** Luz natural o lámpara brillante sobre mesa clara. Cargar `Café Demo` en **S23 Ultra** (brillo 100%, No molestar ON, Mostrar toques ON) y en **iPad Pro** (Safari `Owner Dashboard` en Kardex/inventario). Alistar cuaderno + lapicero, hoja impresa de conteo físico, 6–8 artículos de ejemplo y billetes de córdobas. Limpiar lentes del **iPhone 11** (HDR OFF, AE/AF bloqueado).
2. **Toma A — Pieza 1 · Martes 29/12 (`D5 · T1`, 15 min):** Grabar tomas de `2.5–3.5 s` útiles en **iPhone 11** a 45°: (1) mano contando productos junto a hoja de conteo en mesa clara, (2) close-up a diferencia `−2` anotada, (3) mano revisando Kardex real en **iPad Pro** (`"pantalla real · negocio de ejemplo"`), (4) plano general de cierre para bucle. Validar referencia **Ley 822 art. 44 / Reglamento art. 33**, mezclar audio con `scripts/audio` (`-14 LUFS / -1 dBTP / LRA <= 6`) y exportar vía FFmpeg (`1080×1920`, `30 fps`, `H.264`).
3. **Toma B — Pieza 2 · Jueves 31/12 (`D11 · T4` carrusel de 6 láminas, 5 min):** Tomar 1 foto limpia con **iPhone 11** de **S23 Ultra + iPad Pro** sobre mesa clara junto a un cuaderno apartado (`"pantalla real · negocio de ejemplo"`). Integrar en la Lámina 1 con capa oscura `40–60%` y renderizar las **6 láminas** (`4:5` IG/FB `1080×1350` + `9:16` TikTok `1080×1920`, `10–20` palabras máx./lámina, contraste `>= 4.5:1`, margen seguro `120 px`).
4. **Toma C — Pieza 3 · Sábado 02/01/2027 (`D1 · T2` + prueba física real, 10 min):** Grabar 2 tomas cortas (`3.5–4 s` útiles) con **iPhone 11** sobre mesa clara: manos contando billetes de córdobas + ingresando el monto en **arqueo ciego** en **S23 Ultra** (`"pantalla real · negocio de ejemplo"`). Componer en Remotion con apertura cinética `frame === 0` (condicional **`si`** + rotulado de ejemplo hipotético), mezclar audio con `scripts/audio` y exportar vía FFmpeg (`1080×1920`, `30 fps`, `H.264`).
5. **Programación en lote antes del 28/12:**
   - Programar las 3 piezas en **Meta Business Suite** (IG + FB) y **TikTok Studio Web**.
   - Verificar que el mensaje automático de **WhatsApp Business** siga activo hasta el 03/01/2027.

---

## 5. Seguimiento semanal y cierre de diciembre

> Registrar **hora exacta CST** y **confounds festivos** en [registro_publicaciones.md](./registro_publicaciones.md) para el corte del lunes **04/01/2027** (donde se evalúa el cierre de la prueba de horario IG/FB de Semanas 8 y 9).

| Fecha | Hora exacta CST (obligatoria) | Pieza | Red | Confound / Nota | DMs / WhatsApp | Demos agendadas |
|---|---|---|---|---|---|---|
| Martes 29/12 | `6:30 PM (programar)` | Inventario físico 31/12 (`Kardex`) | TikTok / IG / FB | Pre-Fin de Año | `n/d` | `n/d` |
| Jueves 31/12 | `6:30 PM u 11:30 AM–12:30 PM (definir y anotar)` | Checklist arrancar 2027 (`Enero`) | TikTok / IG / FB | **Confound festivo: Fin de Año** | `n/d` | `n/d` |
| Sábado 02/01/2027 | `6:30 PM (programar)` | Descuadre `C$80/día → C$28.800` (`Arqueo`) | TikTok / IG / FB | Arranque 2027 | `n/d` | `n/d` |

---

## 6. Briefs de producción

| Pieza | Brief | Estado |
|---|---|---|
| **Martes 29/12 · Inventario físico 31/12 (`D5 · T1`)** | [creative_production_brief_martes29_inventario_cierre_v1.0.md](./briefs/creative_production_brief_martes29_inventario_cierre_v1.0.md) | **Listo para grabar** (rodaje físico `T1` Toma A · 15 min · iPad Pro Kardex + conteo) |
| **Jueves 31/12 · Checklist 2027 (`D11 · T4`)** | [creative_production_brief_jueves31_checklist_2027_v1.0.md](./briefs/creative_production_brief_jueves31_checklist_2027_v1.0.md) | **Listo para grabar** (foto real S23/iPad Toma B · 5 min + 6 láminas `4:5`/`9:16`) |
| **Sábado 02/01/2027 · Descuadre C$80/día (`D1 · T2`)** | [creative_production_brief_sabado02_arqueo_2027_v1.0.md](./briefs/creative_production_brief_sabado02_arqueo_2027_v1.0.md) | **Listo para grabar** (close-up físico billetes/S23 Toma C · 10 min + cinético) |
