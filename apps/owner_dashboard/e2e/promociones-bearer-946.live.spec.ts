import { expect, test } from "@playwright/test";
import {
  resolveLiveApiBase,
  resolveLiveWebBase,
} from "../src/lib/live-api-base";

/**
 * LIVE end-to-end for the BEARER promotion scope (issue #946): the `code` is
 * the carrier, so any customer can redeem it at the till with no customer
 * linked.
 *
 * Unlike the mocked specs in this directory, this one does NOT intercept the
 * API: it drives a real browser against a real backend and a real database.
 *
 * Opt-in (same contract as e2e/convenios-comerciales.live.spec.ts):
 *
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://<tenant-slug>.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3100 \
 *   NHILOS_LIVE_EMAIL=admin@<tenant-slug>.nhilos.demo \
 *   NHILOS_LIVE_PASSWORD=<seeded password> \
 *   npx playwright test -c playwright.live.config.ts \
 *     e2e/promociones-bearer-946.live.spec.ts
 *
 * Facts a reader should know before trusting these assertions:
 *
 * - The HOSTNAME carries the tenant (src/lib/auth.ts reads the first label),
 *   so the slug is READ FROM THE HOST the browser visits; the API login and
 *   the browser can never disagree about the tenant.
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

async function createBearerPromotion(
  request: ApiRequest,
  token: string,
  code: string,
  discountValue = 20,
) {
  return request.post(`${API_BASE}/promotions`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      name: `Campaña ${code}`,
      type: "percentageDiscount",
      code,
      restriction_type: "bearer",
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

/** The bearer row carrying the given code (scoped to the ROW: the cell and its span both hold it). */
function promotionRow(page: Page, code: string) {
  return page.locator("tr", { hasText: code });
}

test.describe("NHILOS — Promociones bearer, código portador (E2E real: backend + dashboard)", () => {
  let token: string;

  test.beforeAll(async ({ request }) => {
    test.setTimeout(180_000);
    token = await loginWithRetry(request);
  });

  test("E2E-946-01: crear campaña bearer por API — sin cliente vinculado y con el código como portador", async ({
    request,
  }) => {
    const code = `VERANO25-${RUN_ID}`;

    const res = await createBearerPromotion(request, token, code, 20);
    expect(res.status()).toBe(201);
    const created = await res.json();
    expect(created.restriction_type).toBe("bearer");
    expect(created.code).toBe(code);
    expect(created.target_customer_id).toBeNull();

    const promotions = await getPromotions(request, token);
    const found = promotions.find((p: any) => p.code === code);
    expect(found).toBeDefined();
    expect(found.restriction_type).toBe("bearer");
    expect(found.target_customer_id).toBeNull();
    expect(Number(found.discount_value)).toBe(20);
  });

  test("E2E-946-02: flujo real en la UI — el formulario crea la promoción bearer, oculta el cliente y la lista la muestra con su alcance", async ({
    request,
    page,
  }) => {
    const code = `VERANOU-${RUN_ID}`;
    const name = `Campaña ${code}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await expect(
      page.getByRole("heading", { name: "Promociones", exact: true }),
    ).toBeVisible();
    await openNewPromotionForm(page);

    await page.locator("#name").fill(name);
    await page.locator('button[aria-label="Tipo de Promoción"]').click();
    await page.getByRole("option", { name: "Descuento Porcentaje" }).click();

    await page.locator('button[aria-label="Alcance del Descuento"]').click();
    await page.getByRole("option", { name: /Código portador/ }).click();

    // Un código portador no tiene cliente: el selector gobernado no se renderiza.
    await expect(page.locator("#target-customer-search")).toHaveCount(0);

    await page.locator("#code").fill(code);
    await page.locator("#discount_value").fill("20");
    await page.getByRole("button", { name: "Crear" }).click();

    await expect(
      page.getByText("Promoción creada", { exact: true }),
    ).toBeVisible();

    // La prueba real: la promoción sobrevive y se lee del backend, sin cliente.
    const promotions = await getPromotions(request, token);
    const created = promotions.find((p: any) => p.code === code);
    expect(created).toBeDefined();
    expect(created.restriction_type).toBe("bearer");
    expect(created.target_customer_id).toBeNull();
    expect(Number(created.discount_value)).toBe(20);

    const row = promotionRow(page, code);
    await expect(row).toBeVisible();
    await expect(row.getByText(code, { exact: true })).toBeVisible();
    await expect(row.getByText("Código portador")).toBeVisible();
  });

  test("E2E-946-03: en la UI, bearer sin código NO se envía — el formulario lo exige antes de llamar al backend", async ({
    request,
    page,
  }) => {
    const name = `Sin codigo ${RUN_ID}`;

    await performLogin(page);
    await page.goto(`${BASE}/promotions`);
    await openNewPromotionForm(page);

    await page.locator("#name").fill(name);
    await page.locator('button[aria-label="Tipo de Promoción"]').click();
    await page.getByRole("option", { name: "Descuento Porcentaje" }).click();
    await page.locator('button[aria-label="Alcance del Descuento"]').click();
    await page.getByRole("option", { name: /Código portador/ }).click();
    await page.locator("#discount_value").fill("20");

    await page.getByRole("button", { name: "Crear" }).click();

    await expect(
      page.getByText(
        "El código es requerido para una promoción de código portador",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByText("Promoción creada", { exact: true }),
    ).toHaveCount(0);

    const promotions = await getPromotions(request, token);
    expect(promotions.some((p: any) => p.name === name)).toBe(false);
  });

  test("E2E-946-04: el backend rechaza bearer sin código y bearer con cliente asignado", async ({
    request,
  }) => {
    const noCode = await request.post(`${API_BASE}/promotions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: `Bearer sin codigo ${RUN_ID}`,
        type: "percentageDiscount",
        restriction_type: "bearer",
        discount_value: 20,
      },
    });
    expect(noCode.status()).toBe(400);
    expect((await noCode.json()).message).toContain("requires a code");

    const withCustomer = await request.post(`${API_BASE}/promotions`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: `Bearer con cliente ${RUN_ID}`,
        type: "percentageDiscount",
        code: `BEARER-CUST-${RUN_ID}`,
        restriction_type: "bearer",
        target_customer_id: "00000000-0000-0000-0000-000000000000",
        discount_value: 20,
      },
    });
    expect(withCustomer.status()).toBe(400);
    expect((await withCustomer.json()).message).toMatch(
      /target_customer_id|not an active customer/,
    );
  });

  test("E2E-946-05: limpiar las promociones creadas en esta corrida", async ({
    request,
  }) => {
    const promotions = await getPromotions(request, token);
    for (const promo of promotions) {
      if (typeof promo.code === "string" && promo.code.includes(RUN_ID)) {
        const res = await request.delete(`${API_BASE}/promotions/${promo.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect([200, 204]).toContain(res.status());
      }
    }
  });
});
