# Certificación E2E Real en Samsung Galaxy S23 — NHILOS POS

**Fecha:** 21 de diciembre de 2026  
**Dispositivo físico:** Samsung Galaxy S23 (`SM-S918B`, serial `R5CWB2LQJDJ`)  
**App probada:** `lib/main.dart` real (`com.nhilos.pos_app`), tenant `Café Demo` (`demo-cafe-demo`), **con taps reales y capturas de pantalla en cada paso**  
**Entorno de apoyo:** PostgreSQL local `:5432` + Backend NestJS local `:3300` (clave Ed25519 efímera en memoria) + `adb reverse tcp:3300 tcp:3300`  
**Documentos hermanos:**
- [auditoria_promesas_y_guion_e2e_real_v1.0.md](./auditoria_promesas_y_guion_e2e_real_v1.0.md)
- [guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md](./guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md)

---

## 1. Matriz de Resultados — Recorrido Real con Taps en S23

| # | Flujo ejecutado en pantalla | Estado | Evidencia / Resultado observado |
|---|---|---|---|
| 1 | Arranque y Login (`Modo Operativo · Cajero Principal`, PIN `1111`) | `PASS (con polish)` | Teclado PIN de 6 dígitos con botón `INGRESAR CON 4 DÍGITOS` claro y funcional. |
| 2 | Apertura de Caja bimoneda (`C$ 1500.00` / `$ 20.00`) | `PASS` | Turno abierto limpiamente y reflejado en `Control de Caja y Turnos`. |
| 3 | Catálogo con 12 fotos offline (`Café Demo`) | `PASS` | Todas las fotos cargaron nítidas con categorías (`Todas`, `Bebida caliente`, `Bebida fría`, `Comida`). |
| 4 | Cobro bimoneda (`$20 USD` → `C$`) — Factura **33** (`Latte 12oz` + `Agua 500ml` = `C$ 135.00`) | `PASS (con UX)` | `TC Comercial: 36.62`. Chip rápido `$ 20` calculó exacto **`Vuelto: C$ 597.40` (`$16.31 USD`)**. |
| 5 | Cuenta en espera (`EN ESPERA` → `QA-Mesa1`, `Croissant de Mantequilla` `C$ 75.00`) | `PASS (con UX)` | Diálogo `Poner Venta en Espera` limpio; guardó la cuenta y permitió seguir operando. |
| 6 | **Venta offline real** (`svc wifi disable; svc data disable`) — Factura **34** (`Gaseosa en Lata 355ml`, `C$ 35.00`) | `PASS` | Emitió consecutivo **34** sin WiFi ni datos móviles; badge naranja de cola pendiente subió de `0 → 1 → 2`. Red restaurada al terminar. |
| 7 | Historial consecutivo e inmutabilidad | `PASS` | Secuencia continua `29, 30 (ANULADA), 31, 32, 33, 34`; sin botones de borrar ni editar. |
| 8 | Anulación mismo día como `Cajero Principal` (Factura **34**) | **`CAVEAT CRÍTICO`** | Exigió motivo obligatorio (`ANULAR` deshabilitado hasta elegir `Error de captura`), pero **ANULÓ sin pedir PIN de supervisor** (preset `foodparkQsr` deja `supervisorRequiredForVoid: false`). Mensaje honesto de impresora `ESC/POS` no disponible. |
| 9 | Arqueo Ciego (`Control de Caja y Turnos`) | `PASS (con polish)` | Ocultó saldo esperado (`C$ ••••••` / `$ ••••`, *"Oculto por política de control"*). |
| 10 | Bloqueo de Corte Z con cuenta abierta (`QA-Mesa1`) | `PASS` | Bloqueó el cierre correctamente listando `QA-Mesa1 — 1 línea · C$ 75.00` antes de emitir Reporte Z. |
| 11 | Hardware e Impresora (`Sin impresora` / 2×2 selector) | `PASS (con polish)` | Grid 2×2 mucho más limpio en ancho S23 (`98b6188b`); solo opciones reales (`Sunmi V2s`, `Q80 / iPos`, `Simulador`, `Sin impre...`), sin Bluetooth/USB fantasma. |

---

## 2. Hallazgos Reales en Pantalla (que los tests automatizados NO detectan)

### Crítico (impacta promesa comercial)
1. **Anulación sin PIN de supervisor en preset `foodparkQsr`:**
   - En vivo en el S23, `Cajero Principal` (rol `CAJERO`) anuló la Factura **34** seleccionando `Error de captura` **sin que apareciera ningún prompt de PIN de supervisor**.
   - Confirma exactamente el hallazgo de auditoría en `supervision_policy.dart` (`supervisorRequiredForVoid: false` por defecto en `foodparkQsr`). Antes de una demo o go-live comercial, hay que decidir si el default debe ser `true` o si se activa explícitamente en cada tenant.

