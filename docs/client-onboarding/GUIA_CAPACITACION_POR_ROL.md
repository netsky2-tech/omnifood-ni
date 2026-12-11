# Guía de Capacitación por Rol y Consulta Rápida (Fase 5) — NHILOS POS

**Propósito:** Estandarizar la capacitación práctica por perfil operativo para que cada persona domine su responsabilidad diaria y cuente con material breve de consulta sin depender de soporte.  
**Constancia formal de asistencia:** Registrar firmas en [`../nhilos/go_live/nhilos_training_record_v0.1.md`](../nhilos/go_live/nhilos_training_record_v0.1.md) (`CD-10`).

---

## 1. Temario diferenciado por perfil

### Perfil 1: Propietario
*Foco: visibilidad del negocio, control de márgenes, auditoría y relación con el contador.*
- Acceso al **Owner Dashboard** (2 cuentas incluidas en Esencial/Operación, 4 en Pro).
- Lectura de KPIs diarios, ventas por método de pago, indicador de frescura de sincronización (*sync freshness*) y ventas por cajero.
- Revisión de anomalías: anulaciones del día, Notas de Crédito y diferencias en arqueos ciegos.
- Lectura de márgenes brutos (ventas vs. costo de insumos/recetas; recordar que no incluye gastos operativos ni P&L contable).
- Descarga de **libros de ventas, anulaciones y Notas de Crédito** para entregar al contador.
- Reglas de soporte (`NH-POL-SUP-001`): cuándo y cómo escalar por WhatsApp (`+505 8194 8526`), horarios L–V 8:00 a.m.–5:00 p.m. y solo críticos SEV-1 en fines de semana.

### Perfil 2: Gerente / Supervisor de turno
*Foco: operación continua, autorizaciones en caja y control de turnos.*
- Gestión de usuarios operativos POS y asignación de **PIN personal intransferible** (nunca compartir PINs).
- Autorización de **anulaciones mismo día** con motivo formal y validación por PIN de supervisor.
- Emisión de **Notas de Crédito** vinculadas al comprobante original para devoluciones o reversiones de días anteriores.
- Supervisión de apertura y cierre de turnos (**Cortes X / Z** y revisión de diferencias de arqueo ciego).
- Protocolo de contingencia ante caída de internet o falta de papel térmico (`CD-14`).

### Perfil 3: Cajero
*Foco: velocidad en mostrador, cobro exacto y cero errores de cierre.*
- Inicio de sesión con PIN individual y apertura de turno con fondo inicial.
- Búsqueda rápida de productos, manejo de modificadores/extras y cuentas en espera (*hold*).
- Cobro en **Córdobas (NIO)**, **Dólares (USD)** (vuelto exacto) y **pagos mixtos** (efectivo + tarjeta en datáfono bancario externo).
- Regla de oro fiscal: **ninguna factura se borra**; si hay error de captura, solicitar autorización al supervisor para anular con motivo.
- Operación **sin internet**: continuar cobrando normalmente sin apagar ni reiniciar el equipo y verificar el ícono de sincronización al volver la red.
- Cierre de turno con **arqueo ciego** (contar efectivo NIO, USD y vouchers antes de cerrar).

### Perfil 4: Cocina *(solo negocios con preparación de alimentos)*
*Foco: lectura de comandas, consistencia de porciones y merma técnica.*
- Lectura de comandas impresas en la terminal integrada (con modificadores y notas).
- Respeto estricto a las **porciones de la receta** y **subrecetas** para que el descuento automático de ingredientes cuadre con el inventario físico.
- Registro de **producción anticipada** (lotes preelaborados antes del servicio) y reporte de **mermas** operativas (desperdicio, vencimiento o error de preparación) al encargado de inventario.
- Claridad operativa: hoy no hay monitor KDS ni impresora de red separada en cocina, ni división/traslado de cuentas desde cocina.

### Perfil 5: Encargado de inventario *(si aplica Pack Retail o Pack Cocina)*
*Foco: exactitud de existencias, costos reales y reposición.*
- Recepción y registro de **compras a proveedores** para mantener actualizado el **costo promedio ponderado (CPP)**.
- Consulta de **Kardex** por insumo/producto y alertas de stock mínimo.
- Ejecución de **conteos físicos periódicos** y registro de ajustes/mermas con motivo.
- Control de **lotes y vencimientos** (cuando aplica Pack Retail) y mantenimiento de recetas/subrecetas en [`GUIA_RECETAS_CLIENTE.md`](GUIA_RECETAS_CLIENTE.md).

