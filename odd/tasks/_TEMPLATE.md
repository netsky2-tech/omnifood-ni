# <Feature title> — issue #<N>

Feature: `<branch>`. <One line on the observable change.>

## Specs

- **S1**: «<verbatim string the user/issue asked for>»
- **S2**: «<verbatim>»

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

Every row names the proving artifact (test path · command · observed count). Unit, component,
in-memory or mocked specs NEVER fill a row. A layer that is `no` keeps its task OPEN and is named
in the PR body — never omitted.

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`*.db.e2e-spec.ts`) | sí / no / N/A | |
| Owner Dashboard — navegador vivo (`e2e/*.live.spec.ts`) | sí / no / N/A | |
| POS — dispositivo físico S23 (`integration_test/*_s23_hardware_e2e_test.dart`) | sí / no / N/A | |

## Tasks

- T1 — <task>. Specs: S1. Route: inline / worker. Commit: pending

## Log

- L1: "<user's original request verbatim>"
- L2: <evidence, decisions, corrections appended verbatim>
