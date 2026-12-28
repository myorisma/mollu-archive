# mollu-archive (몰루 아카이브)

A non-commercial Blue Archive fan archive. The service name is "몰루 아카이브"; its English spelling is `mollu-archive` (former name: ba-archive).

The source-of-truth documents (spec, design standard, operations docs, research records) live in a private docs repository. Its rules are loaded by the line below.

@~/.claude/mollu-archive-private.md

## Goals

Stage 1 (now): tactic editor, tactic read screen, sharing, in-service statistics, accounts, and the 미래시 (future schedule) (spec 4.1). Later stages: spec section 4.

## Tech stack

Versions and reasons: spec section 9.1 (infrastructure: 9.3). When a version changes, update spec 9.1 (and this section if a line here names it).

- React + TypeScript + Vite single-page app, packaged into the Spring Boot JAR and served from the same address as the API. Kotlin + Spring Boot (Spring MVC, Spring Security with Google sign-in, Spring Data JPA, Flyway), Gradle, JDK 25. PostgreSQL 18, installed directly on Windows, no Docker.
- Frontend: write exact package versions and install with `npm ci`. `react-router` in data mode (`createBrowserRouter`, `RouterProvider`), no loaders, route table only in `web/src/App.tsx`. CSS in area files under `web/src/styles/`, imported in order from `web/src/styles.css`, with CSS variable tokens and `light-dark()`, no CSS framework (design standard 2.6).
- Font: 경기천년제목 Medium and Bold site-wide, from the official Gyeonggi-do distribution files only, unmodified (no subsetting or conversion), served from our own address. Missing glyphs fall back to Pretendard. No Saira, Google Fonts or CDN. License text: `web/public/licenses/fonts.txt` (spec 9.1, design standard 3).
- Server: jOOQ for statistics and list filters, generated from the migration SQL files (indexed text columns are `varchar`). Tactic documents in jsonb, read and written only through the strict document Jackson mapper. Errors as `application/problem+json`. Assets behind a general asset store interface (production: private S3 + CloudFront, kind by key prefix; development: `storage/assets/`, ignored by Git; tests: a temporary folder per run).
- AWS SDK v2 S3 and CloudFront (URLConnection client) are loaded only in the copy commands, the card picture worker, the card picture cleanup (`clean-card-pictures`) and the official picture upload step; the web app loads no SDK.
- Generated types: springdoc-openapi plus hand-written adjustments build the OpenAPI document; openapi-typescript builds the TypeScript types. Commit `server/openapi/openapi.json` and `web/src/generated/api.d.ts` together; the check verifies they are up to date.
- Gotchas: run Gradle on JDK 21+; the type generator runs on its own TypeScript 5.9.3 workspace (`web/codegen`); keep Vite `build.cssTarget` able to parse `light-dark()`.
- Tests: server tests use JUnit on the installed PostgreSQL and connect only through `TEST_DB_*` in `.env` (a fresh schema per run); frontend tests use Vitest and Playwright. Lint and format: ktlint, Biome.
- Operations: AWS Seoul, one EC2 instance, Terraform (`infra/terraform`), GitHub Actions deploy. Procedures: private operations docs.

## Commands

Run `.\mollu <command>` from the repository root (`mollu.cmd` calls `server\gradlew.bat`); full list in [README.md](README.md) "Commands". Dev: `server` (8080) and `web` (5173) together, stop both when done. `test`, `e2e`, `format`; `check` before finishing work; `generate` after API type changes; `build`/`run`; `import [file:<folder>]`; `restore-test` (check that a backup restores). Merging into main deploys (`deploy` workflow).

- Asset loading (`student-icons`, `student-art`, `boss-art`, `event-pictures`, and the `-fill` variants): run after `.\mollu import`; syntax in README "Commands", production steps in the private operations docs.

## Branches (spec 9.3)

- Work branches `feat/*`, `fix/*`, `docs/*` from and into `develop` (default). `main` is production and deploys on merge; the develop → main PR (or one from a `release/<date>` branch pinned at a develop SHA) is opened only to release and merged once `.\mollu check` (CI) is green. `hotfix/*` from main, merged into main and develop. Regular merge, no squash. Retarget an upper stacked PR before merging the lower one (GitHub closes a PR whose base is deleted).
- Infra changes: `terraform -chdir=infra/terraform/prod fmt` and `validate`; `apply` only after the user confirms.

## Rules

- Do not commit copyrighted original assets, such as the game's official images and text, to the repository. Record only the source URL when needed.
- Do not drop a design idea only because it resembles the game. Make sure it cannot be mistaken for official (state it is unofficial, no official-logo imitation), that takedown requests can be followed at once, and that third-party licenses are respected. In-game UI pictures may decorate screens. Character pictures and value icons appear only in 데이터 자리 (data places; list: spec 11.1); the single decorative exception is the official clip on the 준비 중 page (never in Git, text fallback). Missing pictures fall back to a CSS shape or text; no original pictures in the repo.
- Student, boss and season data, student face icons, and terrain and type icons follow the SchaleDB policy (spec section 11.2).
- When you change the data schema, write the migration together with it.
- If you end up building something that differs from the spec, fix the spec first. Ask the user before making a change that alters the scope.
- Do not collect data directly from the game server. Do not automatically scrape data from other fan sites without the operator's permission (spec section 11.2).
- Run non-commercially, with no ads and no sponsorship. Put an unofficial-fan-site notice and a copyright notice on the screen.
