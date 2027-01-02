import { expect, test } from '@playwright/test';
import { resetAccounts, setSignupOpen, signUp, withDatabase } from './accounts';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';

// 설정's 조력자 찾기 numbers (assist board plan 14 R2): the admin changes them on /admin/settings,
// they stay after a reload, a number outside 1 to 100 is not sent, and sign-up stays as it was.

async function putDefaults() {
  await withDatabase((db) =>
    db.query(
      'update app_settings set assist_lend_max = 10, assist_seek_max = 5, assist_report_threshold = 5',
    ),
  );
}

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await putDefaults();
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await putDefaults();
});

test('the admin saves the 조력자 찾기 numbers, and sign-up keeps its switch', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await setSignupOpen(false);
  await page.goto('/admin/settings');
  const section = page.getByRole('region', { name: '조력자 찾기' });
  const lend = section.getByRole('textbox', { name: '빌려줘요 글 수' });
  const seek = section.getByRole('textbox', { name: '구해요 글 수' });
  const threshold = section.getByRole('textbox', { name: '자동 숨김 신고 수' });
  await expect(lend).toHaveValue('10');
  await expect(seek).toHaveValue('5');
  await expect(threshold).toHaveValue('5');

  // Out of range: nothing is sent, the field says why and takes the focus.
  let puts = 0;
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().endsWith('/api/v1/admin/settings')) puts += 1;
  });
  await seek.fill('101');
  await section.getByRole('button', { name: '저장', exact: true }).click();
  await expect(seek).toHaveAttribute('aria-invalid', 'true');
  await expect(seek).toBeFocused();
  await expect(section.getByText('1부터 100까지의 정수만 넣을 수 있습니다.')).toBeVisible();
  expect(puts).toBe(0);

  await lend.fill('12');
  await seek.fill('6');
  await threshold.fill('3');
  await section.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.toast-text')).toHaveText('조력자 찾기 설정을 저장했습니다.');
  expect(puts).toBe(1);

  await page.reload();
  await expect(lend).toHaveValue('12');
  await expect(seek).toHaveValue('6');
  await expect(threshold).toHaveValue('3');
  await expect(page.getByRole('switch', { name: '새 회원가입 받기' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
});
