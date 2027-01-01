import { expect, type Page, test } from '@playwright/test';
import { expectFits, seriousViolations } from './editor';
import { STUDENTS, serve } from './ranking-data';
import { applyDarkTheme } from './theme-attribute';

// 통계 검색 (/stats, direction.md 88.14), in Chromium and WebKit: made-up Japan ranking data with
// names as long as the real ones. The party steps by width, 펼치기 and 접기, the fewest card, a
// 대결전's 방어 타입, 학생 사용률 side by side and alone, and the states.

/** The left edges of the first card's party boards, rounded: how many share a row. */
async function boardRows(page: Page) {
  return page
    .locator('.rank-item:not(.is-fewest)')
    .first()
    .locator('.rank-party')
    .evaluateAll((parties) =>
      parties.map((party) => {
        const label = party.querySelector('.rank-party-label')?.getBoundingClientRect();
        const board = party.querySelector('.rank-board')?.getBoundingClientRect();
        return {
          top: Math.round(party.getBoundingClientRect().top),
          labelLeft: label && board ? label.right <= board.left + 1 : false,
        };
      }),
    );
}

const perRow = (rows: { top: number }[]) => rows.filter((row) => row.top === rows[0]?.top).length;

test.describe('통계 검색', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`fits every width, ${theme}`, async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/stats');
      await expect(page.getByRole('heading', { level: 1, name: '통계 검색' })).toBeVisible();
      await expect(page.locator('.rank-item').first()).toContainText(
        '전용무기를 가장 적게 쓴 클리어',
      );
      for (const width of [320, 390, 640, 768, 1024, 1280, 1440, 1920]) {
        await expectFits(page, width, `compositions ${theme}`);
      }
    });
  }

  test('shows the parties per row by the card’s width', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    await expect(page.locator('.rank-item').nth(1)).toBeVisible();
    // 1440: three a row with labels at the left; the fourth party starts a new row.
    let rows = await boardRows(page);
    expect(perRow(rows)).toBe(3);
    expect(rows[3]?.top).toBeGreaterThan(rows[0]?.top ?? 0);
    expect(rows.every((row) => row.labelLeft)).toBe(true);
    // 1280: three a row, labels above.
    await page.setViewportSize({ width: 1280, height: 900 });
    rows = await boardRows(page);
    expect(perRow(rows)).toBe(3);
    expect(rows.some((row) => row.labelLeft)).toBe(false);
    // 390: one a line, label at the left.
    await page.setViewportSize({ width: 390, height: 800 });
    rows = await boardRows(page);
    expect(perRow(rows)).toBe(1);
    expect(rows.every((row) => row.labelLeft)).toBe(true);
    // 320: the small cards stay at 36px at least.
    await page.setViewportSize({ width: 320, height: 800 });
    const card = await page.locator('.rank-item:not(.is-fewest) .fcard').first().boundingBox();
    expect(card?.width ?? 0).toBeGreaterThanOrEqual(36);
  });

  test('opens and folds a composition, names every small card', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    const first = page.locator('.rank-item:not(.is-fewest)').first();
    await expect(first).toContainText('클리어 4,385개');
    await expect(first).toContainText('21.7%');
    await expect(first).toContainText('4파티');
    await expect(page.locator('.rank-search-base')).toHaveText(
      /일본 서버, TORMENT\s*토먼트\s*823~21,069위 클리어 기준/,
    );
    // The folded head is one text line.
    const head = await first.locator('.rank-item-head').boundingBox();
    expect(head?.height ?? 0).toBeLessThan(30);
    const open = first.getByRole('button', { name: '1번 편성 펼치기' });
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await open.click();
    const fold = first.getByRole('button', { name: '1번 편성 접기' });
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    // Each party's opened line stays under its own party.
    const parties = first.locator('.rank-party');
    for (let at = 0; at < 4; at++) {
      await expect(parties.nth(at).locator('.rank-opening-head')).toHaveText(
        '시작 스킬 순서 · 클리어의 86.7%',
      );
    }
    await expect(first.locator('.rank-assist-note')).toHaveText(
      '클리어의 68.4%가 하루카(드레스)를 조력자로 썼어요.',
    );
    await expect(first.locator('li[title="하루카(드레스), 조력자"]')).toHaveCount(1);
    await fold.click();
    await expect(first.locator('.rank-opening')).toHaveCount(0);
    // The fewest card's names carry the build.
    const fewest = page.locator('.rank-item.is-fewest');
    await expect(fewest).toContainText('6,738위, 39,937,440점');
    await expect(fewest.locator('li[title="쇼쿠호 미사키, 전용무기 2"]')).toHaveCount(1);
    await expect(fewest.locator('li[title="미사카 미코토, 조력자, 5성"]')).toHaveCount(1);
    await expect(fewest.locator('.fcard-stars')).toHaveCount(9);
    // About 20px wide on screen (88.14 "Names").
    const star = await fewest.locator('.fcard-stars').first().boundingBox();
    expect(star?.width ?? 0).toBeGreaterThanOrEqual(18);
    expect(star?.width ?? 0).toBeLessThanOrEqual(22);
  });

  test('opens the fewest clear’s opening order, with no share of clears', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    const fewest = page.locator('.rank-item.is-fewest');
    const open = fewest.getByRole('button', { name: '전용무기를 가장 적게 쓴 클리어 펼치기' });
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await open.click();
    await expect(
      fewest.getByRole('button', { name: '전용무기를 가장 적게 쓴 클리어 접기' }),
    ).toHaveAttribute('aria-expanded', 'true');
    // One clear: the head names no share.
    await expect(fewest.locator('.rank-opening-head')).toHaveText([
      '시작 스킬 순서',
      '시작 스킬 순서',
    ]);
    const first = fewest.locator('.rank-party').first().locator('.rank-skill-row li');
    await expect(first).toHaveCount(6);
    await expect(first.first()).toHaveAttribute('title', '쇼쿠호 미사키');
    for (const width of [390, 320]) await expectFits(page, width, 'the opened fewest card');
  });

  test('draws the fewest order row as a composition’s, at 390 and 320, and closes it on a new answer', async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/stats');
    await page.getByRole('button', { name: '전용무기를 가장 적게 쓴 클리어 펼치기' }).click();
    await page.getByRole('button', { name: '1번 편성 펼치기', exact: true }).click();
    // Each card's first party: six students in both.
    const row = (card: string) =>
      page
        .locator(`.rank-item${card}`)
        .first()
        .locator('.rank-party')
        .first()
        .locator('.rank-skill-row');
    const shape = (card: string) =>
      row(card).evaluate((ol) => {
        const cards = [...ol.children].map((li) => li.getBoundingClientRect());
        return {
          cards: cards.length,
          width: Math.round(cards[0].width * 10) / 10,
          lines: new Set(cards.map((box) => Math.round(box.top))).size,
        };
      });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const composition = await shape(':not(.is-fewest)');
      expect(composition.cards).toBe(6);
      expect(await shape('.is-fewest'), `the same order row at ${width}`).toEqual(composition);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    expect((await shape('.is-fewest')).lines, 'six on one line at 390').toBe(1);
    // Another 난이도 closes it again, as the composition cards.
    await page.getByRole('combobox', { name: '난이도' }).click();
    await page.getByRole('option', { name: 'LUNATIC' }).click();
    await expect(page.locator('.list-count')).toHaveText('클리어 822개');
    await expect(
      page.getByRole('button', { name: '전용무기를 가장 적게 쓴 클리어 펼치기' }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  test('shows no 펼치기 on a fewest clear stored without the order', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?boss=kaiten');
    const fewest = page.locator('.rank-item.is-fewest');
    await expect(fewest).toContainText('전용무기를 가장 적게 쓴 클리어');
    await expect(fewest.getByRole('button')).toHaveCount(0);
  });

  test('keeps one 방어 타입 pressed in a 대결전', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?boss=kaiten');
    const types = page.getByRole('radiogroup', { name: '방어 타입' });
    await expect(types.getByRole('radio', { name: '경장' })).toBeChecked();
    await expect(page.locator('.rank-search-base')).toHaveText(
      /일본 서버, 경장 TORMENT\s*토먼트\s*클리어 기준 \(편성 자료 226,636위까지\)/,
    );
    // The plate's label takes the press, as a pointer would.
    await types.locator('label', { hasText: '경장' }).click();
    await expect(types.getByRole('radio', { name: '경장' })).toBeChecked();
    await types.locator('label', { hasText: '중장' }).click();
    await expect(types.getByRole('radio', { name: '중장' })).toBeChecked();
    await expect(page.getByRole('combobox', { name: '난이도' })).toContainText('INSANE');
    await expect(page.locator('.rank-item.is-fewest')).toContainText(
      '6,738위 (합계), 중장 39,937,440점',
    );
  });

  test('opens one student beside the list from 64rem, alone under it', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?view=students');
    const rows = page.locator('.rank-usage-row');
    await expect(rows).toHaveCount(20);
    await expect(rows.first()).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.rank-season-row')).toHaveCount(2);
    await expect(page.locator('.rank-season-row').first()).toContainText('경장');
    await expect(page.locator('.rank-season-row').nth(1)).toContainText('97.3%');
    await page.getByRole('button', { name: '더 보기' }).click();
    await expect(rows).toHaveCount(STUDENTS.length);
    await rows.nth(2).click();
    await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('button', { name: '‹ 학생 사용률' })).toHaveCount(0);

    for (const width of [390, 320]) await expectFits(page, width, 'one student');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.reload();
    await expect(page.getByRole('button', { name: '‹ 학생 사용률' })).toHaveCount(0);
    await rows.nth(5).scrollIntoViewIfNeeded();
    const place = await page.evaluate(() => window.scrollY);
    await rows.nth(5).click();
    await expect(rows).toHaveCount(0);
    await expectFits(page, 390, 'one student alone');
    await page.getByRole('button', { name: '‹ 학생 사용률' }).click();
    await expect(rows.nth(5)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
  });

  test('shows the states', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?boss=hod');
    await expect(page.locator('.list-empty')).toContainText('아직 집계된 시즌이 없어요');
    await expect(page.locator('.list-count')).toHaveCount(0);

    await page.goto('/stats?include=19');
    await expect(page.locator('.list-empty')).toContainText('조건에 맞는 클리어가 없어요');
    await page.getByRole('button', { name: '조건 초기화' }).last().click();
    await expect(page).toHaveURL(/\/stats\?boss=binah&season=93$/);
    await expect(page.locator('.rank-item').first()).toBeVisible();
  });

  test('says when the statistics fail', async ({ page }) => {
    await serve(page, { failStats: true });
    await page.goto('/stats');
    await expect(page.getByRole('alert')).toHaveText('통계를 불러오지 못했어요.');
    await expect(page.getByRole('button', { name: '다시 불러오기' })).toBeVisible();
  });

  test('swaps to a new answer only when all of it is in', async ({ page }) => {
    await serve(page);
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    await page.route(
      '**/api/v1/ranking-stats/seasons/*/compositions?*difficulty=lunatic*',
      async (route) => {
        await held;
        await route.fallback();
      },
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    const first = page.locator('.rank-item:not(.is-fewest)').first();
    await expect(first).toContainText('21.7%');
    await page.getByRole('combobox', { name: '난이도' }).click();
    await page.getByRole('option', { name: 'LUNATIC' }).click();
    // The usage of LUNATIC is in, its compositions are not: the old answer stays whole, busy.
    await expect(page.locator('.rank-results')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.list-count')).toHaveText('클리어 20,247개');
    await expect(first).toContainText('21.7%');
    await expect(page.locator('.rank-search-base')).toContainText('823~21,069위');
    release();
    await expect(page.locator('.list-count')).toHaveText('클리어 822개');
    await expect(page.locator('.rank-results')).not.toHaveAttribute('aria-busy', 'true');
    await expect(first).toContainText('533.5%');
  });

  test('writes the boss and season it shows into the address', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    await page.getByRole('link', { name: '2 페이지', exact: true }).click();
    await expect(page).toHaveURL(/boss=binah&season=93.*page=2/);
    await page.goto('/stats?season=93');
    await page.locator('label', { hasText: '학생 사용률' }).click();
    await expect(page).toHaveURL(/boss=binah&season=93.*view=students/);
  });

  test('goes to the last page past it, and says the page after a pager link', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?page=999');
    await expect(page).toHaveURL(/page=222/);
    await expect(page.locator('.rank-item').first()).toContainText('4421');
    const pager = page.getByRole('navigation', { name: '페이지 이동' });
    await expect(pager.locator('.pager-num')).toHaveText(['1', '…', '220', '221', '222']);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await pager.getByRole('link', { name: '220 페이지' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '통계 검색' })).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page).toHaveTitle('통계 검색 220페이지 · 몰루 아카이브');
    await expect(page.getByText('222페이지 가운데 220페이지입니다.')).toBeAttached();
  });

  test('keeps the pager one line of 44px boxes at every width', async ({ page }) => {
    await serve(page);
    await page.goto('/stats?page=100');
    const pager = page.getByRole('navigation', { name: '페이지 이동' });
    await expect(pager).toBeVisible();
    for (const width of [320, 390, 640, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const boxes = await pager.locator('li').evaluateAll((items) =>
        items
          .map((item) => item.getBoundingClientRect())
          .filter((box) => box.width > 0)
          .map((box) => ({ top: Math.round(box.top), height: Math.round(box.height) })),
      );
      expect(new Set(boxes.map((box) => box.top)).size, `one line at ${width}`).toBe(1);
      // The last box (다음) ends inside the page: nowrap alone would let it run past.
      const last = await pager.locator('li').last().boundingBox();
      expect((last?.x ?? 0) + (last?.width ?? 0), `다음 inside at ${width}`).toBeLessThanOrEqual(
        width,
      );
      expect(
        boxes.every((box) => box.height >= 44),
        `44px at ${width}`,
      ).toBe(true);
      if (width < 640) {
        await expect(pager.locator('.pager-count')).toBeVisible();
        await expect(pager.locator('.pager-count')).toContainText('100 / 222');
        await expect(pager.getByText('222페이지 가운데 100페이지')).toBeAttached();
        await expect(pager.locator('.pager-num').first()).toBeHidden();
      } else {
        await expect(pager.locator('.pager-count')).toBeHidden();
        await expect(pager.locator('.pager-num')).toHaveText([
          '1',
          '…',
          '98',
          '99',
          '100',
          '101',
          '102',
          '…',
          '222',
        ]);
      }
    }
  });

  test('keeps an opened card inside itself at 320 and 360', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/stats');
    const first = page.locator('.rank-item:not(.is-fewest)').first();
    await first.getByRole('button', { name: '1번 편성 펼치기' }).click();
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expectFits(page, width, 'an opened card');
      const spill = await first.evaluate((card) => {
        const edge = card.getBoundingClientRect().right;
        return [...card.querySelectorAll('.rank-opening *')].some(
          (each) => each.getBoundingClientRect().right > edge + 0.5,
        );
      });
      expect(spill, `the opened rows stay in the card at ${width}`).toBe(false);
    }
  });

  test('fits a 대결전 at 320 and 390', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/stats?boss=kaiten');
    await expect(page.locator('.rank-item').nth(1)).toBeVisible();
    for (const width of [390, 320]) await expectFits(page, width, 'a 대결전');
  });

  test('draws each bar from one start, as long as its share', async ({ page }) => {
    await serve(page);
    await page.goto('/stats?view=students');
    const rows = page.locator('.rank-usage-row');
    await page.getByRole('button', { name: '더 보기' }).click();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const bars = await page.locator('.rank-usage-bar').evaluateAll((all) =>
        all.map((bar) => {
          const box = bar.getBoundingClientRect();
          return { left: Math.round(box.left), width: box.width };
        }),
      );
      expect(bars).toHaveLength(await rows.count());
      // 100.0% before 96.5%, and the four of one share alike, a long name or short.
      expect(bars[0].width, `100% is longest at ${width}`).toBeGreaterThan(bars[1].width);
      expect(new Set(bars.map((bar) => bar.left)).size, `one start at ${width}`).toBe(1);
      const same = bars.slice(-4).map((bar) => Math.round(bar.width));
      expect(new Set(same).size, `one share, one length at ${width}`).toBe(1);
    }
  });

  test('keeps the focus when the list gives way to a student and back, under 64rem', async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/stats?view=students');
    const rows = page.locator('.rank-usage-row');
    await rows.nth(5).click();
    const back = page.getByRole('button', { name: '‹ 학생 사용률' });
    await expect(back).toBeFocused();
    await back.click();
    await expect(rows.nth(5)).toBeFocused();
    // The browser's back from one student returns to the list, still in 학생 사용률.
    await rows.nth(3).click();
    await expect(back).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/view=students/);
    await expect(rows).toHaveCount(20);
    await expect(back).toHaveCount(0);
  });

  test('keeps a long 대결전 name clear of the shares at 320', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/stats?view=students');
    await page.locator('.rank-usage-row').first().click();
    const row = page.locator('.rank-season-row').first();
    await expect(row).toContainText('일본 대결전 시즌 40');
    const name = await row.locator('.rank-season-name').boundingBox();
    const shares = await row.locator('.rank-season-shares').boundingBox();
    const apart =
      (name?.x ?? 0) + (name?.width ?? 0) <= (shares?.x ?? 0) + 0.5 ||
      (name?.y ?? 0) + (name?.height ?? 0) <= (shares?.y ?? 0) + 0.5;
    expect(apart, 'the name and the shares do not overlap').toBe(true);
    expect(name?.height ?? 0, 'the name keeps one line').toBeLessThan(28);
    await expectFits(page, 320, 'one student at 320');
  });

  for (const [clears, share] of [
    [9_000, '100.0%'],
    [135, '1.5%'],
  ] as const) {
    test(`keeps a 대결전 row's date clear of a ${share} share at 320 to 360`, async ({ page }) => {
      await serve(page);
      await page.route('**/api/v1/ranking-stats/students/*', (route) =>
        route.fulfill({
          json: {
            studentId: 10,
            seasons: [
              {
                seasonId: 40,
                content: 'grand_assault',
                armorType: 'elastic',
                difficulty: 'torment',
                clears,
                ownClears: clears,
                assistClears: 0,
                teamClears: 9_000,
              },
            ],
          },
        }),
      );
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto('/stats?view=students');
      await page.locator('.rank-usage-row').first().click();
      const row = page.locator('.rank-season-row').first();
      await expect(row.locator('.rank-season-share')).toContainText(share);
      for (const width of [320, 340, 360]) {
        await page.setViewportSize({ width, height: 800 });
        // The text's own boxes: a grid item's box is its whole column.
        const apart = await row.evaluate((li) => {
          const boxes = (selector: string) => {
            const range = document.createRange();
            range.selectNodeContents(li.querySelector(selector) as Element);
            return [...range.getClientRects()];
          };
          const shares = boxes('.rank-season-shares');
          return boxes('.rank-season-date').every((a) =>
            shares.every(
              (b) =>
                a.right <= b.left + 0.5 ||
                b.right <= a.left + 0.5 ||
                a.bottom <= b.top + 0.5 ||
                b.bottom <= a.top + 0.5,
            ),
          );
        });
        expect(apart, `the date and the share do not overlap at ${width}`).toBe(true);
      }
    });
  }

  test('leaves the focus on a filter changed while a student is open, under 64rem', async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/stats?view=students');
    const rows = page.locator('.rank-usage-row');
    await rows.nth(5).scrollIntoViewIfNeeded();
    await rows.nth(5).click();
    await expect(page.getByRole('button', { name: '‹ 학생 사용률' })).toBeFocused();
    const difficulty = page.getByRole('combobox', { name: '난이도' });
    await difficulty.click();
    await page.getByRole('option', { name: 'LUNATIC' }).click();
    await expect(page).toHaveURL(/difficulty=lunatic/);
    await expect(page.locator('.list-count')).toHaveText('클리어 822개');
    await expect(difficulty).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(400);
  });

  test('keeps the open student on screen beside a long list from 64rem', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?view=students');
    const rows = page.locator('.rank-usage-row');
    await rows.nth(19).scrollIntoViewIfNeeded();
    const place = await page.evaluate(() => window.scrollY);
    expect(place).toBeGreaterThan(0);
    // By the keyboard: WebKit never focuses a button on a click, so a press with Enter.
    await rows.nth(19).focus();
    await page.keyboard.press('Enter');
    await expect(rows.nth(19)).toHaveAttribute('aria-current', 'true');
    await expect(rows.nth(19)).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(place);
    await expect(page.locator('.rank-student')).toBeInViewport();
  });

  test('lets a keyboard scroll a student panel taller than the screen', async ({ page }) => {
    await serve(page);
    // Twelve seasons of one student: taller than a 500px window.
    const seasons = Array.from({ length: 12 }, (_, at) => ({
      seasonId: 93,
      content: 'total_assault',
      armorType: null,
      difficulty: 'torment',
      clears: 900 - at,
      ownClears: 800,
      assistClears: 100 - at,
      teamClears: 1_000,
    })).map((season, at) => ({ ...season, seasonId: 500 + at }));
    await page.route('**/api/v1/ranking-stats/students/*', (route) =>
      route.fulfill({ json: { studentId: 10, seasons } }),
    );
    await page.setViewportSize({ width: 1440, height: 500 });
    await page.goto('/stats?view=students');
    const panel = page.locator('.rank-student');
    await expect(panel.locator('.rank-season-row')).toHaveCount(12);
    await expect(panel).toHaveAttribute('tabindex', '0');
    await expect(panel).toHaveAccessibleName(/사용률/);
    await panel.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => panel.evaluate((each) => each.scrollTop)).toBeGreaterThan(0);
    expect(await seriousViolations(page)).toEqual([]);
    // With room to spare it is no stop of its own.
    await page.setViewportSize({ width: 1440, height: 2000 });
    await expect(panel).not.toHaveAttribute('tabindex', '0');
  });

  test('takes the focus to the heading after 다시 불러오기 and 조건 초기화', async ({ page }) => {
    await serve(page, { failStats: true });
    await page.goto('/stats');
    await page.getByRole('button', { name: '다시 불러오기' }).click();
    const heading = page.getByRole('heading', { level: 1, name: '통계 검색' });
    await expect(heading).toBeFocused();
    await serve(page);
    await page.goto('/stats?include=19');
    await page.locator('.list-empty').getByRole('button', { name: '조건 초기화' }).click();
    await expect(heading).toBeFocused();
  });
});
