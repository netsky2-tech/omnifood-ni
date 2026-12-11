# Disponibilidad teórica vendible en el POS

Esta guía explica cómo funciona el indicador de **disponibilidad teórica** en el catálogo del POS y el aviso **«Se agota primero (teórico)»** en caja, para que el equipo de caja y operación sepa leer el número sin confusiones.

---

## 1. Qué mide este indicador

La disponibilidad teórica responde, en tiempo real y sin conexión a internet, la pregunta:

> *«Con los insumos registrados actualmente en este terminal y la receta publicada vigente, ¿cuántas porciones enteras de este platillo alcanzan antes de que se agote el ingrediente limitante?»*

- Para productos **compuestos o preparados con receta publicada**: el sistema expande la receta (incluyendo sub-recetas anidadas) y toma el **mínimo** de porciones enteras que permite cada insumo (`floor(stock_insumo / consumo_por_unidad)`).
- Para productos **simples con mapeo directo a un insumo**: calcula directamente sobre el stock de ese insumo (`floor(stock_insumo / 1)`).
- El cálculo es **100 % de solo lectura**: no reserva stock, no modifica el Kardex y **nunca bloquea una venta ni la facturación DGI**.

---

## 2. Los tres estados en el menú

En la esquina superior izquierda de cada tarjeta del catálogo puede aparecer un indicador compacto:

| Indicador | Significado | ¿Bloquea la venta? |
| :--- | :--- | :--- |
| **`12`** (neutro) | Hay al menos 4 porciones teóricas disponibles (ej. `12`). | **No** |
| **`~2`** (ámbar) | Quedan entre **1 y 3** porciones teóricas antes de agotar el insumo limitante. | **No** |
| **`0`** (rojo suave) | El insumo limitante está en `0` o en negativo (los valores negativos se muestran como `0` para evitar ruido). | **No** — el cajero puede seguir cobrando si hay existencia física real. |
| *(sin indicador)* | **No medido / desconocido.** Ocurre cuando el producto no tiene control de inventario (ej. servicio, propina, producto simple sin mapeo), cuando aún no tiene receta publicada, o cuando el terminal no ha sincronizado su autoridad de recetas. | **No** |

> **Importante:** Que un producto **no muestre indicador** significa *«no medido»*, **no** significa que tenga stock `0` ni que esté disponible ilimitadamente.

---

## 3. Aviso en caja: «Se agota primero (teórico)»

Al agregar productos al carrito, el pie de caja suma el consumo teórico de todos los platillos en el pedido actual y revisa si algún insumo quedará agotado o con **≤ 3 porciones restantes** después de cobrar.

Cuando aplica, aparece el recuadro informativo **«Se agota primero (teórico)»** justo encima del botón **COBRAR**, mostrando hasta los 3 insumos más críticos, por ejemplo:

- `• Leche Entera: agotado tras esta venta (Cortado, Latte)`
- `• Café Molido: quedan ~2 porc. (Cortado)`

Este aviso sirve para que el cajero o barista avise a cocina/barra o tome decisiones rápidas antes de confirmar, **sin impedir nunca el cobro ni la emisión de factura**.

---

## 4. Por qué el teórico puede diferir del físico (y cómo conciliar)

El número teórico se basa en el último saldo conocido de `insumos` en el terminal. Puede diferir de la realidad física por:

1. **Compras o traslados recientes aún no sincronizados** en ese terminal.
2. **Mermas, desperdicios o porcionamiento distinto** a la receta publicada.
3. **Sub-recetas o preparaciones previas** cuya producción aún no se ha cerrado en el sistema.
4. **Ventas previas con stock en negativo** (permitidas por norma operativa cuando hay existencia física).

### Cómo corregirlo
- **No** edites recetas para ajustar existencias.
- Realiza un **conteo físico** o registra el ingreso/compra/merma correspondiente en el módulo de inventario; al sincronizar o actualizar el stock del insumo, los indicadores del POS se recalculan automáticamente.
