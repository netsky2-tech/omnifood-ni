import 'reflect-metadata';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { DynamicModule, Type } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';

/**
 * Route transport registry support.
 *
 * Founder decision (2026-09-21, feature `sync-transport-authorization`):
 * no global default-deny APP_GUARD. Instead, per-route guards plus a
 * registry test that fails when a route exists without a declared
 * transport class, so an unauthenticated surface cannot be added
 * silently.
 *
 * Mechanism (choice justified): the route inventory is derived from the
 * real module import graph rooted at AppModule by reading Nest's module
 * and controller metadata — the same enumeration a DiscoveryService walk
 * or the HTTP adapter's route table would produce. Both of those require
 * compiling the application, which instantiates TypeORM and needs a
 * database; a metadata walk needs no instantiation and runs without one.
 * Because the walk starts from the module graph and not from a
 * hand-maintained controller list, adding a controller to any module
 * automatically adds its routes to the table and the registry test fails
 * until the new route is classified.
 *
 * Note: paths are as declared on controllers and handlers. The global
 * `api` prefix set in main.ts is not part of controller metadata and is
 * therefore not part of these routes.
 */

// Nest sets module metadata with these keys (the MODULE_METADATA values
// from @nestjs/core, not re-exported publicly) and controller/handler
// metadata with the keys from @nestjs/common/constants.
const MODULE_METADATA_IMPORTS = 'imports';
const MODULE_METADATA_CONTROLLERS = 'controllers';
const CONTROLLER_WATERMARK = '__controller__';
const PATH_METADATA = 'path';
const METHOD_METADATA = 'method';
const GUARDS_METADATA = '__guards__';

/** Who authorizes the HTTP transmission of a request. */
export type TransportClass = 'device' | 'human' | 'platform' | 'public';

export interface RouteRecord {
  controller: string;
  controllerPath: string;
  httpMethod: string;
  handlerPath: string;
  /** Full declared route without the global prefix, e.g. `/inventory/shrinkage`. */
  route: string;
  /** Guard class names actually declared on the controller and the handler. */
  guards: string[];
}

/** Per-route transport override that wins over the controller default. */
export interface RouteOverride {
  /** HTTP method the override applies to; omit to match any method. */
  httpMethod?: string;
  /** Handler subpath as declared, e.g. `movements/sync`; omit to match any. */
  handlerPath?: string;
  transport: TransportClass;
  /** Required for `public`: why this surface is deliberately unauthenticated. */
  reason?: string;
}

export interface TransportDeclaration {
  /** Controller class name as registered in a module. */
  controller: string;
  transport: TransportClass;
  /** Required for `public`: why the whole controller is deliberately unauthenticated. */
  reason?: string;
  overrides?: RouteOverride[];
}

export interface RegistryFinding {
  route: string;
  controller: string;
  violation: string;
}

export const DEVICE_GUARD = 'SyncTransportGuard';

/** Guards that authenticate a human session (identity JWT). */
export const HUMAN_AUTH_GUARDS = ['AuthGuard', 'AuthoritativeCurrentUserGuard'];

/** Guards that authenticate a control-plane operator (platform JWT). */
export const PLATFORM_AUTH_GUARDS = ['PlatformAuthGuard'];

/**
 * Guards that harden a route without being an authentication boundary.
 * Their presence on a `public` route is legitimate and must not fail the
 * transport contract (security audit remediation S1 rate limits the
 * pre-auth credential seams).
 */
export const NON_AUTH_GUARDS = ['ThrottlerGuard'];

type ModuleRef = Type | DynamicModule;

function moduleClassOf(ref: unknown): Type | undefined {
  if (typeof ref === 'function') return ref as Type;
  if (ref && typeof ref === 'object' && 'module' in ref) {
    const module = (ref as DynamicModule).module;
    if (typeof module === 'function') return module;
  }
  return undefined;
}

