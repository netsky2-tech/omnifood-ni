# POS UI/UX Polish — Purchases, Modifiers, Inventory Hub & Cart

Feature: `fix/pos-inventory-uiux-polish` (independent branch from `main`, complementary to PR #1199). Resolves all 6 UI/UX findings from the live S23 audit during Batch 1 P0 verification.

## Design approach (responsive across all devices/dimensions)
Uses standard Flutter responsive primitives only (`Expanded`, `SafeArea`, `Row` + `Expanded`, `softWrap: false`, `ListTile.trailing`, concise copy) — zero device-specific hardcoding. Verified without overflow at `360×640`, `800×1280`, `1280×800` (widget tests) and live on Samsung Galaxy S23 (`1080×2316`).

## Specs / Changes
- **S1 (`Registro de Compras` — Spanish label):** `'Fiscal authorization code'` → `'Código fiscal (opcional)'` (input) and `'Código de autorización fiscal'` (`Revisión` summary).
- **S2 (`Registro de Compras` — post-submit reset + confirmation):** After `recordPurchase()` succeeds, clears `invoiceNumber`, `fiscalAuthorizationCode`, `quantity`, `unitCost`, `lotCode`, resets batch dates, and shows a floating `SnackBar` (`Compra <FAC> registrada (CPP <cpp>).`) to prevent accidental double-entry.
- **S3 (`Registro de Compras` — sticky footer):** Moves `REGISTRAR COMPRA` into a sticky `SafeArea(top: false)` footer with top divider so it never clips behind the scroll/gesture edge.
- **S4 (Modifier modal — price wrapping):** Uses `ListTileControlAffinity.trailing`, compact `contentPadding`, and `Row` (`Expanded(name)` + `softWrap: false` price delta) so `+C$ 25` never splits awkwardly across lines.
- **S5 (`Inventario` hub — navigation affordance):** Moves arrow from `leading` (`Icons.arrow_outward`) to `trailing` (`Icons.chevron_right` / `Icons.lock_outline`) for clean left-aligned typography.
- **S6 (`Carrito` — label truncation):** Shortens `'Código de promoción'` → `'Código promo'` and `'Vale / cupón de evento'` → `'Vale / cupón'` so neither truncates with `...`.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | N/A | Pure Flutter POS UI/UX changes; zero backend modifications. |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | Pure Flutter POS UI/UX changes; zero Owner Dashboard modifications. |
| POS — dispositivo físico S23 (`lib/main.dart`, `com.nhilos.pos_app`) | sí | Rebuilt and installed on SM-S918B (`R5CWB2LQJDJ`). Live screenshots verified: **Modificadores** (`+C$ 25` / `+C$ 30` single-line right-aligned), **Carrito** (`Código promo` and `Vale / cupón` unclipped), **Inventario** (left-aligned titles + trailing `>` chevrons), **Registro de Compras** (`Código fiscal (opcional)` unclipped, sticky `REGISTRAR COMPRA` above gesture bar, and after submitting `FAC-UX-S23`: form cleared + floating `SnackBar: "Compra FAC-UX-S23 registrada (CPP 55.0000)."`). |

## Automated verification
- `flutter test --concurrency=2 test/ui/features/inventory/purchases/purchase_view_test.dart test/ui/features/inventory/purchases/purchase_view_model_test.dart test/ui/features/sales/product_options_modifier_effect_test.dart`: **44/44 PASS** (includes `360×640`, `800×1280`, and `1280×800` responsive overflow checks).
- Re-run after label shortening (`Código fiscal (opcional)`): `purchase_view_test.dart`: **11/11 PASS**.
- `flutter analyze` on all 3 modified files: **No issues found**.
- `flutter build apk --debug`: **PASS**.
