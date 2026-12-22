# Agent Guidelines: OmniFood NI

This document provides essential context and instructions for AI agents working on the **OmniFood NI** project. OmniFood NI is a Retail-as-a-Service (RaaS) platform designed for the Nicaraguan market, specifically targeting Food Parks and high-rotation retail environments.

## 🚀 Project Vision & Core Constraints

- **Offline-First or Muerte**: The system must be fully operational without internet connectivity. Local SQLite is the **Source of Truth**; the cloud is an eventually consistent mirror.
- **DGI Compliance (Nicaragua)**: Strict adherence to **Disposición Técnica No. 09-2007** (*La Gaceta No. 134, 2007-07-16* — ordinals SEGUNDO 1.4/1.6/1.7/1.8/1.10, TERCERO 3.3/3.4, CUARTO, QUINTO, SÉPTIMO), **LCT** Arts. 124/143.3/148, **Reglamento LCT** Arts. 100.1/g & 101, **CTr (Ley 562)** Arts. 103/127/129/137, and **Ley Monetaria** Arts. 1 & 3 — see canonical reference **`docs/DGI/dgi_marco_normativo_dt09_2007.md`** (`DGI-01`..`DGI-11`). Invoices **MUST NOT** be deleted; same-day cancellations only (`is_canceled` with `ANULADO` legend); cross-day reversals require a Credit Note reversing inventory discharge; sequential numbering is mandatory and never overwritten on boot; zero hardcoded fiscal literals in print/numbering paths.
- **Inventory — normative compliance is mandatory**: anything touching supplies, costs, valuation, lots/batches, counts, shrinkage or inventory reporting **MUST comply with** `docs/inventario_marco_normativo.md` (Nicaragua Ley 822 art. 44, its Reglamento art. 33, NIC 2 §23-25). That document separates **NORMA** (binding), **PRACTICE** and **OUR DECISION**, and lists the binding requirements `R-01`..`R-07` with verbatim sources. Any change in those areas **declares which `R-nn` it touches and how it complies**; if it does not comply, it **opens a task** instead of silently ignoring the gap. Notably: valuation must never exceed the **lower of cost or market**, a valuation-method change requires **written DGI authorization recorded as evidence**, and year-end physical inventory must produce **lists signed and dated per page by the people who counted**.
- **Multi-Tenant Scalability**: Backend data isolation using PostgreSQL Row-Level Security (RLS) based on `tenant_id`.

---

## 🏗️ Architecture & Patterns

### Universal Principles
- **Clean Architecture**: Strict separation of layers (`domain`, `data`, `core`, `presentation/modules`).
- **Hexagonal Architecture**: Used **ONLY** for external integrations (DGI, Banks, POS Hardware).
- **Tactic DDD**: Apply Aggregates (e.g., Sale + Items), Value Objects, and Entities to reflect business domain language.

### Application Specifics

#### Frontend POS (`apps/pos_app` - Flutter)
- **Pattern**: MVVM (Views + ViewModels using `ChangeNotifier` & `Provider`).
- **Persistence**: **Floor (SQLite)**.
- **Floor @transaction**: Methods annotated with `@transaction` in DAOs **MUST** use positional arguments. Named arguments break code generation in `.g.dart` files.
- **Immutability**: Use **Freezed** for all domain models.
- **Constraints**: Locked `analyzer: 6.4.1` in `pubspec.yaml` to resolve conflicts between Floor and Freezed.

#### Admin Backend (`apps/admin_backend` - NestJS)
- **Structure**: Feature-based modules (e.g., `sales`, `inventory`, `tenant`).
- **Persistence**: **TypeORM (PostgreSQL)**.
- **Sync Logic**: Receptor of inventory and transaction events; not a simple CRUD.

---

## 📝 Development Conventions

