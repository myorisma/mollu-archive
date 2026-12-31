import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor } from './editor';
import { READ_EXAMPLE_ID, readPath } from './tactics';

// The asset CDN switched off (the cut-off): every picture request fails, and the main screens still
// work, with text and shapes in the pictures' place. Here the JAR serves the pictures under /images/,
// and the test makes each of those requests fail as an unreachable host would.

/** Makes every picture request fail; gives how many there were so far. */
async function assetHostDown(page: Page): Promise<() => number> {
  let blocked = 0;
  await page.route('**/images/**', (route) => {
    blocked += 1;
    return route.abort('connectionrefused');
  });
  return () => blocked;
}

/** Waits until no broken picture is left on screen, then fails on any script error. */
async function noBrokenPictures(page: Page, errors: Error[]): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.images].filter(
            (img) => img.complete && img.naturalWidth === 0 && img.getClientRects().length > 0,
          ).length,
      ),
    )
    .toBe(0);
  expect(errors).toEqual([]);
}

// The read screen and 학생 show 학생10001's face, so pictures were asked for there.
for (const { path, text, pictures } of [
  { path: '/', text: '지금 진행 중', pictures: false },
  { path: '/tactics', text: null, pictures: false },
  { path: readPath(READ_EXAMPLE_ID), text: '학생10001', pictures: true },
  { path: '/students', text: '학생10001', pictures: true },
  { path: '/future', text: null, pictures: false },
]) {
  test(`${path} works with the asset host down`, async ({ page }) => {
    const blocked = await assetHostDown(page);
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    if (text) await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
    await noBrokenPictures(page, errors);
    if (pictures) expect(blocked()).toBeGreaterThan(0);
  });
}

test('the editor works with the asset host down', async ({ page, context }) => {
  await resetAccounts();
  await setSignupOpen(true);
  try {
    await signUp(page, MEMBER_SUBJECT, '작성자');
  } finally {
    await setSignupOpen(false);
  }
  await assetHostDown(page);
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await openEditor(page, await createTactic(context, page));
  await noBrokenPictures(page, errors);
  await resetAccounts();
});
