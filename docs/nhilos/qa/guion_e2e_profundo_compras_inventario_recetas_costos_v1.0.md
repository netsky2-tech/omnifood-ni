# Diagnóstico Profundo y Guión E2E Real: Compras → Inventario → Recetas → Descuento → Costos → Reversiones

**Fecha de corte:** 21 de diciembre de 2026  
**Alcance:** Auditoría línea por línea en `apps/admin_backend`, `apps/owner_dashboard` y `apps/pos_app` sobre todo el ciclo de vida de insumos, unidades de medida (UoM), compras, lotes, mermas, conteos físicos, recetas (BOM), modificadores, descuento en venta (online/offline), COGS/márgenes y reversiones (anulación / Nota de Crédito).

**Documento hermano (promesas globales de web + redes):**  
Ver [auditoria_promesas_y_guion_e2e_real_v1.0.md](./auditoria_promesas_y_guion_e2e_real_v1.0.md).

---

## 1. Diagnóstico Honesto de Código y UX (9 Hallazgos P0 / P1 / P2)

### Severidad P0 — Integridad Contable, Stock y Matemática

#### P0-1: `technicalShrinkPct` descuenta la cantidad *neta* en lugar de la *bruta* (stock fantasma y COGS roto)
- **Dónde ocurre:**
  - Backend: `apps/admin_backend/src/modules/inventory/recipe.service.ts:236-240`
    ```ts
    const netUsableQuantity = round4(
      (component.grossQuantity * (1 - component.technicalShrinkPct / 100)) / yieldQuantity,
    );
    // guardado en RecipeDetail.quantity
    ```
  - POS: `apps/pos_app/lib/domain/usecases/inventory/checkout_inventory_preparation_service.dart:183` replica la misma fórmula (`netQuantityPerSaleUnit`).
  - Explosión BOM: `bom-explosion.service.ts:40` descuenta `component.quantity * orderQuantity`.
- **Impacto real:** Si una hamburguesa lleva **`200 g`** de carne cruda (`grossQuantity = 200`) con **`20%`** de merma por cocción (`technicalShrinkPct = 20`), **200 g salen realmente del congelador**, pero el sistema solo descuenta **`160 g`**, dejando **`40 g` fantasma** en cada venta.
- **Doble daño:** `CostCalculatorService.calculateRecipeTheoreticalCost()` (`cost-calculator.service.ts:138`) sí costea usando `grossQuantity` (`200 g`), por lo que el **costo teórico de la receta y el COGS real de venta divergen permanentemente** por el porcentaje de merma.

#### P0-2: `correctPurchase()` y el restock de Notas de Crédito **no actualizan `batches`**
- **Dónde ocurre:**
  - `apps/admin_backend/src/modules/inventory/inventory-purchase.service.ts:651-728` (`correctPurchase`).
  - `apps/admin_backend/src/modules/sales/services/invoices.service.ts:4070-4112` (`appendCreditNoteCompensation`) y `:4144-4295` (`appendAdminCreditNoteInventoryReversal`).
- **Impacto real:** Ambos actualizan `insumo.stock`, pero **nunca** ajustan ni restauran `batches.remaining_stock` (falta `restoreBatchInflow()`). En cualquier insumo perecedero o con control de lotes, la paridad `SUM(batches.remaining_stock) === insumo.stock` se rompe de inmediato: el próximo conteo o merma puede fallar con `BALANCE_INSUFFICIENT`, y la siguiente venta genera una divergencia falsa `LOT_COVERAGE_INSUFFICIENT`.

#### P0-3: Stock negativo antes de compra/corrección corrompe CPP (negativo en Backend, `NaN` en POS)
- **Dónde ocurre:**
  - Backend: `apps/admin_backend/src/modules/inventory/cost-calculator.service.ts:112-119` (`calculatePurchaseCpp`).
    - Ejemplo: `previousStock = -10 @ C$100`, compra `+12 @ C$60` → `projectedStock = 2` → `projectedCppNio = (-1000 + 720) / 2 = -C$140.00`.
    - Misma fórmula en `correctPurchase()` (`inventory-purchase.service.ts:654-661`).
  - POS: `apps/pos_app/lib/domain/services/inventory/movement_engine_impl.dart:93-97` (`recordPurchase`).
    - **Sin guarda de división por cero:** cuando `insumo.stock + quantity == 0`, persiste **`NaN` o `Infinity`** en `insumos.average_cost` de SQLite.

