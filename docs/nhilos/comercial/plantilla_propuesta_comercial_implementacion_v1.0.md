# Propuesta Comercial y Alcance de Implementación — NHILOS POS

**Propuesta ID:** `NH-PROP-[YYYY]-[NNN]`  
**Fecha de emisión:** `[dd/mm/2026]`  
**Vigencia de la propuesta:** `15 días calendario`  
**Preparado para:** `[Nombre del Negocio / Razón Social]`  
**Contacto del cliente:** `[Nombre completo / Cargo / WhatsApp]`  
**Ejecutivo NHILOS:** `[Nombre]` · WhatsApp oficial: `+505 8194 8526`

> **PROPÓSITO DE ESTE DOCUMENTO:**  
> Esta propuesta consolida en un solo documento la cotización comercial, el alcance técnico-operativo, el cronograma real de puesta en marcha, las responsabilidades de ambas partes y los criterios verificables de aceptación (Definition of Done).

---

## 1. Diagnóstico de la operación

Resumen levantado en la sesión de diagnóstico previo y validado durante la demostración guiada:

| Parámetro | Situación diagnosticada |
|---|---|
| **Negocio / Sucursal** | `[Nombre comercial — Ciudad, Nicaragua]` |
| **Rubro y operación** | `[Restaurante / Cafetería / Food Park / Tienda-Mostrador]` |
| **Sucursales a activar** | `[1 sucursal]` *(nota: cada sucursal adicional requiere suscripción independiente)* |
| **Cajas / terminales simultáneas** | `[1 / 2 / N]` |
| **Cajeros y usuarios** | `[N cajeros con PIN personal + N cuentas administrativas]` |
| **Régimen fiscal** | `[Cuota Fija / Régimen General — Mecánica DT 09-2007]` |
| **Sistema actual** | `[Cuaderno / Excel / Otro POS]` |
| **Dolor principal** | `[Ej. Caídas de internet, descuadres de caja, control de insumos/mermas, orden DGI]` |
| **Alcance de migración** | `[Catálogo nuevo con plantillas / Migración extra cotizada aparte]` |

---

## 2. Plan recomendado

- **Plan seleccionado:** **`[Esencial | Operación | Pro | Enterprise]`**
- **Justificación según operación:** `[Explicar en 2 líneas por qué este plan cubre el flujo sin cobrar módulos que el cliente no usa.]`

### Referencia de planes disponibles
| Plan | Mensualidad | Setup (pago único) | Terminales incluidas | Cuentas Owner incluidas |
|---|---:|---:|---:|---:|
| **Esencial** | **US$ 49.00** | **US$ 149.00** | 1 | 2 |
| **Operación** | **US$ 89.00** | **US$ 250.00** | 1 | 2 |
| **Pro** | **US$ 149.00** | **US$ 450.00** | 2 | 4 |
| **Enterprise** | Por cotización | Por cotización | A definir | A definir |

*(Todos los planes incluyen usuarios operativos POS ilimitados, venta sin internet, doble tipo de cambio C$/US$, arqueo de caja, portal de propietario y mecánica de facturación conforme a DT 09-2007).*

---

## 3. Módulos y packs incluidos

Marcar lo que incluye la configuración contratada:

- [ ] **Núcleo Base (incluido en todos los planes):** Venta POS offline-first, facturación con consecutivo DT 09-2007, anulaciones auditadas, Notas de Crédito, bimoneda C$/US$, caja y turnos con arqueo ciego, inventario simple (stock y conteos), reportes esenciales y Owner Dashboard.
- [ ] **Pack Retail (`+US$39/mes` en Esencial · 1 incluido en Operación · ambos en Pro):** Kardex, costo promedio ponderado (CPP), proveedores, compras, conteos, mermas, alertas de stock, código de barras, lotes y vencimiento.
- [ ] **Pack Cocina (`+US$39/mes` en Esencial · 1 incluido en Operación · ambos en Pro):** Recetas con insumos, subrecetas reutilizables, modificadores, producción anticipada (lotes preelaborados) y márgenes brutos por plato.
- [ ] **Segundo pack en Plan Operación (`+US$29/mes`):** `[Aplica / No aplica]`.
- [ ] **Clientes, promociones y lealtad:** `[Incluido en Operación y Pro / Add-on US$19/mes en Esencial / No aplica]`.
- [ ] **Convenios B2B (empresa con RUC):** `[Incluido en Pro / Add-on US$15/mes / No aplica]`.
- [ ] **Reportes de margen y kardex valorizado:** `[Incluido en Pro / Add-on US$19/mes en Operación / No aplica]`.

