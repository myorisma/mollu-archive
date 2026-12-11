# mollu-archive (몰루 아카이브)

A non-commercial fan archive that collects Blue Archive game information. For now it builds tactic writing, sharing and statistics for 총력전 (Total Assault) and 대결전 (Grand Assault), plus the 미래시 (future schedule). The service name is "몰루 아카이브"; its English spelling is `mollu-archive` (former name: ba-archive).

The source-of-truth documents (spec, design standard, operations docs, research records) live in a private docs repository. Its rules are loaded by the line below.

@~/.claude/mollu-archive-private.md

## Goals

- Stage 1 (now): tactic editor, tactic read screen, sharing, in-service statistics, accounts. The scope follows spec section 4.1.
- Stage 2: my Total Assault records and Korean-server statistics, linking Japanese and European ranking data (after getting permission), and the editing and viewing features that were put off.
- Stage 3 (AI): draft a tactic from a video of a cleared run. A separate Python worker handles it.
- Later: an all-in-one service that Blue Archive players use in one place.

## Tech stack

- Frontend: React 19.3.1 + TypeScript 7.0.2 + Vite 8.3.8. The build output is packaged into the server program (JAR) and served from the same address as the API.
- Screen router: `react-router` 8.5.1. Use it in data mode (`createBrowserRouter` and `RouterProvider`) and use no loaders. Pin the version. Keep the route table in one place, `web/src/App.tsx`.
- Drag and drop: `@dnd-kit/react` 0.5.3 and `@dnd-kit/helpers` 0.5.3, plus `@dnd-kit/dom` 0.5.3, which is used directly for sensor and plugin settings. Pin the versions. Write exact versions for frontend packages and install with `npm ci`.
- Screen styles: one CSS file and CSS variable tokens. Write light and dark with `light-dark()`, and set Vite's `build.cssTarget` to a version that knows `light-dark()`. Use no CSS framework. Values are in design standard section 2.6.
- Font: 경기천년제목 Medium and Bold across the whole site (the same font as the game). Keep the official Gyeonggi-do distribution files unmodified (no subsetting, no format conversion), put them in the frontend code and serve them from the service's own address. Only glyphs that are missing fall back to Pretendard 1.3.9 (`pretendard`, SIL OFL 1.1, npm package). Do not include Saira. Do not use Google Fonts or a CDN. The license text (including the Gyeonggi-do credit) is in `web/public/licenses/fonts.txt`. Decided on 2026-11-27; it is in spec section 9.1 and design standard section 3.
- Backend: Kotlin 2.4.21 + Spring Boot 4.2.0 (Spring MVC), Spring Security (Google sign-in for now; Discord sign-in and passkeys are planned), Spring Data JPA, Flyway. Build with Gradle 9.9.2 and JDK 25. Run Gradle itself on JDK 21 or later. For S3, use the S3 module of AWS SDK for Java v2 2.59.9 (URLConnection client), and load it only in the copy commands.
- Statistics and list filters: jOOQ. Generate the code from the migration SQL files; no running DB is needed. Write text columns that carry an index as `varchar`.
- Tactic documents: store them in a PostgreSQL JSON column (jsonb). Read and write them only through a strict Jackson mapper made for documents.
- Type generation: the server builds the OpenAPI document with springdoc-openapi 3.2.1 and hand-written adjustment code. openapi-typescript 7.13.0 builds the TypeScript types from it. Run only the generation tool on its own TypeScript 5.9.3. Commit the generated files to Git, and the automated check verifies they are up to date.
- DB: PostgreSQL 18.7. Develop with a direct Windows install, without Docker.
- Operations: AWS Seoul region. One EC2 instance (Amazon Linux 2023, arm64) running the app, PostgreSQL and Caddy; Terraform (`infra/terraform`); GitHub Actions OIDC + SSM Run Command deployment; S3 backups; S3 + CloudFront for assets (the certificate is in us-east-1 ACM). No Docker. The procedures are in the private operations docs; the reasons are in spec section 9.3.
- Asset (image) storage: a general asset store behind an interface. In production, a private S3 bucket + CloudFront (OAC, `assets.mollu-archive.app`), with the kind given by a key prefix (`students/icon/` and so on). Development and tests use a local folder implementation (development uses `storage/assets/`, which Git ignores; tests use a temporary folder created for each run).
- Tests: the server uses JUnit and an installed PostgreSQL (each run creates a fresh schema and drops it at the end). The frontend uses Vitest and Playwright.
- Lint and format: ktlint for the server, Biome for the frontend.
- API error format: `application/problem+json`
- Editor (IDE): IntelliJ IDEA

Versions and detailed tools were decided in the kickoff spikes (spec section 10, Step 0) (2026-11-24). The reasons and cautions are in spec section 9.1 and in the kickoff spike results (private docs repository). When you change a version, update spec section 9.1 and this section together.

## Commands

Run from the repository root as `.\mollu <command>` (`mollu.cmd` calls `server\gradlew.bat`). Details are in [README.md](README.md).