- **Conventional Commits**: `feat:`, `fix:`, `docs:`, `chore:`, etc.
- **Test-First (TDD)**: Meaningful logic changes must include unit/integration tests.
- **Real Zero-Mock E2E (Mandatory for every `feat:` — 100% layer coverage)**: Every new feature MUST include real end-to-end verification **without mocks** across all affected layers before opening/merging a PR:
  - **Backend (`apps/admin_backend`)**: real HTTP + PostgreSQL `.db.e2e-spec.ts` using `createMigrationBuiltSchemaFixture()`, a `NOSUPERUSER NOBYPASSRLS` runtime role, real `INestApplication` + `supertest`, real `AuthGuard` / `RolesGuard` / `CapabilitiesGuard` / `PlatformAuthGuard` / `EntitlementsService`, `ValidationPipe`, and real RLS multi-tenant isolation. Mocked controller or unit specs alone are NEVER sufficient to close a feature.
  - **POS (`apps/pos_app`)**: real local SQLite (`Floor`) + real HTTP integration tests, AND **installing the app on a physical device and navigating/executing real UI taps end-to-end** to verify the complete flow (hardware, printing ESC/POS/Sunmi/Q80/iPOS, Bluetooth/USB, offline sync, activation/onboarding, and user-facing POS screens).
  - **Owner Dashboard & Platform Backoffice (`apps/owner_dashboard`)**: contract + component tests verified against the real backend DTO/route contracts, AND **real end-to-end verification in a live browser — navigating and interacting directly with the real UI (clicks, forms, navigation, downloads)** against the running local backend + PostgreSQL (never mocks alone).
  - **Visual & Real-Interaction QA (Mandatory — NO headless-DOM-only sign-off)**:
    - **Owner Dashboard & Platform Backoffice (`apps/owner_dashboard`)**: DOM assertions alone are never sufficient. Execute the **complete real write-and-read flows** in a live browser (fill forms, submit real POST/PATCH/DELETE requests, confirm dialogs, verify persisted state after reload/re-query), capture screenshots at BOTH **desktop (`1440×900`)** and **mobile (`390×844`)** for every affected screen and modal, visually inspect every screenshot against `docs/nhilos/nhilos_backoffice_experience_standard_v1.0.md`, and fix any UI/UX, contrast, truncation, wrapping, or responsive defects before closing.
    - **POS (`apps/pos_app` — S23 físico)**: `integration_test/*_s23_hardware_e2e_test.dart` verifies real SQLite/services, AND every UI-facing change MUST also be installed and exercised in the **official app (`lib/main.dart`)** with real UI taps end-to-end on the S23 (`R5CWB2LQJDJ`), capturing real device screenshots (`adb exec-out screencap -p`), visually inspecting every affected screen for NHILOS UI/UX and responsiveness, and fixing any visual/UX defects before closing.
  - **Gate (how a feature is declared done, not optional)**: unit, component, in-memory or mocked specs NEVER substitute a real layer. Every feature ships with the three layers above covered, or with the missing layer declared. Concretely:
    - The feature document `odd/tasks/<feature>.md` MUST carry a `## E2E matrix` section (template: `odd/tasks/_TEMPLATE.md`) with one row per layer (backend / Owner Dashboard / POS), its state (`yes` / `no` / `N/A`) and the proving artifact: test path + command + observed count.
    - The PR body MUST repeat that matrix (template: `.github/PULL_REQUEST_TEMPLATE.md`). A PR that cannot fill a row writes `N/A` with a one-line reason (for example: the change has no UI surface) or `no` plus the issue that tracks it. "All green" is only claimable with the matrix filled.
    - A task whose layer is `no` is NOT done: it stays open, and the gap is named in the report — never omitted.
  - **Patterns already in the repo (copy them, do not invent)**: backend `apps/admin_backend/test/**/*.db.e2e-spec.ts` (real PostgreSQL via `createMigrationBuiltSchemaFixture()`); dashboard `apps/owner_dashboard/e2e/*.live.spec.ts` run with `npx playwright test -c playwright.live.config.ts` (real backend + real PostgreSQL + seeded tenant, opt-in via `NHILOS_LIVE_E2E=1`); POS `apps/pos_app/integration_test/*_s23_hardware_e2e_test.dart` (real Floor SQLite + real `SaleViewModel` + real widget tree, run on the physical S23).
  - **Devices**: the S23 (`SM-S918B`, serial `R5CWB2LQJDJ`) is reached from WSL2 through the Windows adb at `/mnt/c/Android/Sdk/platform-tools/adb.exe` (export `ADB_MDNS=0`). If `adb devices` is empty while the phone is plugged in, USB debugging is off or the RSA prompt was not accepted — ask the operator; never substitute a mocked run for the device layer.
