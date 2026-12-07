import { type BrowserContext, expect, type Page, type TestInfo, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { BUSY_TACTIC, createTactic, editPath, expectFits, openEditor, titleBox } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The left sidebar (docs/design/direction.md 4.6, 5.1a): beside the page from 64rem, folded into a
// rail on the editor between 64rem and 80rem, and inside the header menu below 64rem. Checked at
// 1280, 1024, 360 and 320px in light and dark, with no horizontal overflow and axe. Dark is
// data-theme="dark" on <html> (e2e/theme-attribute.ts), so this runs in `chromium` only.

const THEMES = ['light', 'dark'] as const;

/** The frame's gutter from 40rem, the sidebar's width and its gap to the page (4.6, 5.1a). */
const GUTTER = 24;
const SIDEBAR = 192;
const GAP = 32;
const PAGE_LEFT = GUTTER + SIDEBAR + GAP;

/** The top-level items (5.1a), for everyone. */
const TOP = [
  '홈',
  '미래시',
  '총력전·대결전',
  '택틱',
  '학생부',
  '메인 스토리',
  '이벤트 스토리',
  '쿠폰',
];
/** 나의 집무실's items, a member's. */
const OFFICE = ['내 택틱', '내 학생', '내 모집 기록', '내 총력전/대결전 기록', '내 정보'];
const LINKS = [...TOP, ...OFFICE];

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

test.afterAll(async () => {
  await resetAccounts();
});

const sidebarOf = (page: Page) => page.locator('nav.sidebar');
const skipOf = (page: Page) => page.getByRole('link', { name: '본문으로 건너뛰기' });

async function boxOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' });
}

/** A member's pages in each theme: one context, so one session. */
async function memberIn(context: BrowserContext): Promise<Map<'light' | 'dark', Page>> {
  const light = await context.newPage();
  await signUp(light, MEMBER_SUBJECT, '시험회원');
  const dark = await context.newPage();
  await applyDarkTheme(dark);
  return new Map([
    ['light', light],
    ['dark', dark],
  ]);
}

async function openMine(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.goto('/me/tactics');
  await expect(page.getByRole('heading', { level: 1, name: '내 택틱' })).toBeVisible();
  // The account place has the member (5.1a): the sidebar's and the menu's copy.
  await expect(page.locator('.site-nav-account').first()).toBeAttached();
}

test('from 64rem the sidebar stands left of the page, under the header', async ({
  context,
}, testInfo) => {
  test.setTimeout(2 * 60_000);
  const pages = await memberIn(context);
  for (const theme of THEMES) {
    const page = pages.get(theme) as Page;
    for (const width of [1280, 1024]) {
      const at = `${theme}, ${width}px`;
      await openMine(page, width);
      const sidebar = sidebarOf(page);
      await expect(sidebar, at).toBeVisible();
      await expect(page.getByRole('button', { name: '메뉴' }), at).toBeHidden();
      // One "사이트" navigation and one of each link is read: the menu's copy is not shown.
      await expect(page.getByRole('navigation', { name: '사이트' }), at).toHaveCount(1);
      for (const name of LINKS) {
        const link = sidebar.getByRole('link', { name, exact: true });
        await expect(link, `${at}: ${name}`).toBeVisible();
        expect((await link.boundingBox())?.height, `${at}: ${name}`).toBe(44);
      }
      // The one button is the account row's 로그아웃, at the end of 나의 집무실.
      await expect(sidebar.getByRole('button'), at).toHaveText(['로그아웃']);
      const office = sidebar.getByRole('list', { name: '나의 집무실' });
      await expect(office, at).toBeVisible();
      await expect(office.locator('li').last(), at).toHaveClass('site-nav-account');
      await expect(office.locator('.account-name'), at).toHaveText('시험회원 선생님');
      await expect(sidebar.locator('[aria-current="page"]'), at).toHaveText('내 택틱');

      // 12rem from the frame's left, then 2rem, then the page; the header's logo on the
      // sidebar's line, and the footer across the window, under the sidebar.
      const column = await boxOf(page, 'nav.sidebar');
      // The box is 4px wider on each side than its column: room for the focus rings.
      expect([column.x + 4, column.width - 8], at).toEqual([GUTTER, SIDEBAR]);
      expect((await boxOf(page, 'main')).x, at).toBe(PAGE_LEFT);
      expect((await boxOf(page, 'main h1')).x, at).toBe(PAGE_LEFT);
      expect((await boxOf(page, '.site-name')).x, at).toBe(GUTTER - 4.5);
      const footer = await boxOf(page, '.site-footer');
      expect([footer.x, footer.width], at).toEqual([0, width]);
      expect(footer.y, at).toBeGreaterThanOrEqual(column.y + column.height - 4);
      expect((await boxOf(page, '.site-band')).height, at).toBe(96);

      await expectFits(page, width, `my tactics, ${theme}`);
      await shoot(page, testInfo, `${theme}-mine-${width}`);
    }

    // Wider than the frame, the frame is 78rem in the middle: the header's inside too.
    await openMine(page, 1600);
    const frameLeft = (1600 - 78 * 16) / 2;
    expect((await boxOf(page, 'nav.sidebar')).x + 4).toBe(frameLeft);
    expect((await boxOf(page, '.site-name')).x).toBe(frameLeft - 4.5);
    expect((await boxOf(page, 'main')).width).toBe(64 * 16);

    // The new tactic screen is not the editor: not folded, and it marks the list's item, whose
    // 작성 leads there (5.1a).
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/tactics/new');
    await expect(sidebarOf(page).locator('[aria-current="page"]')).toHaveText('택틱');
    await expect(sidebarOf(page).getByRole('button')).toHaveText(['로그아웃']);
    expect((await boxOf(page, 'main')).x).toBe(PAGE_LEFT);
  }
});

