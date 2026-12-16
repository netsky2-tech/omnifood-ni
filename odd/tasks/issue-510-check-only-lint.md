# Issue #510 — check-only lint script for the admin backend

Feature: `ci/510-check-only-lint`. `apps/admin_backend` gains a non-mutating lint entry point, a
fail-closed lint ratchet that fails on new drift and on stale entries, and a documented protocol.

## Specs

- **S1**: «Add a non-mutating script, e.g. `"lint:check": "eslint \"{src,apps,libs,test}/**/*.ts\""`, and keep `lint` as the fixing variant with an explicit name such as `lint:fix`.»
- **S2**: «Lint only changed files in CI rather than the whole tree, so the 728 pre-existing errors do not become a merge gate. Either scope the check to the pull request's changed paths, or introduce a ratchet manifest — the same shape as the reviewed manifest already used by `scripts/verify-schema-build.sh` for schema drift (`#405`), which fails on new drift and on stale entries.»
- **S3**: «Document the protocol in the delivery record so the next slice does not rediscover it.»
- **S4**: «Do **not** attempt to fix the 728 pre-existing errors here, and do not turn a full-tree lint into a required check: that would block every pull request for unrelated debt.»

## Protocol (S3) — how to lint the admin backend

- **Touched files only, fast, read-only**: `cd apps/admin_backend && npx eslint <files>`.
  With `--fix` it rewrites only those files: `npx eslint --fix <files>`.
- **Whole tree, check-only**: `npm run lint:check` (and `npm run lint`, which is the same command).
  It exits 1 while the pre-existing baseline exists; that is expected and it is not the gate.
- **The gate**: `npm run lint:ratchet`. It compares the per-file problem counts of the whole
  backend against `scripts/lint-baseline-manifest.txt` and fails on **new drift** (a listed file
  over its budget, or a file with problems that is not in the manifest) and on **stale entries**
  (a listed file below its budget, clean, or gone). CI runs exactly this.
- **Paying debt down**: fix the file, then `node scripts/lint-ratchet.js --print-baseline` and
  tighten or delete the affected manifest lines by hand. Never raise a budget to make a branch
  pass: a baseline change is its own approved decision.
- **Toolchain**: lint output depends on the locked versions, so the manifest pins them in its
  `# Toolchain: eslint …, prettier …` line and a run that resolves different versions fails as a
  toolchain mismatch instead of as drift. Regenerate the baseline only after `npm ci`; a local
  `node_modules` ahead of `package-lock.json` produces a baseline CI cannot reproduce.
- **Never** run `npm run lint:fix` on a tree that carries unrelated formatting drift: it rewrites
  every file whose current formatting differs from prettier's output.

## Decisions

- D1 — Option chosen for S2: the **ratchet manifest** branch of the "either/or". Rationale: a
  per-file problem budget needs no base-ref plumbing (`fetch-depth: 0`, PR head vs base sha,
  `github.event.before` on push), behaves identically locally and in CI, and — unlike a plain
  changed-files check — cannot block a pull request that merely touches a legacy file that already
  carries pre-existing errors.
- D2 — `lint` becomes the non-mutating entry point (`npm run lint` == `npm run lint:check`), the
  mutating variant moves to `lint:fix`. The trap named by the issue is that the obvious command
  rewrites unrelated files; keeping `lint` mutating would preserve the trap.
- D3 — The manifest records per-file **error and warning counts** (`<errors> <warnings> <path>`),
  not individual problems with line numbers: 1138 problems with line numbers churn on every edit
  and would make the ratchet unmaintainable. A file exceeding its budget is drift; a file below its
  budget (or gone, or clean) is a stale entry.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | N/A | Tooling/CI change: no HTTP route, no DB schema, no runtime code path. |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | N/A | No dashboard surface touched. |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | N/A | No POS surface touched. |

## Tasks

- T1 — `apps/admin_backend/package.json`: add `lint:check` (read-only) and `lint:fix` (mutating),
  point `lint` at the check-only form; contract tests in `src/core/app/app.module.spec.ts`.
  Specs: S1, S4. Route: inline. Commit: `64dba2dd`
- T2 — `apps/admin_backend/scripts/lint-ratchet.js` + baseline manifest
  `apps/admin_backend/scripts/lint-baseline-manifest.txt` + behavioral tests.
  Specs: S2, S4. Route: inline. Commit: `64dba2dd` (slice 3 re-measures its manifest)
- T3 — `.github/workflows/admin-backend-ci.yml`: replace the mutating full-tree lint step with the
  ratchet check. Specs: S2. Route: inline. Commit: `64dba2dd`
