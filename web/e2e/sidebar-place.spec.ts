import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';

// The sidebar's account place and its menu list's cue (docs/design/direction.md 31.1 "Account
// place, one height", "More below, more above"): the account's answer moves nothing above the foot,
// the current page's row is in view, and an edge with hidden rows says so.

const ROWS_KEY = 'mollu-archive.account-rows';

test.beforeEach(async ({ page }) => {
  await resetAccounts();
  await setSignupOpen(true);
  await page.setViewportSize({ width: 1280, height: 720 });
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

/** Holds the account's answer on the next screens until the returned function is called. */
async function holdAccount(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

const storedRows = (page: Page) => page.evaluate((key) => localStorage.getItem(key), ROWS_KEY);
const storeTwoRows = (page: Page) =>
  page.evaluate((key) => localStorage.setItem(key, '2'), ROWS_KEY);
const listOf = (page: Page) => page.locator('.frame-side .frame-nav-list');
const placeOf = (page: Page) => page.locator('.frame-side .frame-account-place');

/** Waits for the account's answer and the fonts, after which the sidebar changes the key no more. */
async function expectAnswered(page: Page, member: boolean) {
  await expect(
    placeOf(page).getByRole('button', { name: member ? '로그아웃' : '로그인' }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function inquiryTop(page: Page): Promise<number> {
  await page.evaluate(() => document.fonts.ready);
  return page
    .locator('.frame-side .frame-inquiry-link')
    .evaluate((link) => link.getBoundingClientRect().top);
}

for (const { who, name, rows, height } of [
  { who: 'a guest', name: null, rows: null, height: 47 },
  { who: 'a name of 2 letters', name: '하나', rows: null, height: 47 },
  { who: 'a name of 8 letters, remembered', name: '가나다라마바사아', rows: '2', height: 70 },
  {
    who: 'a name of 16 letters, remembered',
    name: '가나다라마바사아자차카타파하가나',
    rows: '2',
    height: 70,
  },
]) {
  test(`the account's answer does not move 제안/문의: ${who}`, async ({ page }) => {
    if (name) await signUp(page, MEMBER_SUBJECT, name);
    else await page.goto('/terms');
    await expectAnswered(page, name !== null);
    await page.evaluate((key) => localStorage.removeItem(key), ROWS_KEY);
    if (rows) await storeTwoRows(page);
    const release = await holdAccount(page);
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(placeOf(page)).toBeEmpty();
    const before = await inquiryTop(page);
    release();
    await expect(
      placeOf(page).getByRole('button', { name: name ? '로그아웃' : '로그인' }),
    ).toBeVisible();
    expect(await inquiryTop(page)).toBeCloseTo(before, 1);
    expect(await storedRows(page)).toBe(rows);
    expect(
      await placeOf(page).evaluate((place) => place.getBoundingClientRect().height),
    ).toBeCloseTo(height, 1);
  });
}

test('a failed account request keeps the remembered rows and does not move 제안/문의', async ({
  page,
}) => {
  await page.goto('/terms');
  await expectAnswered(page, false);
  await storeTwoRows(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    await held;
    await route.fulfill({ status: 500 });
  });
  await page.goto('/terms');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(placeOf(page)).toBeEmpty();
  const before = await inquiryTop(page);
  release();
  await expect(placeOf(page).getByRole('button', { name: '로그인' })).toBeVisible();
  expect(await inquiryTop(page)).toBeCloseTo(before, 1);
  expect(await storedRows(page)).toBe('2');
});

test('a visit below 64rem and one with the rail leave the remembered rows', async ({ page }) => {
  // A one-row name, whose plate in the open sidebar would remove the key.
  await signUp(page, MEMBER_SUBJECT, '하나');
  await expectAnswered(page, true);
  await storeTwoRows(page);
  await page.setViewportSize({ width: 800, height: 720 });
  await page.goto('/terms');
  await page.getByRole('banner').getByRole('button', { name: '메뉴' }).click();
  const drawer = page.getByRole('dialog', { name: '메뉴' });
  await expect(drawer.getByText('하나 선생님')).toBeVisible();
  expect(await drawer.locator('.frame-account-place').evaluate((place) => place.clientHeight)).toBe(
    47,
  );
  expect(await storedRows(page)).toBe('2');

  await page.evaluate(() => localStorage.setItem('mollu-archive.nav-collapsed', 'collapsed'));
  // Widened on a blank page, so that the open sidebar is never on screen.
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/terms');
  await expect(page.locator('.frame-side')).toHaveAttribute('data-collapsed');
  await expect(page.locator('.frame-rail-account')).toBeVisible();
  expect(await placeOf(page).evaluate((place) => place.clientHeight)).toBe(44);
  expect(await storedRows(page)).toBe('2');
});

test("내 학생's row is in view once the account's answer adds it", async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '하나');
  const release = await holdAccount(page);
  await page.goto('/me/students');
  await expect(listOf(page)).toBeVisible();
  await expect(listOf(page).getByRole('link', { name: '내 학생' })).toHaveCount(0);
  release();
  const row = listOf(page).getByRole('link', { name: '내 학생' });
  await expect(row).toHaveAttribute('aria-current', 'page');
  // Whole, and clear of the 16px shade at both edges.
  const room = await row.evaluate((link) => {
    const list = (link.closest('.frame-nav-list') as HTMLElement).getBoundingClientRect();
    const { top, bottom } = link.getBoundingClientRect();
    return { above: top - list.top, below: list.bottom - bottom };
  });
  expect(room.above).toBeGreaterThanOrEqual(15);
  expect(room.below).toBeGreaterThanOrEqual(15);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the list says at each edge that rows are hidden, in forced colours too', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '하나');
  await page.goto('/future');
  await expect(listOf(page).getByRole('link', { name: '내 정보' })).toBeAttached();
  /** The cue drawn at each edge: its width, its line and whether it has the shade; null for none. */
  const cues = () =>
    listOf(page).evaluate((list) => {
      const frame = list.parentElement as HTMLElement;
      const drawn = (pseudo: '::before' | '::after', side: 'Top' | 'Bottom') => {
        const style = getComputedStyle(frame, pseudo);
        if (style.content === 'none') return null;
        return {
          width: style.width,
          line: `${style[`border${side}Width`]} ${style[`border${side}Style`]}`,
          shade: style.backgroundImage !== 'none',
        };
      };
      return { above: drawn('::before', 'Top'), below: drawn('::after', 'Bottom') };
    });
  const scrollTo = (to: 'middle' | 'end') =>
    listOf(page).evaluate((list, where) => {
      const most = list.scrollHeight - list.clientHeight;
      list.scrollTop = where === 'end' ? most : most / 2;
    }, to);
  // As wide as the 15rem sidebar.
  const cue = { width: '240px', line: '2px solid', shade: true };

  await expect.poll(cues).toEqual({ above: null, below: cue });
  await scrollTo('middle');
  await expect.poll(cues).toEqual({ above: cue, below: cue });
  // A press on the cue reaches the list under it.
  expect(
    await listOf(page).evaluate((list) => {
      const box = list.getBoundingClientRect();
      return [box.top + 6, box.bottom - 6].map((y) =>
        list.contains(document.elementFromPoint(box.left + box.width / 2, y)),
      );
    }),
  ).toEqual([true, true]);

  await page.emulateMedia({ forcedColors: 'active' });
  // Where the engine can emulate them.
  if (await page.evaluate(() => matchMedia('(forced-colors: active)').matches)) {
    // The panel's 1px forced-colours edge takes the last pixel.
    const line = { ...cue, width: '239px', shade: false };
    await expect.poll(cues).toEqual({ above: line, below: line });
  }
  await page.emulateMedia({ forcedColors: 'none' });

  await scrollTo('end');
  await expect.poll(cues).toEqual({ above: cue, below: null });

  // Not under 29rem of height, where the whole sidebar scrolls, nor in the rail.
  await page.setViewportSize({ width: 1280, height: 450 });
  await expect.poll(cues).toEqual({ above: null, below: null });
  await page.setViewportSize({ width: 1280, height: 720 });
  // Scrolling by itself again, the cue follows wherever the browser left the list.
  await expect
    .poll(async () => {
      const { above, below } = await cues();
      const hidden = await listOf(page).evaluate((list) => ({
        above: list.scrollTop > 1,
        below: list.scrollHeight - list.clientHeight - list.scrollTop > 1,
      }));
      return (
        (hidden.above || hidden.below) &&
        (above !== null) === hidden.above &&
        (below !== null) === hidden.below
      );
    })
    .toBe(true);
  await page.locator('.frame-side').getByRole('button', { name: '사이드 메뉴 접기' }).click();
  await expect.poll(cues).toEqual({ above: null, below: null });
});

/** How the open sidebar stands: its own scroll, the list's, and what the foot covers. */
const standing = (page: Page) =>
  page.locator('.frame-side').evaluate((side) => {
    const part = (selector: string) => side.querySelector(selector) as HTMLElement;
    const list = part('.frame-nav-list');
    const listBox = list.getBoundingClientRect();
    const inquiry = part('.frame-inquiry-link').getBoundingClientRect();
    const foot = part('.frame-foot').getBoundingClientRect();
    const row = list.querySelector('[aria-current="page"]')?.getBoundingClientRect();
    return {
      scrolled: side.scrollTop,
      over: side.scrollHeight - side.clientHeight,
      sideways: side.scrollWidth - side.clientWidth,
      listScrolled: list.scrollTop,
      // The list's end is where its bottom cue is drawn.
      covered: Math.max(inquiry.bottom, listBox.bottom) > foot.top + 0.5,
      endShown: inquiry.top >= 0 && foot.bottom <= window.innerHeight + 0.5,
      rowShown:
        row !== undefined &&
        row.top >= listBox.top - 0.5 &&
        row.bottom <= Math.min(listBox.bottom, window.innerHeight) + 0.5,
    };
  });

for (const { who, name, least } of [
  { who: 'a one-row name', name: '하나', least: 518 },
  { who: 'a two-row name', name: '가나다라마바사아', least: 541 },
]) {
  test(`in a low window the foot covers nothing, the whole sidebar scrolls: ${who}`, async ({
    page,
  }) => {
    await page.route('**/logout', (route) => route.fulfill({ status: 500 }));
    await signUp(page, MEMBER_SUBJECT, name);
    await expectAnswered(page, true);
    const toEnd = () =>
      page.locator('.frame-side').evaluate((side) => side.scrollTo(0, side.scrollHeight));
    for (const height of [466, 480, 500, 540]) {
      await page.setViewportSize({ width: 1280, height });
      await page.goto('/me/students');
      await expectAnswered(page, true);
      // As it opens: the list alone was scrolled, to the current page's row.
      const opened = await standing(page);
      expect(opened, `at ${height}`).toMatchObject({
        scrolled: 0,
        sideways: 0,
        covered: false,
        rowShown: true,
      });
      expect(opened.listScrolled, `at ${height}`).toBeGreaterThan(0);
      expect(opened.over > 0, `the sidebar scrolls at ${height}`).toBe(height < least);
      await toEnd();
      expect(await standing(page), `the end at ${height}`).toMatchObject({
        covered: false,
        endShown: true,
      });
    }

    // At 600 everything fits and the list alone scrolls, until the logout failure band comes.
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto('/me/students');
    await expectAnswered(page, true);
    expect(await standing(page)).toMatchObject({ over: 0, covered: false, endShown: true });
    expect((await standing(page)).listScrolled).toBeGreaterThan(0);
    await placeOf(page).getByRole('button', { name: '로그아웃' }).click();
    await expect(page.locator('.frame-side .frame-alert')).toBeVisible();
    await toEnd();
    expect(await standing(page)).toMatchObject({ covered: false, endShown: true });
  });
}

test('the wheel goes on from the list to the sidebar, and the page stays', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'other engines hold or move the page their own way');
  await signUp(page, MEMBER_SUBJECT, '가나다라마바사아');
  await expectAnswered(page, true);
  const scrolls = () =>
    page.locator('.frame-side').evaluate((side) => {
      const list = side.querySelector('.frame-nav-list') as HTMLElement;
      return {
        listLeft: Math.round(list.scrollHeight - list.clientHeight - list.scrollTop),
        sideLeft: Math.round(side.scrollHeight - side.clientHeight - side.scrollTop),
        page: window.scrollY,
      };
    });
  for (const height of [500, 900]) {
    await page.setViewportSize({ width: 1280, height });
    await page.goto('/terms');
    await expectAnswered(page, true);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBeGreaterThan(200);
    const box = await listOf(page).boundingBox();
    if (!box) throw new Error('no list');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // Each turn apart, as the engine keeps one gesture on the box it started on.
    for (let turn = 0; turn < 5; turn += 1) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(300);
    }
    expect(await scrolls(), `at ${height}`).toEqual({ listLeft: 0, sideLeft: 0, page: 0 });
  }
});

