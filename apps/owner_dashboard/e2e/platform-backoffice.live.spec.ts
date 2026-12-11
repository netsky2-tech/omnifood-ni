import { expect, test } from "@playwright/test";

const PLATFORM_EMAIL = "e2e-platform@nhilospos.com";
const PLATFORM_PASSWORD = "PlatformE2E#2026!";

test.describe("Platform Backoffice Live Browser E2E (#1009 Slice 3)", () => {
  test("navigates real UI end-to-end: login, guided tenant creation, plan preview & upgrade, override grant/revoke, audit history, and logout", async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const tenantName = `Cafe E2E ${suffix}`;
    const ownerEmail = `owner-e2e-${suffix}@nhilospos.com`;

    // 1. Login on /platform/login (works on any host, no tenant subdomain required)
    await page.goto("http://localhost:5174/platform/login");
    await expect(
      page.getByRole("heading", { name: "Backoffice de Plataforma" }),
    ).toBeVisible();

    await page.getByLabel("Correo electrónico").fill(PLATFORM_EMAIL);
    await page.getByLabel("Contraseña").fill(PLATFORM_PASSWORD);
    await page
      .getByRole("button", { name: "Ingresar al Control Plane" })
      .click();

    await expect(page).toHaveURL(/\/platform\/tenants$/);
    await expect(
      page.getByRole("heading", { name: "Cartera de comercios" }),
    ).toBeVisible();

    // 2. Navigate to "Nuevo comercio" via UI link and create tenant atomically
    await page.getByRole("link", { name: "Nuevo comercio" }).first().click();
    await expect(page).toHaveURL(/\/platform\/tenants\/new$/);

    await page.getByLabel("Nombre del comercio").fill(tenantName);
    await page.getByLabel("Nombre completo").fill("Dueño E2E");
    await page.getByLabel("Correo electrónico").fill(ownerEmail);
    await page.getByLabel("Contraseña temporal").fill("OwnerPass#2026!");
    await page.getByLabel("PIN de 6 dígitos").fill("123456");

    // #997: Plan starts unselected; select ESENCIAL explicitly and verify live preview
    const planSelect = page.getByLabel("Plan contratado");
    await expect(planSelect).toHaveValue("");
    await planSelect.selectOption("ESENCIAL");
    await expect(page.getByText(/Capacidades habilitadas/)).toBeVisible();

    await page.getByRole("button", { name: "Crear comercio" }).click();

    // Redirects to the newly created tenant detail page
    await expect(page).toHaveURL(/\/platform\/tenants\/[0-9a-f-]+$/);
    await expect(page.getByRole("heading", { name: tenantName })).toBeVisible();

    // 3. Preview & apply subscription upgrade ESENCIAL -> PRO
    await page.getByLabel("Plan comercial").selectOption("PRO");
    await page
      .getByRole("button", { name: "Vista previa de cambios" })
      .click();
    await expect(page.getByText("+ promotions", { exact: true })).toBeVisible();

    await page
      .getByLabel("Motivo del cambio (obligatorio)")
      .fill("Upgrade E2E en navegador vivo");
    await page
      .getByRole("button", { name: "Aplicar cambio de suscripción" })
      .click();
    await expect(
      page.getByText("Suscripción actualizada y registrada en auditoría."),
    ).toBeVisible();

    // 4. Overrides tab: grant limits.terminals = 8, verify it appears, then revoke it
    await page.getByRole("tab", { name: /Excepciones temporales/ }).click();
    await page.getByLabel("Capacidad").selectOption("limits.terminals");
    await page.getByLabel("Nuevo límite").fill("8");
    await page
      .getByLabel("Motivo (obligatorio)")
      .fill("Excepción temporal de terminales E2E");
    await page.getByRole("button", { name: "Conceder excepción" }).click();

    await expect(
      page.getByText("Excepción concedida sobre limits.terminals."),
    ).toBeVisible();
    await expect(page.getByText("Límite: 8")).toBeVisible();

    await page.getByRole("button", { name: "Revocar excepción" }).click();
    await page
      .getByLabel("Motivo de revocación (obligatorio)")
      .fill("Fin de prueba E2E");
    await page.getByRole("button", { name: "Confirmar revocación" }).click();

    await expect(
      page.getByText("Excepción revocada sobre limits.terminals."),
    ).toBeVisible();

    // 5. Audit history tab: verify immutable plan and override entries
    await page.getByRole("tab", { name: /Historial de auditoría/ }).click();
    await expect(
      page.getByText("Upgrade E2E en navegador vivo"),
    ).toBeVisible();
    await expect(
      page.getByText("Excepción temporal de terminales E2E"),
    ).toBeVisible();

    // 6. Verify directory search finds the new tenant
    await page.getByRole("link", { name: "Comercios" }).first().click();
    await expect(page).toHaveURL(/\/platform\/tenants$/);
    await page.getByLabel("Buscar comercio").fill(tenantName);
    await expect(page.getByText(tenantName).first()).toBeVisible();

    // 7. Logout redirects to /platform/login
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/platform\/login$/);
  });
});
