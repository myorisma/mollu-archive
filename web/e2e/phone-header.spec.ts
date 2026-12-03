import { type BrowserContext, expect, type Page, type TestInfo, test } from '@playwright/test';
import {
  LONG_NAME,
  logInWithGoogle,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUpOnScreen,
  signupDialog,
} from './accounts';
import { applyDarkTheme } from './theme-attribute';

// The narrow header (docs/design/direction.md 5.1 "폰 헤더", 5.1a): below 64rem the header keeps the
// logo, the theme button and the menu button in one line, and the menu (the sidebar's copy, with
// the account place at the end of 나의 집무실) folds under it, inside the band and above its sky line. Below 40rem the theme
// button is its picture alone, so the line holds down to 320px. Checked at 320, 375 and 390px, for
// a visitor and a member, in light and dark. Dark is data-theme="dark" on <html>
// (e2e/theme-attribute.ts), so this file picks its themes itself and runs in `chromium` only.
//
// The member comes from signing up with the fake provider (e2e/accounts.ts), so this changes the
// accounts of the run's schema as e2e/account.spec.ts does, and leaves sign-up closed again.

const WIDTHS = [320, 375, 390];
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];
type Who = 'visitor' | 'member';

/** `--band-hover` (direction.md 2.1, 2.2) as getComputedStyle reports it. */
const BAND_HOVER: Record<Theme, string> = {
  light: 'rgb(243, 248, 253)',
  dark: 'rgb(16, 36, 61)',
};

const MEMBER_NAME = '시험회원';

/** The top-level items, for everyone (5.1a). */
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

const GUEST_HINT = '로그인하면 내 택틱과 내 기록을 모아 볼 수 있어요.';

/**
 * What the open menu holds: group names, links, then the account place (5.1a): a guest's hint and
 * 로그인, or a member's name and 로그아웃 on one row.
 */
const ITEMS: Record<Who, string[]> = {
  visitor: [...TOP, '나의 집무실', GUEST_HINT, '로그인'],
  member: [
    ...TOP,
    '나의 집무실',
    '내 택틱',
    '내 학생',
    '내 모집 기록',
    '내 총력전/대결전 기록',
    '내 정보',
    `${MEMBER_NAME} 선생님`,
    '로그아웃',
  ],
};

/** Of [ITEMS], what is text and not a target. */
const TEXT_ONLY = ['나의 집무실', GUEST_HINT, `${MEMBER_NAME} 선생님`];

/** The rows of the folded menu. */
const ROWS = '.site-nav-label, a, .site-nav-hint, .account-name, button';

/** The theme button's name is the mode a press brings (direction.md 5.1). */
const THEME_NAME: Record<Theme, string> = { light: '다크 모드', dark: '라이트 모드' };

/** A page of [context] in [theme]. One context: a member's session holds for both. */
async function pageIn(context: BrowserContext, theme: Theme): Promise<Page> {
  const page = await context.newPage();
  if (theme === 'dark') await applyDarkTheme(page);
  return page;
}

function parts(page: Page, theme: Theme = 'light') {
  const header = page.getByRole('banner');
  return {
    header,
    band: header.locator('.site-band'),
    home: header.getByRole('link', { name: '몰루 아카이브', exact: true }),
    theme: header.getByRole('button', { name: THEME_NAME[theme] }),
    toggle: header.getByRole('button', { name: '메뉴' }),
    // The folded box, which holds the sidebar's copy with the account place.
    menu: header.locator('.header-menu'),
  };
}

/** The screen has drawn, and the menu has the account's items (after GET /api/v1/me). */
async function openScreen(page: Page, who: Who, theme: Theme): Promise<void> {
  await page.goto('/terms');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(
    theme === 'dark' ? 'dark' : null,
  );
  const { menu } = parts(page);
  await expect(
    menu.getByRole('button', {
      name: who === 'visitor' ? '로그인' : '로그아웃',
      includeHidden: true,
    }),
  ).toBeAttached();
}

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
}

async function expectNoSideways(page: Page, what: string): Promise<void> {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth, what).toBeLessThanOrEqual(widths.innerWidth);
}

async function shoot(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' });
}

