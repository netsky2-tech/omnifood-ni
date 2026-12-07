# Guion Modular de Demostración en 6 Etapas — NHILOS POS

**Versión:** 1.0  
**Entorno obligatorio:** *NHILOS Market & Café · datos de demostración* (nunca datos reales de otros clientes).  
**Regla de oro:** Crea en vivo **1–2 productos o 1 receta del prospecto** para aterrizar su caso, sin cargar su catálogo completo ni prometer funciones fuera del alcance real.

---

## Reglas del demostrador antes de iniciar

1. **Etiqueta de datos:** Menciona desde el inicio que el sistema corre sobre datos de demostración etiquetados (`Operación real capturada de NHILOS Market & Café · datos de demostración`).
2. **Duración adaptable:** No anuncies una duración rígida fija; adapta la profundidad de cada etapa al dolor principal detectado en el diagnóstico previo.
3. **Fronteras innegociables:** Nunca prometas capacidades diferidas o no implementadas hoy (combos, menú QR con autopedido, KDS/impresora de red en cocina, división/traslado de cuentas, multi-caja LAN offline, facturación electrónica XML/firma, exportación contable directa / P&L operativo, API pública, consolidación multi-sucursal o Windows/Linux).

---

## Apertura (2 minutos)

- Recapitula en 2 frases el diagnóstico previo: rubro, cantidad de cajas y el dolor principal que quiere resolver.
- Confirma el objetivo de la sesión: *"Vamos a recorrer 6 pasos concretos sobre el sistema real —incluyendo 1 o 2 productos tuyos creados en vivo— y al terminar te entrego una propuesta con desglose de costos, validación de equipo y cronograma real."*

---

## Etapa 1 — Configuración y catálogo

**Objetivo:** Demostrar qué tan simple es estructurar el catálogo según el modelo del negocio y aterrizarlo creando en vivo **1–2 ítems del prospecto**.

| Ruta Reventa / Mostrador | Ruta Restaurante / Cafetería / Cocina |
|---|---|
| - Mostrar categorías, productos simples, precios en moneda base (C$), códigos cortos/barras y unidad de medida.<br>- Crear en vivo **1–2 productos reales del prospecto** con su precio de venta y existencia inicial.<br>- Mostrar convivencia con inventario simple o Pack Retail (kardex/lotes). | - Mostrar categorías de cocina/bebidas, insumos base, subrecetas reutilizables y recetas con rendimiento/merma técnica.<br>- Crear en vivo **1 receta real del prospecto** (o 1 plato + 1 producto de vitrina) vinculando sus insumos.<br>- Mostrar modificadores/extras asociados al producto. |

**Fronteras a aclarar si preguntan:**
- El catálogo se edita desde el panel administrativo web y baja a las terminales; las cajas no editan precios por su cuenta.
- En cocina, hoy no se venden **combos/paquetes** ni hay cambios automáticos de menú por horario.

---

## Etapa 2 — Una venta real

**Objetivo:** Mostrar velocidad en mostrador, cobro bimoneda y emisión de comprobante conforme a la mecánica DT 09-2007.

| Ruta Reventa / Mostrador | Ruta Restaurante / Cocina |
|---|---|
| - Buscar el producto creado por nombre o código y agregarlo al carrito.<br>- Aplicar pago bimoneda (ej. factura en C$ pagada con billete de US$20) o **pago combinado** (efectivo + tarjeta en datáfono externo).<br>- Mostrar cálculo automático de vuelto exacto en C$. | - Seleccionar mesa/mostrador/para llevar y elegir el plato creado con **modificadores** (ej. término, leche, extra).<br>- Emitir comanda en la misma terminal.<br>- Cobrar con pago bimoneda o combinado y emitir el comprobante térmico. |

**Evidencia en vivo:**
- Mostrar el **consecutivo correlativo inalterable** en el ticket impreso desde la terminal integrada (Sunmi/iPOS).

**Fronteras a aclarar si preguntan:**
- Las transacciones con tarjeta se operan en el datáfono bancario externo y se registran en el POS (no hay integración bancaria automática).
- La comanda se imprime en la impresora integrada de la terminal; hoy no hay envío por red a impresora separada de cocina ni monitor KDS.
- Hoy no hay división, traslado ni unión de cuentas abiertas entre mesas, ni autopedido desde menú QR.

---

## Etapa 3 — Inventario y costos

**Objetivo:** Probar que vender impacta de inmediato existencias, Kardex y rentabilidad bruta del producto o plato.

| Ruta Reventa / Mostrador | Ruta Restaurante / Cocina |
|---|---|
| - Entrar al inventario/Kardex del producto recién vendido.<br>- Mostrar el **descuento automático de unidades** y el movimiento registrado con trazabilidad.<br>- Si aplica Pack Retail: mostrar **costo promedio ponderado (CPP)**, alertas de stock mínimo y control de mermas/conteos. | - Entrar al consumo de insumos del plato recién vendido.<br>- Mostrar el **descuento automático de ingredientes** según la receta (y subreceta/merma técnica si aplica).<br>- Simular o explicar el recálculo de **costo por plato y margen bruto** cuando cambia el costo de compra de un insumo. |

