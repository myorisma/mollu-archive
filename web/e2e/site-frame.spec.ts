import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  BUSY_TACTIC,
  createTactic,
  editPath,
  expectFits,
  openEditor,
  pageWidth,
  titleBox,
} from './editor';
import { applyDarkTheme } from './theme-attribute';

// The site frame, 3안 (docs/design/direction.md 31). From 64rem: no header, a 15rem sidebar the
// screen's height that sticks, the page from the top, the footer under the page's column alone, and
// the account place and the mode button in the sidebar's foot. Below 64rem: the 56px top bar and the
// drawer.

const WIDTH = 1280;
const HEIGHT = 800;
const SIDEBAR = 240;

test.beforeEach(async () => {
  await resetAccounts();
});

test.afterAll(async () => {
  await resetAccounts();
});

const sideOf = (page: Page) => page.locator('.frame-side');
const footOf = (page: Page) => sideOf(page).locator('.frame-foot');

/** The centre of [locator]'s box. */
async function centreOf(locator: Locator) {
  const box = await locator.evaluate((element) => element.getBoundingClientRect().toJSON());
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The names of the sidebar's visible focusable controls, in DOM (Tab) order. */
const stopsOf = (page: Page) =>
  sideOf(page).evaluate((side) =>
    [...side.querySelectorAll<HTMLElement>('a[href], button')]
      .filter((control) => control.checkVisibility())
      .map((control) => control.getAttribute('aria-label') ?? control.textContent?.trim()),
  );

async function boxOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
}

test('the old preview key and address do nothing: the frame is the same for everyone', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  // A device that turned the preview off before the switch keeps its stored key, which nothing reads.
  await page.evaluate(() => localStorage.setItem('mollu-archive.preview-layout', 'off'));
  await page.goto('/tactics?sort=likes&preview=off#list');
  await expect(sideOf(page)).toBeVisible();
  await expect(page).toHaveURL(/\/tactics\?sort=likes&preview=off#list$/);
  await expect(footOf(page).getByText('미리 보기')).toHaveCount(0);
});

test('from 64rem there is no header: a sticky full-height sidebar, the page from the top', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  // The terms: a page longer than the window whatever the database holds.
  await page.goto('/terms');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // No header band, no menu button.
  await expect(page.getByRole('banner')).toBeHidden();
  await expect(page.getByRole('button', { name: '메뉴', exact: true })).toBeHidden();
  // One "사이트" navigation is read: the narrow menu's copy is not shown.
  await expect(page.getByRole('navigation', { name: '사이트' })).toHaveCount(1);

  const side = await boxOf(page, '.frame-side');
  expect(side).toEqual({ x: 0, y: 0, width: SIDEBAR, height: HEIGHT });
  // The logo at 160×61.
  const logo = await boxOf(page, '.frame-side .site-logo-paper');
  expect([logo.width, logo.height]).toEqual([160, 61]);
  // The page starts 2rem from the top, in a 64rem frame with 2rem gutters at least.
  const main = await boxOf(page, 'main');
  expect([main.x, main.y]).toEqual([SIDEBAR, 0]);
  expect((await boxOf(page, 'main h1')).y).toBe(32);
  expect((await boxOf(page, 'main h1')).x).toBe(SIDEBAR + 32);

  // The footer is under the page's column alone.
  const footer = await boxOf(page, '.site-footer');
  expect([footer.x, footer.width]).toEqual([SIDEBAR, (await pageWidth(page)) - SIDEBAR]);

  // At the page's end the sidebar still fills the screen from its top, the foot at its bottom.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // (A fraction of a pixel off the top at most: the page's height is not a whole number.)
  const stuck = await boxOf(page, '.frame-side');
  expect(Math.abs(stuck.y)).toBeLessThan(1);
  expect([stuck.x, stuck.width, stuck.height]).toEqual([0, SIDEBAR, HEIGHT]);
  const foot = await boxOf(page, '.frame-side .frame-foot');
  expect(Math.round(foot.y + foot.height)).toBe(HEIGHT);

  await expectFits(page, WIDTH, 'the terms, new frame');
});

test("a guest's foot has 로그인 and the mode button; no hint, no 나의 집무실", async ({ page }) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/');
  const side = sideOf(page);
  const foot = footOf(page);
  await expect(foot.getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(foot.getByText(/로그인하면/)).toHaveCount(0);
  await expect(side.getByText('나의 집무실')).toHaveCount(0);
  await expect(side.getByRole('link', { name: '시즌·보스 정보' })).toBeVisible();

  // 로그인 opens the login popup over the page.
  await foot.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  // The mode button is the foot's: it turns the page dark and back.
  await foot.getByRole('button', { name: '다크 모드' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await foot.getByRole('button', { name: '라이트 모드' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
});

test("a member's foot has the name and 로그아웃, and 나의 집무실 is in the menu", async ({
  page,
}) => {
  await setSignupOpen(true);
  try {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await signUp(page, MEMBER_SUBJECT, '시험회원');
    await page.goto('/me/tactics');
    const side = sideOf(page);
    const foot = footOf(page);
    await expect(foot.getByText('시험회원 선생님')).toBeVisible();
    await expect(foot.getByRole('button', { name: '로그아웃' })).toBeVisible();
    await expect(foot.getByRole('button', { name: '로그인' })).toHaveCount(0);
    await expect(side.getByRole('list', { name: '나의 집무실' })).toBeVisible();
    await expect(side.locator('[aria-current="page"]')).toHaveText('내 택틱');

    // 로그아웃 leaves a guest on the same page, with 로그인 in the foot.
    await foot.getByRole('button', { name: '로그아웃' }).click();
    await expect(foot.getByRole('button', { name: '로그인' })).toBeVisible();
  } finally {
    await setSignupOpen(false);
  }
});

// Everything the sidebar holds is inside a landmark (axe "region"): the sidebar is an aside named
// 사이드 메뉴 with the logo, the one "사이트" navigation and the foot.
test('the sidebar is a landmark, so nothing of it is outside one', async ({ page }) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  for (const path of ['/', '/terms']) {
    await page.goto(path);
    await expect(page.locator('.frame-login').first()).toBeAttached();
    const side = page.getByRole('complementary', { name: '사이드 메뉴' });
    await expect(side).toBeVisible();
    await expect(side.getByRole('link', { name: '몰루 아카이브' })).toBeVisible();
    await expect(side.locator('.frame-foot')).toBeVisible();
    await expect(page.getByRole('navigation', { name: '사이트' })).toHaveCount(1);
    const results = await new AxeBuilder({ page }).withRules(['region']).analyze();
    expect(
      results.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
      path,
    ).toEqual([]);
  }
  // Sidebar B (31.1): the logo alone, centred over the tiles; the collapse button at the end of
  // the foot's mode row, the sidebar's last stop.
  const logo = await centreOf(sideOf(page).locator('.frame-logo'));
  const tiles = await centreOf(sideOf(page).locator('[data-group="top"] ul'));
  expect(Math.abs(logo.x - tiles.x)).toBeLessThanOrEqual(1);
  await expect(sideOf(page).locator('.frame-logo-row button')).toHaveCount(0);
  const collapse = footOf(page).getByRole('button', { name: '사이드 메뉴 접기' });
  const mode = await centreOf(footOf(page).getByRole('button', { name: '다크 모드' }));
  const end = await centreOf(collapse);
  expect(Math.abs(end.y - mode.y)).toBeLessThanOrEqual(1);
  expect(end.x).toBeGreaterThan(mode.x);
  expect((await stopsOf(page)).at(-1)).toBe('사이드 메뉴 접기');
  // The rail is the same landmark.
  await collapse.click();
  await expect(sideOf(page)).toHaveAttribute('data-collapsed');
  await expect(page.getByRole('complementary', { name: '사이드 메뉴' })).toBeVisible();
  const rail = await new AxeBuilder({ page }).withRules(['region']).analyze();
  expect(
    rail.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
  ).toEqual([]);
});

test('the skip link is the first tab stop, before the sidebar', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', "WebKit's Tab skips links by default");
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  await expect(sideOf(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '본문으로 건너뛰기' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sideOf(page).getByRole('link', { name: '몰루 아카이브' })).toBeFocused();
  // The collapse button is the sidebar's last stop, after the mode button (31.1 "Focus order").
  await footOf(page).getByRole('button', { name: '다크 모드' }).focus();
  await page.keyboard.press('Tab');
  await expect(footOf(page).getByRole('button', { name: '사이드 메뉴 접기' })).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await sideOf(page).evaluate((side) => side.contains(document.activeElement))).toBe(false);
});

// Below 64rem (direction.md 31.3): the 56px top bar and the drawer.

const barOf = (page: Page) => page.locator('.frame-bar');
const drawerOf = (page: Page) => page.getByRole('dialog', { name: '메뉴' });
const menuButton = (page: Page) => barOf(page).getByRole('button', { name: '메뉴' });

test('below 64rem a 56px top bar holds the logo and the menu button, nothing else', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await expect(sideOf(page)).toBeHidden();
  // 56px, and the 4px sky line under it.
  const bar = await boxOf(page, '.frame-bar');
  expect(bar).toEqual({ x: 0, y: 0, width: await pageWidth(page), height: 60 });
  const logo = await boxOf(page, '.frame-bar .site-logo-paper');
  expect([logo.width, logo.height]).toEqual([105, 40]);
  await expect(barOf(page).getByRole('link', { name: '몰루 아카이브' })).toBeVisible();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(barOf(page).getByRole('button')).toHaveCount(1);
  await expect(drawerOf(page)).toBeHidden();
  // The h1 moves up to 92px from the top (it was 128px under the 96px band).
  expect(Math.round((await boxOf(page, 'main h1')).y)).toBe(92);
  await expectFits(page, 390, 'top bar');
});

test('the drawer opens over the page with the menu and the foot, and holds the focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await menuButton(page).click();
  const drawer = drawerOf(page);
  await expect(drawer).toBeVisible();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(drawer.getByRole('button', { name: '메뉴 닫기' })).toBeFocused();
  // One × only: the bar's button behind the scrim keeps its three lines.
  await expect(menuButton(page).locator('path')).toHaveAttribute('d', 'M2 3.5h12M2 8h12M2 12.5h12');
  // A modal dialog: the page behind it is inert, and it does not scroll.
  expect(await drawer.evaluate((dialog) => dialog.matches(':modal'))).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(
    'hidden',
  );
  const box = await boxOf(page, '.frame-drawer-dialog');
  expect(box).toEqual({ x: 0, y: 0, width: 360, height: 800 });
  // The head: × at the right end, the logo centred in the room left of it (31.3).
  const drawerHead = await boxOf(page, '.frame-drawer-head');
  const close = await boxOf(page, '.frame-drawer-close');
  const logo = await centreOf(drawer.locator('.frame-bar-logo'));
  expect(Math.abs(logo.x - (drawerHead.x + close.x) / 2)).toBeLessThanOrEqual(1);

  // C: the four tiles in one row, then the groups and the foot with 로그인 and the mode button.
  const tiles = await drawer
    .locator('[data-group="top"] a')
    .evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().y)));
  expect(new Set(tiles).size).toBe(1);
  for (const name of ['시즌·보스 정보', '메인 스토리']) {
    await expect(drawer.getByRole('link', { name })).toBeVisible();
  }
  // Every row fills its line as the group heads do: the item rows start and end where they do.
  const edges = (locator: Locator) =>
    locator.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    });
  const head = await edges(drawer.getByRole('button', { name: '스토리', exact: true }));
  for (const name of ['시즌·보스 정보', '메인 스토리']) {
    expect(await edges(drawer.getByRole('link', { name })), name).toEqual(head);
  }
  for (const name of ['로그인', '다크 모드']) {
    await expect(drawer.getByRole('button', { name })).toBeVisible();
  }
  await expect(drawer.getByText(/로그인하면/)).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: '사이드 메뉴 접기' })).toHaveCount(0);
  await expectFits(page, 390, 'drawer');

  // Tab and Shift+Tab go round inside it.
  for (const key of [...Array(24).fill('Tab'), ...Array(24).fill('Shift+Tab')]) {
    await page.keyboard.press(key);
    expect(await drawer.evaluate((dialog) => dialog.contains(document.activeElement)), key).toBe(
      true,
    );
  }
});

