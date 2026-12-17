import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  resolveLiveApiBase,
  resolveLiveWebBase,
} from "../src/lib/live-api-base";

/**
 * LIVE end-to-end for the voucher engine dashboard (issue #924, T7 — S26,
 * S11, S19, D11): the owner creates a template, issues a batch with a
 * campaign prefix, sees the printable codes sheet, a REAL redemption
 * (redeem + confirm through the real API) shows up in the per-batch metrics,
 * the expanded canjes list and the ledger, and a second voucher is VOIDed
 * from the UI.
 *
 * Unlike the mocked specs, this one does NOT intercept the API: it drives a
 * real browser against a real backend (port 3100) and a real PostgreSQL rig
 * database (migrations 1812200000000 / 1812300000000 included).
 *
 * Opt-in:
 *
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://pilot-cafe---pruebas.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3100 \
 *   NHILOS_LIVE_EMAIL=sofia@omnifood.ni \
 *   NHILOS_LIVE_PASSWORD=password123 \
 *   npx playwright test -c playwright.live.config.ts e2e/vales-924.live.spec.ts
 *
 * Facts a reader should know before trusting these assertions:
 *
 * - The HOSTNAME carries the tenant (src/lib/auth.ts reads the first label),
 *   so the slug is READ FROM THE HOST the browser visits; the API login and
 *   the browser can never disagree about the tenant.
 *
 * - The redemption is REAL: the suite calls POST /vouchers/redeem (reserve,
 *   D5) and POST /vouchers/confirm with a random invoice uuid — the exact
 *   production path the POS uses after committing the invoice.
 *
 * - The login endpoint is throttled (5 per minute per IP AND per account),
 *   so the API assertions share ONE token minted in beforeAll and a 429 is
 *   waited out instead of being reported as a product failure.
 *
 * - Every fixture carries a run-scoped suffix so the suite is RE-RUNNABLE.
 *   Emitted vouchers are permanent rows (no delete endpoint — by design, the
 *   ledger is append-only); the cleanup test deactivates the template.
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
const TEMPLATE_NAME = `Cupón evento vales 924 ${RUN_ID}`;
const PREFIX = "EVT9";
const BATCH_SIZE = 3;
const VOID_REASON = "Se perdieron los cupones impresos";

/** A dash-grouped emitted code (D4 presentation form, ej. EVT9-ACDE-FGHJ). */
const CODE_PATTERN = /[A-Z0-9]{2,8}(-[A-Z0-9]{2,8})+/;

type VoucherTemplate = {
  id: string;
  name: string;
  value_type: string;
  value: number;
  is_active: boolean;
};

