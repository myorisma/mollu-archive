import { expect, type Page, test } from '@playwright/test';
import { GUIDE_VIDEOS } from '../src/eventVideos';
import { expectNamesOneLine, seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The 이벤트 스토리 event page's 픽업 학생, rate steps and 스테이지 (spec 7; direction.md 90.8), at
// 390, 1280, 1440 and 1920 in both themes: no sideways scroll, no axe finding, no name wrapped, the
// head, and the stage picker with its details, two columns from 60rem of content. Everything is made up and served by
// the test; the clock is 2026-12-10 (KST).

const THEMES = ['light', 'dark'] as const;
const WIDTHS = [390, 1280, 1440, 1920] as const;

const span = (startsAt: string, endsAt: string | null = null) => ({ startsAt, endsAt });

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#7fb8e8"/></svg>`;

const STUDENTS = [
  '쇼쿠호 미사키',
  '미사카 미코토',
  '스나오오카미 시로코(라이딩)',
  '하루카(수영복)',
  '가짜 학생',
  '나',
].map((name, index) => ({ id: 10 + index, name, recruitKind: index < 2 ? 'limited' : 'regular' }));

const stage = (kind: string, number: number, name: string | null, more = {}) => ({
  stageId: (kind === 'quest' ? 100 : 200) + number,
  kind,
  mark: null,
  number,
  name,
  level: 23 + number,
  terrain: ['street', 'outdoor', 'indoor'][number % 3],
  armorTypes: ['light'],
  seconds: 75,
  turns: null,
  starSeconds: null,
  ...more,
});

/** Made-up names, the longest past a 390 row's name box. */
const LONG_STAGE = '가짜 특별반 학생 전용 아주 길고 긴 산책로의 끝에 있는 비밀 정원';

const DETAIL = {
  eventId: 801,
  name: '가짜 오컬트 연구회 ~학원의 불가사의~',
  mainStoryChapters: [],
  runs: [
    { runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') },
    { runType: 'rerun', global: null, jp: span('2026-10-01T02:00:00Z') },
  ],
  keyArtUrl: '/images/events/key-art/801.svg',
  currencies: [
    {
      itemId: 80101,
      order: 1,
      name: null,
      region: 'global',
      list: 'first',
      students: [5000, 3000, 2500, 2200, 1500, 1000].map((bonusBp, index) => ({
        studentId: 10 + index,
        bonusBp,
      })),
    },
  ],
  pickups: [
    {
      runType: 'first',
      state: 'confirmed',
      students: [
        { id: 10, runType: 'first', isNew: true },
        { id: 11, runType: 'first', isNew: true },
      ],
    },
    {
      runType: 'rerun',
      state: 'forecast',
      students: [
        { id: 12, runType: 'rerun', isNew: false },
        { id: 13, runType: 'rerun', isNew: false },
        { id: 14, runType: 'rerun', isNew: false },
      ],
    },
  ],
  olderRuns: [],
  stages: [
    ...Array.from({ length: 12 }, (_, index) =>
      stage(
        'quest',
        index + 1,
        index === 3 ? LONG_STAGE : index === 6 ? null : `가짜 퀘스트 ${index + 1}`,
        {
          ...(index % 4 === 3 && { armorTypes: ['heavy', 'light'], seconds: 360, turns: 3 }),
        },
      ),
    ),
    stage('challenge', 1, LONG_STAGE, {
      armorTypes: ['heavy', 'special'],
      seconds: 630,
      turns: 5,
      starSeconds: 180,
    }),
    stage('challenge', 2, '가짜 챌린지', { seconds: null }),
    stage('challenge', 3, null, { starSeconds: 240 }),
  ],
};

async function serve(page: Page, detail: object = DETAIL) {
  await page.clock.setFixedTime(new Date('2026-12-10T03:00:00Z'));
  await page.route('**/api/v1/events/*', (route) => route.fulfill({ json: detail }));
  await page.route('**/api/v1/forecast', (route) =>
    route.fulfill({ json: { items: [], hiddenKinds: [] } }),
  );
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { anyReleasedOn: false, students: STUDENTS } }),
  );
  await page.route('**/images/events/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: PICTURE }),
  );
}

async function sideways(page: Page) {
  return page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
}

const columns = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);

