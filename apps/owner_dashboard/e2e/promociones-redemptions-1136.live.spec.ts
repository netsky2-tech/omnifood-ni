import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  resolveLiveApiBase,
  resolveLiveWebBase,
} from "../src/lib/live-api-base";

/**
 * LIVE end-to-end for the per-period usage caps, the auditable renewal and
 * the usage report (issue #1136): the owner configures «Por mes» + a cap of
 * uses in the form, sees real canjes (written by the REAL sync apply path)
 * in the list and the report, renews the cap from the UI, and the renewal
 * lands in the rig database's `audit_logs`.
 *
 * Unlike the mocked specs in this directory, this one does NOT intercept the
 * API: it drives a real browser against a real backend (port 3100) and a
 * real PostgreSQL rig database (`omnifood_rig_1136`).
 *
 * Opt-in (same contract as e2e/promociones-max-uses-947.live.spec.ts):
 *
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://pilot-cafe---pruebas.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3100 \
 *   NHILOS_LIVE_EMAIL=sofia@omnifood.ni \
 *   NHILOS_LIVE_PASSWORD=password123 \
 *   NHILOS_LIVE_DEVICE_JWT_SECRET=<rig JWT_SECRET> \
 *   npx playwright test -c playwright.live.config.ts \
 *     e2e/promociones-redemptions-1136.live.spec.ts
 *
 * Facts a reader should know before trusting these assertions:
 *
 * - The HOSTNAME carries the tenant (src/lib/auth.ts reads the first label),
 *   so the slug is READ FROM THE HOST the browser visits; the API login and
 *   the browser can never disagree about the tenant.
 *
 * - The canjes are REAL: this suite pushes two sales through the REAL
 *   `/v1/sync/batch` transport (SyncTransportGuard) with a DEVICE-SYNC JWT
 *   minted against the rig's provisioned `device_sync_credentials` row
 *   (`DEVICE_CREDENTIAL_ID`, bound by its activation attempt to the
 *   canonical terminal `RIG-DEVICE-1136`). The apply path
 *   (`recordPromotionRedemptions`) inserts the `promotion_redemptions` rows
 *   and bumps `used_count` — the exact production path the POS uses.
 *
 * - The audit assertion reads the rig database DIRECTLY with `psql`
 *   (`NHILOS_LIVE_RIG_PG`): the renewal endpoint writes
 *   `PROMOTION_CAP_WINDOW_RENEWED` into `audit_logs` in the SAME
 *   transaction as the counter reset, and there is no dashboard read model
 *   for the audit trail — the database row IS the evidence.
 *
 * - The login endpoint is throttled (5 per minute per IP AND per account), so
 *   the API assertions share ONE token minted in beforeAll and a 429 is
 *   waited out instead of being reported as a product failure. Every browser
 *   test performs its own `performLogin` because each Playwright test gets a
 *   fresh context.
 *
 * - Every fixture carries a run-scoped suffix so the suite is RE-RUNNABLE,
 *   and the last test cleans the fixtures up (ledger rows first — the
 *   redemptions book is append-only by FK — then the promotions).
 */

const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const API_BASE = resolveLiveApiBase();
const EMAIL = process.env.NHILOS_LIVE_EMAIL ?? "sofia@omnifood.ni";
const PASSWORD = process.env.NHILOS_LIVE_PASSWORD ?? "";

/** The tenant the browser talks to, derived from the host it visits. */
const TENANT_SLUG = new URL(BASE).hostname.split(".")[0] ?? "";

/**
 * The device-sync JWT of the rig's provisioned credential. The secret is the
 * SAME `JWT_SECRET` the rig backend was launched with (HS256, issuer
 * `omnifood-admin`, device audience `omnifood-device-sync`); it must never be
 * committed, so it travels ONLY through the environment.
 */
const DEVICE_JWT_SECRET = process.env.NHILOS_LIVE_DEVICE_JWT_SECRET ?? "";
/** Rig contract (documented, not secret): provisioned device-sync fixture. */
const DEVICE_CREDENTIAL_ID = "d1136000-0000-4000-8000-000000000002";
const DEVICE_ID = "RIG-DEVICE-1136";
/** Seeded product the synthetic sales carry (seed:test fixture id). */
const RIG_PRODUCT_ID = "f1000000-0000-4000-8000-000000000001";

