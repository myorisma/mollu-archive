import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { expectFits, expectNamesOneLine } from './editor';
import { BOSSES, SEASONS, SKILLS, serve } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// 시즌·보스 정보 in the browser (spec 7; direction.md 88.5): the list's groups, paging and filters
// in the address, the boss page's facts and boss skills, an unknown boss, and both pages at
// 320 to 1920 in both themes with no sideways scroll, no axe finding and no name wrapped. The
// bosses and seasons are made up and served by the test; the clock is 2026-12-18 (KST).

const main = (page: Page) => page.getByRole('main');
const group = (page: Page, name: string) => main(page).getByRole('region', { name });
const rows = (page: Page, name: string) => group(page, name).locator('.raid-row');

test('the list groups every season, pages 지난 시즌 by 20, and links each row', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids');
  await expect(main(page).getByRole('heading', { level: 1, name: '시즌 정보' })).toBeVisible();
  // Every beta page: the soft beta tag right after the h1.
  await expect(main(page).locator('h1 + *')).toHaveText('beta');
  // Only there: no card carries one (88.6).
  await expect(main(page).getByText('beta', { exact: true })).toHaveCount(1);
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
    '진행 중',
    '예정',
    '지난 시즌',
  ]);
  await expect(rows(page, '진행 중')).toHaveCount(1);
  await expect(rows(page, '예정')).toHaveCount(2);
  // 예정 soonest first; the forecast is dashed and says 예상.
  await expect(rows(page, '예정').nth(0)).toContainText('KAITEN FX Mk.0');
  await expect(rows(page, '예정').nth(1)).toHaveClass(/is-forecast/);
  await expect(rows(page, '예정').nth(1)).toContainText('예상');
  await expect(rows(page, '지난 시즌')).toHaveCount(20);
  // 「{shown} / {total}」 beside 더 보기, as the rows shown.
  await expect(group(page, '지난 시즌').locator('.raid-count')).toHaveText('20 / 24');
  await main(page).getByRole('button', { name: '더 보기' }).click();
  await expect(rows(page, '지난 시즌')).toHaveCount(24);
  await expect(main(page).getByRole('button', { name: '더 보기' })).toHaveCount(0);

  const now = rows(page, '진행 중').first();
  // 「이 보스 택틱 보기」, by boss only (88.6).
  await expect(now.getByRole('link', { name: '이 보스 택틱 보기' })).toHaveAttribute(
    'href',
    '/tactics?boss=drum',
  );
  await expect(main(page).getByRole('link', { name: '이 시즌 택틱 보기' })).toHaveCount(0);
  const grand = rows(page, '예정').first();
  // 대결전: one item per armor, its icon, the armor and the Bold difficulty.
  const open = grand.getByRole('list', { name: '방어 타입별 열린 난이도' }).getByRole('listitem');
  await expect(open).toHaveCount(3);
  await expect(open.first().locator('b')).toHaveText('TORMENT토먼트');
  // The shared armor icon is a masked span (direction.md 2.5), not an img or svg.
  await expect(open.first().locator('.type-icon')).toHaveCount(1);
  await expect(grand.getByRole('link', { name: '이 보스 택틱 보기' })).toHaveAttribute(
    'href',
    '/tactics?boss=kaiten',
  );
  await grand.getByRole('link', { name: '보스 정보' }).click();
  await expect(page).toHaveURL('/raids/kaiten');
  await expect(main(page).getByRole('heading', { level: 1, name: 'KAITEN FX Mk.0' })).toBeFocused();
});

