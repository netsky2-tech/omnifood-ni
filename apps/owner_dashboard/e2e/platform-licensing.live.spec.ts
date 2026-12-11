import { expect, test } from "@playwright/test";

const PLATFORM_EMAIL = "e2e-platform@nhilospos.com";
const PLATFORM_PASSWORD = "PlatformE2E#2026!";

test.describe("Platform Backoffice Offline Licensing & Custody Live E2E (#1008 Slice 2)", () => {
  test("manages offline license status, hardware custody, audit history, and persists across reload", async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const tenantName = `Cafe Lic ${suffix}`;
    const ownerEmail = `owner-lic-${suffix}@nhilospos.com`;

    // 1. Login to Platform Control Plane
    await page.goto("http://localhost:5174/platform/login");
    await page.getByLabel("Correo electrónico").fill(PLATFORM_EMAIL);
    await page.getByLabel("Contraseña").fill(PLATFORM_PASSWORD);
    await page
      .getByRole("button", { name: "Ingresar al Control Plane" })
      .click();
    await expect(page).toHaveURL(/\/platform\/tenants$/);

    // 2. Create a new tenant
    await page.getByRole("link", { name: "Nuevo comercio" }).first().click();
    await page.getByLabel("Nombre del comercio").fill(tenantName);
    await page.getByLabel("Nombre completo").fill("Dueño Licencia E2E");
    await page.getByLabel("Correo electrónico").fill(ownerEmail);
    await page.getByLabel("Contraseña temporal").fill("OwnerPass#2026!");
    await page.getByLabel("PIN de 6 dígitos").fill("123456");
    await page.getByLabel("Plan contratado").selectOption("OPERACION");
    await page.getByRole("button", { name: "Crear comercio" }).click();

    await expect(page).toHaveURL(/\/platform\/tenants\/[0-9a-f-]+$/);
    await expect(page.getByRole("heading", { name: tenantName })).toBeVisible();

    // Verify real #1008 summary replaced old placeholders
    await expect(page.getByText("(15d)")).toBeVisible();
    await expect(page.getByText("BYOD por defecto")).toBeVisible();

    // 3. Open "Licencia y hardware" tab and suspend license
    await page.getByRole("tab", { name: /Licencia y hardware/ }).click();
    await page.getByLabel("Estado de licencia").selectOption("SUSPENDED");
    await expect(
      page.getByText("Corte por morosidad (invariante DGI)"),
    ).toBeVisible();
    await page
      .getByLabel("Motivo del cambio de licencia (obligatorio)")
      .fill("Mora de prueba live E2E");
    await page
      .getByRole("button", { name: "Actualizar estado de licencia" })
      .click();

    await expect(
      page.getByText(
        "Estado de licencia offline actualizado y registrado en auditoría.",
      ),
    ).toBeVisible();
    await expect(page.getByText("v2")).toBeVisible();

    // 4. Register a LOANED terminal in custody
    await page.getByLabel("ID de terminal").fill("term-q80-live");
    await page.getByLabel("Modalidad de tenencia").selectOption("LOANED");
    await page.getByLabel("Número de serie").fill("SN-Q80-LIVE");
    await page.getByLabel("Modelo de equipo").fill("MIRAY Q80");
    await page
      .getByLabel("Motivo de registro / cambio (obligatorio)")
      .fill("Entrega Q80 en comodato live E2E");
    await page
      .getByRole("button", { name: "Guardar custodia de terminal" })
      .click();

    await expect(
      page.getByText("Custodia actualizada para la terminal term-q80-live."),
    ).toBeVisible();
    await expect(page.getByText("term-q80-live").first()).toBeVisible();
    await expect(page.getByText("MIRAY Q80 · SN-Q80-LIVE")).toBeVisible();
    await expect(page.getByText(/Comodato: 1/)).toBeVisible();

    // 5. Verify append-only audit history entries
    await expect(page.getByText("Mora de prueba live E2E")).toBeVisible();
    await expect(
      page.getByText("Entrega Q80 en comodato live E2E"),
    ).toBeVisible();

    // 6. Reload page and confirm persistence from PostgreSQL
    await page.reload();
    await expect(page.getByText("Suspendida").first()).toBeVisible();
    await expect(page.getByText(/Comodato: 1/)).toBeVisible();
  });
});
