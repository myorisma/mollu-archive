import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { SKILLS, serve } from './raids-data';

// 보스 스킬 on the boss page (spec 11.1 "Exception: boss skill text"; direction.md 88.6), in
// Chromium and WebKit: the made-up skills in place of 기믹, name on one line and the text below,
// one column at 390 and 1280, beside 능력치 from a 52rem tab panel (1920; 88.16), and no section
// while the text is taken down. The skills are made up and served by the test.

const main = (page: Page) => page.getByRole('main');
const section = (page: Page) => main(page).locator('section.raid-skills');

/** Each item's left edge and top, and whether its name runs on one line. */
async function items(page: Page) {
  return section(page)
    .locator('li')
    .evaluateAll((list) =>
      list.map((li) => {
        const name = li.querySelector('h3') as HTMLElement;
        const box = li.getBoundingClientRect();
        return {
          left: Math.round(box.left),
          top: Math.round(box.top),
          oneLine: name.getClientRects().length === 1 && name.scrollWidth <= name.clientWidth + 1,
        };
      }),
    );
}

for (const width of [390, 1280]) {
  test(`at ${width} 보스 스킬 replaces 기믹 above 시즌, one column, names on one line`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids/drum');
    await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('보스 스킬');
    await expect(main(page).getByRole('heading', { name: '기믹' })).toHaveCount(0);
    await expect(section(page).getByRole('heading', { level: 3 })).toHaveText(
      SKILLS.map((each) => each.name),
    );
    // The mark as its word, no icon, cost or kind.
    await expect(section(page).locator('li p').first()).toHaveText(
      '가짜 능력치이 오르는 가짜 설명입니다.',
    );
    await expect(section(page).locator('img, svg, .tag')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);

    // At 1280 능력치 would scroll beside the skills, so the pair stacks in both engines; the
    // stacked skills take two columns once the panel is 52rem (about 1280, so by the engine's
    // scrollbar). At 390 one column. Measured once the pair has settled.
    const columns =
      width === 1280
        ? (await main(page)
            .locator('.raid-panel')
            .evaluate((panel) => panel.clientWidth)) >=
          52 * 16
          ? 2
          : 1
        : 1;
    if (width === 1280) await expect(main(page).locator('.raid-pair')).toHaveClass(/is-stacked/);
    await expect
      .poll(async () => new Set((await items(page)).map((each) => each.left)).size, {
        message: 'columns',
      })
      .toBe(columns);
    const placed = await items(page);
    expect(
      placed.every((each) => each.oneLine),
      'names on one line',
    ).toBe(true);
    // 시즌 in its own tab (88.16).
    await expect(main(page).locator('.raid-seasons')).toHaveCount(0);
    // A card is at most 50rem in one column (rules §8); stacked in a 52rem panel the skills take
    // its width in their two columns (88.16).
    const skillsWidth = (await section(page).boundingBox())?.width ?? 0;
    if (columns === 1) expect(skillsWidth, '보스 스킬 at most 50rem').toBeLessThanOrEqual(800);
    await expectFits(page, width, `boss skills ${width}`);
  });
}

test('from a 52rem tab panel (1920) 보스 스킬 and 능력치 stand side by side', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/drum');
  await expect(section(page).locator('li')).toHaveCount(SKILLS.length);
  await expect(main(page).locator('.raid-pair')).not.toHaveClass(/is-stacked/);
  const skills = await section(page).boundingBox();
  const stats = await main(page).locator('.raid-pair > .raid-stats').boundingBox();
  expect(Math.round(stats?.y ?? 0), 'one row').toBe(Math.round(skills?.y ?? 0));
  expect(stats?.x ?? 0, '능력치 at the right').toBeGreaterThan(
    (skills?.x ?? 0) + (skills?.width ?? 0),
  );
  const placed = await items(page);
  expect(new Set(placed.map((each) => each.left)).size, 'the skills in one column').toBe(1);
});

test('while the text is taken down there is no 보스 스킬 section', async ({ page }) => {
  await serve(page, null);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drum');
  await expect(main(page).getByRole('tab', { name: '시즌' })).toBeVisible();
  await expect(section(page)).toHaveCount(0);
  await expect(main(page)).not.toContainText(SKILLS[0]?.name ?? '');
});