#### P0-4: Reversiones locales en POS ignoran modificadores/snapshot y las NC de POS nunca sincronizan al backend
- **Dónde ocurre:**
  - `apps/pos_app/lib/data/repositories/sales/sales_repository_impl.dart:1154-1161` (`voidInvoice`) y `:1635-1640` (`_buildCreditNoteMovements`) llaman `reverseInventoryUseCase.execute(items, ...)` re-explotando la receta base e **ignorando `item.modifiers` y los `inventory_movements` congelados en `SALE_TIME_V1`**.
    - Anular un Latte con `SWAP: Leche entera → Leche de almendra` devuelve **Leche entera** (que nunca salió) y no devuelve **Leche de almendra**.
    - Anular un Latte con `ADD: Extra Shot` no devuelve el shot adicional.
    - Anular una venta `PENDING_RECIPE` (0 movimientos descontados) después de publicar receta **agrega stock fantasma** localmente.
  - `apps/pos_app/lib/data/services/sync_service.dart:700` excluye `type != 'creditNote'` (`DEC-3` / `DSI-6`) y `:778-791` excluye `_isCreditNoteRestockMovement`. Las Notas de Crédito emitidas desde POS **no llegan al backend ni revierten COGS en la nube**.

---

### Severidad P1 — Bloqueadores de UX, Reportes y Operación Diaria

#### P1-5: Compras limitadas a **1 insumo por número de factura** + sin UI para corregir compras
- **Dónde ocurre:**
  - `inventory-purchase.service.ts:421-438` impone índice único sobre **`(tenant_id, supplier_id, invoice_number)`**.
  - `apps/owner_dashboard/src/features/inventory/purchases-form.tsx` solo envía 1 insumo por submit.
  - `purchases-tab.tsx` **no tiene botón ni diálogo** para invocar `POST /inventory/purchases/:id/correction`.
- **Impacto real:** Un negocio que compra 15 productos en una sola factura real de proveedor **no puede** ingresar la 2.ª línea con el número real (lanza `409 ConflictException`). Tiene que inventar sufijos (`FAC-100-1`, `FAC-100-2`), lo cual dificulta la conciliación real con el contador.

#### P1-6: Ventas `APPLIED_WITH_DIVERGENCE` se clasifican mal como sin costo en el Dashboard
- **Dónde ocurre:** `apps/admin_backend/src/modules/inventory/services/inventory-reports.service.ts:399-462` (`getCogsReport`).
- **Impacto real:** Solo reconoce `APPLIED`, `APPLIED_NO_INVENTORY_IMPACT` y `APPLIED_INVENTORY_PENDING`. Las ventas `APPLIED_WITH_DIVERGENCE` (que **sí** descontaron y costearon) caen en el `else`, incrementan `uncostedSalesCount`, emiten `UNRESOLVED_SOURCE_DOCUMENT` y degradan `RentabilidadCard` a `PARTIAL` / `UNAVAILABLE`, ocultando el margen bruto real.

#### P1-7: Un solo ítem `PENDING_RECIPE` bloquea el descuento de **toda la factura**
- **Dónde ocurre:**
  - POS: `frozen_sale_inventory_movement_boundary.dart:63-67`.
  - Backend: `sale-inventory-outcome.service.ts:380-390`.
- **Impacto real:** Si un ticket trae 3 Lattes (receta válida) + 2 Aguas (reventa válida) + 1 Brownie nuevo (sin receta publicada), **`finalBindings = []` para todo el ticket**: **no se descuenta ninguno de los 6 artículos**.

