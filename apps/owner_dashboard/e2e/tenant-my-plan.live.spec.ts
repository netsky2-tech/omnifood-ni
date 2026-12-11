import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3300/api";
const PLATFORM_EMAIL = "e2e-platform@nhilospos.com";
const PLATFORM_PASSWORD = "PlatformE2E#2026!";

const TENANT_SLUG = "myplan-e2e";
const OWNER_EMAIL = "owner-myplan@nhilospos.com";
const OWNER_PASSWORD = "OwnerMyPlan#2026!";

async function ensureMyPlanTenantWithOverride() {
  const loginRes = await fetch(`${API_BASE}/platform/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: PLATFORM_EMAIL,
      password: PLATFORM_PASSWORD,
    }),
  });
  if (!loginRes.ok) {
    throw new Error(`Platform login failed: ${loginRes.status}`);
  }
  const { access_token: token } = (await loginRes.json()) as {
    access_token: string;
  };

  const listRes = await fetch(
    `${API_BASE}/platform/tenants?search=${TENANT_SLUG}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const listData = (await listRes.json()) as {
    items: Array<{ id: string; slug: string }>;
  };

  let tenantId = listData.items.find((t) => t.slug === TENANT_SLUG)?.id;

  if (!tenantId) {
    const createRes = await fetch(`${API_BASE}/platform/tenants`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: "Comercio Mi Plan E2E",
        slug: TENANT_SLUG,
        owner_name: "Dueño Mi Plan",
        owner_email: OWNER_EMAIL,
        owner_password: OWNER_PASSWORD,
        owner_pin: "123456",
        plan_code: "OPERACION",
      }),
    });
    if (!createRes.ok) {
      throw new Error(`Tenant create failed: ${createRes.status}`);
    }
    const created = (await createRes.json()) as { tenant: { id: string } };
    tenantId = created.tenant.id;
  }

  const detailRes = await fetch(`${API_BASE}/platform/tenants/${tenantId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const detail = (await detailRes.json()) as {
    active_overrides: Array<{ capabilityKey: string }>;
  };

  if (
    !detail.active_overrides.some(
      (ov) => ov.capabilityKey === "limits.terminals",
    )
  ) {
    await fetch(`${API_BASE}/platform/tenants/${tenantId}/overrides`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        capability_key: "limits.terminals",
        value_json: { limit: 6 },
        expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
        reason: "Ampliación temporal verificada en E2E",
      }),
    });
  }
}

test.describe("Owner Dashboard Mi plan y módulos Live E2E (#1009 Slice 4)", () => {
  test("owner logs in on tenant subdomain, navigates to Mi plan via sidebar, and views plan, quota usage and active overrides read-only", async ({
    page,
  }) => {
    await ensureMyPlanTenantWithOverride();

    // 1. Navigate to tenant login on subdomain http://myplan-e2e.localhost:5174/login
    await page.goto(`http://${TENANT_SLUG}.localhost:5174/login`);
    await page.getByLabel(/Correo/i).fill(OWNER_EMAIL);
    await page.getByRole("textbox", { name: "Contraseña" }).fill(OWNER_PASSWORD);
    await page.getByRole("button", { name: /Iniciar sesión/i }).click();

    await expect(page).not.toHaveURL(/\/login$/);

    // 2. Click "Mi plan" in the sidebar
    await page.getByRole("link", { name: "Mi plan" }).click();
    await expect(page).toHaveURL(/\/plan$/);

    // 3. Verify read-only plan, quota usage, and active override
    await expect(
      page.getByRole("heading", { name: "Mi plan y módulos" }),
    ).toBeVisible();
    await expect(page.getByText("Plan Operación")).toBeVisible();
    await expect(page.getByTestId("plan-quotas-usage")).toBeVisible();
    await expect(
      page.getByTestId("plan-quotas-usage").getByText("Cuentas de propietario"),
    ).toBeVisible();
    await expect(page.getByText("Excepciones autorizadas")).toBeVisible();
    await expect(
      page.getByText("Ampliación temporal verificada en E2E"),
    ).toBeVisible();
  });
});