// 88.16: skills taller than 2.5 times 능력치 stack under it; a pick is judged again.
test('at 1920 skills far taller than 능력치 stack under it, and a pick with few skills goes back beside', async ({
  page,
}) => {
  const many = Array.from({ length: 40 }, (_, at) => ({
    name: `가짜 루나틱 스킬 ${at + 1}`,
    description: '루나틱에만 있는 가짜 설명입니다. 줄이 길어 두 줄로 이어질 수도 있습니다.',
    kind: null,
    descriptions: [{ difficulty: 'lunatic', description: '루나틱에만 있는 가짜 설명입니다.' }],
    iconUrl: null,
  }));
  await serve(page, [...(SKILLS as typeof SKILLS), ...(many as unknown as typeof SKILLS)]);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/drum');
  const pair = main(page).locator('.raid-pair');
  await expect(section(page).locator('li')).toHaveCount(SKILLS.length + many.length);
  await expect(pair).toHaveClass(/is-stacked/);
  // 능력치 first.
  // Polled: the pair is judged again once the fonts load, over a frame or two.
  await expect
    .poll(async () => {
      const stats = await main(page).locator('.raid-pair > .raid-stats').boundingBox();
      const skills = await section(page).boundingBox();
      return (skills?.y ?? 0) - (stats?.y ?? 0) > 0;
    })
    .toBe(true);
  await expect(pair).toHaveClass(/is-stacked/);
  await main(page).getByRole('radiogroup', { name: '난이도' }).getByText('NORMAL').click();
  await expect(section(page).locator('li')).toHaveCount(
    SKILLS.filter(
      (each) =>
        each.descriptions.length === 0 ||
        each.descriptions.some((text) => text.difficulty === 'normal'),
    ).length,
  );
  await expect(pair).not.toHaveClass(/is-stacked/);
});

// A pick with no skills leaves 능력치 alone; a pick with few skills after it goes beside again.
// It holds because BossShell's reconsider, run on that pick, measures the pair just taken off the
// page (a detached copy, height 0), finds it not tall and unstacks (review of PR 709).
test('at 1920 a pick with few skills goes beside after a pick with none', async ({ page }) => {
  const only = (difficulty: string, name: string) => ({
    name,
    description: '가짜 설명입니다. 줄이 길어 두 줄로 이어질 수도 있습니다.',
    kind: null,
    descriptions: [{ difficulty, description: '이 난이도에만 있는 가짜 설명입니다.' }],
    iconUrl: null,
  });
  const skills = [
    only('normal', '가짜 노멀 스킬'),
    ...Array.from({ length: 40 }, (_, at) => only('lunatic', `가짜 루나틱 스킬 ${at + 1}`)),
  ];
  await serve(page, skills as unknown as typeof SKILLS);
  // Short enough that the page scrolls on every pick: the pair's width stays the same.
  await page.setViewportSize({ width: 1920, height: 500 });
  await page.goto('/raids/drum');
  const pair = main(page).locator('.raid-pair');
  await expect(pair).toHaveClass(/is-stacked/);
  const picker = main(page).getByRole('radiogroup', { name: '난이도' });
  await picker.getByText('HARD', { exact: true }).click();
  await expect(section(page)).toHaveCount(0);
  await picker.getByText('NORMAL').click();
  await expect(section(page).locator('li')).toHaveCount(1);
  await expect(pair).not.toHaveClass(/is-stacked/);
});

// A pick on a stacked pair never paints the side-by-side form first (qa of PR 703): sampled on
// every frame from before the click until well after it. At 1920 the skills stay too tall on
// INSANE; at 1280 a 능력치 table would scroll beside them on any pick.
for (const [width, count, pick] of [
  [1920, 40, 'INSANE'],
  [1280, 0, 'NORMAL'],
] as const)
  test(`at ${width} a pick keeps a stacked pair stacked on every frame`, async ({ page }) => {
    const many = Array.from({ length: count }, (_, at) => ({
      name: `가짜 높은 난이도 스킬 ${at + 1}`,
      description: '높은 난이도에만 있는 가짜 설명입니다. 줄이 길어 두 줄로 이어질 수도 있습니다.',
      kind: null,
      descriptions: [
        { difficulty: 'insane', description: '인세인에도 있는 가짜 설명입니다.' },
        { difficulty: 'lunatic', description: '루나틱에만 있는 가짜 설명입니다.' },
      ],
      iconUrl: null,
    }));
    await serve(page, [...(SKILLS as typeof SKILLS), ...(many as unknown as typeof SKILLS)]);
    // Short enough that the page scrolls before and after the pick: at 1280 the panel is about
    // 52rem, so a scrollbar that comes or goes crosses the two-column width (a width change).
    await page.setViewportSize({ width, height: 600 });
    await page.goto('/raids/drum');
    const pair = main(page).locator('.raid-pair');
    await expect(pair).toHaveClass(/is-stacked/);
    // Past the judgement once the fonts load (some frames while 능력치 settles), then sampled.
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (let at = 0; at < 20; at++) await new Promise(requestAnimationFrame);
    });
    await expect(pair).toHaveClass(/is-stacked/);
    // Sampled until 60 frames after the frame that first shows the pick checked, however slow the
    // click is to land.
    await page.evaluate((pick) => {
      const frames: string[] = [];
      const shared = window as unknown as { frames_: string[]; after_: number };
      shared.frames_ = frames;
      shared.after_ = 0;
      const picked = () =>
        document
          .querySelector('main .raid-picker input:checked')
          ?.closest('label')
          ?.textContent?.startsWith(pick);
      const tick = () => {
        frames.push(document.querySelector('main .raid-pair')?.className ?? 'none');
        if (shared.after_ > 0 || picked()) shared.after_ += 1;
        if (shared.after_ < 60) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, pick);
    await main(page).getByRole('radiogroup', { name: '난이도' }).getByText(pick).click();
    await expect(main(page).getByRole('radio', { name: new RegExp(pick) })).toBeChecked();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { after_: number }).after_))
      .toBe(60);
    const frames = await page.evaluate(() => (window as unknown as { frames_: string[] }).frames_);
    expect(
      frames.filter((each) => !each.includes('is-stacked')),
      'frames beside',
    ).toEqual([]);
  });