test('the editor folds the sidebar into a rail below 80rem', async ({ context }, testInfo) => {
  test.setTimeout(3 * 60_000);
  const pages = await memberIn(context);
  const light = pages.get('light') as Page;
  const publicId = await createTactic(context, light, BUSY_TACTIC);
  const columns: Record<string, number> = {};

  for (const theme of THEMES) {
    const page = pages.get(theme) as Page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await openEditor(page, publicId);
    const sidebar = sidebarOf(page);
    const office = sidebar.getByRole('button', { name: '나의 집무실' });
    const raids = sidebar.getByRole('link', { name: '총력전·대결전' });
    const tactics = sidebar.getByRole('link', { name: '택틱', exact: true });

    // 80rem: unfolded, with no current item on the editor.
    await expect(sidebar.getByRole('link', { name: '내 택틱' })).toBeVisible();
    await expect(sidebar.getByRole('button')).toHaveText(['로그아웃']);
    await expect(page.locator('[aria-current="page"]')).toHaveCount(0);
    expect((await boxOf(page, 'main')).x).toBe(PAGE_LEFT);
    columns['1280'] = (await boxOf(page, '.party-area')).width;
    await expectFits(page, 1280, `editor, ${theme}`);
    await shoot(page, testInfo, `${theme}-editor-1280`);

    // 1024px: a 4.5rem rail, 1.5rem from the page: the top-level items as links of their own,
    // each a picture over its words, then one button for 나의 집무실.
    await page.setViewportSize({ width: 1024, height: 800 });
    await expect(office).toBeVisible();
    await expect(office).toHaveAttribute('aria-expanded', 'false');
    await expect(sidebar.getByRole('button')).toHaveCount(1);
    await expect(sidebar.getByRole('link').filter({ visible: true })).toHaveText(TOP);
    const rail = await boxOf(page, 'nav.sidebar');
    expect([rail.x + 4, rail.width - 8]).toEqual([GUTTER, 72]);
    expect((await boxOf(page, 'main')).x).toBe(GUTTER + 72 + 24);
    expect((await office.boundingBox())?.height).toBe(60);
    for (const link of [raids, tactics]) {
      const box = await link.boundingBox();
      expect(box?.height).toBe(60);
      expect(box?.width).toBe(72);
      await expect(link.locator('svg')).toBeVisible();
      // Its picture and its words (two lines for 총력전·대결전) fit the 60px.
      expect(await link.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(
        true,
      );
    }
    columns['1024'] = (await boxOf(page, '.party-area')).width;
    await expectFits(page, 1024, `editor rail, ${theme}`);
    await shoot(page, testInfo, `${theme}-editor-1024`);

    // The keyboard: opens the panel, reaches its items, Esc gives the focus back.
    await office.focus();
    await page.keyboard.press('Enter');
    await expect(office).toHaveAttribute('aria-expanded', 'true');
    const panel = sidebar.getByRole('list', { name: '나의 집무실' });
    await expect(panel).toBeVisible();
    const panelBox = await panel.boundingBox();
    const buttonBox = await office.boundingBox();
    if (!panelBox || !buttonBox) throw new Error('the panel is not drawn');
    expect(panelBox.width).toBe(192);
    expect(panelBox.x).toBeGreaterThanOrEqual(buttonBox.x + buttonBox.width);
    expect(panelBox.y).toBeCloseTo(buttonBox.y, 1);
    await expect(panel).toHaveCSS('border-top-width', '1px');
    await expect(panel).not.toHaveCSS('box-shadow', 'none');
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('link', { name: '내 택틱' })).toBeFocused();
    // On top of the page and of the editor's bar: what is at the link's middle is the link.
    expect(
      await panel.getByRole('link', { name: '내 택틱' }).evaluate((link) => {
        const { x, y, width, height } = link.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2) === link;
      }),
    ).toBe(true);
    await expectFits(page, 1024, `editor rail with its panel, ${theme}`);
    await shoot(page, testInfo, `${theme}-editor-1024-panel`);
    await page.keyboard.press('Escape');
    await expect(office).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
    await expect(office).toBeFocused();

    // A press outside closes; so does Tab past the last item.
    await office.click();
    await expect(office).toHaveAttribute('aria-expanded', 'true');
    await titleBox(page).click();
    await expect(office).toHaveAttribute('aria-expanded', 'false');
    await office.focus();
    await page.keyboard.press('Space');
    // The five items and the account row's 로그아웃, the last stop inside.
    for (let stop = 0; stop < 6; stop += 1) await page.keyboard.press('Tab');
    await expect(panel.getByRole('button', { name: '로그아웃' })).toBeFocused();
    await expect(office).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(office).toHaveAttribute('aria-expanded', 'false');

    // Below 64rem: no rail at all, the header menu has the items.
    await page.setViewportSize({ width: 1023, height: 800 });
    await expect(sidebar).toBeHidden();
    await expect(page.getByRole('button', { name: '메뉴' })).toBeVisible();
  }

  console.log(`party column on the editor (px): ${JSON.stringify(columns)}`);
  // The design's figures (direction.md 5.1a, 5.8).
  expect(columns).toEqual({ 1280: 752, 1024: 624 });
});

