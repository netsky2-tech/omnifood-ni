import { expect, test } from "@playwright/test";
import {
  resolveLiveApiBase,
  resolveLiveWebBase,
} from "../src/lib/live-api-base";

/**
 * LIVE end-to-end for the cap of uses (issue #947): the owner configures
 * `max_uses` on a convenio from the dashboard — null (vacío) = ilimitado,
 * integer >= 1 otherwise — and the configured cap persists.
 *
 * Unlike the mocked specs in this directory, this one does NOT intercept the
 * API: it drives a real browser against a real backend and a real database.
 *
 * Opt-in (same contract as e2e/promociones-bearer-946.live.spec.ts):
 *
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://<tenant-slug>.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3100 \
 *   NHILOS_LIVE_EMAIL=admin@<tenant-slug>.nhilos.demo \
 *   NHILOS_LIVE_PASSWORD=<seeded password> \
 *   npx playwright test -c playwright.live.config.ts \
 *     e2e/promociones-max-uses-947.live.spec.ts
 *
 * Facts a reader should know before trusting these assertions:
 *
 * - The HOSTNAME carries the tenant (src/lib/auth.ts reads the first label),
 *   so the slug is READ FROM THE HOST the browser visits; the API login and
 *   the browser can never disagree about the tenant.
 *
 * - A convenio NEEDS its customer/empresa target (the form's governed
 *   selector refuses an empty one), so this suite first mints a real
 *   customer through the API and picks it in the selector by its human
 *   name — never a free-text uuid.
 *
 * - The login endpoint is throttled (5 per minute per IP AND per account), so
 *   the API assertions share ONE token minted in beforeAll and a 429 is
 *   waited out instead of being reported as a product failure.
 *
 * - Every fixture carries a run-scoped suffix so the suite is RE-RUNNABLE.
 */

const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const API_BASE = resolveLiveApiBase();
const EMAIL = process.env.NHILOS_LIVE_EMAIL ?? "sofia@omnifood.ni";
const PASSWORD = process.env.NHILOS_LIVE_PASSWORD ?? "";

/** The tenant the browser talks to, derived from the host it visits. */
const TENANT_SLUG = new URL(BASE).hostname.split(".")[0] ?? "";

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
 * Fills the convenio-specific fields of the open form: type, scope, the
 * governed customer selector (by human name, never free text) and the
 * discount value. The caller fills name/max_uses so each test controls the
 * variable under test.
 */
async function fillConvenioScope(
  page: Page,
  customerName: string,
  discountValue = 15,
) {
  await page.locator('button[aria-label="Tipo de Promoción"]').click();
  await page.getByRole("option", { name: "Convenio con Cliente" }).click();

  await page.locator('button[aria-label="Alcance del Descuento"]').click();
  await page.getByRole("option", { name: /Cliente \/ Empresa específica/ }).click();

  // §17.6: the customer target is a governed selector — pick the fixture
  // customer by its human label.
  await page.locator("#target-customer-search").fill(customerName);
  await page.getByRole("option", { name: new RegExp(customerName) }).first().click();

  await page.locator("#discount_value").fill(String(discountValue));
}

/** The promotion row carrying the given name (scoped to the row). */
function promotionRow(page: Page, name: string) {
  return page.locator("tr", { hasText: name });
}

test.describe("NHILOS — Promociones máximo de usos (E2E real: backend + dashboard)", () => {
  let token: string;
  let customerName: string;
  let customerId: string;

  test.beforeAll(async ({ request }) => {
    test.setTimeout(180_000);
    token = await loginWithRetry(request);

    // The convenio needs a real customer: mint a run-scoped EMPRESA fixture.
    customerName = `Corporación Cupo ${RUN_ID}`;
    const res = await request.post(`${API_BASE}/customers`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { name: customerName, customer_type: "EMPRESA" },
    });
    expect([200, 201]).toContain(res.status());
    const created = await res.json();
    customerId = created.id;
    expect(customerId).toBeTruthy();
  });

  test("E2E-947-01: flujo real en la UI — el formulario crea el convenio con su tope de usos y el backend lo persiste", async ({
    request,
    page,
  }) => {
    const name = `Convenio Cupo 50 ${RUN_ID}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await expect(
      page.getByRole("heading", { name: "Promociones", exact: true }),
    ).toBeVisible();
    await openNewPromotionForm(page);

    await page.locator("#name").fill(name);
    await fillConvenioScope(page, customerName);

    // The cap of uses: 50, the same figure the motivating issue names.
    await page.locator("#max_uses").fill("50");
    await page.getByRole("button", { name: "Crear" }).click();

    await expect(
      page.getByText("Promoción creada", { exact: true }),
    ).toBeVisible();

    // The real proof: the backend stored the cap, with the customer target.
    const promotions = await getPromotions(request, token);
    const created = promotions.find((p: any) => p.name === name);
    expect(created).toBeDefined();
    expect(Number(created.max_uses)).toBe(50);
    expect(created.restriction_type).toBe("customer");
    expect(created.target_customer_id).toBe(customerId);

    const row = promotionRow(page, name);
    await expect(row).toBeVisible();
  });

  test("E2E-947-02: tras recargar, el tope persiste y la UI lo muestra en la edición", async ({
    page,
  }) => {
    const name = `Convenio Cupo 50 ${RUN_ID}`;

    // Each Playwright test gets a fresh browser context: log in again before
    // reloading the persisted promotion.
    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    const row = promotionRow(page, name);
    await expect(row).toBeVisible();

    // The stored cap is displayed when editing the persisted promotion.
    await row.getByRole("button", { name: "Editar promoción" }).click();
    await expect(page.locator("#max_uses")).toHaveValue("50");
    await page.getByRole("button", { name: "Cancelar" }).click();
  });

  test("E2E-947-03: en la UI, un tope inválido (0) NO se envía — el formulario lo bloquea antes de llamar al backend", async ({
    request,
    page,
  }) => {
    const name = `Convenio tope cero ${RUN_ID}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await openNewPromotionForm(page);

    await page.locator("#name").fill(name);
    await fillConvenioScope(page, customerName);
    await page.locator("#max_uses").fill("0");
    await page.getByRole("button", { name: "Crear" }).click();

    await expect(
      page.getByText("El máximo de usos debe ser al menos 1", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Promoción creada", { exact: true }),
    ).toHaveCount(0);

    // Nothing reached the backend under that name.
    const promotions = await getPromotions(request, token);
    expect(promotions.some((p: any) => p.name === name)).toBe(false);
  });

  test("E2E-947-04: limpiar los convenios y el cliente creados en esta corrida", async ({
    request,
  }) => {
    const promotions = await getPromotions(request, token);
    for (const promo of promotions) {
      if (typeof promo.name === "string" && promo.name.includes(RUN_ID)) {
        const res = await request.delete(`${API_BASE}/promotions/${promo.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect([200, 204]).toContain(res.status());
      }
    }
    const res = await request.delete(`${API_BASE}/customers/${customerId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect([200, 204]).toContain(res.status());
  });
});