/** The header at [width]: closed, then open, then closed again with Esc. */
async function checkHeader(
  page: Page,
  who: Who,
  theme: Theme,
  width: number,
  testInfo: TestInfo,
): Promise<void> {
  const at = `${who}, ${theme}, ${width}px`;
  await page.setViewportSize({ width, height: 800 });
  await openScreen(page, who, theme);
  const { band, home, theme: moon, toggle, menu } = parts(page, theme);

  // Closed: one line of three, 96px with the sky line, and the menu not shown.
  await expect(toggle, at).toHaveAttribute('aria-expanded', 'false');
  await expect(menu, at).toBeHidden();
  await expect(moon, at).not.toHaveAttribute('aria-pressed');
  const logo = await home.boundingBox();
  const moonBox = await moon.boundingBox();
  const toggleBox = await toggle.boundingBox();
  if (!logo || !moonBox || !toggleBox) throw new Error(`the first line is not drawn (${at})`);
  const middle = (box: Box) => box.y + box.height / 2;
  expect(Math.abs(middle(moonBox) - middle(logo)), at).toBeLessThanOrEqual(1);
  expect(Math.abs(middle(toggleBox) - middle(logo)), at).toBeLessThanOrEqual(1);
  for (const box of [moonBox, toggleBox]) {
    expect({ width: box.width, height: box.height }, at).toEqual({ width: 44, height: 44 });
  }
  // 8px or more from the logo's box, 4px between the buttons, all inside the frame.
  expect(moonBox.x - (logo.x + logo.width), at).toBeGreaterThanOrEqual(8);
  expect(toggleBox.x - (moonBox.x + moonBox.width), at).toBeCloseTo(4, 1);
  expect(toggleBox.x + toggleBox.width, at).toBeLessThanOrEqual(width - 16 + 0.5);
  const closed = await boxOf(page, '.site-band');
  expect(closed.height, at).toBe(96);
  await expect(band, at).toHaveCSS('border-bottom-width', '4px');
  await expectNoSideways(page, `${at}, closed`);
  if (width === 320) await shoot(page, `${who}-${theme}-320-closed`, testInfo);

  // Open: under the first line, inside the band, above the sky line, pushing the page down.
  await toggle.click();
  await expect(toggle, at).toHaveAttribute('aria-expanded', 'true');
  await expect(menu, at).toBeVisible();
  const open = await boxOf(page, '.site-band');
  const menuBox = await boxOf(page, '.header-menu');
  const main = await boxOf(page, 'main');
  expect(menuBox.y, at).toBeGreaterThanOrEqual(logo.y + logo.height);
  expect(menuBox.y + menuBox.height, at).toBeLessThanOrEqual(open.y + open.height - 4);
  expect(main.y, at).toBeCloseTo(open.y + open.height, 1);
  expect(open.height, at).toBeGreaterThan(closed.height);
  await expect(menu, at).toHaveCSS('border-top-style', 'dotted');
  await expect(menu, at).toHaveCSS('border-top-width', '1px');
  // The first line did not move.
  expect(await toggle.boundingBox(), at).toEqual(toggleBox);

  // A member's account row is under a 1px dotted line, at the end of 나의 집무실.
  if (who === 'member') {
    const row = menu.locator('.site-nav-account');
    await expect(row, at).toHaveCSS('border-top-style', 'dotted');
    await expect(row, at).toHaveCSS('border-top-width', '1px');
  }

  // One a line (the name and 로그아웃 share theirs), the targets 44px, the text on the frame's left
  // (the logo's and the h1's line); 로그인 and 로그아웃 are buttons with their own text place.
  const items = await menu.evaluate(
    (element, rows) =>
      [...element.querySelectorAll(rows)].map((row) => {
        const { y, height } = row.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(row);
        return { text: row.textContent, y, height, textLeft: range.getBoundingClientRect().left };
      }),
    ROWS,
  );
  expect(
    items.map((item) => item.text),
    at,
  ).toEqual(ITEMS[who]);
  const frameLeft = await page.evaluate(() => {
    const heading = document.querySelector('main h1');
    return heading?.getBoundingClientRect().left ?? 0;
  });
  const buttons = ['로그인', '로그아웃'];
  for (const [index, item] of items.entries()) {
    const text = item.text ?? '';
    // A group's name, the hint and the name are text, not rows to press.
    if (!TEXT_ONLY.includes(text)) {
      expect(item.height, `${at}: ${text}`).toBeGreaterThanOrEqual(44);
    }
    if (!buttons.includes(text)) {
      expect(Math.abs(item.textLeft - frameLeft), `${at}: ${text}`).toBeLessThanOrEqual(1);
    }
    if (index > 0 && text !== '로그아웃') {
      expect(item.y, `${at}: ${text}`).toBeGreaterThan(items[index - 1].y);
    }
  }
  // Each link fills the row: the frame's width and 10px on each side, from 10px left of the
  // frame's left line (direction.md 5.1 "펼친 메뉴"). 로그인 is the frame's width; 로그아웃 ends
  // the name's row.
  const targets = await menu.evaluate((element) =>
    [...element.querySelectorAll('a, button')].map((target) => {
      const { x, width } = target.getBoundingClientRect();
      return { text: target.textContent ?? '', x, width };
    }),
  );
  expect(
    targets.map((target) => target.text),
    at,
  ).toEqual(ITEMS[who].filter((item) => !TEXT_ONLY.includes(item)));
  const frameWidth = width - 2 * 16;
  for (const target of targets) {
    const what = `${at}: ${target.text}`;
    if (target.text === '로그인') {
      expect(target.width, what).toBeCloseTo(frameWidth, 1);
      expect(target.x, what).toBeCloseTo(frameLeft, 1);
    } else if (target.text === '로그아웃') {
      expect(target.x + target.width, what).toBeCloseTo(frameLeft + frameWidth + 10, 1);
    } else {
      expect(target.width, what).toBeCloseTo(frameWidth + 20, 1);
      expect(target.x, what).toBeCloseTo(frameLeft - 10, 1);
    }
  }
  await expectNoSideways(page, `${at}, open`);
  if (width === 320) {
    await shoot(page, `${who}-${theme}-320-open`, testInfo);
    // The last link with the pointer on it: the hover background fills the row.
    const last = menu.getByRole('link').last();
    await last.hover();
    await expect(last, `${at}: hover`).toHaveCSS('background-color', BAND_HOVER[theme]);
    expect((await last.boundingBox())?.width, `${at}: hover`).toBeCloseTo(width - 32 + 20, 1);
    await shoot(page, `${who}-${theme}-320-open-hover`, testInfo);
    await page.mouse.move(0, 0);
  }

  // Esc closes it and the focus is back on the button.
  await menu.getByRole('button', { name: ITEMS[who].at(-1) }).focus();
  await page.keyboard.press('Escape');
  await expect(toggle, at).toHaveAttribute('aria-expanded', 'false');
  await expect(menu, at).toBeHidden();
  await expect(toggle, at).toBeFocused();
  expect((await boxOf(page, '.site-band')).height, at).toBe(96);
}

