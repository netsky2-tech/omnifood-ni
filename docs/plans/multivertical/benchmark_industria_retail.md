# Benchmark de industria retail — módulos, capacidades y qué cambia nuestro plan

Documento de análisis. **No propone implementación**: traduce cómo la industria (estándares, ERPs de referencia, especialistas del rubro y competencia local) modela estos negocios, y lo compara con nuestro estado verificado.

Metodología: tres capas de fuente. **Estándares** (ARTS ODM de OMG, GS1 EPCIS+CBV y SGTIN), **plataformas de referencia** (SAP Business One, NetSuite, Odoo, ERPNext, Acumatica) y **especialistas del rubro** (iQmetrix en telecom; CellPoint Pro, CellSmart, MTPOS, Ari, LUCIA POS en celulares; Tellency, BigLedger, NexWave, SerialFlow, Pyrops en electrónica), más **competencia local nicaragüense** (Neox, Cajilo, SistecPOS, JC Inventory, Storefront POS, XOLOPOS, Saci). La capa de especialistas en celulares/electrónica documenta el **rubro serializado opcional**, no el mercado primario (ver F7). Complementa `adaptabilidad_por_rubro_roadmap.md`.

---

## 1. Los siete hallazgos que cambian el análisis

### F1 — La industria no modela eventos como una lista plana de tipos

GS1/EPCIS separa **tres** cosas que nuestro diseño tenía mezcladas, y el estándar es explícito:

| Parte | Qué representa | Ejemplos normados (CBV 2.0) |
|---|---|---|
| **bizStep** | qué ocurrió | `receiving`, `shipping`, `retail_selling`, `cycle_counting`, `stock_taking`, `inspecting`, `repairing`, `replacing`, `reserving`, `consigning`, `sampling`, `destroying`, `commissioning`, `decommissioning`, `holding` |
| **disposition** | en qué estado quedó el objeto | `sellable`, `in_transit`, `quarantined`, `damaged`, `returned`… |
| **bizTransaction** | el documento que lo respalda | `inv` (factura), `po` (orden de compra), `desadv` (aviso de despacho), `recadv`, `rma`, `pedigree` |

Dato fino que corrige un supuesto común: **`returning` NO es un bizStep válido**. Las devoluciones se modelan con el paso real del proceso (`receiving`, `inspecting`, `staging_outbound`…) más el tipo de transacción `rma`. Es decir: **el documento y el evento son cosas distintas**, y la devolución es una cadena de eventos, no un tipo.

Y `SGTIN = GTIN + número de serie`: la industria distingue formalmente **clase de producto** (lo que se vende) de **instancia específica** (la unidad física que se posee y se rastrea). Nuestro `product` es la clase. La instancia no existe en ningún lado.

Otros estándares relevantes: **ARTS ODM** (OMG) es el modelo de datos operativo de retail de la industria, organizado en *subject areas* y con veinte años de evolución — es el lugar donde verificar nuestros nombres canónicos en lugar de inventarlos.

### F2 — La transferencia es un agregado con estados, no dos contadores

NetSuite distingue tres operaciones que nosotros no tenemos separadas:

| Operación | Impacto contable |
|---|---|
| **Bin transfer** (dentro de una misma ubicación) | **sin impacto** en GL |
| **Inventory transfer** (inmediato) | movimiento de activo |
| **Transfer order** (en tránsito, con cumplimiento y recepción) | activo / **en tránsito**, **nunca COGS** |

SAP Business One usa un **Inventory Transfer document** con bin de origen y destino, y permite partir cantidades entre bins destino. El protocolo que recomienda la práctica de industria para offline-first es un agregado con estados explícitos:

```
DRAFT → DISPATCHED → IN_TRANSIT → RECEIVED → CLOSED
```

con la regla dura: **un tramo sin pareja nunca se vuelve disponible en silencio**. Queda pendiente/excepción y visible.

Esto confirma dos decisiones nuestras (la transferencia **no** afecta CPP; el estado en tránsito es explícito) y agrega una que no teníamos: **la transferencia necesita identidad de documento y ciclo de vida**, no solo dos movimientos.

### F3 — En inventario serializado, el estado es de la unidad, no del producto

El patrón que se repite en todos los especialistas es una proyección de estado por unidad sobre un libro de eventos inmutable:

```
serial_id, sku, custody_store, status, version, last_event_id
status ∈ AVAILABLE | RESERVED | IN_TRANSIT | RECEIVED | SOLD | RETURNED | QUARANTINED
```

