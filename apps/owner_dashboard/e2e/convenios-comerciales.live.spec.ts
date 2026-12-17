import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  resolveLiveApiBase,
  resolveLiveWebBase,
} from "../src/lib/live-api-base";

/**
 * LIVE end-to-end for the CONVENIO promotion type (a commercial agreement
 * bound to one customer/company).
 *
 * Unlike the mocked specs in this directory, this one does NOT intercept the
 * API: it drives a real browser against a real backend and a real database.
 * That is the only way to prove the thing the owner actually does — assign a
 * discount to a company and see it applied — really works end to end.
 *
 * It is opt-in because it needs a live stack and a seeded credential:
 *
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://soho-test-fixture.localhost:5173 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3000 \
 *   NHILOS_LIVE_EMAIL=sofia@omnifood.ni \
 *   NHILOS_LIVE_PASSWORD=... \
 *   npx playwright test e2e/convenios-comerciales.live.spec.ts --project="Desktop Chrome"
 *
 * Facts a reader should know before trusting these assertions:
 *
 * - The HOSTNAME carries the tenant. The dashboard resolves the tenant slug
 *   from the first label of window.location.hostname (src/lib/auth.ts), so a
 *   bare `localhost` renders "Accedé desde el subdominio de tu comercio"
 *   instead of the credentials form — there is no manual slug entry on a
 *   public page. The slug is therefore READ FROM THE HOST the browser visits,
 *   never hardcoded, so the API login and the browser can never disagree
 *   about which tenant they are talking to.
 *
 * - The login endpoint is throttled (5 per minute per IP AND per account).
 *   A suite that logs in once per test would trip its own rate limiter, so
 *   the API assertions share ONE token minted in beforeAll and a 429 is
 *   waited out instead of being reported as a product failure.
 *
 * - Every fixture is namespaced with a run-scoped suffix so the suite is
 *   RE-RUNNABLE: a leftover code from a previous run would make the "same
 *   code twice" scenario fail on its FIRST create, and a duplicated customer
 *   name would make the governed selector match two options at once.
 */

const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const API_BASE = resolveLiveApiBase();
const EMAIL = process.env.NHILOS_LIVE_EMAIL ?? "sofia@omnifood.ni";
const PASSWORD = process.env.NHILOS_LIVE_PASSWORD ?? "";

/** The tenant the browser talks to, derived from the host it visits. */
const TENANT_SLUG = new URL(BASE).hostname.split(".")[0] ?? "";

/** The login endpoint is throttled at 5 attempts per IP AND per account per
 * 60s window (auth-throttle.config.ts).
 */
const THROTTLE_TTL_MS = 60_000;

/**
 * Issue #949 (consumo por convenio) needs ONE real sale pushed through the
 * production `/v1/sync/batch` transport, the exact path the POS uses. That
 * requires a device-sync JWT minted against a provisioned
 * `device_sync_credentials` row of the live tenant (same contract as
 * e2e/promociones-redemptions-1136.live.spec.ts). The secret never travels in
 * code: it comes ONLY from the environment, and the #949 scenario SKIPS
 * without it (the rest of the suite keeps running).
 *
 *   NHILOS_LIVE_DEVICE_JWT_SECRET=<JWT_SECRET the live backend runs with>
 *   NHILOS_LIVE_DEVICE_CREDENTIAL_ID=<provisioned credential uuid>
 *   [NHILOS_LIVE_DEVICE_ID=<device bound to that credential, default RIG-DEVICE-949>]
 *   [NHILOS_LIVE_RIG_PG=<psql DSN to continue the device's sequence across runs>]
 */
const DEVICE_JWT_SECRET = process.env.NHILOS_LIVE_DEVICE_JWT_SECRET ?? "";
const DEVICE_CREDENTIAL_ID =
  process.env.NHILOS_LIVE_DEVICE_CREDENTIAL_ID ?? "";