test('the drawer closes by ×, Esc, the scrim, an item, and on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  const drawer = drawerOf(page);
  const closed = async () => {
    await expect(drawer).toBeHidden();
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(menuButton(page)).toBeFocused();
  };

  await menuButton(page).click();
  await drawer.getByRole('button', { name: '메뉴 닫기' }).click();
  await closed();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe(
    'hidden',
  );

  await menuButton(page).click();
  await page.keyboard.press('Escape');
  await closed();

  // The scrim: beside the 360px drawer, short of the scrollbar's room, which it leaves undimmed.
  await menuButton(page).click();
  await page.mouse.click((360 + (await pageWidth(page))) / 2, 400);
  await closed();

  await menuButton(page).click();
  await drawer.getByRole('link', { name: '시즌·보스 정보' }).click();
  await expect(page).toHaveURL('/raids');
  await expect(drawer).toBeHidden();

  await menuButton(page).click();
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await expect(drawer).toBeHidden();
  await expect(sideOf(page)).toBeVisible();
  // The focus that was in the drawer goes to the sidebar's first control, not to the page's body.
  await expect(sideOf(page).getByRole('link', { name: '몰루 아카이브' })).toBeFocused();
  // Narrowing again does not open it unasked.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(menuButton(page)).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
});

// The logout fails (the request never reaches the server, so the member stays logged in): the
// band shows in the drawer's foot, and the drawer stays open to press logout again.
test('a failed logout in the drawer leaves it open, with the band in its foot', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await asMember(page, async () => {
    await page.route('**/logout', (route) =>
      route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
    );
    await page.goto('/terms');
    await menuButton(page).click();
    const drawer = drawerOf(page);
    await drawer.getByRole('button', { name: '로그아웃' }).click();
    await expect(drawer.locator('.frame-alert')).toHaveText(
      '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    await expect(drawer).toBeVisible();
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer.getByRole('button', { name: '로그아웃' })).toBeEnabled();
    await expectFits(page, 320, 'the failed logout in the drawer');
  });
});

test('the drawer at 768, and in dark', async ({ page }) => {
  await applyDarkTheme(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/future');
  await menuButton(page).click();
  await expect(drawerOf(page)).toBeVisible();
  expect((await boxOf(page, '.frame-drawer-dialog')).width).toBe(360);
  await expectFits(page, 768, 'drawer, dark');
});

// The look (direction.md 31.4) and the folding groups (31.1).

const headOf = (page: Page, name: string) =>
  sideOf(page).getByRole('button', { name, exact: true });
const FOLD_KEY = 'mollu-archive.nav-folded';

test('the sidebar is the panel with look C, and A is the same markup without the tiles', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const side = sideOf(page);
  await expect(side).toHaveClass(/\bpanel\b/);
  await expect(side).toHaveAttribute('data-nav', 'tiles');
  await expect(page.locator('.frame-drawer')).toHaveAttribute('data-nav', 'tiles');

  // C: the four top items are 2×2 tiles, 68px high, two in a row.
  const top = side.locator('[data-group="top"] a');
  await expect(top).toHaveText(['홈', '미래시', '학생부', /^쿠폰/]);
  const boxes = await top.evaluateAll((links) =>
    links.map((link) => {
      const { x, y, height } = link.getBoundingClientRect();
      return { x, y, height };
    }),
  );
  expect(boxes.map((box) => box.height)).toEqual([68, 68, 68, 68]);
  expect(boxes[0].y).toBe(boxes[1].y);
  expect(boxes[2].y).toBe(boxes[0].y + 68 + 8);
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
  // The current page's tile is sky.
  const current = side.locator('[aria-current="page"]');
  await expect(current).toHaveText('미래시');
  expect(await current.evaluate((link) => getComputedStyle(link, '::before').backgroundColor)).toBe(
    'rgb(91, 187, 255)',
  );
  await expectFits(page, WIDTH, 'new frame, look C');

  // A: the same items as 44px rows, one under the other.
  await side.evaluate((root) => root.removeAttribute('data-nav'));
  const rows = await top.evaluateAll((links) =>
    links.map((link) => {
      const { y, height } = link.getBoundingClientRect();
      return { y, height };
    }),
  );
  expect(rows.map((row) => row.height)).toEqual([44, 44, 44, 44]);
  expect(rows[1].y).toBe(rows[0].y + 44);
  // The top items have no head, so they are not indented: their padding is a head's, and a named
  // group's items stand 30px further in.
  const paddingOf = (link: Locator) =>
    link.evaluate((element) => getComputedStyle(element).paddingLeft);
  expect(await paddingOf(top.first())).toBe('10px');
  expect(await paddingOf(side.getByRole('link', { name: '메인 스토리' }))).toBe('40px');
  await expectFits(page, WIDTH, 'new frame, look A');
});

test('the panel holds in dark, C and A', async ({ page }) => {
  await applyDarkTheme(page);
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/tactics');
  await expect(sideOf(page)).toBeVisible();
  await expectFits(page, WIDTH, 'new frame, look C, dark');
  await sideOf(page).evaluate((root) => root.removeAttribute('data-nav'));
  await expectFits(page, WIDTH, 'new frame, look A, dark');
});

test('a group folds and opens by its head, by pointer and keyboard, and the device keeps it', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const story = headOf(page, '스토리');
  const storyItem = sideOf(page).getByRole('link', { name: '메인 스토리' });

  // All open on the first visit.
  for (const name of ['총·대결전', '스토리']) {
    await expect(headOf(page, name)).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(storyItem).toBeVisible();

  await story.click();
  await expect(story).toHaveAttribute('aria-expanded', 'false');
  await expect(storyItem).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), FOLD_KEY)).toBe('["story"]');

  // A reload and another page keep it folded.
  await page.reload();
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/tactics');
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'false');

  // The keyboard: Enter and Space on the focused head.
  await headOf(page, '스토리').focus();
  await page.keyboard.press('Enter');
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'true');
  await expect(sideOf(page).getByRole('link', { name: '메인 스토리' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'false');
  await expect(headOf(page, '스토리')).toBeFocused();
});

test("the current page's group is always open, its head inert, the stored fold kept", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const raids = headOf(page, '총·대결전');
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'false');

  // 택틱 is in the folded group: its page opens it, its head word deep sky.
  await page.goto('/tactics');
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await expect(sideOf(page).locator('[aria-current="page"]')).toHaveText('택틱');
  expect(await raids.evaluate((head) => getComputedStyle(head).color)).toBe('rgb(21, 97, 168)');
  // Its head does nothing here: aria-disabled, no chevron, a press and Enter leave it open.
  await expect(raids).toHaveAttribute('aria-disabled', 'true');
  await expect(raids.locator('.frame-nav-chevron')).toHaveCount(0);
  // (force: Playwright waits for an aria-disabled control to be enabled before pressing it.)
  await raids.click({ force: true });
  await raids.press('Enter');
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await expect(sideOf(page).getByRole('link', { name: '택틱' })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), FOLD_KEY)).toBe('["raids"]');
  // The fold stays stored for the other pages, where the head folds and opens again.
  await page.goto('/future');
  await expect(raids).toHaveAttribute('aria-expanded', 'false');
  await expect(raids).not.toHaveAttribute('aria-disabled');
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'false');
});

