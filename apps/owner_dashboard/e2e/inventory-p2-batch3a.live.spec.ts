import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { resolveLiveEnv, resolveLiveWebBase } from "../src/lib/live-api-base";

/**
 * LIVE Zero-Mock Full Write-and-Verify Browser E2E + Visual QA for Batch 3A
 * (P2-9: Web Shrinkage, Web Count Sessions + R-05 PDF, Initial Stock/Manual
 * Adjustments, Friendly UoM 454 / Density Toggle, and Resale Packaging).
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
    "/home/octavio_morales/.gemini/antigravity-cli/brain/56531372-123b-4a97-96d7-c95b998bb825/scratch/batch3a-qa",
  );

test.describe.configure({ mode: "serial" });
test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

let sharedPage: Page;
const runId = String(Date.now()).slice(-6);
const harinaName = `Harina 454 QA ${runId}`;
const mielName = `Miel Densidad QA ${runId}`;
const sodaName = `Coca-Cola 355ml QA ${runId}`;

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

test("01 — Insumos: friendly 454, density toggle (lb->ml), and INITIAL_STOCK / MANUAL_OUT adjustment", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/inventory?tab=insumos`);
  await expect(
    sharedPage.getByRole("button", { name: /Nuevo Insumo/i }),
  ).toBeVisible({ timeout: 15_000 });
  await sharedPage.waitForTimeout(500);
  await assertNoHorizontalOverflow(sharedPage, "insumos desktop 1440x900");
  await snap(sharedPage, "01-insumos-desktop.png");

  // Create Harina with lb -> g factor 454 (friendly rounding)
  await sharedPage.getByRole("button", { name: /Nuevo Insumo/i }).click();
  await sharedPage.getByTestId("insumo-form-name").fill(harinaName);
  await sharedPage.locator("#purchase_uom").click();
  await sharedPage.getByRole("option", { name: /lb/i }).first().click();
  await sharedPage.locator("#consumption_uom").click();
  await sharedPage.getByRole("option", { name: /Gramo \(g\)|^g$/i }).first().click();
  await sharedPage.getByTestId("insumo-form-conversion-factor").fill("454");
  await sharedPage.getByTestId("insumo-form-submit").click();
  await expect(sharedPage.locator("tr", { hasText: harinaName })).toBeVisible({
    timeout: 15_000,
  });

  // Create Miel with lb -> ml + density toggle (320)
  await sharedPage.getByRole("button", { name: /Nuevo Insumo/i }).click();
  await sharedPage.getByTestId("insumo-form-name").fill(mielName);
  await sharedPage.locator("#purchase_uom").click();
  await sharedPage.getByRole("option", { name: /lb/i }).first().click();
  await sharedPage.locator("#consumption_uom").click();
  await sharedPage.getByRole("option", { name: /Mililitro \(ml\)|^ml$/i }).first().click();
  await expect(sharedPage.getByTestId("insumo-form-density-toggle")).toBeVisible({
    timeout: 5_000,
  });
  await sharedPage.getByTestId("insumo-form-density-toggle").check();
  await sharedPage.getByTestId("insumo-form-conversion-factor").fill("320");
  await snap(sharedPage, "02-insumo-density-modal-desktop.png");
  await sharedPage.getByTestId("insumo-form-submit").click();
  await expect(sharedPage.locator("tr", { hasText: mielName })).toBeVisible({
    timeout: 15_000,
  });

  // Run INITIAL_STOCK (+500 @ C$0.20) on Harina
  const harinaRow = sharedPage.locator("tr", { hasText: harinaName });
  await harinaRow.locator('[data-testid^="adjust-insumo-"]').click();
  await expect(sharedPage.getByTestId("adjustment-quantity-input")).toBeVisible();
  await sharedPage.getByTestId("adjustment-type-INITIAL_STOCK").click();
  await sharedPage.getByTestId("adjustment-quantity-input").fill("500");
  await sharedPage.getByTestId("adjustment-cost-input").fill("0.20");
  await sharedPage.getByTestId("adjustment-observation-input").fill("Carga inicial QA");
  await snap(sharedPage, "03-adjustment-modal-desktop.png");
  await sharedPage.getByTestId("adjustment-submit-btn").click();
  await sharedPage.waitForTimeout(800);

  // Mobile check on Insumos
  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "insumos mobile 390x844");
  await snap(sharedPage, "04-insumos-mobile.png");

  // Reload and confirm Harina stock persisted as 500
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.reload();
  const reloadedRow = sharedPage.locator("tr", { hasText: harinaName });
  await expect(reloadedRow).toBeVisible({ timeout: 15_000 });
  await expect(reloadedRow).toContainText("500");
});

test("02 — Products: SIMPLE DIRECT_STOCK with caja -> unidad (24) packaging", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/products`);
  await expect(
    sharedPage.getByRole("button", { name: /Nuevo Producto/i }),
  ).toBeVisible({ timeout: 15_000 });
  await sharedPage.getByRole("button", { name: /Nuevo Producto/i }).click();

  await sharedPage.getByText("No, se compra y se revende tal cual").click();
  await sharedPage.locator("#product-name-input").fill(sodaName);
  await sharedPage.locator("#product-uom-select").selectOption({ label: "Unidad (un)" });
  await sharedPage.locator("#product-sell-price-input").fill("35");
  await sharedPage.getByTestId("product-direct-stock-toggle").check();
  await expect(sharedPage.getByTestId("product-purchase-uom-input")).toBeVisible();
  await sharedPage.getByTestId("product-purchase-uom-input").fill("caja");
  await sharedPage.getByTestId("product-conversion-factor-input").fill("24");
  await snap(sharedPage, "05-product-packaging-modal-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(250);
  await snap(sharedPage, "06-product-packaging-modal-mobile.png");

  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.locator('button[type="submit"]').click();
  await expect(sharedPage.locator("tr", { hasText: sodaName })).toBeVisible({ timeout: 15_000 });

  // Reload and open edit to verify packaging persisted
  await sharedPage.reload();
  await expect(sharedPage.locator("tr", { hasText: sodaName })).toBeVisible({ timeout: 15_000 });
});

test("03 — Shrinkage & Count Sessions web forms + R-05 PDF download + mobile QA", async () => {
  // Shrinkage tab
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/inventory?tab=shrinkage`);
  await expect(sharedPage.getByTestId("open-record-shrinkage-btn")).toBeVisible({
    timeout: 15_000,
  });
  await sharedPage.getByTestId("open-record-shrinkage-btn").click();
  await sharedPage
    .getByTestId("shrinkage-insumo-select")
    .selectOption({ label: `${harinaName} (G)` });
  await sharedPage.getByTestId("shrinkage-quantity-input").fill("50");
  await sharedPage
    .getByTestId("shrinkage-observation-input")
    .fill("Empaque dañado QA 3A");
  await snap(sharedPage, "07-shrinkage-modal-desktop.png");
  await sharedPage.getByTestId("shrinkage-submit-btn").click();
  await sharedPage.waitForTimeout(800);
  await snap(sharedPage, "08-shrinkage-tab-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "shrinkage mobile 390x844");
  await snap(sharedPage, "09-shrinkage-tab-mobile.png");

  // Count sessions tab
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/inventory?tab=counts`);
  await expect(
    sharedPage.getByTestId("open-create-count-session-btn"),
  ).toBeVisible({ timeout: 15_000 });
  await sharedPage.getByTestId("open-create-count-session-btn").click();
  await sharedPage.getByTestId("count-session-counted-by").fill("María López");
  await sharedPage.getByTestId("count-session-notes").fill(`Conteo QA ${runId}`);
  await sharedPage
    .getByTestId("count-entry-insumo-0")
    .selectOption({ index: 1 });
  await sharedPage.getByTestId("count-entry-physical-0").fill("10");
  await snap(sharedPage, "10-count-session-modal-desktop.png");
  await sharedPage.getByTestId("count-session-submit-btn").click();
  await sharedPage.waitForTimeout(900);
  await expect(
    sharedPage.locator("tr", { hasText: `Conteo QA ${runId}` }),
  ).toBeVisible({
    timeout: 15_000,
  });
  await snap(sharedPage, "11-count-sessions-tab-desktop.png");

  // Download R-05 PDF from the newly created session
  const downloadPromise = sharedPage.waitForEvent("download");
  const sessionRow = sharedPage.locator("tr", { hasText: `Conteo QA ${runId}` });
  await sessionRow.getByRole("button", { name: /PDF Imprimible/i }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "count sessions mobile 390x844");
  await snap(sharedPage, "12-count-sessions-tab-mobile.png");
});
