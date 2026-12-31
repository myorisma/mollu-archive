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

/**
 * Waits until no picture in view is still loading or broken (a lazy one out of view never loads, so
 * it is left out), then fails on any script error.
 */
async function noBrokenPictures(page: Page, errors: Error[]): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.images].filter((img) => {
            const box = img.getBoundingClientRect();
            const inView =
              box.width > 0 &&
              box.height > 0 &&
              box.bottom > 0 &&
              box.right > 0 &&
              box.top < innerHeight &&
              box.left < innerWidth;
            return inView && !(img.complete && img.naturalWidth > 0);
          }).length,
      ),
    )
    .toBe(0);
  expect(errors).toEqual([]);
}

// Home and 미래시 have no schedule in the test data, so no pictures; the others show faces and
// terrain and type icons.
for (const { path, heading, text, pictures } of [
  { path: '/', heading: '몰루 아카이브', text: '지금 진행 중', pictures: false },
  { path: '/tactics', heading: '택틱 목록', text: '택틱 조건', pictures: true },
  { path: readPath(READ_EXAMPLE_ID), heading: '시험 택틱', text: '학생10001', pictures: true },
  { path: '/students', heading: '학생부', text: '학생10001', pictures: true },
  { path: '/future', heading: '미래시', text: '아직 보여 줄 일정이 없습니다.', pictures: false },
]) {
  test(`${path} works with the asset host down`, async ({ page }) => {
    const blocked = await assetHostDown(page);
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
    if (pictures) await expect.poll(blocked).toBeGreaterThan(0);
    await noBrokenPictures(page, errors);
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
  const blocked = await assetHostDown(page);
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await openEditor(page, await createTactic(context, page));
  await expect(page.getByRole('main').getByText('학생10001').first()).toBeVisible();
  await expect.poll(blocked).toBeGreaterThan(0);
  await noBrokenPictures(page, errors);
  await resetAccounts();
});
