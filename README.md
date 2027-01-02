몰루 아카이브: 블루 아카이브 총력전·대결전 택틱을 쓰고 나누는 비공식 팬 사이트입니다.

# Mollu Archive (몰루 아카이브)

A fan-made, non-commercial web service for writing, reading and sharing team tactics for
Blue Archive's Total Assault (총력전) and Grand Assault (대결전) raids, with in-service statistics.

Live site: https://mollu-archive.app

## Unofficial fan site

Mollu Archive is an unofficial fan site for Blue Archive. It is not affiliated with NEXON or
NEXON Games, and it is run without any commercial purpose.

The rights to Blue Archive's game images and content belong to NEXON and NEXON Games.
Student, boss and season data, student icons and terrain and type icons come from
[SchaleDB](https://schaledb.com/). Class labels and boss banners come from the Blue Archive game.
Game images are kept in the service's asset store, not in this repository, and are taken down on
request.

For takedown or rights requests, open an issue at
[github.com/myorisma/mollu-archive/issues](https://github.com/myorisma/mollu-archive/issues).

## Tech stack

| Area | Stack |
|---|---|
| Web | React 19, TypeScript, Vite, `@dnd-kit/react` for drag and drop, CSS split by area (`web/src/styles/`, imported in one fixed order by `web/src/styles.css`) with CSS variable tokens (`light-dark()`) |
| Server | Kotlin, Spring Boot 4 (Spring MVC), Spring Security (Google sign-in), Spring Data JPA, jOOQ for statistics and list filters, Flyway |
| Database | PostgreSQL 18; tactic documents are stored as `jsonb` and read through one strict Jackson mapper |
| API types | springdoc-openapi generates the OpenAPI document; openapi-typescript turns it into TypeScript types, which are committed and checked for staleness |
| Tests | JUnit against a real PostgreSQL (a fresh schema per run), Vitest, Playwright (Chromium and WebKit for each pull request, Firefox too before each release) with axe accessibility checks |
| Lint and format | ktlint, Biome |
| Build | Gradle 9 with JDK 25; the web build is packed into the server JAR and served from the same origin as the API |

## Running locally

Requirements: JDK 25, Node.js 26, PostgreSQL 18 (installed directly; no Docker).
Gradle is not installed separately: `server\gradlew.bat` fetches it.

1. Create a development database and a test database, each owned by its own role, and revoke
   `public`'s access to both, so the test role never reaches the development database:

   ```sql
   create role mollu_app login password '<development password>';
   create role mollu_test login password '<test password>';
   create database mollu_archive owner mollu_app;
   create database mollu_archive_test owner mollu_test;
   revoke all on database mollu_archive from public;
   revoke all on database mollu_archive_test from public;
   ```

2. Copy `.env.example` to `.env` in the repository root and fill in the values. Write them
   plainly, without quotes, spaces, `\` or `#`: the server reads the file as Java properties and
   the browser tests read it as dotenv. Environment variables of the same name win.

   | Keys | Used by |
   |---|---|
   | `DB_URL`, `DB_USER`, `DB_PASSWORD` | The server (`mollu server`, `mollu run`) |
   | `TEST_DB_URL`, `TEST_DB_USER`, `TEST_DB_PASSWORD` | Server tests and browser tests |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in, development client. Empty: the server starts without Google sign-in |
   | `ADMIN_PROVIDER`, `ADMIN_SUBJECT` | The admin's login (`google` and the Google `sub`). Empty: no admin |
   | `RESTORE_*` | Only `mollu restore-test` (production backups) |

3. Run the commands below from the repository root (PowerShell: `.\mollu <command>`).

| Command | What it does |
|---|---|
| `mollu server` | API server on port 8080; applies migrations to the development database |
| `mollu web` | Vite dev server on port 5173, proxying API and sign-in requests to 8080. Run it next to `mollu server` and open http://localhost:5173 |
| `mollu test` | Server tests and web unit tests |
| `mollu e2e` | Builds the JAR, starts it and runs the Playwright browser tests on free ports, with a schema of their own in the test database, so several checkouts can run them at once. Runs Chromium and WebKit. Install the browsers once with `npx playwright install chromium firefox webkit` in `web` |
| `mollu e2e-release` | The same browser tests with Firefox too (`MOLLU_E2E_FIREFOX=1`). Run it once before each `develop` → `main` release |
| `mollu check` | Full check: generated files up to date, web lint and type check, then server lint and tests, web production build and unit tests. Run it before opening a pull request |
| `mollu generate` | Regenerates `server/openapi/openapi.json` and `web/src/generated/api.d.ts`; commit both when the API types change |
| `mollu format` | Formats server (ktlint) and web (Biome) code |
| `mollu build` / `mollu run` | Builds the JAR with the web app inside, and runs it at http://localhost:8080 |
| `mollu import [source]` | Imports students, bosses and seasons from SchaleDB into the development database |
| `mollu student-icons [all\|source]` | Copies student icons into the local asset store (`storage/assets/`, ignored by Git). Run after `mollu import` |
| `mollu student-art <collection\|portrait> [all\|source]` | Copies student upper-body (`collection`) or full-body (`portrait`) pictures into the local asset store (`storage/assets/`) and records them in the development database, once per kind. Run after `mollu import`; `all` and `source` work as for `student-icons` |
| `mollu boss-art <insane\|lobby-bg> <source> [store]` | Uploads the My tactics card's boss pictures (the Insane illustrations, or the lobby backgrounds by terrain) from a local folder (`file:<folder>`; stored as WebP) into the local asset store and records them in the development database. Run after `mollu import`. With `s3://<bucket>/` as the store it only uploads, and the server records them; `mollu boss-art-fill <insane\|lobby-bg>` records them again |
| `mollu event-pictures <banner\|enter\|main\|logo\|key_art> <folder> [store]` | Uploads the event pictures (the 미래시 event banners or round event pictures, or the home's event main pictures, title logos or key art) from a local folder (`<event ID>.png` each) into the local asset store and records them in the development database. A banner or round picture is stored as WebP at its own size, a main picture or key art scaled to at most 1600px wide and stored as WebP; no main picture is pinned yet, so `main` fails until its SHA-256 pins are in the code. With `s3://<bucket>/` as the store it only uploads, and the server records them; `mollu event-pictures-fill <banner\|enter\|main\|logo\|key_art>` records them again |
| `mollu enemy-pictures <folder> [store]` | Uploads the enemy pictures of the event page's stage enemy lists from a local folder (`<icon code>.png` each, stored as WebP) into the local asset store, or with `s3://<bucket>/` as the store into the bucket. `mollu detail-pictures-fill` then records them in the development database (kind `enemy`); in production the server does |
| `mollu currency-webp <folder> <out folder>` | Converts the event page's currency pictures (`<item ID>.png` each) to `<item ID>.webp` in a local folder, at the small icons' WebP setting. It writes nothing else and stops before writing if a file is bad or a WebP is already there. The files are uploaded by hand before the release that reads them; steps in the private operations docs |
| `mollu pickup-pictures <folder> [store]` | Uploads the official pickup pictures of 내 모집 기록 from a local folder (`<notice number>-<first pickup student ID>.png` or `.jpg` each, at most 2 MB; a JPEG is stored as posted, a PNG as WebP) into the local asset store, or with `s3://<bucket>/` as the store into the bucket. `mollu detail-pictures-fill` then records them in the development database (kind `pickup`); in production the server does |
| `mollu raid-pictures <multi-floor-raid\|drill-enemy\|timeattack-rule\|arena-map\|main-volume\|treasure\|boss-portrait> <folder> [store]` | Uploads the 미래시 card pictures of one kind (제약해제결전 bosses by stem and the background `lobby-bg.webp`, drill enemies by type and the drill background `ground.jpg`, drill rule icons by icon key, 전술 대회 maps by key), the home's main story volume banners by slug (stored as lossless WebP), the 보물찾기 treasure pictures by `<event ID>-<width>x<height>-<board\|icon>` (stored as lossy WebP), or the boss page's tall boss pictures by boss key (stored as lossy WebP) from a local folder (`<name>.png` each; the 제약해제결전 bosses and 전술 대회 maps are stored as WebP) into the local asset store and records them in the development database. With `s3://<bucket>/` as the store it only uploads, and the server records them; `mollu raid-pictures-fill` records them again |
| `mollu story-pictures main_chapter <folder> [store]` | Uploads the home's main story chapter key art from a local folder (`<name>.png` or `<name>.jpg` each, `<name>` such as `kr-p2-vol2-odysseia-c1-first`, the notice's picture without metadata) into the local asset store and records it in the development database. Each is scaled to at most 1600px wide and stored as WebP; no chapter key art is pinned yet, so it fails until its SHA-256 pins are in the code. With `s3://<bucket>/` as the store it only uploads, and the server records them (`mollu-fill-story-main-chapter`) |
| `mollu coupon-picture <file> [store]` | Uploads one 쿠폰 picture (a `.png` or `.jpg`, taken with the user's OK per file) into the local asset store, or `s3://<bucket>/`, as `coupons/picture/<hash>.webp` (scaled to at most 1600px wide), and prints the key. The coupon draft names it as `pictureKey`, with the file's address as `pictureSourceUrl`; nothing is recorded in a database |
| `mollu detail-pictures <school\|weapon\|skill\|equipment\|gear\|gift\|reward_item\|reward_equipment\|reward_currency\|reward_furniture\|raid_grade\|boss_skill> <folder> [store]` | Uploads the student detail pictures of one kind (school emblems by `School` code, weapon pictures by `WeaponImg`, skill icons by skill `Icon`, equipment icons by `<Category>_T<tier>`, 애용품 pictures by student ID, gift icons by item ID), or the boss page's reward pictures (reward items, equipment, currencies and trophies by SchaleDB ID, rank grade pictures by grade: `platinum`, `gold`, `silver`, `bronze`), or the boss skill icons by skill `Icon` in lower case from a local folder (`<code>.png` each; weapons, equipment, 애용품, gifts and all reward pictures are stored as WebP) into the local asset store and records them in the development database. Every picture must match its SHA-256 pin (`DetailPictureHashes`, the reward kinds `RewardPictureHashes`, the boss skill icons `BossSkillPictureHashes`); a kind with a picture off its pins fails. With `s3://<bucket>/` as the store it only uploads, and the server records them; `mollu detail-pictures-fill` records them again |
| `mollu brand-marks <folder> [store]` | Uploads the home's official X and YouTube marks (the owners' files, unmodified, renamed `x-black.png` (`logo-black.png`), `x-white.svg` (`logo.svg`) and `youtube.png` (`yt_icon_red_digital.png`)) from a local folder into `brand/` of the local asset store (`storage/assets/`, ignored by Git). Each file must have the SHA-256 pinned in the code. `mollu ui-sprites-fill` then records them in the development database; with `s3://<bucket>/` as the store it only uploads, and the server records them (`mollu-fill-ui-sprites`). Never commit the files |
| `mollu ui-terrain-aptitude <folder> [store]` | Uploads the student detail's six terrain aptitude faces (`d.png`, `c.png`, `b.png`, `a.png`, `s.png`, `ss.png`) from a local folder into `ui/icons/terrain-aptitude/` of the local asset store, as `mollu brand-marks`. Each file must have the SHA-256 pinned in the code. `mollu ui-sprites-fill` then records them; with `s3://<bucket>/` it only uploads (`mollu-fill-ui-sprites` records them). Never commit the files |
| `mollu portrait-boxes [store]` | Measures the opaque box and horizontal mass center of each stored full-body (`portrait`) picture whose row has none yet (pictures copied before the copy measured them) and records them in the development database. Reads the local asset store (`storage/assets/`, or `file:<folder>` as the store) and sends no request; running it again only measures what is still missing. Run after `mollu student-art portrait` |
| `mollu card-picture-worker` | Carries out the card picture jobs in the spool folder (`storage/card-picture-spool`): uploads, copies and deletes in the asset store, and the CloudFront invalidation when a distribution is set. In development the uploads are already in the local store. Production runs it as a systemd unit (private operations docs) |
| `mollu recruitment-banners` | Loads the recruitment banner file (`server/src/main/resources/base-data/recruitment-banners.json`) into the development database, upserting by source notice and pickup student. Run after `mollu import`. It refuses the file until its `"reviewed"` is true; production steps in the private operations docs |
| `mollu recruitment-event-proposal` | Writes the proposed event run of every row of the recruitment banner file, from the development database, to `storage/recruitment-event-proposal.md`: one line per banner with the rule used and the candidate runs. A person checks each line against its notice before any run ID goes into the file. Run after `mollu import` |
| `mollu recruitment-event-fill` | Sets the event run of the banners already in the development database from the rows of the banner file marked `"eventChecked": true`, only where the banner has none (the import skips loaded notices). A set value is never overwritten; the log line counts filled, unchanged, conflict, unknownEvent and notFound rows, and a run again changes nothing. Run after `mollu import` and `mollu recruitment-banners`; production steps in the private operations docs |
| `mollu clean-card-pictures` | Removes old unsaved card pictures and stray files, purges old removed rows, and deletes moderation records and handled reports past 3 years. Production runs it as a systemd unit (private operations docs) |
| `java -jar <jar> fetch-official-pictures` | Fetches the official pictures the admin asked for, once each, from their official image host, checks them and leaves each with its WebP in the picture folder (`storage/official-pictures`) for the upload step. It has no `mollu` command: production runs it as its own systemd unit with no AWS rights, started when the admin screen saves a request, and by an hourly timer while a request still needs a run (private operations docs) |
| `java -jar <jar> upload-official-pictures` | Checks again each picture the fetch step left in the picture folder and uploads its WebP to the asset store under its source hash, then marks the request done; `mollu event-pictures-fill key_art` and the story fill then record it. No `mollu` command: production runs it as its own systemd unit with the asset role, started when a fetch run ends, and by an hourly timer while a request is still fetched (private operations docs) |

Web packages are installed with `npm ci`, and new ones are added with an exact version.

The browser tests throw the JAR's log away. If the JAR does not start and Playwright says only
`Process from config.webServer was not able to start`, run again with
`$env:DEBUG = 'pw:webserver'` to see its log.

Sign-up starts closed: only the admin can sign up. To open it on the development database:

```sql
update app_settings set signup_open = true, updated_at = now() where id = 1;
```

Paths under `docs/` in code comments point to the private design and planning documents, which
are not part of this repository.

## Production

A small, single-region setup on AWS (Seoul):

- One EC2 instance (Amazon Linux 2023, arm64) runs the app, PostgreSQL and Caddy (HTTPS). No Docker.
- Deploys run from GitHub Actions: OIDC to AWS, then SSM Run Command on the instance. Merging into `main` deploys.
- Database backups go to S3.
- Images are served from a private S3 bucket through CloudFront.
- The infrastructure is written in Terraform (`infra/terraform`).

## Branches

`develop` is the default branch; work branches (`feat/*`, `fix/*`, `docs/*`) start from it and
merge back with a regular merge. `main` is production.

## License

- Code: [Apache License 2.0](LICENSE). See `NOTICE` for what it does not cover.
- Logo and favicons: not covered by the Apache License 2.0; all rights reserved. These are
  `web/src/assets/logo/` and, in `web/public/`, `favicon-light.svg`, `favicon-dark.svg`,
  `favicon-32.png` and `apple-touch-icon.png` (the list is in `NOTICE`).
- Fonts: GyeonggiTitle (경기천년제목, `web/src/fonts/`) ships as Gyeonggi Province's official
  files, unmodified; Pretendard (from its npm package) is under the SIL Open Font License 1.1.
  See `web/public/licenses/fonts.txt`.
- JavaScript libraries bundled into the web app keep their own licenses; the build writes their
  notices to `/licenses/javascript.txt`.
- Blue Archive and its game content are the property of NEXON and NEXON Games.
