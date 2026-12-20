import { expect, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';

// 내 학생's 표 view saves what is typed into it (direction.md 67.2). In WebKit too: it does not focus
// a pressed button, so a star picked there takes no focus that could leave the row.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const STUDENT = '학생10001';

test('a pressed star is saved with no other press, and a reload with edits waiting asks first', async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const panel = page.getByRole('region', { name: '필터 및 정렬' });
  await page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${STUDENT} ?, 미보유`) })
    .click();
  await page
    .getByRole('dialog', { name: STUDENT })
    .getByRole('button', { name: '취소', exact: true })
    .click();
  await panel.getByRole('button', { name: '자세히' }).click();
  const star = page
    .getByRole('main')
    .getByRole('radiogroup', { name: `${STUDENT} 성급` })
    .getByRole('radio', { name: '4성' });
  await star.click();
  // WebKit leaves the focus where it was, so no focus leaves the row after the press.
  if (browserName !== 'webkit') await panel.getByRole('textbox').focus();
  await expect(page.getByText('저장했습니다.').first()).toBeVisible();

  // Three digits are whole in the table's narrow cell, in its thicker error edge too.
  const level = page.getByRole('main').getByRole('textbox', { name: `${STUDENT} 레벨` });
  const hidden = () => level.evaluate((e) => e.scrollWidth - e.clientWidth);
  await level.fill('100');
  expect(await hidden()).toBeLessThanOrEqual(0);
  await panel.getByRole('textbox').focus();
  await expect(level).toHaveAttribute('aria-invalid', 'true');
  expect(await hidden()).toBeLessThanOrEqual(0);

  await level.fill('77');
  const asked = page.waitForEvent('dialog');
  const reload = page.reload().catch(() => null);
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  await question.accept();
  await reload;
  await page.goto('/me/students');
  await expect(star).toHaveAttribute('aria-checked', 'true');
});