#### P1-8: Fricción severa de UX en el armador de recetas (`RecipeForm.tsx` y `recipes-page.tsx`)
- **Dónde ocurre:** `apps/owner_dashboard/src/features/recipes/` (`RecipeForm.tsx`, `recipes-page.tsx:55`).
- **Problemas concretos:**
  1. **Cero costo o margen en vivo mientras se arma la receta:** el formulario no recibe `sellPrice` ni calcula costo/margen al agregar ingredientes; obliga a guardar, cerrar e ir a otra pantalla.
  2. **Selector de ingredientes no buscable (`RecipeForm.tsx:402-442`):** usa un `<Select>` plano con todos los insumos/subrecetas y un `<SelectItem value="" disabled>` como divisor, aun cuando `EntitySearchSelect` ya está importado en el mismo archivo.
  3. **Dropdown falso de UoM (`RecipeForm.tsx:470-498`):** solo contiene **1 opción** (`consumptionUom`). No permite escribir `20 ml` para un insumo llevado en `l`, ni `1 oz` para uno en `g`.
  4. **Campo muerto en UI:** pide `Merma Técnica de Versión (%)` (`version.technical_shrink_pct`), que se guarda pero **nunca se lee** en `recipe.service.ts`, `bom-explosion.service.ts` ni `cost-calculator.service.ts`.
  5. **Carga cognitiva alta al inicio:** obliga a ver número de versión, `effectiveAt`, `yieldQuantity` y `technicalShrinkPct` antes de agregar el primer ingrediente.
  6. **Productos `PREPARED` heredados ocultos:** `recipes-page.tsx:55` consulta solo `useProducts('COMPOUND')`.

---

### Severidad P2 — Brechas Operativas y de Conversión

#### P2-9: Operaciones de inventario sin superficie Web + sobrescritura de stock en sync + rigidez UoM
- **Dashboard Web es de solo lectura** para mermas, conteos físicos y órdenes de producción (`POST /inventory/shrinkage`, `/count-sessions` y `/production-orders/close` usan `@UseGuards(SyncTransportGuard)`, exclusivo para POS).
- **No existen endpoints ni UI** para carga de inventario inicial (`INITIAL_STOCK`), entradas/salidas manuales sin compra ni traslados entre bodegas (aunque existen entidades `Warehouse` y `warehouse_view.dart`).
- **POS inbound sync sobrescribe `insumos.stock`** (`sync_service.dart:4391-4425`, `OnConflictStrategy.replace`) **sin descontar ventas/mermas locales pendientes de subir**, pudiendo inflar el stock visible en el POS durante una reconexión parcial.
- **POS no descuenta `batches.remaining_stock` localmente** en ventas ni mermas (`sales_transaction_dao.dart:456-485`, `movement_engine_impl.dart:176-250`); solo actualiza `insumos.stock` hasta el próximo pull de nube.
- **Proveedores creados en POS no sincronizan a la nube** (`inventory-purchase.service.ts:165-169`).
- **Rigidez de UoM (`uom-catalog.ts:435`, `ANCHOR_FACTOR_TOLERANCE = 1e-4`):** rechaza `454` para `lb → g` (exige `453.5924`) y bloquea masa↔volumen (ej. comprar miel en `lb` y consumir en `ml`).
- **Reventa (`SIMPLE`) atada a `conversionFactor = 1`** (`product.service.ts:231-243`): no se puede configurar comprar Coca-Cola en `caja (24 und)` y vender en `unidad` desde el formulario del producto.

---

## 2. Guión E2E Numérico Paso a Paso (8 Bloques Verificables a Mano)

### Set de datos controlados (para cuadrar con calculadora en mano)