async function loginWithRetry(request: APIRequestContext): Promise<string> {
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

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function getTemplates(
  request: APIRequestContext,
  token: string,
): Promise<VoucherTemplate[]> {
  const res = await request.get(`${API_BASE}/vouchers/templates`, {
    headers: authHeaders(token),
  });
  expect(res.status()).toBe(200);
  return await res.json();
}

async function listVouchers(
  request: APIRequestContext,
  token: string,
  query: string,
) {
  const res = await request.get(`${API_BASE}/vouchers${query}`, {
    headers: authHeaders(token),
  });
  expect(res.status()).toBe(200);
  return await res.json();
}

async function listBatches(request: APIRequestContext, token: string) {
  const res = await request.get(`${API_BASE}/vouchers/batches`, {
    headers: authHeaders(token),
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

async function openVouchers(page: Page) {
  await page.goto(`${BASE}/vouchers`);
  await expect(
    page.getByRole("heading", { name: "Vales", exact: true }),
  ).toBeVisible();
}

test.describe("NHILOS — Vales (issue #924, E2E real: backend + dashboard)", () => {
  let token: string;
  let templateId: string;

  test.beforeAll(async ({ request }) => {
    test.setTimeout(180_000);
    token = await loginWithRetry(request);
  });

  test("E2E-924-01: la UI crea la plantilla y el backend la persiste activa con su vigencia", async ({
    request,
    page,
  }) => {
    await performLogin(page);
    await openVouchers(page);

    // Plantillas tab is the default.
    await page.getByRole("button", { name: "Nueva plantilla" }).click();
    await expect(page.locator("#name")).toBeVisible();

    await page.locator("#name").fill(TEMPLATE_NAME);
    await page.locator("#value").fill("10");
    await page.locator("#valid_until").fill("2027-06-30");
    await page.getByRole("button", { name: "Crear", exact: true }).click();

    await expect(page.getByText("Plantilla creada", { exact: true })).toBeVisible();

    // The real proof: the backend stored the template with its policy.
    const templates = await getTemplates(request, token);
    const created = templates.find((t) => t.name === TEMPLATE_NAME);
    expect(created).toBeDefined();
    templateId = created!.id;
    expect(created!.value_type).toBe("PERCENTAGE_DISCOUNT");
    expect(Number(created!.value)).toBe(10);
    expect(created!.is_active).toBe(true);
    expect(created!.valid_until).toBeTruthy();
  });

  test("E2E-924-02: emisión en lote con prefijo — la hoja imprimible muestra los códigos y el backend los persiste", async ({
    request,
    page,
  }) => {
    test.setTimeout(120_000);
    await performLogin(page);
    await openVouchers(page);

    await page.getByRole("tab", { name: "Emitir lote" }).click();
    await expect(page.getByText("Emitir lote de vales")).toBeVisible();

    await page.locator("#issue-template").selectOption({
      label: `${TEMPLATE_NAME} — 10%`,
    });
    await page.locator("#issue-quantity").fill(String(BATCH_SIZE));
    await page.locator("#issue-prefix").fill(PREFIX);
    await page.getByRole("button", { name: "Emitir vales" }).click();

    // The batch result with the printable sheet: template name, prefix,
    // expiry and the codes in the grid.
    const sheet = page.locator("#voucher-print-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(TEMPLATE_NAME);
    await expect(sheet).toContainText(`Prefijo de campaña: ${PREFIX}`);
    await expect(sheet).toContainText("Vence el");
    await expect(page.getByRole("button", { name: "Imprimir hoja" })).toBeVisible();

    // Read the codes from the sheet: they are the fixture for the rest.
    // One locator per code CELL (not the sheet text): adjacent codes would
    // otherwise merge into one match across the grid's text content.
    const sheetCodeCells = await sheet.locator("p.font-mono").allTextContents();
    const codes = sheetCodeCells
      .map((text) => text.trim())
      .filter((code) => CODE_PATTERN.test(code) && code.startsWith(`${PREFIX}-`));
    expect(codes.length).toBe(BATCH_SIZE);

    // The backend persisted every code of the batch under the template.
    const list = await listVouchers(
      request,
      token,
      `?template_id=${templateId}&limit=50`,
    );
    expect(list.total).toBeGreaterThanOrEqual(BATCH_SIZE);
    for (const code of codes) {
      expect(
        list.data.some((v: { code: string }) => v.code === code),
        `code ${code} persisted`,
      ).toBe(true);
    }

    // Store the codes for the following tests (serial suite, same worker).
    (globalThis as any).__vales924Codes = codes;
  });

  test("E2E-924-03: canje real (redeem + confirm por API) se refleja en métricas, lista de canjes y ledger", async ({
    request,
    page,
  }) => {
    test.setTimeout(120_000);
    const codes: string[] = (globalThis as any).__vales924Codes;
    expect(codes.length).toBe(BATCH_SIZE);
    const redeemedCode = codes[0];

    // The REAL redemption path of the POS: reserve, then confirm once the
    // invoice commits. A random invoice uuid is enough here: the confirm
    // contract only requires the uuid of the consuming DGI invoice.
    const redeemRes = await request.post(`${API_BASE}/vouchers/redeem`, {
      headers: authHeaders(token),
      data: {
        code: redeemedCode,
        idempotency_key: `e2e-924-${RUN_ID}-${redeemedCode}`,
        terminal_id: "RIG-POS-01",
      },
    });
    expect(redeemRes.status()).toBe(201);
    const redemption = await redeemRes.json();
    expect(redemption.voucher_id).toBeTruthy();
    expect(redemption.status).toBe("RESERVED");

    const confirmRes = await request.post(`${API_BASE}/vouchers/confirm`, {
      headers: authHeaders(token),
      data: {
        voucher_id: redemption.voucher_id,
        invoice_id: randomUUID(),
        terminal_id: "RIG-POS-01",
      },
    });
    expect(confirmRes.status()).toBe(201);
    const confirmed = await confirmRes.json();
    expect(confirmed.status).toBe("REDEEMED");
    expect(confirmed.redeemed_invoice_id).toBeTruthy();

    // The dashboard reflects it: batch metrics, expanded list and ledger.
    await performLogin(page);
    await openVouchers(page);
    await page.getByRole("tab", { name: "Lotes y canjes" }).click();

    const batchRow = page.locator("tr", { hasText: TEMPLATE_NAME }).first();
    await expect(batchRow).toBeVisible();
    await expect(batchRow).toContainText(PREFIX);

    // The per-batch metrics carry the REAL redemption: emitted vs redeemed.
    const batches = await listBatches(request, token);
    const batch = batches.find(
      (b: { campaign_prefix: string | null; template_name: string }) =>
        b.campaign_prefix === PREFIX && b.template_name === TEMPLATE_NAME,
    );
    expect(batch).toBeDefined();
    expect(Number(batch!.issued_count)).toBe(BATCH_SIZE);
    expect(Number(batch!.redeemed_count)).toBe(1);

    await batchRow.getByRole("button", { name: "Ver canjes" }).click();

    const redeemedRow = page.locator("tr", { hasText: redeemedCode }).first();
    await expect(redeemedRow).toBeVisible();
    await expect(redeemedRow).toContainText("Canjeado");
    await expect(redeemedRow).toContainText("RIG-POS-01");

    // The ledger of the redeemed voucher: ISSUED + RESERVED + REDEEMED.
    await redeemedRow.getByRole("button", { name: "Historial" }).click();
    const ledgerDialog = page.getByRole("dialog");
    await expect(ledgerDialog).toContainText(redeemedCode);
    await expect(ledgerDialog).toContainText("Emitido");
    await expect(ledgerDialog).toContainText("Reservado");
    await expect(ledgerDialog).toContainText("Canjeado");
    await ledgerDialog.getByRole("button", { name: "Cerrar" }).click();

    // Keep the second code for the void test.
    (globalThis as any).__vales924VoidCode = codes[1];
  });

  test("E2E-924-04: anulación individual desde la UI con motivo — el vale queda VOID en el backend", async ({
    request,
    page,
  }) => {
    const codes: string[] = (globalThis as any).__vales924Codes;
    const voidedCode: string = (globalThis as any).__vales924VoidCode ?? codes[1];

    await performLogin(page);
    await openVouchers(page);
    await page.getByRole("tab", { name: "Lotes y canjes" }).click();

    const batchRow = page.locator("tr", { hasText: TEMPLATE_NAME }).first();
    await expect(batchRow).toBeVisible();
    await batchRow.getByRole("button", { name: "Ver canjes" }).click();

    const voidRow = page.locator("tr", { hasText: voidedCode }).first();
    await expect(voidRow).toBeVisible();
    await expect(voidRow).toContainText("Activo");

    await voidRow.getByRole("button", { name: `Anular vale ${voidedCode}` }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/quedará ANULADO/);
    await dialog.locator("#void-reason").fill(VOID_REASON);
    await dialog.getByRole("button", { name: "Anular vale" }).click();

    await expect(page.getByText("Vale anulado", { exact: true })).toBeVisible();
    await expect(voidRow).toContainText("Anulado");

    // The backend truth: the voucher is VOID now.
    const list = await listVouchers(
      request,
      token,
      `?template_id=${templateId}&status=VOID&limit=50`,
    );
    expect(list.data.some((v: { code: string }) => v.code === voidedCode)).toBe(true);
  });

  test("E2E-924-05: limpiar la plantilla de esta corrida (desactivación)", async ({
    request,
  }) => {
    if (!templateId) {
      const templates = await getTemplates(request, token);
      templateId = templates.find((t) => t.name === TEMPLATE_NAME)?.id ?? "";
    }
    if (templateId) {
      const res = await request.delete(
        `${API_BASE}/vouchers/templates/${templateId}`,
        { headers: authHeaders(token) },
      );
      expect([200, 204]).toContain(res.status());
    }
  });
});
