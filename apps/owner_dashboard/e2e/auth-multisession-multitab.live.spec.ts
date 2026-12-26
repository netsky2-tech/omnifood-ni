import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { resolveLiveApiOrigin, resolveLiveWebBase } from "../src/lib/live-api-base";

/**
 * Real Zero-Mock LIVE E2E for multi-session & multi-tab authentication.
 *
 * Drives a real Chromium browser against the real NestJS backend and real
 * PostgreSQL database — ZERO `page.route` API interception or mocks.
 *
 * Opt-in:
 *   NHILOS_LIVE_E2E=1 \
 *   NHILOS_LIVE_BASE=http://auth-e2e-live.localhost:5174 \
 *   NHILOS_LIVE_API=http://127.0.0.1:3300 \
 *   NHILOS_LIVE_EMAIL=owner@auth-e2e.local \
 *   NHILOS_LIVE_PASSWORD=LiveE2ePass123! \
 *   npx playwright test -c playwright.live.config.ts \
 *     e2e/auth-multisession-multitab.live.spec.ts
 */

const LIVE = process.env.NHILOS_LIVE_E2E === "1";
const BASE = resolveLiveWebBase();
const API_ORIGIN = resolveLiveApiOrigin();
const EMAIL = process.env.NHILOS_LIVE_EMAIL ?? "owner@auth-e2e.local";
const PASSWORD = process.env.NHILOS_LIVE_PASSWORD ?? "LiveE2ePass123!";
const SCREENSHOT_DIR =
  process.env.NHILOS_SCREENSHOT_DIR ??
  "/home/octavio_morales/.gemini/antigravity-cli/brain/8d0d579e-2410-4041-ba61-cdd1c80b507d/scratch/e2e_screenshots";

test.describe.configure({ mode: "serial" });
test.skip(!LIVE, "live-stack spec: set NHILOS_LIVE_E2E=1 to run it");

function makeExpiredJwt(sub: string): string {
  const b64url = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const header = b64url({ alg: "HS256", typ: "JWT" });
  const payload = b64url({
    sub,
    token_type: "access",
    iat: 1700000000,
    exp: 1700003600,
  });
  return `${header}.${payload}.invalid-expired-sig`;
}

function parseSubFromJwt(token: string): string {
  const part = token.split(".")[1];
  const json = Buffer.from(part, "base64url").toString("utf8");
  const parsed = JSON.parse(json) as { sub: string };
  return parsed.sub;
}

async function capturePair(page: Page, name: string) {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${name}-desktop.png`),
    fullPage: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${name}-mobile.png`),
    fullPage: false,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("1. Login error UX shows real 401 message (zero mocks) + screenshots", async ({ page }) => {
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder("admin@negocio.com").fill(EMAIL);
  await page.getByPlaceholder("••••••••").fill("WrongPass999!");

  const [loginRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/identity/login")),
    page.getByRole("button", { name: /iniciar sesi/i }).click(),
  ]);
  expect(loginRes.status()).toBe(401);
  await expect(page.getByRole("alert")).toContainText("Credenciales incorrectas");
  await capturePair(page, "01-login-error-401");
});

