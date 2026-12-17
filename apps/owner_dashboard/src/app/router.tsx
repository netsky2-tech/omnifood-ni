import { createBrowserRouter, Navigate, Outlet } from "react-router-dom";
import { AuthGate } from "@/app/auth-gate";
import { AppLayout } from "@/app/layout/app-layout";
import { ProtectedRoute } from "@/app/protected-route";
import { SuspenseWrapper } from "@/app/layout/page-loader";
import { lazyWithRetry } from "@/lib/lazy-with-retry";

const PlatformLoginPage = lazyWithRetry(() =>
  import("@/features/platform/platform-login-page").then((m) => ({
    default: m.PlatformLoginPage,
  })),
);
const PlatformAuthGate = lazyWithRetry(() =>
  import("@/features/platform/platform-auth-gate").then((m) => ({
    default: m.PlatformAuthGate,
  })),
);
const PlatformLayout = lazyWithRetry(() =>
  import("@/features/platform/platform-layout").then((m) => ({
    default: m.PlatformLayout,
  })),
);
const PlatformTenantsPage = lazyWithRetry(() =>
  import("@/features/platform/platform-tenants-page").then((m) => ({
    default: m.PlatformTenantsPage,
  })),
);
const PlatformTenantCreatePage = lazyWithRetry(() =>
  import("@/features/platform/platform-tenant-create-page").then((m) => ({
    default: m.PlatformTenantCreatePage,
  })),
);
const PlatformTenantDetailPage = lazyWithRetry(() =>
  import("@/features/platform/platform-tenant-detail-page").then((m) => ({
    default: m.PlatformTenantDetailPage,
  })),
);

const LoginPage = lazyWithRetry(() =>
  import("@/features/auth/login-page").then((m) => ({ default: m.LoginPage })),
);
const DashboardPage = lazyWithRetry(() =>
  import("@/features/dashboard/dashboard-page").then((m) => ({ default: m.DashboardPage })),
);
const SalesPage = lazyWithRetry(() =>
  import("@/features/sales/sales-page").then((m) => ({ default: m.SalesPage })),
);
const CashPage = lazyWithRetry(() =>
  import("@/features/cash/cash-page").then((m) => ({ default: m.CashPage })),
);
const AuditPage = lazyWithRetry(() =>
  import("@/features/audit/audit-page").then((m) => ({ default: m.AuditPage })),
);
const KardexPage = lazyWithRetry(() =>
  import("@/features/kardex/kardex-page").then((m) => ({ default: m.KardexPage })),
);
const InventoryPage = lazyWithRetry(() =>
  import("@/features/inventory/inventory-page").then((m) => ({ default: m.InventoryPage })),
);
const DishMarginsPage = lazyWithRetry(() =>
  import("@/features/inventory/dish-margins-page").then((m) => ({ default: m.DishMarginsPage })),
);
const FiscalPage = lazyWithRetry(() =>
  import("@/features/fiscal/fiscal-page").then((m) => ({ default: m.FiscalPage })),
);
const CatalogPage = lazyWithRetry(() =>
  import("@/features/catalog/catalog-page").then((m) => ({ default: m.CatalogPage })),
);
const ProductPage = lazyWithRetry(() =>
  import("@/features/catalog/product-page").then((m) => ({ default: m.ProductPage })),
);
const PromotionsPage = lazyWithRetry(() =>
  import("@/features/promotions/promotions-page").then((m) => ({ default: m.PromotionsPage })),
);
const VouchersPage = lazyWithRetry(() =>
  import("@/features/vouchers/vouchers-page").then((m) => ({ default: m.VouchersPage })),
);
const ModifiersPage = lazyWithRetry(() =>
  import("@/features/modifiers/modifiers-page").then((m) => ({ default: m.ModifiersPage })),
);
const RecipesPage = lazyWithRetry(() =>
  import("@/features/recipes/recipes-page").then((m) => ({ default: m.RecipesPage })),
);
const UsersPage = lazyWithRetry(() =>
  import("@/features/users/users-page").then((m) => ({ default: m.UsersPage })),
);
const SettingsPage = lazyWithRetry(() =>
  import("@/features/settings/settings-page").then((m) => ({ default: m.SettingsPage })),
);
const MyPlanPage = lazyWithRetry(() =>
  import("@/features/entitlements/my-plan-page").then((m) => ({ default: m.MyPlanPage })),
);
const MenuQrPage = lazyWithRetry(() =>
  import("@/features/menu-qr/menu-qr-page").then((m) => ({ default: m.MenuQrPage })),
);
const CustomersPage = lazyWithRetry(() =>
  import("@/features/customers/customers-page").then((m) => ({ default: m.CustomersPage })),
);
const LoyaltyPage = lazyWithRetry(() =>
  import("@/features/loyalty/loyalty-page").then((m) => ({ default: m.LoyaltyPage })),
);
const DevicesPage = lazyWithRetry(() =>
  import("@/features/devices/devices-page").then((m) => ({ default: m.DevicesPage })),
);
const NotFoundPage = lazyWithRetry(() =>
  import("@/app/not-found-page").then((m) => ({ default: m.NotFoundPage })),
);

