import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { applyDarkTheme } from './theme-attribute';

// 「천장 교환」 in the record form of a banner before 2026-11-10 (direction.md 94.1, 78.1; from
// 2026-12-28), saved with the record, and no 설정 part on any banner (72.6). Made-up data only,
// served in place of the API.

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
const PERIOD = { startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
const PICKUP = 90_001;
const OTHER = 90_002;
const NAMES: Record<number, string> = { [PICKUP]: '세리나(크리스마스)', [OTHER]: '코토네' };

const student = (id: number) => ({
  id,
  name: NAMES[id],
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
});

const banner = (id: number, recorded: boolean) => ({
  id,
  periodId: 10,
  type: 'pickup',
  rerun: false,
  stackScope: 'regular',
  ...PERIOD,
  pickups: [{ id: PICKUP, name: NAMES[PICKUP], collectionUrl: ART }],
  recorded,
  event: null,
});

function recordOf(bannerId: number, pulls: number) {
  return {
    banner: banner(bannerId, true),
    createdAt: '2026-10-28T03:00:00Z',
    updatedAt: '2026-10-28T03:00:00Z',
    pulls,
    gemPulls: pulls,
    ticketPulls: 0,
    freePulls: 0,
    star3Count: 0,
    studentsUnnamed: false,
    startStack: null,
    startStackTyped: false,
    endStack: null,
    halfFailures: 0,
    derivedHalfFailures: null,
    pityMode: 'auto',
    manualReason: null,
    ownChoice: false,
    memo: null,
    students: [],
    warnings: [],
  };
}

/**
 * Serves one old-rule period: banner 2 saved with [otherPulls], banner 1 saved with [ownPulls]
 * (none when null). A record save keeps what it sends.
 */
async function serve(page: Page, otherPulls: number, ownPulls: number | null) {
  const state = { puts: [] as { exchanges?: unknown }[] };
  const records = () => [
    recordOf(2, otherPulls),
    ...(ownPulls === null ? [] : [recordOf(1, ownPulls)]),
  ];
  const points = otherPulls + (ownPulls ?? 0);
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students: [student(PICKUP), student(OTHER)], anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) => route.fulfill({ json: { students: [] } }));
  await page.route('**/api/v1/me/recruitment', (route) =>
    route.fulfill({
      json: {
        periods: [
          {
            id: 10,
            ...PERIOD,
            pulls: points,
            mileageTickets: null,
            records: records(),
            exchanges: {
              points,
              students: [],
              pointsLeft: points,
              canExchange: points >= 200,
              warnings: [],
              checkNeeded: false,
              pickups: [
                { id: PICKUP, name: NAMES[PICKUP], collectionUrl: ART, bannerType: 'pickup' },
              ],
            },
          },
        ],
        pityAuto: true,
        addNewStudents: 'ask',
        stacks: { regular: null, special: null },
        stats: {
          records: records().length,
          ceilings: 0,
          halfSuccesses: 0,
          halfFailures: 0,
          gemPulls: points,
          ticketPulls: 0,
          freePulls: 0,
          gemsSpent: points * 120,
          mileageTickets: 0,
          general: { pulls: points, star3: 0, pickups: 0, namedPulls: points, exchanges: 0 },
          fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
        },
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/banners*', (route) =>
    route.fulfill({
      json: {
        hasMore: false,
        periods: [{ id: 10, ...PERIOD, banners: [banner(1, ownPulls !== null), banner(2, true)] }],
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/records/1*', async (route) => {
    if (route.request().method() === 'PUT') {
      state.puts.push(route.request().postDataJSON() as { exchanges?: unknown });
    }
    await route.fulfill({
      json: {
        banner: banner(1, true),
        record: ownPulls === null && route.request().method() === 'GET' ? null : recordOf(1, 60),
        prefill: { value: null, fromBannerId: null },
        newStudents: { offered: [], added: [] },
      },
    });
  });
  return state;
}

const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`a new record passing 200 gets 천장 교환, and a pick is saved with it (94.1, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    for (const width of [390, 1440]) {
      const state = await serve(page, 150, null);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me/recruitment/1');
      await expect(page.getByRole('heading', { name: '모집 학생 목록' })).toBeVisible();
      // No 설정 part, and no stack part before 2026-11-10 (72.6).
      await expect(page.getByRole('heading', { name: '설정' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: '스택' })).toHaveCount(0);
      const part = page.getByRole('region', { name: '천장 교환' });
      await page.getByRole('textbox', { name: '청휘석' }).fill('40');
      await expect(part).toHaveCount(0);
      await page.getByRole('textbox', { name: '청휘석' }).fill('60');
      await expect(part).toBeVisible();
      const box = part.getByRole('combobox', { name: '이름으로 찾기' });
      await box.fill('세리나');
      await box.press('Enter');
      await expect(part.locator('.rr-tally')).toHaveText('1 / 1명');
      await expect(part.getByRole('combobox')).toHaveCount(0);
      await expect(part.locator('.rr-pick .rr-new-corner.is-on')).toHaveCount(1);
      // The New line is the last line of 모집 학생 목록 (72.6).
      await expect(
        page
          .getByRole('region', { name: '모집 학생 목록' })
          .getByRole('group', { name: 'New 학생을 내 학생에' }),
      ).toBeVisible();
      expect(await sideways(page), `no sideways scroll at ${width}`).toBe(0);
      await page.getByRole('button', { name: '저장', exact: true }).click();
      await expect.poll(() => state.puts.length).toBe(1);
      expect(state.puts[0].exchanges).toEqual([{ studentId: PICKUP, isNew: true }]);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

test('the list row shows the exchanges only, and 천장 교환 lands on the form part (78.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, 150, 250);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/recruitment');
  const link = page.getByRole('link', { name: '천장 교환', exact: true });
  await expect(link).toHaveAttribute('href', '/me/recruitment/1#exchange');
  await link.click();
  await expect(page).toHaveURL(/\/me\/recruitment\/1#exchange$/);
  await expect(page.getByRole('heading', { name: '천장 교환' })).toBeFocused();
});

test('the old-rule pull fields hold five digits and 회 at 320 and 390 (72.1)', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, 150, null);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/recruitment/1');
    for (const name of ['청휘석', '티켓', '무료']) {
      const field = page.getByRole('textbox', { name, exact: true });
      await field.fill('99999');
      // The digits are not cut inside the input, and 회 stays inside the plate on the same line.
      const fit = await field.evaluate((input) => {
        const plate = input.parentElement as HTMLElement;
        const unit = plate.querySelector('.rr-unit') as HTMLElement;
        const box = plate.getBoundingClientRect();
        const end = unit.getBoundingClientRect();
        return {
          cut: input.scrollWidth - input.clientWidth,
          inside: end.right <= box.right + 0.5 && end.top >= box.top && end.bottom <= box.bottom,
        };
      });
      expect(fit.cut, `${name} digits cut at ${width}`).toBeLessThanOrEqual(0);
      expect(fit.inside, `${name} 회 outside its plate at ${width}`).toBe(true);
    }
    expect(await sideways(page), `no sideways scroll at ${width}`).toBe(0);
  }
});
