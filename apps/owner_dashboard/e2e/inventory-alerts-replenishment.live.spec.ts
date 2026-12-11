import { expect, test, type Page } from "@playwright/test";
import { resolveLiveEnv, resolveLiveWebBase } from "../src/lib/live-api-base";

/**
 * Issue #1021 LIVE E2E spec (NO mocks): drives a real browser against the real
 * owner_dashboard and real NestJS + PostgreSQL backend.
 *
 * Opt-in:
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://<tenant-slug>.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3300 \
 *   npx playwright test -c playwright.live.config.ts inventory-alerts-replenishment
 */
const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const EMAIL = resolveLiveEnv("NHILOS_LIVE_EMAIL", "sofia@omnifood.ni");
const PASSWORD = resolveLiveEnv("NHILOS_LIVE_PASSWORD", "password123");

test.describe.configure({ mode: "serial" });

test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

let sharedPage: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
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

test("Alertas tab shows real replenishment cost contract from GET /inventory/reports/alerts (#1021)", async () => {
  await sharedPage.goto(`${BASE}/inventory`);

  const alertsResponsePromise = sharedPage.waitForResponse(
    (res) =>
      res.url().includes("/inventory/reports/alerts") &&
      res.request().method() === "GET",
  );

  await sharedPage.getByTestId("inventory-tab-alerts").click();
  const alertsRes = await alertsResponsePromise;
  expect(alertsRes.status()).toBe(200);

  const payload = (await alertsRes.json()) as {
    totalAlertsCount: number;
    totalEstimatedReplenishmentCostNio: number | null;
    itemsWithoutCostCount: number;
    alerts: Array<{
      insumoId: string;
      unitCostNio: number | null;
      estimatedReplenishmentCostNio: number | null;
    }>;
  };

  expect(typeof payload.totalAlertsCount).toBe("number");
  expect(typeof payload.itemsWithoutCostCount).toBe("number");
  expect(
    payload.totalEstimatedReplenishmentCostNio === null ||
      typeof payload.totalEstimatedReplenishmentCostNio === "number",
  ).toBe(true);

  for (const item of payload.alerts) {
    expect(
      item.unitCostNio === null || typeof item.unitCostNio === "number",
    ).toBe(true);
    expect(
      item.estimatedReplenishmentCostNio === null ||
        typeof item.estimatedReplenishmentCostNio === "number",
    ).toBe(true);
  }

  await expect(sharedPage.getByText("Reposición Estimada")).toBeVisible();

  if (payload.alerts.length > 0) {
    await expect(sharedPage.getByText("CPP Vigente")).toBeVisible();
    await expect(sharedPage.getByText("Costo Est. Reposición")).toBeVisible();
  }

  if (payload.itemsWithoutCostCount > 0) {
    await expect(sharedPage.getByText(/Estimación parcial:/i)).toBeVisible();
    await expect(
      sharedPage.getByText("N/D", { exact: true }).first(),
    ).toBeVisible();
  }
});