for (const theme of THEMES) {
  test(`the event page's pickups, rates and stages fit at each width (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stories/events/801');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    // Headings in order: h2 → h3 → h4. 영상 comes from the web code's list, so it may be there.
    await expect(
      main.getByRole('heading', { level: 2 }).filter({ hasNotText: /^영상$/ }),
    ).toHaveText(['픽업 학생', '재화 보너스 학생', '스테이지']);
    const stageTabs = main.getByRole('tablist', { name: '스테이지 종류' });
    const questTab = stageTabs.getByRole('tab', { name: '퀘스트 12개' });
    const challengeTab = stageTabs.getByRole('tab', { name: '챌린지 3개' });
    await expect(questTab).toHaveAttribute('aria-selected', 'true');
    const pickups = main.getByRole('region', { name: '픽업 학생' });
    await expect(pickups.locator('.ev-pickup-line')).toHaveText([
      '2024.03.05 ~ 03.19',
      '예상일본 서버 기준',
    ]);
    await expect(main.locator('.ev-bonus')).toHaveText([
      '+50%',
      '+30%',
      '+25%',
      '+22%',
      '+15%',
      '+10%',
    ]);
    await expect(main.locator('.ev-stage-name.is-number')).toHaveText(['퀘스트 7']);
    // The ★ time only at a 챌린지 head with one (90.8), never on a 퀘스트.
    await expect(main.locator('.ev-stage-list')).not.toContainText('★');
    await challengeTab.click();
    await expect(challengeTab).toHaveAttribute('aria-selected', 'true');
    await expect(main.getByRole('heading', { level: 4 })).toHaveText([
      LONG_STAGE,
      '가짜 챌린지',
      '챌린지 3',
    ]);
    await expect(main.locator('.ev-head-star')).toHaveText([
      '별 조건: ★ 180초',
      '별 조건: ★ 240초',
    ]);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `event page ${theme} ${width}`;
      // Each tab's panel holds: 챌린지 here, then 퀘스트.
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // The ★ sits on the long 챌린지 name line, in one line, inside the card.
      expect.soft(await starPlace(page), `${what}: ★ at the head end`).toEqual({
        sameLine: true,
        oneLine: true,
        inside: true,
      });
      await questTab.click();
      await expect(questTab).toHaveAttribute('aria-selected', 'true');
      expect.soft(await sideways(page), `${what} 퀘스트: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what} 퀘스트: axe`).toEqual([]);
      await expectNamesOneLine(page, `${what} 퀘스트`);
      // Two columns from 60rem of content (1280 with the sidebar), one under it.
      const wide = width >= 1280 ? 2 : 1;
      expect.soft(await columns(page, '.ev-head-text'), `${what}: head columns`).toBe(wide);
      // 90.9: 퀘스트 over 챌린지 in the picker; the picker and the details side by side.
      expect.soft(await columns(page, '.ev-halves'), `${what}: stage halves`).toBe(1);
      expect.soft(await columns(page, '.ev-stages-body'), `${what}: picker and details`).toBe(wide);
      // A long stage name keeps one line with "…" and its title.
      await expect.soft(main.locator('.ev-stage-name').nth(3)).toHaveAttribute('title', LONG_STAGE);
      await challengeTab.click();
      await expect(challengeTab).toHaveAttribute('aria-selected', 'true');
    }
  });
}

// Older Korean runs of the event's own list (90.8 "Many runs with their own pickups", plan 9), in
// the shape of event 701's: four runs of 1, 5, 4 and 2 made-up students, oldest first.
const students = (...ids: number[]) =>
  ids.map((id, index) => ({ id, runType: index % 2 ? 'rerun' : 'first', isNew: index === 0 }));
const OLDER = {
  ...DETAIL,
  runs: [DETAIL.runs[0]],
  pickups: [{ runType: 'first', state: 'confirmed', students: students(10, 11) }],
  olderRuns: [
    { ...span('2022-06-20T19:00:00Z', '2022-07-05T03:00:00Z'), students: students(12) },
    {
      ...span('2022-12-27T02:00:00Z', '2023-01-10T01:59:00Z'),
      students: students(10, 11, 12, 13, 14),
    },
    { ...span('2023-02-14T02:00:00Z', '2023-02-28T01:59:00Z'), students: students(15, 13, 10, 11) },
    { ...span('2023-05-16T02:00:00Z', '2023-05-30T01:59:00Z'), students: students(14, 12) },
  ],
};
const FOLD_WIDTHS = [320, 390, 768, 1024, 1440] as const;

for (const theme of THEMES) {
  test(`the older runs fold under the newest, reached by keyboard, and fit at each width (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await serve(page, OLDER);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/stories/events/801');
    const main = page.getByRole('main');
    // The head: one line per run, oldest first; the older ones dates only.
    await expect(main.locator('.ev-runs .ev-run')).toHaveText([
      '2022.06.21 ~ 07.05',
      '2022.12.27 ~ 2023.01.10',
      '2023.02.14 ~ 02.28',
      '2023.05.16 ~ 05.30',
      '2024.03.05 ~ 03.19',
    ]);
    const pickups = main.getByRole('region', { name: '픽업 학생' });
    const fold = pickups.locator('details.ev-older');
    const summary = fold.locator('summary');
    await expect(summary).toHaveText('이전 픽업 4번');
    await expect(fold).not.toHaveAttribute('open');
    await expect(fold.locator('.ev-pickup-run').first()).toBeHidden();
    // Keyboard: Tab reaches the summary, Enter opens it, newest first, then Enter closes it.
    await main.getByRole('heading', { level: 1 }).focus();
    for (let i = 0; i < 30 && !(await summary.evaluate((el) => el === document.activeElement)); i++)
      await page.keyboard.press('Tab');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(fold).toHaveAttribute('open');
    await expect(fold.locator('.ev-pickup-line')).toHaveText([
      '2023.05.16 ~ 05.30',
      '2023.02.14 ~ 02.28',
      '2022.12.27 ~ 2023.01.10',
      '2022.06.21 ~ 07.05',
    ]);
    const counts = await fold
      .locator('.ev-pickup-run')
      .evaluateAll((runs) => runs.map((run) => run.querySelectorAll('.portrait-name').length));
    expect(counts).toEqual([2, 4, 5, 1]);

    for (const width of FOLD_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `older runs ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      const box = await summary.boundingBox();
      expect.soft(box?.height ?? 0, `${what}: 44px summary row`).toBeGreaterThanOrEqual(44);
    }
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(fold).not.toHaveAttribute('open');
  });

  test(`with no older runs nothing folds, and the page fits at each width (${theme})`, async ({
    page,
  }) => {
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/stories/events/801');
    const pickups = page.getByRole('region', { name: '픽업 학생' });
    await expect(pickups.locator('.ev-pickup-run')).toHaveCount(2);
    await expect(pickups.locator('details')).toHaveCount(0);
    for (const width of FOLD_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `no older runs ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      await expectNamesOneLine(page, what);
    }
  });
}

test('the Ex card keeps its ★ at the head end with the name cut before it; a 필드 card has none', async ({
  page,
}) => {
  await serve(page);
  // Twice the long name, so it is cut even in a 1440 half.
  const ex = stage('challenge', 4, `${LONG_STAGE} ${LONG_STAGE}`, {
    mark: 'ex',
    seconds: null,
    starSeconds: 300,
  });
  const field = stage('challenge', 5, '가짜 필드', { mark: 'field', number: 1, seconds: null });
  await page.route('**/api/v1/events/*', (route) =>
    route.fulfill({ json: { ...DETAIL, stages: [...DETAIL.stages, ex, field] } }),
  );
  await page.goto('/stories/events/801?stage=challenge');
  const cards = page.locator('.ev-challenge');
  const exCard = cards.nth(-2);
  const fieldCard = cards.last();
  await expect(exCard.locator('.ev-stage-no')).toHaveText('Ex');
  await expect(exCard.locator('.ev-head-star')).toHaveText('별 조건: ★ 300초');
  await expect(exCard.locator('.ev-head-star [aria-hidden="true"]')).toHaveText('★ ');
  await expect(fieldCard.locator('.ev-stage-no')).toHaveText('필드');
  await expect(fieldCard.locator('.ev-head-star')).toHaveCount(0);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const what = `Ex ★ ${width}`;
    expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
    const head = await exCard.evaluate((card) => {
      const star = card.querySelector('.ev-head-star') as HTMLElement;
      // The name's press holds the cut (90.9): it fills the h4.
      const name = card.querySelector('.ev-stage-title .ev-pick') as HTMLElement;
      const s = star.getBoundingClientRect();
      const n = name.getBoundingClientRect();
      return {
        oneLine:
          Math.abs(s.top - n.top) < 2 &&
          s.height < parseFloat(getComputedStyle(star).lineHeight) * 1.5,
        cutBeforeStar: name.scrollWidth > name.clientWidth && n.right <= s.left,
        inside: s.right <= card.getBoundingClientRect().right,
      };
    });
    expect.soft(head, what).toEqual({ oneLine: true, cutBeforeStar: true, inside: true });
    // A card with no ★ has no third column: the name runs to the end of the head.
    const spare = await fieldCard.locator('.ev-challenge-head').evaluate((element) => {
      const name = element.querySelector('.ev-stage-title') as HTMLElement;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const gap = parseFloat(getComputedStyle(element).columnGap);
      const room = element.getBoundingClientRect().width - 2 * rem - gap;
      return Math.round(room - name.getBoundingClientRect().width);
    });
    expect.soft(spare, `${what}: the name without a star`).toBe(0);
  }
});