- **Error Handling**: Differentiate between local persistence errors and synchronization errors.
- **Validation**: Strict input validation using NestJS Pipes (backend) and robust casting in Flutter `fromJson`.
- **Numeric & Currency Formatting (Nicaragua — Mandatory)**:
  - **Separators (`es-NI`):** thousands separator is comma `,` (`9,992.00`, `10,000`), decimal separator is period `.` (`19.00`, `0.0475`) — NEVER use period `.` for thousands (avoid `es-ES`/`es-AR` locales).
  - **Currency symbol:** always include explicit prefix (`C$ 1,234.56` for NIO, `US$ 1,234.56` for USD) — never bare financial amounts without currency context.
  - **Storage & internal calculations (4 decimals — mandatory):** Inventory quantities, unit costs, CPP/WAC, UoM conversion factors, and BCN FX rates are stored and calculated at **4 decimals** (`NUMERIC(14,4)` / `round4`) to prevent *penny drift* and valuation divergence. Never compute extensions or totals from 2-decimal truncated unit costs.
  - **UI display precision:**
    - **4 decimals** (with currency prefix and unit context): inventory unit costs & CPP in technical inventory screens (Purchases, Kardex, Recipes — e.g. `C$ 19.0010`, `C$ 0.0475 / ml`), UoM conversion factors (`453.5924`), and BCN FX rates (`36.6241`).
    - **2 decimals**: DGI invoices/DMI, sale prices, monetary line/document totals, cash close, executive reports, accounting postings (`C$ 1,234.56`), and stock list summaries (`9,992.00 g`).
  - **Implementation:** Web uses `Intl.NumberFormat('es-NI', ...)`; Flutter POS uses `apps/pos_app/lib/core/utils/ni_number_format.dart` (`NumberFormat('#,##0.00', 'en_US')` / `'#,##0.0000'`), never raw `toStringAsFixed(...)` without thousands grouping or currency prefix on financial/stock displays.

---

## ⚙️ Essential Commands

### Flutter POS
- **Code Generation**: `flutter pub run build_runner build --delete-conflicting-outputs`
- **Testing**: `flutter test`

### NestJS Backend
- **Development**: `npm run start:dev`
- **Testing**: `npm test` (Unit) / `npm run test:e2e` (E2E)
- **Lint (check-only)**: `npm run lint` / `npm run lint:check` — never mutates the tree
- **Lint (baseline ratchet, what CI runs)**: `npm run lint:ratchet` — fails on new drift and on stale entries
- **Lint (mutating)**: `npm run lint:fix` — rewrites unrelated files that carry formatting drift; issue #510

### Audio Pipeline (`scripts/audio`)
- **Install UI cues only (recommended)**: `bash scripts/audio/install_tools.sh --uisfx-only` (uisfx, ~14 MB; reuses the existing ffmpeg), then `source ~/.local/opt/nhilos-audio/env.sh`.
- **Full toolchain (optional)**: `bash scripts/audio/install_tools.sh` (adds static ffmpeg/ffprobe, ~153 MB; add `--with-real-sfx`/`--with-earshot` only if needed).
- **Validate / export cues**: `python3 -m scripts.audio.spec <spec> --summary --json` / `... --out work/cues.json`.
- **Source CC0/PDM assets**: `python3 -m scripts.audio.source_openverse fetch --query "whoosh" --role whoosh --limit 5` (Openverse anonymous limit is 20 req/min, 200/day; writes `assets/sfx/licenses.json` with `sha256`).
- **Mix + normalize**: `python3 -m scripts.audio.mixer <spec> --out <render>` (target `-14 LUFS / -1 dBTP / LRA <= 6`).
- **QA**: `python3 -m scripts.audio.qa <render> --json`.
- **Optional handoffs**: `python3 -m scripts.audio.adapters.real_sfx render <spec> --out <render>` (needs `ffprobe` + a library index) and `python3 -m scripts.audio.adapters.earshot doctor`.
- **Tests**: `python3 -m unittest discover -s scripts/audio/tests -t .`

---

