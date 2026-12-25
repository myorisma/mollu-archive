import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';

// "{name} 선생님" never wraps (the user's rule): the longest nicknames (16 letters,
// DISPLAY_NAME_MAX_LENGTH in src/displayName.ts) stay on one line and inside their plate in the
// sidebar foot, the drawer and the rail's flyout (direction.md 31.1, 31.2, 31.3, 31.4 "Foot").

const NAMES = [
  { label: '16 Hangul', name: '가나다라마바사아자차카타파하가나' },
  { label: '16 wide Latin', name: 'WWWWWWWWWWWWWWWW' },
  { label: '16 wide Latin M', name: 'MMMMMMMMMMMMMMMM' },
  // 13 letters: under the 14-letter step, so the name keeps its 14px size.
  { label: '13 Hangul', name: '가나다라마바사아자차카타파' },
  { label: 'Hangul, Latin and digits', name: '가나W3다라M7마바WW9사아자' },
];

test.beforeEach(async () => {
  await resetAccounts();
});

test.afterAll(async () => {
  await resetAccounts();
});

/** Asserts that [name] is one line (its height is a line's, not two) and inside [plate]. */
async function expectOneLineInside(name: Locator, plate: Locator, where: string) {
  await expect(name, where).toBeVisible();
  const letters = [...((await name.getAttribute('title')) ?? '').replace(/ 선생님$/, '')].length;
  await expect(name, `${where}: size step`).toHaveCSS('font-size', letters >= 14 ? '12px' : '14px');
  const measured = await name.evaluate(
    (element, plateElement) => {
      const box = element.getBoundingClientRect();
      const plateBox = (plateElement as HTMLElement).getBoundingClientRect();
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
      return {
        height: box.height,
        cut: element.scrollWidth - element.clientWidth,
        lineHeight,
        lines: [...(element.firstChild ? [element.firstChild] : [])].flatMap((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
          return [...tops];
        }).length,
        left: box.left - plateBox.left,
        right: plateBox.right - box.right,
      };
    },
    await plate.elementHandle(),
  );
  expect(
    measured.height,
    `${where}: name height ${measured.height}, line ${measured.lineHeight}`,
  ).toBeLessThanOrEqual(measured.lineHeight * 1.3);
  expect(measured.lines, `${where}: lines of text`).toBe(1);
  // Nothing is cut by the ellipsis at the longest names.
  expect(measured.cut, `${where}: name is not cut`).toBeLessThanOrEqual(0);
  expect(measured.left, `${where}: name starts inside the plate`).toBeGreaterThanOrEqual(0);
  expect(measured.right, `${where}: name ends inside the plate`).toBeGreaterThanOrEqual(0);
}

async function checkOpenFoot(page: Page, where: string) {
  const plate = page.locator('.frame-side .frame-foot .frame-account');
  await expectOneLineInside(plate.locator('.account-name'), plate, where);
}

test('the longest nicknames stay on one line in the sidebar foot, drawer and rail', async ({
  page,
  browserName,
}) => {
  // Every name through several screens: close to the 30 s default on WebKit.
  test.slow(browserName === 'webkit', 'several names and widths, slow on WebKit');
  await setSignupOpen(true);
  try {
    for (const { label, name } of NAMES) {
      expect([...name].length, label).toBeLessThanOrEqual(16);
      await resetAccounts();
      await page.context().clearCookies();
      await page.setViewportSize({ width: 1280, height: 800 });
      await signUp(page, MEMBER_SUBJECT, name);

      // The open sidebar's foot at 1280 and 1024.
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await expect(page.locator('.frame-side')).not.toHaveAttribute('data-collapsed');
        await checkOpenFoot(page, `${label}, sidebar foot at ${width}`);
      }

      // The drawer at 390.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/');
      await page.getByRole('banner').getByRole('button', { name: '메뉴' }).click();
      const drawer = page.getByRole('dialog', { name: '메뉴' });
      const drawerPlate = drawer.locator('.frame-account');
      await expectOneLineInside(
        drawerPlate.locator('.account-name'),
        drawerPlate,
        `${label}, drawer at 390`,
      );
      await page.keyboard.press('Escape');

      // The rail: the person button's flyout holds the name on its row.
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/');
      await page.locator('.frame-side').getByRole('button', { name: '사이드 메뉴 접기' }).click();
      await expect(page.locator('.frame-side')).toHaveAttribute('data-collapsed');
      const person = page.locator('.frame-rail-account > button');
      await person.click();
      const flyoutRow = page.locator('.frame-flyout .frame-account');
      await expectOneLineInside(
        flyoutRow.locator('.account-name'),
        flyoutRow,
        `${label}, rail flyout`,
      );
      await page.keyboard.press('Escape');
      await page.evaluate(() => localStorage.removeItem('mollu-archive.nav-collapsed'));
    }
  } finally {
    await setSignupOpen(false);
  }
});