### Alto (fricción UX real en uso diario)
2. **Bottom sheet del Carrito — jerarquía visual y auto-cierre:**
   - En el ancho/alto del S23 (`1080×2316`), **`COBRAR` y `EN ESPERA` quedan debajo del pliegue** (exigen hacer scroll), mientras **`DESCUENTO MANUAL`** aparece arriba como un botón sólido oscuro que parece la acción principal.
   - Después de completar una venta (`$20 USD`) o de guardar `EN ESPERA`, **el sheet del Carrito permanece abierto mostrando `Carrito vacío`** en lugar de cerrarse automáticamente hacia el catálogo.
3. **Alcance visible vs. promesa web:**
   - El drawer del cajero muestra **`KDS - Pantalla de Cocina`**, aunque la web declara explícitamente que no se ofrece KDS hoy.
   - En `Ajustes de Hardware`, al elegir `Sin impresora`, el banner superior muestra **`Impresora No Detectada (Modo Simulado Activo)`**, mezclando modo BYOD digital con modo simulador.

### Medio / Polish visual en S23
4. **Barra de estado blanca sobre fondo blanco en Login:** el reloj (`5:34`) es casi invisible al abrir la app.
5. **Idioma inconsistente en roles:** el selector de usuario muestra `CASHIER`, `MANAGER`, `OWNER` en inglés; el drawer muestra `CAJERO` en español.
6. **Textos truncados en ancho S23:**
   - Carrito: `Código de promo...`, `Vale / cupón de ev...`
   - Checkout: `N° Buzz...`
   - Caja: `Control de Caja y T...`, `Fondo Inicial ($ U...`, `Esperado en Gave...`
   - Hardware: `Sin impre...` (en el chip seleccionado)
7. **Microcopy en diálogo de Corte Z:** dice *"Existen 1 cuenta abierta"* (concordancia) y expone el código interno `(INV-16.5)` al cajero.

### Nota técnica de configuración / Sync
8. **`API_URL` requiere sufijo `/api`:** al compilar con `--dart-define=API_URL=http://127.0.0.1:3300` sin `/api`, el backend devolvió `404 Cannot POST /identity/device-sync/token`. La app **no perdió ninguna venta**: encoló localmente las 2 operaciones y mostró el badge naranja con el contador exacto (`2`). Para pruebas locales contra `apps/admin_backend`, usar siempre `API_URL=http://127.0.0.1:3300/api`.

---

## 3. Suites Automatizadas de Hardware S23 (ejecutadas antes del recorrido manual)

| Suite | Resultado | Detalle observado |
|---|---|---|
| `integration_test/pilot_30day_gate_s23_hardware_e2e_test.dart` | **`4/4 PASS`** | Latencia real de cobro (`10` checkouts): `min=25ms`, `p50=31ms`, `p95=241ms`, `max=241ms`. Kardex `Q-A1`: `11` ventas `APPLIED`, `Q-A2_MISSING_MOVEMENTS=0`. Persistencia cierre/reapertura en turno y telemetría SQLite (`820.0 KB`, cursor DGI `12`). |
| `integration_test/dt09_2007_s23_hardware_e2e_test.dart` | **`4/5 PASS`** | PASS `0–4`: esquema SQLite v86, S1 QUINTO + alineación 58mm, S2 bloqueo anulación día anterior, S3 anti-colisión `dgi_prefix`, S3+S4 `Condicion: Contado` + `ORIGINAL/COPIA` 58mm/80mm. FAIL `5/5` (entorno): `Connection refused 127.0.0.1:55908` (puerto loopback del harness). |

---

## 4. Capas No Cerradas Hoy (declarado con honestidad)
- **Sync real S23 → Backend local `:3300` con `/api`:** pendiente de re-ejecutar con `--dart-define=API_URL=http://127.0.0.1:3300/api` (hoy probó cola offline y contador honesto, pero no completó upload por faltar `/api`).
- **Owner Dashboard vivo en navegador (`:5174`) y exports PDF/XLSX/CSV:** no ejecutado en esta sesión tras priorizar el recorrido con taps reales en el S23.
- **Batch 1 (P0) de Inventario, Compras, Recetas y Costos:** ver [guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md](./guion_e2e_profundo_compras_inventario_recetas_costos_v1.0.md).