test('the filters go to the address, come back on reload, and 초기화 clears both', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids');
  await main(page).getByRole('button', { name: '대결전' }).click();
  await expect(page).toHaveURL('/raids?content=grand_assault');
  await main(page).getByRole('combobox', { name: '보스' }).click();
  await page.getByRole('option', { name: /시로&쿠로/ }).click();
  await expect(page).toHaveURL('/raids?content=grand_assault&boss=shirokuro');
  await page.reload();
  await expect(main(page).getByRole('button', { name: '대결전' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(main(page).locator('.raid-row')).toHaveCount(
    SEASONS.filter((s) => s.bossKey === 'shirokuro' && s.content === 'grand_assault').length,
  );
  await expect(
    main(page).getByRole('link', { name: '보스 정보', exact: true }).first(),
  ).toHaveAttribute('href', '/raids/shirokuro');
  await main(page).getByRole('button', { name: '초기화' }).click();
  await expect(page).toHaveURL('/raids');
});

test('a boss page: facts, boss skills and its seasons; 보스 정보 is the current item', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/drum');
  await expect(page).toHaveTitle('드럼통 게 · 몰루 아카이브');
  // The h1 and its beta tag in a title row; the head card has neither (88.6).
  await expect(main(page).locator('.raid-title > h1 + *')).toHaveText('beta');
  await expect(main(page).getByText('beta', { exact: true })).toHaveCount(1);
  await expect(main(page).locator('.raid-head .future-card h1')).toHaveCount(0);
  // No 최고 난이도 (88.6); the head card keeps its one attack chip.
  await expect(main(page).locator('.raid-facts dt')).toHaveText([
    '콘텐츠',
    '방어 타입',
    '지형',
    '공격 타입',
  ]);
  await expect(main(page).locator('.raid-head .future-card')).toContainText('관통');
  // One tactic link, the page's: no per-season link (88.6).
  await expect(main(page).getByRole('link', { name: /택틱 보기/ })).toHaveCount(1);
  await expect(main(page).locator('.raid-skills h3')).toHaveText(SKILLS.map((each) => each.name));
  // The icon in its 48 × 44 column; a failed (404) or missing one leaves the column empty (88.12).
  const icons = main(page).locator('.raid-skills li .raid-skill-icon');
  await expect(icons.nth(0)).toHaveClass(/has-picture/);
  await expect(icons.nth(0)).toHaveCSS('background-image', /fake-ex.png/);
  await expect(icons.nth(1)).not.toHaveClass(/has-picture/);
  await expect(icons.nth(1)).toHaveCSS('background-image', 'none');
  await expect(icons.nth(2)).not.toHaveClass(/has-picture/);
  const box = await icons.nth(2).boundingBox();
  expect([box?.width, box?.height]).toEqual([48, 44]);
  await expect(main(page).getByRole('link', { name: '이 보스 택틱 보기' })).toHaveAttribute(
    'href',
    '/tactics?boss=drum',
  );
  // The sidebar's menu; the closed drawer holds the same menu.
  await expect(
    page.locator('.frame-side a[aria-current="page"]', { hasText: '보스 정보' }),
  ).toHaveCount(1);
  // The skill text is in 보스 스킬 only (88.6): nothing else on the page holds it.
  await expect(main(page).getByText(SKILLS[0]?.name ?? '')).toHaveCount(1);
  const outside = await main(page).evaluate((root) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const each of copy.querySelectorAll('.raid-skills')) each.remove();
    return copy.textContent ?? '';
  });
  for (const skill of SKILLS) {
    expect(outside, `no "${skill.name}" outside 보스 스킬`).not.toContain(skill.name);
    expect(outside, `no text of "${skill.name}" outside 보스 스킬`).not.toContain(
      skill.description.replace(/<[bdcs]:([^>]+)>/g, '$1'),
    );
  }

  await page.goto('/raids/kaiten');
  await expect(main(page).getByRole('heading', { name: '보스 스킬' })).toHaveCount(0);
  await page.goto('/raids/kaiten?tab=seasons');
  await expect(main(page).getByRole('group', { name: '콘텐츠' })).toBeVisible();

  // The beta tag beside the h1 only: no tag in any boss card (88.6; seen on this page).
  await page.goto('/raids/shirokuro?tab=seasons');
  await expect(main(page).locator('.raid-seasons li').first()).toBeVisible();
  await expect(main(page).locator('.future-card.is-boss .plate-tag')).toHaveCount(0);
  await expect(main(page).locator('.raid-title > h1 + .plate-tag')).toHaveText('beta');
  await expect(main(page).getByText('beta', { exact: true })).toHaveCount(1);
});

test('an unknown boss says so and stays at its address', async ({ page }) => {
  await serve(page);
  await page.goto('/raids/nope');
  await expect(
    main(page).getByRole('heading', { level: 1, name: '없는 보스입니다.' }),
  ).toBeVisible();
  await expect(page).toHaveURL('/raids/nope');
  await expect(page).toHaveTitle('없는 보스 · 몰루 아카이브');
});

for (const theme of ['light', 'dark'] as const)
  for (const path of [
    '/raids',
    '/bosses',
    '/raids/drum',
    '/raids/kaiten',
    '/raids/shirokuro',
    '/raids/yesod',
  ])
    test(`${path} fits from 320 to 1920 with no wrapped name, ${theme}`, async ({ page }) => {
      // The longest list at six widths; it ran past the default timeout under a loaded machine.
      if (path === '/raids' && theme === 'light') test.slow();
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await expect(main(page).locator('.raid-row, .raid-head, .boss-card').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 390, 1024, 1280, 1440, 1920]) {
        await expectFits(page, width, `${path} ${theme}`);
        await expectNamesOneLine(page, `${path} ${theme} ${width}`);
        const sideways = await page.evaluate(() => {
          window.scrollTo(9999, window.scrollY);
          const x = window.scrollX;
          window.scrollTo(0, window.scrollY);
          return x;
        });
        expect.soft(sideways, `${path} ${theme} ${width}: sideways scroll`).toBe(0);
      }
    });