/** Where the first 챌린지 ★ sits against its name and card. */
function starPlace(page: Page) {
  return page.evaluate(() => {
    const star = document.querySelector('.ev-head-star') as HTMLElement;
    const name = star.parentElement?.querySelector('.ev-stage-title') as HTMLElement;
    const card = star.closest('.ev-challenge') as HTMLElement;
    const s = star.getBoundingClientRect();
    const n = name.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    return {
      sameLine: Math.abs(s.top - n.top) < 2,
      oneLine: s.height < parseFloat(getComputedStyle(star).lineHeight) * 1.5,
      inside: s.right <= c.right,
    };
  });
}

test('under a 40rem list the 도전과제 goal starts its own line, with no sideways scroll', async ({
  page,
}) => {
  await serve(page);
  await page.goto('/stories/events/801');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  // The loading state has an h1 too; wait for the stages before measuring them.
  await expect(main.locator('.ev-stage').first()).toBeVisible();
  // 퀘스트 1 has one armour type and a goal; 챌린지 1 has a goal of seconds and turns.
  for (const [kind, selector] of [
    ['퀘스트', '.ev-stage'],
    ['챌린지', '.ev-challenge'],
  ]) {
    const tab = main.getByRole('tab', { name: new RegExp(`^${kind}`) });
    await tab.click();
    // The switch goes through the router, a moment after the press.
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const what = `stages ${width}`;
      expect.soft(await goalOwnLine(page, selector), `${what}: ${kind} goal`).toBe(true);
      expect.soft(await sideways(page), `${what} ${kind}: no sideways scroll`).toBe(0);
    }
  }
});

test('a 챌린지 with four armour types fits at 320 and 390: two fact lines and the goal, no sideways scroll', async ({
  page,
}) => {
  await serve(page);
  const four = stage('challenge', 4, LONG_STAGE, {
    armorTypes: ['light', 'heavy', 'special', 'normal'],
    seconds: 360,
    turns: 3,
  });
  await page.route('**/api/v1/events/*', (route) =>
    route.fulfill({ json: { ...DETAIL, stages: [...DETAIL.stages, four] } }),
  );
  await page.goto('/stories/events/801?stage=challenge');
  const card = page.locator('.ev-challenge').last();
  await expect(card).toContainText('일반');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const what = `four armour ${width}`;
    expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
    const facts = await card.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const items = [...element.querySelectorAll('.ev-facts > li:not(.ev-goal)')] as HTMLElement[];
      const goal = element.querySelector('.ev-goal') as HTMLElement;
      const rects = items.map((li) => li.getBoundingClientRect());
      return {
        outside: rects.filter((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5).length,
        // A fact split inside itself is taller than the one-word 레벨 fact.
        split: items.filter((li) => li.getBoundingClientRect().height > rects[0].height + 4).length,
        lines: new Set(rects.map((r) => Math.round(r.top / 8))).size,
        goalBelow: goal.getBoundingClientRect().top >= Math.max(...rects.map((r) => r.bottom)) - 1,
      };
    });
    expect.soft(facts, what).toEqual({ outside: 0, split: 0, lines: 2, goalBelow: true });
  }
});

/** Whether the first [selector] row's goal sits below its first fact, alone at the line start. */
function goalOwnLine(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const row = document.querySelector(selector) as HTMLElement;
    const first = row.querySelector('.ev-facts > li') as HTMLElement;
    const goal = row.querySelector('.ev-goal') as HTMLElement;
    const f = first.getBoundingClientRect();
    const g = goal.getBoundingClientRect();
    return g.top >= f.bottom - 1 && Math.abs(g.left - f.left) < 2;
  }, selector);
}

// The stage details (direction.md 90.9): made up, with the most rewards and enemies a stage has
// (17 and 47), random rewards with and without their items, and a 원본 | 복각 switch. Every
// third enemy has a picture, the one after it a picture that is not found, the rest none.
const ARMORS = ['light', 'heavy', 'special', 'elastic', 'normal'] as const;
const STAGE_DETAIL = {
  stageId: 101,
  runs: [
    {
      runType: 'first',
      level: 24,
      terrain: 'outdoor',
      armorTypes: ['light'],
      seconds: 75,
      turns: null,
      starSeconds: 120,
      // A long item name: it ends in "…" before 「3개」 at 320.
      entryCost: {
        kind: 'item',
        itemId: 80001,
        amount: 3,
        name: '가짜 아주 긴 이름의 이벤트 입장권 (가짜 학교 특별반 한정)',
      },
      rewards: [
        ...Array.from({ length: 14 }, (_, index) => ({
          kind: ['item', 'equipment', 'currency', 'furniture'][index % 4],
          itemId: index + 1,
          amount: index === 0 ? 123456 : index + 1,
          ...(index === 5 && { amountMin: 400, amountMax: 1600 }),
          ...(index === 6 && { chanceBp: 1250 }),
          rewardType: index === 1 ? 'first_clear' : index === 2 ? 'three_star' : 'default',
          // Names on the first half: a picture on 0, a missing one on 3 (its first letter), none after.
          name: index < 7 ? `가짜 보상 ${index + 1}` : null,
          imageUrl:
            ['/e2e-reward/fake-0.png', null, null, '/e2e-reward/missing.png'][index] ?? null,
        })),
        {
          kind: 'group',
          itemId: 500,
          amount: 1,
          rewardType: 'default',
          groupItems: Array.from({ length: 9 }, (_, index) => ({
            kind: 'item',
            itemId: 60 + index,
            amountMin: 1,
            amountMax: index + 1,
            chanceBp: index % 2 ? null : 1111,
            name: index % 2 ? null : `가짜 아주 긴 이름의 기술 노트 ${index + 1} (가짜 학교)`,
            imageUrl: index === 0 ? '/e2e-reward/fake-group.png' : null,
          })),
        },
        { kind: 'group', itemId: 501, amount: 1, rewardType: 'default', groupItems: null },
        { kind: 'character', itemId: 9, amount: 1, rewardType: 'first_clear' },
      ],
      enemies: Array.from({ length: 47 }, (_, index) => ({
        enemyId: 1000 + index,
        formation: Math.floor(index / 6),
        level: 6 + index,
        grade: 1 + (index % 5),
        attackType: index % 2 ? 'pierce' : 'explosion',
        armorType: ARMORS[index % 5],
        size: 'large',
        hp: 1234567 + index,
        attack: 98765,
        defense: 1234,
        iconUrl: [`/e2e-enemy/fake-${index}.png`, '/e2e-enemy/missing.png', null][index % 3],
      })),
    },
  ],
};

async function serveDetails(page: Page) {
  await serve(page);
  await page.route('**/api/v1/events/801/stages/*', (route) =>
    route.fulfill({ json: STAGE_DETAIL }),
  );
  await page.route(/\/e2e-(enemy|reward)\/.*\.png$/, (route) =>
    route.request().url().endsWith('/missing.png')
      ? route.fulfill({ status: 404, body: '' })
      : route.fulfill({ contentType: 'image/png', body: PIXEL }),
  );
}