// A pair stacked because a 능력치 table would scroll beside is stacked on every drawn frame of a
// cold load, from the first, also when the fonts come late and the pair is judged again (qa of
// PR 703).
for (const width of [1280, 1920])
  for (const late of [0, 1500])
    test(`at ${width} a pair a table stacks draws no frame beside on a cold load${late ? ', fonts late' : ''}`, async ({
      page,
    }) => {
      await serve(page);
      await page.route('**/api/v1/bosses/yesod/skills', (route) =>
        route.fulfill({ json: { skills: SKILLS } }),
      );
      if (late)
        await page.route('**/*.woff', async (route) => {
          await new Promise((resolve) => setTimeout(resolve, late));
          await route.continue();
        });
      await page.addInitScript(() => {
        // Read after each frame is drawn: a message posted in the frame runs after its paint.
        const shared = window as unknown as { frames_: string[] };
        shared.frames_ = [];
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          const pair = document.querySelector('main .raid-pair');
          if (pair) shared.frames_.push(pair.className);
        };
        const tick = () => {
          channel.port2.postMessage(null);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/raids/yesod');
      const pair = main(page).locator('.raid-pair');
      await expect(pair).toHaveClass(/is-stacked/);
      await page.evaluate(async () => {
        await document.fonts.ready;
        for (let at = 0; at < 30; at++) await new Promise(requestAnimationFrame);
      });
      await expect(pair).toHaveClass(/is-stacked/);
      const frames = await page.evaluate(
        () => (window as unknown as { frames_: string[] }).frames_,
      );
      expect(frames.length).toBeGreaterThan(0);
      expect(
        frames.filter((each) => !each.includes('is-stacked')),
        'frames beside',
      ).toEqual([]);
    });

// A 난이도 pick that reflows the pair raises no page error: the pair and 능력치 measure again
// without leaving a ResizeObserver notice undelivered ("ResizeObserver loop completed …").
test('at 1920 picks on a pair with long skills raise no page error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The loop notice is an error event on the window, not an uncaught exception: told by a console line.
  page.on('console', (message) => {
    if (message.text().startsWith('window error: ')) errors.push(message.text());
  });
  await page.addInitScript(() =>
    window.addEventListener('error', (event) => console.error(`window error: ${event.message}`)),
  );
  const long = (difficulty: string, at: number) => ({
    name: `가짜 긴 스킬 ${difficulty} ${at + 1}`,
    description:
      '가짜 설명입니다. 줄이 길어 여러 줄로 이어집니다. 가짜 설명입니다. 줄이 길어 여러 줄로 이어집니다.',
    kind: null,
    descriptions: [{ difficulty, description: '이 난이도에만 있는 가짜 설명이 길게 이어집니다.' }],
    iconUrl: null,
  });
  const skills = [
    ...(SKILLS as typeof SKILLS),
    ...Array.from({ length: 12 }, (_, at) => long('insane', at)),
    ...Array.from({ length: 30 }, (_, at) => long('lunatic', at)),
  ];
  await serve(page, skills as unknown as typeof SKILLS);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/drum');
  await expect(main(page).locator('.raid-pair')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const picker = main(page).getByRole('radiogroup', { name: '난이도' });
  for (const pick of ['NORMAL', 'LUNATIC', 'HARD', 'INSANE', 'NORMAL', 'TORMENT', 'LUNATIC']) {
    await picker.getByText(pick, { exact: true }).click();
    await page.evaluate(async () => {
      for (let at = 0; at < 5; at++) await new Promise(requestAnimationFrame);
    });
  }
  expect(errors, 'page errors').toEqual([]);
});