for (const width of [1440, 1920]) {
  test(`a single 진행 중 row is the hero card at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids');
    const row = rows(page, '진행 중').first();
    const [box, card, actions] = await Promise.all([
      row.boundingBox(),
      row.locator('.future-card').boundingBox(),
      row.locator('.raid-actions').boundingBox(),
    ]);
    // At most 80rem; the card left (at most 40rem), the links right of it.
    expect(box?.width ?? 0).toBeLessThanOrEqual(80 * 16);
    expect(card?.width ?? 0).toBeLessThanOrEqual(40 * 16);
    expect(actions?.x ?? 0).toBeGreaterThan((card?.x ?? 0) + (card?.width ?? 0));
    // The right column is at most 28rem.
    expect(actions?.width ?? 0).toBeLessThanOrEqual(28 * 16);
  });
}

// The links sit at each card's foot (design, after PR 455): in a grid row taller than the card,
// e.g. beside a 대결전 card with its open difficulties, they line up with the next card's.
for (const [path, width] of [
  ['/raids', 1440],
  ['/raids', 1920],
] as const) {
  test(`${path} at ${width}: every card's links sit at its foot`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(path);
    await expect(main(page).locator('.raid-row').first()).toBeVisible();
    const gaps = await main(page)
      .locator('.raid-list:not(.is-single) > .raid-row')
      .evaluateAll((each) =>
        each.map((row) => {
          const style = getComputedStyle(row);
          const foot =
            row.getBoundingClientRect().bottom -
            Number.parseFloat(style.paddingBottom) -
            Number.parseFloat(style.borderBottomWidth);
          const links = (row.querySelector('.raid-actions') as HTMLElement).getBoundingClientRect();
          return Math.round(Math.abs(foot - links.bottom));
        }),
      );
    expect(gaps.length).toBeGreaterThan(1);
    expect(gaps.filter((gap) => gap > 0)).toEqual([]);
  });
}

test("at 390 a long boss name stays one line in the h1, cut with '…', beside its beta tag", async ({
  page,
}) => {
  await serve(page);
  const long = BOSSES.map((each) =>
    each.key === 'drum' ? { ...each, name: '아주 길고 긴 가짜 보스 이름 열두 글자 넘게' } : each,
  );
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: long } }));
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drum');
  const h1 = main(page).locator('.raid-title > h1');
  await expect(h1).toHaveAttribute('title', '아주 길고 긴 가짜 보스 이름 열두 글자 넘게');
  const shape = await h1.evaluate((e) => {
    // One line box per line of the text.
    const range = document.createRange();
    range.selectNodeContents(e);
    const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    return {
      cut: e.scrollWidth > e.clientWidth,
      lines: tops.size,
      ellipsis: getComputedStyle(e).textOverflow,
    };
  });
  expect(shape).toEqual({ cut: true, lines: 1, ellipsis: 'ellipsis' });
  await expect(main(page).locator('.raid-title > h1 + .plate-tag')).toBeInViewport({ ratio: 1 });
});

test("the boss page's left part sticks only while it fits the window", async ({ page }) => {
  await serve(page);
  // The wide form only (88.16): from 88rem of content.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/drum');
  const side = main(page).locator('.raid-side');
  await expect(side).toHaveClass(/is-sticky/);
  await expect(side).toHaveCSS('position', 'sticky');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(side).not.toHaveCSS('position', 'sticky');
  await page.setViewportSize({ width: 1920, height: 360 });
  await expect(side).not.toHaveClass(/is-sticky/);
});

test('both pages fit with forced colours and reduced motion', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await serve(page);
  for (const path of ['/raids', '/bosses', '/raids/drum', '/raids/shirokuro']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(main(page).locator('.raid-row, .raid-head, .boss-card').first()).toBeVisible();
    await expectFits(page, 390, `${path} forced colours`);
    await expectFits(page, 1440, `${path} forced colours`);
  }
});