// The rail (direction.md 31.2): the collapse button, the 72px rail and its flyouts, the device's
// memory of it, and the editor's start below 80rem.

const RAIL_KEY = 'mollu-archive.nav-collapsed';
const railStored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), RAIL_KEY);

test('the collapse button turns the sidebar into the 72px rail, and the device keeps it', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const side = sideOf(page);
  await side.getByRole('button', { name: '사이드 메뉴 접기' }).click();
  await expect(side).toHaveAttribute('data-collapsed');
  expect(await railStored(page)).toBe('collapsed');
  expect((await boxOf(page, '.frame-side')).width).toBe(72);
  expect((await boxOf(page, 'main')).x).toBe(72);

  // The mark logo alone at the top; the wide logo is gone. The foot: person (here the guest's
  // door), mode, then the expand button, the last stop (31.2).
  await expect(side.locator('.frame-logo')).toBeHidden();
  await expect(side.locator('.frame-mark')).toBeVisible();
  await expect(side.locator('.frame-logo-row button')).toHaveCount(0);
  await expect(side.locator('.frame-foot button')).toHaveText([
    '로그인',
    '다크 모드',
    '사이드 메뉴 펼치기',
  ]);
  expect((await stopsOf(page)).at(-1)).toBe('사이드 메뉴 펼치기');

  // Every icon is 44px and named; the name shows beside it on hover.
  const icons = side.locator(
    '[data-group="top"] a, .frame-nav-head, .frame-foot button, .frame-collapse',
  );
  for (const box of await icons.evaluateAll((all) =>
    all.map((icon) => icon.getBoundingClientRect().width),
  )) {
    expect(box).toBe(44);
  }
  const home = side.getByRole('link', { name: '홈' });
  await home.hover();
  const tip = home.locator('.frame-word');
  await expect(tip).toBeVisible();
  // Beside the icon, past its right edge (the icons start 14px in and are 44px wide).
  expect((await tip.boundingBox())?.x).toBeGreaterThan(14 + 44);
  await expect(side.getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(side.getByRole('button', { name: '다크 모드' })).toBeVisible();
  await expectFits(page, WIDTH, 'rail');

  // One button for both: the focus stays on it as the sidebar opens and folds again.
  const toggle = side.locator('.frame-collapse');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(side).not.toHaveAttribute('data-collapsed');
  await expect(side.getByRole('button', { name: '사이드 메뉴 접기' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(side).toHaveAttribute('data-collapsed');
  await expect(side.getByRole('button', { name: '사이드 메뉴 펼치기' })).toBeFocused();

  // Another page and a reload keep it.
  await page.goto('/raids');
  await expect(side).toHaveAttribute('data-collapsed');
  await side.getByRole('button', { name: '사이드 메뉴 펼치기' }).click();
  await expect(side).not.toHaveAttribute('data-collapsed');
  expect((await boxOf(page, '.frame-side')).width).toBe(SIDEBAR);
  await page.reload();
  await expect(side).not.toHaveAttribute('data-collapsed');
  expect(await railStored(page)).toBe('expanded');
});

test("a group's icon opens its flyout, closed by Esc, a press outside, or leaving it", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  await page.evaluate((key) => localStorage.setItem(key, 'collapsed'), RAIL_KEY);
  await page.reload();
  const raids = headOf(page, '총·대결전');
  const tactics = sideOf(page).getByRole('link', { name: '택틱' });
  await expect(tactics).toBeHidden();

  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await expect(tactics).toBeVisible();
  const panel = await boxOf(page, '.frame-side [data-group="raids"] > ul');
  expect(panel.x).toBeGreaterThan(72);
  expect(panel.width).toBeGreaterThanOrEqual(208);
  await expectFits(page, WIDTH, 'rail flyout');

  // Esc closes it and puts the focus back on its icon.
  await tactics.focus();
  await page.keyboard.press('Escape');
  await expect(tactics).toBeHidden();
  await expect(raids).toBeFocused();

  // The keyboard opens it; the focus leaving it closes it. (Tab moves through links in Chromium;
  // WebKit's Tab skips them by default, so the focus is moved here.)
  await page.keyboard.press('Enter');
  await expect(tactics).toBeVisible();
  await tactics.focus();
  await headOf(page, '스토리').focus();
  await expect(tactics).toBeHidden();

  // A press outside closes it; an item takes the person there and closes it.
  await raids.click();
  await page.mouse.click(900, 600);
  await expect(tactics).toBeHidden();
  await raids.click();
  await tactics.click();
  await expect(page).toHaveURL('/tactics');
  await expect(tactics).toBeHidden();
  await expect(sideOf(page).locator('[data-group="raids"]')).toHaveAttribute('data-current');
});

/** Signs a member up: the editor and 내 택틱 are theirs. */
async function asMember(page: Page, work: () => Promise<void>) {
  await setSignupOpen(true);
  try {
    await signUp(page, MEMBER_SUBJECT, '시험회원');
    await work();
  } finally {
    await setSignupOpen(false);
  }
}

test('the editor starts as the rail below 80rem without storing it; from 80rem it does not', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: HEIGHT });
  await asMember(page, async () => {
    await page.goto('/tactics/new');
    await expect(sideOf(page)).toHaveAttribute('data-collapsed');
    expect(await railStored(page)).toBeNull();
    // Not elsewhere.
    await page.goto('/tactics');
    await expect(sideOf(page)).not.toHaveAttribute('data-collapsed');

    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await page.goto('/tactics/new');
    await expect(sideOf(page)).not.toHaveAttribute('data-collapsed');

    // A press wins: expanded at 1100 too.
    await page.setViewportSize({ width: 1100, height: HEIGHT });
    await expect(sideOf(page)).toHaveAttribute('data-collapsed');
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 펼치기' }).click();
    await page.reload();
    await expect(sideOf(page)).not.toHaveAttribute('data-collapsed');
  });
});

// One 100rem frame on every page, open sidebar or rail (direction.md 33.1).
test('every page has the 100rem frame, the sidebar open or collapsed', async ({ page }) => {
  const width = 1920;
  await page.setViewportSize({ width, height: HEIGHT });
  await asMember(page, async () => {
    await page.goto('/tactics');
    /** The page column's padding: half of what is left beside the frame. */
    const frameWidth = async () => {
      const main = await boxOf(page, 'main');
      const padding = await page
        .locator('main')
        .evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingLeft));
      return main.width - 2 * padding;
    };
    expect(await frameWidth()).toBe(1600);
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).click();
    for (const path of ['/tactics', '/me/tactics', '/tactics/new', '/future', '/raids']) {
      await page.goto(path);
      expect(await frameWidth(), path).toBe(1600);
    }
  });
});

// The skip link and the account's arrival (direction.md 5.1a, 31.1).

const skipOf = (page: Page) => page.getByRole('link', { name: '본문으로 건너뛰기' });

test('the skip link goes to the page, at 1280 and 320, and the editor asks nothing', async ({
  page,
  context,
}) => {
  await asMember(page, async () => {
    const publicId = await createTactic(context, page, BUSY_TACTIC);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto('/me/tactics');
      await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
      // Folded to a clipped 1px box until it has the focus (WebKit counts that box in the viewport).
      expect((await skipOf(page).boundingBox())?.width).toBe(1);
      await skipOf(page).focus();
      await expect(skipOf(page)).toBeInViewport();
      expect((await skipOf(page).boundingBox())?.height).toBe(44);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
      await expect(page).toHaveURL('/me/tactics');
    }

    // A history move would open the editor's "leave?" window over edits not saved.
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await openEditor(page, publicId);
    await titleBox(page).fill('저장하지 않은 제목');
    await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toBeVisible();
    await skipOf(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(editPath(publicId));
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('the page does not move while the account loads', async ({ page }) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await asMember(page, async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/me', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The groups for everyone, and nothing in the account's place: no 로그인 flash.
    await expect(footOf(page).getByRole('button', { name: '로그인' })).toHaveCount(0);
    await expect(sideOf(page).getByText('나의 집무실')).toHaveCount(0);
    const before = await boxOf(page, 'main h1');
    release();
    await expect(sideOf(page).getByRole('link', { name: '내 정보' })).toBeVisible();
    expect(await boxOf(page, 'main h1')).toEqual(before);
  });
});

// A failed logout from the rail opens the account's flyout again with the band, once: closed
// again, it stays closed on the next screens.
test("the rail's failed logout opens the account's flyout once, not on later screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await asMember(page, async () => {
    await page.route('**/logout', (route) =>
      route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
    );
    await page.goto('/terms');
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).click();
    const person = sideOf(page).getByRole('button', { name: '시험회원 선생님' });
    const panel = sideOf(page)
      .locator('.frame-flyout')
      .filter({ has: page.locator('.frame-account') });
    await person.click();
    await panel.getByRole('button', { name: '로그아웃' }).click();
    await expect(panel.locator('.frame-alert')).toBeVisible();
    await page.mouse.click(800, 400);
    await expect(panel).toBeHidden();
    // Moves inside the app, so the band (and the failure) stays.
    for (const [name, path] of [
      ['홈', '/'],
      ['미래시', '/future'],
    ]) {
      await sideOf(page).getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(panel, path).toBeHidden();
    }
  });
});

// The cards fill the frame in columns of at least 34rem (direction.md 33.2, 35.1): one at 1280,
// two at 1920, the sidebar open.
test('the cards fill the frame in columns of at least 34rem', async ({ page, context }) => {
  await page.setViewportSize({ width: 1920, height: HEIGHT });
  await asMember(page, async () => {
    await createTactic(context, page);
    await page.goto('/me/tactics');
    const list = page.locator('.mine-list');
    const columns = () =>
      list.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    await expect(list).toHaveCSS('display', 'grid');
    expect(await columns()).toBe(2);
    await page.setViewportSize({ width: 1280, height: HEIGHT });
    await expect.poll(columns).toBe(1);
  });
});