import { ROUTE_ROLE_PERMISSIONS } from "@/lib/rbac";

export const router = createBrowserRouter([
  {
    path: "/platform/login",
    element: (
      <SuspenseWrapper>
        <PlatformLoginPage />
      </SuspenseWrapper>
    ),
  },
  {
    path: "/platform",
    element: (
      <SuspenseWrapper>
        <PlatformAuthGate>
          <PlatformLayout />
        </PlatformAuthGate>
      </SuspenseWrapper>
    ),
    children: [
      {
        index: true,
        element: <Navigate to="/platform/tenants" replace />,
      },
      {
        path: "tenants",
        element: (
          <SuspenseWrapper>
            <PlatformTenantsPage />
          </SuspenseWrapper>
        ),
      },
      {
        path: "tenants/new",
        element: (
          <SuspenseWrapper>
            <PlatformTenantCreatePage />
          </SuspenseWrapper>
        ),
      },
      {
        path: "tenants/:tenantId",
        element: (
          <SuspenseWrapper>
            <PlatformTenantDetailPage />
          </SuspenseWrapper>
        ),
      },
    ],
  },
  {
    element: (
      <AuthGate>
        <Outlet />
      </AuthGate>
    ),
    children: [
      {
        path: "/login",
        element: (
          <SuspenseWrapper>
            <LoginPage />
          </SuspenseWrapper>
        ),
      },
      {
        path: "/",
        element: <AppLayout />,
        children: [
      {
        index: true,
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/"]}>
            <SuspenseWrapper>
              <DashboardPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "sales",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/sales"]}>
            <SuspenseWrapper>
              <SalesPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "cash",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/cash"]}>
            <SuspenseWrapper>
              <CashPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "audit",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/audit"]}>
            <SuspenseWrapper>
              <AuditPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "kardex",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/kardex"]}>
            <SuspenseWrapper>
              <KardexPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "inventory",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/inventory"]}>
            <SuspenseWrapper>
              <InventoryPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "dish-margins",
        element: (
          <ProtectedRoute
            requiredRoles={ROUTE_ROLE_PERMISSIONS["/dish-margins"]}
          >
            <SuspenseWrapper>
              <DishMarginsPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "fiscal",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/fiscal"]}>
            <SuspenseWrapper>
              <FiscalPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "catalog",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/catalog"]}>
            <SuspenseWrapper>
              <CatalogPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "products",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/products"]}>
            <SuspenseWrapper>
              <ProductPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "promotions",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/promotions"]}>
            <SuspenseWrapper>
              <PromotionsPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "vouchers",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/vouchers"]}>
            <SuspenseWrapper>
              <VouchersPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "modifiers",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/modifiers"]}>
            <SuspenseWrapper>
              <ModifiersPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "recipes",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/recipes"]}>
            <SuspenseWrapper>
              <RecipesPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "users",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/users"]}>
            <SuspenseWrapper>
              <UsersPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "customers",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/customers"]}>
            <SuspenseWrapper>
              <CustomersPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "loyalty",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/loyalty"]}>
            <SuspenseWrapper>
              <LoyaltyPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "settings",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/settings"]}>
            <SuspenseWrapper>
              <SettingsPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "plan",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/plan"]}>
            <SuspenseWrapper>
              <MyPlanPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "menu-qr",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/menu-qr"]}>
            <SuspenseWrapper>
              <MenuQrPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "devices",
        element: (
          <ProtectedRoute requiredRoles={ROUTE_ROLE_PERMISSIONS["/devices"]}>
            <SuspenseWrapper>
              <DevicesPage />
            </SuspenseWrapper>
          </ProtectedRoute>
        ),
      },
      {
        path: "*",
        element: (
          <SuspenseWrapper>
            <NotFoundPage />
          </SuspenseWrapper>
        ),
      },
    ],
  },
    ],
  },
]);
