import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { comingSoonScreens } from '../src/siteNav';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, expectNamesOneLine } from './editor';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import { READ_EXAMPLE_ID, readPath } from './tactics';

// Every screen at a phone's width and at the three desktop widths (design rules 5 and 6): no
// sideways scroll (expectNoSidewaysScroll) and every name on one line (expectNamesOneLine). The
// routes are the route table of web/src/App.tsx; add a route there, add it here. Member and
// admin screens use one sign-up each, made before the tests.

const WIDTHS = [390, 1280, 1440, 1920] as const;

type Viewer = 'guest' | 'member' | 'admin';

/** A seeded student of the run (e2e/tactics.ts READ_STUDENTS). */
const STUDENT_ID = 10001;

/** The member's own tactic, made in beforeAll, for the editor and its preview. */
const OWN_TACTIC = ':own';

const ROUTES: { path: string; viewer: Viewer }[] = [
  { path: '/', viewer: 'guest' },
  { path: '/future', viewer: 'guest' },
  { path: '/terms', viewer: 'guest' },
  { path: '/privacy', viewer: 'guest' },
  { path: '/inquiry', viewer: 'guest' },
  { path: '/references', viewer: 'guest' },
  { path: '/news', viewer: 'guest' },
  { path: '/coupons', viewer: 'guest' },
  { path: '/students', viewer: 'guest' },
  { path: `/students/${STUDENT_ID}`, viewer: 'guest' },
  { path: '/tactics', viewer: 'guest' },
  // 이벤트 스토리 left the 준비 중 list (direction.md 90.7): its list, and an event the run lacks.
  { path: '/stories/events', viewer: 'guest' },
  { path: '/stories/events/1', viewer: 'guest' },
  { path: readPath(READ_EXAMPLE_ID), viewer: 'guest' },
  { path: `${readPath(READ_EXAMPLE_ID)}/popup`, viewer: 'guest' },
  // The catch-all route: the not-found screen.
  { path: '/no-such-page', viewer: 'guest' },
  { path: '/me', viewer: 'member' },
  { path: '/me/tactics', viewer: 'member' },
  { path: '/me/students', viewer: 'member' },
  { path: '/me/recruitment', viewer: 'member' },
  { path: '/me/recruitment/new', viewer: 'member' },
  { path: '/me/recruitment/1', viewer: 'member' },
  { path: '/tactics/new', viewer: 'member' },
  { path: `/tactics/${OWN_TACTIC}/edit`, viewer: 'member' },
  { path: `/tactics/${OWN_TACTIC}/preview`, viewer: 'member' },
  { path: '/admin/schedule', viewer: 'admin' },
  { path: '/admin/card-pictures', viewer: 'admin' },
  { path: '/admin/inquiries', viewer: 'admin' },
  { path: '/admin/reports', viewer: 'admin' },
  { path: '/admin/settings', viewer: 'admin' },
  ...comingSoonScreens().map(({ item, audience }) => ({
    path: item.href,
    viewer: (audience === 'everyone' ? 'guest' : audience) as Viewer,
  })),
];

/**
 * The defects found on develop, "path width" → what is wrong. Each test here is expected to fail
 * (test.fail); a fixed one passes, which Playwright reports as a failure: take its line out then.
 */
const KNOWN: Record<string, string> = {};

/**
 * Waits until [page] has drawn what it loads: no "불러오는 중" line or busy box left, every image
 * in (a lazy one may wait for the scroll) and the fonts ready.
 */
async function settle(page: Page) {
  await page.waitForFunction(() => {
    if (document.body.textContent.trim() === '') return false;
    if (document.querySelector('[aria-busy="true"]')) return false;
    if ([...document.images].some((image) => image.loading !== 'lazy' && !image.complete)) {
      return false;
    }
    return ![...document.querySelectorAll<HTMLElement>('body *')].some(
      (element) =>
        element.childElementCount === 0 &&
        element.textContent?.includes('불러오는 중') &&
        element.checkVisibility(),
    );
  });
  await page.evaluate(() => document.fonts.ready);
}

/**
 * No sideways scroll: scrolled as far right as it goes, the page stays at 0. Measured by scrollX,
 * not scrollWidth against clientWidth, which in Chromium hides an overflow up to the scrollbar's
 * 15px.
 */
async function expectNoSidewaysScroll(page: Page, where: string) {
  const x = await page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const scrolled = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return scrolled;
  });
  expect.soft(x, `${where}: no sideways scroll`).toBe(0);
}

const signedIn: Partial<Record<Viewer, Awaited<ReturnType<BrowserContext['storageState']>>>> = {};
let ownTactic = '';

async function signUpAs(browser: Browser, viewer: Viewer, subject: string, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signUp(page, subject, name);
  if (viewer === 'member') ownTactic = await createTactic(context, page);
  signedIn[viewer] = await context.storageState();
  await context.close();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await resetAccounts();
  await setSignupOpen(true);
  await signUpAs(browser, 'member', MEMBER_SUBJECT, '너비회원');
  await signUpAs(browser, 'admin', E2E_ADMIN_SUBJECT, '너비운영');
  await setSignupOpen(false);
});

test.afterAll(async () => {
  await resetAccounts();
});

for (const { path, viewer } of ROUTES) {
  for (const width of WIDTHS) {
    const where = `${path} ${width}`;
    test(`${where} (${viewer}): no sideways scroll, names on one line`, async ({ browser }) => {
      const defect = KNOWN[where];
      test.fail(defect !== undefined, defect);
      const context = await browser.newContext({
        viewport: { width, height: 800 },
        storageState: viewer === 'guest' ? undefined : signedIn[viewer],
      });
      const page = await context.newPage();
      await page.goto(path.replace(OWN_TACTIC, ownTactic));
      await settle(page);
      await expectNoSidewaysScroll(page, where);
      await expectNamesOneLine(page, where);
      await context.close();
    });
  }
}