function collectControllers(
  ref: ModuleRef,
  visited: Set<Type>,
  found: Set<Type>,
): void {
  const moduleClass = moduleClassOf(ref);
  if (!moduleClass || visited.has(moduleClass)) return;
  visited.add(moduleClass);

  const controllers = (Reflect.getMetadata(
    MODULE_METADATA_CONTROLLERS,
    moduleClass,
  ) ?? []) as Type[];
  for (const controller of controllers) {
    if (typeof controller === 'function') found.add(controller);
  }

  // Walk both the static imports recorded on the module class and any
  // runtime imports carried by a DynamicModule object (e.g. forRoot()).
  const imports = (Reflect.getMetadata(MODULE_METADATA_IMPORTS, moduleClass) ??
    []) as unknown[];
  if (ref && typeof ref === 'object') {
    imports.push(...((ref.imports ?? []) as unknown[]));
  }
  for (const imported of imports) {
    collectControllers(imported as ModuleRef, visited, found);
  }
}

function guardNames(metadata: unknown): string[] {
  if (!Array.isArray(metadata)) return [];
  return metadata
    .map((guard: unknown) => {
      if (typeof guard === 'function') return (guard as Type).name;
      if (guard !== null && typeof guard === 'object') {
        // Guards may be registered as instances rather than classes; read the
        // constructor off a narrowed shape so the access stays type-safe.
        const constructor = (guard as { constructor?: unknown }).constructor;
        if (typeof constructor === 'function') {
          return (constructor as Type).name;
        }
      }
      return undefined;
    })
    .filter((name): name is string => typeof name === 'string');
}

function joinRoute(controllerPath: string, handlerPath: string): string {
  const segments = [controllerPath, handlerPath].filter(
    (segment) => segment !== '' && segment !== '/',
  );
  return `/${segments.join('/')}`;
}

function declaredRoutes(controller: Type): RouteRecord[] {
  const watermark = Reflect.getMetadata(
    CONTROLLER_WATERMARK,
    controller,
  ) as unknown;
  if (watermark !== true) return [];

  const controllerPath =
    (Reflect.getMetadata(PATH_METADATA, controller) as string | undefined) ??
    '';
  const classGuards = guardNames(
    Reflect.getMetadata(GUARDS_METADATA, controller) as unknown,
  );

  const records: RouteRecord[] = [];
  let proto = controller.prototype as object | null;
  while (proto && proto !== Object.prototype) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      const handler = (proto as Record<string, unknown>)[key];
      if (typeof handler !== 'function') continue;
      const methodValue = Reflect.getMetadata(METHOD_METADATA, handler) as
        | number
        | undefined;
      if (methodValue === undefined) continue;
      const handlerPath =
        (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) ??
        '';
      const guards = [
        ...new Set([
          ...classGuards,
          ...guardNames(
            Reflect.getMetadata(GUARDS_METADATA, handler) as unknown,
          ),
        ]),
      ];
      records.push({
        controller: controller.name,
        controllerPath,
        httpMethod: RequestMethod[methodValue] ?? `METHOD_${methodValue}`,
        handlerPath,
        route: joinRoute(controllerPath, handlerPath),
        guards,
      });
    }
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return records;
}

/**
 * Enumerate every route registered under the given module root by walking
 * the real module import graph. No application is compiled and no database
 * is needed.
 */
export function enumerateAppRoutes(rootModule: ModuleRef): RouteRecord[] {
  const controllers = new Set<Type>();
  collectControllers(rootModule, new Set(), controllers);

  const routes: RouteRecord[] = [];
  for (const controller of controllers) {
    routes.push(...declaredRoutes(controller));
  }
  return routes.sort(
    (a, b) =>
      a.route.localeCompare(b.route) ||
      a.httpMethod.localeCompare(b.httpMethod),
  );
}

function* walkControllerFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkControllerFiles(full);
    } else if (
      entry.name.endsWith('.controller.ts') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      yield full;
    }
  }
}

export interface SourceControllerClass {
  controller: string;
  /** Path relative to `srcDir`. */
  file: string;
}

/**
 * Scan the SOURCE tree, not the module graph: every exported class in a
 * `*.controller.ts` file (spec files excluded) that carries a `@Controller`
 * decoration. This is the blind-spot complement of `enumerateAppRoutes`:
 * a controller that is never registered in a module has no routes and is
 * invisible to every served-route rule, so only a source scan can detect it.
 */