---

## 2. Índice de material breve de consulta (autoservicio)

Entregar estos enlaces/documentos al equipo para consulta rápida en piso antes de escribir a soporte:

### Guías operativas escritas
| Documento | Para qué sirve | Enlace |
|---|---|---|
| **Guía de Inicio Rápido (`CD-13`)** | Encendido, apertura de turno, cobro básico y cierre X/Z en 1 página. | [`../nhilos/manuals/nhilos_quick_start_guide_v0.1.md`](../nhilos/manuals/nhilos_quick_start_guide_v0.1.md) |
| **Guía de Contingencias (`CD-14`)** | Qué hacer paso a paso si se va el internet, se traba el papel o falla la impresión. | [`../nhilos/manuals/nhilos_contingency_guide_v0.1.md`](../nhilos/manuals/nhilos_contingency_guide_v0.1.md) |
| **Manual de Usuario POS** | Referencia completa de la aplicación en terminal. | [`../nhilos/manuals/nhilos_pos_user_manual_v0.1.md`](../nhilos/manuals/nhilos_pos_user_manual_v0.1.md) |
| **Manual del Owner Dashboard** | Cómo consultar ventas, inventario, márgenes y exportar reportes web. | [`../nhilos/manuals/nhilos_owner_dashboard_manual_v0.2.md`](../nhilos/manuals/nhilos_owner_dashboard_manual_v0.2.md) |
| **Guía de Recetas y Subrecetas** | Cómo estructurar recetas, rendimientos y mermas correctamente. | [`GUIA_RECETAS_CLIENTE.md`](GUIA_RECETAS_CLIENTE.md) |

### Cápsulas / guiones breves por operación cotidiana
| Operación | Recurso de referencia |
|---|---|
| **Cobro bimoneda y vuelto exacto** | [`../nhilos/manuals/nhilos_video_script_cobro_multimoneda_vuelto_exacto_v1.0.md`](../nhilos/manuals/nhilos_video_script_cobro_multimoneda_vuelto_exacto_v1.0.md) |
| **Continuidad sin internet** | [`../nhilos/manuals/nhilos_video_script_continuidad_offline_v1.0.md`](../nhilos/manuals/nhilos_video_script_continuidad_offline_v1.0.md) |
| **Cierre con arqueo ciego** | [`../nhilos/manuals/nhilos_video_script_cierre_arqueo_ciego_v1.0.md`](../nhilos/manuals/nhilos_video_script_cierre_arqueo_ciego_v1.0.md) |
| **Anulaciones con PIN y auditoría** | [`../nhilos/manuals/nhilos_video_script_anulaciones_pin_auditoria_v1.0.md`](../nhilos/manuals/nhilos_video_script_anulaciones_pin_auditoria_v1.0.md) |
| **Cuentas en espera y variantes** | [`../nhilos/manuals/nhilos_video_script_cuentas_espera_variantes_v1.0.md`](../nhilos/manuals/nhilos_video_script_cuentas_espera_variantes_v1.0.md) |
| **Kardex y movimiento de stock** | [`../nhilos/manuals/nhilos_video_script_kardex_movimiento_stock_v1.0.md`](../nhilos/manuals/nhilos_video_script_kardex_movimiento_stock_v1.0.md) |
| **Navegación del Owner Dashboard** | [`../nhilos/manuals/nhilos_video_script_owner_dashboard_navegacion_contextual_v1.0.md`](../nhilos/manuals/nhilos_video_script_owner_dashboard_navegacion_contextual_v1.0.md) |
| **Certeza fiscal DGI (DT 09-2007)** | [`../nhilos/manuals/nhilos_video_script_certeza_fiscal_dgi_v1.1.md`](../nhilos/manuals/nhilos_video_script_certeza_fiscal_dgi_v1.1.md) |

---

## 3. Regla de capacitación posterior

La sesión inicial de capacitación cubre al equipo designado durante el setup. Las capacitaciones adicionales por rotación o ingreso de personal nuevo se apoyan primero en el índice de consulta rápida de la Sección 2 y, si el cliente requiere sesión guiada adicional, se cotiza como servicio aparte (`US$40/h` remota o `US$50/h` presencial mín. 2 h + transporte).