Con una consecuencia operativa que la industria exige: **escaneo obligatorio en venta, despacho y recepción**. Sin escaneo no hay custodia verificable.

Nuestro kardex ya es el libro de eventos inmutable correcto. Lo que falta es la **proyección por unidad** encima — y esa proyección es la que habilita garantía, RMA y devolución por unidad.

### F4 — Nunca last-write-wins para custodia serializada

Es el punto donde la industria es más explícita, y nosotros no lo teníamos resuelto. Políticas deterministas recomendadas:

| Conflicto | Manejo |
|---|---|
| El mismo equipo vendido dos veces offline | **conservar ambos registros financieros**, resolver después (devolución, sustitución o investigación de faltante). Nunca borrar una venta |
| Venta vs despacho de transferencia | el primer evento con versión de serie válida gana; el otro es excepción |
| Destino recibe una serie que nunca se despachó | `QUARANTINED`, requiere investigación y aprobación |
| Reintento de sync duplicado | deduplicar por ID de evento inmutable / idempotency key |

Regla transversal: **los terminales offline pueden registrar la realidad localmente, pero nunca sobrescribir historia conflictiva de inventario serializado.** Y debe existir una **cola de reconciliación operable por humanos**; pretender que el conflicto concurrente offline siempre se resuelve solo es el error a evitar.

Nuestra ventaja acá es grande: ya tenemos el libro inmutable, la deduplicación por idempotencia y el concepto de alerta operativa (`AttentionBand`). Lo que falta es **generalizar esa cola** más allá de la secuencia fiscal.

### F5 — Lo que en Nicaragua ya es piso, no techo

La competencia local anuncia, desde **C$375/mes** (Cajilo: «funciona sin internet» y fiado como titulares) y **C$918.66–C$1,839.16/mes** (Neox: cartera con abonos y límites, sucursales, facturación electrónica; licencia vitalicia C$55k–92k), más **SistecPOS C$1,099/mes** con DGI-NI: **cartera con límite de crédito por cliente**, vencimientos y **abonos**, reportes por estado y fecha, **apartado con prima**, **calendario de cuotas**, **mora**, estado de cuenta por cliente, caja, compras, **bodegas y sucursales**, roles y auditoría. La especialización vertical existe, pero es de nicho: en celulares, activación con operadora y comisiones es un módulo propio.

Conclusión incómoda y necesaria: **esos módulos no son diferenciación, son el piso del rubro.** Nuestra diferenciación real es otra y hay que protegerla:

1. **Offline-first determinista de verdad** (outbox, idempotencia, secuencia por origen, sync verificable) — el punto más débil de la competencia local, que ya lo publicita como titular (Cajilo), así que hay que ganarlo en profundidad, no en marketing.
2. **Kardex y costeo fiscal-grade** (CPP, FX BCN por fecha de factura, inmutabilidad append-only).
3. **Un mismo motor para comida y retail**: recetas/BOM y reventa (no serializada, y serializada solo como capacidad opcional) conviviendo, que es lo que nadie de la lista hace.

Riesgo estratégico explícito: si el plan persigue paridad de módulos contra un competidor de C$375–1,800/mes, perdemos por precio y no por arquitectura.

### F6 — "Kit" comercial no es una receta

NetSuite vende **kits**: un ítem que agrupa miembros (teléfono + funda + protector), con precio propio y descarga de componentes. Nuestro `COMPOUND` **no** sirve para eso: está atado a la rama de recetas — `recipe.service.ts:36,43` admite exclusivamente `PREPARED | COMPOUND`, y `checkout_inventory_preparation_service.dart:71` lo mapea a `AuthorityInventoryKind.compound`. Modelar un kit comercial con `COMPOUND` metería un concepto comercial dentro del motor de producción. Son dos cosas distintas y deben tener dos representaciones.

### F7 — El mercado primario nicaragüense es retail no serializado

La capa de especialistas en celulares/electrónica (iQmetrix, CellPoint, CellSmart, Ari, LUCIA) describe un **rubro de nicho**, no el mercado que atiende el producto:

