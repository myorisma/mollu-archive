import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { csrfToken, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, expectFits, openEditor, SMALL_DOCUMENT, seriousViolations } from './editor';

// 내 학생으로 채우기 on a party's 성장 표 (direction.md 67.5), with the action toast that takes it back
// (65.4), against the built JAR: by keyboard, at every width, in both themes.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const SAID = '1명을 채웠습니다. 1명은 내 학생에 없습니다.';

const fill = (page: Page) => page.getByRole('button', { name: '내 학생으로 채우기' });
const takeBack = (page: Page) => page.locator('.toast').getByRole('button', { name: '되돌리기' });
const cell = (page: Page, name: string) =>
  page.getByRole('group', { name: '학생 상세 스펙' }).getByRole('textbox', { name });
const level = (page: Page) => cell(page, '학생10001 레벨');

/** The editor on a party of 학생10001, 학생9001 and the 조력자 학생20001, the first and last owned. */
async function openFilled(page: Page, context: BrowserContext): Promise<void> {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [party] = SMALL_DOCUMENT.parties;
  const members = party.members.map((each) => ({ ...each, assist: each.studentId === 20001 }));
  const publicId = await createTactic(context, page, {
    document: { ...SMALL_DOCUMENT, parties: [{ ...party, members }] },
  });
  await openEditor(page, publicId);
  await expect(level(page)).toBeVisible();
  await expect(fill(page)).toHaveCount(0);

  const saved = await page.request.put('/api/v1/me/students', {
    headers: { 'X-XSRF-TOKEN': await csrfToken(context, page) },
    data: {
      students: [
        {
          studentId: 10001,
          spec: {
            star: 5,
            weaponStar: 3,
            level: 90,
            weaponLevel: 50,
            bondRank: 20,
            skills: { ex: 5, basic: 10, enhanced: 10, sub: 7 },
            equipmentTiers: [9, 9, 8],
            potential: { maxHp: 5, attack: 25, healing: 1 },
          },
        },
        { studentId: 20001, spec: { level: 33 } },
      ],
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  await openEditor(page, publicId);
}

test('a party is filled from 내 학생 and taken back by keyboard, in one step each', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  await openFilled(page, context);

  await fill(page).focus();
  await page.keyboard.press('Enter');
  await expect(level(page)).toHaveValue('90');
  await expect(cell(page, '학생10001 서브 스킬')).toHaveValue('7');
  await expect(page.locator('.toast-live')).toHaveText(SAID);
  await expect(fill(page)).toBeFocused();
  // The 조력자 is another player's student.
  await expect(cell(page, '학생20001 레벨')).toHaveValue('');

  for (const dark of [false, true]) {
    if (dark)
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await seriousViolations(page)).toEqual([]);
    for (const width of [320, 360, 390, 1280, 1440, 1920]) {
      await expectFits(page, width, 'the filled editor', { axe: false });
      await fill(page).evaluate((button) => button.scrollIntoView({ block: 'center' }));
      const place = await fill(page).evaluate((button) => {
        const lines = document.createRange();
        lines.selectNodeContents(button.firstElementChild ?? button);
        const { left, right, height } = button.getBoundingClientRect();
        const toast = document.querySelector('.toast')?.getBoundingClientRect();
        return {
          lines: lines.getClientRects().length,
          height,
          inside: left >= 0 && right <= window.innerWidth,
          toast: toast !== undefined && toast.left >= 0 && toast.right <= window.innerWidth,
        };
      });
      expect(place, `${width}`).toEqual({ lines: 1, height: 44, inside: true, toast: true });
      if (process.env.MOLLU_SCREENSHOTS) {
        const theme = dark ? 'dark' : 'light';
        await page.screenshot({
          path: testInfo.outputPath(`${testInfo.project.name}-fill-${theme}-${width}.png`),
        });
      }
    }
  }

  // Nothing to change: said in a plain toast, and the one with 되돌리기 stays.
  await fill(page).press('Enter');
  await expect(page.locator('.toast-live')).toHaveText(
    '바꿀 값이 없습니다. 1명은 내 학생에 없습니다.',
  );
  await expect(takeBack(page)).toBeVisible();

  // The toasts come right after the skip links (65.4; the editor's second one, 46): forward from
  // 택틱 수정으로 건너뛰기, 되돌리기 and then 닫기.
  await page.getByRole('link', { name: '택틱 수정으로 건너뛰기' }).focus();
  await page.keyboard.press('Tab');
  await expect(takeBack(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.toast').getByRole('button', { name: '닫기' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(takeBack(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(level(page)).toHaveValue('');
  await expect(takeBack(page)).toHaveCount(0);
  await expect(page.locator('.toast-live')).toHaveText('채우기 전 값으로 되돌렸습니다.');
  await expect(fill(page)).toBeFocused();

  // 되돌리기 was a step of its own: one step back fills again, one more empties every value.
  await page.keyboard.press('Control+z');
  await expect(level(page)).toHaveValue('90');
  await page.keyboard.press('Control+z');
  await expect(level(page)).toHaveValue('');
  await expect(cell(page, '학생10001 서브 스킬')).toHaveValue('');
});

test('되돌리기 and 닫기 never lose the focus with the filled table out of sight', async ({
  page,
  context,
}) => {
  await openFilled(page, context);
  const heading = page.getByRole('main').getByRole('heading', { level: 1 });
  const close = page.locator('.toast').getByRole('button', { name: '닫기' });
  // Fills again, then waits for its own toast: the one 되돌리기 or 닫기 just took away fades out
  // with its buttons still showing, and a press can land on it before the new one is drawn.
  const fillAgain = async () => {
    await fill(page).press('Enter');
    await expect(page.locator('.toast.is-leaving')).toHaveCount(0);
    await expect(takeBack(page)).toBeVisible();
  };

  // Another party is shown: 되돌리기 goes back to the one it changes.
  await fill(page).press('Enter');
  await expect(takeBack(page)).toBeVisible();
  await page.getByRole('button', { name: '+ 파티 추가' }).click();
  await expect(level(page)).toBeHidden();
  await takeBack(page).press('Enter');
  await expect(page.getByRole('tab', { name: /^파티1/ })).toHaveAttribute('aria-selected', 'true');
  await expect(level(page)).toHaveValue('');
  await expect(fill(page)).toBeFocused();

  // 닫기 there changes no party: the page's heading.
  await fillAgain();
  await page.getByRole('tab', { name: /^파티2/ }).click();
  await close.press('Enter');
  await expect(heading).toBeFocused();
  await expect(takeBack(page)).toHaveCount(0);

  // The table folded.
  await page.getByRole('tab', { name: /^파티1/ }).click();
  const fold = page.locator('.party-panel:not([hidden]) .growth > summary');
  for (const button of [close, takeBack(page)]) {
    await level(page).fill('1');
    await fillAgain();
    await fold.click();
    await expect(fill(page)).toBeHidden();
    await button.press('Enter');
    await expect(heading).toBeFocused();
    await fold.click();
  }
  await expect(level(page)).toHaveValue('1');
});

test('a slow read is said on the button, which keeps its width and the focus', async ({
  page,
  context,
}, testInfo) => {
  await openFilled(page, context);
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/api/v1/me/students', async (route) => {
    await held;
    await route.continue();
  });
  const waiting = page.getByRole('button', { name: '불러오는 중…' });
  const widths = [320, 360, 1280, 1920];
  const boxes = async (button: Locator) => {
    const found = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      found.push(
        await button.evaluate((each) => {
          const { x, width, height } = each.getBoundingClientRect();
          return { x, width, height };
        }),
      );
    }
    return found;
  };
  const before = await boxes(fill(page));
  await fill(page).press('Enter');
  await expect(waiting).toBeFocused();
  await expect(waiting).toHaveAttribute('aria-disabled', 'true');
  expect(await boxes(waiting)).toEqual(before);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await seriousViolations(page), theme).toEqual([]);
    if (process.env.MOLLU_SCREENSHOTS) {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        await waiting.evaluate((button) => button.scrollIntoView({ block: 'center' }));
        await page.screenshot({
          path: testInfo.outputPath(`${testInfo.project.name}-wait-${theme}-${width}.png`),
        });
      }
    }
  }
  await waiting.press('Enter');
  await expect(level(page)).toHaveValue('');
  answer();
  await expect(fill(page)).toBeFocused();
  await expect(fill(page)).not.toHaveAttribute('aria-disabled');
  await expect(level(page)).toHaveValue('90');
});

