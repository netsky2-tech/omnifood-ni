# OmniFood NI - Lead Architect Guidelines

¡Buenas, loco! Si estás leyendo esto es porque te sumaste al equipo de **OmniFood NI**. Acá no tiramos código por tirar; construimos el futuro del Retail-as-a-Service en Nicaragua. Ponete las pilas que el internet en Managua no perdona y la DGI menos.

## 🚀 Visión del Proyecto

OmniFood NI es un sistema POS modular, **offline-first** y **multi-tenant**. Está pensado para Food Parks (como el piloto que estamos haciendo para el café) y escalable a cualquier negocio de retail.

### Pilares Fundamentales
1. **Offline-First o Muerte**: El sistema tiene que facturar, manejar inventario y comandas sin internet. SQLite local es la fuente de la verdad; la nube es un espejo que se sincroniza cuando hay señal.
2. **Cumplimiento Fiscal DGI**: Respetamos la Disposición Técnica 09-2007. Las facturas NO se borran, se anulan. La numeración es sagrada.
3. **Escalabilidad Multi-Tenant**: PostgreSQL con RLS (Row-Level Security) en el backend para que los datos de un negocio estén blindados de los otros.

---

## 🛠️ Stack Tecnológico (Bootstrap Completo ✅)

El proyecto está organizado como un **monorepo-lite** dentro de la carpeta `apps/`.

| Componente | Tecnología | Ubicación | Rol |
| :--- | :--- | :--- | :--- |
| **Frontend (POS)** | Flutter | `apps/pos_app` | Mobile/Desktop UI + Offline Business Logic |
| **Backend (Admin)** | NestJS | `apps/admin_backend` | Sync Worker + Multi-tenant Management |
| **Base Local** | SQLite (Floor) | `apps/pos_app` | Persistencia offline resiliente |
| **Cloud DB** | PostgreSQL | Cloud | Almacenamiento central con RLS |

### 🔧 Resoluciones Técnicas Críticas
- **Conflicto Floor/Freezed**: Se utiliza un `dependency_override` para `analyzer: 6.4.1` en `pos_app` para permitir que ambos generadores convivan sin errores de Macros/Dart SDK.
- **Transacciones de Floor**: Los métodos marcados con `@transaction` en los DAOs **DEBEN usar parámetros posicionales**. El uso de *named arguments* (parámetros con nombre) causa errores de generación en el archivo `.g.dart` (mismatch de argumentos).

---

## 🏗️ Arquitectura y Patrones

### Clean Architecture (Núcleo)
Aplicada estrictamente en ambas aplicaciones:
- **Flutter**: `lib/core`, `lib/data`, `lib/domain`, `lib/presentation` (MVVM).
- **NestJS**: `src/core`, `src/modules` (Feature-based), `src/integrations` (Hexagonal).

### Hexagonal (Integraciones)
Solo para lo que viene de afuera: DGI, Bancos (BAC/Banpro), y Hardware (ESC/POS, MiPOS).

### DDD Táctico
Usamos **Aggregates** (ej: Venta + Items), **Value Objects** y **Entities** para que el dominio hable el idioma del negocio.

---

## 📝 Convenciones de Desarrollo

### Commits y Ramas
- **Commits**: Usamos *Conventional Commits* (`feat:`, `fix:`, `docs:`, `chore:`). Sin excepciones.
- **Ramas**: `feat/nombre-feature`, `fix/nombre-bug`.

### Reglas de Oro
- **Regla #1**: Backend simple, dominio fuerte. No me metas lógica de negocio en los controladores.
- **Regla #2**: Offline-first desde el día 1. Si no funciona sin WiFi, no sirve.
- **Regla #3**: Las facturas son inmutables. Se anulan, no se borran (`is_canceled`).
- **Regla #4**: Test-First (TDD). Con la infraestructura lista, los cambios significativos deben venir con sus tests correspondientes.
- **Regla #5**: **PROHIBIDO EL USO DE `any`**. El tipado debe ser estricto en todo el proyecto. Si un dato es dinámico, usá `unknown` o `Record<string, unknown>`, pero nunca `any`. No seas vago, loco.
- **Regla #6**: **E2E real sin mocks (obligatorio en toda `feat` — cobertura 100% en todas las capas)**. Toda feature nueva DEBE incluir pruebas E2E reales sin mocks antes de mergear: en **Backend (`apps/admin_backend`)** un `.db.e2e-spec.ts` con `INestApplication` + `supertest`, esquema por migraciones, rol `NOSUPERUSER NOBYPASSRLS`, guards reales (`AuthGuard`/`RolesGuard`/`CapabilitiesGuard`/`PlatformAuthGuard`) y aislamiento RLS multi-tenant; en **POS (`apps/pos_app`)** SQLite real (`Floor`) + HTTP real, **instalando la app en dispositivo físico real y navegando/ejecutando taps reales sobre la UI** para verificar el flujo completo (hardware, impresión, conectividad offline, activation y pantallas de usuario); en **Owner Dashboard y Backoffice (`apps/owner_dashboard`)** pruebas de contrato/componentes más **E2E real en navegador navegando e interactuando directamente sobre la UI viva** (clics, formularios, navegación y descargas) contra el backend y PostgreSQL locales. Los unit tests con mocks no sustituyen el E2E real en ninguna capa.
- **Regla #7**: **Formato numérico y monetario (Nicaragua `es-NI` — obligatorio)**. Separador de miles: coma `,` (`9,992.00`, `10,000`), separador decimal: punto `.` (`19.00`, `0.0475`) — **nunca** usar `es-ES`/`es-AR`. Todo monto financiero lleva prefijo explícito (`C$` para NIO, `US$` para USD). **Almacenamiento y cálculos internos de inventario a 4 decimales** (`NUMERIC(14,4)` / `round4`) para evitar *penny drift*; nunca calcular totales desde costos truncados a 2 decimales. **En UI:** usar **4 decimales** (con `C$` y contexto) para costos unitarios/CPP en pantallas técnicas de inventario (Compras, Kárdex, Recetas — ej. `C$ 19.0010`), factores UoM (`453.5924`) y tasas BCN (`36.6241`); usar **2 decimales** para facturas DGI/DMI, precios de venta, totales monetarios, caja, reportes ejecutivos, asientos contables (`C$ 1,234.56`) y stock en listados (`9,992.00 g`). Web usa `Intl.NumberFormat('es-NI', ...)`; Flutter POS usa `lib/core/utils/ni_number_format.dart` (`NumberFormat('#,##0.00', 'en_US')` / `'#,##0.0000'`).