test("a visitor's phone header", async ({ context }, testInfo) => {
  for (const theme of THEMES) {
    const page = await pageIn(context, theme);
    for (const width of WIDTHS) {
      await checkHeader(page, 'visitor', theme, width, testInfo);
    }
    await page.close();
  }
});

test('the keyboard opens the menu, reaches its item and closes it again', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openScreen(page, 'visitor', 'light');
  const { home, theme, toggle, menu } = parts(page);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '본문으로 건너뛰기' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(home).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(theme).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  // Closed, the menu's item is not a stop: the next one is the page's.
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  // The top-level items first (5.1a), then the account place's 로그인.
  for (const name of TOP) {
    await page.keyboard.press('Tab');
    await expect(menu.getByRole('link', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('button', { name: '로그인' })).toBeFocused();
  for (let step = 0; step <= TOP.length; step++) await page.keyboard.press('Shift+Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeHidden();

  // 로그인 opens the popup over the page; Esc closes it and gives the focus back.
  await toggle.click();
  await menu.getByRole('button', { name: '로그인' }).click();
  const popup = page.getByRole('dialog', { name: '로그인' });
  await expect(popup).toBeVisible();
  await expect(popup.getByRole('link', { name: 'Google 계정으로 계속하기' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(menu.getByRole('button', { name: '로그인' })).toBeFocused();

  // An item that changes the screen closes it: the new screen starts closed.
  await menu.getByRole('link', { name: '택틱', exact: true }).click();
  await expect(page).toHaveURL('/tactics');
  await expect(parts(page).toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(parts(page).menu).toBeHidden();
});

test('from 40rem to 64rem the theme button has its text and the menu stays folded', async ({
  page,
}) => {
  for (const width of [640, 768, 1023]) {
    await page.setViewportSize({ width, height: 800 });
    await openScreen(page, 'visitor', 'light');
    const { theme, toggle, menu } = parts(page);
    await expect(theme).toHaveText('다크 모드');
    await expect(toggle).toBeVisible();
    await expect(menu).toBeHidden();
    expect((await toggle.boundingBox())?.width).toBe(44);
    expect((await boxOf(page, '.site-band')).height, `${width}px`).toBe(96);
    await toggle.click();
    await expect(menu.getByRole('button', { name: '로그인' })).toBeVisible();
    await expectNoSideways(page, `${width}px, open`);
  }
});

test("from 64rem the menu button is gone and the account place is the sidebar's", async ({
  page,
}) => {
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await openScreen(page, 'visitor', 'light');
    const { theme, toggle, menu } = parts(page);
    await expect(toggle).toBeHidden();
    await expect(menu.getByRole('button', { name: '로그인' })).toBeHidden();
    await expect(page.locator('nav.sidebar').getByRole('button', { name: '로그인' })).toBeVisible();
    await expect(theme).toHaveText('다크 모드');
    expect((await boxOf(page, '.site-band')).height).toBe(96);
  }
});

/**
 * That a member's band at [width] is one line (96px): the logo and the theme button alone, the
 * account in the sidebar (direction.md 5.1, 2026-12-04), with no sideways overflow.
 */
async function expectOneLine(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await openScreen(page, 'member', 'light');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  expect((await boxOf(page, '.site-band')).height, `${width}px`).toBe(96);
  await expect(page.locator('nav.sidebar .account-name')).toBeVisible();
  const middles = await page.locator('.site-name, .theme-toggle').evaluateAll((elements) =>
    elements.map((element) => {
      const { y, height } = element.getBoundingClientRect();
      return Math.round(y + height / 2);
    }),
  );
  expect(middles, `${width}px`).toHaveLength(2);
  expect(Math.max(...middles) - Math.min(...middles), `${width}px`).toBeLessThanOrEqual(1);
  await expectNoSideways(page, `a member at ${width}px`);
}

test("a member's phone header, and a failed logout leaves the menu open", async ({
  context,
}, testInfo) => {
  test.setTimeout(3 * 60_000);
  await resetAccounts();
  await setSignupOpen(true);
  try {
    const light = await pageIn(context, 'light');
    await logInWithGoogle(light, MEMBER_SUBJECT);
    await expect(signupDialog(light)).toBeVisible();
    await signUpOnScreen(light, MEMBER_NAME);
    await light.close();

    for (const theme of THEMES) {
      const page = await pageIn(context, theme);
      for (const width of WIDTHS) {
        await checkHeader(page, 'member', theme, width, testInfo);
      }
      await page.close();
    }

    // From the width the sidebar appears at, the band is the logo and the theme button, and the
    // name and logout are the sidebar's (direction.md 5.1).
    const wide = await pageIn(context, 'light');
    for (const width of [1024, 1280]) await expectOneLine(wide, width);
    await wide.close();

    // The logout fails (the request never reaches the server, so the member stays logged in): the
    // band goes under the sky line, and the menu stays open to press logout again.
    const page = await pageIn(context, 'light');
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/logout', (route) =>
      route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
    );
    await openScreen(page, 'member', 'light');
    const { header, toggle, menu } = parts(page);
    await toggle.click();
    // The items are in the folded menu, and each is read once: the sidebar's copy is not shown.
    for (const name of ['총력전·대결전', '택틱', '내 택틱', '내 정보']) {
      await expect(page.getByRole('link', { name, exact: true }), name).toHaveCount(1);
    }
    await expect(page.getByRole('navigation', { name: '사이트' })).toHaveCount(1);
    await menu.getByRole('button', { name: '로그아웃' }).click();
    const alert = header.getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('button', { name: '로그아웃' })).toBeVisible();
    const band = await boxOf(page, '.site-band');
    const alertBox = await alert.boundingBox();
    expect(alertBox?.y).toBeCloseTo(band.y + band.height, 1);
    await expectNoSideways(page, 'the failed logout');
    await shoot(page, 'member-light-320-logout-failed', testInfo);
  } finally {
    await setSignupOpen(false);
  }
});

// The longest nickname, 16 Korean letters, still leaves the band one line at the editor's
// narrowest width (spec 6.2).
test('a member with the longest name keeps a one-line header from 1024px', async ({ page }) => {
  expect([...LONG_NAME].length).toBe(16);
  await resetAccounts();
  await setSignupOpen(true);
  try {
    await logInWithGoogle(page, MEMBER_SUBJECT);
    await expect(signupDialog(page)).toBeVisible();
    await signUpOnScreen(page, LONG_NAME);
    for (const width of [1024, 1280]) await expectOneLine(page, width);
    await expect(
      page.getByRole('list', { name: '나의 집무실' }).locator('.account-name'),
    ).toHaveText(`${LONG_NAME} 선생님`);
  } finally {
    await setSignupOpen(false);
    await resetAccounts();
  }
});