- Dev servers: start `.\mollu server` (API, 8080) and `.\mollu web` (Vite, 5173) together. Stop both when you are done.
- Tests: `.\mollu test` (server tests and frontend unit tests). Browser tests: `.\mollu e2e`.
- Lint/format: `.\mollu format` (fixes with ktlint and Biome). The check-only versions are part of the full check.
- Full check: `.\mollu check`. It runs, in order: server lint, server tests, checks that the two generated outputs are up to date, frontend lint, frontend type check and the production build (`vite build`), and unit tests. Run it before finishing work.
- Regenerate generated outputs: `.\mollu generate`. Run it after changing the server's API types, and commit `server\openapi\openapi.json` and `web\src\generated\api.d.ts` together.
- Build and run: `.\mollu build`, `.\mollu run` (http://localhost:8080)
- Import base data: `.\mollu import [source]` (dev DB; `source` is `file:<folder>`). In production it runs as the systemd unit `mollu-import` (private operations docs).
- Copy student icons: `.\mollu student-icons [all|source]` (run after the import; dev DB and the local store `storage\assets\`; `all` downloads everything again; `source` is `file:<folder>`). In production it runs as the systemd unit `mollu-copy-student-icons` (the procedure is in "Copying student icons" in the private operations docs).
- Copy student art (upper-body and full-body): `.\mollu student-art <collection|portrait> [all|source]` (run once per kind after the import; dev DB and the local store `storage\assets\`; `all` and `source` are the same as for `student-icons`). The full-body picture is used only on the student detail screen; the upper-body picture is used on the student detail screen and in the shared student portrait (the 미래시 pickups; design standard 5.15). A party 편성 (lineup) card uses the student face icon, and neither picture is ever used for screen decoration (spec section 11.1). In production they run as the systemd units `mollu-copy-student-collection` and `mollu-copy-student-portrait` (the procedure is in "Copying student art (upper-body and full-body)" in the private operations docs).
- Load boss card art (My tactics card): `.\mollu boss-art <insane|lobby-bg> <source> [store]` (`source` is one flat folder of renamed files: `<boss>.png` for insane, `<boss>-<terrain>.png` for lobby-bg; same bytes are skipped). Without a store it writes to `storage\assets\` and fills the dev DB; `.\mollu boss-art-fill <insane|lobby-bg>` fills only. In production, upload with an `s3://` store and then run the systemd units `mollu-fill-boss-insane` and `mollu-fill-boss-lobby-bg` (procedure: "Uploading boss card art" in the private operations docs).
- Load event pictures (미래시 event rows): `.\mollu event-pictures <banner|enter> <folder> [store]` (`folder` is one flat folder of `<event ID>.png` files whose SHA-256 must match the list in the code; a key already in the store is skipped). Without a store it writes to `storage\assets\` and fills the dev DB; `.\mollu event-pictures-fill <banner|enter>` fills only. In production, upload with an `s3://` store and then run the systemd units `mollu-fill-event-banners` and `mollu-fill-event-enter` (procedure: "Uploading event pictures (미래시)" in the private operations docs).
- Deploy: merging into main triggers the `deploy` workflow. Check that a backup restores with `.\mollu restore-test`.

## Branches

- `develop` is the default branch. Create work branches (`feat/*`, `fix/*`, `docs/*`) from `develop`, and open PRs against `develop`.
- `main` is production. Merging into it deploys right away, so open a `develop` → `main` PR only when releasing to production; it is merged once `.\mollu check` (CI) is green.
- For an urgent production fix, create `hotfix/*` from `main`, merge it into `main`, and merge it into `develop` as well.
- Merge PRs with a regular merge (no squash).
- When PRs are stacked, change the target branch of the upper PR before merging the lower PR. If the target branch is deleted, GitHub closes the upper PR.
- The detailed rules are in spec section 9.3, "Branches".
- When you change the infrastructure, run `terraform -chdir=infra/terraform/prod fmt` and `validate`. Run `apply` only after the user confirms.

Server tests connect only through `TEST_DB_*` in `.env`. Install frontend packages with `npm ci`, and write exact versions when adding one.

## Rules

- Do not commit copyrighted original assets, such as the game's official images and text, to the repository. Record only the source URL when needed.
- Do not drop something from the design merely because it resembles the game. Make sure it is not mistaken for official (state that it is unofficial, do not imitate the official logo), make sure takedown requests can be followed right away, and respect third-party licenses. In-game UI pictures (card backgrounds, borders, stars, badges, class lettering and so on) are also used for screen decoration. Character pictures and game icons that stand for a value are used only in 데이터 자리 (data places) (student face icons in tactics, lists and party 편성 cards; upper-body and full-body pictures on the student detail screen; the upper-body picture in the shared student portrait (the 미래시 pickups); icons before terrain and type values; boss banner pictures in the list where a boss is chosen; the per-difficulty boss picture and the terrain lobby background on the My tactics card, on the head of the tactic read screen and on the head band of the editor's preview window). One exception: the official Arona and Plana clip on the 준비 중 page is the only place where character art is used as decoration (never in Git; text only when it is missing; spec section 11.1 "준비 중 animation"). Build things so that a missing picture falls back to a CSS shape or text, and do not put original pictures in the repository (spec section 11.1).
- For the font 경기천년제목, use only the official Gyeonggi-do distribution. Do not use files obtained anywhere else.
- Student, boss and season data, student face icons, and terrain and type icons follow the SchaleDB policy (spec section 11.2).
- When you change the data schema, write the migration together with it.
- If you end up building something that differs from the spec, fix the spec first. Ask the user before making a change that alters the scope.
- Do not collect data directly from the game server. Do not automatically scrape data from other fan sites without the operator's permission (spec section 11.2).
- Run non-commercially, with no ads and no sponsorship. Put an unofficial-fan-site notice and a copyright notice on the screen.