/** psql DSN of the rig database for the direct audit assertion. */
const RIG_PG_DSN =
  process.env.NHILOS_LIVE_RIG_PG ??
  "postgresql://postgres:postgres@127.0.0.1:5432/omnifood_rig_1136";

/** The login endpoint is throttled at 5 attempts per IP AND per account per 60s. */
const THROTTLE_TTL_MS = 60_000;

test.describe.configure({ mode: "serial" });

test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

const RUN_ID = Date.now().toString(36);

type ApiRequest = import("@playwright/test").APIRequestContext;
type Page = import("@playwright/test").Page;

async function loginWithRetry(request: ApiRequest): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await request.post(`${API_BASE}/identity/login`, {
      data: { email: EMAIL, pass: PASSWORD, tenantSlug: TENANT_SLUG },
    });
    if (res.status() === 201) {
      const body = await res.json();
      expect(body.access_token).toBeTruthy();
      return body.access_token;
    }
    if (res.status() === 429) {
      await new Promise((resolve) => setTimeout(resolve, THROTTLE_TTL_MS + 1000));
      continue;
    }
    const body = await res.json().catch(() => null);
    throw new Error(`Login failed with ${res.status()}: ${JSON.stringify(body)}`);
  }
  throw new Error("Login kept getting throttled after 4 attempts");
}

async function getPromotions(request: ApiRequest, token: string) {
  const res = await request.get(`${API_BASE}/promotions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status()).toBe(200);
  return await res.json();
}

async function getUsage(
  request: ApiRequest,
  token: string,
  promotionId: string,
) {
  const res = await request.get(`${API_BASE}/promotions/${promotionId}/usage`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status()).toBe(200);
  return await res.json();
}

async function createPromotion(
  request: ApiRequest,
  token: string,
  body: Record<string, unknown>,
) {
  const res = await request.post(`${API_BASE}/promotions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  });
  expect([200, 201]).toContain(res.status());
  return await res.json();
}

async function performLogin(page: Page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto(`${BASE}/login`);
    await page.getByPlaceholder("admin@negocio.com").fill(EMAIL);
    await page.getByPlaceholder("••••••••").fill(PASSWORD);
    await page.getByRole("button", { name: /ingresar|iniciar sesi/i }).click();
    try {
      await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
      return;
    } catch {
      await page.waitForTimeout(THROTTLE_TTL_MS + 2000);
    }
  }
  throw new Error("UI login did not complete after 3 attempts");
}

async function openNewPromotionForm(page: Page) {
  await page.getByRole("button", { name: "Nueva Promoción" }).click();
  await expect(page.locator("#name")).toBeVisible();
}

/**
 * Fills the percentage-discount fields (no customer/convenio needed) and the
 * usage-cap window. The caller fills name/max_uses so each test controls the
 * variable under test.
 */
async function fillPercentageCap(page: Page, discountValue = 10) {
  await page.locator('button[aria-label="Tipo de Promoción"]').click();
  await page
    .getByRole("option", { name: "Descuento Porcentaje" })
    .first()
    .click();
  await page.locator("#discount_value").fill(String(discountValue));
}

/** Selects the usage-cap window in the open form («Por día» / «Por mes»). */
async function selectCapWindow(page: Page, label: string) {
  await page.locator('button[aria-label="Ventana del Cupo"]').click();
  await page.getByRole("option", { name: label }).click();
}

/** The promotion row carrying the given name (scoped to the row). */
function promotionRow(page: Page, name: string) {
  return page.locator("tr", { hasText: name });
}

/**
 * Mints a device-sync access token the same way the identity module does:
 * HS256 with the rig's JWT_SECRET, the strict claims contract of
 * `isDeviceSyncAccessTokenPayload` (device_sync_access token type,
 * device_sync principal, allowlisted scopes, credential_version, jti).
 */
function mintDeviceToken(tenantId: string): string {
  if (!DEVICE_JWT_SECRET) {
    throw new Error(
      "NHILOS_LIVE_DEVICE_JWT_SECRET is required: set it to the rig backend's JWT_SECRET",
    );
  }
  const b64u = (input: string | Buffer) =>
    Buffer.from(input).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    sub: DEVICE_CREDENTIAL_ID,
    principal_type: "device_sync",
    token_type: "device_sync_access",
    tenant_id: tenantId,
    device_id: DEVICE_ID,
    scopes: ["sync:push"],
    credential_version: 1,
    jti: `rig-1136-${RUN_ID}-${now}`,
    iss: "omnifood-admin",
    aud: "omnifood-device-sync",
    iat: now,
    exp: now + 900,
  };
  const signingInput = `${b64u(JSON.stringify(header))}.${b64u(
    JSON.stringify(payload),
  )}`;
  const signature = createHmac("sha256", DEVICE_JWT_SECRET)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

