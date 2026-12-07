# Acta de Validación Operativa (Fase 4 — Pre-Go-Live) — NHILOS POS

**Cliente / Razón Social:** `{{NOMBRE_DEL_NEGOCIO}}`  
**Tenant ID:** `{{TENANT_ID}}`  
**Sucursal:** `{{SUCURSAL}}`  
**Rubro / Modalidad:** `[Reventa-Mostrador / Cafetería / Restaurante / Híbrido]`  
**Fecha de validación:** `{{FECHA}}`  
**Responsable del cliente:** `{{NOMBRE_RESPONSABLE}}`  
**Implementador NHILOS:** `{{NOMBRE_IMPLEMENTADOR}}`

---

## 1. Protocolo de Protección Fiscal DGI (Obligatorio antes de probar)

> **REGLA DE INMUTABILIDAD DGI (DT 09-2007):** En NHILOS POS ninguna factura emitida se borra ni se reinicia el consecutivo fiscal una vez cargado el rango autorizado de producción.

Para validar toda la operación sin quemar ni alterar folios fiscales reales:
1. **Entorno controlado:** Ejecutar estas pruebas en un **tenant de pruebas / staging** o en la configuración previa **antes** de cargar la serie, prefijo y rango de folios autorizado por la DGI en producción.
2. **Validación final de producción:** Una vez aprobada esta matriz, al cargar la serie y rango real DGI en producción, emitir únicamente **1 ticket de verificación controlada** (o anularlo formalmente con motivo y PIN de supervisor si es comprobante de prueba en el día, dejando registro en el libro de anulaciones).

---

## 2. Matriz de Pruebas Operativas (Core — Todos los negocios)

Marcar cada escenario ejecutado en presencia del responsable del cliente:

| ID | Escenario de prueba | Resultado esperado verificable | Estado | Evidencia / Obs. |
|---|---|---|---|---|
| **VAL-01** | **Creación / verificación de producto** | El producto aparece en el catálogo del POS con su categoría, precio correcto y unidad de medida tras sincronizar desde el Owner Dashboard. | `[ ] Pasa / [ ] Falla` | |
| **VAL-02** | **Venta en Córdobas (NIO)** | Cobro rápido en C$, cálculo automático de vuelto exacto e impresión térmica legible en la terminal integrada. | `[ ] Pasa / [ ] Falla` | |
| **VAL-03** | **Venta en Dólares (USD)** | Recepción de pago en USD aplicando el tipo de cambio comercial configurado y cálculo correcto del vuelto en C$. | `[ ] Pasa / [ ] Falla` | |
| **VAL-04** | **Pago mixto / combinado** | Cobro dividido (ej. parte efectivo NIO/USD + parte tarjeta registrada tras operar el datáfono bancario externo) con total cuadrado. | `[ ] Pasa / [ ] Falla` | |
| **VAL-05** | **Descuento de inventario — Reventa** *(si aplica)* | Al vender un producto simple/reventa, se descuenta la cantidad exacta del stock y queda el movimiento en Kardex. | `[ ] Pasa / [ ] Falla / [ ] N/A` | |
| **VAL-06** | **Descuento de inventario — Receta** *(si aplica)* | Al vender un plato preparado, se descuentan automáticamente sus insumos/subrecetas y se refleja el costo bruto del plato. | `[ ] Pasa / [ ] Falla / [ ] N/A` | |
| **VAL-07** | **Anulación y auditoría** | Anulación mismo día exige **motivo formal** y **PIN de supervisor**; la factura no se borra y queda marcada como `ANULADA`. Se verifica el flujo de **Nota de Crédito** para reversiones. | `[ ] Pasa / [ ] Falla` | |
| **VAL-08** | **Cierre de caja y diferencias** | Apertura con fondo inicial, ejecución de **arqueo ciego** al cierre (Cortes X/Z) y cálculo correcto de sobrante/faltante por método de pago. | `[ ] Pasa / [ ] Falla` | |
| **VAL-09** | **Desconexión offline + reconexión** | Con Wi-Fi apagado / modo avión, la terminal cobra y emite ticket con correlativo local; al reconectar, la venta sube al panel en orden y **sin duplicados**. *(En multi-terminal: cada caja opera independiente sin LAN).* | `[ ] Pasa / [ ] Falla` | |
| **VAL-10** | **Cuadre de reportes en Owner Dashboard** | Las ventas, anulaciones, Notas de Crédito, cierres e inventario coinciden con las pruebas ejecutadas y los libros exportables descargan correctamente. | `[ ] Pasa / [ ] Falla` | |

---

## 3. Bloque Condicional — Restaurante / Cafetería con Cocina

*(Completar únicamente si el cliente opera con servicio de mesas o preparación en cocina; de lo contrario marcar **N/A**).*

| ID | Escenario de prueba | Resultado esperado verificable | Estado | Evidencia / Obs. |
|---|---|---|---|---|
| **COC-01** | **Mesas, mostrador y para llevar** | Selección correcta del tipo de servicio en la misma terminal, retención (*hold*) y recuperación de cuenta abierta. | `[ ] Pasa / [ ] Falla / [ ] N/A` | |
| **COC-02** | **Modificadores y extras** | Selección de variantes/extras (ej. término, tipo de leche, adiciones) con ajuste correcto de precio y descripción en comanda. | `[ ] Pasa / [ ] Falla / [ ] N/A` | |
| **COC-03** | **Comanda en terminal integrada** | Impresión de comanda desde la impresora térmica integrada de la terminal Sunmi/iPOS. | `[ ] Pasa / [ ] Falla / [ ] N/A` | |

**Fronteras confirmadas con el cliente en esta prueba:**
- La impresión de comandas ocurre en la terminal integrada (no incluye monitor KDS ni impresora de red separada en cocina).
- No incluye combos/paquetes promocionales, autopedido por menú QR ni división, traslado o unión de cuentas abiertas entre mesas.

---

## 4. Dictamen de Validación Pre-Go-Live

- [ ] **APROBADO PARA GO-LIVE:** Todos los escenarios aplicables pasaron satisfactoriamente; se autoriza cargar/validar parámetros definitivos de producción y pasar a Capacitación (Fase 5) / Puesta en Marcha (Fase 6).
- [ ] **PENDIENTE DE CORRECCIÓN:** Se detectaron hallazgos bloqueantes detallados abajo; no se sale a producción hasta re-ejecutar las pruebas fallidas.

**Observaciones:**  
`____________________________________________________________________________________`

| Por el CLIENTE | Por NHILOS POS |
|---|---|
| **Nombre:** _____________________________ | **Nombre:** _____________________________ |
| **Firma:** ______________________________ | **Firma:** ______________________________ |
| **Fecha:** ____ / ____ / 2026 | **Fecha:** ____ / ____ / 2026 |
