import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { resolveLiveWebBase } from "../src/lib/live-api-base";

/**
 * LIVE end-to-end for issue #1042 (Etapa 1): scheduled temporary VAT
 * exoneration campaigns (MHCP–INTUR–DGI) + VET exoneration export.
 *
 * Drives a real browser against a real NestJS backend and a real PostgreSQL
 * database — no API interception.
 *
 * Opt-in (same contract as e2e/settings-discount-cap.live.spec.ts):
 *
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://<tenant-slug>.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3100 \
 *   NHILOS_LIVE_EMAIL=sofia@omnifood.ni \
 *   NHILOS_LIVE_PASSWORD=<seeded password> \
 *   npx playwright test -c playwright.live.config.ts \
 *     e2e/vat-exoneration-campaigns-1042.live.spec.ts
 *
 * Preconditions on the rig tenant: fiscal regime REGIMEN_GENERAL (the
 * campaigns card is hidden for Cuota Fija / Control Interno).
 */

const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const EMAIL = process.env.NHILOS_LIVE_EMAIL ?? "sofia@omnifood.ni";
const PASSWORD = process.env.NHILOS_LIVE_PASSWORD ?? "";

const RUN_ID = Date.now().toString(36);
const ACUERDO = `Acuerdo Interinstitucional MHCP-INTUR-DGI 04-2027 live ${RUN_ID}`;

test.describe.configure({ mode: "serial" });

test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

async function deactivateLeftoverCampaigns(
  page: import("@playwright/test").Page,
) {
  // The backend rejects overlapping ACTIVE campaigns (CAMPAIGN_OVERLAP), so
  // a run that crashed before its cleanup step would make every rerun fail
  // on the fixed test window. Deactivate any pre-existing active campaigns
  // through the real UI (soft delete) before creating a fresh one.
  const rows = page.locator('[data-testid^="vat-campaign-row-"]');
  const count = await rows.count();
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    const deactivateBtn = row.getByRole("button", {
      name: /^Desactivar /,
    });
    if ((await deactivateBtn.count()) > 0) {
      await deactivateBtn.click();
      await expect(row).toContainText("Desactivada", { timeout: 15_000 });
    }
  }
}

async function login(page: import("@playwright/test").Page) {
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder("admin@negocio.com").fill(EMAIL);
  await page.getByPlaceholder("••••••••").fill(PASSWORD);
  await page.getByRole("button", { name: /ingresar|iniciar sesi/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
}

/**
 * The dashboard re-authenticates on EVERY full boot (useAuthInitialization
 * rotates the refresh token even when the access token is still valid), and
 * that direct refreshAccessToken() call bypasses the refreshPromise dedupe —
 * under StrictMode the double-invoked boot can race the backend's refresh
 * rotation and drop the session to /login seconds after the boot started.
 * That is a dashboard bug tracked outside this spec; tolerate it here by
 * re-establishing the session — the persistence proof below is server-side
 * state, not the browser session.
 */
async function openFiscalSettingsTab(page: import("@playwright/test").Page) {
  const tab = page
    .getByRole("tab", { name: /r[eé]gimen fiscal/i })
    .or(page.getByRole("button", { name: /r[eé]gimen fiscal/i }))
    .first();
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.goto(`${BASE}/settings`);
    try {
      await expect(tab).toBeVisible({ timeout: 15_000 });
      await tab.click();
      break;
    } catch (error) {
      if (attempt === 1 || !/\/login/.test(page.url())) {
        throw error;
      }
      await login(page);
    }
  }
  await expect(page.getByTestId("vat-exoneration-campaigns-card")).toBeVisible({
    timeout: 15_000,
  });
}

test("owner schedules a VAT exoneration campaign, it persists, and the VET export carries it", async ({
  page,
}) => {
  await login(page);
  await openFiscalSettingsTab(page);
  await deactivateLeftoverCampaigns(page);

  await page.getByTestId("new-vat-campaign-btn").click();
  await expect(page.getByTestId("vat-campaign-form")).toBeVisible();

  await page.locator("#vat-acuerdo-input").fill(ACUERDO);
  await page.locator("#vat-starts-at-input").fill("2027-03-24");
  await page.locator("#vat-ends-at-input").fill("2027-03-28");
  await page.locator("#vat-vet-confirmed").click();
  await page.getByTestId("save-vat-campaign-btn").click();

  const row = page
    .getByTestId(/^vat-campaign-row-/)
    .filter({ hasText: ACUERDO });
  await expect(row).toBeVisible({ timeout: 15_000 });
  // The card displays the inclusive calendar end in America/Managua (the
  // form field is "Fecha fin inclusive"); the backend stores endsAt
  // exclusive (2027-03-29T00:00-06:00), so the UI shows 2027-03-28.
  await expect(row).toContainText(
    "Vigencia (Managua): 2027-03-24 al 2027-03-28",
  );
  await expect(row).toContainText("Programada");

  // Persisted: a full reload still shows the campaign.
  await page.reload();
  await openFiscalSettingsTab(page);  await expect(
    page.getByTestId(/^vat-campaign-row-/).filter({ hasText: ACUERDO }),
  ).toBeVisible({ timeout: 15_000 });

  // VET export from /fiscal → Exportaciones downloads a CSV carrying the acuerdo.
  await page.goto(
    `${BASE}/fiscal?tab=exports&startDate=2027-03-24&endDate=2027-03-28`,
  );
  await expect(page.getByTestId("vet-exoneration-export-card")).toBeVisible({
    timeout: 15_000,
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "VET en CSV" }).click(),
  ]);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const csv = readFileSync(filePath!, "utf8");
  expect(csv).toContain("Acuerdo Ministerial");
  expect(csv).toContain(ACUERDO);
  expect(csv).toContain("Total IVA exonerado (NIO)");

  // Cleanup: deactivate the campaign through the UI (soft delete).
  await openFiscalSettingsTab(page);
  const cleanupRow = page
    .getByTestId(/^vat-campaign-row-/)
    .filter({ hasText: ACUERDO });
  await cleanupRow
    .getByRole("button", { name: `Desactivar ${ACUERDO}` })
    .click();
  await expect(
    page.getByTestId(/^vat-campaign-row-/).filter({ hasText: ACUERDO }),
  ).toContainText("Desactivada", { timeout: 15_000 });
});