interface SaleSyncOptions {
  deviceId: string;
  invoiceNumber: string;
  sourceSequence: number;
  appliedPromotionIds: string[];
}

/** Builds ONE real sale record the apply path accepts (reports e2e shape). */
function buildSaleRecord(options: SaleSyncOptions): Record<string, unknown> {
  const now = new Date().toISOString();
  const invoiceId = randomUUID();
  return {
    idempotencyKey: `sale:${options.deviceId}:${invoiceId}`,
    sourceDeviceId: options.deviceId,
    sourceSequence: options.sourceSequence,
    flowType: "inventory",
    documentType: "SALE",
    aggregateId: invoiceId,
    aggregateType: "invoice",
    eventId: randomUUID(),
    invoice: {
      id: invoiceId,
      number: options.invoiceNumber,
      createdAt: now,
      userId: OWNER_USER_ID,
      subtotal: 60.0,
      totalTax: 9.0,
      total: 69.0,
      isCanceled: false,
      paymentStatus: "paid",
      type: "regular",
      payments: [
        {
          id: randomUUID(),
          method: "cash",
          amount: 69.0,
          currency: "NIO",
          exchangeRate: 1.0,
        },
      ],
      items: [
        {
          id: randomUUID(),
          productId: RIG_PRODUCT_ID,
          productName: "Café Americano",
          quantity: 1,
          unitPrice: 60.0,
          originalTaxRate: 15.0,
          appliedTaxRate: 15.0,
          taxAmount: 9.0,
          discount: 0.0,
          total: 69.0,
        },
      ],
      ...(options.appliedPromotionIds.length
        ? { appliedPromotionIds: options.appliedPromotionIds }
        : {}),
    },
  };
}

async function syncSale(
  request: ApiRequest,
  options: SaleSyncOptions,
): Promise<number> {
  const res = await request.post(`${API_BASE}/v1/sync/batch`, {
    headers: { Authorization: `Bearer ${deviceToken}` },
    data: { records: [buildSaleRecord(options)] },
  });
  return res.status();
}

/** Queries the rig database directly (psql must be on PATH). */
function rigQuery(sql: string): string {
  return execFileSync("psql", [RIG_PG_DSN, "-tAc", sql], {
    encoding: "utf8",
  }).trim();
}

/**
 * The sync replay filter keys receipts on (device, flow, source_sequence),
 * so a re-run must CONTINUE the device's sequence, never restart it
 * (restarting is an `IDEMPOTENCY_MISMATCH: CRITICAL_SEQUENCE_PAYLOAD_MISMATCH`).
 * The device's true last sequence lives in the rig database.
 */
function nextDeviceSequence(): number {
  const last = rigQuery(
    `SELECT coalesce(max(source_sequence::bigint), 0)
       FROM inventory_sync_receipts
      WHERE source_device_id = '${DEVICE_ID}';`,
  );
  return Number(last) + 1;
}

/** The current YYYY-MM in the fiscal timezone (America/Managua). */
function currentManaguaMonthKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Managua",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

let token: string;
let deviceToken: string;
let OWNER_USER_ID = "";

