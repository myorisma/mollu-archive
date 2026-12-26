import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { applyDarkTheme } from './theme-attribute';

// 내 모집 기록's 초회 mark (spec 11.1, direction.md 103): its place on the record card and on the
// form's 나온 학생 tile, the drawn fallback and forced colours. Made-up data only, served in place of
// the API; the pictures are made-up stand-ins at the real ratios.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const ART = '/e2e-made-up/art.png';
const FIRST = '/e2e-made-up/gacha-first.svg';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
// The picture's 40 × 41 box with a 30px circle in the middle.
const FIRST_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="41"><circle cx="20" cy="20.5" r="15" fill="#ff69a5"/></svg>';
const PERIOD = { startsAt: '2026-12-08T02:00:00Z', endsAt: '2026-12-22T01:59:00Z' };
const PICKUP = 90_001;
const OTHER = 90_002;

const student = (id: number, name: string) => ({
  id,
  name,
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

const BANNER = {
  id: 1,
  periodId: 10,
  type: 'pickup',
  rerun: false,
  stackScope: 'regular',
  ...PERIOD,
  pickups: [{ id: PICKUP, name: '세리나(크리스마스)', collectionUrl: ART }],
  recorded: true,
  event: { id: 5, name: '시험 이벤트', keyArtUrl: ART },
};

const copy = (studentId: number, kind: string, isNew = false) => ({
  studentId,
  kind,
  pityTag: kind === 'pickup' ? 'half' : null,
  tagSource: 'auto',
  isNew,
});

const RECORD = {
  banner: BANNER,
  createdAt: '2026-12-16T03:00:00Z',
  updatedAt: '2026-12-16T03:00:00Z',
  pulls: 70,
  gemPulls: 50,
  ticketPulls: 10,
  freePulls: 10,
  star3Count: 3,
  studentsUnnamed: false,
  startStack: 37,
  startStackTyped: false,
  endStack: 7,
  halfFailures: 0,
  derivedHalfFailures: 0,
  pityMode: 'auto',
  manualReason: null,
  ownChoice: false,
  memo: null,
  // The first pickup copy carries New and 초회, the later one neither.
  students: [copy(PICKUP, 'pickup', true), copy(OTHER, 'other'), copy(PICKUP, 'pickup')],
  warnings: [],
};

async function serve(page: Page, { picture }: { picture: 'ok' | 'broken' }): Promise<void> {
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/e2e-made-up/gacha-first.svg', (route) =>
    picture === 'ok'
      ? route.fulfill({ contentType: 'image/svg+xml', body: FIRST_SVG })
      : route.fulfill({ status: 404, body: '' }),
  );
  await page.route('**/api/v1/icons', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.gacha = { ...body.gacha, first: FIRST };
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({
      json: {
        students: [student(PICKUP, '세리나(크리스마스)'), student(OTHER, '코토네')],
        anyReleasedOn: false,
      },
    }),
  );
  await page.route('**/api/v1/me/students', (route) => route.fulfill({ json: { students: [] } }));
  await page.route('**/api/v1/me/recruitment', (route) =>
    route.fulfill({
      json: {
        periods: [{ id: 10, ...PERIOD, pulls: 70, mileageTickets: 0, records: [RECORD] }],
        pityAuto: true,
        addNewStudents: 'ask',
        stacks: { regular: { bannerId: 1, endStack: 7 }, special: null },
        stats: {
          records: 1,
          ceilings: 0,
          halfSuccesses: 1,
          halfFailures: 0,
          gemPulls: 50,
          ticketPulls: 10,
          freePulls: 10,
          gemsSpent: 6000,
          mileageTickets: 0,
          general: { pulls: 70, star3: 3, pickups: 2, namedPulls: 70, exchanges: 0 },
          fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
        },
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/banners*', (route) =>
    route.fulfill({
      json: { hasMore: false, periods: [{ id: 10, ...PERIOD, banners: [BANNER] }] },
    }),
  );
  await page.route('**/api/v1/me/recruitment/records/*', (route) =>
    route.fulfill({
      json: { banner: BANNER, record: RECORD, prefill: { value: 7, fromBannerId: null } },
    }),
  );
}

type Box = { x: number; y: number; right: number; bottom: number };

/**
 * Each tile's marks against its picture, in px from the picture's top left: the 초회 box, the
 * visible circle (5/40 glow in on each side), New and the 픽업 tag; with the page's sideways scroll.
 */
async function measure(page: Page, tiles: string) {
  return page.evaluate((selector) => {
    const box = (element: Element | null, origin: DOMRect): Box | null => {
      if (!element) return null;
      const r = element.getBoundingClientRect();
      return {
        x: r.x - origin.x,
        y: r.y - origin.y,
        right: origin.right - r.right,
        bottom: r.bottom - origin.y,
      };
    };
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tiles: [...document.querySelectorAll(selector)].map((tile) => {
        const pic = (tile.querySelector('.portrait-pic') as HTMLElement).getBoundingClientRect();
        const mark = tile.querySelector('.first-mark');
        return {
          mark: box(mark, pic),
          drawn: mark?.querySelector('svg') != null,
          picture: (mark?.querySelector('img') as HTMLImageElement | null)?.naturalWidth ?? 0,
          newMark: box(tile.querySelector('.pickup-new'), pic),
          pickupTag: box(tile.querySelector('.rr-spick-tag'), pic),
        };
      }),
    };
  }, tiles);
}

const overlaps = (a: Box | null, b: Box | null, width: number) =>
  a !== null &&
  b !== null &&
  a.x < width - b.right &&
  b.x < width - a.right &&
  a.y < b.bottom &&
  b.y < a.bottom;

for (const scheme of ['light', 'dark'] as const) {
  test(`초회 sits at the portrait's top right on the card and under the 픽업 tag in the form (103, ${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, { picture: 'ok' });
    for (const width of [390, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me/recruitment');
      const card = page.locator('#record-1');
      await expect(card.locator('.rr-stars .first-mark img')).toHaveCount(1);
      await expect
        .poll(() =>
          card
            .locator('.rr-stars .first-mark img')
            .evaluate((img) => (img as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
      const list = await measure(page, '#record-1 .rr-stars > li');
      expect.soft(list.sideways, `card sideways at ${width}`).toBeLessThanOrEqual(0);
      expect
        .soft(
          list.tiles.map((tile) => tile.mark !== null),
          `card marks at ${width}`,
        )
        .toEqual([true, false, false]);
      const [first] = list.tiles;
      // The box at right 1.25px and top 9.25px: the circle 4px in from the right, 12px down.
      expect.soft(first.mark?.right, `card mark right at ${width}`).toBeCloseTo(1.25, 0);
      expect.soft(first.mark?.y, `card mark top at ${width}`).toBeCloseTo(9.25, 0);
      expect.soft(first.drawn, `card picture, not the drawing, at ${width}`).toBe(false);
      expect
        .soft(overlaps(first.mark, first.newMark, 72), `card mark clear of New at ${width}`)
        .toBe(false);

      await page.goto('/me/recruitment/1');
      await expect(page.locator('.rr-pick .first-mark')).toHaveCount(1);
      const form = await measure(page, '.rr-pick');
      expect.soft(form.sideways, `form sideways at ${width}`).toBeLessThanOrEqual(0);
      const [tile] = form.tiles;
      expect.soft(tile.mark?.right, `form mark right at ${width}`).toBeCloseTo(1.25, 0);
      expect.soft(tile.mark?.y, `form mark top at ${width}`).toBeCloseTo(9.25, 0);
      // The visible circle starts 2.75px inside the box: 4px under the 픽업 tag's foot.
      const circleTop = (tile.mark?.y ?? 0) + 2.75;
      expect
        .soft(
          circleTop - (tile.pickupTag?.bottom ?? 0),
          `form circle under the 픽업 tag at ${width}`,
        )
        .toBeGreaterThanOrEqual(3.5);
      // A press on the mark reaches the tile's button under it.
      const pressed = await page
        .locator('.rr-pick .first-mark')
        .first()
        .evaluate((mark) => {
          const r = mark.getBoundingClientRect();
          return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button')
            ?.className;
        });
      expect.soft(pressed, `form mark passes the press at ${width}`).toContain('rr-tile');
    }
  });
}

test('without the picture our own mark shows in the same box (103)', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, { picture: 'broken' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/me/recruitment');
  const mark = page.locator('#record-1 .rr-stars .first-mark');
  await expect(mark.locator('svg.first-mark-drawn')).toHaveCount(1);
  await expect(mark.locator('img')).toHaveCount(0);
  const drawn = await mark.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const disc = element.querySelector('.first-mark-disc') as SVGElement;
    return { width: box.width, height: box.height, fill: getComputedStyle(disc).fill };
  });
  expect(drawn).toEqual({ width: 22, height: 23, fill: 'rgb(214, 51, 111)' });
});

test('in forced colours the drawn mark is a CanvasText circle with a Canvas hand (103)', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'forced colours are emulated in Chromium only');
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, { picture: 'broken' });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/me/recruitment');
  const mark = page.locator('#record-1 .rr-stars .first-mark');
  await expect(mark.locator('svg.first-mark-drawn')).toHaveCount(1);
  const colours = await mark.evaluate((element) => {
    const system = (value: string) => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    };
    const disc = getComputedStyle(element.querySelector('.first-mark-disc') as SVGElement);
    const hand = getComputedStyle(element.querySelector('.first-mark-hand') as SVGElement);
    return {
      disc: disc.fill === system('CanvasText'),
      ring: disc.stroke === system('Canvas'),
      hand: hand.stroke === system('Canvas'),
    };
  });
  expect(colours).toEqual({ disc: true, ring: true, hand: true });
});