test('below 64rem the items are in the header menu', async ({ context }, testInfo) => {
  test.setTimeout(2 * 60_000);
  const pages = await memberIn(context);
  for (const theme of THEMES) {
    const page = pages.get(theme) as Page;
    for (const width of [360, 320]) {
      const at = `${theme}, ${width}px`;
      await openMine(page, width);
      await expect(sidebarOf(page), at).toBeHidden();
      // Folded, nothing of the "사이트" navigation is read.
      await expect(page.getByRole('navigation', { name: '사이트' }), at).toHaveCount(0);
      await expectFits(page, width, `my tactics, closed menu, ${theme}`);

      await page.getByRole('button', { name: '메뉴' }).click();
      const items = page.getByRole('banner').getByRole('navigation', { name: '사이트' });
      await expect(page.getByRole('navigation', { name: '사이트' }), at).toHaveCount(1);
      // The top-level items have no group name; 나의 집무실 has its own (5.1a).
      await expect(items.getByRole('list'), at).toHaveCount(2);
      await expect(items.locator('.site-nav-label'), at).toHaveText(['나의 집무실']);
      await expect(items.getByRole('list', { name: '나의 집무실' }), at).toBeVisible();
      for (const name of LINKS) {
        await expect(
          items.getByRole('link', { name, exact: true }),
          `${at}: ${name}`,
        ).toBeVisible();
      }
      await expect(items.locator('[aria-current="page"]'), at).toHaveText('내 택틱');
      await expect(items.getByRole('button'), at).toHaveText(['로그아웃']);
      // A 2px dotted line between the groups, then the account row as 나의 집무실's last.
      const second = items.locator('.site-nav-group').nth(1);
      await expect(second, at).toHaveCSS('border-top-style', 'dotted');
      await expect(second, at).toHaveCSS('border-top-width', '2px');
      const account = await boxOf(page, '.menu-nav .site-nav-account');
      const last = await boxOf(page, '.menu-nav a[href="/me"]');
      expect(account.y, at).toBeGreaterThanOrEqual(last.y + last.height - 0.5);
      await expectFits(page, width, `my tactics, open menu, ${theme}`);
      await shoot(page, testInfo, `${theme}-menu-${width}`);

      // The editor below 64rem has no rail either.
      await page.goto(`/tactics/new`);
      await expect(sidebarOf(page), at).toBeHidden();
    }
  }
});

test('the skip link goes to the page and the editor asks nothing', async ({ context }) => {
  const pages = await memberIn(context);
  const page = pages.get('light') as Page;
  const publicId = await createTactic(context, page, BUSY_TACTIC);

  for (const width of [1280, 320]) {
    await openMine(page, width);
    await expect(skipOf(page)).not.toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(skipOf(page)).toBeFocused();
    await expect(skipOf(page)).toBeInViewport();
    expect((await skipOf(page).boundingBox())?.height).toBe(44);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL('/me/tactics');
    // The next stop is inside the page, past the header and the sidebar.
    // My tactics has no write button since writing starts from the tactic list, so its first stop
    // is the tactic's card, which comes with the list: wait for it, or Tab passes the loading page
    // and goes on to the footer.
    await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.querySelector('main')?.contains(document.activeElement)),
    ).toBe(true);
  }

  // A history move would open the editor's "leave?" window over edits not saved.
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page, publicId);
  await titleBox(page).fill('저장하지 않은 제목');
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toBeVisible();
  await skipOf(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveURL(editPath(publicId));
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

// A visitor has the top-level items and the login place (5.1a); before GET /api/v1/me answers
// everybody has the top-level items alone, with no 로그인 flash. The column stays, so the page
// does not move when the member's items arrive.
test('the column is kept while the account loads, so the page does not move', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/terms');
  await expect(sidebarOf(page).getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(sidebarOf(page).getByRole('link')).toHaveText(TOP);
  expect((await boxOf(page, 'main h1')).x).toBe(PAGE_LEFT);

  await signUp(page, MEMBER_SUBJECT, '시험회원');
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
  await expect(sidebarOf(page).getByRole('link')).toHaveText(TOP);
  await expect(sidebarOf(page).getByRole('button')).toHaveCount(0);
  const before = await boxOf(page, 'main h1');
  release();
  await expect(sidebarOf(page).getByRole('link', { name: '내 정보' })).toBeVisible();
  expect(await boxOf(page, 'main h1')).toEqual(before);
});
