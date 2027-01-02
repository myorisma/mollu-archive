import { expect, test } from '@playwright/test';
import { EXTRA_SEASONS, RANKINGS, serve } from './boss-stats-data';
import { expectFits, seriousViolations } from './editor';
import { SEASONS } from './ranking-data';
import { applyDarkTheme } from './theme-attribute';

// 보스 통계 (/stats, direction.md 88.17), in Chromium and WebKit, on made-up seasons served by the
// test: 요약 of a 총력전, of a 대결전 · 종합 and of one type, 순위별 with its tactic links and
// 순위로 가기, a season before the re-read, one without data, and the released links, at 320, 390,
// 1280 and 1920 with no sideways scroll.

const WIDTHS = [320, 390, 1280, 1920];

test.describe('보스 통계', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`shows a 총력전's 요약 at every width, ${theme}`, async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('/stats');
      await expect(page.getByRole('heading', { level: 1, name: '보스 통계' })).toBeVisible();
      await expect(page).toHaveTitle('보스 통계 · 몰루 아카이브');
      await expect(page.getByRole('tab', { name: '요약' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      // 요약 has neither 난이도 nor 상세 조건 (88.17 "Filters per tab").
      await expect(page.getByRole('combobox', { name: '난이도' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /상세 조건/ })).toHaveCount(0);
      const cells = page.locator('.stat-cell');
      await expect(cells).toHaveCount(4);
      await expect(cells.nth(0)).toContainText('LUNATIC');
      await expect(cells.nth(0)).toContainText('822명');
      await expect(cells.nth(1)).toContainText('플래티넘 컷 · 20,000위');
      await expect(cells.nth(1)).toContainText('39,366,880');
      await expect(cells.nth(2)).toContainText('20,247명');
      await expect(cells.nth(3)).toContainText('284,374개');
      // 88.13's graph moved here with its switch and zoom.
      const graphs = page.locator('.stat-graph');
      await expect(graphs).toHaveCount(1);
      await expect(graphs.locator('.rank-controls')).toBeVisible();
      await expect(page.locator('.stat-faces .portrait')).toHaveCount(6);
      await expect(page.locator('.stat-band')).toHaveCount(8);
      await expect(page.locator('.stat-band').first()).toContainText('100위');
      await expect(page.getByRole('heading', { name: '플래티넘 안 많이 쓴 편성' })).toBeVisible();
      await expect(page.locator('.stat-card:has(#stat-comps) .rank-item')).toHaveCount(3);
      await expect(page.locator('.stat-usage-rows > li')).toHaveCount(6);
      const past = page.locator('.stat-past tbody tr');
      await expect(past).toHaveCount(2);
      await expect(past.first()).toHaveClass(/is-current/);
      // The older season was ranked to 15,000: its cut names it.
      await expect(past.nth(1)).toContainText('(15,000위)');
      for (const width of WIDTHS) await expectFits(page, width, `총력전 요약 ${theme}`);
      expect(await seriousViolations(page)).toEqual([]);
    });
  }

  test('shows a 대결전 · 종합 with its type cuts, four graphs and three sets of six', async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.goto('/stats?boss=kaiten');
    const types = page.getByRole('radiogroup', { name: '방어 타입' });
    await expect(types.getByRole('radio', { name: '종합' })).toBeChecked();
    await expect(page.locator('.stat-card-head .rank-base').first()).toHaveText(
      '일본 서버 · 대결전 시즌 40',
    );
    await expect(page.locator('.stat-cut-score')).toHaveText('104,888,897');
    await expect(page.locator('.stat-type-cut')).toHaveText([
      /경장\s*35,123,456/,
      /중장\s*34,567,890/,
      /특수\s*36,012,345/,
    ]);
    const facts = page.locator('.stat-facts');
    await expect(facts).toContainText('기록 226,636개');
    await expect(facts).toContainText('경장 20,000명 이상 · 중장 12,000명');
    await expect(facts).toContainText('특수는 INSANE');
    await expect(facts).toContainText('대결전에는 LUNATIC');
    // One wide graph and three small ones; the small ones have no switch or zoom.
    await expect(page.locator('.stat-graph')).toHaveCount(4);
    await expect(page.locator('.stat-type-graph.is-small .rank-controls')).toHaveCount(3);
    for (const controls of await page.locator('.stat-type-graph.is-small .rank-controls').all())
      await expect(controls).toBeHidden();
    await expect(page.locator('.stat-type-graph.is-small').first()).toContainText(
      '그 타입을 한 기록 90,000개',
    );
    // Their cut label is the short one, and always there.
    await expect(page.locator('.stat-type-graph.is-small').first()).toContainText('컷 20,000위');
    await expect(page.locator('.stat-face-type')).toHaveCount(3);
    await expect(page.locator('.stat-face-type').first().locator('.portrait')).toHaveCount(6);
    // Side by side at 1920; one column at 390.
    const tops = async () =>
      page
        .locator('.stat-type-graph.is-small')
        .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().top)));
    expect(new Set(await tops()).size).toBe(1);
    await page.setViewportSize({ width: 390, height: 900 });
    expect(new Set(await tops()).size).toBe(3);
    // The type buttons share one row on a phone.
    const parts = await types
      .locator('.segment')
      .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().top)));
    expect(new Set(parts).size).toBe(1);
    await expect(page.locator('.stat-past thead th')).toHaveCount(5);
    for (const width of WIDTHS) await expectFits(page, width, '대결전 종합');
  });

  test('shows one type, and opens 많이 쓴 편성 on 플래티넘 안 of that type', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?boss=kaiten');
    await page
      .getByRole('radiogroup', { name: '방어 타입' })
      .locator('label', { hasText: '특수' })
      .click();
    await expect(page).toHaveURL(/armor=special/);
    await expect(page.locator('.stat-graph')).toHaveCount(1);
    await expect(page.locator('.stat-graph .rank-controls')).toBeVisible();
    await expect(page.locator('.stat-pair')).toHaveCount(2);
    await expect(page.locator('.stat-band')).toHaveCount(8);
    for (const width of WIDTHS) await expectFits(page, width, '대결전 one type');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: '많이 쓴 편성 모두 보기 ›' }).click();
    await expect(page).toHaveURL(/armor=special.*tab=comps/);
    await expect(page.getByRole('tab', { name: '많이 쓴 편성' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // No 종합 on the counted tabs; the type stays.
    const types = page.getByRole('radiogroup', { name: '방어 타입' });
    await expect(types.getByRole('radio', { name: '종합' })).toHaveCount(0);
    await expect(types.getByRole('radio', { name: '특수' })).toBeChecked();
    await expect(page.getByRole('combobox', { name: '난이도' })).toContainText('플래티넘 안');
    await expect(page.locator('.rank-search-base')).toHaveText(
      '특수 · 플래티넘 안 · 20,000위까지 · 19,500개 기준',
    );
    // From 종합, a counted tab presses the first type.
    await page.getByRole('tab', { name: '요약' }).click();
    await types.locator('label', { hasText: '종합' }).click();
    await page.getByRole('tab', { name: '학생 사용률' }).click();
    await expect(types.getByRole('radio', { name: '경장' })).toBeChecked();
  });

  test('counts 요약 inside platinum whatever difficulty another tab left', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?boss=kaiten&armor=light&difficulty=torment');
    await expect(page.getByRole('heading', { name: '플래티넘 안 많이 쓴 편성' })).toBeVisible();
    await page.getByRole('button', { name: '학생 사용률 모두 보기 ›' }).click();
    await expect(page).not.toHaveURL(/difficulty=/);
    await expect(page.getByRole('combobox', { name: '난이도' })).toContainText('플래티넘 안');
  });

  test('lists the records by rank, the first open with its tactic links', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?tab=rank');
    await expect(page).toHaveTitle('보스 통계 · 순위별 · 몰루 아카이브');
    // 순위별 shows 보스, 시즌 and the types only.
    await expect(page.getByRole('combobox', { name: '난이도' })).toHaveCount(0);
    await expect(page.locator('.stats-rank-bar .filter-note')).toHaveText(
      '1위부터 20,000위까지, 한 쪽에 50개.',
    );
    const rows = page.locator('.rank-item.is-clear');
    await expect(rows).toHaveCount(50);
    await expect(rows.first().locator('.rank-item-title')).toHaveText('1위 · 39,999,900점');
    await expect(rows.first()).toContainText('2파티');
    // A rank with no record is left out.
    await expect(page.locator('.rank-item-title', { hasText: /^7위/ })).toHaveCount(0);
    await expect(rows.first().locator('li[title="쇼쿠호 미사키, 조력자, 5성"]')).toHaveCount(1);
    await expect(
      rows.first().locator('li[title="스나오오카미 시로코(라이딩), 전용무기 2"]'),
    ).toHaveCount(1);
    const find = rows.first().getByRole('link', { name: '이 편성 택틱 찾기 ›' });
    await expect(find).toHaveAttribute(
      'href',
      '/tactics?boss=binah&include=10&include=11&include=12&include=13&include=20&include=21&include=14&include=22',
    );
    const write = rows.first().getByRole('link', { name: '이 편성으로 택틱 쓰기 ›' });
    await expect(write).toHaveAttribute(
      'href',
      '/tactics/new?boss=binah&content=total_assault&terrain=street&difficulty=lunatic',
    );
    await expect(rows.nth(1).locator('.rank-item-foot')).toHaveCount(0);
    for (const width of WIDTHS) await expectFits(page, width, '순위별');
    await page.setViewportSize({ width: 1280, height: 900 });
    // 순위로 가기: 120위 is on the third page.
    await page.getByLabel('순위로 가기').fill('120');
    await page.getByRole('button', { name: '이동' }).click();
    await expect(page).toHaveURL(/tab=rank&page=3/);
    await expect(rows.first().locator('.rank-item-title')).toHaveText(/^102위/);
  });

  test("names the type in a 대결전's 순위별 note", async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/stats?boss=kaiten&tab=rank');
    await expect(page.locator('.stats-rank-bar .filter-note')).toHaveText(
      '경장 · 1위부터 20,000위까지, 한 쪽에 50개. 순위는 총점 순위라 경장 점수가 순서대로 줄지 않을 수 있습니다.',
    );
    // The head names the total too, the score the list is ordered by.
    await expect(page.locator('.rank-item-title').first()).toHaveText(
      '1위 · 경장 39,999,900점 · 총점 104,999,700점',
    );
    // At 390 and 320 (88.17, 105): no sideways scroll; a wrapped line ends with its 「·」 and never
    // starts with one; 「n파티」 reads after the last score part, never beside an earlier line.
    for (const width of [390, 320]) {
      await expectFits(page, width, '대결전 순위별');
      const head = page.locator('.rank-item.is-clear').first();
      const parts = head.locator('.rank-item-title > span');
      const tops = await parts.evaluateAll((each) =>
        each.map((part) => Math.round(part.getBoundingClientRect().top)),
      );
      const texts = await parts.allTextContents();
      for (let at = 1; at < texts.length; at++) {
        expect(texts[at]?.trim().startsWith('·'), `${width}`).toBe(false);
        if ((tops[at] as number) > (tops[at - 1] as number))
          expect(texts[at - 1]?.trim().endsWith('·'), `${width}`).toBe(true);
      }
      const parties = await head
        .locator('.rank-item-meta')
        .evaluate((meta) => Math.round(meta.getBoundingClientRect().top));
      expect(parties, `${width}`).toBeGreaterThanOrEqual(tops.at(-1) as number);
      if (width === 320) expect(new Set(tops).size).toBeGreaterThan(1);
    }
  });

  test('says 자료 준비 중 for a season before the re-read', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?boss=kaiten&season=39');
    await expect(page.locator('.stat-type-cut')).toHaveText([
      /자료 준비 중/,
      /자료 준비 중/,
      /자료 준비 중/,
    ]);
    await expect(page.locator('.stat-cut-types')).toContainText('다음 자료 갱신 뒤에 보입니다.');
    await expect(page.locator('.stat-face-type').first()).toContainText('자료 준비 중');
    // The 종합 graph shows as now; the type graphs wait.
    await expect(page.locator('.stat-graph')).toHaveCount(1);
    await expect(page.locator('.stat-type-graph.is-small').first()).toContainText('자료 준비 중');
    // One type: the bands are not read yet either, and the cards count the most clears.
    await page
      .getByRole('radiogroup', { name: '방어 타입' })
      .locator('label', { hasText: '경장' })
      .click();
    await expect(page.locator('.stat-band-none').first()).toHaveText('자료 준비 중');
    await expect(page.getByRole('heading', { name: '많이 쓴 편성', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: '많이 쓴 편성' }).click();
    const difficulty = page.getByRole('combobox', { name: '난이도' });
    await expect(difficulty).toContainText('TORMENT');
    await difficulty.click();
    await expect(page.getByRole('option', { name: '플래티넘 안' })).toHaveCount(0);
    for (const width of WIDTHS) await expectFits(page, width, 'before the re-read');
  });

  test('keeps each number of the 시즌 요약 on one line at 320', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/stats');
    const scores = page.locator('.stat-cells .stat-score');
    await expect(scores).toHaveCount(4);
    await expect(scores.nth(1)).toHaveText('39,366,880');
    // One line: the box is less than two font sizes tall.
    const oneLine = await scores.evaluateAll((all) =>
      all.map(
        (each) =>
          each.getBoundingClientRect().height <
          Number.parseFloat(getComputedStyle(each).fontSize) * 1.9,
      ),
    );
    expect(oneLine).toEqual([true, true, true, true]);
  });

  test('shows the chosen tab at 320', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/stats?tab=usage');
    const tab = page.getByRole('tab', { name: '학생 사용률' });
    await expect(tab).toBeVisible();
    // Whole inside the tab row, which scrolls by itself.
    await expect
      .poll(() =>
        tab.evaluate((each) => {
          const box = each.getBoundingClientRect();
          const row = (each.parentElement as HTMLElement).getBoundingClientRect();
          return box.left >= row.left - 1 && box.right <= row.right + 1;
        }),
      )
      .toBe(true);
  });

  test('says 자료 준비 중 on 순위별 before the re-read, with no note and no 순위로 가기', async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/stats?boss=kaiten&season=39&tab=rank');
    const empty = page.locator('.list-empty');
    await expect(empty.locator('.list-empty-title')).toHaveText('자료 준비 중');
    await expect(empty.locator('.list-empty-hint')).toHaveText('다음 자료 갱신 뒤에 보입니다.');
    await expect(page.locator('.stats-rank-bar')).toHaveCount(0);
    await expect(page.getByLabel('순위로 가기')).toHaveCount(0);
  });

  test('says 자료 없음 with its reason for a season whose teams were left out', async ({
    page,
  }) => {
    await serve(page);
    // A broken file keeps teamRuns; every teamClears is 0 (88.17).
    const left = RANKINGS.map((each) =>
      each.seasonId === 39
        ? {
            ...each,
            teamsCompleteToRank: 0,
            difficulties: (each.difficulties as object[]).map((group) => ({
              ...group,
              teamClears: 0,
            })),
          }
        : each,
    );
    await page.route('**/api/v1/ranking-stats/seasons', (route) =>
      route.fulfill({ json: { seasons: left } }),
    );
    const reason = '이 시즌에는 쓸 수 있는 편성이 없습니다.';
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?boss=kaiten&season=39&armor=light');
    for (const name of ['많이 쓴 편성', '학생 사용률'])
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.locator('.stat-pair .list-empty-title')).toHaveText([
      '자료 없음',
      '자료 없음',
    ]);
    await expect(page.locator('.stat-pair .list-empty-hint')).toHaveText([reason, reason]);
    const faces = page.locator('section[aria-labelledby="stat-faces"]');
    await expect(faces).toContainText('자료 없음');
    await expect(page.locator('.stat-band-none').first()).toHaveText('자료 없음');
    for (const card of [faces, page.locator('section[aria-labelledby="stat-bands"]')])
      await expect(card).not.toContainText('다음 자료 갱신');
    for (const name of ['순위별', '많이 쓴 편성', '학생 사용률']) {
      await page.getByRole('tab', { name }).click();
      const panel = page.getByRole('tabpanel');
      await expect(panel.locator('.list-empty-title')).toHaveText(['자료 없음']);
      await expect(panel.locator('.list-empty-hint')).toHaveText([reason]);
      await expect(panel.locator('.list-count')).toHaveCount(0);
      for (const width of [320, 390]) await expectFits(page, width, `left out ${name}`);
      await page.setViewportSize({ width: 1280, height: 900 });
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`puts the 대표 학생 six in one row where they fit, else 3 + 3, ${theme}`, async ({
      page,
    }) => {
      test.slow();
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      // One entry a block: its width, its rows' sizes, whether every line of a face is on the
      // picture's centre line, and whether a one row's columns are evenly spaced.
      const measure = () =>
        page.locator('.stat-faces').evaluateAll((blocks) =>
          blocks.map((block) => {
            const six = [...block.querySelectorAll('.portrait')];
            const tops = six.map((each) => Math.round(each.getBoundingClientRect().top));
            const middle = (box: DOMRect) => box.left + box.width / 2;
            const middles = six.map((each) => {
              const picture = each.querySelector('.portrait-pic') ?? each;
              return middle(picture.getBoundingClientRect());
            });
            // Each line as drawn: its text together (「조력 」 and its share are two text nodes),
            // and a cut name (…) as its own box.
            const off = six.flatMap((each, at) =>
              [
                ...each.querySelectorAll(
                  '.portrait-base, .portrait-costume, .stat-face-share, .stat-face-assist',
                ),
              ].flatMap((line) => {
                const range = document.createRange();
                range.selectNodeContents(line);
                const cut = line.scrollWidth > line.clientWidth && line.clientWidth > 0;
                const box = cut ? line.getBoundingClientRect() : range.getBoundingClientRect();
                const by = middle(box) - (middles[at] ?? 0);
                return Math.abs(by) > 1 ? [`${line.textContent}: ${by.toFixed(1)}`] : [];
              }),
            );
            const steps = middles.slice(1).map((each, at) => each - (middles[at] ?? 0));
            const types = block.closest('.stat-face-types');
            return {
              width: block.getBoundingClientRect().width,
              beside: !!types && getComputedStyle(types).gridTemplateColumns.split(' ').length > 1,
              rows: [...new Set(tops)].map((top) => tops.filter((each) => each === top).length),
              off,
              even: new Set(tops).size > 1 || Math.max(...steps) - Math.min(...steps) <= 1,
            };
          }),
        );
      const check = async (width: number, label: string) => {
        await page.setViewportSize({ width, height: 900 });
        // The blocks that are wrong, with their numbers, so a failure says which and why.
        await expect
          .poll(
            async () =>
              JSON.stringify(
                (await measure()).filter(
                  (block) =>
                    block.off.length > 0 ||
                    !block.even ||
                    block.rows.join() !== (block.width >= 500 ? '6' : '3,3'),
                ),
              ),
            { message: `${label} at ${width}` },
          )
          .toBe('[]');
        await expectFits(page, width, `대표 학생 ${label} ${theme}`);
      };
      for (const address of ['/stats', '/stats?boss=kaiten', '/stats?boss=kaiten&armor=light']) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(address);
        // Each block loads by itself.
        await expect(page.locator('.stat-faces .portrait')).toHaveCount(
          address === '/stats?boss=kaiten' ? 18 : 6,
        );
        for (const width of [320, 390, 1280, 1920]) {
          await check(width, address);
          const blocks = await measure();
          if (width < 400) for (const block of blocks) expect(block.rows).toEqual([3, 3]);
          else if (!blocks[0]?.beside) expect(blocks[0]?.rows).toEqual([6]);
          // Blocks side by side are equally wide, so they switch together.
          const beside = blocks.filter((block) => block.beside);
          expect(new Set(beside.map((block) => Math.round(block.width))).size).toBeLessThan(2);
          expect(new Set(beside.map((block) => block.rows.join())).size).toBeLessThan(2);
        }
        // 종합 at 1920: one row in all three blocks, with a scroll bar's room and without it.
        if (address === '/stats?boss=kaiten')
          for (const [gutter, overflow] of [
            ['stable', 'scroll'],
            ['auto', 'hidden'],
          ] as const) {
            await page.evaluate(
              ([gutter, overflow]) => {
                document.documentElement.style.scrollbarGutter = gutter;
                document.documentElement.style.overflowY = overflow;
              },
              [gutter, overflow] as const,
            );
            await check(1920, `${address} ${overflow}`);
            expect((await measure()).map((block) => block.rows)).toEqual([[6], [6], [6]]);
            await page.evaluate(() => document.documentElement.removeAttribute('style'));
          }
        // The narrowest one row, and just under it. The frame changes with the window, so the
        // window is sized in a few steps.
        for (const [wanted, rows] of [
          [502, [6]],
          [496, [3, 3]],
        ] as const) {
          let width = 900;
          for (let step = 0; step < 4; step++) {
            await page.setViewportSize({ width, height: 900 });
            width = Math.round(width + wanted - ((await measure())[0]?.width ?? wanted));
          }
          await check(width, address);
          expect((await measure())[0]?.rows).toEqual(rows);
        }
      }
    });
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`shows every type of the boss's past cuts, two to a row when narrow, ${theme}`, async ({
      page,
    }) => {
      test.slow();
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      // KAITEN's two seasons with one type of their own each: four type columns.
      const types: Record<number, string[]> = {
        40: ['light', 'heavy', 'special'],
        39: ['light', 'heavy', 'elastic'],
      };
      await page.route('**/api/v1/seasons', (route) => {
        const seasons = [...SEASONS, ...EXTRA_SEASONS].map((each) =>
          types[each.id]
            ? {
                ...each,
                armorTypes: types[each.id]?.map((armorType) => ({
                  armorType,
                  openDifficulty: 'torment',
                })),
              }
            : each,
        );
        return route.fulfill({ json: { seasons } });
      });
      const ranked = RANKINGS.map((each) =>
        types[each.seasonId]
          ? {
              ...each,
              platinumRank: each.seasonId === 39 ? 15_000 : 20_000,
              cut: 104_888_897,
              armorCuts: types[each.seasonId]?.map((armorType) => ({
                armorType,
                cut: 35_123_456,
                runs: 90_000,
              })),
            }
          : each,
      );
      await page.route('**/api/v1/ranking-stats/seasons', (route) =>
        route.fulfill({ json: { seasons: ranked } }),
      );
      await page.setViewportSize({ width: 1280, height: 900 });
      const card = page.locator('section[aria-labelledby="stat-past"]');
      for (const season of [40, 39]) {
        await page.goto(`/stats?boss=kaiten&season=${season}`);
        await expect(card.locator('thead th')).toHaveText([
          '시즌',
          /총합/,
          '경장',
          '중장',
          '특수',
          '탄력',
        ]);
      }
      const content = () =>
        card.evaluate((each) => each.querySelector('table')?.getBoundingClientRect().width ?? 0);
      // The table's width is the card's content: the viewport that gives it [wanted] px.
      const sized = async (wanted: number) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        const width = Math.round(1280 - ((await content()) - wanted));
        await page.setViewportSize({ width, height: 900 });
        return width;
      };
      const layout = () =>
        card.locator('tbody tr').evaluateAll((rows) =>
          rows.map((row) => {
            const cells = [...row.children].map((each) => each.getBoundingClientRect());
            const overlaps = cells.some((a, i) =>
              cells.some(
                (b, j) =>
                  i < j &&
                  a.left < b.right - 0.5 &&
                  b.left < a.right - 0.5 &&
                  a.top < b.bottom - 0.5 &&
                  b.top < a.bottom - 0.5,
              ),
            );
            return {
              overlaps,
              spills: [...row.children].some((each) => each.scrollWidth > each.clientWidth + 1),
              lines: new Set(cells.map((each) => Math.round(each.top))).size,
            };
          }),
        );
      for (const [width, lines] of [
        [320, 6],
        [390, 4],
        [await sized(894), 4],
      ] as const) {
        await page.setViewportSize({ width, height: 900 });
        for (const row of await layout())
          expect(row, `${width}`).toEqual({ overlaps: false, spills: false, lines });
        await expectFits(page, width, `past cuts of four types ${theme}`);
      }
      // From 56rem one line a season, inside the card.
      const wide = await sized(897);
      for (const row of await layout()) expect(row.overlaps || row.lines !== 1).toBe(false);
      const over = await card.evaluate((each) => {
        const table = each.querySelector('table')?.getBoundingClientRect();
        return (table?.right ?? 0) - each.getBoundingClientRect().right;
      });
      expect(over, `${wide}`).toBeLessThanOrEqual(0);
    });
  }

  test('waits with 불러오는 중 for another type, not the last type’s rows', async ({ page }) => {
    await serve(page);
    await page.route(
      '**/api/v1/ranking-stats/seasons/*/clears?*armorType=heavy*',
      async (route) => {
        await new Promise((done) => setTimeout(done, 1_500));
        await route.fallback();
      },
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?boss=kaiten&tab=rank');
    const titles = page.locator('.rank-item-title');
    await expect(titles.first()).toHaveText(/경장/);
    await page
      .getByRole('radiogroup', { name: '방어 타입' })
      .locator('label', { hasText: '중장' })
      .click();
    await expect(page.locator('.rank-loading')).toBeVisible();
    await expect(titles).toHaveCount(0);
    await expect(titles.first()).toHaveText(/중장/);
  });

  test('keeps a failed card up, 불러오는 중, then gives the focus to its heading', async ({
    page,
  }) => {
    await serve(page);
    let fail = true;
    await page.route(/\/api\/v1\/ranking-stats\/seasons\/\d+$/, async (route) => {
      if (!fail) return route.fallback();
      fail = false;
      return route.fulfill({
        status: 500,
        contentType: 'application/problem+json',
        json: { status: 500 },
      });
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats');
    const graphs = page.locator('section[aria-labelledby="stat-graphs"]');
    await expect(graphs.getByRole('alert')).toHaveText('통계를 불러오지 못했어요.');
    await graphs.getByRole('button', { name: '다시 불러오기' }).click();
    await expect(graphs.locator('.stat-graph')).toBeVisible();
    await expect(page.locator('#stat-graphs')).toBeFocused();
  });

  test('drops a jump still on its way when another tab opens', async ({ page }) => {
    await serve(page);
    await page.route('**/api/v1/ranking-stats/seasons/*/clears?*rank=*', async (route) => {
      await new Promise((done) => setTimeout(done, 800));
      await route.fallback();
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?tab=rank');
    await page.getByLabel('순위로 가기').fill('120');
    await page.getByRole('button', { name: '이동' }).click();
    await page.getByRole('tab', { name: '요약' }).click();
    await page.waitForTimeout(1_200);
    await expect(page).not.toHaveURL(/tab=rank/);
    await expect(page.getByRole('tab', { name: '요약' })).toHaveAttribute('aria-selected', 'true');
  });

  test('says 자료 없음 for a band a season cannot reach', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/stats?season=92');
    await expect(page.locator('.stat-band').last()).toContainText('자료 없음');
    await expect(page.locator('.stat-cell').nth(1)).toContainText('15,000위');
    // Band labels stay on one line at 390.
    const heights = await page
      .locator('.stat-band-label')
      .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().height));
    expect(Math.max(...heights)).toBeLessThan(24);
  });

  test('keeps the filters and tabs over a season without data', async ({ page }) => {
    await serve(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/stats?boss=hod');
      await expect(page.locator('.list-empty')).toHaveText('이 시즌은 순위 자료가 없습니다.');
      await expect(page.getByRole('tablist', { name: '보스 통계 탭' })).toBeVisible();
      await expectFits(page, width, 'no data');
    }
  });

  test('opens the released links on their tabs', async ({ page }) => {
    await serve(page);
    await page.goto('/stats?view=students');
    await expect(page.getByRole('tab', { name: '학생 사용률' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.goto('/stats?view=compositions&page=3');
    await expect(page.getByRole('tab', { name: '요약' })).toHaveAttribute('aria-selected', 'true');
    await expect(page).not.toHaveTitle(/페이지/);
  });

  test('opens a season from the past cuts', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/stats');
    await page.locator('.stat-past tbody tr').nth(1).getByRole('button').click();
    await expect(page).toHaveURL(/season=92/);
    await expect(page.locator('.stat-past tbody tr').nth(1)).toHaveClass(/is-current/);
    // On a phone each season is a card of label:value pairs.
    await expect(page.locator('.stat-past thead')).not.toBeInViewport();
  });
});
