import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import { applyDarkTheme } from './theme-attribute';

// The collapsed rail in short windows (docs/design/direction.md 31.2 "Short windows"): it scrolls
// when its icons are taller than the window, its flyouts and name labels stand beside it, whole and
// inside the window, and go when it scrolls.

const RAIL_KEY = 'mollu-archive.nav-collapsed';
const ROLES = {
  member: { subject: MEMBER_SUBJECT, groups: ['전투', '스토리', '나의 집무실'] },
  admin: {
    subject: E2E_ADMIN_SUBJECT,
    groups: ['전투', '스토리', '나의 집무실', '관리'],
  },
} as const;
type Role = keyof typeof ROLES;

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const sideOf = (page: Page) => page.locator('.frame-side');
const lastIcon = (page: Page) => sideOf(page).getByRole('button', { name: '사이드 메뉴 펼치기' });

async function railFor(page: Page, role: Role, height: number, path = '/future') {
  await signUp(page, ROLES[role].subject, '하나');
  await page.evaluate((key) => localStorage.setItem(key, 'collapsed'), RAIL_KEY);
  await page.setViewportSize({ width: 1280, height });
  await page.goto(path);
  await expect(page.locator('.frame-rail-account')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const overOf = (page: Page) =>
  sideOf(page).evaluate((side) => ({
    down: side.scrollHeight - side.clientHeight,
    sideways: side.scrollWidth - side.clientWidth,
  }));

const scrollRail = (page: Page, top: number) =>
  sideOf(page).evaluate((side, to) => {
    side.scrollTop = to;
  }, top);

async function rectOf(locator: Locator) {
  return locator.evaluate((element) => {
    const { top, bottom, left, width, height } = element.getBoundingClientRect();
    return { top, bottom, left, width, height };
  });
}

/**
 * Moves the focus to [link], the next stop: by Tab, which shows the order too. Playwright's WebKit on
 * Windows passes over links with Tab and Alt+Tab, so there it is put on the link and shows no order.
 */
async function focusNextLink(page: Page, link: Locator) {
  if (test.info().project.name === 'webkit') await link.focus();
  else await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
}

/** The icon's name label is drawn whole beside the rail's icons, level with the icon's middle. */
async function expectLabel(icon: Locator, height: number) {
  const label = icon.locator('.frame-word, .rail-tip, .theme-toggle-label');
  const name = (await label.textContent()) ?? '';
  await expect(label, name).toHaveCSS('position', 'fixed');
  await expect(label, name).toHaveCSS('clip-path', 'none');
  const at = await rectOf(label);
  const of = await rectOf(icon);
  // 8px from the rail's 72px edge, never over the rail itself.
  expect(at.left, name).toBeCloseTo(80, 0);
  expect(at.width, name).toBeGreaterThan(20);
  expect(at.top, name).toBeGreaterThanOrEqual(0);
  expect(at.bottom, name).toBeLessThanOrEqual(height);
  expect((at.top + at.bottom) / 2, name).toBeCloseTo((of.top + of.bottom) / 2, 0);
}

for (const role of ['member', 'admin'] as const) {
  for (const height of [600, 500]) {
    for (const theme of ['light', 'dark']) {
      test(`at 1280×${height} the ${role}'s flyouts lie inside the window, in ${theme}`, async ({
        page,
      }) => {
        if (theme === 'dark') await applyDarkTheme(page);
        await railFor(page, role, height);
        const over = await overOf(page);
        expect(over.sideways).toBe(0);
        if (role === 'admin' || height === 500) expect(over.down).toBeGreaterThan(0);

        // No icon of the menu under the foot.
        const foot = await rectOf(sideOf(page).locator('.frame-foot'));
        for (const icon of await sideOf(page).locator('.frame-nav-head, .frame-inquiry-link').all())
          expect((await rectOf(icon)).bottom).toBeLessThanOrEqual(foot.top + 0.5);

        for (const name of [...ROLES[role].groups, '하나 선생님']) {
          const icon = sideOf(page).getByRole('button', { name });
          await icon.click();
          await expect(icon).toHaveAttribute('aria-expanded', 'true');
          const panel = page.locator(`[id="${await icon.getAttribute('aria-controls')}"]`);
          const at = await rectOf(panel);
          expect(at.top, name).toBeGreaterThanOrEqual(7.5);
          expect(at.bottom, name).toBeLessThanOrEqual(height - 7.5);
          expect(at.left, name).toBeCloseTo(84, 0);
          expect(at.width, name).toBeGreaterThanOrEqual(208);
          // Drawn over the page, not cut at the rail's edge.
          expect(
            await panel.evaluate((each) => {
              const box = each.getBoundingClientRect();
              const hit = document.elementFromPoint(box.right - 8, box.bottom - 8);
              return each.contains(hit);
            }),
            name,
          ).toBe(true);
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
          await expect(icon).toBeFocused();
        }
      });
    }
  }
}

/** The admin's icons in the rail, from the top. */
async function adminIcons(page: Page): Promise<Locator[]> {
  const icons = await sideOf(page)
    .locator('[data-group="top"] a, .frame-nav-head, .frame-inquiry-link, .frame-foot button')
    .filter({ visible: true })
    .all();
  expect(icons).toHaveLength(13);
  return icons;
}

test('every label shows whole on hover', async ({ page }) => {
  await railFor(page, 'admin', 500);
  for (const icon of await adminIcons(page)) {
    await page.mouse.move(700, 250);
    await icon.scrollIntoViewIfNeeded();
    await icon.hover();
    await expectLabel(icon, 500);
  }
});

test('every label shows whole on focus, the last after the Tab scrolled to it', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    "Tab does not stop on links in Playwright's WebKit on Windows",
  );
  await railFor(page, 'admin', 500);
  const icons = await adminIcons(page);
  await sideOf(page).locator('.frame-mark').focus();
  for (const icon of icons) {
    await page.keyboard.press('Tab');
    await expect(icon).toBeFocused();
    await expectLabel(icon, 500);
  }
  await expect(lastIcon(page)).toBeFocused();
  await expect(lastIcon(page)).toBeInViewport({ ratio: 1 });

  // The person's scroll takes the label away.
  const label = lastIcon(page).locator('.rail-tip');
  await sideOf(page).evaluate((side) => {
    side.scrollTop -= 5;
  });
  await expect.poll(async () => (await rectOf(label)).width).toBeLessThanOrEqual(1);
});

