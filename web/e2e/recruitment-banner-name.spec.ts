import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { applyDarkTheme } from './theme-attribute';

// The chosen banner on the record form (direction.md 63.5, "The name on one line at 320"): under
// 30rem 「바꾸기」 takes its own line under the period, so a costume name fits whole beside the
// icon; from 30rem the row is as before. Made-up data only, served in place of the API.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const ART = '/e2e-made-up/art.png';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PERIOD = { startsAt: '2026-12-08T02:00:00Z', endsAt: '2026-12-22T01:59:00Z' };
const PICKUP = 90_001;
const NAME = '세리나(크리스마스)';

const BANNER = {
  id: 1,
  periodId: 10,
  type: 'pickup',
  rerun: true,
  stackScope: 'regular',
  ...PERIOD,
  pickups: [{ id: PICKUP, name: NAME, collectionUrl: ART }],
  recorded: true,
  event: null,
};

const RECORD = {
  banner: BANNER,
  createdAt: '2026-12-16T03:00:00Z',
  updatedAt: '2026-12-16T03:00:00Z',
  pulls: 10,
  gemPulls: 10,
  ticketPulls: 0,
  freePulls: 0,
  star3Count: 0,
  studentsUnnamed: false,
  startStack: 0,
  startStackTyped: false,
  endStack: 10,
  halfFailures: 0,
  derivedHalfFailures: 0,
  pityMode: 'auto',
  manualReason: null,
  ownChoice: false,
  memo: null,
  students: [],
  warnings: [],
};

async function serve(page: Page): Promise<void> {
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({
      json: {
        students: [
          {
            id: PICKUP,
            name: NAME,
            aliases: [],
            attackType: 'explosion',
            defenseType: 'light',
            exTags: [],
            hasUniqueItem: true,
            releasedGlobal: true,
            releasedJp: true,
            role: 'striker',
            tacticRole: 'dealer',
            starGrade: 3,
            imageUrl: ART,
          },
        ],
        anyReleasedOn: false,
      },
    }),
  );
  await page.route('**/api/v1/me/students', (route) => route.fulfill({ json: { students: [] } }));
  await page.route('**/api/v1/me/recruitment/banners*', (route) =>
    route.fulfill({
      json: { hasMore: false, periods: [{ id: 10, ...PERIOD, banners: [BANNER] }] },
    }),
  );
  await page.route('**/api/v1/me/recruitment/records/*', (route) =>
    route.fulfill({
      json: { banner: BANNER, record: RECORD, prefill: { value: 0, fromBannerId: null } },
    }),
  );
}

function measure(page: Page) {
  return page.locator('.rr-part .rr-chosen').evaluate((row) => {
    const name = row.querySelector('.rr-pick-name') as HTMLElement;
    const metas = row.querySelectorAll('.rr-pick-meta');
    const period = metas[metas.length - 1].getBoundingClientRect();
    const button = (row.querySelector('.text-action') as HTMLElement).getBoundingClientRect();
    const box = row.getBoundingClientRect();
    // scrollWidth hides up to a scrollbar's width in Chromium, so try to scroll sideways instead.
    window.scrollTo(9999, window.scrollY);
    const sideways = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return {
      sideways,
      title: name.title,
      cut: name.scrollWidth - name.clientWidth,
      height: name.getBoundingClientRect().height,
      fontSize: getComputedStyle(name).fontSize,
      periodBottom: period.bottom,
      button: {
        top: button.top,
        bottom: button.bottom,
        right: button.right,
        height: button.height,
      },
      rowRight: box.right,
      rowTop: box.top,
      rowBottom: box.bottom,
    };
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`the chosen banner's name is one line in full at 320 and 390 (63.5, ${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me/recruitment/1');
      await expect(page.locator('.rr-part .rr-chosen .rr-pick-name')).toHaveText(NAME);
      const m = await measure(page);
      console.log(`banner name ${scheme} ${width}: ${JSON.stringify(m)}`);
      expect.soft(m.sideways, `sideways at ${width}`).toBeLessThanOrEqual(0);
      expect.soft(m.title, `title at ${width}`).toBe(NAME);
      expect.soft(m.cut, `name shown in full at ${width}`).toBeLessThanOrEqual(0);
      expect.soft(m.height, `name on one line at ${width}`).toBeLessThan(30);
      expect.soft(m.button.height, `바꾸기 44px at ${width}`).toBeGreaterThanOrEqual(44);
      if (width < 480) {
        expect
          .soft(m.button.top, `바꾸기 under the period at ${width}`)
          .toBeGreaterThanOrEqual(m.periodBottom);
        expect
          .soft(m.rowRight - m.button.right, `바꾸기 right-aligned at ${width}`)
          .toBeLessThan(1);
      } else {
        // As before: 바꾸기 on the name's row, right of the text and centred on the row.
        expect
          .soft(m.button.top, `바꾸기 beside the text at ${width}`)
          .toBeLessThan(m.periodBottom);
        expect
          .soft(
            Math.abs((m.button.top + m.button.bottom) / 2 - (m.rowTop + m.rowBottom) / 2),
            `바꾸기 centred on the row at ${width}`,
          )
          .toBeLessThan(1);
        expect.soft(m.fontSize, `name size unchanged at ${width}`).toBe('16px');
      }
    }
  });
}

test('a name that still does not fit at 320 takes one size smaller (63.5)', async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  // The longest real one (rules.md 6): 179px at 16px, past the 171px beside the icon at 320.
  const long = '스나오오카미 시로코(라이딩)';
  const banner = { ...BANNER, pickups: [{ id: PICKUP, name: long, collectionUrl: ART }] };
  // Routes added later answer first.
  await page.route('**/api/v1/me/recruitment/records/*', (route) =>
    route.fulfill({
      json: { banner, record: { ...RECORD, banner }, prefill: { value: 0, fromBannerId: null } },
    }),
  );
  for (const [width, size] of [
    [320, '14px'],
    [1440, '16px'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/recruitment/1');
    await expect(page.locator('.rr-part .rr-chosen .rr-pick-name')).toHaveText(long);
    const m = await measure(page);
    expect.soft(m.fontSize, `size at ${width}`).toBe(size);
    expect.soft(m.cut, `shown in full at ${width}`).toBeLessThanOrEqual(0);
    expect.soft(m.title, `title at ${width}`).toBe(long);
    expect.soft(m.sideways, `sideways at ${width}`).toBeLessThanOrEqual(0);
  }
});