**Regla de crecimiento (sin doble setup):** Si más adelante decides subir de plan o activar un pack adicional, solo se ajusta tu mensualidad; no pagas un segundo setup ni diferencia de setup, y todo tu historial de ventas, catálogo y datos se conserva intacto.

**Fronteras explícitas (capacidades NO incluidas hoy):** No incluye combos/paquetes promocionales, menú QR con autopedido, monitor KDS o impresoras de red separadas en cocina, división/traslado/unión de cuentas abiertas, facturación electrónica XML con firma digital, exportación contable directa ni API pública.

---

## 4. Cantidad de terminales

- **Terminales incluidas en el plan:** `[1 / 2]`
- **Terminales adicionales contratadas:** `[0 / N]`
  - Mensualidad por terminal adicional (misma sucursal): `US$ 40.00/mes` en Esencial/Operación · `US$ 29.00/mes` en Pro.
  - Enrolamiento único por terminal adicional: `US$ 75.00` por dispositivo.
- **Total de terminales activas en sucursal:** `[N]`

**Regla operativa multi-terminal:** Cada terminal opera con su copia local del catálogo y sincroniza sus ventas por la nube cuando hay conexión. Si se cae el internet, cada caja continúa cobrando de forma independiente y sincroniza su propia cola al reconectar (sin coordinación en red local LAN en tiempo real).

---

## 5. Hardware necesario y validación de compatibilidad

NHILOS POS opera exclusivamente sobre **terminales táctiles Android** (no es compatible con Windows ni Linux). El hardware **se adquiere aparte** y es propiedad del cliente; la mensualidad del software nunca incluye equipo físico.

| Opción / Equipo | Estado en esta propuesta | Costo estimado / Modalidad | Observaciones de compatibilidad |
|---|---|---|---|
| **Terminal integrado Android** *(Sunmi V2s 58 mm / MIRAY Q80-iPOS 58-80 mm / AIO Android 15”)* | `[Recomendado / Aportado por cliente]` | `[US$ ___ compra directa a proveedor aliado / Ya en posesión]` | Impresora térmica integrada validada; requiere ejecución de checklist físico (`CD-08`). |
| **Equipo propio (BYOD)** *(Android del cliente + impresora Bluetooth/red)* | `[No aplica / Sujeto a validación #983]` | `[Aprovisionamiento US$25 sujeto a validación]` | **Condicionado:** el uso con impresoras externas genéricas queda sujeto a validación física previa del adaptador ESC/POS (`#983`) con el modelo exacto del cliente antes de confirmar Go-Live. |
| **Consumibles** *(rollos térmicos 58/80 mm)* | Por cuenta del cliente | — | Mantener stock mínimo en caja para prueba fiscal y operación diaria. |

---

## 6. Costo del setup

El setup es un **pago único y no reembolsable** previo al inicio de la configuración.

| Concepto | Cantidad | Precio unitario (USD) | Subtotal (USD) |
|---|---:|---:|---:|
| Setup base Plan `[Esencial / Operación / Pro]` | 1 | `US$ [149 / 250 / 450]` | `US$ [___]` |
| Enrolamiento de terminal adicional | `[0 / N]` | `US$ 75.00` | `US$ [___]` |
| **Total Setup (pago único)** | | | **`US$ [___]`** |

**Qué ejecuta NHILOS en el setup base:** alta del entorno y cuentas owner, carga inicial de catálogo/recetas/insumos con plantillas estándar, enrolamiento de terminales, configuración y prueba fiscal previa DT 09-2007, capacitación inicial y acompañamiento en el primer turno real.

---

## 7. Costo mensual recurrente

| Concepto | Cantidad | Tarifa mensual (USD) | Subtotal mensual (USD) |
|---|---:|---:|---:|
| Suscripción mensual Plan `[Esencial / Operación / Pro]` | 1 | `US$ [49 / 89 / 149]` | `US$ [___]` |
| Pack adicional (si aplica) | `[0 / 1]` | `US$ [39 / 29]` | `US$ [___]` |
| Terminales adicionales | `[0 / N]` | `US$ [40 / 29]` | `US$ [___]` |
| Add-ons mensuales (si aplican) | `[0 / N]` | `US$ [___]` | `US$ [___]` |
| **Total Mensual Recurrente (Mes 2 en adelante)** | | | **`US$ [___] / mes`** |

### Resumen financiero: Mes 1 vs. Mes 2 en adelante
| Concepto | Monto (USD) |
|---|---:|
| Pago único inicial (Setup + enrolamiento adicional, si aplica) | `US$ [___]` |
| Primer mes de suscripción | `US$ [___]` |
| **Total inversión inicial (Mes 1)** *(sin hardware)* | **`US$ [___]`** |
| **Mensualidad recurrente desde el Mes 2** | **`US$ [___] / mes`** |