export function scanSourceControllerClasses(
  srcDir: string,
): SourceControllerClass[] {
  const found: SourceControllerClass[] = [];
  for (const file of walkControllerFiles(srcDir)) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/export\s+class\s+([A-Za-z0-9_]+)/g)) {
      // A `@Controller(` decoration binds to the NEXT class declaration, so
      // look backwards and reject a match when another class declaration
      // sits between the decorator and this one (multi-class files).
      const before = source.slice(
        Math.max(0, (match.index ?? 0) - 2000),
        match.index,
      );
      const decoratorIndex = before.lastIndexOf('@Controller(');
      if (decoratorIndex === -1) continue;
      if (/\bclass\b/.test(before.slice(decoratorIndex))) continue;
      found.push({ controller: match[1], file: relative(srcDir, file) });
    }
  }
  return found.sort((a, b) => a.controller.localeCompare(b.controller));
}

export interface UnregisteredSourceController extends SourceControllerClass {
  /** Present in the route table enumerated from AppModule. */
  served: boolean;
  /** Present in TRANSPORT_DECLARATIONS. */
  declared: boolean;
}

/**
 * Source-declared controllers that are NOT served by the module graph and/or
 * NOT classified in the transport registry. An entry with `served: false` is
 * a dead controller: its routes can never be reached at runtime.
 */
export function findUnregisteredSourceControllers(
  srcDir: string,
  routes: RouteRecord[],
  declarations: TransportDeclaration[],
): UnregisteredSourceController[] {
  const served = new Set(routes.map((route) => route.controller));
  const declared = new Set(
    declarations.map((declaration) => declaration.controller),
  );
  const findings: UnregisteredSourceController[] = [];
  for (const sourceClass of scanSourceControllerClasses(srcDir)) {
    if (
      served.has(sourceClass.controller) &&
      declared.has(sourceClass.controller)
    )
      continue;
    findings.push({
      ...sourceClass,
      served: served.has(sourceClass.controller),
      declared: declared.has(sourceClass.controller),
    });
  }
  return findings;
}

function effectiveTransport(
  declaration: TransportDeclaration,
  route: RouteRecord,
): { transport: TransportClass; reason?: string } {
  let effective = {
    transport: declaration.transport,
    reason: declaration.reason,
  };
  for (const override of declaration.overrides ?? []) {
    if (override.httpMethod && override.httpMethod !== route.httpMethod)
      continue;
    if (
      override.handlerPath !== undefined &&
      override.handlerPath !== route.handlerPath
    ) {
      continue;
    }
    effective = { transport: override.transport, reason: override.reason };
  }
  return effective;
}

function finding(route: RouteRecord, violation: string): RegistryFinding {
  return {
    route: `${route.httpMethod} ${route.route}`,
    controller: route.controller,
    violation,
  };
}

/**
 * Verify that every enumerated route is classified and that each
 * declaration matches the guards actually present on the route.
 * Returns the violations; the registry test asserts this list is empty.
 */
