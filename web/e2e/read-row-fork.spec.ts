import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic } from './editor';
import { READ_EXAMPLE_ID, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// The read row in one tone (direction.md 5.10c "One tone for the row"; user 2026-12-28: "택틱
// 상세로 들어갔을 때 버튼 디자인 톤 맞추자") and the fork's confirm (5.10 "Confirm before
// duplicating"). The fork's failing answers are made up.

const FORK = /\/api\/v1\/tactics\/[^/]+\/fork$/;
const row = (page: Page) => page.locator('.read-actions-row');

/** Where the screenshots go when the run names a folder (RRF_SHOTS); none are taken without it. */
async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.RRF_SHOTS;
  if (!folder || test.info().project.name !== 'chromium') return;
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: join(folder, `${name}.png`) });
}

/** The tops of the row's shown items: one line has one top. */
const rowTops = (page: Page) =>
  row(page).evaluate((element) => [
    ...new Set(
      [...element.children]
        .map((child) => child.getBoundingClientRect())
        .filter((box) => box.width > 0)
        .map((box) => Math.round(box.top)),
    ),
  ]);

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

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the author's and a visitor's row on one line, ${theme}`, async ({
    page,
    context,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '작성자');
    const id = await createTactic(context, page);
    for (const [who, path] of [
      ['author', readPath(id)],
      ['visitor', readPath(READ_EXAMPLE_ID)],
    ] as const) {
      for (const width of [320, 360, 390, 512, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(row(page).getByRole('button', { name: '복제해서 쓰기' })).toBeVisible();
        expect(await rowTops(page), `${who} at ${width}`).toHaveLength(1);
        const popup = row(page).getByRole('button', { name: /^팝업 창으로 보기/ });
        await expect(popup).toBeVisible({ visible: width >= 512 });
        const icon = row(page).locator('.ig-sub .tool-icon').first();
        await expect(icon).toBeVisible({ visible: width >= 360 });
        if (who === 'author') {
          await expect(row(page).getByRole('link', { name: '편집' })).toHaveClass(/ig-sub/);
        } else {
          await expect(row(page).getByRole('button', { name: '신고' })).toHaveClass('text-action');
        }
        await shot(page, `row-${who}-${width}-${theme}`);
      }
    }
  });

  test(`asks before the fork, holds while it runs and shows a failure, ${theme}`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '작성자');
    const opener = () => row(page).getByRole('button', { name: '복제해서 쓰기' });
    const ask = page.getByRole('dialog', { name: '택틱을 복제할까요?' });
    const yes = ask.getByRole('button', { name: /^복제/ });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(readPath(READ_EXAMPLE_ID));
      await opener().click();
      await expect(ask.getByRole('button', { name: '취소' })).toBeFocused();
      await expect(yes).toHaveClass(/(^| )ig-ok( |$)/);
      await shot(page, `dialog-${width}-${theme}`);
      await ask.getByRole('button', { name: '취소' }).click();
      await expect(ask).toHaveCount(0);
      await expect(opener()).toBeFocused();
    }

    // Busy: the answer never comes. Esc twice and 취소 keep the window, the focus on the yes.
    await page.setViewportSize({ width: 1440, height: 900 });
    let sent = 0;
    await page.route(FORK, () => {
      sent += 1;
    });
    await opener().click();
    await yes.click();
    await yes.click({ force: true });
    await expect(yes).toHaveText('복제하는 중');
    await expect(yes).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(ask).toBeVisible();
    await expect(yes).toBeFocused();
    expect(sent).toBe(1);
    await shot(page, `dialog-busy-1440-${theme}`);

    // A failure: the line in the window, the yes on again.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.goto(readPath(READ_EXAMPLE_ID));
    await page.route(FORK, (route) => route.fulfill({ status: 500, body: '' }));
    await opener().click();
    await yes.click();
    await expect(ask.getByRole('alert')).toHaveText(
      '요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    await expect(yes).toHaveText('복제');
    await expect(yes).not.toHaveAttribute('aria-disabled');
    await shot(page, `dialog-failure-1440-${theme}`);
  });
}