**Condiciones de facturación:**
- **No existe mes de prueba gratuito.** La facturación mensual inicia estrictamente al firmar el **Acta de Aceptación de Go-Live (`CD-07`)**.
- Precios expresados en dólares estadounidenses (USD), con referencia al tipo de cambio oficial del BCN al momento de emitir el cobro. Impuestos aplicables se agregan o retienen conforme a ley.

---

## 8. Costos adicionales (si aplican)

Servicios opcionales que **no son obligatorios** para arrancar y solo se facturan si el cliente los solicita expresamente por escrito:

| Servicio adicional | Tarifa vigente | Aplica en esta propuesta |
|---|---|---|
| Cuenta de propietario (Owner) adicional | `US$ 10.00 / mes` | `[No / Sí: ___]` |
| Migración extra de datos históricos (fuera de plantilla base) | `US$ 75.00 / lote` | `[No / Sí: ___]` |
| Capacitación adicional remota | `US$ 40.00 / hora` | `[No / Sí]` |
| Capacitación adicional presencial *(mín. 2 h + transporte)* | `US$ 50.00 / hora` | `[No / Sí]` |
| Soporte extendido — Membresía **NHILOS Care** *(2 h remotas/mes + prioridad)* | `US$ 99.00 / mes` | `[No / Sí]` |
| Aprovisionamiento de hardware externo | `US$ 49–79 / terminal` *(BYOD US$25)* | `[No / Sí]` |
| Sucursal adicional | Setup + mensualidad base independiente | `[No / Sí]` |

---

## 9. Alcance explícito de la migración de información

- **Incluido en el setup base:** Carga inicial de catálogo de productos, categorías, precios, impuestos aplicables, insumos y recetas base entregados por el cliente en las **plantillas estándar de NHILOS**. Incluye revisión de consistencia previa a la salida a piso.
- **Fuera del alcance base (cotizado aparte a `US$ 75.00 / lote`):**
  - Migración de históricos de ventas, facturas cerradas o movimientos históricos de inventario de sistemas anteriores.
  - Limpieza o normalización masiva de archivos desestructurados, PDFs escaneados o listados sin formato de plantilla.

---

## 10. Cronograma real de implementación

Ventana estimada desde la confirmación del pago de setup y entrega de plantilla: **`[X a Y días hábiles]`** (ajustada al estado de hardware y entrega de catálogo, sin detener la operación actual del local).

| Fase | Actividad clave | Responsable | Fecha objetivo |
|---|---|---|---|
| **1. Arranque** | Confirmación de orden, pago de setup y entrega de plantillas de catálogo | Cliente / NHILOS | `[Día 1]` |
| **2. Catálogo y entorno** | Entrega de catálogo en plantilla; alta de tenant, configuración base y carga inicial | Cliente → NHILOS | `[Días 2–3]` |
| **3. Hardware y QA** | Recepción/validación física de terminales (`CD-08`), enrolamiento e impresión térmica | NHILOS / Cliente | `[Día 4]` |
| **4. Prueba fiscal** | Configuración de parámetros fiscales y validación de secuencia/formato DT 09-2007 | NHILOS / Contador | `[Día 5]` |
| **5. Capacitación** | Sesión práctica con propietario y cajeros (`CD-10`) y entrega de guías rápidas (`CD-13`, `CD-14`) | NHILOS + Cliente | `[Día 6]` |
| **6. Puesta en marcha** | Acompañamiento en primer turno real, pruebas offline/online y firma de Acta `CD-07` | NHILOS + Cliente | `[Día 7]` |

---

## 11. Capacitación incluida

El setup incluye **una (1) sesión inicial práctica** para el propietario/encargado y los cajeros designados, cubriendo:
1. Apertura de turno, ventas rápidas, modificadores y cobro bimoneda (C$ / US$ y pagos mixtos).
2. Anulación controlada con PIN de supervisor, emisión de Nota de Crédito y cierre con arqueo ciego (Cortes X/Z).
3. Protocolo de contingencia ante caída de internet y verificación en el Owner Dashboard.
4. Entrega de **Guía de Inicio Rápido (`CD-13`)** y **Guía de Contingencias (`CD-14`)** + firma de Constancia (`CD-10`).

*(Capacitaciones posteriores por rotación o ingreso de personal nuevo se cotizan como capacitación adicional).*

---

## 12. Alcance del soporte (alineado con Política `NH-POL-SUP-001`)

