# CI decoupled from Docker Hub anonymous pulls

Feature: `ci/499-decouple-postgres-image`. The `Admin Backend CI` service container pulls the same
official `postgres:15` image from a public mirror, so the job no longer dies in
`Initialize containers` on Docker Hub rate limits.

## Specs

- **S1**: El job `lint-and-test` de `.github/workflows/admin-backend-ci.yml` no depende del pull anónimo de Docker Hub: la imagen del service container `postgres` se resuelve desde `public.ecr.aws/docker/library/postgres:15`, que sirve el índice byte-idéntico de `docker.io/library/postgres:15` (`sha256:3b20550d48c2ef3e63b1ad306b2189e13cea84344278a91d40ad1ece79ccea81`).
- **S2**: No cambia nada más del job: mismos `env`, `ports`, `options` de healthcheck, mismos pasos, mismo `npm run test:e2e` en paralelo con `maxWorkers: 2`.

## Verbatim request

- L1: "El CI de main está bloqueado por el rate limit de Docker Hub, ¿cómo seguimos?" → opción elegida: «Fix de CI para no depender de Docker Hub» — «Rama nueva + PR que cambie el job para no depender del pull anónimo (PostgreSQL local del runner o mirror)».

## Decisions

- D1: se eligió **mirror** (ECR Public) en vez de levantar el PostgreSQL preinstalado del runner: cambia una línea, conserva la versión 15 que el job usaba y no altera cómo se conectan las suites (puerto 5432, mismas credenciales).
- D2: `mirror.gcr.io` se descartó: su endpoint de token respondió `403 Forbidden` en la verificación; `public.ecr.aws` respondió `200` y el índice coincide exactamente con Docker Hub.
- D3: `docker/login-action` no sirve: los service containers se bajan antes de que corra cualquier step.

## E2E matrix (obligatoria — AGENTS.md · "Real Zero-Mock E2E")

| Capa | Estado | Evidencia (test · comando · resultado observado) |
| --- | --- | --- |
| Backend — HTTP real + PostgreSQL (`test/**/*.db.e2e-spec.ts`) | sí | el propio run de CI del PR: el job `lint-and-test` corre `npm run test:e2e` contra el contenedor del mirror (ver `## Log` L4 para el conteo observado) |
| Owner Dashboard — navegador vivo | N/A | Sin cambios en la app ni en sus suites |
| POS — dispositivo físico S23 | N/A | Sin cambios en la app ni en sus suites |

## Tasks

- T1 — S1/S2: cambiar la imagen del service container a ECR Public con el comentario del digest. Route: inline. Commit: el único commit de código de esta rama — `git log -1 -- .github/workflows/admin-backend-ci.yml`

## Log

- L1: ver arriba.
- L2: fallo observado en `main` tras el merge de #1152 (`24bbfdc5`, run `49897193560`): `lint-and-test` muere en `Initialize containers` con `Error response from daemon: failed to resolve reference "docker.io/library/postgres:15": ... 429 Too Many Requests` y, en los reruns, `authentication required - incorrect username or password`. Cuatro intentos (original + 3 reruns espaciados 4/8/15 min): todos fallaron igual, ningún paso de build/lint/tests llegó a correr.
- L3: verificación de registro (sin Docker local): `GET https://registry-1.docker.io/v2/library/postgres/manifests/15` → `200`, digest `sha256:3b20550d48c2ef3e63b1ad306b2189e13cea84344278a91d40ad1ece79ccea81`; `GET https://public.ecr.aws/v2/docker/library/postgres/manifests/15` → `200`, sha256 del cuerpo idéntico; `mirror.gcr.io` → `403`.
- L4: run de CI del PR (`49905856345`, `lint-and-test` 10m55s, `build` 1m19s, Cloudflare Pages y GitGuardian verdes): `Initialize containers` pasó con el mirror (`public.ecr.aws/docker/library/postgres:15`), y corrieron completos: unit `402 suites / 4955 tests`, DB-backed `109 suites / 509 tests`, E2E `108 suites / 861 tests` (con `maxWorkers: 2`, incluida la suite nueva del lease). Verificador independiente: S1 y S2 *met*, 8 manifiestos por plataforma idénticos, ningún otro workflow depende de Docker Hub.