for (const height of [600, 720]) {
  test(`the logout failure band leaves the current page's row in view at ${height}`, async ({
    page,
  }) => {
    await page.route('**/logout', (route) => route.fulfill({ status: 500 }));
    await signUp(page, MEMBER_SUBJECT, '가나다라마바사아');
    await expectAnswered(page, true);
    await page.setViewportSize({ width: 1280, height });
    const failLogout = async () => {
      await placeOf(page).getByRole('button', { name: '로그아웃' }).click();
      await expect(page.locator('.frame-side .frame-alert')).toBeVisible();
    };
    const row = () =>
      listOf(page).evaluate((list) => {
        const box = list.getBoundingClientRect();
        const link = list.querySelector('[aria-current="page"]') as HTMLElement;
        const { top, bottom } = link.getBoundingClientRect();
        return { above: top - box.top, below: box.bottom - bottom, scroll: list.scrollTop };
      });
    await page.goto('/me/students');
    await expectAnswered(page, true);
    const before = await row();
    await failLogout();
    // 16px clear, less up to 1px: WebKit drops the fraction of a scrollTop that is set.
    await expect.poll(async () => (await row()).below).toBeGreaterThanOrEqual(15);
    expect((await row()).above).toBeGreaterThanOrEqual(15);
    expect((await row()).scroll).toBeGreaterThan(before.scroll);

    // Scrolled away by the person, it stays away.
    await page.goto('/me/students');
    await expectAnswered(page, true);
    await listOf(page).evaluate((list) => {
      list.scrollTop = 0;
    });
    expect((await row()).below).toBeLessThan(0);
    await failLogout();
    // Past the list's own answer to its new height, too.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    expect((await row()).scroll).toBe(0);
  });
}