| Entidad | Nombre | Configuración clave |
|---|---|---|
| Insumo 1 | `Café en grano` | Compra: `lb` · Consumo: `g` · Factor: `453.5924` (chip preset) · No perecedero · IVA 15% |
| Insumo 2 | `Leche entera` | Compra: `gal_us` · Consumo: `ml` · Factor: `3785.4118` · **Perecedero (lote obligatorio)** · IVA 0% |
| Insumo 3 | `Leche de almendra` | Compra: `l` · Consumo: `ml` · Factor: `1000` · No perecedero · IVA 15% |
| Insumo 4 | `Carne molida` | Compra: `lb` · Consumo: `g` · Factor: `453.5924` · No perecedero · IVA 0% |
| Producto reventa (`SIMPLE`) | `Agua 500ml` | Precio venta: `C$ 25.00` · Insumo auto `PRODUCT_RESALE` (`factor = 1`) |
| Subreceta | `Jarabe vainilla` | Rinde `1000 ml` (prueba de composición reutilizable) |
| Producto compuesto (`COMPOUND`) | `Latte 12oz` | Precio venta: `C$ 110.00` · Receta: `18 g` café + `220 ml` leche entera + `20 ml` jarabe |
| Modificador 1 (`ADD`) | `+ Extra shot` | Precio: `+C$ 30.00` · Descuenta `18 g` café |
| Modificador 2 (`SWAP`) | `⇄ Leche de almendra` | Precio: `+C$ 25.00` · Sustituye `220 ml` leche entera por `220 ml` leche de almendra |
| Producto compuesto (`COMPOUND`) | `Hamburguesa clásica` | Precio venta: `C$ 220.00` · Receta: **`200 g` carne molida con `20%` merma técnica** |
| Producto sin receta (`COMPOUND`) | `Brownie prueba` | Precio venta: `C$ 70.00` · Sin receta publicada (para reproducir P1-7) |

---

### Bloque 1 — Alta de Insumos, UoM y Producto de Reventa
1. En Owner Dashboard `/inventory` → pestaña Insumos, crear los 4 insumos anteriores.
2. **Prueba de fricción UoM:** intentar guardar `Café en grano` escribiendo `454` manualmente → confirmar error `400` (`ANCHOR_FACTOR_TOLERANCE`). Usar el chip preset `1 LB = 453.5924 G` y guardar.
3. Crear `Agua 500ml` (`SIMPLE`) y confirmar que se auto-provisiona su insumo `PRODUCT_RESALE` con `conversionFactor = 1` (sin opción de comprar por caja de 24 desde el producto).

### Bloque 2 — Compras (NIO/USD, IVA, Lote/Vencimiento, CPP Exacto y Factura Multi-Línea)
1. Registrar Compra 1 (`FAC-2026-001`, proveedor `Tostadora QA`): `2 lb` de `Café en grano` a `C$ 226.7962 / lb` **sin IVA** (`costIncludesIva: false`).
   - **Validación a mano:** entra `907.1848 g`; costo unitario = `C$ 0.5000 / g`; CPP = `C$ 0.5000 / g`.
2. Registrar Compra 2 (`FAC-2026-001`, **mismo proveedor y mismo número de factura**): intentar ingresar `Leche entera` → **confirmar blocker P1-5 (`409 ConflictException`)**. Documentar el workaround real requerido (`FAC-2026-001-B`).
3. Registrar Compra 2 (`FAC-2026-001-B`): `1 gal_us` de `Leche entera` a `C$ 189.2706 / gal_us`, lote `L-001`, vencimiento `+10 días`.
   - **Validación a mano:** entra `3785.4118 ml`; CPP = `C$ 0.0500 / ml`; `batches.remaining_stock = 3785.4118`.
4. Registrar Compra 3 (`FAC-2026-002`): `2 l` de `Leche de almendra` en `USD` (con tasa explícita) → confirmar conversión a `NIO` y CPP exacto en `/ml`.
5. Registrar Compra 4 (`FAC-2026-003`): `2 lb` de `Café en grano` a `C$ 453.5924 / lb` (`C$ 1.0000 / g`).
   - **Validación CPP a mano:** `(907.1848 * 0.50 + 907.1848 * 1.00) / 1814.3696 = C$ 0.7500 / g`.
6. Verificar en `purchases-tab.tsx` la ausencia de UI para corregir/anular compras (`POST /inventory/purchases/:id/correction`).

