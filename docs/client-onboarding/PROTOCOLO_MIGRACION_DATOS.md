# Protocolo Estándar de Migración de Datos — NHILOS POS

**Propósito:** Definir los niveles de migración, el proceso controlado en 9 pasos y las fronteras fiscales y técnicas aplicables cuando un cliente proviene de otro sistema POS, Excel o registro manual.  
**Entregable obligatorio de cierre:** [`PLANTILLA_INFORME_MIGRACION.md`](PLANTILLA_INFORME_MIGRACION.md).  
**Documentos relacionados:** [`PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md`](PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md), [`README.md`](README.md) y [`../nhilos/comercial/plantilla_propuesta_comercial_implementacion_v1.0.md`](../nhilos/comercial/plantilla_propuesta_comercial_implementacion_v1.0.md).

---

## 1. Principios y fronteras no negociables

1. **Sin promesa de migración universal automática:** Cada sistema de origen exporta estructuras distintas; la migración se acota al nivel contratado por escrito en la propuesta comercial.
2. **Separación estricta de continuidad fiscal DGI (`DT 09-2007`):**
   - NHILOS POS **nunca renumera comprobantes históricos** ni absorbe folios o series emitidas en sistemas anteriores.
   - El sistema arranca en producción con el **rango y serie autorizados vigentes** confirmados con el contador del negocio (ver [`../DGI/dgi_marco_normativo_dt09_2007.md`](../DGI/dgi_marco_normativo_dt09_2007.md)).
   - Cualquier respaldo histórico de facturas anteriores permanece en archivo del cliente en su sistema previo o en respaldo documental externo.
3. **Exclusión explícita de cartera y crédito (`#820`):** Saldos por cobrar a clientes, límites de crédito y abonos históricos **no se migran** mientras el módulo no esté operativo.
4. **Normativa de inventario (`docs/inventario_marco_normativo.md` `R-01`..`R-03`):**
   - Las existencias iniciales se cargan únicamente a partir de un **conteo físico verificado** cercano a la fecha de corte, nunca arrastrando saldos sin depurar.
   - Los costos iniciales ingresan respetando el **menor entre costo o valor de mercado** y generan su trazabilidad inicial en Kardex.

---

## 2. Los 3 niveles de migración

| Nivel | Alcance incluido | Relación con el setup | Qué queda fuera |
|---|---|---|---|
| **Nivel 1 — Migración básica** | Catálogo de **productos**, **categorías**, **precios de venta actuales**, **costos actuales** y **existencias iniciales** contadas. | Incluida / alineada con el **setup base** mediante las plantillas CSV estándar. | Recetas, subrecetas, proveedores, históricos de ventas, folios DGI previos y cartera/crédito. |
| **Nivel 2 — Migración operativa** | Todo lo del Nivel 1 **+** **proveedores**, **insumos**, **subrecetas** y **recetas** validadas con unidades de medida consistentes. | Incluida en el **setup base** si el cliente entrega los datos en las 5 plantillas CSV (Modalidad B de [`PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md`](PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md)). Si requiere limpieza pesada de exportaciones crudas, se cotiza aparte. | Históricos de ventas/movimientos, folios DGI previos y cartera/crédito. |
| **Nivel 3 — Migración histórica** | Todo lo del Nivel 2 **+** información histórica compatible acordada expresamente por escrito según sistema de origen. | **Fuera del setup base.** Alcance y presupuesto específico (`US$75.00 / lote` o cotización a medida). | **Nunca** se mezcla con continuidad fiscal DGI ni renumeración de comprobantes anteriores; **excluye** saldos de cartera/crédito (`#820`). |

---

## 3. Proceso estándar de migración en 9 pasos

| Paso | Nombre | Qué se ejecuta | Criterio de control / salida |
|---|---|---|---|
| **1** | **Recepción de archivos y respaldos del sistema anterior** | Recibir exportaciones (`.csv`, `.xlsx`, respaldos tabulares) del cliente y registrar fecha/hora de corte y nombre exacto del archivo recibido. | Archivo original guardado sin modificar en carpeta de respaldo de solo lectura. |
| **2** | **Identificación de formatos y estructuras de datos** | Revisar codificación (`UTF-8`), separadores, columnas disponibles, monedas (`NIO`/`USD`) y unidades de medida del sistema de origen. | Diagnóstico de brechas: qué columnas existen y qué campos obligatorios faltan (ej. costos o categorías). |
| **3** | **Depuración de duplicados y datos inconsistentes** | Detectar y resolver con el responsable del cliente: productos duplicados, códigos repetidos, ítems descontinuados, precios en cero no intencionales y unidades incompatibles. | Lista depurada aprobada por el cliente; duplicados documentados. |
| **4** | **Mapeo de campos hacia plantillas / esquema NHILOS** | Trasladar los datos depurados al formato exacto de las 5 plantillas CSV: [`plantilla_productos.csv`](plantilla_productos.csv), [`plantilla_insumos.csv`](plantilla_insumos.csv), [`plantilla_subrecetas.csv`](plantilla_subrecetas.csv), [`plantilla_recetas_productos.csv`](plantilla_recetas_productos.csv) y [`plantilla_recetas_subrecetas.csv`](plantilla_recetas_subrecetas.csv). | Archivos CSV listos para validación de importación sin columnas extra ni formatos rotos. |
| **5** | **Importación de prueba en entorno controlado** | Ejecutar `preview` / importación de prueba en entorno controlado o staging (sin tocar producción ni quemar folios DGI). | Conteo exacto de registros válidos, rechazados y advertencias antes de tocar producción. |
| **6** | **Validación de cantidades, saldos y registros** | Verificar con el cliente muestras de precios, costos, recetas, unidades y existencias iniciales frente al conteo físico. | Diferencias de existencias y productos sin costo/categoría identificados y resueltos o documentados. |
| **7** | **Importación definitiva** | Ejecutar la carga definitiva en el tenant de producción del cliente dentro de la ventana acordada en el cronograma. | Catálogo, insumos y recetas activos en producción. |
| **8** | **Conciliación entre datos anteriores y nuevos** | Comparar totales entre el archivo de origen y el estado en NHILOS POS: recibidos vs. importados vs. rechazados, duplicados excluidos y saldos no migrados. | Cuadre numérico documentado en el **Informe de Migración**. |
| **9** | **Respaldo del archivo original y firma de aprobación** | Archivar el respaldo original inalterado junto con el [`PLANTILLA_INFORME_MIGRACION.md`](PLANTILLA_INFORME_MIGRACION.md) completado y recabar la firma de ambas partes. | Informe de Migración firmado; habilita el pase a Fase 4 (Validación Operativa). |