**Fronteras a aclarar si preguntan:**
- El margen que calcula el sistema es **margen bruto sobre ventas y costo de recetas/insumos**; no sustituye un estado de resultados (P&L) ni registra gastos operativos (alquiler, planilla, servicios).

---

## Etapa 4 — Caja y auditoría

**Objetivo:** Mostrar control estricto de efectivo y cumplimiento operativo frente a errores o devoluciones, sin borrado de facturas.

**Secuencia común (ambos rubros):**
1. **Apertura de turno:** Mostrar la sesión de caja abierta por usuario con fondo inicial.
2. **Anulación mismo día:** Anular la venta de prueba recién emitida mostrando que:
   - Ninguna factura se puede borrar de la base de datos.
   - Exige **motivo formal** y **autorización por PIN de supervisor**.
   - El folio permanece visible marcado como **ANULADO**.
3. **Nota de Crédito:** Explicar y mostrar el flujo para devoluciones o reversiones de días anteriores mediante **Nota de Crédito** vinculada al comprobante original y con consecutivo propio.
4. **Cierre de turno (Cortes X / Z):** Ejecutar el **arqueo ciego** (el cajero declara lo contado sin ver el teórico antes de cerrar) y mostrar el reporte de diferencias y Cortes X/Z.

**Fronteras a aclarar si preguntan:**
- NHILOS provee la mecánica técnica conforme a la **DT 09-2007**; el trámite de carta de autorización, prefijo y rango ante la DGI corresponde al negocio con su contador.

---

## Etapa 5 — Panel administrativo (Owner Dashboard)

**Objetivo:** Mostrar qué ve el dueño o gerente en tiempo real desde la web y qué entrega a su contador.

**Secuencia común (ambos rubros):**
1. **KPIs y ventas del día:** Total vendido por turno, método de pago y sucursal.
2. **Frescura de sincronización:** Mostrar el indicador que distingue claramente cuándo la terminal sincronizó por última vez y si hay cola pendiente.
3. **Control operativo:** Historial de comprobantes (emitidos, anulados, notas de crédito), estado de inventario, mermas y márgenes brutos.
4. **Exportación real de información:** Descargar/mostrar los **libros de ventas, anulaciones y notas de crédito exportables** listos para entregar al contador.

**Fronteras a aclarar si preguntan:**
- Hoy **no hay exportación contable directa** hacia sistemas contables ni API pública/ERP.
- El panel no reemplaza módulos de tesorería o conciliación bancaria.
- Si el negocio tiene más de una sucursal, cada sucursal opera como cuenta independiente sin consolidación automática en una sola vista.

---

## Etapa 6 — Prueba sin internet en vivo

**Objetivo:** Demostrar con hechos (no con promesas) que la caja no se detiene si se cae la red.

**Secuencia obligatoria en vivo:**
1. **Desconectar la red:** Apagar Wi-Fi / activar modo avión en la terminal POS frente al prospecto.
2. **Cobrar una venta completa sin conexión:** Agregar productos, cobrar y emitir el ticket térmico con su **correlativo local consecutivo**.
3. **Mostrar cola local pendiente:** Enseñar que la venta quedó guardada en el dispositivo y lista para subir.
4. **Reconectar la red:** Volver a conectar el Wi-Fi de la terminal.
5. **Verificar en el Owner Dashboard:** Mostrar cómo la venta aparece en el panel web **en orden y sin duplicados**, actualizando inventario y caja.

**Fronteras a aclarar si preguntan:**
- Si opera **2 o más cajas sin internet**, cada terminal sigue cobrando por su lado sobre su copia local y sincroniza su propia cola al volver la red; hoy las terminales **no se coordinan entre sí en red local (LAN)** durante el corte.
- Los reportes en el panel web esperan a que regrese la conexión en la terminal para reflejar las ventas ocurridas durante el corte.

---

## Cierre de la demostración (3 minutos)

1. **Validar ajuste:** Pregunta directo: *"Con lo que vimos en estos 6 pasos, ¿resuelve el problema principal que me comentaste al inicio?"*
2. **Confirmar alcance:** Ratifica verbalmente el plan recomendado, pack necesario, cantidad de terminales y situación de hardware (kit vs. evaluación).
3. **Comprometer siguiente paso:** Confirma el envío de la **Propuesta Comercial / Cotización-Implementación** por escrito (usando la [plantilla estándar de 14 secciones](plantilla_propuesta_comercial_implementacion_v1.0.md)) con desglose de costos, cronograma real y el criterio de éxito a 30 días.
