# OmniFood NI — Brief de investigación: motor de instrumentos de valor (vales)
## Insumos de mercado para la issue #924

Fecha de consulta: 2026-12-17. Investigación de escritorio sobre documentación pública de
proveedores y literatura técnica (fuentes al final). **No es una especificación**: alimenta las
decisiones de alcance del documento de tareas de la issue #924.

---

## 1. Lo que se usa en la industria: plantilla → instancia → redención → ledger

El patrón dominante separa cuatro cosas:

| Pieza | Qué es | Ejemplos de la industria |
| --- | --- | --- |
| **Plantilla** | Regla que el negocio configura una vez | Stripe `Coupon`; Shopify `DiscountCodeBasic`/`PriceRule`; Odoo `loyalty.program`; nuestro `promotions` |
| **Instancia** | El instrumento emitido, con código, vigencia y estado | Stripe `Promotion Code`; Odoo `loyalty.card`; Shopify `discountCodeBulkCreate` |
| **Redención** | Intento de canje con estado propio | carrito/factura que aplica el descriptor; en Odoo, la orden |
| **Ledger** | Registro append-only de cada transición con actor | consumo por factura; trazabilidad de loyalty |

Dos reglas de herencia que Stripe modela explícitamente y conviene copiar:

1. **El tope del hijo no puede superar al del padre** (`PromotionCode.max_redemptions` ≤ `Coupon.max_redemptions`).
2. **La expiración del hijo no puede ser posterior a la del padre** (`PromotionCode.expires_at` ≤ `Coupon.redeem_by`; si se omite, hereda).

Shopify agrega `usageLimit` (tope global) + `appliesOncePerCustomer` (una vez por cliente), y la
emisión en lote es **asíncrona** (`discountCodeBulkCreate` → `bulkCreations { id done }`): los
lotes grandes no son una operación síncrona en la UI.

Odoo es la referencia más cercana a nuestro stack: `loyalty.program` + `loyalty.card` (`code`,
saldo, expiración), acción "Generar cupones" con cantidad, y el mismo registro sirve para cupones,
tarjetas de regalo y eWallets. Limitaciones reconocidas: **no tiene expiración rodante nativa**
(hace falta un cron) y **los lotes grandes (decenas de miles) revientan la UI** → se generan en
chunks.

## 2. Semántica de reglas que el mercado espera

- **Límites en dos niveles**: tope global de la plantilla y tope por código/instancia (hijo ≤ padre).
- **Vigencia**: ventana absoluta (fecha/hora) **y** vigencia relativa a la emisión ("válido N días
  desde que lo recibís"). Nuestro `promotions` hoy tiene la absoluta (`start_date`, `end_date`,
  `days_of_week`, `start_time`, `end_time`); la relativa es la que falta para el caso evento.
- **Ciclo de vida con reserva**: `ISSUED → RESERVED (TTL) → REDEEMED | EXPIRED | VOID`. La reserva
  con TTL evita quemar el vale cuando el cobro o la impresión fallan después de validar.
- **Idempotencia**: `Idempotency-Key` + hash del payload, con replay de la respuesta original y
  rechazo si el mismo key llega con payload distinto. Es el mismo contrato que ya usamos en sync
  de facturas.
- **Concurrencia**: transición atómica con `UPDATE ... WHERE code = ? AND status = 'active'`
  verificando filas afectadas, o `SELECT ... FOR UPDATE`, más índice único parcial. Nunca
  `SELECT` y después `UPDATE`.
- **Ledger append-only** con actor y timestamp por transición. Doble entrada contable solo tiene
  sentido si hay saldo (gift card / crédito), que está fuera de alcance.
- **Expiración perezosa** evaluada en la validación (como ya pide la issue).

## 3. Mejores prácticas del código y del endpoint

- **Largo**: 8–12 caracteres (sin separadores).
- **Alfabeto sin caracteres ambiguos** (`O/0`, `I/l/1`, `S/5`, `Z/2`), ~30–32 símbolos, p. ej.
  `ACDEFGHJKLMNPQRTUVWXY346789`.
- **Formato legible**: grupos con guiones (`ABCD-1234-EFGH`); el backend normaliza la entrada
  (mayúsculas, sin separadores).
- **Prefijo de campaña** (`EVT26-…`): lectura inmediata, hoja impresa y segmentación de reportes
  (equivalente al `WAPP-20-<last4>` que usa la industria).
- **CSPRNG + unicidad en base** (no `random`, no secuencial). FPE/Feistel existe para volúmenes
  altos donde no se quiere pre-almacenar; con lotes de eventos (decenas a centenares) el CSPRNG
  con índice único es lo simple y correcto.
