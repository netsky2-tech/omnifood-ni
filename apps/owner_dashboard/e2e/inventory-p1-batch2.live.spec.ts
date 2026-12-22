import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { resolveLiveEnv, resolveLiveWebBase } from "../src/lib/live-api-base";

/**
 * LIVE Zero-Mock Full Write-and-Verify Browser E2E + Visual QA for Batch 2
 * (P1-5, P1-6, P1-8) across desktop (1440x900) and mobile (390x844).
 *
 * Saves real screenshots to `NHILOS_QA_SCREENSHOT_DIR` (or `/tmp/nhilos-dashboard-qa`)
 * so every screen and modal can be visually inspected against
 * `docs/nhilos/nhilos_backoffice_experience_standard_v1.0.md`.
 */
const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const EMAIL = resolveLiveEnv("NHILOS_LIVE_EMAIL", "sofia@omnifood.ni");
const PASSWORD = resolveLiveEnv("NHILOS_LIVE_PASSWORD", "password123");
const SHOT_DIR =
  process.env.NHILOS_QA_SCREENSHOT_DIR ||
  resolve(
    "/home/octavio_morales/.gemini/antigravity-cli/brain/d26818aa-f104-4a17-a9e5-b5fe6775383d/scratch/dashboard-qa",
  );

test.describe.configure({ mode: "serial" });
test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

let sharedPage: Page;
const runId = String(Date.now()).slice(-6);
const invoiceNumber = `FAC-QA-LIVE-${runId}`;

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

test("01 — P1-6: Dashboard RentabilidadCard desktop + mobile screenshots", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/`);
  await expect(sharedPage.getByRole("heading", { level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await sharedPage.waitForTimeout(800);
  await assertNoHorizontalOverflow(sharedPage, "dashboard desktop 1440x900");
  await snap(sharedPage, "01-dashboard-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(400);
  await assertNoHorizontalOverflow(sharedPage, "dashboard mobile 390x844");
  await snap(sharedPage, "02-dashboard-mobile.png");
});

test("02 — P1-5: Full real write flow (2-line purchase + correction) + visual QA", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/inventory?tab=purchases`);
  await expect(sharedPage.getByTestId("purchases-register-btn")).toBeVisible({
    timeout: 15_000,
  });
  await sharedPage.waitForTimeout(600);
  await assertNoHorizontalOverflow(sharedPage, "purchases tab desktop 1440x900");
  await snap(sharedPage, "03-purchases-tab-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "purchases tab mobile 390x844");
  await snap(sharedPage, "04-purchases-tab-mobile.png");

  // Back to desktop to fill and submit a REAL 2-line purchase invoice.
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.getByTestId("purchases-register-btn").click();
  await expect(sharedPage.getByRole("button", { name: /Agregar línea/i })).toBeVisible({
    timeout: 10_000,
  });

  // Create supplier inline if the form auto-opened creation (0 suppliers),
  // otherwise select the first existing supplier.
  const newSupNameInput = sharedPage.getByTestId("purchases-supplier-create-name");
  if ((await newSupNameInput.count()) > 0 && (await newSupNameInput.isVisible())) {
    await newSupNameInput.fill(`Proveedor QA ${runId}`);
    await sharedPage.getByTestId("purchases-supplier-create-btn").click();
    await expect(sharedPage.getByTestId("purchases-form-supplier")).toContainText(`Proveedor QA ${runId}`, { timeout: 10_000 });
  } else {
    const supplierTrigger = sharedPage.getByTestId("purchases-form-supplier");
    await supplierTrigger.click();
    await sharedPage.getByRole("option").first().click();
  }

  // Invoice number.
  await sharedPage.getByTestId("purchases-form-invoice-number").fill(invoiceNumber);

  // Line 1: Arroz 80/20 Calidad Superior (non-perishable, 0% IVA).
  await sharedPage.getByTestId("purchases-form-insumo").click();
  await sharedPage.getByRole("option", { name: /Arroz 80\/20/i }).click();
  await sharedPage.getByTestId("purchases-form-quantity").fill("5");
  await sharedPage.getByTestId("purchases-form-unit-cost").fill("25");

  // Add Line 2: Frijol Rojo de Seda Nacional (non-perishable, 0% IVA).
  await sharedPage.getByRole("button", { name: /Agregar línea/i }).click();
  await sharedPage.getByTestId("purchases-form-insumo-1").click();
  await sharedPage.getByRole("option", { name: /Frijol Rojo/i }).click();
  await sharedPage.getByTestId("purchases-form-quantity-1").fill("3");
  await sharedPage.getByTestId("purchases-form-unit-cost-1").fill("38");

  // Wait for live CPP previews to resolve so Guardar is enabled.
  const submitBtn = sharedPage.getByTestId("purchases-form-submit");
  await expect(submitBtn).toBeEnabled({ timeout: 12_000 });
  await assertNoHorizontalOverflow(sharedPage, "purchases form desktop 1440x900");
  await snap(sharedPage, "05-purchases-multiline-form-desktop.png");

  // Mobile visual check inside multi-line purchase form.
  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "purchases form mobile 390x844");
  await snap(sharedPage, "06-purchases-multiline-form-mobile.png");

  // Submit real POST /api/inventory/purchases/manual/batch!
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await submitBtn.click();
  await expect(sharedPage.getByTestId("purchases-form-dialog")).toBeHidden({
    timeout: 15_000,
  });

  // Verify BOTH lines persisted under the SAME invoice number.
  const invoiceRows = sharedPage.locator("tbody tr", { hasText: invoiceNumber });
  await expect(invoiceRows).toHaveCount(2, { timeout: 15_000 });

  // Open Correction Dialog on Line 1 (Arroz).
  const arrozRow = sharedPage.locator("tbody tr", { hasText: invoiceNumber }).filter({ hasText: /Arroz 80\/20/i });
  await arrozRow.locator('[data-testid^="purchase-correct-btn-"]').click();
  await expect(sharedPage.getByTestId("purchase-correction-dialog")).toBeVisible({
    timeout: 10_000,
  });
  const corrReason = `Corrección QA visual ${runId}`;
  await sharedPage.getByTestId("purchase-correction-reason-input").fill(corrReason);
  await snap(sharedPage, "07-purchase-correction-dialog-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(250);
  await assertNoHorizontalOverflow(sharedPage, "purchase correction dialog mobile 390x844");
  await snap(sharedPage, "08-purchase-correction-dialog-mobile.png");

  // Confirm real POST /api/inventory/purchases/:id/correction!
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.getByTestId("purchase-correction-confirm-btn").click();
  await expect(sharedPage.getByTestId("purchase-correction-dialog")).toBeHidden({
    timeout: 15_000,
  });
  await expect(arrozRow.getByText("Corregida")).toBeVisible({ timeout: 10_000 });
  await expect(sharedPage.getByText(corrReason)).toBeVisible();
  await snap(sharedPage, "09-purchases-after-correction-desktop.png");
});