// Forced colours repaint a boss card's words CanvasText and drop the navy fade (a gradient), which
// leaves them on the boss picture: they stand on a Canvas plate instead. The boss page's head shows
// the picture alone from 88.16, with no words on it, so only the list is left.
for (const [scheme, canvas] of [
  ['light', 'rgb(255, 255, 255)'],
  ['dark', 'rgb(0, 0, 0)'],
] as const)
  for (const [place, path] of [['list', '/raids']] as const)
    test(`the ${place} card's words are on a Canvas plate in forced ${scheme}`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'only Chromium paints forced colours');
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
      await serve(page);
      await page.route('**/api/v1/bosses', (route) =>
        route.fulfill({
          json: {
            bosses: BOSSES.map((each) => ({ ...each, bannerUrl: '/images/bosses/banner/any.png' })),
          },
        }),
      );
      // A dark and a light half, to show what the words would stand on.
      await page.route('**/images/bosses/banner/**', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="923" height="284"><rect width="923" height="284" fill="#5a3d7a"/><rect width="461" height="284" fill="#d8c9a8"/></svg>',
        }),
      );
      await page.goto(path);
      const cards = main(page).locator('.future-card');
      for (const width of [390, 1280, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(cards.first()).toBeVisible();
        const folder = process.env.BOSS_SHOTS;
        const name = 'cards-raids';
        // The list's first two stand for the rest.
        for (const [index, card] of (await cards.all()).slice(0, 2).entries())
          if (folder)
            await card.screenshot({
              path: `${folder}/${name}-${width}-forced-${scheme}${place === 'list' ? `-${index + 1}` : ''}.png`,
            });
        for (const [index, words] of (await cards.locator('.ig-text').all()).entries())
          await expect
            .soft(words, `card ${index + 1} at ${width}`)
            .toHaveCSS('background-color', canvas);
      }
    });

test("the boss page's 콘텐츠 toggles are in the system colours in forced dark", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await serve(page);
  await page.goto('/raids/kaiten?tab=seasons');
  const toggles = main(page).getByRole('group', { name: '콘텐츠' }).getByRole('button');
  await toggles.first().click();
  await expect(toggles.first()).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  const seen = await toggles.evaluateAll(([pressed, other]) => {
    const system = (name: string) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = name;
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const style = (element: Element | null | undefined, pseudo?: string) =>
      getComputedStyle(element as Element, pseudo);
    const plate = style(pressed?.parentElement, '::before');
    return {
      got: {
        plate: plate.backgroundColor,
        border: `${plate.borderTopWidth} ${plate.borderTopStyle} ${plate.borderTopColor}`,
        pressedWord: style(pressed).color,
        pressedFill: style(pressed, '::before').backgroundColor,
        otherWord: style(other).color,
        adjust: [style(pressed).forcedColorAdjust, style(other).forcedColorAdjust],
      },
      want: {
        plate: system('Canvas'),
        border: `1px solid ${system('CanvasText')}`,
        pressedWord: system('HighlightText'),
        pressedFill: system('Highlight'),
        otherWord: system('CanvasText'),
        // Not auto: that paints a backplate behind each word, over the Highlight fill.
        adjust: ['none', 'none'],
      },
    };
  });
  expect(seen.got).toEqual(seen.want);
});

test("the boss page's 콘텐츠 toggles keep 12px beside each word at 320, on one line", async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/raids/kaiten?tab=seasons');
  const toggles = main(page).getByRole('group', { name: '콘텐츠' }).getByRole('button');
  await expect(toggles).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  const words = await toggles.evaluateAll((buttons) =>
    buttons.map((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const word = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      return {
        lines: range.getClientRects().length,
        left: word.left - box.left,
        right: box.right - word.right,
      };
    }),
  );
  for (const word of words) {
    expect(word.lines).toBe(1);
    expect(word.left).toBeGreaterThanOrEqual(11.9);
    expect(word.right).toBeGreaterThanOrEqual(11.9);
    // Natural width, not a stretched equal column.
    expect(word.left).toBeLessThanOrEqual(13);
    expect(word.right).toBeLessThanOrEqual(13);
  }
});

for (const width of [320, 390]) {
  test(`the list's 콘텐츠 toggles keep 12px beside each word at ${width}, on one line`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/raids?content=total_assault');
    const toggles = main(page).getByRole('group', { name: '콘텐츠' }).getByRole('button');
    await expect(toggles).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    const words = await toggles.evaluateAll((buttons) =>
      buttons.map((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const word = range.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return {
          lines: range.getClientRects().length,
          padding: [getComputedStyle(button).paddingLeft, getComputedStyle(button).paddingRight],
          left: word.left - box.left,
          right: box.right - word.right,
        };
      }),
    );
    for (const word of words) {
      expect(word.lines).toBe(1);
      expect(word.padding).toEqual(['12px', '12px']);
      expect(word.left).toBeGreaterThanOrEqual(11.9);
      expect(word.right).toBeGreaterThanOrEqual(11.9);
    }
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, 0);
      return window.scrollX;
    });
    expect(sideways).toBe(0);
  });
}