- **Composición** (INIDE, Censo Económico Urbano 2010–2011, único conteo oficial por rubro disponible; puede subestimar el crecimiento posterior): 101,060 establecimientos de comercio minorista, **93.47% micro**. Predominan alimentos/pulperías/minimarkets (**54,756**), ropa/calzado (**7,585**), otros especializados como papelerías y variedades (**7,782**), farmacias (**3,781**), artículos usados (**3,637**), ferreterías (**2,275**); electrodomésticos (**849**) y celulares/electrónica son fracción menor. La cartografía del BCN (Managua, Granada) confirma el mismo orden.
- **Realidades de uso**: penetración de internet ~64% (trade.gov/DataReportal ene-2025) → **offline es piso**, no premium; el efectivo domina (~87.9% de la población lo usó al menos una vez al mes, INIDE ENIF 2023; solo ~23% de adultos con cuenta bancaria, Findex 2025); el **fiado** es crédito informal institucionalizado y las pulperías reportan como debilidades principales la falta de control de inventario y de crédito (UCC/La Prensa); DT 09-2007 sigue vigente y la factura electrónica **no** es obligatoria al 2026-09.
- **Conclusión**: el orden de prioridad debe seguir al mercado real —variantes, lotes/vencimiento, multi-sucursal, fiado/cartera, precios— y no a un rubro serializado. Serialización, grado/condición, trade-in, garantía/RMA y activación con operadora quedan como capacidades **opcionales capability-gated** (D25).

---

## 2. Mapa de módulos de industria vs. nuestro estado

Leyenda: **✔ Existe** (verificado) · **◐ Parcial** · **✘ Ausente** · **⚑ Decisión estratégica**

### Capa 1 — Datos maestros