export function verifyRouteTransportRegistry(
  routes: RouteRecord[],
  declarations: TransportDeclaration[],
): RegistryFinding[] {
  const findings: RegistryFinding[] = [];
  const byController = new Map(
    declarations.map((declaration) => [declaration.controller, declaration]),
  );

  for (const route of routes) {
    const declaration = byController.get(route.controller);
    if (!declaration) {
      findings.push(
        finding(
          route,
          'unclassified: route exists without a declared transport class',
        ),
      );
      continue;
    }

    const { transport, reason } = effectiveTransport(declaration, route);
    if (transport === 'device') {
      if (!route.guards.includes(DEVICE_GUARD)) {
        findings.push(
          finding(route, `declared device but does not carry ${DEVICE_GUARD}`),
        );
      }
      const humanGuards = route.guards.filter((guard) =>
        HUMAN_AUTH_GUARDS.includes(guard),
      );
      if (humanGuards.length > 0) {
        findings.push(
          finding(
            route,
            `declared device but carries human authentication guard(s): ${humanGuards.join(', ')}`,
          ),
        );
      }
      const platformGuards = route.guards.filter((guard) =>
        PLATFORM_AUTH_GUARDS.includes(guard),
      );
      if (platformGuards.length > 0) {
        findings.push(
          finding(
            route,
            `declared device but carries platform authentication guard(s): ${platformGuards.join(', ')}`,
          ),
        );
      }
    } else if (transport === 'human') {
      if (!route.guards.some((guard) => HUMAN_AUTH_GUARDS.includes(guard))) {
        findings.push(
          finding(
            route,
            'declared human but carries no human authentication guard',
          ),
        );
      }
      if (route.guards.includes(DEVICE_GUARD)) {
        findings.push(
          finding(
            route,
            `declared human but carries the device transport guard ${DEVICE_GUARD}`,
          ),
        );
      }
      const platformGuards = route.guards.filter((guard) =>
        PLATFORM_AUTH_GUARDS.includes(guard),
      );
      if (platformGuards.length > 0) {
        findings.push(
          finding(
            route,
            `declared human but carries platform authentication guard(s): ${platformGuards.join(', ')}`,
          ),
        );
      }
    } else if (transport === 'platform') {
      if (!route.guards.some((guard) => PLATFORM_AUTH_GUARDS.includes(guard))) {
        findings.push(
          finding(
            route,
            'declared platform but carries no platform authentication guard',
          ),
        );
      }
      if (route.guards.includes(DEVICE_GUARD)) {
        findings.push(
          finding(
            route,
            `declared platform but carries the device transport guard ${DEVICE_GUARD}`,
          ),
        );
      }
      const humanGuards = route.guards.filter((guard) =>
        HUMAN_AUTH_GUARDS.includes(guard),
      );
      if (humanGuards.length > 0) {
        findings.push(
          finding(
            route,
            `declared platform but carries human authentication guard(s): ${humanGuards.join(', ')}`,
          ),
        );
      }
    } else {
      const authGuards = route.guards.filter(
        (guard) => !NON_AUTH_GUARDS.includes(guard),
      );
      if (authGuards.length > 0) {
        findings.push(
          finding(
            route,
            `declared public but carries guard(s): ${authGuards.join(', ')}`,
          ),
        );
      }
      if (!reason) {
        findings.push(
          finding(route, 'declared public without a recorded reason'),
        );
      }
    }
  }

  // A declaration for a controller that no longer exists is drift too:
  // renaming or removing a controller must not leave a stale allowance.
  for (const declaration of declarations) {
    if (!routes.some((route) => route.controller === declaration.controller)) {
      findings.push({
        route: '*',
        controller: declaration.controller,
        violation: 'stale declaration: no registered controller with this name',
      });
    }
  }

  return findings;
}