test.describe("NHILOS — Promociones canjes y cupos por período (E2E real: backend + dashboard)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(180_000);
    token = await loginWithRetry(request);

    // The tenant id and the actor user id come from the OWNER's JWT claims —
    // the same values the backend puts in the audit row.
    const claimsPart = token.split(".")[1] ?? "";
    const claims = JSON.parse(
      Buffer.from(claimsPart, "base64").toString("utf8"),
    ) as { sub?: string; tenant_id?: string };
    OWNER_USER_ID = claims.sub ?? "";
    deviceToken = mintDeviceToken(claims.tenant_id ?? "");
    expect(OWNER_USER_ID).toBeTruthy();
  });

  test("E2E-1136-01: el formulario crea la promoción con cupo 50 y ventana «Por mes» y el backend lo persiste", async ({
    request,
    page,
  }) => {
    const name = `Convenio Cupo Mes ${RUN_ID}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await expect(
      page.getByRole("heading", { name: "Promociones", exact: true }),
    ).toBeVisible();
    await openNewPromotionForm(page);

    await page.locator("#name").fill(name);
    await fillPercentageCap(page);
    await page.locator("#max_uses").fill("50");
    await selectCapWindow(page, "Por mes");

    await page.getByRole("button", { name: "Crear" }).click();
    await expect(page.getByText("Promoción creada", { exact: true })).toBeVisible();

    // The real proof: the backend stored BOTH the cap and the window.
    const promotions = await getPromotions(request, token);
    const created = promotions.find((p: any) => p.name === name);
    expect(created).toBeDefined();
    expect(Number(created.max_uses)).toBe(50);
    expect(created.max_uses_period).toBe("month");
    expect(created.used_count).toBe(0);

    // The list already answers the consumption question (§12.1).
    const row = promotionRow(page, name);
    await expect(row).toBeVisible();
    await expect(row).toContainText("0 / 50 este mes");
  });

  test("E2E-1136-02: tras recargar (re-login), el cupo y la ventana persisten en la edición", async ({
    page,
  }) => {
    const name = `Convenio Cupo Mes ${RUN_ID}`;

    // Fresh browser context: log in again before opening the persisted form.
    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    const row = promotionRow(page, name);
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: "Editar promoción" }).click();
    await expect(page.locator("#max_uses")).toHaveValue("50");
    await expect(
      page.locator('button[aria-label="Ventana del Cupo"]'),
    ).toContainText("Por mes");
    await page.getByRole("button", { name: "Cancelar" }).click();
  });

  test("E2E-1136-03: canjes REALES por sync aparecen en la lista y en el reporte (consumo, buckets, facturas)", async ({
    request,
    page,
  }) => {
    test.skip(!DEVICE_JWT_SECRET, "NHILOS_LIVE_DEVICE_JWT_SECRET required for the real sync path");
    const tenantId = (
      JSON.parse(
        Buffer.from(token.split(".")[1] ?? "", "base64").toString("utf8"),
      ) as { tenant_id?: string }
    ).tenant_id ?? "";
    const name = `Cupo Con Canjes ${RUN_ID}`;
    const promo = await createPromotion(request, token, {
      name,
      type: "percentageDiscount",
      discount_value: 10,
      max_uses: 10,
      max_uses_period: "month",
    });
    expect(promo.id).toBeTruthy();

    // TWO REAL canjes through the production sync transport: the apply path
    // records one promotion_redemptions row per invoice and bumps the cap.
    // The sequence CONTINUES the device's ledger (replay filter contract).
    const seq1 = await syncSale(request, {
      deviceId: DEVICE_ID,
      invoiceNumber: `RIG-${RUN_ID}-000001`,
      sourceSequence: nextDeviceSequence(),
      appliedPromotionIds: [promo.id],
    });
    const seq2 = await syncSale(request, {
      deviceId: DEVICE_ID,
      invoiceNumber: `RIG-${RUN_ID}-000002`,
      sourceSequence: nextDeviceSequence(),
      appliedPromotionIds: [promo.id],
    });
    expect([200, 201]).toContain(seq1);
    expect([200, 201]).toContain(seq2);

    // The REAL proof at the data layer: two ledger rows and the counter at 2.
    expect(
      Number(
        rigQuery(
          `SELECT count(*) FROM promotion_redemptions WHERE promotion_id = '${promo.id}';`,
        ),
      ),
    ).toBe(2);

    const monthKey = currentManaguaMonthKey();
    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    const row = promotionRow(page, name);
    await expect(row).toBeVisible();
    await expect(row).toContainText("2 / 10 este mes");

    // The report: consumo vs cupo, ventana vigente, buckets y ventas reales.
    await row.getByRole("button", { name: "Ver reporte de canjes" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByTestId("usage-consumption"),
    ).toContainText("2 / 10 este mes");
    await expect(dialog.getByTestId("usage-remaining")).toHaveText(
      "Quedan 8 canjes",
    );
    await expect(dialog.getByText("Total histórico de canjes: 2")).toBeVisible();
    await expect(
      dialog.getByRole("cell", { name: monthKey, exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("cell", { name: `RIG-${RUN_ID}-000001` }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("cell", { name: `RIG-${RUN_ID}-000002` }),
    ).toBeVisible();
    // Both sales record the same terminal: assert the column, not the row.
    await expect(
      dialog.getByRole("cell", { name: DEVICE_ID }).first(),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Cerrar" }).click();
    await expect(dialog).toBeHidden();
  });

  test("E2E-1136-04: el reporte de una promoción sin canjes muestra los estados vacíos", async ({
    page,
  }) => {
    const name = `Convenio Cupo Mes ${RUN_ID}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    const row = promotionRow(page, name);
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: "Ver reporte de canjes" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByTestId("usage-consumption"),
    ).toContainText("0 / 50 este mes");
    await expect(dialog.getByTestId("usage-buckets-empty")).toBeVisible();
    await expect(dialog.getByTestId("usage-redemptions-empty")).toBeVisible();
    await dialog.getByRole("button", { name: "Cerrar" }).click();
    await expect(dialog).toBeHidden();
  });

  test("E2E-1136-05: renovar desde la UI deja el consumo en 0 y habilita el cupo otra vez", async ({
    request,
    page,
  }) => {
    const name = `Cupo Con Canjes ${RUN_ID}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    const row = promotionRow(page, name);
    await expect(row).toBeVisible();
    await expect(row).toContainText("2 / 10 este mes");

    // The auditable renewal ALWAYS asks for explicit confirmation.
    await row.getByRole("button", { name: "Renovar cupo" }).click();
    const confirmDialog = page.getByRole("dialog");
    await expect(
      confirmDialog.getByText("Renovar cupo de usos"),
    ).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Renovar cupo" }).click();

    // Feedback + refreshed list: the counter is 0 and the cap is open again.
    await expect(page.getByText("Cupo renovado", { exact: true })).toBeVisible();
    await expect(row).toContainText("0 / 10 este mes");

    // The REAL backend: used_count reset, window moved, remaining restored.
    const usage = await getUsage(request, token, (
      (await getPromotions(request, token)).find(
        (p: any) => p.name === name,
      ) as { id: string }
    ).id);
    expect(usage.consumption.used_count).toBe(0);
    expect(usage.consumption.current_window_redemptions).toBe(0);
    expect(usage.consumption.remaining).toBe(10);
    expect(usage.window).not.toBeNull();
    expect(usage.window.period).toBe("month");
    // The ledger is append-only (D6): history stays, total stays.
    expect(usage.total_redemptions).toBe(2);
  });

  test("E2E-1136-06: la renovación quedó AUDITADA — fila PROMOTION_CAP_WINDOW_RENEWED del actor en audit_logs", async ({
    request,
  }) => {
    const name = `Cupo Con Canjes ${RUN_ID}`;
    const promotions = await getPromotions(request, token);
    const promo = promotions.find((p: any) => p.name === name);
    expect(promo).toBeDefined();

    const rows = rigQuery(
      `SELECT count(*) FROM audit_logs a
        JOIN users u ON u.id = a.user_id
       WHERE a.tenant_id = '${promo.tenant_id}'
         AND a.action = 'PROMOTION_CAP_WINDOW_RENEWED'
         AND a.device_id = 'BACKOFFICE'
         AND a.target_id = '${promo.id}'
         AND u.email = '${EMAIL}'
         AND a.timestamp > now() - interval '15 minutes';`,
    );
    expect(Number(rows)).toBeGreaterThanOrEqual(1);
  });

  test("E2E-1136-07: limpieza de los fixtures de esta corrida", async ({
    request,
  }) => {
    const promotions = await getPromotions(request, token);
    for (const promo of promotions) {
      if (typeof promo.name === "string" && promo.name.includes(RUN_ID)) {
        // The ledger is append-only by FK: rig maintenance removes the
        // redemption rows of THIS run first, then the promotions.
        rigQuery(
          `DELETE FROM promotion_redemptions WHERE promotion_id = '${promo.id}';`,
        );
        // The API delete is SOFT (is_active=false, DGI append-only spirit);
        // the rig purge then removes the fixture rows completely so the
        // database stays as clean as it was before this run.
        const res = await request.delete(`${API_BASE}/promotions/${promo.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect([200, 204]).toContain(res.status());
      }
    }
    rigQuery(
      `DELETE FROM promotions WHERE name LIKE '%${RUN_ID}%';`,
    );
    expect(
      rigQuery(
        `SELECT count(*) FROM promotions WHERE name LIKE '%${RUN_ID}%';`,
      ),
    ).toBe("0");
  });
});