/** The 명함's name line on 내 정보 (direction.md 5.10b "Name fit"). */
function cardName(page: Page) {
  return page.locator('.namecard .namecard-name');
}

// The 명함's name shrinks with its card so the longest names stay on one line beside the ✎,
// from 1280 down to 320 (direction.md 5.10b "Name fit"); a name from before the 16-letter rule
// may wrap anywhere, never cut.
test('the longest nicknames stay on one line on the 명함, and a longer old one wraps uncut', async ({
  page,
  browserName,
}) => {
  // Every name through several screens: close to the 30 s default on WebKit.
  test.slow(browserName === 'webkit', 'several names and widths, slow on WebKit');
  await setSignupOpen(true);
  try {
    for (const { label, name } of NAMES) {
      await resetAccounts();
      await page.context().clearCookies();
      await page.setViewportSize({ width: 1280, height: 800 });
      await signUp(page, MEMBER_SUBJECT, name);
      for (const width of [1280, 390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/me');
        const line = page.locator('.namecard-name-row');
        const where = `${label}, 명함 at ${width}`;
        const measured = await cardName(page).evaluate((element) => {
          const box = element.getBoundingClientRect();
          const pencil = (element.nextElementSibling as HTMLElement).getBoundingClientRect();
          const card = (element.closest('.namecard') as HTMLElement).getBoundingClientRect();
          return {
            height: box.height,
            size: Number.parseFloat(getComputedStyle(element).fontSize),
            cut: element.scrollWidth - element.clientWidth,
            gap: pencil.left - box.right,
            right: card.right - pencil.right,
          };
        });
        await expect(line, where).toBeVisible();
        expect(measured.height, `${where}: one line`).toBeLessThan(measured.size * 2);
        expect(measured.cut, `${where}: not cut`).toBeLessThanOrEqual(0);
        expect(measured.gap, `${where}: the ✎ after the name`).toBeGreaterThanOrEqual(0);
        expect(measured.right, `${where}: the ✎ inside the card`).toBeGreaterThanOrEqual(0);
      }
    }

    // A 30-letter name from before the rule (written straight to the database).
    const old = '가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나';
    expect([...old].length).toBe(30);
    // Only this test's member: the seeded authors of the other specs keep their names.
    await withDatabase((db) =>
      db.query(
        `update ${table('users')} set display_name = $1 where id in
          (select user_id from ${table('user_identities')} where provider = 'google' and subject = $2)`,
        [old, MEMBER_SUBJECT],
      ),
    );
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/me');
      await expect(cardName(page)).toHaveText(`${old} 선생님`);
      const measured = await cardName(page).evaluate((element) => ({
        cut: element.scrollWidth - element.clientWidth,
        right:
          (element.closest('.namecard') as HTMLElement).getBoundingClientRect().right -
          element.getBoundingClientRect().right,
      }));
      expect(measured.cut, `30 letters at ${width}: not cut`).toBeLessThanOrEqual(0);
      expect(measured.right, `30 letters at ${width}: inside the card`).toBeGreaterThanOrEqual(0);
    }
  } finally {
    await setSignupOpen(false);
  }
});
