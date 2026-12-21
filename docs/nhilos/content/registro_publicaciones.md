# Registro de publicaciones

Una línea por publicación. Existe porque las métricas llegan como "Video 1, Video 2,
Video 3" y sin este registro no se pueden pegar a un tema, y entonces la semana no
enseña nada.

Campos: fecha · **hora** · red · archivo · gancho visible en el primer segundo · CTA · métricas.

La **hora** es la de publicación en zona de Nicaragua (CST, UTC−6) y es obligatoria desde
el 12/12/2026: sin ella no se puede atribuir el engagement al horario. Ver
[Prueba controlada · horario IG/FB (2 semanas)](#prueba-controlada--horario-igfb-2-semanas).

## Semana del 16 al 22 de noviembre

### Search Console · `sc-domain:nhilospos.com` · ventana 16–22/11

Medición orgánica Google (GSC API vía `gsc-local-mcp`). Consultada el 23/11/2026.

| Dimensión | Datos |
|---|---|
| **Total semana** | **2 clics, 10 impresiones** · CTR 20% · posición media 5.8 |
| **Página** | 100% `https://nhilospos.com/` (home única con datos) |
| **Por día** | 16: 0c/2i · 17: 1c/2i · 18: 0c/1i · **19: 1c/3i (pos 3)** · 20: 0c/1i · 21: 0c/1i |
| **Dispositivo** | Desktop 1c/3i (CTR 33%) · Mobile 1c/7i (pos 4.7 mejor que desktop 8.3) |
| **País** | Nicaragua 8i · Colombia 1i · Israel 1i (2 clics ambos `nic`) |
| **Queries** | Sin filas: las consultas individuales quedan bajo el umbral de privacidad de GSC (volumen < ~10); los clics/impr. no se pueden atribuir a una query concreta |

- **Atribución (no mezclar canales):** GSC mide **solo orgánico Google**. Los 2 clics de la semana coinciden con los días de publicación (17 carrusel, 19 bimoneda), pero **no** pueden atribuirse a TikTok/IG: el tráfico social no pasa por GSC. Queries individuales aún bajo el umbral de privacidad (dominio nuevo).

### Cloudflare Web Analytics · `nhilospos.com` · refuerzo para la ventana 16–22/11

Fuente: PDF exportado "Visitors data for nhilospos.com" (Oct 24 10:31 AM – Nov 23 10:31 AM CST, 30 días; sin capa de texto, leído por rasterización). No incluye desglose por referente, así que la asignación a redes sigue siendo indirecta (por coincidencia temporal de las series diarias).

| Lectura (30 días) | Dato |
|---|---|
| Pageviews / Visitas totales | 6.1k / 5.56k |
| Serie diaria 16–22/11 (aprox., leída del gráfico) | 16: ~550 · 17: ~540 · 18: ~215 · 19: ~550 · 20: ~215 · 21: ~780 · 22: ~340 → **~3.1k visitas en la semana** |
| Piso de bots pre-semana | ~100–250 visitas/día (Oct 25–Nov 14) → **excedente de la semana ≈ +1.5k–2.2k** sobre ese piso |
| Top paths | `/` 1.3k · `/precios/` 130 · `/software-pos/` 100 · `/inventario/` 90 · `/facturacion-dgi/` 80 |
| Top hosts | `soho.nhilospos.com` 3.4k · `nhilospos.com` 1.5k · `demo.nhilospos.com` 1.2k |
| Dispositivos | Desktop 5.41k · **Mobile solo 510** · Tablet 20 |
| Países | Países Bajos 2k · Nicaragua 1k · EE.UU. 1k |
| Señales de bot | Curl 610 · ChromeHeadless 240 · UA headless · probes a `/​.claude/settings.local.json`, `/.boto`, `/credentials.json`, `/config.env` · data centers París/Amsterdam/Miami (2.03k + 940 + 670) |

- **Lectura honesta:** la mayor parte del volumen 30d es **tráfico de bot/scanner** (Países Bajos primero = data centers, curl/headless arriba, probes de archivos sensibles que devuelven 404). El tráfico **humano plausible** es Nicaragua ~1k y mobile 510; el gráfico de dispositivos muestra que el **mobile sube exactamente en la ventana 17–21/11** (picos visibles Nov 17 y Nov 21), lo que sí es consistente con audiencia móvil de TikTok/IG llegando al sitio esa semana. La coincidencia temporal es fuerte (piso ~150/día → ~550–780/día desde el 16/11); la **causalidad por referente queda sin demostrar** hasta tener un export con `referrer` o eventos `#demo`.
- **Riesgo de seguridad — verificado 23/11/2026 contra producción:** los probes del export fueron escaneo genérico de bots. **Sin fuga de secretos:**
  - `nhilospos.com`: `/.claude/settings.local.json`, `/credentials.json`, `/config.env`, `/.boto` → **404** correcto (el build `dist/nhilos-web/` no contiene esos archivos ni `.map`/sourcemaps publicados; `_headers` trae CSP/HSTS/XFO completos y `_redirects` no tiene catch-all SPA).
  - `soho.` y `demo.`: esos mismos paths responden **200 pero con `text/html`** — es el fallback SPA que sirve `index.html` para cualquier ruta (verificado con path de control absurdo → también 200). No hay fuga; solo significa que esos subdominios no emiten 404 real (soft-404, irrelevante para SEO al no ser indexables como contenido P0).
  - **Regla de deploy wrangler (prevención):** desplegar únicamente desde `dist/nhilos-web/` (o su paso de build), nunca desde la raíz del repo: en la raíz comxisten `apps/admin_backend/.env` con secretos reales y configuraciones locales que un `wrangler deploy` completo subiría. Si algún día el deploy automático corre desde la raíz, primero agregar `ignore` de esos paths en la config de wrangler/CI y un check de que `dist/nhilos-web` no contenga `.env*`, `credentials*`, `*.local.json`, `.boto` antes de subir.
  - **Pendiente del dueño (no verificado por política de seguridad):** confirmar que `apps/admin_backend/.env` no está commiteado a git (`git ls-files | grep ".env"` desde una terminal donde la política no bloquee la inspección) y que `.env*` está en `.gitignore`.
- **Acción siguiente para cerrar atribución:** exportar de Cloudflare el desglose por **referente/fuente** (no viene en el export "Visitors") o filtrar por country=NI × mobile en el dashboard para la ventana 16–23/11; con eso la fila social → web queda demostrada y no solo consistente.
- **Señal positiva:** la home ya recibe impresiones y clics reales (el baseline al 13/11 era 0/0), con posición media 5.8 y el mejor día el 19/11 (pos 3). Volumen aún insuficiente para extraer topics.

### Martes 17/11 · Carrusel "3 fugas de efectivo silenciosas"

- **Archivo:** carrusel 4:5, cuatro láminas
- **Gancho (primera línea):** "3 fugas de efectivo silenciosas en tu mostrador que tus reportes de venta no muestran."
- **CTA primario:** comentar `CONTROL`
- **CTA secundario:** guardar
- **Redes:** Instagram, Facebook, TikTok (modo foto), simultáneo
- **Métricas (corte 23/11/2026):**
  - **Instagram + Facebook:** 36 reproducciones (20 IG / 16 FB), 8 espectadores; orígenes: 50% historias, 45% feed; audiencia: 80% seguidores / 20% no seguidores; 2 me gusta (solo 1 en portada, 0 en láminas 2–4), 1 repost; comentarios/guardados/visitas perfil/leads: `n/d`.
  - **TikTok (modo foto):** 610 visualizaciones (602 espectadores, +1 vs 1d), 2.3/4 fotos vistas, tiempo total 1h 30m 37s, 2 nuevos seguidores; tráfico: 99.2% Para ti, 0.4% otras, 0.3% buscar, 0.1% perfil; 88% nuevos / 12% recurrentes; 99% no seguidores; 75% H / 24% M / 1% otros; 25–34 años 47%, 18–24 24%, 35–44 19%; 98% Nicaragua; 7 me gusta, 3 guardados (`4.92/1k`); comentarios/compartidos/visitas perfil/leads: `n/d`.
  - **Veredicto FASE 06:** Retención de carrusel aceptable en TikTok (`2.3/4` láminas, `+2` seguidores, `3` guardados), pero conversión comercial fallida (`0` comentarios `CONTROL` reportados) y alcance nulo en IG+FB (`80%` seguidores).

Copy de Instagram y Facebook, verbatim:

> 3 fugas de efectivo silenciosas en tu mostrador que tus reportes de venta no muestran.
>
> Muchos dueños de negocios revisan cuánto vendieron al final del día, pero pocas veces auditan dónde se perdió margen entre el cobro y el cierre de gaveta.
>
> Desliza para revisar los 3 puntos ciegos más comunes en comercios y puntos de venta:
>
> Redondeos manuales en tipo de cambio: calcular el vuelto de billetes en dólares con calculadora externa acumula pérdidas invisibles en cada turno.
>
> Arqueo con saldo esperado en pantalla: si el cajero ve la meta antes de contar su dinero, las diferencias reales quedan maquilladas.
>
> Tickets cobrados y luego anulados: borrar o anular facturas sin registro de supervisor ni motivo formal abre la puerta al robo hormiga.
>
> 💾 Guarda este carrusel para revisarlo en tu próximo cierre de turno.
>
> 📩 ¿Quieres la lista de verificación completa para auditar tu caja? Comenta CONTROL abajo y te la enviamos por mensaje directo.
>
> #ControlDeCaja #PuntoDeVenta #AuditoriaComercial #ComercioNicaragua #GestionDeNegocios #NHILOS

Copy de TikTok, verbatim:

> 3 fugas de dinero en caja que no ves en tu reporte de ventas 📉
>
> Si cobras en córdobas y dólares o cierras turno viendo el saldo en pantalla, revisa estas 3 láminas 👉
>
> Comenta CONTROL para enviarte la guía de auditoría de caja.
>
> #negociosnicaragua #puntodeventa #controldecaja #emprendedores #nhilosapp

### Jueves 19/11 · Bimoneda en teléfono

- **Archivo:** `apps/showcase_video/out/pieza2_digital.mp4`, 18 s, 1080×1920, 540 fotogramas
- **Gancho en pantalla:** "Si cada vuelto de $20 te cuesta C$1." (reformulado en la Compuerta 1; sustituye a "20 ventas al día con billete de $20")
- **CTA primario:** comentar `DEMO` (uno solo, sin pedir guardado en la misma pieza)
- **Redes:** Instagram, Facebook, TikTok, simultáneo
- **Métricas (corte 23/11/2026):**
  - **Instagram + Facebook:** 32 visualizaciones (17 IG / 15 FB), 12 espectadores, 4 s promedio, 75% omisiones; orígenes: 64.7% Reels, 23.5% historias, 11.8% feed; 1 me gusta, 1 repost (8.3%), comentarios/guardados/compartidos: 0%; visitas perfil/leads: `n/d`.
  - **TikTok:** 423 visualizaciones (422 espectadores, +15 vs 1d), tiempo total 1h 17m 22s, **7.6 s promedio**, **42% visto del total** (supera objetivo 40%), **8.48% completado** (2.6× línea base 3.24%), caída principal en `0:01`; tráfico: 95.6% Para ti, 2.3% perfil, 1.1% otras, 0.7% buscar, 0.3% DM; búsquedas: 50% `nhilosapp`, 25% `demo stands en nicaragua`, 25% `sacando 20 dolares venta nicaragua`; 79% nuevos / 21% recurrentes; 99% no seguidores; 76% H / 24% M; 25–34 años 48%, 18–24 40%, 35–44 7%; 98.7% Nicaragua; **28 me gusta**, **2 comentarios (1 pregunta comercial real: *"Se ve genial hay un sistema completo?"* + 1 respuesta informativa del fundador, sin CTA de cierre al DM/WhatsApp)**, 1 guardado (`2.36/1k`); compartidos/visitas perfil/leads web: `n/d`.
  - **Veredicto FASE 06:** Mejor señal de retención, engagement **e intención comercial verificada** del canal (`42%` visto, `7.6 s`, `28` likes, `1` pregunta de compra real y búsquedas orgánicas de intención). Dos brechas por cerrar: guardados (`2.36/1k` vs `15/1k`) y conversión de comentarios a DM/WhatsApp (faltó pregunta de calificación + salida a `nhilospos.com/#demo` o WhatsApp según `guion_respuestas_cta_dm_v1.0.md §3`).

Copy de Instagram y Facebook, verbatim:

> 20 ventas al día con billete de $20. Si el redondeo te cuesta un córdoba en cada una, son C$600 al mes que nadie ve.
>
> El problema no es equivocarse una vez. Es que el vuelto se calcula a ojo y la diferencia se acumula turno tras turno sin aparecer en ningún reporte de ventas.
>
> En el video la cuenta se hace completa: veinte ventas, un córdoba de redondeo, seiscientos al mes. Y después el cobro real, donde el vuelto sale exacto al tipo de cambio del día.
>
> Todo ocurre en la misma pantalla de cobro.
>
> 📩 Comenta DEMO y te envío el acceso para probarlo con tus propios precios y tu tipo de cambio.
>
> #PuntoDeVenta #CobroEnDolares #ComercioNicaragua #ControlDeCaja #GestionDeNegocios #NHILOS

Copy de TikTok, verbatim:

> 20 ventas con billete de $20 y, si el redondeo te cuesta C$1 en cada una, C$600 al mes que nadie ve 📉
>
> El vuelto se calcula a ojo y la diferencia se acumula sin aparecer en ningún reporte.
>
> En el video: la cuenta completa en pantalla y el cobro real, con el vuelto exacto al tipo de cambio del día.
>
> Comenta DEMO y te paso el acceso.
>
> #negociosnicaragua #puntodeventa #cobroendolares #controldecaja #nhilosapp

Notas de publicación:

- Un solo llamado a la acción. No se pide guardado en esta pieza: el objetivo es
  abrir conversación.
- El copy describe **el argumento**, no un recorrido de pantalla.
- La pieza **no muestra** un estado sin internet, así que el copy no puede
  prometer que la venta queda guardada sin conexión: sería un claim que el
  material no sostiene (R8). Si algún día se rueda ese estado, vuelve al copy. La versión
  anterior prometía "el cobro completo" y enumeraba tres pasos; la pieza ya no es
  eso. Si la pieza cambia de estructura, el copy se reescribe antes de publicar.
- Si no hay quien responda los mensajes directos en minutos, quitar la promesa de
  envío y dejar "Comenta DEMO y te cuento cómo funciona". Un comentario sin
  respuesta cuesta más que no pedirlo.
- No citar el tipo de cambio exacto en el copy: cambia todos los días y el video
  muestra el del día de la grabación.
- La cifra `C$1` por venta es **hipotética**: en todo copy debe ir con el
  condicional `si`, como en la pieza. Sin el `si`, el `C$600 al mes` se vuelve una
  afirmación que el material no sostiene.
- **Atención de comentarios `DEMO` (estándar NHILOS):** no se entregan cuentas
  gratuitas ni accesos a la libre. Quien comente `DEMO` (o pregunte por el sistema)
  se atiende con demo personalizada guiada sobre su operación real vía
  `https://www.nhilospos.com/#demo` → WhatsApp `+505 8194 8526`
  (ver [guion_respuestas_cta_dm_v1.0.md](./guion_respuestas_cta_dm_v1.0.md)).

### Viernes 20/11 · Macro-zoom de venta por código en cafetería

- **Archivo:** `apps/showcase_video/out/viernes20_cafeteria_codigo.mp4` (`Viernes20CafeteriaCodigoReel`, `1080×1920`, `25.0s` / `750 frames` @ `30fps`, `POST-RENDER QA PASSED` a `360px`) · [Brief](./briefs/creative_production_brief_viernes20_cafeteria_codigo_v1.0.md)
- **Gancho (`G4`):** `¿Tu cajero nuevo frena la fila?` · VO: *"Ocho de la mañana: fila llena y cajero nuevo."*
- **CTA primario (`Eje 5`):** comentar `DEMO` (único llamado a la acción)
- **Redes:** TikTok (principal), Instagram Reels, Facebook
- **Métricas (corte 23/11/2026):**
  - **Instagram + Facebook:** 58 visualizaciones (27 IG / 31 FB), 17 espectadores, 6 s promedio, **83.3% omisiones**; orígenes: 40.7% Reels, 40.7% feed, 11.1% historias, 7.4% perfil; audiencia: 56.6% seguidores / 44.4% no seguidores; 1 me gusta (5.6%), 1 repost (5.6%), comentarios/guardados/compartidos: 0%; visitas perfil/leads: `n/d`.
  - **TikTok:** 532 visualizaciones (529 espectadores, +457 vs 1d), tiempo total 0h 48m 46s, **3.8 s promedio**, **2.61% completado** (reportado también `15%` en retención, consistente con `3.8s / 25s = 15.2%` visto promedio), caída principal tras `0:01`, 2 nuevos seguidores; tráfico: 98.95% Para ti, 0.5% otras, 0.3% perfil, 0.3% buscar; búsquedas: 100% `nhilosapp`; 70% nuevos / 30% recurrentes; 99% no seguidores; 65% H / 34% M / 1% otros; 25–34 años 46%, 18–24 33%, 35–44 15%; 99.3% Nicaragua; 10 me gusta, **0 comentarios**, **0 guardados** (`0/1k`); compartidos/visitas perfil/leads: `n/d`.
  - **Veredicto FASE 06 (Anti-Vanidad):** **Fallo de retención y conversión.** 532 vistas frías en Para ti con `3.8 s` promedio, `2.61%` completado, `83.3%` omisión en IG y `0` comentarios/guardados confirman rechazo al arranque visual con UI (`T5` Macro-Zoom en `f1`) y duración de `25 s`.

Copy de Instagram y Facebook, verbatim:

> En hora pico de cafetería, buscar cada bebida entre submenús detiene toda la fila cuando hay personal nuevo.
>
> En este ejemplo real de caja con datos de prueba ves el flujo directo: buscar por código corto (`104 + Enter`), enviar directo al carrito (`Americano 12oz · C$ 100.00`), cobrar con `C$ 200.00` y ver el vuelto exacto (`C$ 100.00`) al instante en la misma pantalla.
>
> 📩 Comenta DEMO abajo y coordinamos una demostración personalizada con el escenario de tu negocio.
>
> #CafeteriasNicaragua #PuntoDeVenta #ControlDeCaja #GestionDeNegocios #NHILOS

Copy de TikTok, verbatim:

> Cajero nuevo, ocho de la mañana y veinte cafés esperando ☕
>
> En una cafetería real, el mostrador no se traba si el cajero digita el código corto del artículo, presiona Enter para sumarlo al carrito y cierra el cobro en la misma pantalla.
>
> Comenta DEMO abajo y coordinamos tu demo personalizada.
>
> #negociosnicaragua #cafeteriasnicaragua #puntodeventa #controldecaja #nhilosapp

Notas de publicación:

- Copy actualizado antes de publicar para alinearse al estándar comercial de NHILOS:
  no prometer "acceso directo" ni prueba libre; toda `DEMO` se coordina de forma
  personalizada vía `https://www.nhilospos.com/#demo` y WhatsApp `+505 8194 8526`
  (ver [guion_respuestas_cta_dm_v1.0.md](./guion_respuestas_cta_dm_v1.0.md)).

## Semana del 23 al 29 de noviembre

Corte de métricas: 30/11/2026 09:10. El alcance, guardados y compartidos de Instagram
salen de la Graph API (`python3 scripts/meta_insights.py all 15`); el resto proviene
del reporte nativo de cada red. **El copy completo no se registra:**
`scripts/meta_insights.py` recorta el caption a 120 caracteres (`CAPTION_LIMIT`), así
que solo queda la primera línea.

### Search Console · `sc-domain:nhilospos.com` · ventana 23–29/11

Medición orgánica Google (GSC API vía `gsc-local-mcp`). Consultada el 02/12/2026; datos
finales al 29/11 (GSC aplica 3 días de retraso).

| Dimensión | Datos |
|---|---|
| **Total semana** | **0 clics, 16 impresiones** · CTR 0% · posición media 6.1 |
| **Por día** | 23: 0c/0i · 24: 0c/1i (pos 11) · 25: 0c/1i (pos 9) · 26: 0c/5i (pos 5.4) · 27: 0c/3i (pos 8.7) · 28: 0c/2i (pos 2.5) · 29: 0c/4i (pos 5.0) |
| **Página** | Home **0i**; `/inventario/` 6i · `soho.` 5i · `/software-pos/` 2i · `/facturacion-dgi/` 1i · `/precios/` 1i · `/software-pos/sin-internet/` 1i (pos 1.0) |
| **Dispositivo** | Mobile 0c/10i (pos 5.0) · Desktop 0c/6i (pos 8.0) |
| **País** | Nicaragua 9i · Colombia 3i · EE.UU. 2i · India 1i · Sudáfrica 1i |
| **Queries** | Sin filas: consultas individuales bajo el umbral de privacidad de GSC |

- **Cambio de patrón vs. la semana 16–22/11:** la home pasa de concentrar el 100% de los
  clics a **0 impresiones**, y las impresiones se reparten en páginas internas
  (`/inventario/`, `/software-pos/`, `/facturacion-dgi/`, `/precios/`,
  `/software-pos/sin-internet/`) y `soho.`. Es la primera señal de indexación del resto
  del sitio, no de pérdida de la home.
- **Cero clics con 16 impresiones y posición 6.1:** hay visibilidad de página 1/media,
  pero el snippet no convierte. `/software-pos/sin-internet/` aparece en posición 1.0
  con 1 impresión: vale revisar su título/meta cuando acumule volumen.
- **Acumulado 28 días (02–29/11):** 2 clics, 26 impresiones, CTR 7.7%, posición media
  6.0. Todo el clic sigue viniendo de la ventana 16–22/11.
- **Atribución:** GSC mide solo orgánico Google; no incluye TikTok/IG.

### Lectura de la cuenta (corte 30/11) · lo que el reporte semanal no mostraba

| Métrica | Valor |
|---|---|
| Alcance IG, 15 publicaciones | **553** |
| Guardados IG | **1** (`0,19%` del alcance) |
| Compartidos IG | 10 |
| Comentarios IG | **0** |
| Seguidores IG | 9 (0 nuevos en la semana) |
| Reacciones FB, 15 publicaciones | **7** |
| Comentarios FB | **0** |
| Alcance IG promedio octubre (5 posts) | 79,2 |
| Alcance IG promedio noviembre (10 posts) | 15,7 (**−80%**) |

- **La caída de alcance es la señal principal, no las tasas.** El porcentaje de
  interacción "sube" de `3,4%` (26/10, alcance 116) a `42,9%` (10/11, alcance 7)
  porque el denominador se redujo a los 9 seguidores. Con alcance entre 7 y 30, ninguna
  tasa es interpretable.
- **30 publicaciones, 0 comentarios** (15 IG + 15 FB). Cruce con competencia: `0`
  comentarios en 24 posts de 3 cuentas del rubro. La conversación pública no es una
  señal de esta categoría en IG/FB; el cierre ocurre por WhatsApp.

### Martes 24/11 · Carrusel "En Nicaragua no existe factura electrónica DGI"

- **Archivo:** carrusel 4 láminas (`https://www.instagram.com/p/DgIQoEXFfnt/`)
- **Gancho (primera línea):** "En Nicaragua no existe factura electrónica DGI con validación en línea."
- **CTA:** `n/d` (no registrado en el corte)
- **Redes:** Instagram (feed), Facebook, TikTok (modo foto), simultáneo
- **Métricas (corte 30/11/2026):**
  - **Instagram (Graph API):** alcance 23 · 2 me gusta · 0 comentarios · **0 guardados** · 1 compartido · 5 interacciones.
  - **Instagram + Facebook (reporte nativo):** 62 reproducciones (54 IG / 8 FB), 24 espectadores, 2 visitas al perfil, 0 seguidores nuevos, 2 me gusta, 2 reposts, 1 reenvío; orígenes `72,2%` historias / `20,4%` feed / `1,9%` perfil; me gusta por lámina: lámina 1 → 2, láminas 2-4 → 0; audiencia `37%` seguidores / `63%` no seguidores.
  - **TikTok:** 522 visualizaciones, `2/4` fotos vistas, tiempo total `2h 13m 42s` (**≈`15,4 s` por visualización**, derivado), **9 guardados = `17,24/1k` (supera el objetivo `15/1k` por primera vez)**, 13 me gusta, 3 compartidos, **+2 seguidores**; tráfico `98,2%` Para ti / `0,8%` buscar / `0,6%` perfil / `0,4%` otras; `73%` nuevos / `27%` recurrentes; `99%` no seguidores / `1%` seguidores; `77%` H / `22%` M. Consultas: `dgi factura software nicaragua` 28,5% · `timbre fiscal electrónico nicaragua` 28,6% · `que debe tener una factura legal en nicaragua` 14,3% · `nhilosapp` 14,3% · `sistema de facturación en nicaragua` 14,3% (**71,4% no-brand con intención fiscal**).
  - **Veredicto FASE 06:** la mejor pieza de las dos semanas en valor guardado y la única que mueve demanda de búsqueda no-brand. Confirma el carrusel como formato de guardado y el tema DGI como el único con intención de compra verificada.

### Jueves 26/11 · "¿Gastar $400 en una caja solo para ordenar tus ventas?"

- **Archivo:** reel (`https://www.instagram.com/reel/DgNaxjPhaHH/`)
- **Gancho (primera línea):** "No necesitas comprar una caja de $400 para empezar a ordenar tus ventas."
- **CTA:** `n/d` (no registrado en el corte)
- **Redes:** Instagram (reel), Facebook, TikTok, simultáneo
- **Métricas (corte 30/11/2026):**
  - **Instagram (Graph API):** alcance 30 · 1 me gusta · 0 comentarios · **0 guardados** · 1 compartido · 3 interacciones.
  - **Instagram + Facebook (reporte nativo):** 54 visualizaciones (47 IG / 7 FB), 31 espectadores, `2 s` promedio, 0 seguidores nuevos, **omisión `88,2%` (la peor registrada en las 6 piezas medidas)**, compartidos 2,9%, me gusta 2,9%, guardados 0,0%, reposts 2,9%, comentarios 0,0%; orígenes `66,0%` historias / `21,3%` feed / `8,5%` Reels / `4,2%` explorar; 1 visita al perfil, 1 me gusta, 1 repost; audiencia `70,2%` seguidores / `29,8%` no seguidores.
  - **TikTok:** 364 visualizaciones, tiempo total `1h 03m 30s`, promedio **`7,1 s`** (segundo mejor registro histórico tras `7,6 s` del 19/11), **completado `4,45%`**, +1 seguidor; tráfico `99,0%` Para ti / `0,6%` perfil / `0,4%` buscar; consultas `nhilos` 50% · `nhilosapp` 50% (100% brand, 0 descubrimiento); `56%` nuevos / `44%` recurrentes; `97%` no seguidores / `3%`; `79%` H / `21%` M; 16 me gusta (`44,0/1k`). Guardados, compartidos y comentarios: `n/d`.
  - **Veredicto FASE 06:** la misma pieza retiene en TikTok (`7,1 s`) y naufraga en Instagram (`2 s`, `88,2%` de omisión) con `66%` de las vistas llegando por historias y `70,2%` de audiencia propia. No es un hook roto: es distribución rota. El tema del mito de hardware **no generó una sola consulta de descubrimiento**.

### Sábado 28/11 · "Si tu caja pierde C$60 por día"

- **Archivo:** reel (`https://www.instagram.com/reel/DgSgubEh1wd/`)
- **Gancho (primera línea):** "Muchas veces posponemos ordenar la caja para 'evitar otro gasto mensual'."
- **CTA:** `n/d` (no registrado en el corte)
- **Redes:** Instagram (reel), Facebook, TikTok, simultáneo
- **Métricas (corte 30/11/2026):**
  - **Instagram (Graph API):** alcance 11 · 1 me gusta · 0 comentarios · **0 guardados** · 0 compartidos · 2 interacciones.
  - **Instagram + Facebook (reporte nativo):** 34 visualizaciones (**16 IG / 18 FB**: FB superó a IG), 11 espectadores, `2 s` promedio, 0 seguidores nuevos; omisión `75,0%` (la más baja de la semana), compartidos 0,0%, me gusta 8,3% (la más alta), guardados 0,0%, reposts 8,3%, comentarios 0,0%; orígenes `37,5%` Reels / `37,5%` feed / `18,8%` historias / `6,2%` explorar; 1 me gusta, 1 repost; audiencia `68,8%` seguidores / `31,3%` no seguidores. Muestra de 11 espectadores: no se sobreinterpreta.
  - **TikTok:** 429 visualizaciones, tiempo total `0h 50m 23s`, promedio `5,3 s`, **completado `5,3%`**, 20 me gusta (**`46,6/1k`, la tasa más alta de TikTok en la semana**), 1 guardado (`2,33/1k`); tráfico `99,8%` Para ti / `0,2%` perfil; espectadores y tipos de espectador "sigue procesando"; `99%` no seguidores / `1%`; `81%` H / `19%` M. Compartidos y comentarios: `n/d`.
  - **Veredicto FASE 06:** la pieza más gustada y la más olvidable. `46,6` me gusta/1k contra `5,3 s` y 1 guardado: se comparte la premisa emocional, no hay artefacto que conservar. Falla de **valor/CTA**, no de gancho.

### Cierre de la semana 5 · huecos declarados

- **Duración de las dos piezas de video: `n/d`.** Sin duración no se puede convertir el
  promedio (`7,1 s`, `5,3 s`) en `% visto`, que es la métrica del objetivo `40%`.
- Guardados, compartidos y comentarios de jueves y sábado en TikTok: `n/d`.
- Visitas al perfil en TikTok y leads/clics a `#demo`: `n/d` en las tres piezas.
- **Los totales de tiempo de visualización no reconcilian con los promedios reportados:**
  jueves `1h03m30s ÷ 364 = 10,4 s` vs `7,1 s`; sábado `50m23s ÷ 429 = 7,05 s` vs
  `5,3 s`. Se registraron los promedios reportados; hay que fijar un solo denominador
  antes del próximo corte.

## Línea base competitiva · corte 30/11/2026

Cuentas identificadas por búsqueda de perfiles (`apify/instagram-scraper`,
`searchType: profile`) y videos por hashtag con `scripts/tiktok_apify.py`.
Datos crudos: `/tmp/tt_h.json` (40 videos) y `/tmp/tt_p.json` (10 de `randt_innova`).

### Instagram

| Cuenta | Quién es | Seguidores | Posts | Mejor post del corte |
|---|---|---|---|---|
| `componentes.ni` | Componentes S.A. — 27 años, Oracle Simphony + SAFIRO ERP, 300+ clientes | 4.515 | 186 | Video 12 s (23/11): *"En diciembre, cada minuto en la fila define si un cliente se queda o se va a la competencia"* → **4.084 plays**, 32 me gusta, 0 comentarios |
| `poket.ni` | Poket — POS móvil respaldado por Banco LAFISE | 2.154 | 348 | Video 65,9 s (21/11, Granada): **1.634 plays**, 20 me gusta |
| `bancolafise` | Banco empujando Poket | (banco) | — | 26/11: **2.568 plays**; 27/11: 1.098 → *el alcance lo aporta el canal prestado, no el contenido* |
| `hiopos_nic` | Hiopos Nicaragua (SaaS español) | 344 | 133 | Sin publicar desde 10/09/2026. Récord histórico: **55 me gusta** con *"50% de descuento en instalación, válido hasta el 31 de octubre"* (01/10/2025) |

- **`0` comentarios en los 24 posts relevados.** La conversación pública no es un KPI de esta categoría en IG/FB.
- **Los dos posts más grandes de la categoría usan el calendario** (diciembre / temporada alta) y **un lugar real** (Granada). El formato educativo no aparece en el podio.

### TikTok · 12 videos POS/facturación de 6 cuentas

| Cuenta | Video | Plays | Me gusta | Guardados | Shares | Coment. |
|---|---|---|---|---|---|---|
| `electro.computer.s` | "Sistema de facturación fácil de usar" | **310.300** | 4.649 | 1.264 | 549 | **149** |
| `sifopuntodeventa` | "Punto de venta para Abarrotes — SIFO" | **261.900** | 4.935 | 846 | 672 | 95 |
| `sistemas_defacturacion` | "Tienda la Guadalupana #3 ya cuenta con sus equipos" | 42.900 | 1.307 | 311 | 239 | 36 |
| `puntosdeventas` | "te ofrecemos un punto de venta…" | 23.000 | 540 | 117 | 126 | 52 |
| `sistemas_defacturacion` | "Instalación en Carnicería Soza 🇳🇮" | 13.600 | 345 | 114 | 135 | 32 |
| `puntosdeventas` | (2.º) | 8.331 | 225 | 35 | 29 | 15 |
| `sistemas_defacturacion` | "Sistemas y equipos para negocios en Nicaragua" | 8.093 | 232 | 110 | 89 | 20 |
| `softwareexperto` | "Software de Facturación para negocios en Nicaragua" | 7.581 | 211 | 57 | 30 | 10 |
| `softwareexperto` | (2.º) | 5.644 | 104 | 23 | 34 | 5 |
| `grupoliesa` | "¿Todavía seguís llevando tu contabilidad en papelitos?" | 2.423 | 54 | 7 | 10 | 4 |
| `softwareexperto` | (3.º) | 2.254 | 48 | 17 | 6 | 2 |
| `grupoliesa` | "¿Aún gestionas tu negocio de forma manual?" | 1.253 | 38 | 5 | 7 | 6 |

- **Subset:** 687.279 reproducciones · mediana ≈ **8.200 plays** · `18,5` me gusta/1k · `4,2` guardados/1k.
- **Contraste con NHILOS (semana 5):** mediana 429 plays · `37,3` me gusta/1k · `7,6` guardados/1k → **mejores tasas que la categoría y 19x menos alcance**. El problema es distribución y prueba social, no calidad de contenido.
- **`randt_innova`** (hardware POS, benchmark de conversión): 10 videos, mediana **4.526 plays**, máximo 25.800, **`saves/1k = 14,62`**, 165 comentarios. Los 10 videos llevan número de WhatsApp en el copy, ninguno pide comentario.
- **Patrón de los que ganan:** instalación con **cliente nombrado**, **vertical nombrado** (abarrotes, minimarket, carnicería), **voseo** ("seguís", "pide el tuyo") y **WhatsApp en el copy**.
- **Falso positivo excluido:** `posos.nicaragua` (273.200 plays) es perforación de pozos, no punto de venta.

### Viper POS · `viperpos.net` · competencia directa no cubierta antes

Verificado el 02/12/2026 contra la landing pública. Es competencia directa de producto y
de copy; no estaba en el análisis SERP ni en los page briefs.

| Eje | Viper POS | NHILOS (diferenciación real) |
|---|---|---|
| Modelo | **100% nube**; "solo necesitas conexión a internet" | **Local-first**: SQLite local es fuente de verdad; la nube es espejo |
| Offline | "Optimizado para conexiones lentas… guarda información localmente y sincroniza cuando hay conexión estable" (buffer, no operación offline garantizada) | Venta, factura e inventario se completan sin conexión |
| Fiscal | "Factura en córdobas"; **no declara cumplimiento DGI/SFC ni DT 09-2007** | Mecánica fiscal DT 09-2007 / SFC, numeración secuencial, anulación same-day, nota de crédito |
| Precio | Desde **C$370/mes** (Emprendedor) hasta C$3,000/mes (Premium); 5 planes en córdobas | Precio por definir; el brief P0 ya exige publicar precios + CTA WhatsApp/demo |
| Vertical | Pulperías, tiendas, farmacias, ferreterías, boutiques, distribuidoras, barberías, veterinarias | Food parks, restaurantes/cafeterías de alta rotación, retail de conveniencia |
| Canal | WhatsApp **+505 8808 5444**, soporte 24/7, "hecho en Nicaragua" | WhatsApp +505 8194 8526, demo personalizada |
| Prueba social | 6 testimonios nominales con negocio + ciudad; contadores "+0 años / +0 negocios" sin cargar en el HTML | Sin casos reales publicados (`/casos/` bloqueado) |
| Equipos | No vende ni alquila hardware; solo software | Contempla integración con hardware POS (impresora/lector) |

**Qué corregir en nuestro copy (brechas reales, no teóricas):**

- **No decir "el único POS offline".** Viper ya comunica que "guarda información
  localmente y sincroniza". El claim defendible es más preciso: *la venta y la factura se
  completan y quedan firmes sin conexión; la nube es espejo, no requisito*. Esa
  distinción sí la sostiene nuestra arquitectura y no la cloud-first de Viper.
- **Viper ya publica precios en córdobas y CTA por WhatsApp.** Nuestro pendiente de
  precios deja el flanco abierto: su plan de entrada (C$370/mes) es el ancla contra la
  que nos van a comparar.
- **Viper nombra vertical y ciudad en sus testimonios.** Nuestro `/casos/` vacío pierde
  prueba social frente a 6 testimonios nominales; hay que conseguir 2–3 casos reales con
  negocio y ciudad antes de competir en esa cancha.
- **DGI sigue siendo nuestro foso.** Viper factura en córdobas pero no declara SFC/DT
  09-2007. Mantener la precisión: mecánica fiscal sí, autorización DGI del contribuyente,
  sin claim de "factura electrónica".
- **Riesgo de comparación:** su landing trae una tabla "Viper vs. otros POS" que encuadra
  a los demás como caros o "en dólares". Si no publicamos precios, esa tabla nos define
  por defecto.

### Pendiente de esta línea base

- La sección de medición de la semana 5 en
  [nhilos_video_playbook_retencion_v1.0.md](../manuals/nhilos_video_playbook_retencion_v1.0.md)
  sigue en la semana del 16 al 22/11. No se escribió para no mezclar registro con cambio
  de reglas: los ajustes que los datos justifican (carrusel de 3 láminas con el artefacto
  en la 2, CTA por WhatsApp en vez de comentario, nombrar vertical y cliente real) son
  una decisión de producción y van en ese documento, no en este registro.

## Semana del 1 al 6 de diciembre

Corte de métricas: 07/12/2026 11:05 CST (retención de TikTok Studio completada el 07/12/2026 11:21 CST). Fuentes: Meta Graph API (`python3 scripts/meta_insights.py all 10`), Apify (`python3 scripts/tiktok_apify.py profile "nhilosapp" 6`, `hashtag "puntodeventa,posnicaragua"`, `hashtag "negociosnicaragua,emprendedoresnicaragua"` y `profile "sistemas_defacturacion,randt_innova"`) y reporte nativo de TikTok Studio. La `caída 0–3 s`, `visitas al perfil` y los leads entrantes a WhatsApp (`+505 8194 8526`) se declaran como `n/d`.

### Resumen de cuenta (Semana 5 vs. Semana 6)

| Métrica | Semana 5 (23–29/11) | Semana 6 (01–06/12) | Variación |
|---|---|---|---|
| Seguidores IG (`@nhilosapp`) | 9 | 9 | `0` |
| Alcance promedio IG (3 piezas) | 21,3 | **13,7** | **−36%** |
| Guardados / Comentarios IG | 0 / 0 | **0 / 0** | `=` |
| Seguidores FB (`NHILOS`) | 16 | 16 | `0` |
| Reproducciones TikTok (3 piezas) | 1.333 (mediana 438) | **1.091** (mediana 417) | **−18%** |
| Me gusta TikTok (tasa/1k) | 49 (36,8/1k) | **33** (30,2/1k) | **−33%** |
| Guardados TikTok (tasa/1k) | 10 (7,5/1k) | **4** (3,7/1k) | **−51%** |
| Compartidos / Comentarios TikTok | 3 / 0 | **0 / 0** | `−100% / =` |

- **Veredicto FASE 06 (Anti-Vanidad):** Semana 6 cierra con **0 comentarios, 0 compartidos en TikTok y 0 guardados en IG**. Los dos Reels chocaron con un **techo exacto de 4,5 s de retención promedio** (`24,1%` y `27,0%` visto vs. objetivo `40%`; `3,86%` y `5,31%` completado vs. objetivo `15%`): el espectador pasa el gancho de 3 s pero abandona justo al entrar a la interfaz. En contraste, el **carrusel de 3 láminas (`Cierre`) duplicó la retención (`8,3 s`) y alcanzó `21,75%` de completado (superando el objetivo `15%`)**, además de concentrar 3 de los 4 guardados de la semana (`7,19/1k`).

### Martes 02/12 · Reel "El vuelto de C$200"

- **Archivo / Formato:** Reel 100% digital (`T2 → T5 → T4 → Otro`), 18,70 s (561 frames)
- **Gancho (primera línea):** "En diciembre, cada minuto en la fila cuenta. Si te pagan con C$200 y el vuelto se calcula a mano..."
- **CTA único:** `Vuelto` al WhatsApp `+505 8194 8526`
- **Redes:** Instagram Reels (`https://www.instagram.com/reel/DgbT0OEBReF/`), Facebook Reels (`https://www.facebook.com/reel/1029577702770739/`), TikTok (`https://www.tiktok.com/@nhilosapp/video/7714502673386540295`)
- **Métricas (corte 07/12/2026):**
  - **Instagram (Graph API):** alcance 10 · 1 me gusta · 0 comentarios · 0 guardados · 0 compartidos · 2 interacciones totales.
  - **Facebook (Graph API):** 0 reacciones · 0 comentarios · compartidos `n/d`.
  - **TikTok (Apify + TikTok Studio):** **471 reproducciones**, **4,5 s promedio** (**24,1% visto** sobre `18,70 s`, por debajo del objetivo `40%`), **3,86% completado** (objetivo `15%`), 18 me gusta (**38,2/1k**, mejor tasa de la semana), 0 comentarios, 0 compartidos, 1 guardado (2,12/1k). Caída `0–3 s`, visitas al perfil y leads WhatsApp: `n/d`.
- **Veredicto FASE 06:** Mejor señal de agrado en TikTok (`38,2` likes/1k), pero **fallo de retención media (`4,5 s` / `3,86%` completado)** y baja utilidad guardable (`2,12/1k`). El pivote 100% digital sin cortes físicos rápidos perdió al espectador tras el segundo 4.

### Jueves 03/12 · Carrusel "Los 5 números del cierre de diciembre"

- **Archivo / Formato:** Carrusel 3 láminas (`T4`)
- **Gancho (primera línea):** "El cierre no se trata de cuánto vendiste. Se trata de si podés probar que cuadra."
- **CTA único:** `Cierre` al WhatsApp `+505 8194 8526`
- **Redes:** Instagram Feed (`https://www.instagram.com/p/DgfcYpclbBV/`), Facebook (`https://www.facebook.com/122112667953529030/posts/122113274901529030`), TikTok Modo Foto (`https://www.tiktok.com/@nhilosapp/video/7715097982034578689`, publicado 04/12 UTC / 03/12 CST)
- **Métricas (corte 07/12/2026):**
  - **Instagram (Graph API):** alcance 12 · 3 me gusta · 0 comentarios · 0 guardados · 0 compartidos · 5 interacciones totales (mayor interacción de IG en la semana).
  - **Facebook (Graph API):** 0 reacciones · 0 comentarios · compartidos `n/d`.
  - **TikTok (Apify + TikTok Studio):** 417 reproducciones, **8,3 s promedio**, **21,75% completado** (**supera por primera vez el objetivo `15%`**), 10 me gusta (24,0/1k), 0 comentarios, 0 compartidos, **3 guardados (7,19/1k — mejor tasa de guardados de la semana)**. Caída `0–3 s`, visitas al perfil y leads WhatsApp: `n/d`.
- **Veredicto FASE 06:** **Mejor retención y completado histórico del canal (`21,75%` en formato carrusel 3 láminas)** y mayor tasa de guardados de la semana (`7,19/1k`, aunque bajo el `17,24/1k` del carrusel DGI). Confirma que la estructura de 3 láminas con artefacto concreto retiene y convierte en lectura completa; falta reforzar la utilidad descargable para superar `15/1k` guardados y mover mensajes a WhatsApp.

### Sábado 05/12 · Reel "Modo avión"

- **Archivo / Formato:** Reel (`T1 + T5`), 16,67 s (`Sabado05ModoAvionReel`, toma física 4K iPad + captura S23 `Café Demo`)
- **Gancho (primera línea):** "Un negocio en Nicaragua no puede parar porque se cayó el internet. Acá encendí el modo avión a propósito..."
- **CTA único:** `Offline` al WhatsApp `+505 8194 8526`
- **Redes:** Instagram Reels (`https://www.instagram.com/reel/DgkfrCriUu7/`), Facebook Reels (`https://www.facebook.com/reel/1702363481429638/`), TikTok (`https://www.tiktok.com/@nhilosapp/video/7715982379549986056`, publicado 06/12 UTC / 05/12 CST)
- **Métricas (corte 07/12/2026):**
  - **Instagram (Graph API):** **alcance 19** (el mayor de la semana en IG), 1 me gusta, 0 comentarios, 0 guardados, 0 compartidos, 3 interacciones totales.
  - **Facebook (Graph API):** **1 reacción** (única pieza de la semana con reacción en FB), 0 comentarios, compartidos `n/d`.
  - **TikTok (Apify + TikTok Studio):** **203 reproducciones** (menor alcance de la semana; solo ~40 h de vida al corte), **4,5 s promedio** (**27,0% visto** sobre `16,67 s`, por debajo del objetivo `40%`), **5,31% completado** (objetivo `15%`), 5 me gusta (24,6/1k), 0 comentarios, 0 compartidos, 0 guardados (0/1k). Caída `0–3 s`, visitas al perfil y leads WhatsApp: `n/d`.
- **Veredicto FASE 06:** Obtuvo el mejor alcance relativo en IG (19) y la única reacción en FB gracias al arranque físico (`T1`), pero en TikTok replicó el **techo de `4,5 s`** de *Vuelto* (`5,31%` completado, `0` guardados): el espectador ve el modo avión inicial y abandona al quedarse la pantalla estática en la captura del teléfono sin cortes ni contexto de vertical/ciudad.

### Pulso competitivo y tendencias · corte 07/12/2026

Relevamiento con Apify (`#puntodeventa`, `#posnicaragua`, `#negociosnicaragua`, `#emprendedoresnicaragua` y perfiles locales):

- **Caso local destacado de la semana (`@red_informatica`, Sébaco/Matagalpa, 03/12/2026):** **23.200 plays**, 824 me gusta, **58 comentarios**, 213 compartidos, **314 guardados (13,5/1k)**. Fórmula ganadora: enumera verticales exactas (*pulperías, tiendas de ropa, celulares, librerías*), declara cobertura geográfica (*"cualquier departamento"*) y ofrece **demo en vivo por mensaje**.
- **Referentes regionales de alto guardado en `#puntodeventa`:**
  - `@papeleria.juquili40` ("Tutorial punto de venta gratis"): **162.000 plays**, **5.310 guardados (`32,8/1k`)**, 1.768 compartidos.
  - `@maxsbbq` ("Cómo tener tu propio punto de venta"): **59.500 plays**, **1.978 guardados (`33,2/1k`)**.
  - `@ossielemejia` ("Instalando un punto de venta Parte 2"): **267.300 plays**, **4.029 guardados (`15,1/1k`)**.
  - `@emprendemejor.online` ("Punto de Venta desde el Celular"): **38.000 plays**, **724 guardados (`19,1/1k`)**, 86 comentarios.
  - `@rocioolguin21` (dueña real recomendando su POS): **63.900 plays**, 942 guardados (`14,7/1k`).
- **Referentes en `#negociosnicaragua`:** `@nissiabarroteria` (*"¿Se puede comenzar una pulpería con C$50,000?"* → 147.900 plays; *"errores al poner pulpería"* el 28/11 → 12.800 plays) y `@naiyel_n` (*"costear la comisión bancaria del POS"* → 14.700 plays, 34 comentarios).
- **Caída de competidores locales con contenido genérico:** `@sistemas_defacturacion` obtuvo apenas **860 plays** (03/12) y **374 plays** (07/12) en videos genéricos sin vertical ni ciudad, frente a 9.000–66.900 plays cuando nombra departamentos y rubros. `@randt_innova` cayó a **278–349 plays** (05/12) en posts navideños genéricos de gavetas, frente a 9.000–26.000 plays en demostraciones físicas de equipo.
- **Conclusión accionable:** El mercado nicaragüense premia **paso a paso guardable ("cómo hacerlo")**, **verticales y departamentos explícitos** y **prueba física en dispositivos reales**, y castiga los anuncios genéricos de software o hardware.

### Search Console · `sc-domain:nhilospos.com` · ventana 30/11–06/12

Medición orgánica Google (GSC API vía `C:\work\gsc-local-mcp\service-account.json`). Consultada el 09/12/2026; datos finales al 06/12 (GSC aplica 3 días de retraso).

| Dimensión | Datos |
|---|---|
| **Total semana** | **1 clic, 31 impresiones** (`+94%` vs. `16` previas) · CTR `3.2%` · posición media `7.3` |
| **Por día** | 30/11: `1c/5i` (pos `4.0`) · 01/12: `0c/2i` (pos `5.0`) · 02/12: `0c/2i` (pos `10.0`) · 03/12: `0c/5i` (pos `7.8`) · 04/12: `0c/6i` (pos `7.7`) · 05/12: `0c/6i` (pos `5.5`) · 06/12: `0c/5i` (pos `11.8`) |
| **Página** | `/inventario/` `9i` (pos `5.7`) · `/facturacion-dgi/` `9i` (pos `8.2`) · `/software-pos/restaurantes/` `7i` (pos `5.9`) · `/software-pos/` **`1c/2i`** (pos `24.0`) · `soho.nhilospos.com` `2i` (pos `7.5`) · `/` `1i` (pos `2.0`) · `/demo/` `1i` (pos `1.0`) · `/precios/` `1i` (pos `2.0`) |
| **Queries visibles** | `sistema de facturacion para restaurante` (`1i`, pos `8.0`) · `sistema de facturacion restaurante` (`1i`, pos `9.0`) · `pos restaurante` (`1i`, pos `10.0`) · `pos lafise nicaragua` (`1i`, pos `47.0`) |
| **Dispositivo** | Mobile `1c/20i` (`64.5%`, pos `7.5`) · Desktop `0c/11i` (pos `7.1`) |
| **País** | Nicaragua **`1c/21i` (`67.7%`, pos `6.9`)** · Costa Rica `3i` · Colombia `1i` · EE.UU. `1i` · España `1i` · Alemania `1i` · Guatemala `1i` · India `1i` · Bielorrusia `1i` |
| **Acumulado 28 días (09/11–06/12)** | **3 clics, 57 impresiones** · CTR `5.3%` · posición media `6.7` (`9` URLs con visibilidad) |

- **Hallazgo clave:** Primeras 4 consultas comerciales legibles en GSC (superando el umbral de privacidad), todas en Página 1 (`pos 8–10`) para restaurante/facturación; `soho.nhilospos.com` apareció con `7i` en 28 días, motivando `noindex` en `owner_dashboard` y mejora de `<title>`/`meta description` en `/inventario/`, `/facturacion-dgi/` y `/software-pos/restaurantes/`.

## Prueba controlada · horario IG/FB (2 semanas)

Objetivo: decidir con datos si Instagram y Facebook rinden más publicando **6:30–7:00 PM**
(la ventana en que hoy trabaja TikTok) que en el horario histórico **9–11 AM**.

Motivo: el registro no guardaba hora y todo el baseline de IG/FB es de mañana
(alcance IG promedio `13,7`, `0` guardados, `0` comentarios en la Semana 6). El bloque
nocturno no existe todavía; sin medirlo, la intuición no se puede sostener.

| Elemento | Definición |
|---|---|
| **Variable** | Hora de publicación: `6:30–7:00 PM` (tratamiento) vs. `9–11 AM` (baseline histórico) |
| **Constante** | Misma pieza al mismo tiempo en TikTok, IG y FB; mismo formato y CTA por día |
| **Duración** | 2 semanas de tratamiento: Semana 7 (`15–21/12`) y Semana 8 (`22–28/12`) |
| **Métrica primaria** | Alcance promedio por pieza en IG (baseline `13,7`) |
| **Secundarias** | Guardados/comentarios IG (baseline `0/0`), reacciones FB, % de vistas por Historias, seguidores |
| **Registro** | Campo `hora` obligatorio en cada línea; sin hora, la pieza no entra al análisis |

- **Regla de decisión (direccional, no significancia):** con ~9 seguidores y alcance de
  `10–30`, la muestra es ruidosa y no se exige test estadístico. Se mantiene el horario
  nocturno si al cierre de la Semana 8 el alcance promedio de IG sube **≥20%** sobre `13,7`
  **y** guardados/comentarios no caen. Si no hay cambio, se concluye que la hora no es el
  lever y se ataca distribución/formato (carrusel de 3 láminas + Historias).
- **Confound declarado:** si el bloque nocturno coincide con un cambio de formato, de
  audiencia o con temporada navideña, la comparación se rompe; se anota en la línea de la
  pieza y se ajusta la lectura.

## Semana del 14 al 20 de diciembre

Corte de métricas: 21/12/2026 12:30 CST. Fuentes: Meta Graph API (`python3 scripts/meta_insights.py all 15`), Apify (`python3 scripts/tiktok_apify.py profile "nhilosapp" 10`, `hashtag "puntodeventa,posnicaragua" 10`, `profile "sistemas_defacturacion,randt_innova" 10`), exportaciones nativas de TikTok Studio (capturas de detalle de las 3 publicaciones + `Overview.csv` de 7 días) y confirmación manual de WhatsApp Business (`+505 8194 8526`: **0 mensajes entrantes, 0 demos agendadas**). Esta semana corresponde a la **Semana 1 de 2** de la prueba controlada de horario IG/FB (`6:30–7:00 PM CST`).

### Resumen de cuenta (Semana 6 vs. Semana 7 vs. Semana 8)

| Métrica | Semana 6 (01–06/12) | Semana 7 (09–13/12)* | Semana 8 (15–19/12) | Variación vs. S7 |
|---|---|---|---|---|
| Seguidores IG (`@nhilosapp`) | 9 | 10 | **10** | `=` (`+0`) |
| Alcance promedio IG (3 piezas) | 13,7 *(baseline AM)* | 32,3 | **21,0** | **−35,0%** (`+53,3%` vs. baseline `13,7`) |
| Guardados / Comentarios / Compartidos IG | 0 / 0 / 0 | 0 / 0 / 0 | **0 / 0 / 0** | `=` |
| Seguidores FB (`NHILOS`) | 16 | 16 | **16** | `=` |
| Reacciones / Compartidos / Comentarios FB | 1 / 0 / 0 | 1 / 0 / 0 | **1 / 1 / 0** | `+1` compartido (P1) |
| Reproducciones TikTok (3 piezas) | 1.091 (mediana 417) | 1.297 (mediana 431) | **1.371 (mediana 461)** | **+5,7%** |
| Me gusta TikTok (tasa/1k) | 33 (30,2/1k) | 41 (31,6/1k) | **31 (22,6/1k)** | **−24,4%** |
| Guardados TikTok (tasa/1k) | 4 (3,67/1k) | 7 (5,40/1k) | **1 (0,73/1k)** | **−85,7%** |
| Comentarios / Compartidos TikTok | 0 / 0 | 0 / 1 | **0 / 0** | `= / −100%` |
| Nuevos seguidores TikTok (Studio) | `n/d` | +2 *(al 12/12)* | **+1** *(P3)* | — |
| DMs / Leads WhatsApp (`+505 8194 8526`) | `n/d` | `n/d` | **0** | Sin conversión |
| Demos agendadas | `n/d` | `n/d` | **0** | Sin conversión |

*\*Cifras de Semana 7 actualizadas con acumulados vivos de Apify y Meta Graph API al corte 21/12/2026.*

- **TikTok Studio `Overview.csv` (14–20/12):** **2.316** video views · **7** visitas al perfil · **58** likes · **0** comentarios · **1** share (14/12, cola de *Cuaderno* de S7). Patrón diario de 4 picos de ~550 vistas al día siguiente de cada publicación (`14/12: 560`, `16/12: 563`, `18/12: 547`, `20/12: 553`) y valles de `17–54` vistas; pico de visitas al perfil el **20/12 (`3`)**.
- **Veredicto FASE 06 (Anti-Vanidad):** Aunque Semana 8 marcó el mejor volumen de reproducciones en TikTok desde Semana 5 (`1.371`), cerró con **0 mensajes en WhatsApp (`+505 8194 8526`), 0 demos agendadas, 0 guardados/comentarios/compartidos en IG y caída de −85,7% en guardados de TikTok (`1` total)**. Tres hallazgos accionables:
  1. **Techo digital de retención (`4,64–4,76 s`):** Bajar ambos Reels a `~17 s` subió ligeramente el tiempo promedio desde `4,16–4,50 s` (`~27%` visto), pero ambos siguieron cayendo en **`0:01–0:02`** y sin superar **`4,5%`** de completado (objetivo `15%`). Confirma el retorno a **grabación física real** en Semana 9.
  2. **Carrusel de 7 láminas rompió el completado:** Pasar de `3–4` láminas (S6–S7) a `7` láminas (P2) mantuvo la lectura (`6,86 s`) y concentró el mejor ICP (`65%` edad 25–44), pero desplomó el completado de **`15,0–21,75%` a `4,8%`** y dejó los guardados en **`0`**. Para el Jueves 24/12 conviene volver a `3–4` láminas con el artefacto guardable en la lámina 2 o 3.
  3. **Prueba controlada de horario IG/FB (Semana 1 de 2):** El promedio de IG (`21,0`) superó en **`+53,3%`** el baseline AM (`13,7`), pero el efecto vino del **Reel de sábado noche (9:05 PM CST, alcance `46`, fuera de ventana)**, replicando el pico de S7 (**domingo 6:30 PM CST, alcance `72`**), mientras que las piezas de martes y jueves a las 6:30 PM CST rindieron **`11` y `6`** (promedio `8,5`).

### Martes 15/12 · Reel "Control de caja en diciembre: vendiste C$45,000..."

- **Hora exacta CST:** **6:30 PM CST** en TikTok, IG y FB *(dentro de ventana `6:30–7:00 PM`)*
- **Archivo / Formato:** Reel 100% digital (`D7 · G3 · T2`), 17,57 s
- **CTA único:** `Margen` al WhatsApp `+505 8194 8526`
- **Redes:** Instagram Reels (`https://www.instagram.com/reel/Dg_UekdBKKN/`), Facebook Reels (`https://www.facebook.com/reel/4107347459561976/`), TikTok (`https://www.tiktok.com/@nhilosapp/video/7719624957847686452`)
- **Métricas (corte 21/12/2026):**
  - **Instagram (Graph API):** alcance 11 · 2 me gusta · 0 comentarios · 0 guardados · 0 compartidos · 4 interacciones totales.
  - **Facebook (Graph API):** **1 reacción · 1 compartido** · 0 comentarios *(única pieza con share en Meta en S8)*.
  - **TikTok (Apify + TikTok Studio):** 440 vistas (505 espectadores) · **4,76 s promedio** (`27,1%` visto) · **3,6% completado** · 10 me gusta (`22,7/1k`, mayoría dio like en `0:01`) · **1 guardado** (`2,27/1k`) · 0 comentarios · 0 compartidos · 0 seguidores nuevos · caída *"Most viewers stopped watching at 0:02"*. Tráfico: `98,4%` For You · `97,6%` Nicaragua · `57%` nuevos / `43%` recurrentes · `80%` H / `20%` M · **`54%` edad 25–44** (`43%` 25–34, `11%` 35–44, `40%` 18–24). Nota: Apify reportó `hashtags: []`.
  - **WhatsApp / Demos:** 0 mensajes · 0 demos.
- **Veredicto FASE 06:** Generó el único guardado de TikTok y el único compartido de Facebook en la semana, pero el abandono en `0:02` (`3,6%` completado) frenó el empuje y no produjo mensajes.

### Jueves 17/12 · Carrusel "Punto de venta en Nicaragua: 4 preguntas obligatorias..."

- **Hora exacta CST:** **6:30 PM CST** en TikTok, IG y FB *(dentro de ventana `6:30–7:00 PM`)*
- **Archivo / Formato:** Carrusel 7 láminas (`D10 · G2 · T4`)
- **CTA único:** `Guia` al WhatsApp `+505 8194 8526`
- **Redes:** Instagram Feed (`https://www.instagram.com/p/DhEeD9DnfKQ/`), Facebook (`https://www.facebook.com/122112667953529030/posts/122116518993529030`), TikTok Modo Foto (`https://www.tiktok.com/@nhilosapp/video/7720397809471687956`)
- **Métricas (corte 21/12/2026):**
  - **Instagram (Graph API):** alcance **6** *(el más bajo de S8)* · 2 me gusta · 0 comentarios · 0 guardados · 0 compartidos · 4 interacciones totales.
  - **Facebook (Graph API):** 0 reacciones · 0 comentarios · compartidos `n/d`.
  - **TikTok (Apify + TikTok Studio):** **470 vistas** *(mayor alcance TikTok de S8)* · 466 espectadores · **6,86 s promedio** *(mayor retención de S8)* · **4,8% completado** *(vs. `21,75%` en 3 láminas S6 y `15,0%` en 4 láminas S7)* · 8 me gusta (`17,0/1k`) · **0 guardados** · 0 comentarios · 0 compartidos · 0 seguidores nuevos. Tráfico: `99,3%` For You · `97,9%` Nicaragua · `53%` nuevos / `47%` recurrentes · `75%` H / `25%` M · **`65%` edad 25–44** (`48%` 25–34, `17%` 35–44 — *mejor ICP de la semana*). Nota: Apify reportó `hashtags: []`.
  - **WhatsApp / Demos:** 0 mensajes · 0 demos.
- **Veredicto FASE 06:** Mejor afinidad de audiencia (`65%` de 25–44 años) y mayor alcance en TikTok, pero la extensión a 7 láminas impidió llegar a la tabla final de la lámina 6/7 (`4,8%` completado, `0` guardados, `0` mensajes).

### Sábado 19/12 · Reel "Fila en hora pico: si cada cobro tarda 45 segundos en papel"

- **Hora exacta CST:** TikTok **8:36 PM CST** · IG y FB **9:05 PM CST** *(fuera de ventana `6:30–7:00 PM`)*
- **Archivo / Formato:** Reel digital isométrico + clip real S23 (`D6 · G7 · T3`), 17,33 s (reemplazo del rodaje físico reprogramado al Martes 22/12)
- **CTA único:** `Rapido` al WhatsApp `+505 8194 8526`
- **Redes:** Instagram Reels (`https://www.instagram.com/reel/DhJ5OCaB1Vz/`), Facebook Reels (`https://www.facebook.com/reel/1637779407671843/`), TikTok (`https://www.tiktok.com/@nhilosapp/video/7721209330057432340`)
- **Métricas (corte 21/12/2026, ~40 h de vida):**
  - **Instagram (Graph API):** **alcance 46** *(4,2× P1 y 7,7× P2)* · 1 me gusta · 0 comentarios · 0 guardados · 0 compartidos · 2 interacciones totales.
  - **Facebook (Graph API):** 0 reacciones · 0 comentarios · compartidos `n/d`.
  - **TikTok (Apify + TikTok Studio):** 461 vistas · **4,64 s promedio** (`26,8%` visto) · **4,5% completado** *(mejor completado entre Reels de S7–S8)* · **13 me gusta (`28,2/1k`, mejor tasa de S8)** · 0 guardados · 0 comentarios · 0 compartidos · **+1 seguidor nuevo** *(única conversión a seguidor de S8)* · caída *"Most viewers stopped watching at 0:01"*. Curva horaria con dos olas: hora `4` (~12:30 AM) y horas `13–15` (9:30–11:30 AM del domingo). Tráfico: `99,4%` For You · **`98,8%` Nicaragua** · `62%` H / `38%` M · **`56%` edad 25–44** (`46%` 25–34, `10%` 35–44).
  - **WhatsApp / Demos:** 0 mensajes · 0 demos.
- **Veredicto FASE 06:** Mejor señal de distribución en IG (`46` alcance) y única ganancia de seguidor en TikTok (`+1`), pero con **0 guardados, 0 comentarios y 0 mensajes**. Confirma el confound de horario nocturno de fin de semana en IG (`46` vs. `6–11` entre semana).

### Pulso competitivo y tendencias · corte 21/12/2026

Relevamiento con Apify (`#puntodeventa`, `#posnicaragua` y perfiles locales `sistemas_defacturacion`, `randt_innova`):

- **Competidores locales activos en Nicaragua (17–20/12):**
  - **`@sistemas_defacturacion` (Tecno Soluciones Ramos):** 4 publicaciones (18–20/12) con `501–1.232` plays. Su mejor pieza del 20/12 (*"viaja a todo el territorio Nacional, contáctanos al 8338-9839"*) logró **1.232 plays, 48 likes, 5 comentarios, 10 compartidos y 18 guardados (`14,6/1k`)**. Incluso con `600–700` plays genera `1–4` comentarios y `6–7` guardados mostrando **instalaciones físicas reales en Chinandega y cobertura nacional**.
  - **`@aripos25` (17/12):** **1.884 plays**, 55 likes, 5 guardados y 1 compartido promocionando módulo de Agente Bancario.
  - **`@ark.pos.venta.nic` (18/12):** 473 plays, 8 likes, 3 compartidos, 1 guardado.
  - **`@olm.systems` (18/12, enfoque offline para pulperías/minisúper):** 373 plays, 18 likes, 1 guardado, 0 comentarios.
- **Referentes regionales (`#puntodeventa`):** siguen liderando guías paso a paso y demostraciones físicas reales con guardados de `15–33/1k` (`@ossielemejia` 275,6k plays / 4.194 guardados; `@papeleria.juquili40` 168k / 5.512 guardados; `@maxsbbq` 71,8k / 2.335 guardados).
- **Lectura operativa:** A diferencia de nuestras piezas digitales sin interacción, los competidores locales que muestran **instalaciones físicas reales, departamentos concretos y un teléfono visible** sí generan comentarios y guardados incluso con `600–1.200` reproducciones. También corregir la verificación de hashtags al programar en TikTok Studio Web (`P1` y `P2` aparecieron con `hashtags: []` en Apify).