### Bloque 3 — Armado de Subreceta, Receta Compuesta y Modificadores (Auditoría UX)
1. En `/recipes`, crear `Jarabe vainilla` (subreceta) y luego `Latte 12oz` (`COMPOUND`).
2. **Evaluar UX real en `RecipeForm.tsx`:**
   - ¿Se entiende rápido? ¿Dónde se pierde tiempo?
   - Confirmar ausencia de vista previa de **costo y margen en vivo** antes de guardar.
   - Confirmar `<Select>` plano no buscable y selector de UoM bloqueado a 1 sola opción (`ml`/`g`).
   - Confirmar presencia del campo muerto `Merma Técnica de Versión (%)`.
3. Configurar `Hamburguesa clásica` con `200 g` `Carne molida` y **`20%` merma técnica** (`grossQuantity = 200`, `technicalShrinkPct = 20`).
   - **Registrar en captura** si el costo teórico se calcula sobre `200 g` mientras `RecipeDetail.quantity` guarda **`160 g` (bug P0-1)**.
4. En `/modifiers`, vincular `+ Extra shot` (`ADD`) y `⇄ Leche de almendra` (`SWAP`).
5. Esperar sync de catálogo hacia el S23 físico (`~5 min` o forzar refresh).

### Bloque 4 — Ventas Online y Offline en S23 Físico
1. **Venta 1 (Online):** `1 Latte 12oz` + `+ Extra shot` → esperado teórico: **`-36 g` café** (`18 + 18`), **`-220 ml` leche entera**, **`-20 ml` jarabe**.
2. **Venta 2 (Online):** `1 Latte 12oz` + `⇄ Leche de almendra` → esperado teórico: **`-18 g` café**, **`0 ml` leche entera**, **`-220 ml` leche de almendra**, **`-20 ml` jarabe**.
3. **Venta 3 (Online):** `1 Hamburguesa clásica` → esperado real físico **`-200 g` carne**; observar cuánto descuenta el sistema (**`160 g` si reproduce P0-1**).
4. **Venta 4 (Modo Avión):** `2 Agua 500ml` + `1 Latte 12oz` → verificar badge naranja, reconectar y comprobar en backend que **no hay doble descuento** (idempotencia por `saleCorrelationId`).
5. **Venta 5 (Reproducir P1-7):** `1 Latte 12oz` (válido) + `1 Agua 500ml` (válido) + `1 Brownie prueba` (sin receta) → verificar en Kardex si **ninguno de los 3 productos** descontó inventario (`finalBindings = []`).

### Bloque 5 — Cuadre en Kardex, Lotes FEFO, COGS y Margen por Plato
1. Abrir `/inventory` (Kardex) y cuadrar movimiento por movimiento con las sumas del Bloque 4.
2. Comparar `insumos.stock` vs `SUM(batches.remaining_stock)` para `Leche entera` (`L-001`).
3. Abrir `/` (`RentabilidadCard`) y `/dish-margins`:
   - Verificar costo teórico vs costo real de `Hamburguesa clásica` (confirmar brecha de `20%` por P0-1).
   - Verificar si existe alguna venta `APPLIED_WITH_DIVERGENCE` y comprobar si `RentabilidadCard` oculta el margen bruto (P1-6).

### Bloque 6 — Egresos: Mermas y Conteo Físico + PDF Firmable (Ley 822 art. 44)
1. Confirmar en Dashboard Web que **no** hay formulario para crear mermas ni conteos físicos (P2-9).
2. En el S23 físico:
   - Registrar **merma de insumo** (`50 ml` `Leche entera`, motivo `DETERIORO_BODEGA` / `VENCIDO`).
   - Registrar **merma de plato** (`1 Latte 12oz`, verificar explosión BOM).
   - Ejecutar una **sesión de conteo físico** con una diferencia negativa controlada y sincronizar.
3. Volver al Dashboard Web `/inventory` → pestaña Conteos → descargar el **PDF imprimible** y verificar que trae encabezados por página con espacios de firma y fecha (Ley 822 art. 44).