/** The lines of a toast's sentence, and whether its buttons keep clear of the sentence's box. */
async function toastLayout(page: Page) {
  return page.locator('.toast').evaluate((toast) => {
    const text = toast.querySelector('.toast-text') as HTMLElement;
    const lines = document.createRange();
    lines.selectNodeContents(text);
    const tops = new Set([...lines.getClientRects()].map((rect) => Math.round(rect.top)));
    const box = text.getBoundingClientRect();
    const buttons = [...toast.querySelectorAll('button')].map((button) => {
      const own = button.getBoundingClientRect();
      const across = own.left < box.right - 0.5 && own.right > box.left + 0.5;
      const down = own.top < box.bottom - 0.5 && own.bottom > box.top + 0.5;
      return {
        name: button.textContent,
        height: Math.round(own.height),
        overText: across && down,
        beside: down,
      };
    });
    const own = toast.getBoundingClientRect();
    // The button rows' bottom, against the toast's own box (they may not hang below it).
    const below = Math.max(
      0,
      ...[...toast.querySelectorAll('button')].map((button) =>
        Math.round(button.getBoundingClientRect().bottom - own.bottom),
      ),
    );
    const closeWidth = Math.round(
      (
        toast.querySelector('.toast-close:not(.toast-action)') as HTMLElement
      ).getBoundingClientRect().width,
    );
    return { lines: tops.size, buttons, below, closeWidth };
  });
}

// 65.4 "Action toast": under 30rem the buttons take a row of their own under the sentence, which
// would otherwise wrap over four lines beside them; a toast with 닫기 alone keeps it on its row.
test('at 320 an action toast puts its buttons under the sentence, a 닫기 toast keeps one row', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openFilled(page, context);

  await fill(page).click();
  await expect(takeBack(page)).toBeVisible();
  const action = await toastLayout(page);
  expect(action.lines, 'the sentence beside 되돌리기 and 닫기').toBeLessThanOrEqual(2);
  expect(action.buttons).toEqual([
    { name: '되돌리기', height: 44, overText: false, beside: false },
    { name: '닫기', height: 44, overText: false, beside: false },
  ]);
  expect(action.closeWidth, '닫기 is a 44px target').toBeGreaterThanOrEqual(44);
  expect(action.below, 'the button row inside the toast').toBe(0);

  await page.locator('.toast').getByRole('button', { name: '닫기' }).click();
  await expect(page.locator('.toast')).toHaveCount(0);
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
  );
  await fill(page).click();
  await expect(page.locator('.toast.is-error')).toBeVisible();
  const error = await toastLayout(page);
  expect(error.buttons).toEqual([{ name: '닫기', height: 44, overText: false, beside: true }]);
  expect(error.closeWidth, '닫기 is a 44px target').toBeGreaterThanOrEqual(44);
});