// 보스 정보 (direction.md 88.11, 88.12) ------------------------------------------------------------

test('the menu splits 시즌 정보 and 보스 정보; the boss list leads to each boss page', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/bosses');
  await expect(page).toHaveTitle('보스 정보 · 몰루 아카이브');
  await expect(main(page).getByRole('heading', { level: 1, name: '보스 정보' })).toBeVisible();
  const side = page.locator('.frame-side');
  await expect(side.locator('a[aria-current="page"]')).toContainText('보스 정보');
  await expect(side.getByRole('link', { name: /^시즌 정보/ })).toHaveAttribute('href', '/raids');
  const cards = main(page).locator('.boss-card');
  await expect(cards).toHaveCount(BOSSES.length);
  // 대결전 only: 드럼통 게 has none.
  await main(page).getByRole('button', { name: '대결전' }).click();
  await expect(cards).toHaveCount(BOSSES.length - 1);
  await cards.filter({ hasText: '시로&쿠로' }).getByRole('link').click();
  await expect(page).toHaveURL('/raids/shirokuro');
  await expect(main(page).getByRole('heading', { level: 1, name: '시로&쿠로' })).toBeFocused();
  // A boss page keeps its address and is 보스 정보's (88.12).
  await expect(side.locator('a[aria-current="page"]')).toContainText('보스 정보');
  await expect(main(page).getByRole('link', { name: '‹ 보스 정보' })).toHaveAttribute(
    'href',
    '/bosses',
  );
  await main(page).getByRole('tab', { name: '시즌' }).click();
  await main(page).getByRole('link', { name: '시즌 정보에서 보기' }).click();
  await expect(page).toHaveURL('/raids?boss=shirokuro');
});

test('one difficulty picker drives the skill text, the marked row and 상세 능력치', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/raids/drum');
  const picker = main(page).getByRole('radiogroup', { name: '난이도' });
  await expect(picker.getByRole('radio')).toHaveCount(8);
  // From the highest difficulty.
  await expect(picker.getByRole('radio', { name: /LUNATIC/ })).toBeChecked();
  const picked = main(page).locator('tbody.is-picked');
  await expect(picked).toHaveCount(1);
  await expect(picked).toContainText('LUNATIC');
  // The widest number stays on one line.
  await expect(picked).toContainText('1,250,000,000');
  await expect(main(page).locator('.raid-detail-title')).toContainText('LUNATIC');
  const first = main(page).locator('.raid-skills li p').first();
  await expect(first).toHaveText('가짜 능력치이 오르는 가짜 설명입니다.');

  await picker.getByText('NORMAL').click();
  await expect(picker.getByRole('radio', { name: /NORMAL/ })).toBeChecked();
  await expect(picked).toContainText('NORMAL');
  await expect(main(page).locator('.raid-detail-title')).toContainText('NORMAL');
  await expect(main(page).locator('.raid-basis')).toContainText('NORMAL');
  await expect(first).toHaveText('노멀에서 가짜 능력치이 조금 오르는 가짜 설명입니다.');
  // The marked row is the --sun one.
  const ground = await picked
    .locator('th')
    .evaluate((cell) => getComputedStyle(cell).backgroundColor);
  expect(ground).toBe('rgb(255, 216, 61)');
});

test('several enemies get a 보스 column; alike terrains stay one row', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/raids/yesod');
  const stats = main(page).locator('.raid-stats');
  await expect(stats.getByRole('columnheader', { name: '보스' })).toBeVisible();
  await expect(stats.locator('tbody.is-picked tr')).toHaveCount(3);
  await expect(stats.locator('tbody.is-picked td.stat-who')).toHaveText([
    '예소드',
    '예소드의 가짜 손 (첫번째)',
    '예소드의 가짜 손 (두번째)',
  ]);
  await expect(stats.locator('.raid-detail-table thead th')).toHaveText([
    '능력치',
    '예소드',
    '예소드의 가짜 손 (첫번째)',
    '예소드의 가짜 손 (두번째)',
  ]);
  await page.goto('/raids/perorodzilla');
  await expect(main(page).locator('.raid-stats tbody')).toHaveCount(8);
  await expect(main(page).locator('.raid-stats tbody tr')).toHaveCount(8);
  await expect(main(page).getByRole('columnheader', { name: '보스' })).toHaveCount(0);
});