| Módulo / capacidad | Industria | Nosotros | Nota |
|---|---|---|---|
| Clase de producto (SKU, marca, modelo, categoría, UOM) | Requerido | ◐ | falta marca/modelo; SKU solo existe en el POS local, no en la nube |
| Variantes con talla/color/presentación | Requerido en ropa/calzado y abarrotes | ✘ | Neox lo anuncia; hoy el SKU/precio vive por producto local |
| Instancia identificada (SGTIN / serie / IMEI) | Requerido **solo** en rubro serializado (opcional, no ancla) | ✘ | GS1 lo formaliza como GTIN + serie |
| Atributos por unidad (grado, condición, defectos, costo) | Requerido en usados; universal cuando hay identidad por unidad (D23) | ✘ | resuelve también «caja dañada» y ropa con etiqueta dañada |
| Jerarquía de ubicaciones (almacén → bin) | Requerido | ✘ | `warehouse` es etiqueta plana (#818) |
| Listas de precios, nivel por cliente, volumen, periodo | Requerido en retail | ✘ | SAP B1: derivación por factor; NetSuite: price levels por cliente |
| Kits y bundles comerciales | Requerido | ✘ | ver F6 |
| Conversiones de UOM | Requerido | ✔ | `uom_conversions` |
| Proveedor con plazo de crédito | Requerido | ✔ | `supplier.entity.ts` |
| Cliente como entidad de crédito | Requerido | ✘ | #820 |

### Capa 2 — Inventario y logística

| Módulo / capacidad | Industria | Nosotros | Nota |
|---|---|---|---|
| Libro de eventos inmutable con costo | Requerido | ✔ | **fortaleza**: kardex append-only + CPP |
| Recepción de compra con documento fiscal y FX | Requerido | ✔ | factura de proveedor + BCN por fecha |
| Transferencias con documento, tránsito y conciliación | Requerido | ✘ | #818, con la forma de F2 |
| Conteos cíclicos por ubicación | Requerido | ◐ | conteos existen, sin dimensión de ubicación |
| Ajustes con motivo, autor y alerta forense | Requerido | ✔ | taxonomía PRD + umbral C$1,500 |
| Merma / destrucción con motivo y aviso DGI | Requerido | ◐ | falta aviso de 10 días y `DESTRUCCION` |
| Cuarentena / staging de RMA (ubicación) | Recomendado | ✘ | el "defectuoso" vive acá, no como tipo de movimiento |
| Reabastecimiento (min/max/par, sugerencia) | Requerido | ◐ | par/min en insumos + reporte de sugeridos |
| Devolución a proveedor y reclamo | Requerido | ✘ | cierra el ciclo de RMA |
| Reversa logística / refurbish con grado | Recomendado | ✘ | Pyrops, BigLedger |

### Capa 3 — Venta y canales

| Módulo / capacidad | Industria | Nosotros | Nota |
|---|---|---|---|
| POS con sesión de caja y arqueo | Requerido | ✔ | cash sessions |
| Apartado / reserva con prima y cuotas | Requerido en el rubro (piso del retail local) | ✘ | CBV tiene `reserving` como paso normado; D19 |
| Trade-in / buy-back con grado | Requerido **solo** en rubro de usados/serializado (opcional, no ancla) | ✘ | es compra a cliente, no devolución; D21 |
| Promociones y descuentos | Requerido | ✔ | módulo `promotions` |
| Fidelización / puntos | Común | ✔ | `loyalty` |
| Multi-canal (tienda + web + marketplace, un stock) | Estándar en la industria | ✘ | ⚑ fuera de alcance por decisión (D18) |
| Activación con operadora y comisiones | Rubro telecom | ✘ | ⚑ frontera no perseguida (D24) |
| Facturación fiscal DT 09-2007 | Legal | ◐ | serie por sucursal, condición contado/crédito (#539) |

### Capa 4 — Postventa y servicio

| Módulo / capacidad | Industria | Nosotros | Nota |
|---|---|---|---|
| Registro de garantía por unidad | Requerido **solo** en rubro serializado (opcional) | ✘ | depende de la instancia identificada |
| Orden de servicio / reparación (ticket, técnico, repuestos, cotización) | Requerido en celulares/electrónica | ✘ | CellSmart, CellPoint, Ari: módulo propio; fuera de alcance (D20) |
| RMA a proveedor con seguimiento | Requerido en rubro serializado | ✘ | documento con `rma` como tipo de transacción |
| Garantía de fábrica vs. del comercio | Requerido en rubro serializado | ✘ | decide quién absorbe el costo |

### Capa 5 — Finanzas, crédito y cobro

| Módulo / capacidad | Industria | Nosotros | Nota |
|---|---|---|---|
| CxC / cartera (límite, plazo, vencimiento, antigüedad) | Requerido | ✘ | #820 |
| Abonos y recibos de caja con numeración propia | Requerido | ✘ | DT 09-2007 3.2 exige los mismos requisitos que una factura |
| Cobranza / mora / interés | Común | ✘ | aplazable; la estructura debe soportarlo |
| CxP a proveedores | Requerido | ◐ | hay plazo de crédito, no documento |
| Caja, arqueo, cierre de turno | Requerido | ✔ | |
| Costeo CPP y multimoneda con FX | Requerido | ✔ | **fortaleza** |

### Capa 6 — Plataforma

| Módulo / capacidad | Industria | Nosotros | Nota |
|---|---|---|---|
| Multi-tenant con aislamiento (RLS) | Requerido | ✔ | |
| Offline-first determinista | Diferenciador | ✔ | **fortaleza principal** |
| Perfil de rubro y capacidades | Requerido para multi-rubro | ✘ | #819 |
| Superficies declarativas (nav, KPI, pantallas) | Requerido para multi-rubro | ✘ | #819 |
| Nivel edge de tienda (LAN broker) | Recomendado | ◐ | Topología A diseñada, no implementada |
| Cola de reconciliación de conflictos con decisión humana | Requerido si hay seriales | ◐ | existen alertas (secuencia/auditoría); falta generalizar |

---

## 3. Qué cambia en nuestro plan

| ID | Decisión nueva | Impacto |
|---|---|---|
| **D14** | **Adoptar el modelo de eventos GS1 de tres partes** (bizStep / disposition / bizTransaction) como vocabulario canónico del inventario, en lugar de una lista plana de tipos de movimiento | Corrige y normaliza la taxonomía propuesta en #818; evita inventar nombres |
| **D15** | **La custodia serializada nunca se resuelve por last-write-wins.** Toda ambigüedad va a una cola de reconciliación con decisión humana, conservando ambos registros financieros | Nuevo requisito de plataforma; se apoya en el patrón de alertas existente |
| **D16** | **Kit comercial ≠ receta.** Un kit descarga componentes y tiene precio propio; una receta produce un ítem | Evita meter un concepto comercial en el motor de producción |
| **D17** | **Grado/condición es atributo de la instancia, no de la clase** | Habilita usados, refurbished y mercancía con empaque dañado con un solo mecanismo |
| **D25** | **Enfoque genérico de retail nicaragüense; el rubro serializado no es ancla** | La prioridad sigue al mercado real (retail no serializado: pulpería/minimarket, ferretería, ropa/calzado, farmacia, distribuidora, comida); serialización, grado/condición, trade-in, garantía/RMA y activación con operadora son capacidades opcionales capability-gated. Telcmax fue una hipótesis de viabilidad, no un ancla |

D18–D24 (alcance Q1–Q7 resueltos) viven en `adaptabilidad_por_rubro_roadmap.md`.

Ajustes de fase: **Fase 1** suma variantes (talla/color/presentación), SKU/código de barras en la nube y lotes/vencimiento declarables; **Fase 2** toma la forma de agregado con estados de F2; **Fase 3** es cartera/crédito + apartado/cuotas (D19) — el fiado es piso del retail local; **Fase 4** es serialización y usados, **opcional y gated** a dos casos reales (D6, D25), con grado/condición (D23), trade-in (D21) y garantía/RMA por unidad; **Fase 5** suma listas de precios y kits comerciales (D16). **Fuera de alcance:** multi-canal (D18), CxP formal (D22), activación con operadora y comisiones (D24), servicio técnico (D20).

**Prioridad estratégica (F5):** el plan debe priorizar lo que la competencia local no puede copiar barato — offline-first verificable, costeo fiscal-grade, y un solo motor para comida y retail — antes que la paridad de módulos.

---

## 4. Preguntas de alcance resueltas (decididas, no implementadas)

| # | Pregunta | Resolución | Decisión |
|---|---|---|---|
| Q1 | ¿Multi-canal (web/marketplace sobre un mismo stock) entra algún día, o el producto es tienda? | Tienda física; multi-canal fuera de alcance | D18 |
| Q2 | ¿Apartado/cuotas es capacidad propia o parte de cartera? | Capacidad propia con ciclo de vida y superficie propios | D19 |
| Q3 | ¿Servicio técnico es core o plugin del rubro? | Fuera de alcance; postventa = garantía por unidad + RMA | D20 |
| Q4 | ¿Trade-in / buy-back entra, o solo devoluciones? | **Entra** como capacidad propia de compra a cliente con grado en la fase de serialización y usados (Fase 4), no como devolución ni como ancla (usados en general: ropa, repuestos, electrodomésticos, electrónica) | D21 |
| Q5 | ¿CxP formal con documentos, o basta el plazo del proveedor? | **Fuera de alcance por ahora**; basta el plazo de crédito del proveedor | D22 |
| Q6 | ¿Grado/condición aplica solo a usados, o también a nuevos con empaque dañado? | **Universal**: atributo de la instancia identificada cuando el ítem declara identidad por unidad (default `new`), no exclusivo de usados ni de celulares (ropa con etiqueta dañada, calzado fuera de caja, electrodoméstico refurbished, celular usado); impacta `ItemControlDimensions` en #819 (slice 0.2) | D23 |
| Q7 | ¿Activación con operadora y comisiones entra si algún día el ancla es telecom? | **No**; frontera de un rubro telecom que no se persigue ni es ancla (si entrara, plugin de rubro) | D24 |

## 5. Fuentes de mercado nicaragüense (investigación 2026-12-17)

- INIDE, Censo Económico Urbano 2010–2011 (conteos por rubro): https://www.inide.gob.ni/docs/CensoEconomico/NacionalCEU/nacional.pdf
- BCN, cartografía municipal (Managua, Granada): https://www.bcn.gob.ni/sites/default/files/cartografia/Managua.pdf y `Granada.pdf`
- trade.gov, Nicaragua eCommerce guide (2025-12-19, citando DataReportal ene-2025): ~64% de penetración de internet
- INIDE ENIF 2023 (uso de efectivo ~87.9% mensual) y Findex 2025 vía La Prensa (2025-07-22, ~23% de adultos con cuenta bancaria)
- La Prensa / CA Economic Review: fiado como crédito informal institucionalizado; estudio UCC sobre debilidades de pulperías (control de inventario y crédito)
- Sitios de competidores visitados dic-2026: Neox Sistemas (neoxsistemas.com/ni/neox-pos), Cajilo (cajilo.com/ni), SistecPOS, JC Inventory, Storefront POS, XOLOPOS, SaciSoft
- DT 09-2007 (La Gaceta 134, 2007) y estado de facturación electrónica al 2026-09: nubecore.com/erp/nicaragua/blog/factura-electronica-nicaragua/

Caveat: el censo es de 2010–2011 (sin conteo oficial más reciente) y los precios de competidores son autodeclarados en sus sitios.