// By press, so in WebKit too, whose Tab passes links by; the rest of the rail: rail.spec.ts.
test("the rail's flyouts and labels stand whole beside its scroll box in a low window", async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '하나');
  await expectAnswered(page, true);
  const side = page.locator('.frame-side');
  await side.getByRole('button', { name: '사이드 메뉴 접기' }).click();
  await page.setViewportSize({ width: 1280, height: 500 });
  expect(await side.evaluate((each) => each.scrollHeight - each.clientHeight)).toBeGreaterThan(0);
  const drawnWhole = (selector: string) =>
    side.locator(selector).evaluate((each) => {
      const { top, right, bottom, left } = each.getBoundingClientRect();
      const inside = top >= 0 && bottom <= window.innerHeight && left > 60 && right - left > 20;
      const hit = document.elementFromPoint(right - 6, (top + bottom) / 2);
      return inside && getComputedStyle(each).clipPath === 'none' && each.contains(hit);
    });

  const office = side.getByRole('button', { name: '나의 집무실' });
  await office.click();
  await expect(office).toHaveAttribute('aria-expanded', 'true');
  expect(await drawnWhole('.frame-nav-group[data-open] > ul')).toBe(true);
  await page.mouse.move(36, 100);
  await page.mouse.wheel(0, 60);
  await expect(office).toHaveAttribute('aria-expanded', 'false');

  const account = side.getByRole('button', { name: '하나 선생님' });
  await account.click();
  await expect(account).toHaveAttribute('aria-expanded', 'true');
  expect(await drawnWhole('.frame-flyout')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(account).toHaveAttribute('aria-expanded', 'false');

  await page.mouse.move(700, 250);
  await side.getByRole('button', { name: '사이드 메뉴 펼치기' }).hover();
  // pointer-events: none on a label, so only its box and its clip are read.
  await expect(side.locator('.frame-collapse .rail-tip')).toHaveCSS('clip-path', 'none');
  const tip = await side.locator('.frame-collapse .rail-tip').boundingBox();
  expect(tip?.x).toBeCloseTo(80, 0);
  expect(tip?.width).toBeGreaterThan(20);
});

test('collapsing by mouse in a short window keeps the pressed button in view, without a ring', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '하나');
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto('/future');
  await expect(page.locator('.frame-side').getByRole('button', { name: '로그아웃' })).toBeVisible();
  const button = page.locator('.frame-side .frame-collapse');
  await button.click();
  await expect(page.locator('.site-frame')).toHaveAttribute('data-rail');
  await page.mouse.move(700, 250);
  await expect(button).toBeFocused();
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await button.evaluate((each) => each.matches(':focus-visible'))).toBe(false);
  const label = button.locator('.rail-tip');
  expect(await label.evaluate((each) => each.getBoundingClientRect().width)).toBeLessThanOrEqual(1);

  // And back, with no ring either.
  await button.click();
  await expect(page.locator('.site-frame')).not.toHaveAttribute('data-rail');
  expect(await button.evaluate((each) => each.matches(':focus-visible'))).toBe(false);
});