// 31.1 (user 2026-12-15 "로고랑 4개 메인 메뉴는 스크롤이 안 돼야해"): the logo and the four tiles stay
// at the top and the foot at the bottom; only the menu list between them scrolls, with its own bar.
for (const height of [600, 800]) {
  test(`at 1280×${height} only the menu list scrolls, the logo, the tiles and the foot stay`, async ({
    page,
  }) => {
    await setSignupOpen(true);
    try {
      await page.setViewportSize({ width: WIDTH, height });
      await signUp(page, MEMBER_SUBJECT, '시험회원');
      await page.goto('/future');
      const side = sideOf(page);
      // The member's foot and 나의 집무실: every group open, the tallest sidebar.
      await expect(footOf(page).getByText('시험회원 선생님')).toBeVisible();
      await expect(side.getByRole('list', { name: '나의 집무실' })).toBeVisible();
      const logo = side.locator('.frame-logo');
      const tile = side.getByRole('link', { name: '쿠폰' });
      const before = [await logo.boundingBox(), await tile.boundingBox()];

      // The sidebar itself never scrolls; the list does, under the tiles.
      await side.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      expect(await side.evaluate((element) => element.scrollTop)).toBe(0);
      const list = side.locator('.frame-nav-list');
      await expect(list).toHaveCSS('overflow-y', 'auto');

      // The keyboard reaches the last item of the list: it comes into view, the head stays.
      const last = list.locator('a:visible').last();
      await last.focus();
      await expect(last).toBeInViewport({ ratio: 1 });
      expect([await logo.boundingBox(), await tile.boundingBox()]).toEqual(before);
      await expect(footOf(page)).toBeInViewport({ ratio: 1 });
      // At 600 the member's list is longer than its place: the focus scrolled the list.
      if (height === 600) {
        expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      }
    } finally {
      await setSignupOpen(false);
    }
  });
}

// 31.1: the rail keeps its own layout: at 1280×600 every group icon ends above the foot.
test('the rail at 1280×600 keeps its group icons above the foot', async ({ page }) => {
  await setSignupOpen(true);
  try {
    await page.setViewportSize({ width: WIDTH, height: 600 });
    await signUp(page, MEMBER_SUBJECT, '시험회원');
    await page.goto('/future');
    await expect(footOf(page).getByText('시험회원 선생님')).toBeVisible();
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).click();
    await expect(sideOf(page)).toHaveAttribute('data-collapsed');
    const heads = sideOf(page).locator('.frame-nav-head');
    const last = await heads.last().boundingBox();
    const foot = await footOf(page).boundingBox();
    expect(last && foot && last.y + last.height <= foot.y).toBe(true);
  } finally {
    await setSignupOpen(false);
  }
});

// QA of PR 262: below 29rem the whole sidebar scrolls; a focused menu row is fully visible, never
// under the foot, for a guest and a member.
for (const role of ['guest', 'member'] as const) {
  test(`at 1280×450 every focused menu row of a ${role} is clear of the foot`, async ({ page }) => {
    await setSignupOpen(true);
    try {
      await page.setViewportSize({ width: WIDTH, height: 450 });
      if (role === 'member') {
        await signUp(page, MEMBER_SUBJECT, '시험회원');
      }
      await page.goto('/future');
      const foot = footOf(page);
      await expect(
        foot.getByRole('button', {
          name: role === 'member' ? '로그아웃' : '로그인',
        }),
      ).toBeVisible();
      const rows = sideOf(page).locator('.frame-side-nav').locator('a:visible, button:visible');
      const count = await rows.count();
      expect(count).toBeGreaterThan(2);
      const hidden: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const row = rows.nth(index);
        await row.focus();
        const clear = await row.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const foot = document.querySelector('.frame-side .frame-foot');
          if (!foot) {
            throw new Error('no .frame-foot in the sidebar');
          }
          const footBox = foot.getBoundingClientRect();
          const under = box.bottom > footBox.top + 0.5 && box.top < footBox.bottom - 0.5;
          return box.top >= -0.5 && box.bottom <= window.innerHeight + 0.5 && !under;
        });
        if (!clear) {
          hidden.push((await row.textContent())?.trim() ?? String(index));
        }
      }
      expect(hidden, 'rows under the foot or out of view').toEqual([]);
    } finally {
      await setSignupOpen(false);
    }
  });
}