// The transport registry: every registered controller must appear here.
// `device` = POS device sync transport (SyncTransportGuard);
// `human` = human session transport (identity JWT);
// `platform` = control-plane operator transport (PlatformAuthGuard);
// `public` = deliberately unauthenticated, listed with a one-line reason.
// A controller missing from this list fails the registry test, so a new
// surface cannot be added silently.
export const TRANSPORT_DECLARATIONS: TransportDeclaration[] = [
  {
    controller: 'AppController',
    transport: 'public',
    reason: 'liveness and health probe endpoints',
  },
  {
    controller: 'EntitlementsController',
    transport: 'human',
    reason:
      'authenticated tenant reads: the effective entitlements snapshot (any role) and the audited overrides (OWNER only); there is no write path by design (issue #984 ENT-06)',
  },
  {
    controller: 'EntitlementsDeviceController',
    transport: 'device',
    reason:
      'POS device-transport read of the tenant entitlement snapshot (issue #1079); mirrors GET /api/tenant/entitlements over SyncTransportGuard + sync:pull so activated terminals do not depend on a human session',
  },
  {
    controller: 'LicensingDeviceController',
    transport: 'device',
    reason:
      'POS device-transport read of the Ed25519-signed offline license lease (issue #1008) over SyncTransportGuard + sync:pull',
  },
  {
    controller: 'AuthController',
    transport: 'human',
    overrides: [
      {
        httpMethod: 'POST',
        handlerPath: 'login',
        transport: 'public',
        reason: 'credential login; issues the access and refresh tokens',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'refresh',
        transport: 'public',
        reason: 'refresh-token exchange; issues a new access token',
      },
    ],
  },
  {
    controller: 'DeviceSyncTokenController',
    transport: 'public',
    reason:
      'device sync token exchange (POS DeviceSyncExchangePort); authenticated by the renewal credential in the body, no human session',
  },
  // B17-02 (issue #832): owner-facing terminal credential revocation under a
  // human session JWT with OWNER + device_sync:revoke; not the device transport.
  {
    controller: 'DeviceSyncRevocationController',
    transport: 'human',
    reason: 'Owner-facing terminal credential revocation (B17-02, issue #832)',
  },
  // OTA release discovery (PR #767): the POS updater asks for the latest
  // manifest possibly before any credential exists, so no session guard can
  // apply. Classification is deliberate (founder rule: no unauthenticated
  // surface without a declaration); integrity comes from the release signing
  // baseline, not from a session.
  {
    controller: 'ReleasesController',
    transport: 'public',
    reason:
      'OTA release manifest discovery (GET /v1/releases/latest); intentionally unauthenticated, integrity protected by the release signing baseline',
  },
  // D-18 part 2: the POS is the only client of POST /identity/audit and it
  // pushes under a device-sync JWT (offline-PIN kiosk sessions have no cloud
  // user session). The push route moves to device transport; the read and
  // manual drawer-open routes stay human (OWNER/MANAGER backoffice surfaces).
  {
    controller: 'AuditController',
    transport: 'human',
    overrides: [
      {
        httpMethod: 'POST',
        handlerPath: '/',
        transport: 'device',
        reason:
          'audit stream push from the POS background sync pass under a device-sync JWT; per-log user_id preserves human attribution (D-18)',
      },
      {
        httpMethod: 'GET',
        handlerPath: 'stream-head',
        transport: 'device',
        reason:
          'forensic audit stream head query for POS terminal continuity and re-anchoring behind SyncTransportGuard (Issue #936)',
      },
    ],
  },
  // OHAC recovery tokens (design §9): issuance/revocation by an active
  // OWNER/MANAGER human session; the device-side redeem route inherits the
  // InboundSyncController device classification.
  {
    controller: 'HumanAuthorizationRecoveryTokenController',
    transport: 'human',
  },
  { controller: 'UsersController', transport: 'human' },
  { controller: 'CapabilityController', transport: 'human' },
  { controller: 'OnboardingCatalogController', transport: 'human' },
  { controller: 'IndustryTemplateController', transport: 'human' },
  // Owner-dashboard menu import from Excel: base64 workbook posted from a
  // human session; same transport class as the other onboarding surfaces.
  { controller: 'MenuImportController', transport: 'human' },
  { controller: 'OnboardingSessionController', transport: 'human' },
  { controller: 'TerminalPrimingController', transport: 'human' },
  { controller: 'FiscalSetupController', transport: 'human' },
  { controller: 'VatExonerationCampaignController', transport: 'human' },
  {
    controller: 'SupervisionPolicyController',
    transport: 'human',
    reason:
      'the tenant supervision policy is edited by a person in the backoffice; no device transport',
  },
  // Company identity parity P3/P4: the dashboard logo read/upload is a human
  // surface (OWNER/MANAGER session); it was served but never declared when
  // slice 1 landed, which left the registry red on HEAD.
  { controller: 'CompanyLogoController', transport: 'human' },
  // P4 (identidad-empresa-paridad.md, L4): the terminal fetches the logo
  // ORIGINAL bytes to derive its raster on explicit human adoption. The
  // dashboard route is human transport, useless to an offline-PIN terminal,
  // so the read rides the device channel behind SyncTransportGuard with the
  // `sync:pull` scope — same class as InboundSyncController.
  { controller: 'CompanyLogoDeviceController', transport: 'device' },
  { controller: 'ActivationController', transport: 'human' },
  {
    controller: 'DeviceLinkingController',
    transport: 'human',
    overrides: [
      {
        httpMethod: 'POST',
        handlerPath: 'link',
        transport: 'public',
        reason:
          'pre-auth device linking claim (issue #556 stage 3): exchanges a single-use, bcrypt-verified linking code + deviceId for the tenant binding before any login exists; authority is the code material itself (mirrors DeviceSyncTokenController), per-IP rate limited',
      },
    ],
  },
  { controller: 'OnboardingTelemetryController', transport: 'human' },
  { controller: 'OnboardingRolloutController', transport: 'human' },
  { controller: 'ImportStagingController', transport: 'human' },
  {
    controller: 'SyncBatchController',
    transport: 'device',
  },
  {
    controller: 'InboundSyncController',
    transport: 'device',
  },
  // Backlog #68 slice S1b: POS-pushed card/voucher reconciliations after the
  // sale synced (re-pushing the sale is a dead end: same idempotency key →
  // DUPLICATE_REPLAY). Dedicated device surface mirroring
  // `CashShiftSyncController`; DGI-neutral (no fiscal fields touched).
  {
    controller: 'PaymentReconciliationSyncController',
    transport: 'device',
  },
  // #492: OHAC-verified forensic alert lifecycle sync (POS -> backend).
  {
    controller: 'ForensicAlertLifecycleSyncController',
    transport: 'device',
  },
  { controller: 'ReportsController', transport: 'human' },
  // Dashboard V2 Batch 3: sync freshness read (GET /operations/sync/freshness);
  // same human session-JWT transport class as ReportsController.
  { controller: 'SyncHealthController', transport: 'human' },
  // Dashboard V2 Batch 6a: audit/security executive summary read
  // (GET /operations/audit/summary); same human session-JWT transport
  // class as the other dashboard-consumed read endpoints.
  { controller: 'AuditSummaryController', transport: 'human' },
  // Dashboard V2 Batch 6a: card reconciliation summary read
  // (GET /sales/reports/card-reconciliation-summary, spec §15 route);
  // same human session-JWT transport class as ReportsController.
  { controller: 'CardReconciliationSummaryController', transport: 'human' },
  // Reconciliation drill-down list (GET /sales/reports/reconciliations):
  // dashboard-consumed paginated read, same human session-JWT transport class
  // as the card-reconciliation summary it drills down from.
  { controller: 'ReconciliationListController', transport: 'human' },
  { controller: 'CashShiftController', transport: 'human' },
  // Batch 5 slice 5c (finding H3): POS-pushed cash shift sessions and cash
  // movements. Dedicated device surface (`CashShiftSyncController`) so the
  // human cash-shift controller keeps its human-only transport class.
  { controller: 'CashShiftSyncController', transport: 'device' },
  {
    controller: 'InvoicesController',
    transport: 'device',
  },
  {
    controller: 'AdminInvoicesController',
    transport: 'human',
    reason:
      'Backoffice credit-note issuance and origin-invoice picker (D-14/#553): authenticated by a human JWT principal under ISSUE_CREDIT_NOTE, deliberately NOT the device transport that DSI-6 keeps fail-closed',
  },
  { controller: 'FulfillmentTopologyController', transport: 'human' },
  { controller: 'FulfillmentRetentionController', transport: 'human' },
  { controller: 'FulfillmentRolloutController', transport: 'human' },
  { controller: 'PromotionsController', transport: 'human' },
  // Issue #924: motor de vales — misma pila de guards/capability que promotions
  // (AuthGuard, RolesGuard, CapabilitiesGuard + TenantInterceptor).
  { controller: 'VouchersController', transport: 'human' },
  { controller: 'CatalogController', transport: 'human' },
  // T1.2: modifier groups/options/attachments are owner-dashboard CRUD.
  { controller: 'ModifiersController', transport: 'human' },
  { controller: 'LoyaltyController', transport: 'human' },
  // Batch 5 slice 5b (finding H2): POS-pushed loyalty point transactions.
  // Dedicated device surface (`LoyaltySyncController`) so the human loyalty
  // controller keeps its human-only transport classification.
  { controller: 'LoyaltySyncController', transport: 'device' },
  { controller: 'CustomersController', transport: 'human' },
  // D-1 (backlog #98 / FU-4): POS-pushed customers created on the terminal
  // via quick creation. Dedicated device surface (`CustomerSyncController`).
  { controller: 'CustomerSyncController', transport: 'device' },
  {
    controller: 'InventoryMovementController',
    transport: 'human',
    overrides: [
      {
        httpMethod: 'POST',
        handlerPath: 'movements/sync',
        transport: 'device',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'shrinkage',
        transport: 'device',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'purchases',
        transport: 'device',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'recipes/versions',
        transport: 'device',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'production-orders/close',
        transport: 'device',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'count-sessions',
        transport: 'device',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'suppliers/sync',
        transport: 'device',
      },
    ],
  },
  { controller: 'WarehouseController', transport: 'human' },
  {
    controller: 'RegularizationController',
    transport: 'human',
    overrides: [
      {
        // ST-06: the regularization sync write is transmitted by the POS
        // background sync pass behind SyncTransportGuard; pending/approve
        // stay human-transported.
        httpMethod: 'POST',
        handlerPath: 'sync',
        transport: 'device',
      },
    ],
  },
  { controller: 'RemediationController', transport: 'human' },
  { controller: 'InventoryReportsController', transport: 'human' },
  // FD-01: the divergence ledger and the parity diagnostic. Human session
  // (the owner reads what did not add up); no device transport.
  { controller: 'InventoryDivergenceController', transport: 'human' },
  { controller: 'ProductController', transport: 'human' },
  { controller: 'RecipeController', transport: 'human' },
  { controller: 'InsumoController', transport: 'human' },
  // The platform units-of-measure catalog (protocol data with the physical
  // anchor factors). Read by the owner dashboard's insumo form under a human
  // session; it is not a device transport.
  { controller: 'UomCatalogController', transport: 'human' },
  // POS Install Kit (issue #958): the QR / App Link entry point is scanned by
  // a phone camera before any credential exists; the single-use install token
  // material in the URL is the authority (mirrors DeviceLinkingController),
  // and `GET /.well-known/assetlinks.json` is the Android App Links statement.
  {
    controller: 'InstallKitController',
    transport: 'public',
    reason:
      'QR/App Link install page (GET /i/:token) and Android Digital Asset Links statement; no credential exists yet, authority is the single-use install token in the URL, per-IP rate limited',
  },
  // Install Kit token management (issue #958): owner-dashboard CRUD under a
  // human session JWT with ONBOARDING_ACTIVATION_MANAGE.
  { controller: 'InstallTokensController', transport: 'human' },
  // Issue #566: terminal reactivation pre-auth seams (device-lookup and the
  // challenge status/complete/confirm round-trip) run before any credential
  // exists: they are hardened by hardware-fingerprint binding, dual-key rate
  // limiting, and a mandatory human approval (dashboard or one-time recovery
  // code) consumed inside the flow. The dashboard-facing challenge and
  // reactivation seams stay human-authenticated.
  {
    controller: 'TerminalReactivationController',
    transport: 'public',
    reason:
      'pre-auth reactivation challenge seams (device-lookup, status, complete, confirm): authority is the hardware fingerprint + challenge material, rate limited, and completion requires a mandatory human approval step recorded in the flow',
    overrides: [
      {
        httpMethod: 'GET',
        handlerPath: 'reactivation-challenges',
        transport: 'human',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'reactivation-challenges/:id/approve',
        transport: 'human',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'reactivation-challenges/:id/cancel',
        transport: 'human',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'terminals/:terminalId/reactivate',
        transport: 'human',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'terminals/:terminalId/recovery-code',
        transport: 'human',
      },
    ],
  },
  // Issue #1009 (Slice 1): Control-plane operator authentication endpoints.
  {
    controller: 'PlatformAuthController',
    transport: 'platform',
    overrides: [
      {
        httpMethod: 'POST',
        handlerPath: 'login',
        transport: 'public',
        reason:
          'Pre-auth control-plane credential exchange; rate-limited by ThrottlerGuard',
      },
      {
        httpMethod: 'POST',
        handlerPath: 'refresh',
        transport: 'public',
        reason:
          'Pre-auth control-plane refresh token exchange; rate-limited by ThrottlerGuard',
      },
    ],
  },
  // Issue #1009 (Slice 2): Control-plane tenant, subscription, override, and audit endpoints.
  {
    controller: 'PlatformTenantsController',
    transport: 'platform',
  },
];
