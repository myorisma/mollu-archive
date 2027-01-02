import { expect, type Page, test } from '@playwright/test';
import { GUIDES } from '../src/guides';
import { expectNamesOneLine, seriousViolations } from './editor';

// A challenge's written guide in its detail panel (direction.md 90.8, from 2027-01-03), at 320,
// 390, 1280 and 1920: the 「공략」 tag on each guided card, and in the chosen challenge's panel the
// gimmick list, the 추천 편성 boards (six cards on one row, none clipped) and the 참고 영상 lines,
// with no sideways scroll, no axe finding and no name wrapped. The guides are the entered ones of
// event 862; the event, its stages and the students around them are made up and served here. Only
// layout and structure are checked, never the guide's words, so the text can change.

const EVENT = 862;
const guides = GUIDES.filter((guide) => guide.eventId === EVENT);
/** The guide with the most boards: the one the test opens. */
const SHOWN = [...guides].sort((a, b) => b.parties.length - a.parties.length)[0];

const challenge = (number: number | 'ex') => ({
  stageId: 200 + (number === 'ex' ? 9 : number),
  kind: 'challenge',
  mark: number === 'ex' ? 'ex' : null,
  number: number === 'ex' ? 1 : number,
  name: `가짜 챌린지 ${number}`,
  level: 80,
  terrain: 'street',
  armorTypes: ['light'],
  seconds: null,
  turns: null,
  starSeconds: 180,
  runs: ['first'],
});

const RUN = {
  runType: 'first',
  level: 80,
  terrain: 'street',
  armorTypes: ['light'],
  seconds: null,
  turns: null,
  starSeconds: 180,
  entryCost: null,
  rewards: [{ kind: 'item', itemId: 1, amount: 1, rewardType: 'first_clear' }],
  enemies: [],
};

/** Every student the entered guides name, made up: strikers 가짜 스트라이커 N, specials 가짜 스페셜 N. */
function students() {
  const roles = new Map<number, 'striker' | 'special'>();
  for (const guide of guides)
    for (const party of guide.parties)
      party.slots.forEach((slot, index) => {
        if (slot) roles.set(slot.studentId, index < 4 ? 'striker' : 'special');
      });
  for (const guide of guides)
    for (const substitute of guide.substitutes ?? [])
      for (const id of substitute.studentIds)
        if (!roles.has(id)) roles.set(id, substitute.slot < 4 ? 'striker' : 'special');
  return [...roles].map(([id, role], index) => ({
    id,
    // One long name, past a card's width, to check the board draws it whole in one line.
    name:
      index === 0
        ? '가짜 아주 긴 이름의 학생(수영복)'
        : `가짜 ${role === 'striker' ? '스트라이커' : '스페셜'} ${index}`,
    role,
    // One not yet in Korea, for the quiet 출시 예정 line.
    releasedGlobal: index !== 1,
  }));
}

async function serve(page: Page) {
  await page.clock.setFixedTime(new Date('2027-01-03T03:00:00Z'));
  const stages = guides.map((guide) => challenge(guide.number));
  await page.route(`**/api/v1/events/${EVENT}`, (route) =>
    route.fulfill({
      json: {
        eventId: EVENT,
        name: '가짜 축제',
        runs: [{ runType: 'first', global: { startsAt: '2026-12-20T02:00:00Z', endsAt: null } }],
        currencies: [],
        pickups: [],
        olderRuns: [],
        stages,
        rerunDiffers: false,
        mainStoryChapters: [],
      },
    }),
  );
  await page.route(`**/api/v1/events/${EVENT}/stages/*`, (route) => {
    const stageId = Number(new URL(route.request().url()).pathname.split('/').pop());
    return route.fulfill({ json: { stageId, runs: [RUN] } });
  });
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { anyReleasedOn: false, students: students() } }),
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

test('a challenge guide fits its panel at each width: gimmick, boards, videos (90.8)', async ({
  page,
}) => {
  test.skip(!SHOWN, 'no guide entered for the event');
  test.setTimeout(120_000);
  await serve(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/stories/events/${EVENT}`);
  const stagesRegion = page
    .getByRole('main')
    .getByRole('region', { name: '스테이지', exact: true });
  // Every guided card carries the one tag; no guide plate is left on the cards.
  await expect(stagesRegion.locator('.ev-challenge')).toHaveCount(guides.length);
  await expect(stagesRegion.locator('.ev-challenge .ev-facts .plate-tag')).toHaveCount(
    guides.length,
  );
  await expect(stagesRegion.locator('.ev-challenge .ev-video-plate')).toHaveCount(0);

  await stagesRegion
    .getByRole('button', { name: `가짜 챌린지 ${SHOWN.number}`, exact: true })
    .click();
  const panel = stagesRegion.locator('.ev-detail-place:visible');
  const block = panel.locator('.ev-guide-block');
  await expect(block).toHaveCount(1);
  await expect(block.locator('.ev-guide-lines').first().locator('li')).toHaveCount(
    SHOWN.gimmick.length,
  );
  await expect(block.locator('.ev-guide-party')).toHaveCount(SHOWN.parties.length);
  await expect(block.locator('.ev-guide-party .fcards > li')).toHaveCount(6 * SHOWN.parties.length);
  await expect(block.locator('.ev-guide-video')).toHaveCount(SHOWN.videos.length);
  // Each slot is read by its name; the boards have no links.
  await expect(block.getByRole('link')).toHaveCount(0);
  await expect(block.getByRole('list', { name: '스트라이커' })).toHaveCount(SHOWN.parties.length);

  for (const width of [320, 390, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const what = `guide ${width}`;
    expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
    expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
    await expectNamesOneLine(page, what);
    const layout = await stagesRegion
      .locator('.ev-detail-place:visible .ev-guide-block')
      .evaluate((root) => {
        const box = root.getBoundingClientRect();
        const boards = [...root.querySelectorAll('.ev-guide-party')].map((party) => {
          const cards = [...party.querySelectorAll('.fcards > li')].map((li) =>
            li.getBoundingClientRect(),
          );
          const drawn = [...party.querySelectorAll('.fcard-card, .fcard-empty-box')].map((each) =>
            each.getBoundingClientRect(),
          );
          return {
            oneRow: cards.every((card) => Math.abs(card.top - cards[0].top) < 1),
            unclipped: drawn.every(
              (each) => each.left >= box.left - 0.5 && each.right <= box.right + 0.5,
            ),
          };
        });
        // A title is one line inside the block, with a 44px press.
        const titles = [...root.querySelectorAll<HTMLElement>('.ev-guide-title')].map((title) => {
          const r = title.getBoundingClientRect();
          return r.height >= 44 && r.right <= box.right + 0.5 && title.hasAttribute('title');
        });
        // From 44rem of panel the guide is the left column, else above the rest.
        const body = root.closest('.ev-detail-body') as HTMLElement;
        const rest = body.querySelector('.ev-detail-rest') as HTMLElement;
        const wide = body.getBoundingClientRect().width >= 44 * 16;
        const restBox = rest.getBoundingClientRect();
        return {
          boards,
          titles,
          placed: wide ? box.right <= restBox.left : box.bottom <= restBox.top + 0.5,
        };
      });
    for (const [index, board] of layout.boards.entries()) {
      expect.soft(board.oneRow, `${what}: board ${index + 1} one row`).toBe(true);
      expect.soft(board.unclipped, `${what}: board ${index + 1} unclipped`).toBe(true);
    }
    expect.soft(layout.titles, `${what}: video titles`).toEqual(SHOWN.videos.map(() => true));
    expect.soft(layout.placed, `${what}: guide placed first`).toBe(true);
  }
});
