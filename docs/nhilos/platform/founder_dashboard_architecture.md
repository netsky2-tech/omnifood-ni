# Founder / Platform Control Plane — Architecture & Requirements (Issue #883)

## 1. Purpose & Security Boundary

The **Platform Control Plane** (Founder Dashboard) provides an isolated administrative surface for platform operators (`PLATFORM_ADMIN`) to provision tenants, manage commercial subscriptions and temporary overrides, control offline license status and hardware custody, toggle tenant active status, and issue terminal linking codes without authenticating as a tenant `OWNER`.

### Isolation Guarantees
- **Separate Principal & Table**: Platform operators live in `platform_admins` (role `PLATFORM_ADMIN`), completely separate from tenant `users`.
- **Dedicated JWT Secret & Guard**: `PlatformAuthService` and `PlatformAuthGuard` sign and validate tokens with `PLATFORM_JWT_SECRET` (distinct from tenant `JWT_SECRET`).
- **Cross-Tenant Enforcement**: All `/api/platform/*` endpoints require `PlatformAuthGuard`. Tenant `OWNER` JWTs are rejected with `403 Forbidden` (tested in `platform-tenants.db.e2e-spec.ts`).
- **Pre-Auth Context vs. Authority**: `tenants.slug` is pre-auth routing/login context only; post-auth authority remains the signed JWT `tenant_id` (for tenants) or `PlatformAdminPrincipal` (for platform operators).

---

## 2. Robust Tenant Provisioning & Slug Normalization

### Canonical Normalization Rule (`tenant-slug.ts`)
1. **NFD Decomposition & Diacritic Removal**: `rawName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')` so Spanish accents and `ñ`/`ü` transliterate cleanly (`Café` → `cafe`, `La Cabaña` → `la-cabana`, `Ñandú` → `nandu`).
2. **Lowercase**: Convert to lowercase ASCII.
3. **Whitespace Collapse**: Replace whitespace runs (`\s+`) with `-`.
4. **Character Filter**: Strip any character outside `[a-z0-9-]`.
5. **Trim & Bound**: Trim leading/trailing `-` and cap at 50 characters on a dash boundary. Throw `TENANT_SLUG_EMPTY` if empty.

### Decoupled Commercial Name vs. Subdomain Slug
- `tenants.name` stores the legal/commercial display name (accents, uppercase, punctuation).
- `tenants.slug` stores the unique technical subdomain identifier.
- **Explicit Collision Handling**: Manual provisioning (CLI `provision.ts` and `POST /api/platform/tenants`) **never** appends `-2`/`-3` silently. Collisions fail fast with `TENANT_SLUG_CONFLICT` / `409 Conflict`. (`assignUniqueTenantSlug` remains reserved strictly for historical migration backfills.)

### Atomic Tenant Bootstrap
`POST /api/platform/tenants` and `provision.ts` execute inside `runInTenantTransaction`:
1. Create `Tenant` (`name`, normalized/validated `slug`, optional `ruc`, `is_active: true`).
2. Create initial `User` (`UserRole.OWNER`) + `SecurityProfile` (6-digit offline PIN).
3. Create audited subscription via `TenantSubscriptionService.changePlanInTransaction` (explicit `plan_code` required — no silent default).
4. Seed default master catalogs (`CatalogService.seedDefaults`) and verify non-zero outcome (`assertSeedOutcome`).

---

## 3. Platform Control Plane API Catalog (`/api/platform`)

| Method & Path | Purpose | Guard |
|---|---|---|
| `POST /api/platform/auth/login` | Platform Admin login | Public |
| `POST /api/platform/auth/refresh` | Refresh Platform Admin JWT | Public (refresh token) |
| `POST /api/platform/auth/logout` | Revoke Platform Admin session | `PlatformAuthGuard` |
| `GET /api/platform/auth/me` | Current Platform Admin profile | `PlatformAuthGuard` |
| `GET /api/platform/catalog` | Plans, add-ons, capabilities, tiers | `PlatformAuthGuard` |
| `GET /api/platform/tenants/slug-availability?slug=...` | Normalize slug & check availability | `PlatformAuthGuard` |
| `POST /api/platform/tenants/preview` | Preview plan + add-on capabilities/limits | `PlatformAuthGuard` |
| `POST /api/platform/tenants` | Atomic tenant + owner + subscription + catalog bootstrap | `PlatformAuthGuard` |
| `GET /api/platform/tenants` | Search/filter tenant directory with quotas & activity | `PlatformAuthGuard` |
| `GET /api/platform/tenants/:tenantId` | Full tenant detail, quotas, licensing, hardware custody | `PlatformAuthGuard` |
| `PATCH /api/platform/tenants/:tenantId/status` | Suspend / reactivate tenant (`is_active`) | `PlatformAuthGuard` |
| `POST /api/platform/tenants/:tenantId/subscription/preview` | Diff preview for plan/tier/add-on change | `PlatformAuthGuard` |
| `POST /api/platform/tenants/:tenantId/subscription` | Apply audited subscription change | `PlatformAuthGuard` |
| `POST /api/platform/tenants/:tenantId/overrides` | Grant temporary capability/limit override | `PlatformAuthGuard` |
| `POST /api/platform/tenants/:tenantId/overrides/:overrideId/revoke` | Revoke active override | `PlatformAuthGuard` |
| `GET /api/platform/tenants/:tenantId/entitlement-history` | Audited entitlement change log | `PlatformAuthGuard` |
| `POST /api/platform/tenants/:tenantId/license` | Update offline license status / grace days | `PlatformAuthGuard` |
| `GET /api/platform/tenants/:tenantId/license/history` | License & custody audit trail | `PlatformAuthGuard` |
| `GET /api/platform/tenants/:tenantId/terminals` | List activated & custody-registered terminals | `PlatformAuthGuard` |
| `PUT /api/platform/tenants/:tenantId/terminals/:terminalId/custody` | Upsert hardware ownership & financing custody | `PlatformAuthGuard` |
| `POST /api/platform/tenants/:tenantId/linking-codes` | Generate 6-char POS linking code on behalf of tenant | `PlatformAuthGuard` |
| `GET /api/platform/tenants/:tenantId/linking-codes` | List recent linking codes for tenant | `PlatformAuthGuard` |

---

## 4. Frontend Surface (`apps/owner_dashboard/src/features/platform/`)

Mounted under `/platform/*` and gated by `PlatformAuthGate`:
- `/platform/login`: Platform Admin authentication.
- `/platform/tenants`: Directory with search, plan/status/quota-alert filters, and summary metrics.
- `/platform/tenants/new`: Guided atomic provisioning with NFD slug preview, debounced live availability check, explicit plan selection, and live contract preview.
- `/platform/tenants/:tenantId`:
  - Header with tenant active/suspended badge and confirmation dialog (`PATCH /status`).
  - **Suscripción y plan** tab: Plan/tier/add-ons editor with diff preview.
  - **Excepciones temporales** tab: Grant/revoke non-core capability overrides.
  - **Licencia y terminales** tab: Offline license status/grace management, hardware custody registry, and 6-character POS linking code generator + history.
  - **Historial auditado** tab: Filterable entitlement change log.