// The beta tag on a tile (direction.md 86.3): no menu item is flagged yet, so the markup SiteFrame
// renders for a beta item is put into a real tile, and its place is measured.
for (const [width, inDrawer] of [
  [1920, false],
  [390, true],
  [320, true],
] as const) {
  test(`at ${width} a beta tag on a tile touches neither its icon nor its name, is not clipped, and moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    let scope: Locator;
    if (inDrawer) {
      await menuButton(page).click();
      scope = page.locator('.frame-drawer');
    } else {
      scope = sideOf(page);
    }
    await expect(scope.locator('[data-group="top"] a')).toHaveCount(4);
    const measure = () =>
      scope.evaluate((root) => {
        const tiles = [...root.querySelectorAll<HTMLElement>('[data-group="top"] a')];
        const tile = tiles[3];
        const rect = (el: Element) => el.getBoundingClientRect();
        const icon = rect(tile.querySelector('.frame-nav-icon') as Element);
        const label = rect(tile.querySelector('.frame-word') as Element);
        const tag = tile.querySelector('.frame-beta .plate-tag');
        const tagRect = tag ? rect(tag) : null;
        const meets = (a: DOMRect, b: DOMRect) =>
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const aboveTile = tiles.find(
          (other) =>
            other !== tile &&
            rect(other).bottom <= rect(tile).top + 1 &&
            rect(other).left < rect(tile).right &&
            rect(tile).left < rect(other).right,
        );
        // Every ancestor that clips must hold the whole tag.
        let clipped = false;
        if (tagRect) {
          for (let el = tile.parentElement; el; el = el.parentElement) {
            const { overflowX, overflowY } = getComputedStyle(el);
            if (overflowX === 'visible' && overflowY === 'visible') continue;
            const box = rect(el);
            if (
              tagRect.top < box.top - 0.5 ||
              tagRect.bottom > box.bottom + 0.5 ||
              tagRect.left < box.left - 0.5 ||
              tagRect.right > box.right + 0.5
            )
              clipped = true;
          }
        }
        return {
          iconTop: icon.top,
          neighbourIconTop: rect(tiles[2].querySelector('.frame-nav-icon') as Element).top,
          hitsIcon: tagRect ? meets(tagRect, icon) : null,
          hitsLabel: tagRect ? meets(tagRect, label) : null,
          clipped,
          tagAboveTile: tagRect ? rect(tile).top - tagRect.top : null,
          // The tile above this one, if any, and the room between its foot and the tag (the tag
          // grown by 2px for its shadow).
          rowGap: aboveTile ? rect(tile).top - rect(aboveTile).bottom : null,
          hitsAbove:
            tagRect && aboveTile
              ? meets(
                  new DOMRect(tagRect.x - 2, tagRect.y - 2, tagRect.width + 4, tagRect.height + 4),
                  rect(aboveTile),
                )
              : null,
        };
      });
    const before = await measure();
    await scope.evaluate((root) => {
      const tile = root.querySelectorAll('[data-group="top"] a')[3];
      tile.querySelector('.frame-word')?.classList.add('frame-label');
      tile.insertAdjacentHTML(
        'beforeend',
        '<span class="frame-beta"><span class="plate-tag is-info is-soft is-s is-plain" aria-hidden="true"><span class="plate-tag-word">beta</span></span></span>',
      );
    });
    const after = await measure();
    expect(after.iconTop).toBe(before.iconTop);
    expect(after.iconTop).toBe(after.neighbourIconTop);
    expect(after.hitsIcon).toBe(false);
    expect(after.hitsLabel).toBe(false);
    expect(after.clipped).toBe(false);
    // Where a tile stands above it (the sidebar's second row), the tag and its shadow miss it too.
    // The sidebar's second row has a tile above it; the drawers' single row has none.
    if (!inDrawer) expect(after.rowGap).not.toBeNull();
    if (after.rowGap !== null) expect(after.hitsAbove).toBe(false);
    expect(after.tagAboveTile).toBeGreaterThan(0);
  });
}

// The beta tag on the real list rows built in beta (direction.md 86.3); 메인 스토리 is still 준비 중.
// The narrow menu at 390 and the sidebar at 1440, light and dark. 쿠폰 is a top tile, not a row: the
// tile check above covers its shape.
const BETA_ROWS = ['시즌·보스 정보'];

for (const name of BETA_ROWS)
for (const theme of ['light', 'dark'] as const) {
  for (const [width, inDrawer] of [
    [390, true],
    [1440, false],
  ] as const) {
    test(`at ${width} in ${theme} ${name} carries the beta tag on its name's line, 메인 스토리 none`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      let scope: Locator;
      if (inDrawer) {
        await menuButton(page).click();
        scope = drawerOf(page);
      } else {
        scope = sideOf(page);
      }
      // "{이름}, beta"; Chromium reads a space before the hidden comma (the tag is its own box).
      const beta = scope.getByRole('link', { name: new RegExp(`^${name} ?, betaimport AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  BUSY_TACTIC,
  createTactic,
  editPath,
  expectFits,
  openEditor,
  pageWidth,
  titleBox,
} from './editor';
import { applyDarkTheme } from './theme-attribute';

// The site frame, 3안 (docs/design/direction.md 31). From 64rem: no header, a 15rem sidebar the
// screen's height that sticks, the page from the top, the footer under the page's column alone, and
// the account place and the mode button in the sidebar's foot. Below 64rem: the 56px top bar and the
// drawer.

const WIDTH = 1280;
const HEIGHT = 800;
const SIDEBAR = 240;

test.beforeEach(async () => {
  await resetAccounts();
});

test.afterAll(async () => {
  await resetAccounts();
});

const sideOf = (page: Page) => page.locator('.frame-side');
const footOf = (page: Page) => sideOf(page).locator('.frame-foot');

/** The centre of [locator]'s box. */
async function centreOf(locator: Locator) {
  const box = await locator.evaluate((element) => element.getBoundingClientRect().toJSON());
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The names of the sidebar's visible focusable controls, in DOM (Tab) order. */
const stopsOf = (page: Page) =>
  sideOf(page).evaluate((side) =>
    [...side.querySelectorAll<HTMLElement>('a[href], button')]
      .filter((control) => control.checkVisibility())
      .map((control) => control.getAttribute('aria-label') ?? control.textContent?.trim()),
  );

async function boxOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
}

test('the old preview key and address do nothing: the frame is the same for everyone', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  // A device that turned the preview off before the switch keeps its stored key, which nothing reads.
  await page.evaluate(() => localStorage.setItem('mollu-archive.preview-layout', 'off'));
  await page.goto('/tactics?sort=likes&preview=off#list');
  await expect(sideOf(page)).toBeVisible();
  await expect(page).toHaveURL(/\/tactics\?sort=likes&preview=off#list$/);
  await expect(footOf(page).getByText('미리 보기')).toHaveCount(0);
});

test('from 64rem there is no header: a sticky full-height sidebar, the page from the top', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  // The terms: a page longer than the window whatever the database holds.
  await page.goto('/terms');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // No header band, no menu button.
  await expect(page.getByRole('banner')).toBeHidden();
  await expect(page.getByRole('button', { name: '메뉴', exact: true })).toBeHidden();
  // One "사이트" navigation is read: the narrow menu's copy is not shown.
  await expect(page.getByRole('navigation', { name: '사이트' })).toHaveCount(1);

  const side = await boxOf(page, '.frame-side');
  expect(side).toEqual({ x: 0, y: 0, width: SIDEBAR, height: HEIGHT });
  // The logo at 160×61.
  const logo = await boxOf(page, '.frame-side .site-logo-paper');
  expect([logo.width, logo.height]).toEqual([160, 61]);
  // The page starts 2rem from the top, in a 64rem frame with 2rem gutters at least.
  const main = await boxOf(page, 'main');
  expect([main.x, main.y]).toEqual([SIDEBAR, 0]);
  expect((await boxOf(page, 'main h1')).y).toBe(32);
  expect((await boxOf(page, 'main h1')).x).toBe(SIDEBAR + 32);

  // The footer is under the page's column alone.
  const footer = await boxOf(page, '.site-footer');
  expect([footer.x, footer.width]).toEqual([SIDEBAR, (await pageWidth(page)) - SIDEBAR]);

  // At the page's end the sidebar still fills the screen from its top, the foot at its bottom.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // (A fraction of a pixel off the top at most: the page's height is not a whole number.)
  const stuck = await boxOf(page, '.frame-side');
  expect(Math.abs(stuck.y)).toBeLessThan(1);
  expect([stuck.x, stuck.width, stuck.height]).toEqual([0, SIDEBAR, HEIGHT]);
  const foot = await boxOf(page, '.frame-side .frame-foot');
  expect(Math.round(foot.y + foot.height)).toBe(HEIGHT);

  await expectFits(page, WIDTH, 'the terms, new frame');
});

test("a guest's foot has 로그인 and the mode button; no hint, no 나의 집무실", async ({ page }) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/');
  const side = sideOf(page);
  const foot = footOf(page);
  await expect(foot.getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(foot.getByText(/로그인하면/)).toHaveCount(0);
  await expect(side.getByText('나의 집무실')).toHaveCount(0);
  await expect(side.getByRole('link', { name: '시즌·보스 정보' })).toBeVisible();

  // 로그인 opens the login popup over the page.
  await foot.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  // The mode button is the foot's: it turns the page dark and back.
  await foot.getByRole('button', { name: '다크 모드' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await foot.getByRole('button', { name: '라이트 모드' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
});

test("a member's foot has the name and 로그아웃, and 나의 집무실 is in the menu", async ({
  page,
}) => {
  await setSignupOpen(true);
  try {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await signUp(page, MEMBER_SUBJECT, '시험회원');
    await page.goto('/me/tactics');
    const side = sideOf(page);
    const foot = footOf(page);
    await expect(foot.getByText('시험회원 선생님')).toBeVisible();
    await expect(foot.getByRole('button', { name: '로그아웃' })).toBeVisible();
    await expect(foot.getByRole('button', { name: '로그인' })).toHaveCount(0);
    await expect(side.getByRole('list', { name: '나의 집무실' })).toBeVisible();
    await expect(side.locator('[aria-current="page"]')).toHaveText('내 택틱');

    // 로그아웃 leaves a guest on the same page, with 로그인 in the foot.
    await foot.getByRole('button', { name: '로그아웃' }).click();
    await expect(foot.getByRole('button', { name: '로그인' })).toBeVisible();
  } finally {
    await setSignupOpen(false);
  }
});

// Everything the sidebar holds is inside a landmark (axe "region"): the sidebar is an aside named
// 사이드 메뉴 with the logo, the one "사이트" navigation and the foot.
test('the sidebar is a landmark, so nothing of it is outside one', async ({ page }) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  for (const path of ['/', '/terms']) {
    await page.goto(path);
    await expect(page.locator('.frame-login').first()).toBeAttached();
    const side = page.getByRole('complementary', { name: '사이드 메뉴' });
    await expect(side).toBeVisible();
    await expect(side.getByRole('link', { name: '몰루 아카이브' })).toBeVisible();
    await expect(side.locator('.frame-foot')).toBeVisible();
    await expect(page.getByRole('navigation', { name: '사이트' })).toHaveCount(1);
    const results = await new AxeBuilder({ page }).withRules(['region']).analyze();
    expect(
      results.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
      path,
    ).toEqual([]);
  }
  // Sidebar B (31.1): the logo alone, centred over the tiles; the collapse button at the end of
  // the foot's mode row, the sidebar's last stop.
  const logo = await centreOf(sideOf(page).locator('.frame-logo'));
  const tiles = await centreOf(sideOf(page).locator('[data-group="top"] ul'));
  expect(Math.abs(logo.x - tiles.x)).toBeLessThanOrEqual(1);
  await expect(sideOf(page).locator('.frame-logo-row button')).toHaveCount(0);
  const collapse = footOf(page).getByRole('button', { name: '사이드 메뉴 접기' });
  const mode = await centreOf(footOf(page).getByRole('button', { name: '다크 모드' }));
  const end = await centreOf(collapse);
  expect(Math.abs(end.y - mode.y)).toBeLessThanOrEqual(1);
  expect(end.x).toBeGreaterThan(mode.x);
  expect((await stopsOf(page)).at(-1)).toBe('사이드 메뉴 접기');
  // The rail is the same landmark.
  await collapse.click();
  await expect(sideOf(page)).toHaveAttribute('data-collapsed');
  await expect(page.getByRole('complementary', { name: '사이드 메뉴' })).toBeVisible();
  const rail = await new AxeBuilder({ page }).withRules(['region']).analyze();
  expect(
    rail.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
  ).toEqual([]);
});

test('the skip link is the first tab stop, before the sidebar', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', "WebKit's Tab skips links by default");
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  await expect(sideOf(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '본문으로 건너뛰기' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sideOf(page).getByRole('link', { name: '몰루 아카이브' })).toBeFocused();
  // The collapse button is the sidebar's last stop, after the mode button (31.1 "Focus order").
  await footOf(page).getByRole('button', { name: '다크 모드' }).focus();
  await page.keyboard.press('Tab');
  await expect(footOf(page).getByRole('button', { name: '사이드 메뉴 접기' })).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await sideOf(page).evaluate((side) => side.contains(document.activeElement))).toBe(false);
});

// Below 64rem (direction.md 31.3): the 56px top bar and the drawer.

const barOf = (page: Page) => page.locator('.frame-bar');
const drawerOf = (page: Page) => page.getByRole('dialog', { name: '메뉴' });
const menuButton = (page: Page) => barOf(page).getByRole('button', { name: '메뉴' });

test('below 64rem a 56px top bar holds the logo and the menu button, nothing else', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await expect(sideOf(page)).toBeHidden();
  // 56px, and the 4px sky line under it.
  const bar = await boxOf(page, '.frame-bar');
  expect(bar).toEqual({ x: 0, y: 0, width: await pageWidth(page), height: 60 });
  const logo = await boxOf(page, '.frame-bar .site-logo-paper');
  expect([logo.width, logo.height]).toEqual([105, 40]);
  await expect(barOf(page).getByRole('link', { name: '몰루 아카이브' })).toBeVisible();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(barOf(page).getByRole('button')).toHaveCount(1);
  await expect(drawerOf(page)).toBeHidden();
  // The h1 moves up to 92px from the top (it was 128px under the 96px band).
  expect(Math.round((await boxOf(page, 'main h1')).y)).toBe(92);
  await expectFits(page, 390, 'top bar');
});

test('the drawer opens over the page with the menu and the foot, and holds the focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await menuButton(page).click();
  const drawer = drawerOf(page);
  await expect(drawer).toBeVisible();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(drawer.getByRole('button', { name: '메뉴 닫기' })).toBeFocused();
  // One × only: the bar's button behind the scrim keeps its three lines.
  await expect(menuButton(page).locator('path')).toHaveAttribute('d', 'M2 3.5h12M2 8h12M2 12.5h12');
  // A modal dialog: the page behind it is inert, and it does not scroll.
  expect(await drawer.evaluate((dialog) => dialog.matches(':modal'))).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(
    'hidden',
  );
  const box = await boxOf(page, '.frame-drawer-dialog');
  expect(box).toEqual({ x: 0, y: 0, width: 360, height: 800 });
  // The head: × at the right end, the logo centred in the room left of it (31.3).
  const drawerHead = await boxOf(page, '.frame-drawer-head');
  const close = await boxOf(page, '.frame-drawer-close');
  const logo = await centreOf(drawer.locator('.frame-bar-logo'));
  expect(Math.abs(logo.x - (drawerHead.x + close.x) / 2)).toBeLessThanOrEqual(1);

  // C: the four tiles in one row, then the groups and the foot with 로그인 and the mode button.
  const tiles = await drawer
    .locator('[data-group="top"] a')
    .evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().y)));
  expect(new Set(tiles).size).toBe(1);
  for (const name of ['시즌·보스 정보', '메인 스토리']) {
    await expect(drawer.getByRole('link', { name })).toBeVisible();
  }
  // Every row fills its line as the group heads do: the item rows start and end where they do.
  const edges = (locator: Locator) =>
    locator.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    });
  const head = await edges(drawer.getByRole('button', { name: '스토리', exact: true }));
  for (const name of ['시즌·보스 정보', '메인 스토리']) {
    expect(await edges(drawer.getByRole('link', { name })), name).toEqual(head);
  }
  for (const name of ['로그인', '다크 모드']) {
    await expect(drawer.getByRole('button', { name })).toBeVisible();
  }
  await expect(drawer.getByText(/로그인하면/)).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: '사이드 메뉴 접기' })).toHaveCount(0);
  await expectFits(page, 390, 'drawer');

  // Tab and Shift+Tab go round inside it.
  for (const key of [...Array(24).fill('Tab'), ...Array(24).fill('Shift+Tab')]) {
    await page.keyboard.press(key);
    expect(await drawer.evaluate((dialog) => dialog.contains(document.activeElement)), key).toBe(
      true,
    );
  }
});

test('the drawer closes by ×, Esc, the scrim, an item, and on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  const drawer = drawerOf(page);
  const closed = async () => {
    await expect(drawer).toBeHidden();
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(menuButton(page)).toBeFocused();
  };

  await menuButton(page).click();
  await drawer.getByRole('button', { name: '메뉴 닫기' }).click();
  await closed();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe(
    'hidden',
  );

  await menuButton(page).click();
  await page.keyboard.press('Escape');
  await closed();

  // The scrim: beside the 360px drawer, short of the scrollbar's room, which it leaves undimmed.
  await menuButton(page).click();
  await page.mouse.click((360 + (await pageWidth(page))) / 2, 400);
  await closed();

  await menuButton(page).click();
  await drawer.getByRole('link', { name: '시즌·보스 정보' }).click();
  await expect(page).toHaveURL('/raids');
  await expect(drawer).toBeHidden();

  await menuButton(page).click();
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await expect(drawer).toBeHidden();
  await expect(sideOf(page)).toBeVisible();
  // The focus that was in the drawer goes to the sidebar's first control, not to the page's body.
  await expect(sideOf(page).getByRole('link', { name: '몰루 아카이브' })).toBeFocused();
  // Narrowing again does not open it unasked.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(menuButton(page)).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'false');
});

// The logout fails (the request never reaches the server, so the member stays logged in): the
// band shows in the drawer's foot, and the drawer stays open to press logout again.
test('a failed logout in the drawer leaves it open, with the band in its foot', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await asMember(page, async () => {
    await page.route('**/logout', (route) =>
      route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
    );
    await page.goto('/terms');
    await menuButton(page).click();
    const drawer = drawerOf(page);
    await drawer.getByRole('button', { name: '로그아웃' }).click();
    await expect(drawer.locator('.frame-alert')).toHaveText(
      '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    await expect(drawer).toBeVisible();
    await expect(menuButton(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer.getByRole('button', { name: '로그아웃' })).toBeEnabled();
    await expectFits(page, 320, 'the failed logout in the drawer');
  });
});

test('the drawer at 768, and in dark', async ({ page }) => {
  await applyDarkTheme(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/future');
  await menuButton(page).click();
  await expect(drawerOf(page)).toBeVisible();
  expect((await boxOf(page, '.frame-drawer-dialog')).width).toBe(360);
  await expectFits(page, 768, 'drawer, dark');
});

// The look (direction.md 31.4) and the folding groups (31.1).

const headOf = (page: Page, name: string) =>
  sideOf(page).getByRole('button', { name, exact: true });
const FOLD_KEY = 'mollu-archive.nav-folded';

test('the sidebar is the panel with look C, and A is the same markup without the tiles', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const side = sideOf(page);
  await expect(side).toHaveClass(/\bpanel\b/);
  await expect(side).toHaveAttribute('data-nav', 'tiles');
  await expect(page.locator('.frame-drawer')).toHaveAttribute('data-nav', 'tiles');

  // C: the four top items are 2×2 tiles, 68px high, two in a row.
  const top = side.locator('[data-group="top"] a');
  await expect(top).toHaveText(['홈', '미래시', '학생부', /^쿠폰/]);
  const boxes = await top.evaluateAll((links) =>
    links.map((link) => {
      const { x, y, height } = link.getBoundingClientRect();
      return { x, y, height };
    }),
  );
  expect(boxes.map((box) => box.height)).toEqual([68, 68, 68, 68]);
  expect(boxes[0].y).toBe(boxes[1].y);
  expect(boxes[2].y).toBe(boxes[0].y + 68 + 8);
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
  // The current page's tile is sky.
  const current = side.locator('[aria-current="page"]');
  await expect(current).toHaveText('미래시');
  expect(await current.evaluate((link) => getComputedStyle(link, '::before').backgroundColor)).toBe(
    'rgb(91, 187, 255)',
  );
  await expectFits(page, WIDTH, 'new frame, look C');

  // A: the same items as 44px rows, one under the other.
  await side.evaluate((root) => root.removeAttribute('data-nav'));
  const rows = await top.evaluateAll((links) =>
    links.map((link) => {
      const { y, height } = link.getBoundingClientRect();
      return { y, height };
    }),
  );
  expect(rows.map((row) => row.height)).toEqual([44, 44, 44, 44]);
  expect(rows[1].y).toBe(rows[0].y + 44);
  // The top items have no head, so they are not indented: their padding is a head's, and a named
  // group's items stand 30px further in.
  const paddingOf = (link: Locator) =>
    link.evaluate((element) => getComputedStyle(element).paddingLeft);
  expect(await paddingOf(top.first())).toBe('10px');
  expect(await paddingOf(side.getByRole('link', { name: '메인 스토리' }))).toBe('40px');
  await expectFits(page, WIDTH, 'new frame, look A');
});

test('the panel holds in dark, C and A', async ({ page }) => {
  await applyDarkTheme(page);
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/tactics');
  await expect(sideOf(page)).toBeVisible();
  await expectFits(page, WIDTH, 'new frame, look C, dark');
  await sideOf(page).evaluate((root) => root.removeAttribute('data-nav'));
  await expectFits(page, WIDTH, 'new frame, look A, dark');
});

test('a group folds and opens by its head, by pointer and keyboard, and the device keeps it', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const story = headOf(page, '스토리');
  const storyItem = sideOf(page).getByRole('link', { name: '메인 스토리' });

  // All open on the first visit.
  for (const name of ['총·대결전', '스토리']) {
    await expect(headOf(page, name)).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(storyItem).toBeVisible();

  await story.click();
  await expect(story).toHaveAttribute('aria-expanded', 'false');
  await expect(storyItem).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), FOLD_KEY)).toBe('["story"]');

  // A reload and another page keep it folded.
  await page.reload();
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/tactics');
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'false');

  // The keyboard: Enter and Space on the focused head.
  await headOf(page, '스토리').focus();
  await page.keyboard.press('Enter');
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'true');
  await expect(sideOf(page).getByRole('link', { name: '메인 스토리' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(headOf(page, '스토리')).toHaveAttribute('aria-expanded', 'false');
  await expect(headOf(page, '스토리')).toBeFocused();
});

test("the current page's group is always open, its head inert, the stored fold kept", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const raids = headOf(page, '총·대결전');
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'false');

  // 택틱 is in the folded group: its page opens it, its head word deep sky.
  await page.goto('/tactics');
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await expect(sideOf(page).locator('[aria-current="page"]')).toHaveText('택틱');
  expect(await raids.evaluate((head) => getComputedStyle(head).color)).toBe('rgb(21, 97, 168)');
  // Its head does nothing here: aria-disabled, no chevron, a press and Enter leave it open.
  await expect(raids).toHaveAttribute('aria-disabled', 'true');
  await expect(raids.locator('.frame-nav-chevron')).toHaveCount(0);
  // (force: Playwright waits for an aria-disabled control to be enabled before pressing it.)
  await raids.click({ force: true });
  await raids.press('Enter');
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await expect(sideOf(page).getByRole('link', { name: '택틱' })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), FOLD_KEY)).toBe('["raids"]');
  // The fold stays stored for the other pages, where the head folds and opens again.
  await page.goto('/future');
  await expect(raids).toHaveAttribute('aria-expanded', 'false');
  await expect(raids).not.toHaveAttribute('aria-disabled');
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'false');
});

// The rail (direction.md 31.2): the collapse button, the 72px rail and its flyouts, the device's
// memory of it, and the editor's start below 80rem.

const RAIL_KEY = 'mollu-archive.nav-collapsed';
const railStored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), RAIL_KEY);

test('the collapse button turns the sidebar into the 72px rail, and the device keeps it', async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  const side = sideOf(page);
  await side.getByRole('button', { name: '사이드 메뉴 접기' }).click();
  await expect(side).toHaveAttribute('data-collapsed');
  expect(await railStored(page)).toBe('collapsed');
  expect((await boxOf(page, '.frame-side')).width).toBe(72);
  expect((await boxOf(page, 'main')).x).toBe(72);

  // The mark logo alone at the top; the wide logo is gone. The foot: person (here the guest's
  // door), mode, then the expand button, the last stop (31.2).
  await expect(side.locator('.frame-logo')).toBeHidden();
  await expect(side.locator('.frame-mark')).toBeVisible();
  await expect(side.locator('.frame-logo-row button')).toHaveCount(0);
  await expect(side.locator('.frame-foot button')).toHaveText([
    '로그인',
    '다크 모드',
    '사이드 메뉴 펼치기',
  ]);
  expect((await stopsOf(page)).at(-1)).toBe('사이드 메뉴 펼치기');

  // Every icon is 44px and named; the name shows beside it on hover.
  const icons = side.locator(
    '[data-group="top"] a, .frame-nav-head, .frame-foot button, .frame-collapse',
  );
  for (const box of await icons.evaluateAll((all) =>
    all.map((icon) => icon.getBoundingClientRect().width),
  )) {
    expect(box).toBe(44);
  }
  const home = side.getByRole('link', { name: '홈' });
  await home.hover();
  const tip = home.locator('.frame-word');
  await expect(tip).toBeVisible();
  // Beside the icon, past its right edge (the icons start 14px in and are 44px wide).
  expect((await tip.boundingBox())?.x).toBeGreaterThan(14 + 44);
  await expect(side.getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(side.getByRole('button', { name: '다크 모드' })).toBeVisible();
  await expectFits(page, WIDTH, 'rail');

  // One button for both: the focus stays on it as the sidebar opens and folds again.
  const toggle = side.locator('.frame-collapse');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(side).not.toHaveAttribute('data-collapsed');
  await expect(side.getByRole('button', { name: '사이드 메뉴 접기' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(side).toHaveAttribute('data-collapsed');
  await expect(side.getByRole('button', { name: '사이드 메뉴 펼치기' })).toBeFocused();

  // Another page and a reload keep it.
  await page.goto('/raids');
  await expect(side).toHaveAttribute('data-collapsed');
  await side.getByRole('button', { name: '사이드 메뉴 펼치기' }).click();
  await expect(side).not.toHaveAttribute('data-collapsed');
  expect((await boxOf(page, '.frame-side')).width).toBe(SIDEBAR);
  await page.reload();
  await expect(side).not.toHaveAttribute('data-collapsed');
  expect(await railStored(page)).toBe('expanded');
});

test("a group's icon opens its flyout, closed by Esc, a press outside, or leaving it", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.goto('/future');
  await page.evaluate((key) => localStorage.setItem(key, 'collapsed'), RAIL_KEY);
  await page.reload();
  const raids = headOf(page, '총·대결전');
  const tactics = sideOf(page).getByRole('link', { name: '택틱' });
  await expect(tactics).toBeHidden();

  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  await expect(tactics).toBeVisible();
  const panel = await boxOf(page, '.frame-side [data-group="raids"] > ul');
  expect(panel.x).toBeGreaterThan(72);
  expect(panel.width).toBeGreaterThanOrEqual(208);
  await expectFits(page, WIDTH, 'rail flyout');

  // Esc closes it and puts the focus back on its icon.
  await tactics.focus();
  await page.keyboard.press('Escape');
  await expect(tactics).toBeHidden();
  await expect(raids).toBeFocused();

  // The keyboard opens it; the focus leaving it closes it. (Tab moves through links in Chromium;
  // WebKit's Tab skips them by default, so the focus is moved here.)
  await page.keyboard.press('Enter');
  await expect(tactics).toBeVisible();
  await tactics.focus();
  await headOf(page, '스토리').focus();
  await expect(tactics).toBeHidden();

  // A press outside closes it; an item takes the person there and closes it.
  await raids.click();
  await page.mouse.click(900, 600);
  await expect(tactics).toBeHidden();
  await raids.click();
  await tactics.click();
  await expect(page).toHaveURL('/tactics');
  await expect(tactics).toBeHidden();
  await expect(sideOf(page).locator('[data-group="raids"]')).toHaveAttribute('data-current');
});

/** Signs a member up: the editor and 내 택틱 are theirs. */
async function asMember(page: Page, work: () => Promise<void>) {
  await setSignupOpen(true);
  try {
    await signUp(page, MEMBER_SUBJECT, '시험회원');
    await work();
  } finally {
    await setSignupOpen(false);
  }
}

test('the editor starts as the rail below 80rem without storing it; from 80rem it does not', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: HEIGHT });
  await asMember(page, async () => {
    await page.goto('/tactics/new');
    await expect(sideOf(page)).toHaveAttribute('data-collapsed');
    expect(await railStored(page)).toBeNull();
    // Not elsewhere.
    await page.goto('/tactics');
    await expect(sideOf(page)).not.toHaveAttribute('data-collapsed');

    await page.setViewportSize({ width: 1440, height: HEIGHT });
    await page.goto('/tactics/new');
    await expect(sideOf(page)).not.toHaveAttribute('data-collapsed');

    // A press wins: expanded at 1100 too.
    await page.setViewportSize({ width: 1100, height: HEIGHT });
    await expect(sideOf(page)).toHaveAttribute('data-collapsed');
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 펼치기' }).click();
    await page.reload();
    await expect(sideOf(page)).not.toHaveAttribute('data-collapsed');
  });
});

// One 100rem frame on every page, open sidebar or rail (direction.md 33.1).
test('every page has the 100rem frame, the sidebar open or collapsed', async ({ page }) => {
  const width = 1920;
  await page.setViewportSize({ width, height: HEIGHT });
  await asMember(page, async () => {
    await page.goto('/tactics');
    /** The page column's padding: half of what is left beside the frame. */
    const frameWidth = async () => {
      const main = await boxOf(page, 'main');
      const padding = await page
        .locator('main')
        .evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingLeft));
      return main.width - 2 * padding;
    };
    expect(await frameWidth()).toBe(1600);
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).click();
    for (const path of ['/tactics', '/me/tactics', '/tactics/new', '/future', '/raids']) {
      await page.goto(path);
      expect(await frameWidth(), path).toBe(1600);
    }
  });
});

// The skip link and the account's arrival (direction.md 5.1a, 31.1).

const skipOf = (page: Page) => page.getByRole('link', { name: '본문으로 건너뛰기' });

test('the skip link goes to the page, at 1280 and 320, and the editor asks nothing', async ({
  page,
  context,
}) => {
  await asMember(page, async () => {
    const publicId = await createTactic(context, page, BUSY_TACTIC);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto('/me/tactics');
      await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
      // Folded to a clipped 1px box until it has the focus (WebKit counts that box in the viewport).
      expect((await skipOf(page).boundingBox())?.width).toBe(1);
      await skipOf(page).focus();
      await expect(skipOf(page)).toBeInViewport();
      expect((await skipOf(page).boundingBox())?.height).toBe(44);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
      await expect(page).toHaveURL('/me/tactics');
    }

    // A history move would open the editor's "leave?" window over edits not saved.
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await openEditor(page, publicId);
    await titleBox(page).fill('저장하지 않은 제목');
    await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toBeVisible();
    await skipOf(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(editPath(publicId));
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('the page does not move while the account loads', async ({ page }) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await asMember(page, async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/me', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The groups for everyone, and nothing in the account's place: no 로그인 flash.
    await expect(footOf(page).getByRole('button', { name: '로그인' })).toHaveCount(0);
    await expect(sideOf(page).getByText('나의 집무실')).toHaveCount(0);
    const before = await boxOf(page, 'main h1');
    release();
    await expect(sideOf(page).getByRole('link', { name: '내 정보' })).toBeVisible();
    expect(await boxOf(page, 'main h1')).toEqual(before);
  });
});

// A failed logout from the rail opens the account's flyout again with the band, once: closed
// again, it stays closed on the next screens.
test("the rail's failed logout opens the account's flyout once, not on later screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await asMember(page, async () => {
    await page.route('**/logout', (route) =>
      route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
    );
    await page.goto('/terms');
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).click();
    const person = sideOf(page).getByRole('button', { name: '시험회원 선생님' });
    const panel = sideOf(page)
      .locator('.frame-flyout')
      .filter({ has: page.locator('.frame-account') });
    await person.click();
    await panel.getByRole('button', { name: '로그아웃' }).click();
    await expect(panel.locator('.frame-alert')).toBeVisible();
    await page.mouse.click(800, 400);
    await expect(panel).toBeHidden();
    // Moves inside the app, so the band (and the failure) stays.
    for (const [name, path] of [
      ['홈', '/'],
      ['미래시', '/future'],
    ]) {
      await sideOf(page).getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(panel, path).toBeHidden();
    }
  });
});

// The cards fill the frame in columns of at least 34rem (direction.md 33.2, 35.1): one at 1280,
// two at 1920, the sidebar open.
test('the cards fill the frame in columns of at least 34rem', async ({ page, context }) => {
  await page.setViewportSize({ width: 1920, height: HEIGHT });
  await asMember(page, async () => {
    await createTactic(context, page);
    await page.goto('/me/tactics');
    const list = page.locator('.mine-list');
    const columns = () =>
      list.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    await expect(list).toHaveCSS('display', 'grid');
    expect(await columns()).toBe(2);
    await page.setViewportSize({ width: 1280, height: HEIGHT });
    await expect.poll(columns).toBe(1);
  });
});

// 31.1 (user 2026-12-15 "로고랑 4개 메인 메뉴는 스크롤이 안 돼야해"): the logo and the four tiles stay
// at the top and the foot at the bottom; only the menu list between them scrolls, with its own bar.
for (const height of [600, 800]) {
  test(`at 1280×${height} only the menu list scrolls, the logo, the tiles and the foot stay`, async ({
    page,
  }) => {
    await setSignupOpen(true);
    try {
      await page.setViewportSize({ width: WIDTH, height });
      await signUp(page, MEMBER_SUBJECT, '시험회원');
      await page.goto('/future');
      const side = sideOf(page);
      // The member's foot and 나의 집무실: every group open, the tallest sidebar.
      await expect(footOf(page).getByText('시험회원 선생님')).toBeVisible();
      await expect(side.getByRole('list', { name: '나의 집무실' })).toBeVisible();
      const logo = side.locator('.frame-logo');
      const tile = side.getByRole('link', { name: '쿠폰' });
      const before = [await logo.boundingBox(), await tile.boundingBox()];

      // The sidebar itself never scrolls; the list does, under the tiles.
      await side.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      expect(await side.evaluate((element) => element.scrollTop)).toBe(0);
      const list = side.locator('.frame-nav-list');
      await expect(list).toHaveCSS('overflow-y', 'auto');

      // The keyboard reaches the last item of the list: it comes into view, the head stays.
      const last = list.locator('a:visible').last();
      await last.focus();
      await expect(last).toBeInViewport({ ratio: 1 });
      expect([await logo.boundingBox(), await tile.boundingBox()]).toEqual(before);
      await expect(footOf(page)).toBeInViewport({ ratio: 1 });
      // At 600 the member's list is longer than its place: the focus scrolled the list.
      if (height === 600) {
        expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      }
    } finally {
      await setSignupOpen(false);
    }
  });
}

// 31.1: the rail keeps its own layout: at 1280×600 every group icon ends above the foot.
test('the rail at 1280×600 keeps its group icons above the foot', async ({ page }) => {
  await setSignupOpen(true);
  try {
    await page.setViewportSize({ width: WIDTH, height: 600 });
    await signUp(page, MEMBER_SUBJECT, '시험회원');
    await page.goto('/future');
    await expect(footOf(page).getByText('시험회원 선생님')).toBeVisible();
    await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).click();
    await expect(sideOf(page)).toHaveAttribute('data-collapsed');
    const heads = sideOf(page).locator('.frame-nav-head');
    const last = await heads.last().boundingBox();
    const foot = await footOf(page).boundingBox();
    expect(last && foot && last.y + last.height <= foot.y).toBe(true);
  } finally {
    await setSignupOpen(false);
  }
});

// QA of PR 262: below 29rem the whole sidebar scrolls; a focused menu row is fully visible, never
// under the foot, for a guest and a member.
for (const role of ['guest', 'member'] as const) {
  test(`at 1280×450 every focused menu row of a ${role} is clear of the foot`, async ({ page }) => {
    await setSignupOpen(true);
    try {
      await page.setViewportSize({ width: WIDTH, height: 450 });
      if (role === 'member') {
        await signUp(page, MEMBER_SUBJECT, '시험회원');
      }
      await page.goto('/future');
      const foot = footOf(page);
      await expect(
        foot.getByRole('button', {
          name: role === 'member' ? '로그아웃' : '로그인',
        }),
      ).toBeVisible();
      const rows = sideOf(page).locator('.frame-side-nav').locator('a:visible, button:visible');
      const count = await rows.count();
      expect(count).toBeGreaterThan(2);
      const hidden: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const row = rows.nth(index);
        await row.focus();
        const clear = await row.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const foot = document.querySelector('.frame-side .frame-foot');
          if (!foot) {
            throw new Error('no .frame-foot in the sidebar');
          }
          const footBox = foot.getBoundingClientRect();
          const under = box.bottom > footBox.top + 0.5 && box.top < footBox.bottom - 0.5;
          return box.top >= -0.5 && box.bottom <= window.innerHeight + 0.5 && !under;
        });
        if (!clear) {
          hidden.push((await row.textContent())?.trim() ?? String(index));
        }
      }
      expect(hidden, 'rows under the foot or out of view').toEqual([]);
    } finally {
      await setSignupOpen(false);
    }
  });
}

// The beta tag on a tile (direction.md 86.3): no menu item is flagged yet, so the markup SiteFrame
// renders for a beta item is put into a real tile, and its place is measured.
for (const [width, inDrawer] of [
  [1920, false],
  [390, true],
  [320, true],
] as const) {
  test(`at ${width} a beta tag on a tile touches neither its icon nor its name, is not clipped, and moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    let scope: Locator;
    if (inDrawer) {
      await menuButton(page).click();
      scope = page.locator('.frame-drawer');
    } else {
      scope = sideOf(page);
    }
    await expect(scope.locator('[data-group="top"] a')).toHaveCount(4);
    const measure = () =>
      scope.evaluate((root) => {
        const tiles = [...root.querySelectorAll<HTMLElement>('[data-group="top"] a')];
        const tile = tiles[3];
        const rect = (el: Element) => el.getBoundingClientRect();
        const icon = rect(tile.querySelector('.frame-nav-icon') as Element);
        const label = rect(tile.querySelector('.frame-word') as Element);
        const tag = tile.querySelector('.frame-beta .plate-tag');
        const tagRect = tag ? rect(tag) : null;
        const meets = (a: DOMRect, b: DOMRect) =>
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const aboveTile = tiles.find(
          (other) =>
            other !== tile &&
            rect(other).bottom <= rect(tile).top + 1 &&
            rect(other).left < rect(tile).right &&
            rect(tile).left < rect(other).right,
        );
        // Every ancestor that clips must hold the whole tag.
        let clipped = false;
        if (tagRect) {
          for (let el = tile.parentElement; el; el = el.parentElement) {
            const { overflowX, overflowY } = getComputedStyle(el);
            if (overflowX === 'visible' && overflowY === 'visible') continue;
            const box = rect(el);
            if (
              tagRect.top < box.top - 0.5 ||
              tagRect.bottom > box.bottom + 0.5 ||
              tagRect.left < box.left - 0.5 ||
              tagRect.right > box.right + 0.5
            )
              clipped = true;
          }
        }
        return {
          iconTop: icon.top,
          neighbourIconTop: rect(tiles[2].querySelector('.frame-nav-icon') as Element).top,
          hitsIcon: tagRect ? meets(tagRect, icon) : null,
          hitsLabel: tagRect ? meets(tagRect, label) : null,
          clipped,
          tagAboveTile: tagRect ? rect(tile).top - tagRect.top : null,
          // The tile above this one, if any, and the room between its foot and the tag (the tag
          // grown by 2px for its shadow).
          rowGap: aboveTile ? rect(tile).top - rect(aboveTile).bottom : null,
          hitsAbove:
            tagRect && aboveTile
              ? meets(
                  new DOMRect(tagRect.x - 2, tagRect.y - 2, tagRect.width + 4, tagRect.height + 4),
                  rect(aboveTile),
                )
              : null,
        };
      });
    const before = await measure();
    await scope.evaluate((root) => {
      const tile = root.querySelectorAll('[data-group="top"] a')[3];
      tile.querySelector('.frame-word')?.classList.add('frame-label');
      tile.insertAdjacentHTML(
        'beforeend',
        '<span class="frame-beta"><span class="plate-tag is-info is-soft is-s is-plain" aria-hidden="true"><span class="plate-tag-word">beta</span></span></span>',
      );
    });
    const after = await measure();
    expect(after.iconTop).toBe(before.iconTop);
    expect(after.iconTop).toBe(after.neighbourIconTop);
    expect(after.hitsIcon).toBe(false);
    expect(after.hitsLabel).toBe(false);
    expect(after.clipped).toBe(false);
    // Where a tile stands above it (the sidebar's second row), the tag and its shadow miss it too.
    // The sidebar's second row has a tile above it; the drawers' single row has none.
    if (!inDrawer) expect(after.rowGap).not.toBeNull();
    if (after.rowGap !== null) expect(after.hitsAbove).toBe(false);
    expect(after.tagAboveTile).toBeGreaterThan(0);
  });
}

// The beta tag on the real list rows built in beta (direction.md 86.3); 메인 스토리 is still 준비 중.
// The narrow menu at 390 and the sidebar at 1440, light and dark. 쿠폰 is a top tile, not a row: the
// tile check above covers its shape.
const BETA_ROWS = ['시즌·보스 정보'];

for (const name of BETA_ROWS)
for (const theme of ['light', 'dark'] as const) {
  for (const [width, inDrawer] of [
    [390, true],
    [1440, false],
  ] as const) {
    test(`at ${width} in ${theme} ${name} carries the beta tag on its name's line, 메인 스토리 none`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      let scope: Locator;
      if (inDrawer) {
        await menuButton(page).click();
        scope = drawerOf(page);
      } else {
        scope = sideOf(page);
      }
      // "{이름}, beta"; Chromium reads a space before the hidden comma (the tag is its own box).
) });
      await expect(beta).toBeVisible();
      const tag = beta.locator('.frame-beta .plate-tag');
      await expect(tag).toBeVisible();
      await expect(tag).toHaveText('beta');
      const place = await beta.evaluate((link) => {
        const label = link.querySelector('.frame-label') as Element;
        const range = document.createRange();
        range.selectNodeContents(label.firstChild as Node);
        const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top)));
        const word = label.getBoundingClientRect();
        const box = (
          link.querySelector('.frame-beta .plate-tag') as Element
        ).getBoundingClientRect();
        return {
          lines: lines.size,
          // The name is whole, not cut by its ellipsis.
          whole: label.scrollWidth <= label.clientWidth,
          sameLine: box.top < word.bottom && word.top < box.bottom,
          after: box.left >= word.right,
        };
      });
      expect(place).toEqual({ lines: 1, whole: true, sameLine: true, after: true });

      const soon = scope.getByRole('link', { name: '메인 스토리', exact: true });
      await expect(soon).toBeVisible();
      await expect(soon.locator('.frame-beta')).toHaveCount(0);
    });
  }
}