### Bloque 7 — Estrés de Stock Negativo + Compra Posterior + Regularización
1. Vender un producto cuyo insumo esté en stock `0` (o menor a la receta) → confirmar movimiento `PROVISIONAL` (`estadoCosteo = 10`) en POS y divergencia/alerta en nube.
2. Registrar una compra posterior que lleve el stock de negativo a positivo (y en entorno controlado probar `stock + qty == 0`).
3. Verificar **el valor resultante de CPP** en Backend (reproducir P0-3: posible CPP negativo) y en POS SQLite (`NaN`/`Infinity`).
4. Ir a `/kardex` en Dashboard Web y verificar el flujo de aprobación de regularización de costos provisionales.

### Bloque 8 — Reversiones: Anulación Mismo Día y Nota de Crédito Día Anterior
1. **Anulación mismo día en POS** de la Venta 2 (`Latte 12oz` + `⇄ Leche de almendra`):
   - Verificar localmente en SQLite del S23 si devolvió **`Leche de almendra`** o si devolvió equivocadamente **`Leche entera`** (P0-4).
   - Tras sincronizar, comparar stock local en S23 vs stock real en Backend Web (`SALE_CANCEL`).
2. **Nota de Crédito con restock desde Web** sobre venta de `Latte 12oz` (con `Leche entera` lote `L-001`):
   - Verificar que `insumo.stock` sube `+220 ml`.
   - **Verificar en DB / tabla de lotes** si `batches.remaining_stock` de `L-001` subió `+220 ml` o se quedó atrás (P0-2).
3. **Nota de Crédito desde POS:** confirmar localmente y verificar que **no** aparece en el backend ni revierte COGS en Dashboard (P0-4 / `DEC-3`).

---

## 3. Hoja de Ruta Recomendada de Correcciones

### Batch 1 — P0 (Antes de operar clientes con recetas/perecederos reales)
1. **Corregir fórmula de `technicalShrinkPct` (P0-1):** descontar cantidad **bruta** en `recipe.service.ts:236` y `checkout_inventory_preparation_service.dart:183` para alinear stock físico y costo teórico.
2. **Restaurar/ajustar `batches` en `correctPurchase()` y NC con restock (P0-2):** invocar `restoreBatchInflow()` en ambos caminos de `invoices.service.ts` y ajustar el lote origen en `inventory-purchase.service.ts`.
3. **Blindar CPP ante stock `<= 0` (P0-3):** en backend y POS, si `previousStock <= 0` o `projectedStock <= 0`, fijar `projectedCpp = unitCostNio` (nunca dividir por cero ni promediar deuda negativa).
4. **Corregir reversiones locales en POS (P0-4):** usar los `inventory_movements` congelados en `SALE_TIME_V1` (en lugar de re-explotar la receta base sin modificadores) y planificar la salida de `DEC-3` para sincronizar NC de POS al backend.

### Batch 2 — P1 (Desbloquear operación real y confianza en UX)
5. **Soporte multi-línea real en facturas de compra (P1-5):** cabecera de factura + detalle de N ítems + botón de corrección en `purchases-tab.tsx`.
6. **Incluir `APPLIED_WITH_DIVERGENCE` en `getCogsReport()` (P1-6):** evitar que oculte el margen bruto en `RentabilidadCard`.
7. **Aislar `PENDING_RECIPE` por línea (P1-7):** descontar las líneas válidas del ticket y marcar solo la línea pendiente.
8. **Rediseñar `RecipeForm.tsx` (P1-8):** costo y margen en vivo mientras se arma la receta, `EntitySearchSelect` buscable, selector de UoM compatible real (ej. `ml`/`l`, `g`/`lb`/`oz`), eliminar campo muerto `version.technical_shrink_pct`, compactar metadatos de versión y mostrar productos `PREPARED` heredados.

### Batch 3 — P2 (Completar autonomía operativa)
9. Formularios web para **mermas, conteos físicos y stock inicial** (permitiendo rol propietario/gerente sin `SyncTransportGuard`), traslados entre bodegas, protección de stock local en `sync_service.dart:4391`, conversión UoM para productos de reventa (`caja → und`) y tolerancia amigable / masa↔volumen con densidad declarada.
