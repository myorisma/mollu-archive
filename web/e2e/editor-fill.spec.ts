import { expect, type Page, test } from '@playwright/test';
import { csrfToken, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, expectFits, openEditor, seriousViolations } from './editor';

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

const SAID = '1명을 채웠습니다. 2명은 내 학생에 없습니다.';

const fill = (page: Page) => page.getByRole('button', { name: '내 학생으로 채우기' });
const takeBack = (page: Page) => page.locator('.toast').getByRole('button', { name: '되돌리기' });
const cell = (page: Page, name: string) =>
  page.getByRole('group', { name: '학생 상세 스펙' }).getByRole('textbox', { name });
const level = (page: Page) => cell(page, '학생10001 레벨');

test('a party is filled from 내 학생 and taken back by keyboard, in one step each', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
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
      ],
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  await openEditor(page, publicId);

  await fill(page).focus();
  await page.keyboard.press('Enter');
  await expect(level(page)).toHaveValue('90');
  await expect(cell(page, '학생10001 서브 스킬')).toHaveValue('7');
  await expect(page.locator('.toast-live')).toHaveText(SAID);
  await expect(fill(page)).toBeFocused();

  for (const dark of [false, true]) {
    if (dark)
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await seriousViolations(page)).toEqual([]);
    for (const width of [320, 360, 390, 1280, 1440, 1920]) {
      await expectFits(page, width, 'the filled editor', { axe: false });
      await fill(page).evaluate((button) => button.scrollIntoView({ block: 'center' }));
      const place = await fill(page).evaluate((button) => {
        const lines = document.createRange();
        lines.selectNodeContents(button);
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

  // The toasts are the content's first stops: back from the content's first link.
  await page.getByRole('link', { name: /택틱 페이지로 가기/ }).focus();
  await page.keyboard.press('Shift+Tab');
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
