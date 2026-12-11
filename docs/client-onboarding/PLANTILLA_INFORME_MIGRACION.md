# Informe de Migración de Datos — NHILOS POS

**Cliente / Razón Social:** `{{NOMBRE_DEL_NEGOCIO}}`  
**Tenant ID:** `{{TENANT_ID}}`  
**Nivel de migración aplicado:** `[Nivel 1: Básica / Nivel 2: Operativa / Nivel 3: Histórica]`  
**Sistema de origen:** `[Excel / Otro POS: _________ / Cuaderno]`  
**Fecha de corte de datos:** `{{FECHA_CORTE}}`  
**Fecha de ejecución:** `{{FECHA_EJECUCION}}`  
**Archivo original recibido y respaldado:** `{{NOMBRE_ARCHIVO_ORIGINAL}}` *(respaldo inalterado archivado: `[ ] Sí`)*  
**Implementador NHILOS:** `{{NOMBRE_IMPLEMENTADOR}}`  
**Responsable del cliente:** `{{NOMBRE_RESPONSABLE}}`

> **PROPÓSITO:** Este documento deja constancia auditable y firmada de qué información se recibió, qué se importó en NHILOS POS, qué registros presentaron incidencias de calidad y qué datos históricos o saldos quedaron excluidos por alcance o normativa fiscal DGI.

---

## 1. Resumen cuantitativo de registros procesados

| Entidad / Plantilla | Registros recibidos | Importados exitosamente | Rechazados / excluidos | Duplicados detectados | Observaciones |
|---|---:|---:|---:|---:|---|
| **Productos** (`plantilla_productos.csv`) | `0` | `0` | `0` | `0` | |
| **Categorías** | `0` | `0` | `0` | `0` | |
| **Insumos** (`plantilla_insumos.csv`) | `0` | `0` | `0` | `0` | |
| **Subrecetas** (`plantilla_subrecetas.csv`) | `0` | `0` | `0` | `0` | |
| **Recetas de productos** (`plantilla_recetas_productos.csv`) | `0` | `0` | `0` | `0` | |
| **Recetas de subrecetas** (`plantilla_recetas_subrecetas.csv`) | `0` | `0` | `0` | `0` | |
| **Proveedores** *(si aplica Nivel 2/3)* | `0` | `0` | `0` | `0` | |
| **TOTAL** | **`0`** | **`0`** | **`0`** | **`0`** | |

---

## 2. Hallazgos de calidad de datos y conciliación

### A. Productos duplicados detectados
*(Listar nombres/códigos duplicados en el archivo de origen y el criterio aplicado: fusionado, conservado o descartado).*
- `[Ninguno / Detallar: ...]`

### B. Productos sin costo registrado
*(Ítems importados con costo pendiente; mientras no tengan costo real, sus márgenes brutos aparecerán incompletos).*
- **Cantidad total:** `0`
- **Detalle:** `[Ninguno / Listar o adjuntar anexo CSV]`

### C. Productos sin categoría asignada
*(Ítems que requirieron asignación a categoría general o corrección previa a producción).*
- **Cantidad total:** `0`
- **Detalle:** `[Ninguno / Listar]`

### D. Diferencias de existencias detectadas
*(Diferencias entre el saldo reportado por el sistema anterior y el conteo físico verificado para el inventario inicial — `R-01`..`R-03`).*
- **Cantidad de ítems con diferencia:** `0`
- **Criterio aplicado:** Prevalece el **conteo físico verificado** al corte (`{{FECHA_CORTE}}`).
- **Detalle:** `[Ninguno / Listar ítems y variación]`

---

## 3. Saldos pendientes no migrados e información histórica excluida

Marcar y detallar explícitamente lo que **NO** forma parte de la carga en NHILOS POS:

- [ ] **Continuidad fiscal DGI (`DT 09-2007`):** No se migraron, renumeraron ni absorbieron folios, series o facturas emitidas en el sistema anterior. El consecutivo de NHILOS POS inicia limpio con el rango autorizado vigente validado con el contador del cliente.
- [ ] **Saldos de cartera / crédito (`#820`):** No se migraron cuentas por cobrar, saldos pendientes de clientes, límites de crédito ni historial de abonos *(cantidad/monto excluido: `________________`)* .
- [ ] **Históricos fuera de alcance:** Ventas cerradas anteriores, movimientos históricos de caja o kardex histórico previo al corte permanecen resguardados en los archivos originales del cliente.

---

## 4. Errores encontrados y observaciones técnicas

| ID | Descripción del error o advertencia | Impacto | Resolución / Acción acordada |
|---|---|---|---|
| `ERR-01` | | | |
| `ERR-02` | | | |

**Notas adicionales de conciliación:**  
`____________________________________________________________________________________`

---

## 5. Aprobación y conformidad de la migración

Al firmar este Informe, ambas partes confirman haber revisado los totales conciliados, los hallazgos de calidad de datos y las exclusiones documentadas en la Sección 3, autorizando el uso de la base cargada para la **Fase 4 (Validación Operativa)**.

| Por el CLIENTE | Por NHILOS POS |
|---|---|
| **Nombre:** _____________________________ | **Nombre:** _____________________________ |
| **Cargo:** ______________________________ | **Cargo:** ______________________________ |
| **Firma:** ______________________________ | **Firma:** ______________________________ |
| **Fecha:** ____ / ____ / 2026 | **Fecha:** ____ / ____ / 2026 |