- **Canales oficiales:** WhatsApp oficial de soporte (`+505 8194 8526`) y correo de soporte entregado al activar el servicio.
- **Horarios reales de atención:**
  - **Soporte estándar:** lunes a viernes de **8:00 a.m. a 5:00 p.m.** (hora Nicaragua).
  - **Fines de semana (sábados y domingos):** atención únicamente para **incidentes críticos (SEV-1)** que impidan cobrar en caja, sin guardia 24/7. Consultas administrativas, cambios de catálogo o reportes se atienden el siguiente día hábil.
- **Nivel incluido en esta propuesta:**
  - `[Esencial / Operación]` → **Soporte base de plataforma:** diagnóstico y corrección de fallas reproducibles del producto, incidencias de sincronización/plataforma y orientación de recuperación ante el incidente atendido.
  - `[Pro]` → **Soporte prioritario:** incluye lo del soporte base más atención preferente sobre la cola estándar y agenda prioritaria.
- **Objetivos orientativos de respuesta (no constituyen SLA con penalidad económica):**
  - **SEV-1 (Crítica — caja detenida sin contingencia):** `< 2 horas` en horario de atención · mitigación mismo día hábil.
  - **SEV-2 (Alta — función degradada, caja sigue vendiendo):** `< 4 horas` · mitigación `24–48 horas`.
  - **SEV-3 (Normal — defecto menor no bloqueante):** siguiente día hábil.
  - **SEV-4 (Consulta / solicitud):** `1–2 días hábiles`.
- **Exclusiones:** Fallas mecánicas o daño físico de hardware/impresora, cortes de energía o internet local (ISP), capacitación adicional a personal nuevo, carga extraordinaria de datos, errores de precios/recetas cargados por el cliente y fallas en datáfonos bancarios externos.

---

## 13. Responsabilidades del cliente

Para cumplir el cronograma acordado en la Sección 10, el cliente se compromete a:
1. Designar a una persona responsable de aprobar catálogo, precios y pruebas.
2. Entregar la plantilla de catálogo/precios/insumos completa en la fecha acordada.
3. Gestionar con su contador ante la DGI la carta de autorización de Sistema de Facturación Computarizada (SFC), prefijo, serie y rango de folios autorizados (si aplica Régimen General).
4. Proveer el hardware Android compatible (o adquirir el kit recomendado), rollos térmicos y red Wi-Fi operativa en el local para sincronización.
5. Garantizar la asistencia del personal designado a la sesión de capacitación inicial y al primer turno acompañado.

---

## 14. Criterios de aceptación / Definition of Done de la implementación

La implementación se considera **formalmente cerrada y aceptada** cuando se cumplen y verifican en conjunto los siguientes entregables operativos mediante la firma del **Acta de Aceptación de Go-Live (`CD-07`)**:

- [ ] **Terminal enrolada y operativa sin internet:** cobro completo en modo offline, emisión de ticket térmico y sincronización en orden al reconectar sin duplicados.
- [ ] **Catálogo inicial activo:** productos, precios, categorías e insumos/recetas acordados cargados y validados.
- [ ] **Prueba fiscal DGI validada:** emisión con consecutivo correlativo inalterable, anulación auditada con PIN de supervisor y formato conforme a DT 09-2007 (o régimen configurado).
- [ ] **Equipo capacitado y guías entregadas:** personal operando apertura/cierre de turno con arqueo ciego, cobro bimoneda y acceso al Owner Dashboard (`CD-10`, `CD-13`, `CD-14`).
- [ ] **Primer turno real acompañado:** operación supervisada en vivo sin incidencias bloqueantes SEV-1/SEV-2.

### Criterio de éxito a 30 días (acordado en el diagnóstico)
> *"[Transcribir aquí textualmente la respuesta del prospecto a: ¿Qué tendría que pasar durante los primeros 30 días para que consideres que NHILOS fue una buena inversión?]"*

**Mecanismo de seguimiento:** Al cumplirse 30 días calendario desde la firma del Acta `CD-07`, se realiza una revisión breve contra este criterio para confirmar adopción y resolver cualquier ajuste operativo dentro del alcance del plan.

---

## Aceptación de la propuesta

| Por NHILOS POS | Por el CLIENTE |
|---|---|
| **Nombre:** _____________________________ | **Nombre:** _____________________________ |
| **Cargo:** ______________________________ | **Cargo:** ______________________________ |
| **Firma:** ______________________________ | **Firma:** ______________________________ |
| **Fecha:** ____ / ____ / 2026 | **Fecha:** ____ / ____ / 2026 |