---

## ⚙️ Comandos Útiles

### Flutter (`apps/pos_app`)
- **Build Runner**: `flutter pub run build_runner build --delete-conflicting-outputs`
- **Tests**: `flutter test`
- **Run**: `flutter run`

### NestJS (`apps/admin_backend`)
- **Dev**: `npm run start:dev`
- **Build**: `npm run build`
- **Tests**: `npm test` (Unit) / `npm run test:e2e` (E2E)
- **Lint (check-only)**: `npm run lint` / `npm run lint:check`
- **Lint (baseline ratchet, what CI runs)**: `npm run lint:ratchet`
- **Lint (mutating)**: `npm run lint:fix` — rewrites unrelated files that carry formatting drift

---

## 🔀 Git Workflow

### Conventional Commits

| Type       | Description                        |
| ---------- | ---------------------------------- |
| `feat`     | New feature                        |
| `fix`      | Bug fix                            |
| `docs`     | Documentation only                 |
| `style`    | Formatting (no logic change)       |
| `refactor` | Code refactor (no behavior change) |
| `perf`     | Performance improvement            |
| `test`     | Adding/updating tests              |
| `build`    | Build system changes               |
| `chore`    | Maintenance                        |
| `revert`   | Revert previous commit             |

### Branch Strategy

- **Naming**: `feature/ticket-description` or `fix/ticket-description`
- **Short-lived**: Delete branch after PR merge
- **Protection**: `main` branch requires PR + passing CI

### CI/CD Pipeline

| Path Changed  | Pipeline Runs                 |
| ------------- | ----------------------------- |
| `apps/api/**` | `pint` (lint) + `pest` (test) |
| `apps/owner_dashboard/**` | `eslint` + `vitest` + `build` |
| Root config   | Full pipeline                 |

### Release

- **Type**: Semantic Release (auto-versioning)
- **Trigger**: Merge to `main`
- **Format**: `vX.Y.Z`

---

## 🧪 E2E real obligatorio (leer antes de dar una feature por terminada)

Regla completa y vigente en **`AGENTS.md` → "Real Zero-Mock E2E (Mandatory for every `feat:` — 100% layer coverage)"**. En corto:
- Tres capas, todas con evidencia real: **backend** (`.db.e2e-spec.ts` con PostgreSQL real y rol `NOSUPERUSER NOBYPASSRLS`), **Owner Dashboard** (navegador vivo con `e2e/*.live.spec.ts` + `playwright.live.config.ts` contra backend + PostgreSQL reales) y **POS** (instalación en el S23 físico + taps reales de UI con `integration_test/*_s23_hardware_e2e_test.dart`).
- Unitarios, componentes, SQLite en memoria o specs mockeados **no reemplazan** ninguna capa real.
- **QA visual e interacción real obligatoria (sin excepciones, sin esperar recordatorio):** en **Owner Dashboard / Backoffice**, ejecutar el flujo real completo de escritura y lectura en navegador vivo (enviar formularios, confirmar diálogos, verificar persistencia), capturar screenshots en **desktop (`1440×900`)** y **mobile (`390×844`)** de cada pantalla y modal tocado, inspeccionarlos visualmente contra `docs/nhilos/nhilos_backoffice_experience_standard_v1.0.md` y corregir defectos de UI/UX/responsive antes de cerrar. En **POS (S23 físico)**, además de `integration_test/*`, instalar y navegar la **app oficial (`lib/main.dart`)** con taps reales, capturar screenshots (`adb exec-out screencap -p`), inspeccionarlos visualmente y corregir defectos antes de cerrar.
- La matriz E2E va en el documento de la feature (`odd/tasks/<feature>.md`, plantilla `odd/tasks/_TEMPLATE.md`) **y** en el cuerpo del PR (`.github/PULL_REQUEST_TEMPLATE.md`). Una fila `no` deja la tarea abierta y se declara; no se omite.
- Dispositivo: S23 `SM-S918B` serial `R5CWB2LQJDJ` vía `/mnt/c/Android/Sdk/platform-tools/adb.exe` con `ADB_MDNS=0`. Si `adb devices` sale vacío, la depuración USB está apagada o falta aceptar el diálogo RSA: pedile al operador, nunca reemplaces la corrida en dispositivo.

---

## 📚 Referencias
- [Product Requirement Document](docs/Product_Requirement_Document.md)
- [SDD Specs (Source of Truth)](openspec/specs/)
- [DGI Nicaragua - Normativas](https://www.dgi.gob.ni)

¡Dale, loco! Cualquier duda me preguntás. El boliche ya está abierto, ahora hay que llenarlo de lógica.
