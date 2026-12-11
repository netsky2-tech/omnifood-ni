# Paquete Operativo de Implementación — NHILOS POS (`docs/client-onboarding/`)

Este directorio centraliza el ciclo completo de **onboarding e implementación en 7 fases** para llevar a cada cliente desde la firma de la propuesta hasta una operación estable y auditada a 30 días, reutilizando las plantillas existentes sin duplicar formatos.

---

## Mapa de las 7 Fases de Implementación

| Fase | Nombre | Propósito principal | Artefacto / Herramienta |
|---|---|---|---|
| **Fase 1** | **Diagnóstico y levantamiento de requisitos** | Recopilar datos generales/fiscales, modalidad (A o B), usuarios y estructura de operación. | [`PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md`](PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md) |
| **Fase 2** | **Preparación de catálogo, insumos y recetas** | Estructurar productos, precios, insumos, subrecetas y conteo físico inicial (o depurar exportaciones). | [`GUIA_RECETAS_CLIENTE.md`](GUIA_RECETAS_CLIENTE.md), [`PROTOCOLO_MIGRACION_DATOS.md`](PROTOCOLO_MIGRACION_DATOS.md) y las 5 plantillas CSV |
| **Fase 3** | **Configuración, migración e importación en plataforma** | Alta de tenant, configuración fiscal, hardware (`CD-08`), importación en `SetupCenterView` y conciliación. | [`PROTOCOLO_MIGRACION_DATOS.md`](PROTOCOLO_MIGRACION_DATOS.md), [`PLANTILLA_INFORME_MIGRACION.md`](PLANTILLA_INFORME_MIGRACION.md), [`../nhilos/runbooks/nhilos_op01_customer_provisioning_runbook_v0.1.md`](../nhilos/runbooks/nhilos_op01_customer_provisioning_runbook_v0.1.md) y [`../nhilos/go_live/nhilos_hardware_acceptance_checklist_v0.1.md`](../nhilos/go_live/nhilos_hardware_acceptance_checklist_v0.1.md) |
| **Fase 4** | **Validación operativa (pre-go-live)** | Ejecutar y firmar matriz de pruebas reales sin quemar correlativos fiscales DGI. | [`PLANTILLA_ACTA_VALIDACION_OPERATIVA.md`](PLANTILLA_ACTA_VALIDACION_OPERATIVA.md) |
| **Fase 5** | **Capacitación por perfil** | Entrenamiento diferenciado por rol y entrega de material breve de consulta cotidiana. | [`GUIA_CAPACITACION_POR_ROL.md`](GUIA_CAPACITACION_POR_ROL.md) y [`../nhilos/go_live/nhilos_training_record_v0.1.md`](../nhilos/go_live/nhilos_training_record_v0.1.md) |
| **Fase 6** | **Puesta en marcha (Go-Live)** | Acompañamiento en el primer turno real y firma del gatillo formal de suscripción. | [`PLANTILLA_ACTA_PUESTA_EN_MARCHA_Y_SEGUIMIENTO.md`](PLANTILLA_ACTA_PUESTA_EN_MARCHA_Y_SEGUIMIENTO.md) y [`../nhilos/go_live/nhilos_golive_acceptance_record_v0.1.md`](../nhilos/go_live/nhilos_golive_acceptance_record_v0.1.md) |
| **Fase 7** | **Seguimiento 3 / 7 / 30 días** | Revisión estructurada de adopción, cierres, inventario y criterio de éxito a 30 días. | [`PLANTILLA_ACTA_PUESTA_EN_MARCHA_Y_SEGUIMIENTO.md`](PLANTILLA_ACTA_PUESTA_EN_MARCHA_Y_SEGUIMIENTO.md) (Parte II) |

---

## Plantillas CSV existentes (no duplicar)

| Archivo | Uso |
|---|---|
| [`plantilla_productos.csv`](plantilla_productos.csv) | Productos de venta, categorías, precios base y tipo de producto (`SIMPLE` / preparado). |
| [`plantilla_insumos.csv`](plantilla_insumos.csv) | Materias primas, empaques, unidades de control, costo de compra y stock inicial contado. |
| [`plantilla_subrecetas.csv`](plantilla_subrecetas.csv) | Preparaciones intermedias reutilizables (salsas, bases, masas) y su rendimiento por lote. |
| [`plantilla_recetas_productos.csv`](plantilla_recetas_productos.csv) | Desglose de ingredientes y cantidades por cada producto preparado. |
| [`plantilla_recetas_subrecetas.csv`](plantilla_recetas_subrecetas.csv) | Ingredientes que componen cada subreceta. |

---

## Diferenciación operativa según madurez del cliente

### 1. Cliente con negocio establecido (viene de otro POS, Excel o cuaderno)
- **Recepción y acotamiento:** Seguir el [`PROTOCOLO_MIGRACION_DATOS.md`](PROTOCOLO_MIGRACION_DATOS.md) (3 niveles y 9 pasos) para traducir el **catálogo activo, precios, insumos y recetas vigentes** al formato de las plantillas CSV estándar (incluido en el setup base).
- **Limpieza, conciliación y cierre:** Antes de importar en `SetupCenterView` (`CatalogAcquisitionModal`), el implementador y el responsable del cliente depuran productos descontinuados, unifican unidades de medida (`g`, `ml`, `unidad`), eliminan duplicados y firman el [`PLANTILLA_INFORME_MIGRACION.md`](PLANTILLA_INFORME_MIGRACION.md).
- **Alcance de migración:** Los **históricos de ventas, facturas cerradas o movimientos históricos de inventario** quedan **fuera del setup base**; si el cliente los solicita, se cotizan aparte (`US$75.00 / lote` conforme a la propuesta comercial).
- **Inventario inicial:** Siempre se carga con conteo físico real previo al arranque, nunca arrastrando saldos sin verificar de sistemas anteriores.

### 2. Cliente nuevo desde cero (apertura o sin sistema previo)
- **Uso guiado de las 5 plantillas CSV:** Se parte directamente de [`PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md`](PLANTILLA_REQUISITOS_PUESTA_EN_MARCHA.md) y [`GUIA_RECETAS_CLIENTE.md`](GUIA_RECETAS_CLIENTE.md), llenando en orden:
  1. `plantilla_insumos.csv`
  2. `plantilla_subrecetas.csv` + `plantilla_recetas_subrecetas.csv` (si aplica cocina)
  3. `plantilla_productos.csv` + `plantilla_recetas_productos.csv`
- **Elección de modalidad:** Acordar explícitamente si arranca en **Modalidad A (Inicio rápido)** —solo catálogo/precios, advirtiendo que costos, márgenes y mermas quedan pendientes— o **Modalidad B (Control completo, recomendada)** con insumos, inventario inicial y recetas desde el Día 1.

---

## Documentos comerciales y de soporte relacionados

- Paquete comercial (Diagnóstico, Demo 6 etapas, Propuesta-Implementación 14 puntos): [`../nhilos/comercial/README.md`](../nhilos/comercial/README.md)
- Política de soporte y horarios reales (`NH-POL-SUP-001`): [`../nhilos/contracts/nhilos_support_policy_v0.1.md`](../nhilos/contracts/nhilos_support_policy_v0.1.md)
- Marco normativo DGI (DT 09-2007): [`../DGI/dgi_marco_normativo_dt09_2007.md`](../DGI/dgi_marco_normativo_dt09_2007.md)