- T4 — Protocol documentation (this document, `odd/tasks/issue-493-systemic-rls-coverage.md`
  guidance, `GEMINI.md` command list, `AGENTS.md` commands). Specs: S3. Route: inline.
  Commit: the documentation slice of this branch — `git log -1 -- odd/tasks/issue-510-check-only-lint.md`
  (a commit cannot record its own SHA; amending only rewrites the hash of this line's commit)

## Slice boundaries

- **Slice 1** — `64dba2dd` (T1+T2+T3): 668 changed lines, 1.67x the ~400-line guard. Declared:
  the script, its baseline manifest, its wiring (`package.json`, CI workflow) and its tests are
  one atomic unit — a manifest without the script is dead data, and the tests cannot run without
  the script, so a smaller slice would leave an untested or unrunnable commit. Nothing in the
  slice touches runtime code; all 1360 linted files keep their measured counts.
- **Slice 2** — T4: documentation only (this file, the #493 delivery record, `GEMINI.md`,
  `AGENTS.md`).
- **Slice 3** — T2 follow-up from the first CI run of PR #1151 (L6): the ratchet stamps the
  resolved toolchain in the manifest, fails a mismatched run as a toolchain mismatch, and the
  manifest was re-measured with the locked toolchain (`npm ci`). Small slice: script + manifest +
  tests + this record.

## Verification observed

- `npx jest src/core/app/app.module.spec.ts --runInBand` → 27 of 27 passing (RED observed first
  on the missing `lint:check` script: 1 failed / 17 passed).
- `npm run lint:ratchet` on the real tree, locked toolchain (`npm ci`: eslint 9.39.4, prettier
  3.8.3) → exit 0,
  `OK: lint ratchet holds — 1360 file(s) scanned, 93 at budget, 190 error(s), 559 warning(s) [eslint 9.39.4, prettier 3.8.3].`
- Ratchet against real ESLint JSON, both directions: one injected error in `src/core/app/app.service.ts`
  → exit 1 `DRIFT: ... is not in the baseline manifest` plus the `prettier/prettier` message; one
  removed baseline problem → exit 1 `STALE: ... no longer has lint problems — delete its line`;
  a manifest stamped with another toolchain → exit 1 `lint baseline toolchain mismatch`. The
  manifest file was byte-identical after every run.
- `npx eslint src/core/app/app.module.spec.ts` → exit 0 (it first reported prettier errors in the
  new tests, fixed with `--fix` on that one file).
- `npm test` → exit 0, 402 suites / 4954 tests passing (3 suites / 8 tests skipped, pre-existing).
- `git diff --check` → clean.

## Log

- L1: "Vamos a arrancaar con la issue #510"
- L2: Issue #510 body (evidence): "`apps/admin_backend/package.json` has exactly one lint entry point and it mutates the tree ... There is no way to lint a diff without writing to it. On a codebase carrying 728 pre-existing errors and 410 warnings, running it is not a usable check: it rewrites unrelated files and still exits non-zero."
- L3: Explorer map: `apps/admin_backend/eslint.config.mjs:9` ignores only `eslint.config.mjs`;
  `:59` `"prettier/prettier": ["error", { endOfLine: "auto" }]`; `.github/workflows/admin-backend-ci.yml:65-66`
  runs `npm run lint` (mutating, full tree) with a depth-1 checkout; ratchet precedent
  `apps/admin_backend/scripts/verify-schema-build.sh:78-91,656,662` (fail on unlisted drift and on
  stale manifest entries; missing manifest fails closed); helper-script precedent
  `scripts/check-no-only.js` + contract test in `src/core/app/app.module.spec.ts:146-211`.
- L4: Baseline measured on `main` at `6d6eba35`, not the issue's stale figures. The issue cites
  728 errors / 410 warnings; the tree reports **81 errors / 559 warnings across 66 files of
  1360 scanned** (`npx eslint "{src,apps,libs,test}/**/*.ts" --format json`, exit 1, 55.6 s).
  **Superseded by L7**: that run used a `node_modules` ahead of the lockfile.
- L7: Baseline re-measured with the locked toolchain (`npm ci`: eslint 9.39.4, prettier 3.8.3,
  typescript-eslint 8.59.1, eslint-plugin-prettier 5.5.5) on the same `main` commit: **190 errors /
  559 warnings across 93 files of 1360 scanned** (46 s). The 109 extra errors versus L4 are
  `prettier/prettier` differences between prettier 3.9.6 and the locked 3.8.3 (largest single
  file: `src/modules/identity/services/auth.service.ts`, 42 errors). The manifest encodes L7, not
  L4 and not the issue's numbers.
- L5: Decision on the S2 either/or recorded as D1: the ratchet manifest branch, so no
  `fetch-depth: 0` / base-sha plumbing is needed and a PR that touches a legacy file with
  pre-existing problems stays green as long as it adds none.
- L6: First CI run of PR #1151 failed on the ratchet step with 29 files reported as drift. Root
  cause: the baseline was measured with a `node_modules` ahead of `package-lock.json` — local
  prettier 3.9.6 / typescript-eslint 8.67.0 / eslint-plugin-prettier 5.5.6 versus locked 3.8.3 /
  8.59.1 / 5.5.5. `npm ci` in `apps/admin_backend` (53 s) restores the locked toolchain; the
  baseline was regenerated with it, and the script now stamps the resolved toolchain in the
  manifest and fails a mismatched run as `lint baseline toolchain mismatch` with a `npm ci` hint.
