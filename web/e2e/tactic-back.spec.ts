import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { listItem, listPage } from '../src/testing/listFixtures';
import { detailStudent } from '../src/testing/studentDetail';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor } from './editor';
import { READ_EXAMPLE_ID, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// The read screen's 「‹ 택틱 목록」 and the editor without the site footer (user 2026-12-28:
// "택틱 상세에서 택틱 목록으로 돌아가는 버튼이 없다.", "택틱 편집 작성 창에서는 푸터 없애자 불편하네";
// direction.md 5.10c "Back link", 5.8). The list's answers are made up; the card that is pressed
// opens the seeded example.

const main = (page: Page) => page.getByRole('main');
const back = (page: Page) => main(page).getByRole('link', { name: '택틱 목록', exact: true });

/** Where the screenshots go when the run names a folder (TB_SHOTS); none are taken without it. */
async function shot(page: Page, name: string, fullPage = false): Promise<void> {
  const folder = process.env.TB_SHOTS;
  if (!folder || test.info().project.name !== 'chromium') return;
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: join(folder, `${name}.png`), fullPage });
}

/** Ten cards on one page of the list, the last one the seeded example. */
async function serveList(page: Page): Promise<void> {
  const items = Array.from({ length: 10 }, (_, at) =>
    listItem({
      publicId: at === 9 ? READ_EXAMPLE_ID : `made-up-${at}`,
      title: at === 9 ? '열째 택틱' : `택틱 ${at + 1}`,
    }),
  );
  await page.route(/\/api\/v1\/tactics\?/, (route) =>
    route.fulfill({ json: listPage(items, 1, items.length) }),
  );
}

test('「‹ 택틱 목록」 opens the list it came from, with its conditions and scroll place', async ({
  page,
}) => {
  await serveList(page);
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/tactics?sort=likes');
  const card = main(page).getByRole('link', { name: /열째 택틱/ });
  await card.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(0);
  await card.click();
  await expect(page).toHaveURL(readPath(READ_EXAMPLE_ID));
  // Reached by a link inside the app, the focus goes to the h1, and the link is in sight above it.
  await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
  await expect(back(page)).toBeInViewport();

  await back(page).click();
  await expect(page).toHaveURL('/tactics?sort=likes');
  await expect(page.getByRole('radio', { name: '좋아요순' })).toBeChecked();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
});

// Review 2026-12-28 (F3): an open fold above the cards came back closed, so the kept scroll place
// was too far down. Each entry keeps its folds with its scroll place.
for (const [width, way] of [
  [390, 'link'],
  [390, 'back'],
  [1440, 'link'],
] as const) {
  test(`back to the list with its fold open at ${width}, by ${way}`, async ({ page }) => {
    await serveList(page);
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/tactics?sort=likes');
    let fold: ReturnType<Page['locator']>;
    if (width === 390) {
      // 조건 선택 open, a condition picked inside it.
      fold = page.locator('details.filter-fold');
      await page.locator('summary.fold-summary').click();
      await page.getByRole('combobox', { name: '난이도' }).click();
      await page.getByRole('option', { name: /^HARDCORE/ }).click();
      await expect(page).toHaveURL('/tactics?difficulty=hardcore&sort=likes');
      await expect(fold).toHaveAttribute('open', '');
    } else {
      // 상세 조건 open with no detailed condition set.
      fold = page.getByRole('button', { name: /^상세 조건/ });
      await fold.click();
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
    }
    const card = main(page).getByRole('link', { name: /열째 택틱/ });
    await card.scrollIntoViewIfNeeded();
    const place = await page.evaluate(() => window.scrollY);
    expect(place).toBeGreaterThan(0);
    await card.click();
    await expect(page).toHaveURL(readPath(READ_EXAMPLE_ID));
    if (way === 'link') await back(page).click();
    else await page.goBack();
    if (width === 390) await expect(fold).toHaveAttribute('open', '');
    else await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
  });
}