// The frozen label column of 상세 능력치 keeps 8px before its divider at every width; the difficulty
// column of 능력치 keeps none under 30rem, so 시로&쿠로 fits 390 (88.12; design, 2026-12-27).
for (const width of [390, 1280])
  test(`at ${width} the 상세 능력치 labels end 8px before their column does`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids/yesod');
    const labels = main(page).locator('.raid-detail-table tr > :first-child');
    await expect(labels.first()).toBeVisible();
    const ends = await labels.evaluateAll((cells) =>
      cells.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return {
          padding: getComputedStyle(cell).paddingInlineEnd,
          gap: cell.getBoundingClientRect().right - range.getBoundingClientRect().right,
        };
      }),
    );
    expect(new Set(ends.map((end) => end.padding))).toEqual(new Set(['8px']));
    // Less half a pixel for fractional column widths.
    expect(Math.min(...ends.map((end) => end.gap))).toBeGreaterThanOrEqual(7.5);
    if (width === 390)
      await expect(
        main(page).locator('.raid-stat-table:not(.raid-detail-table) tbody th').first(),
      ).toHaveCSS('padding-inline-end', '0px');
  });

test('at 320 the 능력치 table scrolls in its own box with the difficulty column fixed', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/raids/shirokuro');
  const box = main(page).getByRole('group', { name: '난이도별 능력치 표' });
  await expect(box).toBeVisible();
  await expect(box.locator('thead th').first()).toHaveCSS('position', 'sticky');
  const sideways = await page.evaluate(() => {
    window.scrollTo(9999, 0);
    return window.scrollX;
  });
  expect(sideways).toBe(0);
});

test('at 1920 the 능력치 table is two side by side', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/shirokuro');
  const parts = main(page).locator('.raid-stats > .raid-stat-pair > .raid-stat-part');
  await expect(parts).toHaveCount(2);
  await expect(parts.locator('h3')).toHaveText(['시로', '쿠로']);
});

test('at 1920 예소드 has two tables across and the third on its own row at the left', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/yesod');
  const parts = main(page).locator('.raid-stats > .raid-stat-pair > .raid-stat-part');
  await expect(parts.locator('h3')).toHaveText([
    '예소드',
    '예소드의 가짜 손 (첫번째)',
    '예소드의 가짜 손 (두번째)',
  ]);
  const boxes = await parts.evaluateAll((all) =>
    all.map((each) => {
      const box = each.getBoundingClientRect();
      const style = getComputedStyle(each);
      return {
        x: Math.round(box.x),
        y: Math.round(box.y),
        bottom: Math.round(box.bottom),
        width: Math.round(box.width),
        rule: style.borderInlineStartWidth,
        indent: style.paddingInlineStart,
      };
    }),
  );
  const [first, second, third] = boxes as [(typeof boxes)[0], (typeof boxes)[0], (typeof boxes)[0]];
  // Two across with the rule between; the third below, at the left, a half wide, no rule or indent.
  expect(second.y).toBe(first.y);
  expect(second.rule).toBe('1px');
  expect(third.x).toBe(first.x);
  expect(third.width).toBe(first.width);
  expect(third.y - Math.max(first.bottom, second.bottom)).toBe(24);
  expect([third.rule, third.indent]).toEqual(['0px', '0px']);
});

/** 페로로지라 with its INSANE terrain rows apart: its 실외 part one HP higher (review r3). */
async function serveSplitPerorodzilla(page: Page) {
  await page.route('**/api/v1/bosses', (route) =>
    route.fulfill({
      json: {
        bosses: BOSSES.map((each) =>
          each.key !== 'perorodzilla'
            ? each
            : {
                ...each,
                stats: (each.stats as { difficulty: string; enemies: { hp: number }[] }[]).map(
                  (stats) =>
                    stats.difficulty !== 'insane'
                      ? stats
                      : {
                          ...stats,
                          enemies: stats.enemies.map((enemy, at) =>
                            at === 1 ? { ...enemy, hp: enemy.hp + 1 } : enemy,
                          ),
                        },
                ),
              },
        ),
      },
    }),
  );
}

// Long enemy names and long HP (review r1 and r2, design on PR 557): from 1280 to 1920 no table of
// 능력치 or 상세 능력치 scrolls, side by side or not, and every name stays on one line.
test('no 능력치 table scrolls from 1280 to 1920, with long names and numbers', async ({ page }) => {
  test.slow();
  await serve(page);
  await serveSplitPerorodzilla(page);
  for (const path of [
    '/raids/yesod',
    '/raids/hovercraft',
    '/raids/shirokuro',
    '/raids/drum',
    '/raids/perorodzilla',
  ])
    for (let width = 1280; width <= 1920; width += 20) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(main(page).locator('.raid-stats table').first()).toBeVisible();
      // Polled: beside 보스 스킬 the pair settles over a frame or two (stacked when a table would
      // scroll in its half, 88.16), and again once the fonts load.
      await expect
        .poll(
          () =>
            main(page)
              .locator('.raid-stats .raid-stat-scroll')
              .evaluateAll((boxes) =>
                boxes
                  .filter((box) => box.scrollWidth > box.clientWidth + 1)
                  .map(
                    (box) =>
                      `${box.getAttribute('aria-label')} ${box.scrollWidth} in ${box.clientWidth}`,
                  ),
              ),
          { message: `${path} at ${width}` },
        )
        .toEqual([]);
      await expectNamesOneLine(page, `${path} ${width}`);
    }
});

