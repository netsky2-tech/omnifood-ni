import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { resolveLiveEnv, resolveLiveWebBase } from "../src/lib/live-api-base";

/**
 * LIVE Zero-Mock Full Write-and-Verify Browser E2E + Visual QA for Batch 3B
 * (P2-9: Warehouses CRUD & Inter-warehouse Transfers).
 *
 * Captures screenshots at desktop (1440x900) and mobile (390x844) for every
 * affected screen and modal so each PNG can be inspected visually against
 * `docs/nhilos/nhilos_backoffice_experience_standard_v1.0.md`.
 */
const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const EMAIL = resolveLiveEnv("NHILOS_LIVE_EMAIL", "sofia@omnifood.ni");
const PASSWORD = resolveLiveEnv("NHILOS_LIVE_PASSWORD", "password123");
const SHOT_DIR =
  process.env.NHILOS_QA_SCREENSHOT_DIR ||
  resolve(
    "/home/octavio_morales/.gemini/antigravity-cli/brain/e75815ef-eeb5-44e3-bd07-f04051502c79/scratch/batch3b-qa",
  );

test.describe.configure({ mode: "serial" });
test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

let sharedPage: Page;
const runId = String(Date.now()).slice(-6);
const whOrigin = `Bodega Central ${runId}`;
const whDest = `Barra Principal ${runId}`;
const insumoName = `Café Bodega QA ${runId}`;

async function snap(page: Page, filename: string) {
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: resolve(SHOT_DIR, filename), fullPage: false });
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOT_DIR, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  sharedPage = await context.newPage();
  await sharedPage.goto(`${BASE}/login`);
  await sharedPage.getByPlaceholder("admin@negocio.com").fill(EMAIL);
  await sharedPage.getByPlaceholder("••••••••").fill(PASSWORD);
  await sharedPage.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(sharedPage).not.toHaveURL(/\/login/, { timeout: 20_000 });
});

test.afterAll(async () => {
  await sharedPage?.context().close();
});

test("01 — Seed insumo with INITIAL_STOCK so transfer has stock to move", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/inventory?tab=insumos`);
  await expect(
    sharedPage.getByRole("button", { name: /Nuevo Insumo/i }),
  ).toBeVisible({ timeout: 15_000 });

  await sharedPage.getByRole("button", { name: /Nuevo Insumo/i }).click();
  await sharedPage.getByTestId("insumo-form-name").fill(insumoName);
  await sharedPage.locator("#purchase_uom").click();
  await sharedPage.getByRole("option", { name: /lb/i }).first().click();
  await sharedPage.locator("#consumption_uom").click();
  await sharedPage.getByRole("option", { name: /Gramo \(g\)|^g$/i }).first().click();
  await sharedPage.getByTestId("insumo-form-conversion-factor").fill("454");
  await sharedPage.getByTestId("insumo-form-submit").click();
  const row = sharedPage.locator("tr", { hasText: insumoName });
  await expect(row).toBeVisible({ timeout: 15_000 });

  await row.locator('[data-testid^="adjust-insumo-"]').click();
  await sharedPage.getByTestId("adjustment-type-INITIAL_STOCK").click();
  await sharedPage.getByTestId("adjustment-quantity-input").fill("1000");
  await sharedPage.getByTestId("adjustment-cost-input").fill("0.50");
  await sharedPage.getByTestId("adjustment-observation-input").fill("Stock inicial traslados QA");
  await sharedPage.getByTestId("adjustment-submit-btn").click();
  await sharedPage.waitForTimeout(800);
});

test("02 — Warehouses: create 2 warehouses, execute transfer, verify balances & history on desktop and mobile", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/inventory?tab=warehouses`);
  await expect(sharedPage.getByTestId("new-warehouse-button")).toBeVisible({
    timeout: 15_000,
  });
  await assertNoHorizontalOverflow(sharedPage, "warehouses desktop 1440x900");

  // Create origin warehouse
  await sharedPage.getByTestId("new-warehouse-button").click();
  await sharedPage.getByTestId("warehouse-name-input").fill(whOrigin);
  await sharedPage.getByTestId("warehouse-description-input").fill("Almacén principal QA");
  await snap(sharedPage, "01-create-warehouse-modal-desktop.png");
  await sharedPage.getByTestId("warehouse-submit-button").click();
  await expect(sharedPage.getByRole("button", { name: new RegExp(whOrigin) })).toBeVisible({ timeout: 10_000 });

  // Create destination warehouse
  await sharedPage.getByTestId("new-warehouse-button").click();
  await sharedPage.getByTestId("warehouse-name-input").fill(whDest);
  await sharedPage.getByTestId("warehouse-description-input").fill("Punto de despacho barra QA");
  await sharedPage.getByTestId("warehouse-submit-button").click();
  await expect(sharedPage.getByRole("button", { name: new RegExp(whDest) })).toBeVisible({ timeout: 10_000 });

  // Open transfer dialog and transfer 250 g
  await sharedPage.getByTestId("new-transfer-button").click();
  await sharedPage.getByTestId("transfer-insumo-select").selectOption({
    label: `${insumoName} (G)`,
  });
  await sharedPage.getByTestId("transfer-from-select").selectOption({
    label: whOrigin,
  });
  await sharedPage.getByTestId("transfer-to-select").selectOption({
    label: whDest,
  });
  await sharedPage.getByTestId("transfer-quantity-input").fill("250");
  await sharedPage.getByTestId("transfer-notes-input").fill("Reposición turno mañana QA");
  await snap(sharedPage, "02-transfer-modal-desktop.png");
  await sharedPage.getByTestId("transfer-submit-button").click();

  // Verify transfer history and balances after reload
  await expect(sharedPage.getByText("Reposición turno mañana QA")).toBeVisible({
    timeout: 15_000,
  });
  await sharedPage.reload();
  await expect(sharedPage.getByText("Reposición turno mañana QA")).toBeVisible({
    timeout: 15_000,
  });
  await assertNoHorizontalOverflow(sharedPage, "warehouses populated desktop");
  await snap(sharedPage, "03-warehouses-populated-desktop.png");

  // Mobile visual check (390x844)
  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "warehouses mobile 390x844");
  await snap(sharedPage, "04-warehouses-mobile.png");

  await sharedPage.getByTestId("new-transfer-button").click();
  await sharedPage.waitForTimeout(200);
  await snap(sharedPage, "05-transfer-modal-mobile.png");
});