## 🧠 Test Execution Limits (Mandatory on WSL2 dev hosts)

The local dev host runs WSL2 with a hard cap (12 GiB RAM + 4 GiB swap). Jest defaults to one
worker per core (11 on this machine) and each worker compiles TypeScript in memory, so a plain
`npm test` peak exceeds the cap and the **Linux OOM killer fires globally** — it does not just
kill the test run, it kills the user-session services (`engram`, `moshi-hook`) that the agent
harness depends on, which is why runs die mid-session with no useful error.

- **Backend**: `maxWorkers: 2` is pinned in `apps/admin_backend/package.json` (jest config), so
  `npm test` is already capped. Do not remove it to "speed up" local runs. CI is unaffected
  (`ubuntu-latest` has 2–4 cores; `test:db` and `test:e2e` already pass `--runInBand`).
- **Flutter**: run full suites with `flutter test --concurrency=2`, or per-directory blocks.
  Default concurrency on 12 cores is a known OOM trigger on this host.
- **Never** launch a full suite (Flutter or Jest) while subagents are still running. Each
  subagent is its own Node process; the combined peak is what crosses the cliff.
- If a run dies with `Killed`, or tools start returning no result, check `dmesg`/`/var/log/kern.log`
  for `oom-kill` before debugging the code — the code is usually fine.
- `flutter test` WebSocket load flakes (`Invalid WebSocket upgrade request`) that move between
  files per run are toolchain noise under memory pressure, not test failures: re-run the specific
  file isolated (`--concurrency=1`) before attributing them to a change.
- See `docs/devex/wsl2-memory-limits.md` for the host-side `.wslconfig` raise and how to verify it.

---

## 📚 Reference Documentation
- **Product Requirement Document**: `docs/Product_Requirement_Document.md`
- **Change History & Specs**: `openspec/`
- **Platform Guidelines**: `GEMINI.md` (root and apps)
- **Video Production Toolbox**: `docs/nhilos/content/nhilos_video_production_toolbox_v1.0.md` (HyperFrames + GSAP, Three.js, Remotion, audio pipeline, licenses, and WSL2 QA commands)

When proposing code changes, always ask: **"How does this work if the WiFi goes down?"** and **"Does this violate DGI norms?"**

## 🎨 Design & UX Standards (Mandatory)

For **any UI/UX or design-related change** in this monorepo, apply the following standards **automatically**:

- **Experience Standard**: `@docs/nhilos/nhilos_backoffice_experience_standard_v1.0.md`
- **Module Audit Template**: `@docs/nhilos/nhilos_backoffice_module_audit_template_v2.1.md`

These documents define the required design language, interaction rules, accessibility, and audit criteria for backoffice modules, dashboards, and any user-facing components in OmniFood NI. Agents must reference and adhere to them without needing explicit reminders.

## 🎬 Content & Social Production Standards (Mandatory)

For **every social piece** (Reels, TikToks, Shorts, or carousels) produced in this repository, agents MUST apply all of the following **automatically — without waiting for the user to ask**:

1. **Mandatory 2026 Marketing Audit before delivery:** Audit every piece criterion-by-criterion against `@docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` and the active weekly plan (`docs/nhilos/content/plan_semana_*.md`). Include the explicit audit table/checklist (PASS / minor observations) directly in the final delivery report.
2. **Winning Interactive Formula & Natural Dynamism (Sábado 19 / Semana 9 benchmark):**
   - **Reels (`1080×1920`, `30 fps`, `H.264`, clean export without watermarks):**
     - Giant centered scroll-stopping hook at **`frame === 0`** with **zero fade-in** and a **single dominant focal point**.
     - Delay `EarlyCtaChip` to `~f34` (`~1.13 s`, strictly `< 3 s` rule) so it never competes with `f0`.
     - **TikTok SEO:** Target keyword in `frame 0` text, `0–3 s` audio, and opening sentence of description + `3–5` specific hashtags.
     - **Natural stimulus changes every `<= 3–4 s`:** Subtle push-ins (`1.00 → 1.04`), live interactive HUD state flips synced to real hand actions/taps, and mid-beat card highlights — never monotonous, never forced unrelated interrupts.
     - **Seamless loop:** Both semantic (closing VO phrase connects into `f0`) and visual (short crossfade back to `f0`).
     - **Audio QA gate:** Full SFX cues + sidechain-ducked music bed via `scripts/audio/mixer.py`, passing `scripts/audio/qa.py` (`delivery: PASS`, `-14 LUFS`, `<= -1.0 dBTP`, `LRA <= 6.0 LU`, `silence: []`).
   - **Carousels (`8–12` slides, `4:5` `1080×1350` IG/FB + `9:16` `1080×1920` TikTok Photo Mode):**
     - Cohesive deep editorial atmosphere across **all** slides (zero harsh white jumps; subtle 2:1 isometric grid + frosted glass cards).
     - Titles `>= 48 px`, body `28–36 px`, `10–20` words/slide target, WCAG AA `>= 4.5:1` contrast, `40–60%` dark scrim over real photos.
     - Dedicated **1-screen saveable summary slide** with explicit share/save cue for DM Shares and Saves.