async function shirokuro390(page: Page) {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/shirokuro');
  const box = main(page).locator('.raid-stat-scroll').first();
  await expect(box).toBeVisible();
  return box;
}

// On a phone the last column's head lines up with its numbers (review r2, PR 557).
test("at 390 the 능력치 table's last head lines up with its numbers", async ({ page }) => {
  const box = await shirokuro390(page);
  const ends = await box.evaluate((each) =>
    [each.querySelector('thead th:last-child'), each.querySelector('tbody td:last-child')].map(
      (cell) => {
        const rect = (cell as HTMLElement).getBoundingClientRect();
        return Math.round(
          rect.right - Number.parseFloat(getComputedStyle(cell as HTMLElement).paddingInlineEnd),
        );
      },
    ),
  );
  expect(ends[0]).toBe(ends[1]);
});

// 시로&쿠로 at 390 with no scroll (88.11), with the table ends' 8px and 12px heads (design, PR 557).
test('at 390 the 시로&쿠로 table needs no sideways scroll', async ({ page }) => {
  const box = await shirokuro390(page);
  // 1px of rounding (scrollWidth and clientWidth are whole pixels of fractional columns).
  expect(await box.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(1);
});

// At 390 the 보스 names that leave the numbers no room go above them (design on PR 557); 시로&쿠로's
// fit and keep the column.
test('at 390 long 보스 names go above their numbers; short ones keep the column', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of ['/raids/yesod', '/raids/hovercraft']) {
    await page.goto(path);
    const box = main(page).locator('.raid-stat-scroll').first();
    await expect(box.locator('.stat-name').first()).toBeVisible();
    await expect(box.locator('.stat-who')).toHaveCount(0);
    expect(
      await box.evaluate((each) => each.scrollWidth - each.clientWidth),
      path,
    ).toBeLessThanOrEqual(1);
    // Every name whole on one line.
    const cut = await box
      .locator('.stat-name > span')
      .evaluateAll((names) =>
        names
          .filter((name) => name.scrollWidth > name.clientWidth + 1)
          .map((name) => name.textContent),
      );
    expect(cut, path).toEqual([]);
    await expectNamesOneLine(page, `${path} 390`);
    // The marked difficulty's plate covers its name lines too.
    const picked = box.locator('tbody.is-picked');
    const colours = await picked.evaluate((body) =>
      [...body.querySelectorAll('th, td')]
        .filter((cell) => getComputedStyle(cell).display !== 'none')
        .map((cell) => getComputedStyle(cell).backgroundColor),
    );
    expect(new Set(colours).size, path).toBe(1);
    await expect(picked.locator('.stat-name')).toHaveCount(
      (await picked.locator('tr').count()) / 2,
    );
  }
  await page.goto('/raids/shirokuro');
  const box = main(page).locator('.raid-stat-scroll').first();
  await expect(box.locator('td.stat-who').first()).toBeVisible();
  await expect(box.locator('.stat-name')).toHaveCount(0);
});

// With the names above, the 레벨 numbers still end under their head (88.11; review r4, PR 557).
test('at 540 with the names above, the level ends under its head', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 540, height: 900 });
  await page.goto('/raids/yesod');
  const box = main(page).locator('.raid-stat-scroll').first();
  await expect(box.locator('.stat-name').first()).toBeVisible();
  const ends = await box.evaluate((each) =>
    [each.querySelector('thead th.stat-level'), each.querySelector('tbody td.stat-level')].map(
      (cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell as Node);
        return Math.round(range.getBoundingClientRect().right);
      },
    ),
  );
  expect(ends[1]).toBe(ends[0]);
});