test('collapsing by key in a short window keeps the pressed button in view', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '하나');
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/future');
  await expect(sideOf(page).getByRole('button', { name: '로그아웃' })).toBeVisible();
  await sideOf(page).getByRole('button', { name: '사이드 메뉴 접기' }).focus();
  await page.keyboard.press('Enter');
  await expect(lastIcon(page)).toBeFocused();
  await expect(lastIcon(page)).toBeInViewport({ ratio: 1 });
  expect(await sideOf(page).evaluate((side) => side.scrollTop)).toBeGreaterThan(0);
  await expectLabel(lastIcon(page), 600);

  // A taller window leaves its label beside it.
  await page.setViewportSize({ width: 1280, height: 640 });
  await expect(lastIcon(page)).toBeInViewport({ ratio: 1 });
  await expect(async () => expectLabel(lastIcon(page), 640)).toPass({ timeout: 5_000 });
});

test('a press on an icon cut off by the window opens its flyout', async ({ page }) => {
  await railFor(page, 'admin', 500);
  const admin = sideOf(page).getByRole('button', { name: '관리', exact: true });
  const { top } = await rectOf(admin);
  await page.setViewportSize({ width: 1280, height: Math.round(top) + 20 });
  // By the mouse itself: click() would scroll the icon in first.
  await page.mouse.move(36, top + 10);
  await page.mouse.down();
  expect((await rectOf(admin)).top).toBeCloseTo(top, 0);
  await page.mouse.up();
  await expect(admin).toHaveAttribute('aria-expanded', 'true');

  // Esc from its items: the icon whole, with its label.
  await focusNextLink(page, sideOf(page).getByRole('link', { name: '기초 데이터' }));
  await page.keyboard.press('Escape');
  await expect(admin).toBeFocused();
  await expect(admin).toBeInViewport({ ratio: 1 });
  await expectLabel(admin, Math.round(top) + 20);
});

test("the icon after a flyout's last item comes whole into view, with its label", async ({
  page,
}) => {
  await railFor(page, 'admin', 500);
  const admin = sideOf(page).getByRole('button', { name: '관리', exact: true });
  const news = sideOf(page).getByRole('link', { name: '소식' });
  expect((await rectOf(news)).bottom).toBeGreaterThan(500);
  await admin.focus();
  await page.keyboard.press('Enter');
  const items = sideOf(page).locator('[data-group="admin"] ul a');
  for (const item of await items.all()) await focusNextLink(page, item);
  await focusNextLink(page, news);
  await expect(admin).toHaveAttribute('aria-expanded', 'false');
  await expect(news).toBeInViewport({ ratio: 1 });
  await expectLabel(news, 500);
});