// Page 2 with a condition comes back the same; 내 택틱's cards hand the read screen no entry.
test('「‹ 택틱 목록」 keeps page 2 and its condition', async ({ page }) => {
  const items = Array.from({ length: 10 }, (_, at) =>
    listItem({
      publicId: at === 0 ? READ_EXAMPLE_ID : `made-up-${at}`,
      title: `둘째 쪽 ${at + 1}`,
    }),
  );
  await page.route(/\/api\/v1\/tactics\?/, (route) =>
    route.fulfill({ json: listPage(items, 2, 20) }),
  );
  await page.goto('/tactics?difficulty=hardcore&page=2');
  await expect(main(page).getByRole('link', { name: /둘째 쪽 1\b/ })).toBeVisible();
  const list = new URL(page.url());
  expect(list.searchParams.get('page')).toBe('2');
  expect(list.searchParams.get('difficulty')).toBe('hardcore');
  await main(page)
    .getByRole('link', { name: /둘째 쪽 1\b/ })
    .click();
  await expect(back(page)).toHaveAttribute('href', `/tactics${list.search}`);
  await back(page).click();
  await expect(page).toHaveURL(list.href);
});

test('「‹ 택틱 목록」 on a read screen opened by its address goes to the plain list', async ({
  page,
}) => {
  await page.goto(readPath(READ_EXAMPLE_ID));
  await expect(back(page)).toHaveAttribute('href', '/tactics');
  await back(page).click();
  await expect(page).toHaveURL('/tactics');
  await expect(main(page).getByRole('heading', { level: 1, name: '택틱 목록' })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`the read screen keeps the footer and starts with the back link, ${theme} at ${width}`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(readPath(READ_EXAMPLE_ID));
      await expect(back(page)).toBeInViewport();
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await shot(page, `read-top-${width}-${theme}`);
    });
  }
}

// 5.10c, 68.17: "‹" and the words a gap apart, the link on one line at 320.
test('「‹ 택틱 목록」 and 「‹ 학생부」 keep a gap after ‹ and one line at 320', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const student = detailStudent(96_900, '스나오오카미 시로코(라이딩)', {
    collectionUrl: null,
    portraitUrl: null,
    imageUrl: null,
  });
  await page.route(`**/api/v1/students/${student.id}`, (route) => route.fulfill({ json: student }));
  for (const [path, name] of [
    [readPath(READ_EXAMPLE_ID), '택틱 목록'],
    [`/students/${student.id}`, '학생부'],
  ] as const) {
    await page.goto(path);
    // Measured once the page has its data: the student page draws a new link then (the loading
    // one goes), and a link already gone has no computed style ("" in WebKit).
    await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
    const link = main(page).getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    await expect
      .poll(() => link.evaluate((element) => getComputedStyle(element).columnGap), {
        message: path,
      })
      .toBe('4px');
    // One line: the 44px press box, no taller.
    expect((await link.boundingBox())?.height, path).toBeLessThanOrEqual(44.5);
  }
});

test.describe('the editor', () => {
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
    test(`draws no footer on the new and edit screens at 390 and 1440, ${theme}`, async ({
      page,
      context,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await signUp(page, MEMBER_SUBJECT, '작성자');
      const id = await createTactic(context, page);
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/tactics/new');
        await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.getByRole('contentinfo')).toHaveCount(0);
        await openEditor(page, id);
        await expect(page.getByRole('contentinfo')).toHaveCount(0);
        // The page's ground runs to the window's bottom: nothing is drawn under the main.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const end = await page.evaluate(() => ({
          main: Math.round(document.querySelector('main')?.getBoundingClientRect().bottom ?? 0),
          window: window.innerHeight,
        }));
        expect(end.main, `main's end at ${width}`).toBe(end.window);
        await shot(page, `editor-end-${width}-${theme}`);
      }
    });

    test(`ends the author's read screen with the word 삭제, ${theme} at 390 and 1440`, async ({
      page,
      context,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await signUp(page, MEMBER_SUBJECT, '작성자');
      const id = await createTactic(context, page);
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(readPath(id));
        const remove = main(page).getByRole('button', { name: '택틱 삭제' });
        await expect(remove).toHaveText('삭제');
        await remove.scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await shot(page, `read-end-${width}-${theme}`);
      }
    });
  }
});