- **Rate limit multicapa** (IP/subred + sesión/cajero) y **errores uniformes** ("El código no es
  válido o ya no está activo") con tiempos de respuesta consistentes: evita enumerar estados por
  mensaje o por timing. Bloqueo adaptativo tras 3–5 fallos.
- **QR con payload opaco firmado** (ni el id interno ni datos personales). Si se imprime en
  térmica, `EscPosBuilder` necesita el comando `GS ( k`.
- **Export**: CSV/PDF de la hoja de códigos desde el dashboard.

## 4. Qué ofrece la competencia

### Globales

- **Stripe** — `Coupon` + `Promotion Code`: `max_redemptions` en ambos, `expires_at` por código,
  `customer` fijo, `first_time_transaction`, `minimum_amount` y alcance de productos. API-first;
  sin caja ni offline. Un cupón no tiene saldo: se aplica o no se aplica.
- **Shopify** — `DiscountCodeBasic` + `discountCodeBulkCreate` (lote asíncrono de códigos
  únicos), `usageLimit`, `appliesOncePerCustomer`. E-commerce puro.
- **Toast (POS restaurante)** — descuentos manuales y *promo codes* que auto-aplican; gift cards
  físicas y digitales; campañas "compra $X, llevate $Y" que imprimen un cupón aparte en caja;
  lealtad con QR impreso en el ticket y escaneo 2D en el POS. **Hueco declarado**: el reporte de
  descuentos es agregado; no hay detalle por string de código (depende de nombrar bien el
  descuento).
- **Square** — códigos "vanity" (`SUMMER20`) válidos en persona y online; gift cards con saldo en
  tiempo real y canje por swipe, barcode/QR o entrada manual; lealtad con detección automática de
  recompensa al adjuntar el cliente. Cloud-only.
- **Odoo** — `loyalty.program` + `loyalty.card` con saldo y expiración; generación de cupones en
  lote desde la UI; cupones, gift cards y eWallets en un mismo motor. Sin expiración rodante
  nativa; lotes grandes requieren chunking.

### Nicaragua y Centroamérica

- **Sabor Suite** — POS de restaurante con facturación electrónica DGI, KDS y mesas. Sin cuponera.
- **Fudo / Toteat / Bistrosoft** — convenios resueltos como **listas de precios diferenciadas**
  (Fudo) o campañas de marketing; cloud, sin offline real.
- **Loyverse** — móvil, gratis con módulos pagos, ampliamente usado en Nicaragua vía
  implementadores locales; cupones simples.
- **Neox, SistecPOS, Plun, RetailsPOS, Viper, IOplat, Pluxp, Storefront, Nuxo** — POS locales con
  multi-moneda y DGI; "descuentos y cupones" básicos; ninguno muestra emisión en lote con estado
  individual y trazabilidad auditable.

**Conclusión competitiva**: en la región nadie combina *offline-first + cumplimiento DGI +
convenio + cuponera con ledger*. Los SaaS extranjeros tienen la cuponera pero no pueden tocar el
riel fiscal nicaragüense; los POS locales tienen el riel fiscal pero no la cuponera.

## 5. Cómo hacerlo mejor (diferenciadores para NHILOS)

1. **Un solo motor**: portador + convenio + cupo + cuponera en el mismo lugar (la competencia lo
   parte en descuentos / gift cards / lealtad / CRM).
2. **Factura DGI intacta**: el vale es dato de la compra, no del documento normado.
3. **Offline-first honesto**: convenio y promociones se evalúan local; el cupón individual se
   canjea online-authoritative con mensaje claro cuando no hay red ("sin señal el vale no aplica;
   la venta sigue igual").
4. **Entrega en la mano**: código impreso en ticket complementario + **hoja imprimible de la
   campaña desde el dashboard** (la térmica ya está instalada).
5. **Lectura con la cámara del S23**: escanear el QR del cliente sin lectora extra.
6. **Trazabilidad por cupón y reporte por campaña/lote**: emitidos, canjeados, vencidos, anulados
   y tasa de canje, con factura y terminal de cada canje (el hueco declarado de Toast).
7. **Vigencia relativa a la emisión** (N días) además de la ventana absoluta: el caso evento es
   exactamente eso.
8. **Gancho de vencimiento**: exponer "por vencer" para recordatorios futuros (en LatAm el canal
   es WhatsApp, con tasas de apertura muy altas; no es MVP).

## 6. Lo que no conviene copiar

- **Doble mecanismo** (vales como mundo aparte de `promotions`): duplicaría el camino de descuento
  del POS y confundiría al cajero. El vale aplica **por el camino de promociones existente**
  (descriptor tipo+valor).
- **Doble entrada contable**: solo con saldo/gift card (fuera de alcance). Append-only con actor
  alcanza.
- **Lotes gigantes síncronos** (el error de Odoo): la emisión debe devolver el resultado y estar
  preparada para chunks.
- **WhatsApp en el MVP**: requiere API, plantillas aprobadas por Meta y cuidado de la calidad del
  remitente. Exportar CSV/hoja y dejar el gancho "por vencer" es mejor primer paso.

## 7. Las dos preguntas abiertas, respondidas con la investigación

### 7.1 "Varios códigos por empresa"

La industria modela esto como **un lote de códigos únicos bajo una misma plantilla**
(Shopify `discountCodeBulkCreate`, Odoo "Generar cupones" con cantidad, Stripe: muchos
`Promotion Code` colgando de un mismo `Coupon`). El lote (`batch_id`) y el prefijo de campaña
(`EVT26-…`, `EMPRESA-X-…`) son la unidad de trazabilidad y de reporte por empresa/campaña.

Si el requisito real fuera "solo los empleados de esa empresa pueden usar el código", el patrón de
la industria es **atar el instrumento a un registro de cliente** (Stripe `customer` en el
`Promotion Code`; Odoo `partner_id` en `loyalty.card`) — que en nuestro producto ya existe como
modalidad **convenio** (`restriction_type = 'customer'` + `target_customer_id`).

**Respuesta**: para "varios códigos por empresa" el MVP es **un lote por empresa con prefijo**
(no se inventa una entidad "empresa" en el motor de vales). Si además se exige que solo esa
empresa los use, se resuelve con la modalidad convenio que ya tenemos, no con un campo nuevo.

### 7.2 Canje parcial (saldo)

El canje parcial en la industria es el patrón de **valor almacenado / gift card / eWallet**
(Odoo `loyalty.card` con saldo, Square gift cards con balance en tiempo real). Los cupones de
campaña no tienen saldo: se aplican una vez (Toast: promo codes de un solo uso; Shopify:
`appliesOncePerCustomer`; Stripe: `max_redemptions` sin balance). Stripe directamente no modela
saldo: un cupón se aplica o no.

**Respuesta**: MVP = **un solo uso** (`single_use`), sin saldo. El canje parcial pertenece a la
capacidad de valor almacenado / gift card, que la issue #924 excluye explícitamente por tener
respaldo monetario y cumplimiento aparte → decisión propia (fase 2), no se construye ahora.

## 8. Implicaciones para el alcance de #924

**MVP sugerido**

- Plantilla: `PERCENTAGE_DISCOUNT | FIXED_DISCOUNT`, alcance (categorías/productos), mínimo de
  compra, vigencia **absoluta o relativa (N días desde la emisión)**, `single_use`, tope global
  opcional del lote (hijo ≤ padre).
- Emisión en lote `{template_id, quantity, prefix?}` → N códigos únicos opacos (alfabeto sin
  ambiguos, 8–12 caracteres, guiones), `batch_id`, resultado con la lista; hoja imprimible/CSV
  desde el dashboard.
- Instancia: `status` (`ACTIVE | REDEEMED | EXPIRED | VOID`), `expires_at`,
  `redeemed_at/invoice_id/terminal_id`, reserva con TTL para no quemar el cupón si el cobro falla.
- Canje: `POST /vouchers/redeem` atómico, idempotente (`Idempotency-Key` + hash), rate-limited,
  errores uniformes, expiración perezosa; devuelve el descriptor que el POS aplica por el camino de
  promociones. Sin red → la venta procede sin vale, mensaje honesto.
- Ledger `voucher_transactions` append-only con actor por cada transición.
- Dashboard: CRUD de plantillas, emisión en lote, hoja imprimible, lista de canjes por lote con
  métricas (emitidos/canjeados/vencidos/anulados) y anulación individual.
- POS: entrada de código en caja; aplicación por el camino existente; la factura DGI no cambia.

**Fase 2**: `multi_use` con saldo, `FREE_ITEM`, WhatsApp (entrega + recordatorios), `GS ( k`
(QR en térmica) si se pide impreso, emisión por reglas (#820), anulación masiva de lote.

## 9. Fuentes consultadas (2026-12-17)

- **Stripe** — Coupons, Promotion Codes (`max_redemptions`, `expires_at`, `restrictions`): docs.stripe.com
- **Shopify** — GraphQL Admin API: `discountCodeBasicCreate`, `discountCodeBulkCreate`, `usageLimit`, `appliesOncePerCustomer`: shopify.dev
- **Odoo** — Discount & Loyalty (`loyalty.program`, `loyalty.card`, generación de cupones en lote): odoo.com/documentation
- **Toast** — Discounts & promo codes, gift cards, bonus campaigns, impresión/escaneo de QR: toasttab.com
- **Square** — Discounts/promo codes, gift cards con balance y escaneo, Loyalty: squareup.com/help
- **Loyverse** — POS móvil, módulos: loyverse.com
- **Región**: saborsuite.com, fu.do, toteat.com, bistrosoft.com, neoxsistemas.com, sistecpos.com,
  getplun.com, retailspos.com, viperpos.net, ioplat.com, plaxp.com, storefrontpos.com, nuxopos.com
- **Prácticas de códigos/seguridad/idempotencia**: literatura técnica pública (generación CSPRNG,
  alfabeto sin ambiguos, rate limiting, idempotency keys, transiciones atómicas).
- **WhatsApp en LatAm**: informes de la industria (penetración >90 %, tasas de apertura y
  conversión, plantillas y guardrails de la API de WhatsApp Business).