test('a flyout closes when the rail scrolls, and its keys work inside it', async ({ page }) => {
  await railFor(page, 'admin', 500);
  const raids = sideOf(page).getByRole('button', { name: '전투' });
  await raids.click();
  await expect(raids).toHaveAttribute('aria-expanded', 'true');
  // The focus goes through its items without moving the rail.
  await focusNextLink(page, sideOf(page).getByRole('link', { name: '시즌 정보' }));
  await focusNextLink(page, sideOf(page).getByRole('link', { name: '보스 정보' }));
  await focusNextLink(page, sideOf(page).getByRole('link', { name: '통계 검색' }));
  await focusNextLink(page, sideOf(page).getByRole('link', { name: '택틱' }));
  await expect(raids).toHaveAttribute('aria-expanded', 'true');

  await page.mouse.move(36, 150);
  await page.mouse.wheel(0, 60);
  await expect(raids).toHaveAttribute('aria-expanded', 'false');
});

test('a flyout taller than the window scrolls inside, its title staying', async ({ page }) => {
  await railFor(page, 'admin', 260);
  const office = sideOf(page).getByRole('button', { name: '나의 집무실' });
  await office.click();
  const panel = page.locator(`[id="${await office.getAttribute('aria-controls')}"]`);
  const at = await rectOf(panel);
  expect(at.top).toBeCloseTo(8, 0);
  expect(at.bottom).toBeCloseTo(252, 0);
  const title = panel.locator('.frame-flyout-title');
  await panel.evaluate((each) => {
    each.scrollTop = each.scrollHeight;
  });
  expect((await rectOf(title)).top).toBeGreaterThanOrEqual(8);
  expect((await rectOf(title)).top).toBeLessThan(14);
  await expect(panel.getByRole('link', { name: '내 정보' })).toBeInViewport({ ratio: 1 });
  await expect(office).toHaveAttribute('aria-expanded', 'true');
});

test("the current page's icon is in view on the first draw and after a page change", async ({
  page,
}) => {
  await railFor(page, 'admin', 400, '/me/students');
  const office = sideOf(page).getByRole('button', { name: '나의 집무실' });
  await expect(office).toBeInViewport({ ratio: 1 });
  expect(await sideOf(page).evaluate((side) => side.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  const inquiry = sideOf(page).getByRole('link', { name: '제안/문의' });
  await inquiry.click();
  await expect(page).toHaveURL('/inquiry');
  // The rail scrolls to the new page's icon as it is drawn, which may be after the address changes.
  await expect(inquiry).toHaveAttribute('aria-current', 'page');
  await scrollRail(page, 0);
  await expect(office).not.toBeInViewport({ ratio: 1 });
  await page.goBack();
  await expect(page).toHaveURL('/me/students');
  await expect(office).toBeInViewport({ ratio: 1 });
});

test('at 1280×800 the rail has nothing to scroll and its foot ends at the bottom', async ({
  page,
}) => {
  await railFor(page, 'admin', 800);
  expect(await overOf(page)).toEqual({ down: 0, sideways: 0 });
  expect((await rectOf(sideOf(page).locator('.frame-foot'))).bottom).toBeCloseTo(800, 0);
});

test('a lower window keeps the focused button in view, unless the person scrolled it away', async ({
  page,
}) => {
  await railFor(page, 'admin', 800);
  await sideOf(page).locator('.frame-foot .theme-toggle').focus();
  await page.keyboard.press('Tab');
  await expect(lastIcon(page)).toBeFocused();
  await expectLabel(lastIcon(page), 800);
  await page.setViewportSize({ width: 1280, height: 560 });
  await expect(lastIcon(page)).toBeInViewport({ ratio: 1 });
  await expect(async () => expectLabel(lastIcon(page), 560)).toPass({ timeout: 5_000 });

  await scrollRail(page, 0);
  await expect(lastIcon(page)).not.toHaveAttribute('data-tip');
  await page.setViewportSize({ width: 1280, height: 540 });
  await page.waitForTimeout(200);
  expect(await sideOf(page).evaluate((side) => side.scrollTop)).toBe(0);
});

test('the skip link lies whole over the rail', async ({ page }) => {
  await railFor(page, 'member', 800);
  const skip = page.getByRole('link', { name: '본문으로 건너뛰기' });
  await skip.focus();
  expect(
    await skip.evaluate((link) => {
      const { left, right, top, bottom } = link.getBoundingClientRect();
      return [left + 4, (left + right) / 2, right - 4].map((x) =>
        link.contains(document.elementFromPoint(x, (top + bottom) / 2)),
      );
    }),
  ).toEqual([true, true, true]);
});