test('at 390 a boss card band is filled by a real-sized picture', async ({ page }) => {
  await serve(page);
  await page.route('**/api/v1/bosses', (route) =>
    route.fulfill({
      json: {
        bosses: BOSSES.map((each) =>
          each.key === 'drum'
            ? {
                ...each,
                bannerUrl: '/images/bosses/banner/drum.png',
                bannerFace: { x: 60, y: 40, scale: 1 },
              }
            : each,
        ),
      },
    }),
  );
  // A boss picture at its real size, 923 by 284.
  await page.route('**/images/bosses/banner/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="923" height="284"><rect width="923" height="284" fill="#5a3d7a"/></svg>',
    }),
  );
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/bosses');
  const band = main(page).locator('.boss-card-band').first();
  await expect(band.locator('.ig-boss')).toBeVisible();
  const [outer, art, picture] = await Promise.all(
    [band, band.locator('.ig-art'), band.locator('.ig-boss')].map((each) => each.boundingBox()),
  );
  // The art box and the picture stand the band's full 7.5rem (88.12), not the tactic strip's.
  expect(Math.round(art?.height ?? 0)).toBe(Math.round(outer?.height ?? -1));
  expect(Math.round(picture?.height ?? 0)).toBe(120);
  expect(Math.round((art?.y ?? 0) - (outer?.y ?? -1))).toBe(0);
});

/** Where the screenshots go when the run names a folder (BOSS_SHOTS); none without it. */
const SHOT_PAGES = [
  ['raids', '/raids'],
  ['bosses', '/bosses'],
  ['shirokuro', '/raids/shirokuro'],
  ['hovercraft', '/raids/hovercraft'],
  ['yesod', '/raids/yesod'],
  ['perorodzilla', '/raids/perorodzilla'],
] as const;

for (const theme of ['light', 'dark', 'forced'] as const)
  test(`the 보스 정보 pages at 390, 1280, 1700 and 1920 (${theme})`, async ({ page }, info) => {
    test.slow();
    const folder = process.env.BOSS_SHOTS;
    if (theme === 'dark') await applyDarkTheme(page);
    if (theme === 'forced') await page.emulateMedia({ forcedColors: 'active' });
    await serve(page);
    for (const [name, path] of SHOT_PAGES)
      for (const width of theme === 'forced' ? [1280] : [390, 1280, 1700, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(main(page).locator('.raid-row, .raid-head, .boss-card').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expectFits(page, width, `${path} ${theme}`);
        await expectNamesOneLine(page, `${path} ${theme} ${width}`);
        if (folder && info.project.name === 'chromium')
          await page.screenshot({
            path: `${folder}/${name}-${width}-${theme}.png`,
            fullPage: true,
          });
      }
  });

// One grid, one picture box: the pictures are one size, and the face points the import writes
// (the curation file) draw none of them larger than the rest. The bosses stay made up; "kaiten"
// takes the face of the one entry that once had its own scale.
const ART = JSON.parse(
  readFileSync(
    new URL('../../server/src/main/resources/base-data/boss-art.json', import.meta.url),
    'utf8',
  ),
) as {
  points: { boss: string; variant: string; faceX: number; faceY: number; scale?: number }[];
};
const bannerFaceOf = (key: string) => {
  const point = ART.points.find((each) => each.boss === key && each.variant === 'normal');
  return { x: point?.faceX ?? 50, y: point?.faceY ?? 50, scale: point?.scale ?? 1 };
};

for (const width of [1280, 390]) {
  test(`every banner in a grid draws in the same box at ${width}px`, async ({ page }) => {
    await serve(page);
    await page.route('**/api/v1/bosses', (route) =>
      route.fulfill({
        json: {
          bosses: BOSSES.map((each) => ({
            ...each,
            bannerUrl: `/images/bosses/banner/${each.key}.png`,
            bannerFace: bannerFaceOf(each.key === 'kaiten' ? 'nightmare' : each.key),
          })),
        },
      }),
    );
    await page.route('**/images/bosses/banner/**', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="923" height="284"><rect width="923" height="284" fill="#5a3d7a"/></svg>',
      }),
    );
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/bosses', '/raids']) {
      await page.goto(path);
      const pictures = main(page).locator('.ig-boss');
      await expect(pictures.first()).toBeVisible();
      const boxes = await pictures.evaluateAll((all) =>
        all.map((each) => {
          const box = each.getBoundingClientRect();
          return `${Math.round(box.width)}x${Math.round(box.height)}`;
        }),
      );
      expect(boxes.length, path).toBeGreaterThan(2);
      expect([...new Set(boxes)], path).toHaveLength(1);
    }
  });
}

test('/bosses at 390: the 예상 tag of a long card line does not drop to a line of its own', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/bosses');
  const card = main(page).locator('.boss-card').filter({ hasText: '시로&쿠로' });
  await expect(card.getByText('예상')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const middle = (box: { y: number; height: number } | null) =>
    (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const date = await card.locator('.boss-card-date').boundingBox();
  const tag = await card.getByText('예상').boundingBox();
  expect(Math.abs(middle(tag) - middle(date)), 'the tag on the date line').toBeLessThan(8);
});
