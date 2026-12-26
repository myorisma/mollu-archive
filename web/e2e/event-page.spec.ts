import { expect, type Page, test } from '@playwright/test';
import { expectNamesOneLine, seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The 이벤트 스토리 event page's 픽업 학생, rate steps and 스테이지 (spec 7; direction.md 90.8), at
// 390, 1280, 1440 and 1920 in both themes: no sideways scroll, no axe finding, no name wrapped, the
// head and the stage halves two columns from 60rem of content. Everything is made up and served by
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
    { runType: 'first', state: 'confirmed', studentIds: [10, 11] },
    { runType: 'rerun', state: 'forecast', studentIds: [12, 13, 14] },
  ],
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

async function serve(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-10T03:00:00Z'));
  await page.route('**/api/v1/events/*', (route) => route.fulfill({ json: DETAIL }));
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
    test.setTimeout(120_000);
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stories/events/801');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    // Headings in order: h2 → h3 → h4.
    await expect(main.getByRole('heading', { level: 2 })).toHaveText([
      '픽업 학생',
      '보너스 학생',
      '스테이지',
    ]);
    await expect(main.getByRole('heading', { level: 4 })).toHaveText([
      LONG_STAGE,
      '가짜 챌린지',
      '챌린지 3',
    ]);
    const pickups = main.getByRole('region', { name: '픽업 학생' });
    await expect(pickups.locator('.ev-pickup-line')).toHaveText([
      '2024년 3월 5일 ~ 3월 19일',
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
    await expect(main.locator('.ev-head-star')).toHaveText([
      '별 조건: ★ 180초',
      '별 조건: ★ 240초',
    ]);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `event page ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // Two columns from 60rem of content (1280 with the sidebar), one under it.
      const wide = width >= 1280 ? 2 : 1;
      expect.soft(await columns(page, '.ev-head-text'), `${what}: head columns`).toBe(wide);
      expect.soft(await columns(page, '.ev-halves'), `${what}: stage halves`).toBe(wide);
      // A long stage name keeps one line with "…" and its title.
      await expect.soft(main.locator('.ev-stage-name').nth(3)).toHaveAttribute('title', LONG_STAGE);
      // The ★ sits on the long 챌린지 name line, in one line, inside the card.
      expect.soft(await starPlace(page), `${what}: ★ at the head end`).toEqual({
        sameLine: true,
        oneLine: true,
        inside: true,
      });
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
  await page.goto('/stories/events/801');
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
      const name = card.querySelector('.ev-stage-title') as HTMLElement;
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
  await expect(main.locator('.ev-challenge').first()).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const what = `stages ${width}`;
    // 퀘스트 1 has one armour type and a goal; 챌린지 1 has a goal of seconds and turns.
    expect.soft(await goalOwnLine(page, '.ev-stage'), `${what}: 퀘스트 goal`).toBe(true);
    expect.soft(await goalOwnLine(page, '.ev-challenge'), `${what}: 챌린지 goal`).toBe(true);
    expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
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
  await page.goto('/stories/events/801');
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