const DEVICE_ID = process.env.NHILOS_LIVE_DEVICE_ID ?? "RIG-DEVICE-949";
const RIG_PG_DSN = process.env.NHILOS_LIVE_RIG_PG ?? "";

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
      // The throttle window is 60s; wait it out instead of failing.
      await new Promise((resolve) => setTimeout(resolve, THROTTLE_TTL_MS + 1000));
      continue;
    }
    const body = await res.json().catch(() => null);
    throw new Error(`Login failed with ${res.status()}: ${JSON.stringify(body)}`);
  }
  throw new Error("Login kept getting throttled after 4 attempts");
}

async function createCustomer(request: ApiRequest, token: string, name: string) {
  const res = await request.post(`${API_BASE}/customers`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      name,
      tax_id: "J0310000000001",
      phone: "50588888888",
      // Every space becomes a dot: the name is free text and a single
      // `replace(' ', '.')` would leave the second space in place, producing
      // an invalid address and a 400 from @IsEmail.
      email: `${name.trim().toLowerCase().replace(/\s+/g, ".")}@empresa.com.ni`,
    },
  });
  expect(res.status()).toBe(201);
  return await res.json();
}

async function createConvenioPromotion(
  request: ApiRequest,
  token: string,
  customerId: string,
  code: string,
  discountValue = 15,
) {
  return request.post(`${API_BASE}/promotions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      name: `Convenio ${code}`,
      type: "convenio",
      target_customer_id: customerId,
      code,
      restriction_type: "customer",
      discount_value: discountValue,
      min_order_amount: 0,
      priority: 10,
      is_stackable: true,
    },
  });
}

async function getPromotions(request: ApiRequest, token: string) {
  const res = await request.get(`${API_BASE}/promotions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status()).toBe(200);
  return await res.json();
}

/**
 * Login through the REAL form. A UI login can legitimately land on a 429 and
 * leave the operator on the login page: that is a rate-limit condition, not
 * a product failure, so the window is waited out and the attempt retried.
 */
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
 * The convenio row that carries the given code. Assertions are scoped to the
 * ROW: the code appears both in the cell's composed text and in the span
 * that holds it, so a bare getByText(code) matches twice and trips
 * Playwright's strict mode.
 */
function convenioRow(page: Page, code: string) {
  return page.locator("tr", { hasText: code });
}

/**
 * Mints a device-sync access token the same way the identity module does:
 * HS256 with the live backend's JWT_SECRET and the strict claims contract of
 * `isDeviceSyncAccessTokenPayload` (device_sync_access token type,
 * device_sync principal, allowlisted scopes, credential_version, jti).
 */
