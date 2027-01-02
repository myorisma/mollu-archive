import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { E2E_ADMIN_SUBJECT, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET } from './e2e/fake-oidc';
import { e2eAssetsFolder, e2eAssetsStore, e2eSchema, testDatabase } from './e2e/test-database';

// The browser test runs against the built JAR: the same thing that gets deployed, with the web
// build inside it. Build it first (`gradlew e2e` does: it depends on bootJar).
//
// The JAR is started with the TEST_DB_* settings and a schema of its own, never the development
// database. It also gets a local asset store of its own in the OS temp folder: the working folder
// here is web/, so the default store would make web/storage/. e2e/global-setup.ts puts a test
// icon there and removes the schema and the folder when the run ends.
//
// Google sign-in is on, with e2e/fake-oidc.ts in Google's place: made-up client values, an admin
// subject of the fake's, and the test-only addresses (mollu.auth.google.*-uri, which production
// refuses to start with). Nothing goes to Google: the issuer is only compared, never fetched.
const jar = fileURLToPath(new URL('../server/build/libs/mollu-archive.jar', import.meta.url));
if (!existsSync(jar)) {
  throw new Error(`${jar} does not exist. Run the e2e Gradle task, which builds it first.`);
}

// Ports: neither server has a fixed one, so runs in several worktrees can go at once. Each server
// binds port 0, which lets the system pick a free port in the bind itself, and prints the port it
// got. Picking a free port first and handing it to a server would leave a gap until the server
// binds it (seconds for the JAR), in which another program could take it; here there is no such
// gap, so there is nothing to retry. Playwright reads each port from the server's output
// (webServer `wait`: a named group becomes an environment variable of Playwright's process) into
// MOLLU_E2E_OIDC_PORT and MOLLU_E2E_JAR_PORT. The servers start one after the other, so the JAR's
// environment already has the fake's port, and the global setup and the worker processes, which
// start after both, have both. This file is loaded again in every worker; there `baseURL` reads
// the JAR's port.
//
// Playwright's main process loads this file before the servers start. There, ports left in the
// environment by anything else are dropped, and the run's reaper starts (e2e/reaper.ts), which
// cleans up should Playwright be stopped before its own end. The flag, inherited by the workers,
// keeps them from doing either.
if (!process.env.MOLLU_E2E_REAPER) {
  process.env.MOLLU_E2E_REAPER = '1';
  delete process.env.MOLLU_E2E_OIDC_PORT;
  delete process.env.MOLLU_E2E_JAR_PORT;
  // The run's name first, so that the reaper inherits it.
  e2eSchema();
  spawn(process.execPath, [fileURLToPath(new URL('./e2e/reaper.ts', import.meta.url))], {
    stdio: 'ignore',
    windowsHide: true,
  }).unref();
}
const jarPort = process.env.MOLLU_E2E_JAR_PORT;

// `gradlew e2e` passes the JDK 25 it found. Run by hand, `java` on the PATH must be 25 or newer.
const java = process.env.MOLLU_JAVA ?? 'java';
const db = testDatabase();
const schema = e2eSchema();
mkdirSync(e2eAssetsFolder(), { recursive: true });

/**
 * Command-line arguments win over the environment and over application.yml. The fake's port is
 * not known when this file is read, so Spring fills it in from the JAR's environment: a `${...}`
 * placeholder, which cmd.exe leaves as it is (sh would put in the same value).
 */
const oidcPort = '$' + '{MOLLU_E2E_OIDC_PORT}';
const fakeProviderAddresses = [
  `--mollu.auth.google.authorization-uri=http://127.0.0.1:${oidcPort}/authorize`,
  `--mollu.auth.google.token-uri=http://127.0.0.1:${oidcPort}/token`,
  `--mollu.auth.google.jwk-set-uri=http://127.0.0.1:${oidcPort}/jwks`,
];

/**
 * The browser reaches localhost and 127.0.0.1 and resolves no other name. Should a wrong setting
 * send the login to Google's address, the browser fails at once (ERR_NAME_NOT_RESOLVED) instead
 * of reaching Google. A route could not do this: it does not see the request that a redirect
 * makes, and the login start is a redirect.
 *
 * No font hinting: headless Chromium on Linux otherwise rounds every glyph advance to a whole
 * pixel, so text runs wider than in Chromium on Windows, the one other system measured (16 Hangul
 * at 12px: 170.89px against 165.77px, on the CI runner 2026-12-27). Without hinting the runner's
 * widths equal Windows' to the 1/64 px. No effect on Windows.
 */