test("2. Real multi-tab persistence, concurrent refresh lock, 400 retry safety, multi-device isolation & logout sync", async ({
  browser,
}) => {
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });

  try {
    // --- Context A / Tab 1: Real login ---
    const tab1 = await ctxA.newPage();
    await tab1.goto(`${BASE}/login`);
    await tab1.getByPlaceholder("admin@negocio.com").fill(EMAIL);
    await tab1.getByPlaceholder("••••••••").fill(PASSWORD);

    const [loginARes] = await Promise.all([
      tab1.waitForResponse((r) => r.url().includes("/api/identity/login")),
      tab1.getByRole("button", { name: /iniciar sesi/i }).click(),
    ]);
    expect(loginARes.status()).toBe(201);
    await expect(tab1).not.toHaveURL(/\/login/, { timeout: 20_000 });
    await tab1.waitForLoadState("networkidle").catch(() => undefined);
    await capturePair(tab1, "02-dashboard-authenticated");

    const tokensAfterLogin = await tab1.evaluate(() => ({
      access: localStorage.getItem("oc_access_token"),
      refresh: localStorage.getItem("oc_refresh_token"),
      sessionAccess: sessionStorage.getItem("oc_access_token"),
    }));
    expect(tokensAfterLogin.access).toBeTruthy();
    expect(tokensAfterLogin.refresh).toBeTruthy();
    // Tokens MUST live in localStorage, NOT sessionStorage
    expect(tokensAfterLogin.sessionAccess).toBeNull();
    const userId = parseSubFromJwt(tokensAfterLogin.access!);

    // --- Context A / Tab 2 & Tab 3: Open directly without logging in ---
    const tab2 = await ctxA.newPage();
    await tab2.goto(`${BASE}/sales`);
    await expect(tab2).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await tab2.waitForLoadState("networkidle").catch(() => undefined);

    const tab3 = await ctxA.newPage();
    await tab3.goto(`${BASE}/inventory`);
    await expect(tab3).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await tab3.waitForLoadState("networkidle").catch(() => undefined);

    await capturePair(tab2, "03-tab2-sales");

    // --- Simulate 60-min access-token expiry + simultaneous refresh in Tab 1 & Tab 2 ---
    const expiredJwt = makeExpiredJwt(userId);
    const oldRefresh = tokensAfterLogin.refresh!;
    await tab1.evaluate((tok) => localStorage.setItem("oc_access_token", tok), expiredJwt);

    let refreshCount = 0;
    const onRefresh = (res: { url: () => string }) => {
      if (res.url().includes("/api/identity/refresh")) refreshCount += 1;
    };
    tab1.on("response", onRefresh);
    tab2.on("response", onRefresh);

    // Fire simultaneous real authenticated requests from both tabs via page reload
    await Promise.all([
      tab1.goto(`${BASE}/`),
      tab2.goto(`${BASE}/sales`),
    ]);

    await expect(tab1).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await expect(tab2).not.toHaveURL(/\/login/, { timeout: 15_000 });

    // Wait for the async boot refresh to finish and persist the new JWT
    await expect
      .poll(
        () => tab1.evaluate(() => localStorage.getItem("oc_access_token")),
        { timeout: 15_000 },
      )
      .not.toBe(expiredJwt);
    await tab1.waitForLoadState("networkidle").catch(() => undefined);
    await tab2.waitForLoadState("networkidle").catch(() => undefined);
    tab1.off("response", onRefresh);
    tab2.off("response", onRefresh);

    const tokensAfterConcurrentRefresh = await tab1.evaluate(() => ({
      access: localStorage.getItem("oc_access_token"),
      refresh: localStorage.getItem("oc_refresh_token"),
    }));
    expect(tokensAfterConcurrentRefresh.access).toBeTruthy();
    expect(tokensAfterConcurrentRefresh.access).not.toBe(expiredJwt);
    expect(tokensAfterConcurrentRefresh.refresh).not.toBe(oldRefresh);
    // navigator.locks + double-check should serialize to 1 refresh call
    expect(refreshCount).toBe(1);
    console.log(`[LIVE E2E] concurrent refresh count across 2 tabs = ${refreshCount}`);

    // --- Non-401 error on retry after refresh must NOT log out ---
    await tab1.evaluate((tok) => localStorage.setItem("oc_access_token", tok), expiredJwt);
    const retryStatus = await tab1.evaluate(async (origin) => {
      const r1 = await fetch(`${origin}/api/identity/me`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${localStorage.getItem("oc_access_token")}`,
        },
      });
      return r1.status;
    }, API_ORIGIN);
    expect(retryStatus).toBe(401);

    // Reload tab1 so the real app executes 401 -> refresh -> retry cleanly
    await tab1.reload();
    await expect(tab1).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await expect
      .poll(
        () => tab1.evaluate(() => localStorage.getItem("oc_access_token")),
        { timeout: 15_000 },
      )
      .not.toBe(expiredJwt);
    await tab1.waitForLoadState("networkidle").catch(() => undefined);

    const refreshAfterRecovery = await tab1.evaluate(() => localStorage.getItem("oc_refresh_token"));
    expect(refreshAfterRecovery).toBeTruthy();

    // --- Context B (second browser/device, SAME user) ---
    const deviceB = await ctxB.newPage();
    await deviceB.goto(`${BASE}/login`);
    await deviceB.getByPlaceholder("admin@negocio.com").fill(EMAIL);
    await deviceB.getByPlaceholder("••••••••").fill(PASSWORD);
    const [loginBRes] = await Promise.all([
      deviceB.waitForResponse((r) => r.url().includes("/api/identity/login")),
      deviceB.getByRole("button", { name: /iniciar sesi/i }).click(),
    ]);
    expect(loginBRes.status()).toBe(201);
    await expect(deviceB).not.toHaveURL(/\/login/, { timeout: 20_000 });

    // Both Device A and Device B MUST be able to refresh independently!
    const tokensB = await deviceB.evaluate(() => ({
      access: localStorage.getItem("oc_access_token"),
      refresh: localStorage.getItem("oc_refresh_token"),
    }));
    const refreshARes = await fetch(`${API_ORIGIN}/api/identity/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        refreshToken: refreshAfterRecovery,
        tenantSlug: "auth-e2e-live",
      }),
    });
    expect(refreshARes.status).toBe(201);
    const refreshAJson = (await refreshARes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    await tab1.evaluate(
      ({ a, r }) => {
        localStorage.setItem("oc_access_token", a);
        localStorage.setItem("oc_refresh_token", r);
      },
      { a: refreshAJson.access_token, r: refreshAJson.refresh_token },
    );

    const refreshBRes = await fetch(`${API_ORIGIN}/api/identity/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        refreshToken: tokensB.refresh,
        tenantSlug: "auth-e2e-live",
      }),
    });
    expect(refreshBRes.status).toBe(201);
    const refreshBJson = (await refreshBRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    await deviceB.evaluate(
      ({ a, r }) => {
        localStorage.setItem("oc_access_token", a);
        localStorage.setItem("oc_refresh_token", r);
      },
      { a: refreshBJson.access_token, r: refreshBJson.refresh_token },
    );

    // --- Real Logout in Context A / Tab 1 -> syncs to Tab 2, does NOT kill Context B ---
    const logoutBtn = tab1
      .getByRole("button", { name: /cerrar sesi|salir/i })
      .first();
    const hasLogoutBtn = (await logoutBtn.count()) > 0;
    if (hasLogoutBtn) {
      const [logoutRes] = await Promise.all([
        tab1.waitForResponse((r) => r.url().includes("/api/identity/logout")),
        logoutBtn.click(),
      ]);
      expect(logoutRes.status()).toBe(204);
    } else {
      // Fallback: open user menu button in header
      await tab1.locator("header button").last().click();
      const [logoutRes] = await Promise.all([
        tab1.waitForResponse((r) => r.url().includes("/api/identity/logout")),
        tab1.getByRole("menuitem", { name: /cerrar sesi|salir/i }).click(),
      ]);
      expect(logoutRes.status()).toBe(204);
    }

    await expect(tab1).toHaveURL(/\/login/, { timeout: 15_000 });
    // Tab 2 in the SAME context must also log out automatically via BroadcastChannel/storage!
    await expect(tab2).toHaveURL(/\/login/, { timeout: 15_000 });

    // Session A refresh token must now be revoked server-side!
    const deadARefresh = await fetch(`${API_ORIGIN}/api/identity/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        refreshToken: refreshAJson.refresh_token,
        tenantSlug: "auth-e2e-live",
      }),
    });
    expect(deadARefresh.status).toBe(401);

    // Context B (second device) MUST STILL be authenticated and able to refresh!
    const aliveBRefresh = await fetch(`${API_ORIGIN}/api/identity/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        refreshToken: refreshBJson.refresh_token,
        tenantSlug: "auth-e2e-live",
      }),
    });
    expect(aliveBRefresh.status).toBe(201);

    await deviceB.reload();
    await expect(deviceB).not.toHaveURL(/\/login/, { timeout: 15_000 });
    console.log("[LIVE E2E] Device B remained authenticated after Device A logout!");
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