// User 2026-12-28: "택틱 상세에서 누르면 등록된 그림 나오는 버튼 우리 디자인으로 바꿔" (direction.md
// 32.10): the card's 「그림」 is the white in-game plate, 28px at the 시점 row's place; it covers
// neither the 시점 words nor the memo, and the card is as tall as without it.
const LONG_TIME = '01:29.500';

/** The seeded example, its first card at [LONG_TIME] with a memo and a picture (stored or not). */
async function serveCard(page: Page, picture: boolean, stored = true): Promise<void> {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(`**/api/v1/tactics/${READ_EXAMPLE_ID}`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const first = json.tactic.document.parties[0].steps[0];
    first.timing = { type: 'timeRemaining', value: LONG_TIME };
    first.memo = '메모가 길게 이어지는 카드입니다. 그림 버튼이 덮지 않아야 합니다.';
    if (picture) {
      first.picture = { id: 'p_made_up' };
      json.pictures = {
        p_made_up: {
          url: '/assets/e2e-made-up/card.webp',
          thumbUrl: '/assets/e2e-made-up/card-thumb.webp',
          width: 1600,
          height: 900,
          stored,
        },
      };
    }
    await route.fulfill({ response, json });
  });
}

const firstCard = (page: Page) => page.locator('.tactic-card').first();

for (const theme of ['light', 'dark'] as const) {
  for (const width of [320, 390, 1440]) {
    test(`the card's 그림 covers no words and grows no card, ${theme} at ${width}`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 900 });
      await serveCard(page, false);
      await page.goto(readPath(READ_EXAMPLE_ID));
      await expect(firstCard(page).locator('.timing-value')).toHaveText(LONG_TIME);
      const without = (await firstCard(page).boundingBox())?.height;

      await serveCard(page, true);
      await page.reload();
      const button = firstCard(page).getByRole('button', { name: /^그림/ });
      await expect(button).toHaveClass(/ig-sub/);
      expect((await firstCard(page).boundingBox())?.height).toBe(without);
      const boxes = await firstCard(page).evaluate((card) => {
        const rect = (selector: string) => {
          const box = card.querySelector(selector)?.getBoundingClientRect();
          if (!box) throw new Error(`no ${selector}`);
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
        };
        const button = card.querySelector('.card-picture');
        if (!button) throw new Error('no button');
        const plate = button.getBoundingClientRect();
        const inset = Number.parseFloat(getComputedStyle(button, '::before').top);
        // The leaned plate reaches past its box by the skew at half its height.
        const lean = Math.tan((10 * Math.PI) / 180) * ((plate.height - 2 * inset) / 2);
        return {
          plate: {
            left: plate.left - lean,
            right: plate.right + lean,
            top: plate.top + inset,
            bottom: plate.bottom - inset,
          },
          // The padding box, which the button is placed in.
          card: { top: card.getBoundingClientRect().top + card.clientTop },
          words: rect('.timing-value'),
          memo: rect('.step-memo'),
        };
      });
      const meets = (a: typeof boxes.plate, b: typeof boxes.plate) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      expect(meets(boxes.plate, boxes.words), 'plate on the 시점 words').toBe(false);
      expect(meets(boxes.plate, boxes.memo), 'plate on the memo').toBe(false);
      expect(Math.round(boxes.plate.top - boxes.card.top), 'plate top').toBe(2);
      expect(Math.round(boxes.plate.bottom - boxes.plate.top), 'plate height').toBe(28);
      await button.scrollIntoViewIfNeeded();
      await shot(page, `card-picture-${width}-${theme}`);

      // A picture not stored yet is the muted line, not the button, where it was: 2px down, 28px.
      await serveCard(page, true, false);
      await page.reload();
      const pending = firstCard(page).locator('.card-picture.is-pending');
      await expect(pending).toHaveText('그림을 올리는 중');
      await expect(pending).not.toHaveClass(/ig-sub/);
      const line = await pending.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const card = element.closest('.tactic-card');
        const top = (card?.getBoundingClientRect().top ?? 0) + (card?.clientTop ?? 0);
        return { top: Math.round(box.top - top), height: Math.round(box.height) };
      });
      expect(line).toEqual({ top: 2, height: 28 });
    });
  }
}