3. **Mandatory Raw Asset Refinement & Visual QA:** Always inspect raw shoots/photos first, pick the best variant, and refine via FFmpeg before composing:
   - Respect EXIF orientation on iPhone `.JPG` photos (do **not** double-rotate with `transpose=1`).
   - Apply tight crops to remove browser IP/URL bars, stray desk items, and dark borders; keep key labels legible.
   - Apply subtle exposure/contrast/saturation grading + mild `unsharp`, and tune clip speed (`setpts`) to remove dead air while keeping every clip longer than its beat VO.
   - Visually inspect 1 fps contact sheets and key full-res stills (`f0`, transitions, legal/UI beats, CTA) before exporting to `C:\Users\Octavio Morales\Pictures\nhilos\entregables\Semana<N>\`.
4. **Ready-to-Paste Plain-Text Copy (NO `>` blockquotes):** Always deliver separated **Instagram / Facebook** and **TikTok** copies as clean plain text **without `>` markdown blockquote prefixes** (no left bar), ready to copy and paste verbatim.
5. **Active Compliance & Claim Exclusions:**
   - Visible `"Pantalla real · negocio de ejemplo"` label on every real UI capture.
   - Never say `"Android"` in `es-NI-FedericoNeural` VO (use `"En tu celular"`).
   - Never promise physical receipt printing (`#983`), fixed public prices, `"prueba gratis"`, or `"factura electrónica"`.
   - Always cite legal rules accurately (e.g. `Ley 822 art. 44 / Regl. art. 33`, `DT 09-2007`) with `"validá siempre criterios tributarios con tu contador"`.

## 📱 Social & Content Production Standards (Mandatory)

For **any social media, video, carousel, script, brief, or marketing strategy task**, any agent MUST read and align its decisions with both the master 2026 strategy and the active weekly plan before creating or editing content:

- **Master 2026 Strategy**: `@docs/nhilos/content/estrategia_integral_marketing_digital_2026_v1.0.md` (algorithms, 0–2s anti-doomscrolling, TikTok SEO, IG carousel specs, Remotion/Three.js/FFmpeg retention rules, and SEO/GEO alignment)
- **Content System (5 Axes & Matrix)**: `@docs/nhilos/content/nhilos_content_system_v1.0.md`
- **Creative Intelligence Topology**: `@docs/nhilos/content/creative_marketing_intelligence_system_v1.0.md`
- **Active Weekly Plan**: the latest `docs/nhilos/content/plan_semana_*.md` (currently `docs/nhilos/content/plan_semana_14_al_20_dic_2026_v1.0.md`)
- **Production Toolbox (Never lock into Remotion alone)**: `@docs/nhilos/content/nhilos_video_production_toolbox_v1.0.md` — evaluate and leverage **all** available production tools per piece without forcing any tool that adds no value: **HyperFrames + GSAP** (UI highlights, kinetic cards, web overlays), **Three.js** (only when passing the 4 Isometric/3D tests), **Remotion** (batch video/still rendering), **FFmpeg** (direct cuts, native platform variants), **`image-generator` (Nano Banana)** (editorial backgrounds/props), **physical multi-device footage**, and **`scripts/audio`** (`edge-tts` + loudnorm mixer/QA).