test("03 — P1-8: Recipes page & RecipeForm live cost/margin, EntitySearchSelect, UoM, collapsed/expanded + visual QA", async () => {
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.goto(`${BASE}/recipes`);
  await expect(sharedPage.getByRole("heading", { level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await sharedPage.waitForTimeout(700);
  await assertNoHorizontalOverflow(sharedPage, "recipes list desktop 1440x900");
  await snap(sharedPage, "10-recipes-list-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "recipes list mobile 390x844");
  await snap(sharedPage, "11-recipes-list-mobile.png");

  // Back to desktop, open RecipeForm for Latte 12oz (or first compound product).
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  const latteCard = sharedPage.locator('[class*="rounded"]').filter({ hasText: "Latte 12oz" }).first();
  if ((await latteCard.count()) > 0) {
    await latteCard.getByRole("button", { name: /Editar Receta|Crear Receta/i }).click();
  } else {
    await sharedPage.getByRole("button", { name: /Editar Receta|Crear Receta/i }).first().click();
  }

  await expect(sharedPage.getByTestId("recipe-live-cost-summary")).toBeVisible({
    timeout: 10_000,
  });
  await expect(sharedPage.getByText(/Merma Técnica de Versión/i)).toHaveCount(0);

  // Add an ingredient and pick via searchable EntitySearchSelect.
  await sharedPage.getByRole("button", { name: "Agregar Ingrediente" }).click();
  const newRow = sharedPage.locator('[data-testid^="recipe-component-row-"]').last();
  const lastCombo = newRow.getByRole("combobox", { name: /Ingrediente/i });
  await lastCombo.fill("Café en Grano");
  await newRow.getByRole("option", { name: /Café en Grano Matagalpa/i }).click();

  await assertNoHorizontalOverflow(sharedPage, "recipe form collapsed desktop 1440x900");
  await snap(sharedPage, "12-recipe-form-collapsed-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "recipe form collapsed mobile 390x844");
  await snap(sharedPage, "13-recipe-form-collapsed-mobile.png");

  // Expand "Opciones de versión" and capture desktop + mobile.
  await sharedPage.setViewportSize({ width: 1440, height: 900 });
  await sharedPage.getByRole("button", { name: /Opciones de versión/i }).click();
  await expect(sharedPage.getByText(/Número de Versión/i)).toBeVisible();
  await snap(sharedPage, "14-recipe-form-expanded-desktop.png");

  await sharedPage.setViewportSize({ width: 390, height: 844 });
  await sharedPage.waitForTimeout(300);
  await assertNoHorizontalOverflow(sharedPage, "recipe form expanded mobile 390x844");
  await snap(sharedPage, "15-recipe-form-expanded-mobile.png");

  await sharedPage.keyboard.press("Escape");
});