/** A made-up 1 × 1 PNG standing in for an enemy picture. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** The details place the stylesheet shows: beside the picker, or under the chosen row. */
const shownPlace = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.ev-detail-place')]
      .filter((each) => each.checkVisibility())
      .map((each) => (each.classList.contains('is-side') ? 'side' : 'under')),
  );

for (const theme of THEMES) {
  test(`a chosen stage's details fit at each width, beside the picker from 60rem (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await serveDetails(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stories/events/801');
    const main = page.getByRole('main');
    const stages = main.getByRole('region', { name: '스테이지', exact: true });
    await expect(stages.locator('.ev-detail-hint')).toBeVisible();
    const press = stages.getByRole('button', { name: '가짜 퀘스트 1', exact: true });
    await press.click();
    await expect(press).toHaveAttribute('aria-pressed', 'true');
    const details = stages.locator('.ev-detail-place:visible');
    await expect(details.getByText('120초 안에 클리어')).toBeVisible();
    await expect(details.getByRole('heading', { level: 5 })).toHaveText([
      '★ 조건',
      '보상 17개',
      '적 정보 47종',
    ]);
    // The first 12 enemies, then the rest on 「35종 더 보기」; one panel at a time.
    await expect(details.locator('.is-enemies > li')).toHaveCount(12);
    await details.getByRole('button', { name: '35종 더 보기' }).click();
    await expect(details.locator('.is-enemies > li')).toHaveCount(47);
    // A found picture fills its tile; a missing one falls back to the place number. Every tile
    // keeps the 56px box, so the rows do not move.
    const tiles = details.locator('.is-enemies .ev-tile');
    await expect(tiles.nth(0)).toHaveClass(/has-picture/);
    await expect(tiles.nth(0)).toHaveText('');
    await expect(tiles.nth(1)).toHaveText('2');
    await expect(tiles.nth(2)).toHaveText('3');
    await expect(details.locator('.is-enemies .ev-tile.has-picture')).toHaveCount(16);
    const sizes = await tiles.evaluateAll((all: HTMLElement[]) => [
      ...new Set(all.map((each) => `${each.offsetWidth}x${each.offsetHeight}`)),
    ]);
    expect(sizes).toEqual(['56x56']);
    await details.getByRole('button', { name: 'Lv.52 적 47' }).click();
    await expect(details.locator('.ev-pop .ev-stats > div')).toHaveText([
      '체력1,234,613',
      '공격력98,765',
      '방어력1,234',
    ]);
    await details.getByRole('button', { name: '랜덤 보상' }).first().click();
    await expect(details.locator('.ev-pop')).toHaveCount(1);
    await expect(details.locator('.ev-pop li')).toHaveCount(9);
    // A reward: its picture, else its name's first letter (also for a missing picture), else its kind
    // word; the name is in the title. In the panel a name shows on one line.
    const rewardTiles = details.locator('.ev-tiles:not(.is-enemies, .is-small) .ev-tile');
    await expect(rewardTiles.nth(0)).toHaveClass(/has-picture/);
    await expect(rewardTiles.nth(1)).toHaveText('가');
    await expect(rewardTiles.nth(3)).toHaveText('가');
    await expect(rewardTiles.nth(3)).not.toHaveClass(/has-picture/);
    await expect(rewardTiles.nth(8)).toHaveText('아이템');
    await expect(
      details.locator('.ev-tiles:not(.is-small) > li > .ev-reward').first(),
    ).toHaveAttribute('title', '가짜 보상 1');
    await expect(details.locator('.ev-pop .ev-tile').first()).toHaveClass(/has-picture/);
    await expect(details.locator('.ev-pop .ev-reward-name')).toHaveCount(5);

    for (const width of [320, 390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const what = `stage details ${theme} ${width}`;
      expect
        .soft(await shownPlace(page), `${what}: place`)
        .toEqual([width >= 1280 ? 'side' : 'under']);
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // Every tile and enemy line stays inside the card.
      const out = await stages.locator('.ev-detail-place:visible .ev-detail').evaluate((card) => {
        const box = card.getBoundingClientRect();
        return [
          ...card.querySelectorAll<HTMLElement>(
            '.ev-tile, .ev-amount, .ev-enemy-line, .ev-reward-name, .ev-detail-facts dd, .ev-stats dd',
          ),
        ]
          .map((each) => each.getBoundingClientRect())
          .filter((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5).length;
      });
      expect.soft(out, `${what}: nothing outside the card`).toBe(0);
      if (width !== 768)
        await stages.screenshot({ path: test.info().outputPath(`stages-${width}-${theme}.png`) });
    }
    // A chosen 챌린지 with its name taken down: its quiet words read on the chosen fill (axe).
    await page.setViewportSize({ width: 390, height: 900 });
    await stages.getByRole('tab', { name: '챌린지 3개' }).click();
    await stages.getByRole('button', { name: '챌린지 3', exact: true }).click();
    await expect(stages.locator('.ev-challenge.is-chosen')).toHaveCount(1);
    expect.soft(await seriousViolations(page), `chosen 챌린지 ${theme}: axe`).toEqual([]);
  });
}

test('원본 | 복각 shows only when the rerun differs and opens on the latest Korean run', async ({
  page,
}) => {
  await serveDetails(page);
  const runs = [
    { runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') },
    { runType: 'rerun', global: span('2025-08-01T02:00:00Z', '2025-08-15T02:00:00Z') },
  ];
  await page.route('**/api/v1/events/801', (route) =>
    route.fulfill({
      json: {
        ...DETAIL,
        runs,
        rerunDiffers: true,
        stages: [
          { ...DETAIL.stages[0], runs: ['first', 'rerun'] },
          { ...DETAIL.stages[1], runs: ['first'] },
          { ...DETAIL.stages[2], runs: ['rerun'] },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  const plate = stages.getByRole('group', { name: '회차' });
  await expect(plate.getByRole('button', { name: '복각' })).toHaveAttribute('aria-pressed', 'true');
  await expect(stages.locator('.ev-stage-name')).toHaveText(['가짜 퀘스트 1', '가짜 퀘스트 3']);
  await plate.getByRole('button', { name: '원본' }).click();
  await expect(stages.locator('.ev-stage-name')).toHaveText(['가짜 퀘스트 1', '가짜 퀘스트 2']);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect.soft(await sideways(page), `switch ${width}: no sideways scroll`).toBe(0);
    for (const name of ['원본', '복각']) {
      const box = await plate.getByRole('button', { name }).boundingBox();
      expect.soft(box?.width, `switch ${width}: ${name} press width`).toBeGreaterThanOrEqual(44);
    }
  }
});

// 퀘스트 | 챌린지 (90.9, 2027-01-03): the student page's tabs under the h2 스테이지, the count in
// each label; `?stage` with replace; 챌린지 first when a challenge has a guide.
test('the stage tabs move by arrows, Home and End, and put ?stage in place of the entry', async ({
  page,
}) => {
  await serve(page);
  await page.goto('/');
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  const list = stages.getByRole('tablist', { name: '스테이지 종류' });
  const quest = list.getByRole('tab', { name: '퀘스트 12개' });
  const challenge = list.getByRole('tab', { name: '챌린지 3개' });
  // No guide for the made-up event: 퀘스트 first, and no ?stage until a press.
  await expect(quest).toHaveAttribute('aria-selected', 'true');
  await expect(stages.getByRole('tabpanel', { name: '퀘스트 12개' })).toBeVisible();
  await expect(stages.getByRole('heading', { level: 3 })).toHaveText(['퀘스트']);
  expect(new URL(page.url()).search).toBe('');
  const entries = await page.evaluate(() => history.length);
  await quest.focus();
  for (const [key, shown] of [
    ['ArrowRight', challenge],
    ['ArrowRight', quest],
    ['ArrowLeft', challenge],
    ['Home', quest],
    ['End', challenge],
  ] as const) {
    await page.keyboard.press(key);
    await expect(shown, key).toBeFocused();
    await expect(shown, key).toHaveAttribute('aria-selected', 'true');
  }
  await expect(stages.locator('.ev-challenge')).toHaveCount(3);
  await expect(stages.locator('.ev-stage')).toHaveCount(0);
  expect(new URL(page.url()).search).toBe('?stage=challenge');
  expect(await page.evaluate(() => history.length), 'no entry added').toBe(entries);
  // Opened again from its address, the page keeps the tab; back leaves the page.
  await page.reload();
  await expect(challenge).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test('an event with one kind of stage has no tabs: its h3 with the count stays', async ({
  page,
}) => {
  await serve(page, { ...DETAIL, stages: DETAIL.stages.filter((each) => each.kind === 'quest') });
  await page.goto('/stories/events/801?stage=challenge');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  await expect(stages.locator('.ev-stage')).toHaveCount(12);
  await expect(stages.getByRole('tablist')).toHaveCount(0);
  await expect(stages.getByRole('heading', { level: 3 })).toHaveText(['퀘스트 12개', '챌린지 0개']);
});

test('the stage tab labels stay whole on one line at 320', async ({ page }) => {
  // Two-digit counts on both tabs, the longest labels an event has.
  const many = Array.from({ length: 12 }, (_, index) => stage('challenge', index + 1, null));
  await serve(page, { ...DETAIL, stages: [...DETAIL.stages.slice(0, 12), ...many] });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/stories/events/801');
  const tabs = page.getByRole('tablist', { name: '스테이지 종류' }).getByRole('tab');
  await expect(tabs).toHaveText(['퀘스트 12개', '챌린지 12개']);
  await page.evaluate(() => document.fonts.ready);
  const broken = await tabs.evaluateAll((all) =>
    all
      .filter((tab) => {
        // Every text node (the word, the number and 「개」) is one line box, all side by side: the
        // sizes differ, so their tops do; their middles do not.
        const walker = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
        const middles: number[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const text = document.createRange();
          text.selectNodeContents(node);
          const rects = [...text.getClientRects()].filter((r) => r.width > 0);
          middles.push(rects.length === 1 ? rects[0].top + rects[0].height / 2 : Number.NaN);
        }
        const oneLine =
          middles.length >= 3 && middles.every((middle) => Math.abs(middle - middles[0]) < 4);
        const room = tab.parentElement?.getBoundingClientRect();
        const box = tab.getBoundingClientRect();
        return !oneLine || !room || box.right > room.right + 0.5;
      })
      .map((tab) => tab.textContent),
  );
  expect(broken, 'labels on one line, inside the row').toEqual([]);
  // The count 4px after the word.
  const gap = await tabs.first().evaluate((tab) => {
    const count = tab.querySelector('.ev-count') as HTMLElement;
    const word = document.createRange();
    word.setStart(tab.firstChild as Node, 0);
    word.setEnd(tab.firstChild as Node, '퀘스트'.length);
    return Math.round(count.getBoundingClientRect().left - word.getBoundingClientRect().right);
  });
  expect(gap).toBe(4);
  expect(await sideways(page), 'no sideways scroll').toBe(0);
});

// The guide list lives in the web code: the test takes a challenge of it, when one is entered.
const GUIDE = GUIDE_VIDEOS[0];
test('an event with a challenge guide opens on 챌린지', async ({ page }) => {
  test.skip(!GUIDE, 'no guide video entered yet (the rule is unit-tested with a made-up guide)');
  const guided = stage('challenge', GUIDE.number === 'ex' ? 1 : GUIDE.number, '가짜 챌린지', {
    mark: GUIDE.number === 'ex' ? 'ex' : null,
  });
  await serve(page, {
    ...DETAIL,
    eventId: GUIDE.eventId,
    stages: [...DETAIL.stages.slice(0, 12), guided],
  });
  await page.goto(`/stories/events/${GUIDE.eventId}`);
  const list = page.getByRole('tablist', { name: '스테이지 종류' });
  await expect(list.getByRole('tab', { name: '챌린지 1개' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('.ev-guide-plate').first()).toBeVisible();
  // ?stage still wins over the default.
  await page.goto(`/stories/events/${GUIDE.eventId}?stage=quest`);
  await expect(list.getByRole('tab', { name: '퀘스트 12개' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('in forced colours the chosen row keeps a 2px edge and the details their border', async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await serveDetails(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  await stages.getByRole('button', { name: '가짜 퀘스트 1', exact: true }).click();
  const details = stages.locator('.ev-detail-place:visible');
  await details.getByRole('button', { name: 'Lv.6 적 1' }).click();
  const row = stages.locator('.ev-stage.is-chosen');
  expect(
    await row.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.outlineStyle, style.outlineWidth];
    }),
  ).toEqual(['solid', '2px']);
  for (const selector of ['.ev-detail', '.ev-pop', '.ev-tile']) {
    expect(
      await details
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).borderTopStyle),
      selector,
    ).toBe('solid');
  }
});

test('the presses that remove themselves hand the focus on, by keyboard', async ({ page }) => {
  await serve(page);
  let calls = 0;
  await page.route('**/api/v1/events/801/stages/*', (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 500, json: { code: 'internal' } })
      : route.fulfill({ json: STAGE_DETAIL });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  const press = stages.getByRole('button', { name: '가짜 퀘스트 1', exact: true });
  await press.focus();
  await page.keyboard.press('Enter');
  const details = stages.locator('.ev-detail-place:visible');
  await details.getByRole('button', { name: '다시 불러오기' }).focus();
  await page.keyboard.press('Enter');
  await expect(details.getByRole('heading', { level: 4 })).toBeFocused();
  await details.getByRole('button', { name: '35종 더 보기' }).focus();
  await page.keyboard.press('Enter');
  await expect(details.getByRole('button', { name: 'Lv.18 적 13' })).toBeFocused();
});

test('under 60rem, choosing a lower row while an upper one is open keeps the pressed row in place', async ({
  page,
}) => {
  await serveDetails(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  await stages.getByRole('button', { name: '가짜 퀘스트 1', exact: true }).click();
  await expect(stages.locator('.ev-detail-place:visible').getByText('모든 적 격파')).toBeVisible();
  const lower = stages.getByRole('button', { name: '가짜 퀘스트 5', exact: true });
  await lower.scrollIntoViewIfNeeded();
  const row = stages.locator('.ev-stage').nth(4);
  const before = await row.evaluate((element) => element.getBoundingClientRect().top);
  await lower.click();
  await expect(row).toHaveClass(/is-chosen/);
  const after = await row.evaluate((element) => element.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(2);
});

test('from 60rem a panel taller than the window scrolls inside, by wheel and keyboard, and starts at the top for a new stage', async ({
  page,
}) => {
  await serveDetails(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  await stages.getByRole('button', { name: '가짜 퀘스트 1', exact: true }).click();
  const panel = stages.locator('.ev-detail-side');
  await panel.getByRole('button', { name: '35종 더 보기' }).click();
  await expect(panel.locator('.is-enemies > li')).toHaveCount(47);
  // Overflowing: a named region in the tab order.
  await expect(panel).toHaveAttribute('role', 'region');
  await expect(panel).toHaveAttribute('tabindex', '0');
  await expect(panel).toHaveAttribute('aria-label', '스테이지 상세');
  // The details section inside keeps the stage's name.
  await expect(panel.getByRole('region', { name: '퀘스트 1 가짜 퀘스트 1' })).toBeVisible();
  const box = await panel.evaluate((element) => ({
    scroll: element.scrollHeight,
    client: element.clientHeight,
    height: element.getBoundingClientRect().height,
  }));
  expect(box.scroll).toBeGreaterThan(box.client);
  expect(box.height).toBeLessThanOrEqual(600 - 32 + 1);
  const last = panel.getByRole('button', { name: 'Lv.52 적 47' });
  // The wheel over the panel scrolls it to its end.
  await panel.evaluate((element) => element.scrollTo(0, 0));
  await panel.hover();
  for (let i = 0; i < 30; i += 1) await page.mouse.wheel(0, 400);
  await expect(last).toBeInViewport();
  // The keyboard: focus the panel, then End.
  await panel.evaluate((element) => element.scrollTo(0, 0));
  await panel.focus();
  await page.keyboard.press('End');
  await expect(last).toBeInViewport();
  expect(await sideways(page)).toBe(0);
  // Another stage starts at the top of the panel, still overflowing at this height.
  expect(await panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await stages.getByRole('button', { name: '가짜 퀘스트 2', exact: true }).click();
  await expect(panel.getByText('모든 적 격파')).toBeVisible();
  expect(await panel.evaluate((element) => element.scrollTop)).toBe(0);
  // In a window it fits, it is a plain box again.
  await page.setViewportSize({ width: 1280, height: 1600 });
  await expect(panel).not.toHaveAttribute('tabindex');
  await expect(panel).not.toHaveAttribute('role');
});

// The h1 is the page title, 2xl (direction.md 3.3); a long main name is xl and one line, cut with
// "…" past that (design rules §6). The subtitle keeps its own line. Made-up names.
for (const { main, width, size } of [
  { main: '가짜 축제', width: 1280, size: '30px' },
  { main: '가짜 여름 축제 대작전', width: 390, size: '30px' }, // 12 characters
  { main: '가짜 여름 축제 대작전!', width: 390, size: '24px' }, // 13
  { main: '가짜 여름 대작전! 사라진 모형을 찾는 긴긴 하루', width: 390, size: '24px' },
]) {
  test(`the event h1 is ${size} on one line for "${main}" at ${width}px`, async ({ page }) => {
    await serve(page);
    const name = `${main} ~가짜의 부제~`;
    await page.route('**/api/v1/events/*', (route) => route.fulfill({ json: { ...DETAIL, name } }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/stories/events/801');
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(main);
    await expect(title).toHaveAttribute('title', name);
    await expect(title).toHaveCSS('font-size', size);
    await expect(title).toHaveCSS('white-space', 'nowrap');
    await expect(title).toHaveCSS('text-overflow', 'ellipsis');
    const subtitle = page.locator('.ev-title + p');
    await expect(subtitle).toHaveText('~가짜의 부제~');
    await expect(subtitle).toHaveCSS('font-size', '14px');
    expect(await sideways(page)).toBe(0);
  });
}

// 「이벤트 보너스 적용」 (spec 7; direction.md 90.9): made-up currency rewards of 20 and 7 on the
// stage, a first clear one and another item that never change.
const LONG_CURRENCY = '아주 길고 긴 이름의 가짜 이벤트 재화 A';
const BONUS_EVENT = {
  ...DETAIL,
  currencies: [{ ...DETAIL.currencies[0], name: LONG_CURRENCY }],
};
// IDs 10–13 strikers, 14–15 specials.
const ROLE_STUDENTS = STUDENTS.map((student, index) => ({
  ...student,
  role: index < 4 ? 'striker' : 'special',
}));
const BONUS_STAGE = {
  ...STAGE_DETAIL,
  runs: [
    {
      ...STAGE_DETAIL.runs[0],
      rewards: [
        { kind: 'item', itemId: 80101, amount: 20, rewardType: 'default' },
        { kind: 'item', itemId: 80101, amount: 40, rewardType: 'first_clear' },
        { kind: 'item', itemId: 80101, amount: 7, rewardType: 'default' },
        { kind: 'item', itemId: 1, amount: 1200, rewardType: 'default' },
      ],
    },
  ],
};

async function serveBonus(page: Page) {
  await serveDetails(page);
  await page.route('**/api/v1/events/*', (route) => route.fulfill({ json: BONUS_EVENT }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { anyReleasedOn: false, students: ROLE_STUDENTS } }),
  );
  await page.route('**/api/v1/events/801/stages/*', (route) =>
    route.fulfill({ json: BONUS_STAGE }),
  );
}

async function openBonusStage(page: Page) {
  await page.goto('/stories/events/801');
  const stages = page.getByRole('region', { name: '스테이지', exact: true });
  await stages.getByRole('button', { name: '가짜 퀘스트 1', exact: true }).click();
  const details = stages.locator('.ev-detail-place:visible');
  await expect(details.getByText('120초 안에 클리어')).toBeVisible();
  return {
    stages,
    details,
    check: details.getByRole('checkbox', { name: '이벤트 보너스 적용' }),
    pluses: details.locator('.ev-plus'),
  };
}

for (const theme of THEMES) {
  test(`a guest's 이벤트 보너스 적용 shows the highest rates and fits at each width (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await serveBonus(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    const { stages, details, check, pluses } = await openBonusStage(page);
    await expect(check).not.toBeChecked();
    await expect(pluses).toHaveCount(0);
    await check.click();
    await expect(check).toBeChecked();
    // 50 + 30 + 25 + 22 + 15 + 10 = 152%: 20 → +31 (30.4 up), 7 → +11 (10.64 up).
    await expect(pluses).toHaveText(['보너스 +31', '보너스 +11']);
    await expect(details.locator('.ev-rates')).toHaveText(`최대 배율 기준${LONG_CURRENCY} +152%`);
    await expect(
      details.getByRole('button', { name: '로그인하면 내 균형 파티로 계산해요' }),
    ).toBeVisible();
    // Space toggles it like a click: off shows the base amounts only.
    await check.focus();
    await page.keyboard.press('Space');
    await expect(check).not.toBeChecked();
    await expect(pluses).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(check).toBeChecked();

    for (const width of [320, 390, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const what = `bonus check ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // The check stays on the 보상 heading's line, at its right end, inside the card.
      const head = await stages
        .locator('.ev-detail-place:visible .ev-reward-head')
        .evaluate((row) => {
          const h5 = (row.querySelector('h5') as HTMLElement).getBoundingClientRect();
          const box = (row.querySelector('.check') as HTMLElement).getBoundingClientRect();
          const card = (row.closest('.ev-detail') as HTMLElement).getBoundingClientRect();
          return {
            sameLine: Math.abs(h5.top + h5.height / 2 - (box.top + box.height / 2)) < 4,
            inside: box.right <= card.right + 0.5,
          };
        });
      expect.soft(head, `${what}: check on the heading line`).toEqual({
        sameLine: true,
        inside: true,
      });
      // The login link's words start where the rate line does; its padding stays its press area.
      const link = await stages.locator('.ev-detail-place:visible').evaluate((place) => {
        const rates = (place.querySelector('.ev-rates') as HTMLElement).getBoundingClientRect();
        const button = place.querySelector('.ev-bonus-login button') as HTMLElement;
        const box = button.getBoundingClientRect();
        const pad = Number.parseFloat(getComputedStyle(button).paddingLeft);
        return { offset: Math.round(box.left + pad - rates.left), padded: pad >= 12 };
      });
      expect.soft(link, `${what}: login link lined up`).toEqual({ offset: 0, padded: true });
      if (width !== 320)
        await stages.screenshot({ path: test.info().outputPath(`bonus-${width}-${theme}.png`) });
    }
  });
}

// 균형 파티 (direction.md 90.4): owned strikers 10, 11, 12 and special 14, the longest names, so
// one striker slot and one special slot stay empty. A second currency, so the totals line has two.
const PARTY_EVENT = {
  ...BONUS_EVENT,
  currencies: [
    ...BONUS_EVENT.currencies,
    {
      ...DETAIL.currencies[0],
      itemId: 80102,
      order: 2,
      name: '가짜 재화 B',
      students: [
        { studentId: 10, bonusBp: 2000 },
        { studentId: 14, bonusBp: 1000 },
      ],
    },
  ],
};
async function serveMember(page: Page) {
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        displayName: '테스트선생',
        role: 'member',
        joinedAt: '2026-11-27T01:00:00Z',
        identities: [{ provider: 'google' }],
        namecardBackground: 'sky',
        namecardLineMode: 'official',
      },
    }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: {
        students: [10, 11, 12, 14].map((studentId) => ({
          studentId,
          spec: {},
          updatedAt: '2026-12-01T00:00:00Z',
        })),
      },
    }),
  );
}

for (const theme of THEMES) {
  test(`a member's 균형 파티 fits at each width, its totals the check's rates (${theme})`, async ({
    page,
    browserName,
  }) => {
    test.setTimeout(120_000);
    await serveBonus(page);
    await page.route('**/api/v1/events/*', (route) => route.fulfill({ json: PARTY_EVENT }));
    // 미사카 미코토 (11) has a face; the others keep the face's frame empty.
    await page.route('**/api/v1/students', (route) =>
      route.fulfill({
        json: {
          anyReleasedOn: false,
          students: ROLE_STUDENTS.map((student) =>
            student.id === 11 ? { ...student, imageUrl: '/e2e-enemy/face-11.png' } : student,
          ),
        },
      }),
    );
    await serveMember(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    const { details, check } = await openBonusStage(page);
    const bonus = page.getByRole('region', { name: '재화 보너스 학생', exact: true });
    const party = bonus.getByRole('region', { name: '균형 파티', exact: true });
    // 50 + 30 + 25 + 15 = 120% and 20 + 10 = 30%, the same as the check's 「균형 파티 기준」.
    await expect(party.locator('.ev-party-total')).toHaveText(
      `${LONG_CURRENCY} +120%, 가짜 재화 B +30%`,
    );
    await check.click();
    await expect(details.locator('.ev-rates')).toHaveText(
      `균형 파티 기준${LONG_CURRENCY} +120%가짜 재화 B +30%`,
    );
    // Each filled slot links to its student, named by the whole name; empty ones are no links.
    const strikers = party.getByRole('list', { name: '스트라이커' });
    const links = party.getByRole('link');
    await expect(links).toHaveCount(4);
    await expect(
      strikers.getByRole('link', { name: '스나오오카미 시로코(라이딩)', exact: true }),
    ).toHaveAttribute('href', '/students/12');
    await expect(strikers.getByText('빈 자리')).toHaveCount(1);
    await expect(party.getByRole('list', { name: '스페셜' }).getByText('빈 자리')).toHaveCount(1);
    // By keyboard: Tab from one slot to the next shows the focus ring. Playwright's WebKit does not
    // Tab to links (and a focus by script draws no ring there): it only checks the focus moves.
    await links.first().focus();
    if (browserName === 'webkit') await links.nth(1).focus();
    else await page.keyboard.press('Tab');
    await expect(links.nth(1)).toBeFocused();
    if (browserName !== 'webkit')
      expect(
        await links.nth(1).evaluate((link) => {
          const style = getComputedStyle(link);
          return [style.outlineStyle, style.outlineWidth];
        }),
      ).toEqual(['solid', '2px']);
    // One face drawn, and every slot's face box 40px with the names at one height in a row.
    await expect(
      strikers
        .getByRole('link', { name: '미사카 미코토', exact: true })
        .locator('img.student-face'),
    ).toBeVisible();
    await expect(party.locator('.ev-slot-face')).toHaveCount(3);
    // The shots below show the slots at rest.
    await links.nth(1).evaluate((link) => (link as HTMLElement).blur());

    // The tightest 4-column place: just over 28rem of content, where 스나오오카미 시로코 is at its
    // narrowest slot; its viewport width comes from 390's gutter (content = viewport - gutter).
    await page.setViewportSize({ width: 390, height: 900 });
    const gutter = 390 - (await page.locator('.ev-page').evaluate((root) => root.clientWidth));
    const tight = 28 * 16 + 2 + gutter;
    const seen = new Set<number>();
    for (const width of [320, 390, tight, 768, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const what = `party ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // Two lines, base then costume, neither cut at any width (90.4).
      const cut = await party.evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>('.portrait-base, .portrait-costume')]
          .filter((line) => line.scrollWidth > line.clientWidth + 1)
          .map((line) => line.textContent),
      );
      expect.soft(cut, `${what}: no slot name cut`).toEqual([]);
      // The totals line: every rate whole and inside the block, each currency on one line (a
      // long name ends in "…" first); the line breaks only between currencies.
      const total = await party.locator('.ev-party-total').evaluate((line) => {
        const box = line.getBoundingClientRect();
        return [...line.querySelectorAll<HTMLElement>('[title]')].map((item) => {
          const value = [...item.querySelectorAll<HTMLElement>('span')].find((each) =>
            /^\+[\d.]+%$/.test(each.textContent ?? ''),
          );
          const rect = value?.getBoundingClientRect();
          const shown = item.getBoundingClientRect();
          return {
            value: value?.textContent,
            whole:
              !!rect &&
              rect.right <= shown.right + 0.5 &&
              rect.right <= box.right + 0.5 &&
              rect.left >= box.left - 0.5,
            oneLine: item.getClientRects().length === 1 && (rect?.height ?? 99) < 40,
          };
        });
      });
      expect.soft(total, `${what}: totals line`).toEqual([
        { value: '+120%', whole: true, oneLine: true },
        { value: '+30%', whole: true, oneLine: true },
      ]);
      // All six the same size: two columns (2 + 2, then 2) under 28rem of content, 4 + 2 from
      // there, one row from 52rem.
      const layout = await party.evaluate((root) => {
        const boxes = (role: string) =>
          [...root.querySelectorAll(`.ev-slots.is-${role} > li`)].map((li) =>
            li.getBoundingClientRect(),
          );
        const strikers = boxes('striker');
        const specials = boxes('special');
        const all = [...strikers, ...specials];
        const content = (root.closest('.ev-page') as HTMLElement).clientWidth;
        const columns = new Set(all.map((box) => Math.round(box.left))).size;
        return {
          columns,
          strikersOneRow: strikers.every((box) => Math.abs(box.top - strikers[0].top) < 1),
          specialsOneRow: specials.every((box) => Math.abs(box.top - specials[0].top) < 1),
          sameSize: all.every(
            (box) =>
              Math.abs(box.width - all[0].width) < 1 && Math.abs(box.height - all[0].height) < 1,
          ),
          oneRow: Math.abs(strikers[0].top - specials[0].top) < 1,
          // Face boxes 40px and names level along each row of slots.
          faces: [...root.querySelectorAll('.ev-slot-link')].every((link) => {
            const face = link.querySelector('.student-face')?.getBoundingClientRect();
            return !!face && Math.round(face.width) === 40 && Math.round(face.height) === 40;
          }),
          namesLevel: [...root.querySelectorAll('.ev-slots')].every((row) => {
            const tops = [...row.querySelectorAll('.ev-slot-link')].map((link) => ({
              row: Math.round(link.getBoundingClientRect().top),
              name: (link.querySelector('.portrait-name') as HTMLElement).getBoundingClientRect()
                .top,
            }));
            return tops.every((each) =>
              tops
                .filter((other) => other.row === each.row)
                .every((other) => Math.abs(other.name - each.name) < 1),
            );
          }),
          content,
          narrow: content < 28 * 16,
          wide: content >= 52 * 16,
        };
      });
      seen.add(layout.columns);
      if (width === tight)
        expect.soft(layout.content, `${what}: just over 28rem of content`).toBe(28 * 16 + 2);
      expect.soft(layout, `${what}: slots`).toEqual({
        content: layout.content,
        faces: true,
        namesLevel: true,
        columns: layout.narrow ? 2 : layout.wide ? 6 : 4,
        strikersOneRow: !layout.narrow,
        specialsOneRow: true,
        sameSize: true,
        oneRow: layout.wide,
        narrow: layout.narrow,
        wide: layout.wide,
      });
      if (width !== 1440)
        await bonus.screenshot({ path: test.info().outputPath(`party-${width}-${theme}.png`) });
    }
    // 2 + 2 then 2, 4 + 2, and one row of 6 each ran.
    expect([...seen].sort()).toEqual([2, 4, 6]);
  });
}

