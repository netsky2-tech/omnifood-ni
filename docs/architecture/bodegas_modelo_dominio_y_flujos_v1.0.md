# Modelo de Dominio y Flujos de Bodegas (Referencia CapSoft → NHILOS POS)

> **Decisión arquitectónica (Issue #1205 / épico #818):** **Cero existencias "en el aire".** Todo tenant nace con una **`Bodega Principal`** obligatoria (`is_default = true`), y toda operación que altere inventario ocurre sobre una bodega explícita (o resuelve automáticamente a la bodega default). Adoptamos únicamente los **conceptos de dominio** probados del ERP legado *CapSoft* (`Sucursal → Bodega → Saldo por Bodega`, tipos de bodega, `allows_sales`, traslados en 2 pasos con tránsito), **sin tocar ni reemplazar** el motor de costos, CPP, FEFO, Kardex inmutable, FX BCN ni el cumplimiento **Ley 822 / NIC 2 / DGI DT 09-2007** ya probado en **NHILOS POS**.

**Documentos relacionados:**
- Marco normativo de inventario: `docs/inventario_marco_normativo.md` (`R-01`..`R-07`)
- Marco fiscal DGI: `docs/DGI/dgi_marco_normativo_dt09_2007.md` (`DGI-01`..`DGI-11`)
- Issue operativo: [#1205](https://github.com/netsky2-tech/omnifood-ni/issues/1205)
- Épico estructural multi-sucursal: [#818](https://github.com/netsky2-tech/omnifood-ni/issues/818)
- Base implementada en Batch 3B (`P2-9`): `apps/admin_backend/src/migrations/1813000000000-CreateWarehouseTransfers.ts`

---

## 1. Regla de Oro (no negociable)

**NO reemplazar ni reescribir** los subsistemas probados de NHILOS POS:

| Subsistema de NHILOS POS | Por qué NO se toca |
| --- | --- |
| **Motor de costos CPP** (`CostCalculatorService`) | Cumple Ley 822 art. 44 / NIC 2 §25 (`R-01`..`R-03`). CapSoft usaba *último precio de entrada* con bugs en devoluciones. |
| **Valoración `LOWER(costo, mercado)`** (`VALUATION_WRITEDOWN`) | Cumple `R-01` con asientos `quantity = 0` sin distorsionar unidades físicas. |
| **Kardex inmutable append-only** (`inventory_kardex`) | Auditoría DGI / `R-06`. Nunca se hacen `DELETE` ni mutaciones retroactivas. |
| **Lotes y FEFO** (`batches`, `batch_outflow_traces`, `LocalFefoBatchAllocator`) | Trazabilidad real de perecederos y `R-04` (identificación específica). |
| **FX oficial BCN** (`FxRateResolverService`) | Conversión auditada C$ / USD con fuente oficial y fecha de factura. |
| **Concurrencia y aislamiento multi-tenant** (`pessimistic_write` + PostgreSQL `ENABLE/FORCE RLS`) | Protege contra *lost updates*, stock negativo y fuga entre tenants. |
| **Conteos físicos firmados** (`count-session-printable.service.ts` / PDF renderer) | Emite planillas firmadas y fechadas por página (`R-05`). |
| **Offline-First POS** (`Floor` SQLite + `InboundStockProtector`) | El POS opera sin internet con SQLite como fuente de verdad local. |

> [!IMPORTANT]
> Cualquier cambio en bodegas debe **envolver** y **alimentar** estos subsistemas (agregando `warehouse_id` y manteniendo `warehouse_insumo_balances`), **nunca** sustituirlos ni copiar código de CapSoft.

---

## 2. Matriz de Triaje: CapSoft vs. NHILOS POS

Evidencia extraída del repositorio legado `omorales98/CapSoft` (`Backend/app/Models/Inventario/`, `Backend/app/Http/Controllers/Inventario/`, `Backend/app/Http/Controllers/CajaBanco/FacturasController.php`) comparada contra OmniFood NI (`main` post Batch 3B / PR #1206).

### 2.1 Qué adoptamos de CapSoft (diseño conceptual, reescrito en Clean Architecture + DDD)

| Concepto de dominio | Origen en CapSoft | Cómo se adopta en NHILOS POS |
| --- | --- | --- |
| **Jerarquía `Sucursal → Bodega → Saldo`** | `Sucursales` → `Bodegas` (`id_sucursal`) → `BodegaProductos` | Fase 1: `Tenant → Warehouse → WarehouseInsumoBalance`. Fase 3 (#818): añadir `Branch/Sucursal` entre `Tenant` y `Warehouse`. |
| **Propósito y vendibilidad por bodega** | `TipoBodega` + `permite_venta` (`sucursalBodegaVentas()`) | Enum tipado `warehouse_type` (`MAIN`, `SALES_POINT`, `STORAGE`, `PRODUCTION`, `DAMAGED_ADJUSTMENT`, `CONSIGNMENT`) + `allows_sales boolean` + `is_default boolean`. |
| **Protección de bodega principal** | Concepto operativo de bodega raíz | `is_default = true` con índice único parcial por tenant (`UNIQUE (tenant_id) WHERE is_default = true`). No se puede eliminar ni desactivar mientras sea default o la única activa. |
| **Traslados en 2 pasos con tránsito** | `Salidas` (`id_tipo_salida = 4`) → `Entradas` (`id_tipo_entrada = 4`) | Mantener traslado inmediato (**1 paso**, Batch 3B) para movimientos internos del mismo local y agregar modalidad **2 pasos** (`DRAFT → IN_TRANSIT → RECEIVED \| CANCELLED`) con `in_transit_stock` explícito y control de discrepancias (`quantity_dispatched`, `quantity_received`, `quantity_missing`). |
| **Toda operación nace de una bodega** | Compras, entradas, salidas, ventas y devoluciones referencian `id_bodega` | Todas las operaciones de stock (compras, ajustes, mermas, conteos, producción, ventas, anulaciones y notas de crédito con restock) aceptan `warehouseId` opcional y resuelven a la `Bodega Principal` si no se envía. |
| **Separación físico vs. servicio** | `id_tipo_producto = 2` no consulta `bodega_productos` | Mantener `ProductType.SERVICE` fuera de `warehouse_insumo_balances` y `batches` compartiendo el mismo flujo de facturación. |

### 2.2 Qué descartamos de CapSoft (deuda técnica y bugs verificados en código)

| Antipatrón / Bug en CapSoft | Evidencia exacta en CapSoft | Por qué se descarta |
| --- | --- | --- |
| **Costeo por último precio de entrada** | `EntradasController::recibir`, `SalidasController::despachar`, `FacturasController::registrar` (`tipo_movimiento = 1 ORDER BY DESC LIMIT 1`) | Viola consistencia NIC 2 / Ley 822 art. 44 (`R-01`..`R-03`) y falla si no existe entrada previa. |
| **Función SQL duplicada y bug en devoluciones** | `SalidasController::registrarDevolucion` (lee `$costo_promediox['costo_promedio_me']` ignorando `$costo_promediox_me`) | Corrompe el costo en USD en reingresos. |
| **Cero locks de concurrencia** | Ausencia total de `lockForUpdate()` en ventas, salidas y consecutivos | Genera *lost updates*, stock negativo y saltos/colisiones de numeración. |
| **Borrado físico de Kardex por typo** | `SalidasController::anular` línea 608: `if ($salida->estado = 2)` (asignación `=`) + `MovimientosProductos::...->delete()` | Destruye el historial contable/fiscal y no restaura stock (línea 604 comentada). |
| **Anulaciones de factura sin restock (o con signo invertido)** | `FacturasController::anular` no restaura `bodega_productos`; `cancelarFactura` línea 6293 resta en vez de sumar | Rompe la paridad entre ventas anuladas y existencias reales. |
| **Anulación de entradas ya recibidas sin validación** | `EntradasController::anular` cambia `estado = 0` sin verificar si `estado = 2` | Permite anular entradas ya posteadas dejando el stock inflado. |
| **Bug de bodega destino en traslados** | `SalidasController::despachar` línea 739 consulta `BodegaProductos` con `$salida->id_bodega` (origen) en vez de `id_bodega_entrante` | Vincula la recepción destino al registro de saldo equivocado. |
| **Tránsito invisible en valoración** | Sin columna `en_transito` en `inventario.bodega_productos` | El stock despachado desaparece de los reportes de valoración hasta ser recibido. |
| **Enteros mágicos sin enums ni constraints** | `estado` (`0,1,2,3,10,98,99`), `id_tipo_bodega` (`1..6`), `id_tipo_salida` (`1,2,4,7,8,9,10,13,14,15`) | Imposible de mantener; reemplazo obligatorio por enums tipados en PostgreSQL/TypeScript/Dart. |
| **`id_bodega = 1` hardcodeado** | `EntradasController::nuevo` línea 1152 | Incompatible con arquitectura multi-tenant y UUIDs. |
| **Borrado destructivo en un `GET`** | `EntradasController::obtener` elimina borradores `estado = 99` > 5 días al listar | Efecto secundario oculto peligroso. |
| **Modelos duplicados y campos invertidos** | `BodegaProductos.php` vs `BodegasProductos.php`; `TipoBodegaController::registrar` invierte `id_empresa` y `estado` | Ruido y corrupción de datos. |
| **God Controller de 6,503 líneas** | `FacturasController.php` con `exit;` dentro de transacciones | Inmantenible; NHILOS mantiene servicios de dominio cohesivos. |
| **Conteos físicos desconectados** | `InventarioFisicoController` solo genera PDF comparativo sin asientos de ajuste | No cumple el ciclo auditable `R-05` / `R-06`. |

---

## 3. Modelo de Datos Objetivo (Evolución Incremental)

Se construye **directamente sobre** las tablas ya creadas en Batch 3B (`apps/admin_backend/src/modules/inventory/entities/warehouse*.ts`), todas bajo **`ENABLE/FORCE ROW LEVEL SECURITY`** y declaradas en `apps/admin_backend/scripts/schema-rls-coverage-manifest.txt`.

```mermaid
erDiagram
    TENANT ||--o{ BRANCH : "Fase 3 (#818)"
    TENANT ||--|{ WAREHOUSE : "siempre >= 1 (is_default)"
    BRANCH ||--o{ WAREHOUSE : "branch_id (Fase 3)"
    WAREHOUSE ||--o{ WAREHOUSE_INSUMO_BALANCE : "saldos"
    INSUMO ||--o{ WAREHOUSE_INSUMO_BALANCE : "stock por bodega"
    WAREHOUSE ||--o{ WAREHOUSE_TRANSFER : "from_warehouse_id"
    WAREHOUSE ||--o{ WAREHOUSE_TRANSFER : "to_warehouse_id"
    INSUMO ||--o{ WAREHOUSE_TRANSFER : "insumo_id"
    WAREHOUSE ||--o{ INVENTORY_KARDEX : "warehouse_id (Fase 1)"
    WAREHOUSE ||--o{ BATCH : "warehouse_id (Fase 3)"
    WAREHOUSE ||--o{ COUNT_SESSION : "warehouse_id UUID real"
```

### Cambios de esquema por tabla

| Tabla | Estado actual (Batch 3B) | Cambio requerido | Fase |
| --- | --- | --- | --- |
| `warehouses` | `id`, `tenant_id`, `name`, `description`, `is_active`, `created_at`, `updated_at` | Agregar: `is_default boolean NOT NULL DEFAULT false` (`UNIQUE (tenant_id) WHERE is_default = true`), `warehouse_type enum('MAIN','SALES_POINT','STORAGE','PRODUCTION','DAMAGED_ADJUSTMENT','CONSIGNMENT') NOT NULL DEFAULT 'MAIN'`, `allows_sales boolean NOT NULL DEFAULT true`, **`status enum('ACTIVE','FROZEN','INACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE'`** (manteniendo `is_active` sincronizado: `true` para `ACTIVE`/`FROZEN`, `false` para `INACTIVE`/`ARCHIVED`). *(En Fase 3: `branch_id uuid NULL`).* | Fase 1 |
| `warehouse_insumo_balances` | `id`, `tenant_id`, `warehouse_id`, `insumo_id`, `stock decimal(14,4)`, `updated_at` | **Fase 1:** sin cambios estructurales (se mantiene sincronizada por `WarehouseBalanceService`). **Fase 2:** agregar `in_transit_stock decimal(14,4) NOT NULL DEFAULT 0`. | Fase 1 / 2 |
| `warehouse_transfers` | `id`, `tenant_id`, `insumo_id`, `from_warehouse_id`, `to_warehouse_id`, `quantity`, `unit_cost_nio`, `total_cost_nio`, `notes`, `performed_by`, `occurred_at`, `created_at` | **Fase 2:** agregar `status enum('COMPLETED','IN_TRANSIT','RECEIVED','CANCELLED') NOT NULL DEFAULT 'COMPLETED'`, `quantity_dispatched`, `quantity_received`, `quantity_missing`, `dispatched_at`, `dispatched_by`, `received_at`, `received_by`, `cancelled_at`, `cancelled_by`. | Fase 2 |
| `inventory_kardex` | Sin `warehouse_id` | Agregar `warehouse_id uuid NULL` (FK → `warehouses.id`, índice `(tenant_id, warehouse_id, created_at)`). Backfill con la `Bodega Principal` del tenant; nuevos asientos siempre llevan `warehouse_id`. | Fase 1 |
| `batches` | Sin `warehouse_id` | Agregar `warehouse_id uuid NULL` (FK → `warehouses.id`) para FEFO por ubicación real y traslados con lote específico (`R-04`). | Fase 3 (#818) |

### Invariantes matemáticos (obligatorios)

1. **Paridad de stock (Fase 1 — traslados 1 paso):**
   $$\sum_{w \in \text{warehouses}} \text{balance}(w, i).\text{stock} = \text{insumo}(i).\text{stock}$$
2. **Paridad de stock con tránsito (Fase 2 — traslados 2 pasos):**
   $$\sum_{w \in \text{warehouses}} \left(\text{balance}(w, i).\text{stock} + \text{balance}(w, i).\text{in\_transit\_stock}\right) = \text{insumo}(i).\text{stock}$$
3. **Neutralidad de costo en traslados internos (`R-01`):**
   - Un traslado entre bodegas **nunca** altera `insumo.averageCost` ni `insumo.stock` consolidado.
   - Los asientos pareados en `inventory_kardex` (`WAREHOUSE_TRANSFER_OUT` / `WAREHOUSE_TRANSFER_IN`) se emiten al `averageCost` vigente al momento del evento.
4. **Invariante de bodega principal:**
   - Todo tenant tiene **exactamente una** bodega con `is_default = true`, siempre en estado `ACTIVE` (o `FROZEN` temporalmente durante un conteo físico `R-05`; nunca `INACTIVE` ni `ARCHIVED`).

### 3.1 Ciclo de vida de estado de bodega (`status`)

En lugar de depender solo del booleano binario `is_active` (como en CapSoft), `warehouses.status` modela explícitamente los estados operativos reales, manteniendo **`is_active` sincronizado** para 100% retrocompatibilidad:

| Estado | Comportamiento operativo | `is_active` | Reglas de transición |
| --- | --- | --- | --- |
| **`ACTIVE`** | Operación normal (compras, traslados, conteos y ventas si `allows_sales = true`). | `true` | → `FROZEN` (siempre) · → `INACTIVE` (solo si `!is_default`, no es la única activa y `stock == 0 && in_transit_stock == 0`). |
| **`FROZEN`** *(Congelada / En conteo)* | Bloquea ventas, salidas, compras y traslados temporalmente durante conteo físico (`R-05`) o auditoría **sin exigir stock = 0**. | `true` | → `ACTIVE` (al cerrar/descongelar conteo). |
| **`INACTIVE`** *(Desactivada)* | Fuera de operación; no acepta movimientos nuevos pero conserva su histórico. | `false` | → `ACTIVE` (reactivable) · → `ARCHIVED` (solo si `!is_default` y `stock == 0 && in_transit_stock == 0`). |
| **`ARCHIVED`** *(Cierre definitivo)* | Solo lectura histórica para Kardex y auditorías DGI (`R-06`). **Irreversible.** | `false` | Estado terminal (no admite transiciones salientes). |

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> FROZEN : "Congelar (conteo físico / auditoría)"
    FROZEN --> ACTIVE : "Descongelar"
    ACTIVE --> INACTIVE : "Desactivar (!is_default && stock == 0 && in_transit == 0)"
    INACTIVE --> ACTIVE : "Reactivar"
    INACTIVE --> ARCHIVED : "Archivar definitivamente (irreversible)"
    ARCHIVED --> [*]
```

---

## 4. Flujos Operativos Objetivo

### 4.1 Provisioning de Tenant y Backfill (sin romper Kardex ni CPP)

- **Tenants nuevos (`apps/admin_backend/src/modules/platform/services/platform-tenants.service.ts`):**
  Dentro de la misma transacción `runInTenantTransaction` donde se crea `Tenant`, `User (OWNER)`, `SecurityProfile` y suscripción, crear automáticamente:
  - `name: 'Bodega Principal'`
  - `warehouse_type: WarehouseType.MAIN`
  - `is_default: true`
  - `allows_sales: true`
  - `is_active: true`
- **Tenants existentes (migración SQL idempotente):**
  1. Para cada tenant sin bodega `is_default = true`, crear `"Bodega Principal"` (`MAIN`, `is_default = true`, `allows_sales = true`, `is_active = true`).
  2. Asignar `warehouse_id = bodega_principal.id` en `insumos`, `products` e `inventory_kardex` donde `warehouse_id IS NULL`.
  3. Inicializar `warehouse_insumo_balances` con `(tenant_id, bodega_principal.id, insumo.id, insumo.stock)` cuando no exista fila previa.
  4. **No** insertar movimientos sintéticos en `inventory_kardex` ni modificar `average_cost` (preserva `R-01` y auditoría histórica).
- **Onboarding readiness:** `apps/admin_backend/src/modules/onboarding/adapters/inventory-readiness.adapter.ts` ya consulta `Warehouse`; ahora verificará específicamente `is_default = true && is_active = true`.

### 4.2 Helper transaccional único: `WarehouseBalanceService`

En vez de duplicar lógica de saldos en 6 servicios, crear un servicio de dominio cohesivo invocado **dentro de la misma transacción (`EntityManager`)** y con `pessimistic_write` sobre `(tenant_id, warehouse_id, insumo_id)`:

| Método | Propósito |
| --- | --- |
| `resolveWarehouseOrDefault(manager, tenantId, warehouseId?)` | Valida que `warehouseId` pertenezca al tenant y esté activa; si es `undefined`/`null`, resuelve la bodega `is_default = true` del tenant. |
| `applyDelta(manager, { tenantId, warehouseId, insumoId, delta, enforceNegativePolicy })` | Hace *lock + upsert* de `warehouse_insumo_balances`, respeta `negativeStockPolicy === 'RESTRICT'` (nunca permite stock negativo si está restringido) y retorna el saldo actualizado. |
| `assertCanOperate(warehouse, operation)` | Verifica que la bodega esté en `status = ACTIVE` (rechaza con `409 Conflict` / `400` movimientos operativos en `FROZEN`, `INACTIVE` o `ARCHIVED`, permitiendo solo conteo físico sobre `FROZEN`). |
| `assertCanTransitionStatus(manager, tenantId, warehouse, targetStatus)` | Valida la máquina de estados `ACTIVE ↔ FROZEN`, `ACTIVE ↔ INACTIVE` y `INACTIVE → ARCHIVED` (irreversible). Rechaza con `400` pasar a `INACTIVE`/`ARCHIVED` la bodega `is_default = true`, la única activa, o cualquier bodega con `stock > 0` / `in_transit_stock > 0`; mantiene `is_active` sincronizado. |

**Servicios que deben invocarlo (100% de los mutadores reales auditados en `apps/admin_backend/src/`):**

| Flujo | Archivo en `apps/admin_backend/src/` | Nota clave |
| --- | --- | --- |
| Compras, correcciones y reversiones | `modules/inventory/inventory-purchase.service.ts` | Suma/resta en bodega receptora (o default). |
| Carga inicial y ajustes manuales | `modules/inventory/services/inventory-adjustment.service.ts` | Acepta `warehouseId` opcional. |
| Mermas (insumo y producto) | `modules/inventory/shrinkage.service.ts` | Descuenta de bodega afectada (ej. `DAMAGED_ADJUSTMENT` o `MAIN`). |
| Conteos físicos | `modules/inventory/count-session.service.ts` | **Reemplazar** el literal `'WEB_MAIN'` (líneas 186–187) por el UUID real de `Bodega Principal`; comparar varianza contra `balance(warehouseId, insumoId).stock`. |
| Producción / recetas | `modules/inventory/production.service.ts` | Consume insumos de la bodega de producción y acredita producto terminado en bodega destino. |
| Ventas, anulaciones y Notas de Crédito con restock | `modules/sales/services/invoices.service.ts` y `sale-inventory-outcome.service.ts` | Descuenta/restaura en bodega vendible (`allows_sales = true`, default mientras no exista binding por terminal en Fase 3). |
| Remediación de divergencias de ventas | `modules/inventory/services/sale-inventory-remediation.service.ts` | Muta `insumo.stock`, `existenciaActual` e `InventoryMovement`; debe actualizar `warehouse_insumo_balances` sobre la bodega correspondiente (o default). |
| Creación/edición de producto simple con stock espejado | `modules/inventory/product.service.ts` | Cuando espeja stock inicial en `Insumo` (`saved.stock = mirroredStock`), debe asignar `warehouse_id` e inicializar `warehouse_insumo_balances`. |

> **Nota explícita sobre `modules/inventory/inventory-valuation.service.ts`:** `VALUATION_WRITEDOWN` registra asientos `InventoryMovement` con **`quantity = 0`** (ajuste puramente monetario `LOWER(costo, mercado)`, `R-01`), por lo que **NO** modifica unidades físicas en `warehouse_insumo_balances`. Su `warehouse_id` en Kardex queda como `null` o `insumo.warehouse_id` como asiento corporativo de valoración.

> **Eliminación de deuda de Batch 3B:** una vez que todos los **8** servicios anteriores actualicen `warehouse_insumo_balances`, eliminar el *lazy seeding* oportunista de `WarehouseService.transferStock()`.

### 4.2.1 Blindaje contra regresiones (Cero rupturas)

- **Retrocompatibilidad 100% en DTOs y endpoints existentes:** `warehouseId` es siempre opcional y resuelve automáticamente a `"Bodega Principal"`. Ningún cliente POS o dashboard existente se rompe durante el despliegue.
- **Sin cambios en motores probados:** se mantienen intactas las firmas y fórmulas de `CostCalculatorService`, `LocalFefoBatchAllocator`, `FxRateResolverService` e `InboundStockProtector`.
- **Gate obligatorio antes de mergear:** toda la suite existente de inventario y ventas (unit + `.db.spec.ts` + `.db.e2e-spec.ts` + POS Flutter + Owner Dashboard live) debe permanecer **100% PASS**, sin debilitar ni eliminar tests existentes.

### 4.3 Traslados entre Bodegas (1 paso vs. 2 pasos con `IN_TRANSIT`)

```mermaid
stateDiagram-v2
    [*] --> COMPLETED : "Traslado inmediato (1 paso — mismo local, Batch 3B)"
    [*] --> IN_TRANSIT : "Despacho (2 pasos — entre sucursales, Fase 2)"
    IN_TRANSIT --> RECEIVED : "Recepción completa o con discrepancia"
    IN_TRANSIT --> CANCELLED : "Cancelación antes de recibir (revierte origen)"
    RECEIVED --> [*]
    CANCELLED --> [*]
    COMPLETED --> [*]
```

| Evento (Fase 2 — 2 pasos) | `from.stock` | `to.in_transit_stock` | `to.stock` | `insumos.stock` | `averageCost` | Asiento `inventory_kardex` |
| --- | --- | --- | --- | --- | --- | --- |
| **Despacho (`IN_TRANSIT`)** | `-qty` | `+qty` | `0` | **sin cambio** | **sin cambio** | `WAREHOUSE_TRANSFER_OUT` (`-qty`, `warehouse_id = from`) |
| **Recepción completa (`RECEIVED`)** | `0` | `-qty` | `+qty` | **sin cambio** | **sin cambio** | `WAREHOUSE_TRANSFER_IN` (`+qty`, `warehouse_id = to`) |
| **Recepción con faltante (`missing = qty - rec`)** | `0` | `-qty` | `+rec` | `-missing` *(vía ajuste/merma)* | **sin cambio** | `WAREHOUSE_TRANSFER_IN` (`+rec`) + `SHRINKAGE`/`ADJUSTMENT` auditado por `-missing` |
| **Cancelación antes de recibir (`CANCELLED`)** | `+qty` | `-qty` | `0` | **sin cambio** | **sin cambio** | Asiento compensatorio `WAREHOUSE_TRANSFER_CANCEL_IN` (`+qty`, `warehouse_id = from`) — **jamás borrar filas** |

### 4.4 Sincronización Offline-First POS ↔ Nube

1. **Inbound (`apps/admin_backend/src/modules/sales/services/inbound-sync.service.ts` + `inbound-sync.dto.ts`):**
   - Agregar `warehouses` a `InboundSyncDeltasDto`: `{ id, name, description, warehouseType, allowsSales, isDefault, status, isActive, updatedAt }`.
   - Hidratar `WarehouseDao` en `apps/pos_app/lib/data/services/sync_service.dart` sin borrar bodegas locales pendientes de subida.
   - *(Fase 1 o Fase 2 opcional):* incluir `warehouseBalances` de solo lectura para consulta en el POS, respetando `InboundStockProtector` para no pisar ventas locales pendientes.
2. **Floor SQLite (`apps/pos_app/lib/data/models/inventory/warehouse_entity.dart`):**
   - Agregar `isDefault`, `warehouseType`, `allowsSales`, `status`, `updatedAt`, `syncStatus` con migración segura de Floor (`schema version +1`).
3. **Outbound:**
   - Si se crean/editan bodegas en el POS, sincronizarlas con UUID estable hacia `POST /inventory/warehouses` (idempotente por `id`) antes de subir conteos físicos o compras que las referencien.

---

## 5. Cumplimiento Normativo (`docs/inventario_marco_normativo.md` y DGI)

| Requisito | Regla | Cómo cumple este diseño |
| --- | --- | --- |
| **R-01** | Ley 822 art. 44 — `LOWER(costo, mercado)` | Los traslados y el backfill de `warehouse_insumo_balances` son costo-neutrales; no alteran `average_cost` ni `VALUATION_WRITEDOWN`. |
| **R-02** | Ley 822 art. 44 — bloqueo de método | El método de valuación sigue intacto y único por tenant; agregar bodegas no permite cambiar de método. |
| **R-03** | NIC 2 §25 — consistencia | Un mismo CPP rige el insumo comparable en todas las bodegas del tenant. |
| **R-04** | NIC 2 §23–24 — identificación específica | Fase 3 añade `batches.warehouse_id` para que lotes perecederos y no intercambiables mantengan costo específico y ubicación real. |
| **R-05** | Regl. Ley 822 art. 33 — inventario físico firmado | `CountSession` deja de usar `'WEB_MAIN'` y se amarra al UUID real de la bodega, conciliando contra su saldo y conservando el PDF firmado por página. |
| **R-06** | Regl. Ley 822 art. 33 — registros auditables DGI | `inventory_kardex.warehouse_id` permite auditar/exportar movimientos por bodega; prohibido borrar filas de Kardex al anular. |
| **R-07** | NIC 2 §25 — prohibición LIFO/UEPS bajo NIIF | Sin cambios; permanece explícitamente declarado en el marco normativo. |
| **DGI-01..11** | DT 09-2007 — inmutabilidad de facturas | Anulaciones y Notas de Crédito con restock revierten stock vía asientos compensatorios sobre la bodega correspondiente, nunca borrando facturas. |

---

## 6. Hoja de Ruta en Fases Pequeñas

| Fase | Alcance | Dependencia / Tracking |
| --- | --- | --- |
| **Fase 1 (alcance directo de #1205)** | `is_default`, `warehouse_type`, `allows_sales` y `status` (`ACTIVE \| FROZEN \| INACTIVE \| ARCHIVED` con `is_active` sincronizado) en `warehouses`; auto-creación de `"Bodega Principal"` en `platform-tenants.service.ts`; backfill idempotente; `inventory_kardex.warehouse_id`; `WarehouseBalanceService` en los 8 servicios mutadores + `CountSession` (adiós `'WEB_MAIN'`); validación de transiciones de estado (`FROZEN`, `INACTIVE`, `ARCHIVED`); sync inbound/outbound de `warehouses` en POS; UI Owner Dashboard (editar/congelar/desactivar/archivar bodega, badge `Principal`, selector de bodega en compras/ajustes/mermas/conteos, saldo disponible en `TransferWarehouseDialog`) y UI POS (`warehouse_view.dart` sincronizado). | **Issue #1205** |
| **Fase 2 (follow-up traslados inter-sucursal)** | `warehouse_insumo_balances.in_transit_stock`, `warehouse_transfers` con estados (`COMPLETED`, `IN_TRANSIT`, `RECEIVED`, `CANCELLED`), recepción con discrepancias y cancelación reversible antes de recibir. | Follow-up de #1205 |
| **Fase 3 (multi-sucursal completo)** | Entidad `Branch/Sucursal`, `warehouses.branch_id`, `batches.warehouse_id` (FEFO multi-bodega), asignación de Terminal POS → bodega vendible (`allows_sales = true`). | **Épico #818** |

---

## 7. Checklist de Verificación (cuando se implemente)

- [ ] **Backend (`.db.e2e-spec.ts` + PostgreSQL real + `NOSUPERUSER NOBYPASSRLS`):**
  - Tenant nuevo nace con `"Bodega Principal"` (`is_default = true`, `warehouse_type = 'MAIN'`, `allows_sales = true`).
  - Backfill inicializa `warehouse_id` y `warehouse_insumo_balances` sin alterar `inventory_kardex` ni `average_cost`.
  - Compras, ajustes, mermas, conteos, producción, ventas, anulaciones y NC con restock mantienen `SUM(balances) == insumos.stock`.
  - Transiciones de `status`: `FROZEN` bloquea ventas/salidas/traslados sin exigir `stock = 0`; desactivar/archivar bodega `is_default = true`, única activa, o con saldo > 0 retorna `400`; `ARCHIVED` es irreversible (rechaza reactivación y movimientos).
  - Aislamiento FORCE RLS intacto y `schema-rls-coverage-manifest.txt` actualizado.
- [ ] **Owner Dashboard (`*.live.spec.ts` + screenshots `1440×900` y `390×844`):**
  - `"Bodega Principal"` visible con badge `Principal` y saldos reales.
  - Crear segunda bodega, editar, intentar desactivar default (bloqueado), ejecutar traslado viendo saldo origen disponible y verificar persistencia tras reload.
- [ ] **POS (S23 físico `lib/main.dart` + taps reales + screenshots):**
  - Tras vincular un POS nuevo, `Gestión de Almacenes` muestra `"Bodega Principal"` sincronizada desde la nube (nunca *"No hay almacenes registrados"* cuando ya existen productos/existencias).
  - Crear/editar bodega y confirmar que no duplica al sincronizar.
