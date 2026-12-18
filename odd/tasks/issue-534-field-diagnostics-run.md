# Feature: #534 — Run pilot field diagnostics against the live client tenant (G3.1)

- Issue: `#534` — `[Pilot] Field queries: what to measure before implementing (dev answers already recorded)` (OPEN, `type:feature`, `priority:p1`)
- Predecessor: `odd/tasks/pilot-gate-diagnostics-531-534.md` (PR #1054 shipped `scripts/pilot/pilot_field_diagnostics.sh` + measured baselines); gate record: `odd/tasks/founder-pilot-30day-gate.md` (row `#534 Q-B1/Q-B2 (prod)`)
- Prepared 2026-12-18 for handoff: an executing agent runs the diagnostics read-only; the parent verifies the returned evidence before any doc update, issue comment or close.

## Specs

- **S1 — Authorized objective (user's request, verbatim):**
  > "Vamos a continuar con:  2. #534 — Field queries (P2 → P1): la CLI ya está entregada; el pendiente es correr el diagnóstico
  >     contra el tenant real cuando esté provisionado (G3.1). Es el otro insumo de cierre del gate, y
  >     depende de #531. y a como hicimos en la ultima sesion, solo preparame el odd y handoff con todo los detalles necesarios. Lo ejecuto en otro agente y luego te traigo el resultado para que verifiques"

- **S2 — Target tenant is the real SOHO tenant, confirmed against the live database (never assumed):**
  - The tenant that closed #531 with operational evidence: SOHO operated 2 months with RUC and complete legal data, issuing sales tickets under Cuota Fija.
  - **Verified 2026-12-18 (live-DB proof, corrected):** the real SOHO tenant is `5af6c6c9-47eb-4bed-badd-b30cd1943ad1` — slug `soho`, name `SOHO`, RUC `0011112930059D`, 98 invoices `2026-10-02` → `2026-10-30`.
  - The candidate previously recorded in repo docs (`b94b8536-e3b6-4db5-9d82-d887006756d1`, `docs/plans/sales/prueba_integral_dia_1_soho.md:295`) is **`SOHO Test Fixture`** (slug `soho-test-fixture`, RUC `J0000000000000`, 12 invoices `2026-09-22` → `2026-10-02`) in the production backup — a fixture, NOT the operating tenant. Do not confuse them.
  - Other tenants named `soho` exist in local rigs and dev (`bc3bd4dd-92bb-4cfe-883e-cb5ec97bfe94`, `e05bf002-b1d3-45f2-a46a-3592e1cc1431` slug `pilot-caf---pruebas`, `497d0f48…` dev pilot). Running against a rig tenant does **not** satisfy #534.
  - The executing agent MUST prove tenant identity with a read-only query before running the CLI: the tenant row (`id`, `slug`, `name`, `ruc`) plus its invoice footprint (`COUNT(*)`, `MIN(created_at)`, `MAX(created_at)`), which must show the real ~2-month operating history. If more than one candidate matches, stop and ask the operator.

- **S3 — What #534 requires (issue body, verbatim):**
  > "Remaining field action: run `scripts/pilot/pilot_field_diagnostics.sh --pg-tenant <client-tenant-uuid>` (and `--adb <serial>` on the pilot tablet) once the real client tenant is live."
  > "**Q-B1.** Blast radius of the duplicate numbers found in dev, scoped to the real tenant"
  > "**Q-B2.** Sequence gaps (missing numbers are as reportable as duplicates)"
  - Device-side `Q-A1`..`Q-A6` per the same issue (`--adb <serial>` or `--sqlite <db_path>` on a pulled read-only copy).

- **S4 — Non-negotiable prohibitions (issue "Do NOT run these", verbatim):**
  > "Any `UPDATE invoices SET invoice_number = …`. Renumbering issued fiscal documents is the one thing `AGENTS.md` forbids and Art. 143 LCT makes worse — the fix is a cancellation with the \"ANULADO\" legend plus a filing, per Scenario D of `docs/operations/pilot-terminal-incident-procedure.md`."
  > "`pm clear` / app-data wipe on any terminal during investigation. That is the #526 incident, and it destroys the evidence Scenario A/B depend on."
  > "Deleting rows to \"clean\" duplicates found by Q-B1. Preserve, count, report."

- **S5 — Consequence table the evidence is judged against (issue body, verbatim):**
  > "| Q-B1 finds duplicates on the live client tenant | **Stop.** Incident procedure Scenario D, accountant engaged, before any further implementation |"
  > "| Q-A4 shows unsynced depth growing | #526 B1 urgency rises above B5a's \"defer until pilot window closes\" |"
  > "| Q-A5 shows a fast-growing DB | #528 R1 thresholds set from data; otherwise they stay guesses |"
  - `Q-B1` duplicates > 0 ⇒ STOP, report immediately, do not touch data.
  - `Q-B2` gaps > 0 ⇒ report as finding; never patch.

- **S6 — Handoff boundary (user's instruction, verbatim):**
  > "Lo ejecuto en otro agente y luego te traigo el resultado para que verifiques"
  - The executing agent: runs diagnostics read-only, captures evidence, returns the report below. It does NOT edit the repo, commit, push, comment on issues, or close #534; the parent verifies first and the human decides closure.

- **S7 — Evidence report deliverable (must contain all seven items):**
  1. Environment: repo commit (`git rev-parse --short HEAD`), `psql` present, database target (database name; host may be redacted), no secrets.
  2. Tenant identity proof: the read-only query output from S2 that justifies the chosen UUID.
  3. Exact command(s) run, verbatim, and their exit codes.
  4. `--json` output of `pilot_field_diagnostics.sh`, verbatim and complete (nothing elided).
  5. Device run (only if a pilot tablet is reachable): serial, package, `Q-A1..Q-A6`, and SQLite file size.
  6. Interpretation: which row(s) of S5 apply; anomalies named; anything that contradicts the gate record.
  7. Anything blocked or unavailable (missing DB access, tablet offline, `psql` missing) named honestly — no invented output.

## Tasks

- [x] `T1` (S2) [executing agent] Obtain live-DB connection env (`DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` — supplied by the operator), confirm `psql` availability, and prove the SOHO tenant UUID with the S2 read-only queries — commit: none (read-only; tenant `5af6c6c9-47eb-4bed-badd-b30cd1943ad1` confirmed)
- [x] `T2` (S3) [executing agent] Run `bash scripts/pilot/pilot_field_diagnostics.sh --pg-tenant <confirmed-soho-uuid> --json` and capture stdout + exit code verbatim — commit: none (`exit 0`, `q_b1=0`, `q_b2=0`)
- [x] `T3` (S3) [executing agent, if tablet reachable] Run `ADB_MDNS=0 <adb> ...` with `--adb <serial>` (or pull a copy with `adb exec-out run-as … cat databases/app_database.db > /tmp/app_database.db` and use `--sqlite /tmp/app_database.db`) to capture `Q-A1..Q-A6` — commit: none — **not run:** only the S23 dev device (`R5CWB2LQJDJ`) was attached; SOHO pilot tablet not connected / no serial provided
- [x] `T4` (S5) [executing agent] Apply S5: if `Q-B1` duplicates > 0 stop and flag Scenario D; report gaps/`Q-A2`/telemetry without touching data — commit: none (`Q-B1=0`, `Q-B2=0` ⇒ no Scenario D; device rows of S5 not evaluable)
- [x] `T5` (S7) [executing agent] Return the seven-item evidence report to the human for parent verification — commit: none (delivered 2026-12-18)
- [x] `T6` (S6) [parent, after verification] Verify the evidence against the production backup, update `odd/tasks/founder-pilot-30day-gate.md` row `#534 Q-B1/Q-B2 (prod)` with the measured numbers — commit: working tree
- [x] `T7` (S6) [human decision] Comment verified evidence on `#534` and close (or keep open pending the SOHO tablet `Q-A1..Q-A6`) — decided: comment + close; evidence comment `#issuecomment-7829378157`, issue `#534` CLOSED — docs PR `#1183`

## Operational details (verified against the script and repo — do not re-derive)

- Script: `scripts/pilot/pilot_field_diagnostics.sh` (on `main` since PR #1054, `main` ≥ `d97d7c5a`). Strictly read-only; PG queries run inside `BEGIN TRANSACTION READ ONLY; … ROLLBACK;`.
- CLI flags: `--pg-tenant <uuid>` (required regex UUID), `--adb <serial> [--package com.nhilos.pos_app] [--db-name app_database.db]`, `--sqlite <path>`, `--json`, `-h|--help`. At least one of `--sqlite`, `--adb`, `--pg-tenant` is required; `--sqlite` and `--adb` are mutually exclusive.
- PG env vars (`DB_*` takes precedence over `PG*`): `DB_HOST`/`PGHOST` (default `127.0.0.1`), `DB_PORT`/`PGPORT` (5432), `DB_USERNAME`/`PGUSER` (postgres), `DB_PASSWORD`/`PGPASSWORD` (optional), `DB_DATABASE`/`PGDATABASE` (`omnifood`). Multi-tenant DB (~698 tenants) — the script filters by `tenant_id`; never widen a query past the tenant.
- Exit codes: `0` healthy; `1` bad arguments / missing prerequisite tool or file; `2` anomaly (`Q-A2 > 0` or `Q-B1` duplicates > 0).
- **Important CLI behavior:** `Q-B2` gaps do NOT affect the exit code (only `Q-A2` and `Q-B1` increment `anomaly_count`). Always read `postgres.q_b2_gap_count` and `q_b2_gaps` from the `--json` output instead of relying on the exit code alone.
- JSON field semantics: `postgres.q_b1_duplicate_count` is the number of **distinct** duplicated `invoice_number` values (not extra copies); each `q_b1_duplicates` line is `invoice_number|count`. Each `q_b2_gaps` line is `series_prefix|first_missing|last_missing|missing_count` (duplicates also produce a "gap" line when the sequence jumps past them — read them together with `q_b1_duplicates`).
- Columns used by the PG queries exist in the schema: `invoices.tenant_id`, `invoices.invoice_number`, `invoices.created_at`, `invoices.is_canceled` (`apps/admin_backend/src/modules/sales/entities/invoice.entity.ts`).
- WSL2 device path: Windows adb at `/mnt/c/Android/Sdk/platform-tools/adb.exe` with `export ADB_MDNS=0`. The script invokes `adb` from `PATH`; if only `adb.exe` is reachable, prepend a directory with an `adb` wrapper/symlink to `PATH`. `adb exec-out run-as` requires a debuggable APK. `adb devices` empty ⇒ ask the operator (do not substitute a mocked run).
- Sanity query to identify the tenant (read-only, run with the same `psql`):
  ```sql
  SELECT id, slug, name FROM tenants WHERE slug ILIKE '%soho%';
  SELECT tenant_id, COUNT(*) AS invoices, MIN(created_at), MAX(created_at)
  FROM invoices WHERE tenant_id IN ('b94b8536-e3b6-4db5-9d82-d887006756d1')
  GROUP BY tenant_id;
  ```
- This run needs no test suite, no Flutter build, no backend server — only `psql` + the script (keeps WSL2 12 GiB limits untouched).

## Log

- **L5 (Closure, 2026-12-18):** Human decision — comment evidence and close. Posted evidence comment `#534#issuecomment-7829378157`, closed `#534` (completed). Docs committed on `docs/534-field-diagnostics-run` (`fc338e2d`) and PR `#1183` opened against `main` (merge pending human decision).

- **L1 (Original user request, verbatim):** "Vamos a continuar con:  2. #534 — Field queries (P2 → P1): la CLI ya está entregada; el pendiente es correr el diagnóstico
    contra el tenant real cuando esté provisionado (G3.1). Es el otro insumo de cierre del gate, y
    depende de #531. y a como hicimos en la ultima sesion, solo preparame el odd y handoff con todo los detalles necesarios. Lo ejecuto en otro agente y luego te traigo el resultado para que verifiques"
- **L3 (Executing agent report, 2026-12-18):** Ran against the production backup `backups/production/backup_omnifood_production_20261104_154655.sql` (PG 18.6 dump, 2026-11-04) restored to ephemeral local DB `omnifood_prod_diag_534` and dropped afterwards (exit 0). Tenant identity proven by operator-confirmed read-only query: `5af6c6c9-47eb-4bed-badd-b30cd1943ad1` = slug `soho`, name `SOHO`, 98 invoices `2026-10-02`→`2026-10-30`; `b94b8536…` = `soho-test-fixture` (12 invoices). CLI run: `bash scripts/pilot/pilot_field_diagnostics.sh --pg-tenant 5af6c6c9-47eb-4bed-badd-b30cd1943ad1 --json` → exit `0`, output `{"status":"healthy","anomaly_count":0,"postgres":{"tenant_id":"5af6c6c9-47eb-4bed-badd-b30cd1943ad1","q_b1_duplicate_count":0,"q_b1_duplicates":[],"q_b2_gap_count":0,"q_b2_gaps":[]}}`. Cloud PG paused; device run not executed (only S23 `R5CWB2LQJDJ` attached, not the SOHO tablet).
- **L4 (Parent verification, 2026-12-18):** Independently re-derived from the same backup dump: `public.tenants` COPY block confirms `5af6c6c9…` = `SOHO` (RUC `0011112930059D`, slug `soho`) and `b94b8536…` = `SOHO Test Fixture`; `public.invoices` COPY block gives SOHO 98 rows (`2026-10-02`→`2026-10-30`), `0` duplicate `invoice_number`, `0` sequence gaps over trailing-digit series (numbers `1..98`), matching the JSON exactly. JSON shape matches the script's printf byte-for-byte; exit `0` consistent with `anomaly_count=0`. Caveats accepted and recorded: evidence is the latest production backup (2026-11-04) not a live query (cloud PG paused), and SOHO's tablet `Q-A1..Q-A6` remain unmeasured.
- **L2 (Evidence reviewed 2026-12-18):** `gh issue view 534` (body + PR #1054 evidence comment, labels `priority:p1`); `scripts/pilot/pilot_field_diagnostics.sh` read in full; `odd/tasks/founder-pilot-30day-gate.md` closure record (SOHO operational evidence, gate row `#534 Q-B1/Q-B2 (prod)` set to `pass (SOHO operation, 2026-12-18)`); candidate SOHO UUID from `docs/plans/sales/prueba_integral_dia_1_soho.md:295`; `invoice.entity.ts` confirms `tenant_id`, `invoice_number`, `created_at`, `is_canceled`.