test('while 내 학생 failed or is loading the check stays off on a click and on Space, and says why', async ({
  page,
  browserName,
}) => {
  await serveBonus(page);
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        displayName: '테스트선생',
        role: 'member',
        joinedAt: '2026-11-27T01:00:00Z',
        identities: [{ provider: 'google' }],
        namecardBackground: 'sky',
        namecardLineMode: 'official',
      },
    }),
  );
  // The first read fails; the retry waits until the test answers it.
  let calls = 0;
  let waiting: (() => Promise<void>) | null = null;
  await page.route('**/api/v1/me/students', (route) => {
    calls += 1;
    if (calls === 1) return route.fulfill({ status: 500, json: { title: 'internal' } });
    // Owned: striker 12 (25%) and special 14 (15%).
    waiting = () =>
      route.fulfill({
        json: {
          students: [12, 14].map((studentId) => ({
            studentId,
            spec: {},
            updatedAt: '2026-12-01T00:00:00Z',
          })),
        },
      });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const { details, check, pluses } = await openBonusStage(page);
  const reason = details.getByRole('status');

  async function staysOff(message: string) {
    await expect(check).toHaveAttribute('aria-disabled', 'true');
    // Never the `disabled` property; Playwright counts aria-disabled as disabled, so the mouse
    // press skips its wait for an enabled box (still a real click at the box).
    expect(await check.evaluate((box) => (box as HTMLInputElement).disabled)).toBe(false);
    await check.click({ force: true });
    await expect(check).not.toBeChecked();
    await expect(reason).toHaveText(message);
    await check.focus();
    await page.keyboard.press('Space');
    await expect(check).not.toBeChecked();
    await expect(pluses).toHaveCount(0);
    await expect(details.locator('.ev-rates')).toHaveCount(0);
    // The dashed off line, never a fade.
    expect(
      await check.evaluate((box) => {
        const style = getComputedStyle(box);
        return [style.borderTopStyle, style.opacity];
      }),
    ).toEqual(['dashed', '1']);
  }

  await staysOff('내 학생을 불러오지 못했어요');
  // Forced colours give the browser's own box back: the off state keeps a dashed edge around the
  // whole check, which the forced palette cannot take away (Chromium emulates the mode).
  if (browserName === 'chromium') {
    await page.emulateMedia({ forcedColors: 'active' });
    expect(
      await details
        .locator('.ev-reward-head .check')
        .evaluate((label) => getComputedStyle(label).borderTopStyle),
    ).toBe('dashed');
    await page.emulateMedia({ forcedColors: 'none' });
  }
  await details.getByRole('button', { name: '다시 불러오기' }).click();
  await expect.poll(() => waiting !== null).toBe(true);
  await staysOff('내 학생을 불러오는 중이에요');
  await (waiting as unknown as () => Promise<void>)();
  await expect(check).not.toHaveAttribute('aria-disabled');
  await check.click();
  await expect(check).toBeChecked();
  // 균형 파티 12 and 14: 40%. 20 → +8, 7 → +3 (2.8 up).
  await expect(details.locator('.ev-rates')).toHaveText(`균형 파티 기준${LONG_CURRENCY} +40%`);
  await expect(pluses).toHaveText(['보너스 +8', '보너스 +3']);
  await expect(details.getByRole('button', { name: /로그인하면/ })).toHaveCount(0);
});