function mintDeviceToken(tenantId: string): string {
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
    jti: `convenios-949-${RUN_ID}-${now}`,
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

/**
 * The sync replay filter keys receipts on (device, flow, source_sequence),
 * so a re-run must CONTINUE the device's ledger. When a psql DSN is
 * provided the true last sequence is read from the database; a fresh device
 * starts at 1.
 */
function nextDeviceSequence(): number {
  if (!RIG_PG_DSN) return 1;
  const last = execFileSync(
    "psql",
    [
      RIG_PG_DSN,
      "-tAc",
      `SELECT coalesce(max(source_sequence::bigint), 0) FROM inventory_sync_receipts WHERE source_device_id = '${DEVICE_ID}';`,
    ],
    { encoding: "utf8" },
  ).trim();
  return Number(last) + 1;
}

interface ConvenioSaleOptions {
  ownerId: string;
  customerId: string;
  promotionId: string;
  productId: string;
  invoiceNumber: string;
}

/**
 * A real product of the tenant: the apply path rejects a sale whose item
 * references a product the tenant does not own (BUSINESS_RULE_VALIDATION).
 */
async function getFirstProductId(
  request: ApiRequest,
  token: string,
): Promise<string> {
  const res = await request.get(`${API_BASE}/products?page=1&pageSize=1`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as
    | { data?: Array<{ id?: string }> }
    | Array<{ id?: string }>;
  const id = Array.isArray(body) ? body[0]?.id : body.data?.[0]?.id;
  expect(id).toBeTruthy();
  return id as string;
}

/**
 * ONE real sale the apply path accepts: the item carries the convenio
 * promotion's per-line attribution (D5 wire key `promotionId`, omitted when
 * null) and the promotion part of its discount (D-A2 `discountOrigin`), and
 * the invoice points at the convenio's target customer so the aggregation
 * can group by (promotion_id, customer_id).
 *
 * NOTE: `promotionId` on the item is the #949 backend contract (T1); on a
 * backend that predates it the whitelist rejects the payload — the scenario
 * is only meaningful once the backend work of this feature is in place.
 */
function buildConvenioSaleRecord(
  options: ConvenioSaleOptions,
): Record<string, unknown> {
  const now = new Date().toISOString();
  const invoiceId = randomUUID();
  const deviceId = DEVICE_ID;
  return {
    idempotencyKey: `sale:${deviceId}:${invoiceId}`,
    sourceDeviceId: deviceId,
    sourceSequence: nextDeviceSequence(),
    flowType: "inventory",
    documentType: "SALE",
    aggregateId: invoiceId,
    aggregateType: "invoice",
    eventId: randomUUID(),
    invoice: {
      id: invoiceId,
      number: options.invoiceNumber,
      createdAt: now,
      userId: options.ownerId,
      customerId: options.customerId,
      subtotal: 100.0,
      totalTax: 12.75,
      total: 97.75,
      isCanceled: false,
      paymentStatus: "paid",
      type: "regular",
      appliedPromotionIds: [options.promotionId],
      payments: [
        {
          id: randomUUID(),
          method: "cash",
          amount: 97.75,
          currency: "NIO",
          exchangeRate: 1.0,
        },
      ],
      items: [
        {
          id: randomUUID(),
          productId: options.productId,
          productName: "Almuerzo Convenio",
          quantity: 1,
          unitPrice: 100.0,
          originalTaxRate: 15.0,
          appliedTaxRate: 15.0,
          taxAmount: 12.75,
          discount: 15.0,
          discountOrigin: { promotion: 15.0 },
          promotionId: options.promotionId,
          total: 97.75,
        },
      ],
    },
  };
}

async function syncConvenioSale(
  request: ApiRequest,
  deviceToken: string,
  options: ConvenioSaleOptions,
): Promise<number> {
  const res = await request.post(`${API_BASE}/v1/sync/batch`, {
    headers: { Authorization: `Bearer ${deviceToken}` },
    data: { records: [buildConvenioSaleRecord(options)] },
  });
  return res.status();
}

test.describe("NHILOS — Convenios Comerciales (E2E real: backend + dashboard)", () => {
  let token: string;

  test.beforeAll(async ({ request }) => {
    // The hook's own budget must cover a throttled login waiting out the
    // 60s window: `test.setTimeout` inside the hook body is the hook-level
    // timeout (the second argument of beforeAll is not honoured by this
    // Playwright version).
    test.setTimeout(180_000);
    token = await loginWithRetry(request);
  });

  test("E2E-01: crear cliente empresa y convenio, aparece en listado", async ({
    request,
    page,
  }) => {
    const customerName = `Distribuidora Las Mercedes ${RUN_ID}`;
    const code = `CONV-LM-${RUN_ID}`;

    const customer = await createCustomer(request, token, customerName);
    expect(customer.id).toBeTruthy();
    expect(customer.name).toBe(customerName);

    const createRes = await createConvenioPromotion(
      request,
      token,
      customer.id,
      code,
    );
    expect(createRes.status()).toBe(201);

    const promotions = await getPromotions(request, token);
    const convenio = promotions.find((p: any) => p.code === code);
    expect(convenio).toBeDefined();
    expect(convenio.type).toBe("convenio");
    expect(convenio.target_customer_id).toBe(customer.id);
    expect(convenio.restriction_type).toBe("customer");

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await expect(
      page.getByRole("heading", { name: "Promociones", exact: true }),
    ).toBeVisible();

    const row = convenioRow(page, code);
    await expect(row).toBeVisible();
    await expect(row.getByText(code, { exact: true })).toBeVisible();
    await expect(row).toContainText(customerName);
  });

  test("E2E-03: flujo completo en UI — registrar cliente empresa en /customers, crear convenio, desactivar y reactivar", async ({
    page,
  }) => {
    const customerName = `Empresa E2E Live ${RUN_ID}`;
    const code = `CONV-LIVE-${RUN_ID}`;

    await performLogin(page);

    // 1. Navegar a /customers
    await page.goto(`${BASE}/customers`);
    await expect(page.getByRole("heading", { name: "Clientes", exact: true })).toBeVisible();

    // 2. Abrir diálogo de nuevo cliente
    await page.getByRole("button", { name: "+ Nuevo Cliente" }).click();
    await expect(page.getByRole("heading", { name: "Nuevo Cliente" })).toBeVisible();

    // 3. Completar formulario de cliente
    await page.locator("#customer-name").fill(customerName);
    await page.locator("#customer-type").selectOption("EMPRESA");
    await page.locator("#customer-tax-number").fill("J0310000000888");
    await page.locator("#customer-phone").fill("2222-8888");
    await page.locator("#customer-email").fill(`e2e.${RUN_ID}@empresa.com.ni`);
    await page.locator("#customer-address").fill("Managua, Carretera a Masaya");

    await page.getByRole("button", { name: "Registrar Cliente" }).click();
    await expect(page.getByText("Cliente registrado", { exact: true })).toBeVisible();

    // 4. Verificar que aparece en la tabla con tipo Empresa y Sin convenio
    const customerRow = page.locator("tr", { hasText: customerName });
    await expect(customerRow).toBeVisible();
    await expect(customerRow.getByText("Empresa", { exact: true })).toBeVisible();
    await expect(customerRow.getByText("Sin convenio")).toBeVisible();

    // 5. Clic en "Crear" convenio desde la fila del cliente en /customers
    await customerRow.getByRole("button", { name: "Crear" }).click();

    // Debe navegar a /promotions con el formulario pre-rellenado para este cliente
    await expect(page).toHaveURL(/\/promotions/);
    await expect(page.locator("#name")).toBeVisible();

    // Llenar código y descuento del convenio
    await page.locator("#code").fill(code);
    await page.locator("#discount_value").fill("20");

    await page.getByRole("button", { name: "Crear" }).click();
    await expect(page.getByText("Promoción creada", { exact: true })).toBeVisible();

    // 6. Regresar a /customers y verificar que el badge de convenio ahora está activo
    await page.goto(`${BASE}/customers`);
    await expect(page.getByRole("heading", { name: "Clientes", exact: true })).toBeVisible();

    const updatedCustomerRow = page.locator("tr", { hasText: customerName });
    await expect(updatedCustomerRow).toBeVisible();
    await expect(updatedCustomerRow.getByText(new RegExp(`${code}: 20%`, "i"))).toBeVisible();

    // 7. Desactivar cliente
    page.once("dialog", (dialog) => dialog.accept());
    await updatedCustomerRow.getByRole("button", { name: "Desactivar" }).click();
    await expect(page.getByText("Cliente desactivado", { exact: true })).toBeVisible();

    // 8. Filtrar por Inactivos y Reactivar
    await page.locator('button[aria-label="Estado"]').click();
    await page.getByRole("option", { name: "Inactivos" }).click();

    const inactiveRow = page.locator("tr", { hasText: customerName });
    await expect(inactiveRow).toBeVisible();
    await expect(inactiveRow.getByText("Inactivo")).toBeVisible();

    await inactiveRow.getByRole("button", { name: "Reactivar" }).click();
    await expect(page.getByText("Cliente reactivado", { exact: true })).toBeVisible();
  });

  test("E2E-02: crear convenio completo desde el formulario del dashboard", async ({
    request,
    page,
  }) => {
    const customerName = `Empresa UI Test ${RUN_ID}`;
    const code = `CONV-UITEST-${RUN_ID}`;

    const customer = await createCustomer(request, token, customerName);

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await openNewPromotionForm(page);

    // Selectors by id: a Radix Select exposes no resolvable <label for>,
    // and the id is the stable anchor.
    await page.locator("#name").fill(`Convenio UI Test ${RUN_ID}`);

    await page.locator('button[aria-label="Tipo de Promoción"]').click();
    await page.getByRole("option", { name: "Convenio con Cliente" }).click();

    await page.locator('button[aria-label="Alcance del Descuento"]').click();
    await page
      .getByRole("option", { name: "Cliente / Empresa específica" })
      .click();

    // Governed selector (NHILOS §17.6: a selector, never a free-text UUID).
    await page.locator("#target-customer-search").fill(customerName);
    await page.getByRole("option", { name: customerName }).click();

    await page.locator("#code").fill(code);
    await page.locator("#discount_value").fill("15");

    await page.getByRole("button", { name: "Crear" }).click();

    // exact: true — the toast renders the title twice (the title div and the
    // aria-live status wrapper), and a bare getByText trips strict mode.
    await expect(page.getByText("Promoción creada", { exact: true })).toBeVisible();

    // The real proof is not the toast: it is that the agreement survives,
    // read back from the backend.
    const promotions = await getPromotions(request, token);
    const convenio = promotions.find((p: any) => p.code === code);
    expect(convenio).toBeDefined();
    expect(convenio.target_customer_id).toBe(customer.id);
    expect(convenio.discount_value).toBe(15);

    const row = convenioRow(page, code);
    await expect(row).toBeVisible();
    await expect(row.getByText(code, { exact: true })).toBeVisible();
    await expect(row).toContainText(customerName);
  });

  test("E2E-06: código duplicado en mismo tenant → 400", async ({ request }) => {
    const code = `CONV-DUP-${RUN_ID}`;
    const customer = await createCustomer(
      request,
      token,
      `Empresa Duplicado 1 ${RUN_ID}`,
    );
    const customer2 = await createCustomer(
      request,
      token,
      `Empresa Duplicado 2 ${RUN_ID}`,
    );

    const first = await createConvenioPromotion(request, token, customer.id, code);
    expect(first.status()).toBe(201);

    const second = await createConvenioPromotion(request, token, customer2.id, code);
    expect(second.status()).toBe(400);
    const body = await second.json();
    expect(body.message).toContain("already used");
  });

  test("E2E-07: target_customer_id inexistente → 400", async ({ request }) => {
    const res = await request.post(`${API_BASE}/promotions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: "Convenio Cliente Fantasma",
        type: "convenio",
        target_customer_id: "00000000-0000-0000-0000-000000000000",
        code: `CONV-FANTOM-${RUN_ID}`,
        restriction_type: "customer",
        discount_value: 10,
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toContain("not an active customer");
  });

  test("E2E-08: convenio sin target_customer_id → 400", async ({ request }) => {
    const res = await request.post(`${API_BASE}/promotions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: "Convenio Sin Cliente",
        type: "convenio",
        code: `CONV-SINCLIENTE-${RUN_ID}`,
        restriction_type: "customer",
        discount_value: 10,
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toContain("requires a target_customer_id");
  });

  test("E2E-11: convenio con discount_value 0 → 400 (nunca descontaría)", async ({
    request,
  }) => {
    const customer = await createCustomer(
      request,
      token,
      `Empresa Valor Cero ${RUN_ID}`,
    );
    const res = await createConvenioPromotion(
      request,
      token,
      customer.id,
      `CONV-VALORCERO-${RUN_ID}`,
      0,
    );
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toContain("discount_value greater than 0");
  });

  test("E2E-09: NHILOS §17.6 — el formulario nunca acepta UUID de texto libre para el cliente", async ({
    page,
  }) => {
    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await openNewPromotionForm(page);

    await page.locator("#name").fill(`Test UUID Libre ${RUN_ID}`);
    await page.locator('button[aria-label="Tipo de Promoción"]').click();
    await page.getByRole("option", { name: "Convenio con Cliente" }).click();
    await page.locator('button[aria-label="Alcance del Descuento"]').click();
    await page
      .getByRole("option", { name: "Cliente / Empresa específica" })
      .click();

    // The customer field is a governed selector, NOT a free-text UUID input.
    // Typing a UUID yields no selectable option.
    await page
      .locator("#target-customer-search")
      .fill("00000000-0000-0000-0000-000000000000");

    await expect(page.getByTestId("entity-search-no-results")).toBeVisible({
      timeout: 10_000,
    });
  });

  test("E2E-949-01: venta real con convenio aparece en «Consumo por convenio» con monto > 0 y el orden por monto funciona", async ({
    request,
    page,
  }) => {
    test.skip(
      !DEVICE_JWT_SECRET || !DEVICE_CREDENTIAL_ID,
      "NHILOS_LIVE_DEVICE_JWT_SECRET + NHILOS_LIVE_DEVICE_CREDENTIAL_ID required for the real sync path",
    );
    test.setTimeout(120_000);

    const claims = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64").toString("utf8"),
    ) as { sub?: string; tenant_id?: string };
    const customerName = `Convenio Consumo 949 ${RUN_ID}`;
    const code = `CONV-949-${RUN_ID}`;
    const promotionName = `Convenio ${code}`;

    const customer = await createCustomer(request, token, customerName);
    const createRes = await createConvenioPromotion(
      request,
      token,
      customer.id,
      code,
    );
    expect(createRes.status()).toBe(201);
    const promotions = await getPromotions(request, token);
    const convenio = promotions.find((p: any) => p.code === code);
    expect(convenio).toBeDefined();

    // ONE REAL sale through the production sync transport: the item's
    // promotion portion (C$15 of a C$100 line) is attributed to the
    // promotion id, the invoice to the convenio's target customer.
    const status = await syncConvenioSale(request, mintDeviceToken(claims.tenant_id ?? ""), {
      ownerId: claims.sub ?? "",
      customerId: customer.id,
      promotionId: convenio.id,
      productId: await getFirstProductId(request, token),
      invoiceNumber: `RIG-949-${RUN_ID}-000001`,
    });
    expect([200, 201]).toContain(status);

    await performLogin(page);
    await page.goto(`${BASE}/customers?tab=metrics`);
    await expect(page.getByText("Consumo por convenio")).toBeVisible();

    // The company row of the convenio table: accumulated amount > 0 and
    // exactly 1 use. Scoped to this table so the company-ranking row (same
    // customer name) cannot satisfy the assertions.
    const table = page.getByRole("table", { name: "Consumo por convenio" });
    const row = table.locator("tr", { hasText: customerName });
    await expect(row).toBeVisible();
    await expect(row).toContainText(promotionName);
    await expect(row).toContainText(/C\$\s?15\.00/);
    await expect(row.locator("td").last()).toHaveText("1");

    // Default sort: Monto acumulado desc. One click toggles to ascending
    // and the aria-sort contract follows (§15).
    const montoHeader = table
      .getByRole("columnheader", { name: /monto acumulado/i })
      .first();
    await expect(montoHeader).toHaveAttribute("aria-sort", "descending");
    await table.getByRole("button", { name: /monto acumulado/i }).click();
    await expect(montoHeader).toHaveAttribute("aria-sort", "ascending");
    await table.getByRole("button", { name: /monto acumulado/i }).click();
    await expect(montoHeader).toHaveAttribute("aria-sort", "descending");
  });

  test("E2E-10: limpiar convenios de prueba creados en los tests", async ({
    request,
  }) => {
    const promotions = await getPromotions(request, token);
    for (const promo of promotions) {
      // Only this run's fixtures: the codes carry the run-scoped suffix.
      if (typeof promo.code === "string" && promo.code.includes(RUN_ID)) {
        const res = await request.delete(`${API_BASE}/promotions/${promo.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect([200, 204]).toContain(res.status());
      }
    }
  });
});