const chromiumLocalOnly = {
  launchOptions: {
    args: [
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
      '--font-render-hinting=none',
    ],
  },
};

/**
 * The same for Firefox and WebKit, which have no such switch: every other address goes to a proxy
 * that is not there (port 9), so it fails.
 */
const localOnly = { proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' } };

/**
 * The specs that WebKit (and, in the release run, Firefox) run too: the editor's and the read
 * screen's (step 9, 5), with step 11's share window, fork, like, bookmark, popup and player, and
 * the list screens that lead to the read screen (home, list, bookmarks), and 제안/문의, which the read
 * screen's 신고 opens (Step 11k).
 */
const EDITOR_AND_READ = /[\\/](editor|editor-[a-z-]+|read|share|list|inquiry)\.spec\.ts$/;

/** The read screen's back link and its row in one tone (direction.md 5.10c). */
const TACTIC_BACK_AND_ROW = /[\\/](tactic-back|read-row-fork)\.spec\.ts$/;

/**
 * The 미래시, which leans on container queries, :has, light-dark, mask-image, round() and a sticky
 * grid column; Safari is the main phone engine.
 */
const FUTURE = /[\\/]future\.spec\.ts$/;

/** 내 정보's 패스키 추가 dialog, whose WebAuthn start each engine checks in its own way. */
const PASSKEY_ADD = /[\\/]passkey-add\.spec\.ts$/;

/**
 * 내 학생's 표 view saves as the focus leaves a row: in WebKit a pressed star takes the focus only
 * because it has a tabindex. The import reads another site from the browser (CORS).
 */
const MY_STUDENTS = /[\\/]my-students(-save|-import)?\.spec\.ts$/;

/** 학생부: the filters in the address through a reload and Back, in WebKit too (direction.md 68.1). */
const STUDENT_BOOK = /[\\/]student-book\.spec\.ts$/;

/** The student detail: the 폼 swap's replace, Back to 학생부's scroll place, the picture fallbacks (68.2),
 * and its 총력전·대결전 tab (106.6). */
const STUDENT_DETAIL = /[\\/]student-(detail|raids)\.spec\.ts$/;

/**
 * 내 모집 기록: the form's fields, radios and the delete dialog in WebKit too (direction.md 63.11),
 * and the 초회 mark's place (103).
 */
const RECRUITMENT = /[\\/]recruitment(-first-copy|-picks|-exchange-form|-banner-name)?\.spec\.ts$/;

/** Signing up, 내 정보 and logging out. */
const ACCOUNT = /[\\/]account\.spec\.ts$/;

/** 내 정보 in the A form (direction.md 97): its layout in WebKit too. */
const MY_INFO = /[\\/]my-info-layout\.spec\.ts$/;

/** The account's answer moves nothing in the sidebar; its menu list scrolls: WebKit's timing too. */
const SIDEBAR_PLACE = /[\\/]sidebar-place\.spec\.ts$/;

/** The rail's fixed flyouts and labels beside its scroll box, in every engine (direction.md 31.2). */
const RAIL = /[\\/]rail\.spec\.ts$/;

/**
 * The home (direction.md 71): its balance and forms, and 업데이트 소식's notice that opens into its
 * items (71.6), in WebKit too, where the 1440 story form differs (home-balance.spec.ts).
 */
const HOME = /[\\/]home(-balance|-update-note|-tactics-card)?\.spec\.ts$/;

/**
 * Firefox runs only when MOLLU_E2E_FIREFOX=1 is set: once, as a full run, before each develop →
 * main release (`gradlew e2eRelease`, `mollu e2e-release`). The run for each pull request
 * (`gradlew e2e`) keeps to Chromium and WebKit, so it stays shorter. The flag is inherited by the
 * workers, which load this file again and must see the same projects.
 */
const withFirefox = process.env.MOLLU_E2E_FIREFOX === '1';

/**
 * The places the font's metric overrides move (direction.md 3.5). Released Safari ignores the
 * overrides (MDN browser-compat-data: Safari "preview" only), so WebKit runs them twice: as it is,
 * and with the overrides taken out of the CSS (metadata.fontOverride, read by the spec).
 */
const FONT_METRICS = /[\\/]font-metrics\.spec\.ts$/;

/** The tag colours the browser computes (direction.md 69): one of the few specs CI runs. */
const TAG_COLOURS = /[\\/]tag-colours\.spec\.ts$/;

/**
 * The 업데이트 kind tag of the news (direction.md 69): one line beside the date, in WebKit too; and
 * 소식 pressed on /news itself going back to the top and the h1.
 */
const NEWS_TAG = /[\\/]news-(update-tag|page)\.spec\.ts$/;

/**
 * 이벤트 스토리 (direction.md 90): the event page's owned and 미보유 bonus lists in WebKit too, and
 * its stage panel (90.9), whose kept row place matters where there is no scroll anchoring (Safari),
 * and its small video player (90.8).
 */
const EVENTS = /[\\/]event(s|-page|-videos)\.spec\.ts$/;

/** 쿠폰 and its 접속 선물 (direction.md 89, 89.11): a code's line at 320 differs in WebKit, whose glyphs run wider. */
const COUPONS = /[\\/](coupons|login-gifts)\.spec\.ts$/;
const PICKUPS = /[\\/]pickups\.spec\.ts$/;

/** 보스 통계 joined 시즌 정보 (direction.md 88.19): the card's cut line, the grid and the back link. */
const MENU_MERGE = /[\\/]menu-merge\.spec\.ts$/;

/** The 총력전·대결전 kind word (direction.md 88.7): one line in its ink, in WebKit too. */
const KIND_WORD = /[\\/]kind-word\.spec\.ts$/;

/** 보스 스킬 (direction.md 88.6): a description wraps by the engine's own line breaking. */
const BOSS_SKILLS = /[\\/]raid-skills\.spec\.ts$/;

/** The 제약해제결전 and 종합전술시험 pages (direction.md 88.15), in WebKit too. */
const FLOOR_DRILL = /[\\/]floor-drill\.spec\.ts$/;

/** 시즌·보스 정보's season dates (direction.md 88.6): the date lines at 390, where Safari is the phone. */
const RAID_DATES = /[\\/]raid-dates\.spec\.ts$/;

/** 순위 보상 and 점수 보상 (direction.md 88.8 to 88.10): names on one line at 320 and 390, Safari's phone widths. */
const BOSS_REWARDS = /[\\/]boss-rewards\.spec\.ts$/;

/** The boss page by content width (direction.md 88.16): the three forms in Safari too. */
const BOSS_LAYOUT = /[\\/]boss-page-layout\.spec\.ts$/;

/** 보스 통계's graphs (direction.md 88.13): the drag zoom and the arrows in Safari too. */
const STATS_GRAPH = /[\\/]boss-stats-graph\.spec\.ts$/;

/** A year on every date, one line each (direction.md 102): home, /raids and 미래시. */
const YEAR_DATES = /[\\/]year-dates\.spec\.ts$/;

/**
 * 메인 스토리 (direction.md 91.1, 91.4): the landing and focus with no scroll anchoring (Safari),
 * the 부 tabs, and the two date columns on one line, as WebKit's wider glyphs run.
 */
const MAIN_STORY = /[\\/]main-story\.spec\.ts$/;

/** 보물찾기 시뮬레이터 (direction.md 92.6): the dropdowns, placing by mouse, keys and touch, in WebKit too. */
const TREASURE = /[\\/]treasure\.spec\.ts$/;

/** The picture host blocked (the CDN cut-off): every fallback in place, in WebKit too. */
const ASSET_HOST_DOWN = /[\\/]asset-host-down\.spec\.ts$/;
/** The served title against the screen's own (plan 2026-12-31-search-opening, S2). */
const SEARCH_HEAD = /[\\/]search-head\.spec\.ts$/;
/** 보스 통계's party steps and 학생 사용률 halves (direction.md 88.14). */
const RANKING_SEARCH = /[\\/]ranking-search\.spec\.ts$/;
/** 보스 통계's 요약 and 순위별 at 320 to 1920 (direction.md 88.17). */
const BOSS_STATS = /[\\/]boss-stats\.spec\.ts$/;

export default defineConfig({
  testDir: './e2e',
  // Browser tests only: e2e/*.test.ts are Vitest's unit tests of the helpers here.
  testMatch: /\.spec\.ts$/,
  fullyParallel: false,
  // One at a time, and it must stay so: the fake provider has one next-subject slot, and the
  // account tests compare member counts and empty the session table before each test.
  workers: 1,
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    // Undefined in the main process, which needs none (see the ports above).
    baseURL: jarPort ? `http://localhost:${jarPort}` : undefined,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...chromiumLocalOnly } },
    {
      // Only the theme checks run again here, to keep the run short.
      // The site is light unless <html> has data-theme="dark". The OS is left light here, so the
      // attribute alone has to make the page dark. The tests read metadata.theme and add it
      // (e2e/theme-attribute.ts).
      name: 'chromium-dark',
      use: { ...devices['Desktop Chrome'], ...chromiumLocalOnly },
      metadata: { theme: 'dark' },
      testMatch: /theme\.spec\.ts/,
    },
    // The rest (the other account screens, legal pages, theme) runs in Chromium only, to keep the
    // run short.
    // Firefox only in the release run (withFirefox above).
    ...(withFirefox
      ? [
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'], ...localOnly },
            testMatch: [EDITOR_AND_READ, PASSKEY_ADD, RAIL, FONT_METRICS],
          },
        ]
      : []),
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], ...localOnly },
      testMatch: [
        EDITOR_AND_READ,
        FUTURE,
        PASSKEY_ADD,
        ACCOUNT,
        MY_INFO,
        MY_STUDENTS,
        STUDENT_BOOK,
        STUDENT_DETAIL,
        RECRUITMENT,
        SIDEBAR_PLACE,
        RAIL,
        HOME,
        FONT_METRICS,
        TAG_COLOURS,
        NEWS_TAG,
        COUPONS,
        PICKUPS,
        MENU_MERGE,
        KIND_WORD,
        EVENTS,
        BOSS_SKILLS,
        FLOOR_DRILL,
        BOSS_LAYOUT,
        RAID_DATES,
        BOSS_REWARDS,
        STATS_GRAPH,
        YEAR_DATES,
        MAIN_STORY,
        TREASURE,
        TACTIC_BACK_AND_ROW,
        ASSET_HOST_DOWN,
        SEARCH_HEAD,
        RANKING_SEARCH,
        BOSS_STATS,
      ],
    },
    {
      // Released Safari, which ignores the font's metric overrides (FONT_METRICS above).
      name: 'webkit-no-font-override',
      use: { ...devices['Desktop Safari'], ...localOnly },
      metadata: { fontOverride: 'off' },
      testMatch: FONT_METRICS,
    },
  ],
  // Playwright stops both servers when the tests end: when they pass, fail, or on Ctrl+C in the
  // terminal where Playwright runs. When Playwright itself is stopped (a cancelled Gradle build),
  // the reaper does (e2e/reaper.ts). Each command carries the run's name for the reaper to find.
  // Neither has a `url`: Playwright would ask that fixed address before the start, and the port is
  // not known before. `wait` tells when each is ready, and reads its port.
  webServer: [
    {
      // The Node that runs Playwright runs the fake too, stripping its types.
      command: `"${process.execPath}" e2e/fake-oidc.ts --run=${schema}`,
      // The line e2e/fake-oidc.ts prints once it listens.
      wait: { stdout: /Fake OIDC provider on http:\/\/127\.0\.0\.1:(?<mollu_e2e_oidc_port>\d+)/ },
      timeout: 30_000,
      name: 'fake-oidc',
    },
    {
      command: [
        `"${java}"`,
        `-Dmollu.e2e.run=${schema}`,
        '-jar',
        `"${jar}"`,
        ...fakeProviderAddresses.map((a) => `"${a}"`),
        // Every test signs up from 127.0.0.1: the write limits ×1000 (spec 11.4).
        '--mollu.rate-limit.scale=1000',
      ].join(' '),
      // Tomcat's line has the port; the app answers once Spring says it has started.
      wait: { stdout: /Tomcat started on port (?<mollu_e2e_jar_port>\d+)[\s\S]*\bStarted \S+ in / },
      timeout: 120_000,
      name: 'mollu-archive',
      // The JAR's log (stdout) is read for the port and not shown. When it does not start ("not
      // able to start. Exit code: 1"), run again with DEBUG=pw:webserver to see why (the README
      // says how).
      // Environment variables win over `.env`, and this folder has no `.env` anyway. So a real
      // Google client in the repository's `.env` never reaches this JAR.
      env: {
        DB_URL: db.jdbcUrl,
        DB_USER: db.user,
        DB_PASSWORD: db.password,
        // The system picks the port (see the ports above).
        SERVER_PORT: '0',
        SPRING_DATASOURCE_HIKARI_SCHEMA: schema,
        SPRING_FLYWAY_DEFAULT_SCHEMA: schema,
        SPRING_FLYWAY_SCHEMAS: schema,
        MOLLU_ASSETS_STORE: e2eAssetsStore(),
        GOOGLE_CLIENT_ID: FAKE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: FAKE_CLIENT_SECRET,
        ADMIN_PROVIDER: 'google',
        ADMIN_SUBJECT: E2E_ADMIN_SUBJECT,
        // The port is picked at start, so the passkey origins take the JAR's own once it is bound.
        MOLLU_AUTH_PASSKEY_ALLOW_OWN_ORIGIN: 'true',
      },
    },
  ],
});
