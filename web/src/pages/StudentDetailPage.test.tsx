import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { App, routes } from '../App';
import type { Boss, StudentDetail, StudentStats, StudentStatsRow } from '../api';
import {
  fakeServer,
  heldAnswer,
  notLoggedIn,
  problem,
  settle,
  signupStatus,
} from '../testing/fakeServer';

// The student detail (spec 7 "Student"; Step 12 plan 5.2, 5.3, 7.2; direction.md 68.2, 68.3), on
// made-up students, bosses and rows.

afterEach(() => {
  cleanup();
});

function student(id: number, name: string, changes: Partial<StudentDetail> = {}): StudentDetail {
  return {
    id,
    name,
    aliases: [],
    shortAliases: [],
    attackType: 'pierce',
    defenseType: 'heavy',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'tanker',
    position: 'front',
    collectionUrl: `/assets/c-${id}.webp`,
    portraitUrl: `/assets/p-${id}.webp`,
    ...changes,
  };
}

const boss = (key: string, name: string): Boss => ({
  key,
  name,
  armorType: 'heavy',
  attackType: 'explosion',
  attackTypeInsane: 'pierce',
  bannerFace: { x: 50, y: 50, scale: 1 },
  insaneFace: { x: 50, y: 50, scale: 1 },
  lobbyBackgrounds: [],
  supportsGrandAssault: true,
  supportsTotalAssault: true,
  terrains: ['outdoor', 'street', 'indoor'],
});

const BOSSES = [boss('boss-a', '가보스'), boss('boss-b', '나보스')];

const row = (at: number, changes: Partial<StudentStatsRow> = {}): StudentStatsRow => ({
  bossKey: 'boss-a',
  content: 'total_assault',
  terrain: 'outdoor',
  armorType: 'heavy',
  difficulty: 'insane',
  tacticCount: 1,
  assistOnlyCount: 0,
  // Day [at] of December: a larger [at] is newer.
  latestAt: `2026-12-${String(at).padStart(2, '0')}T09:00:00Z`,
  ...changes,
});

const stats = (studentId: number, rows: StudentStatsRow[]): StudentStats => ({
  studentId,
  tacticCount: rows.reduce((sum, each) => sum + each.tacticCount, 0),
  assistOnlyCount: rows.reduce((sum, each) => sum + each.assistOnlyCount, 0),
  rows,
});

const HOSHINO_1 = student(101, '호시노(무장)', {
  formNo: 1,
  linkedStudentId: 102,
  shortAliases: ['무시노', '방시노'],
});
const HOSHINO_2 = student(102, '호시노(무장)', {
  formNo: 2,
  linkedStudentId: 101,
  tacticRole: 'dealer',
  shortAliases: ['딜시노'],
});

type Routes = Parameters<typeof fakeServer>[0];

function serve(extra: Routes = {}) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/bosses': () => Response.json({ bosses: BOSSES }),
    'GET /api/v1/students/101': () => Response.json(HOSHINO_1),
    'GET /api/v1/students/102': () => Response.json(HOSHINO_2),
    'GET /api/v1/stats/students/101': () =>
      Response.json(
        stats(101, [
          row(3, { bossKey: 'boss-a', difficulty: 'insane', tacticCount: 2 }),
          row(9, {
            bossKey: 'boss-b',
            content: 'grand_assault',
            terrain: 'street',
            armorType: 'elastic',
            difficulty: 'torment',
            assistOnlyCount: 1,
          }),
        ]),
      ),
    'GET /api/v1/stats/students/102': () =>
      Response.json(stats(102, [row(5, { bossKey: 'boss-b', tacticCount: 4 })])),
    ...extra,
  });
}

async function open(at: string, entries: string[] = []) {
  const router = createMemoryRouter(routes, { initialEntries: [...entries, at] });
  render(<App router={router} />);
  await act(() => settle());
  return router;
}

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
    await settle();
  });
};

/** What a screen reader reads: the text less what is hidden from it. */
function spoken(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? '';
}
const main = () => screen.getByRole('main');
const heading = () => screen.getByRole('heading', { level: 1 });
const lookup = () => screen.getByRole('region', { name: '이 학생이 쓰인 보스' });
const rowLinks = () =>
  within(lookup())
    .queryAllByRole('link')
    .filter((each) => each.classList.contains('sd-row'));
const formGroup = () => screen.getByRole('group', { name: '폼' });
const pictureRadios = () => screen.queryAllByRole('radio');
const fullImage = () => document.querySelector<HTMLImageElement>('img.sd-full');
const upperImage = () => document.querySelector<HTMLImageElement>('img.sd-upper');

describe('student detail profile (68.2)', () => {
  it('shows the name, the short aliases and the facts, with the 상반신 first', async () => {
    serve();
    await open('/students/101');
    expect(spoken(heading())).toBe('호시노(무장)');
    expect(document.title).toBe('호시노(무장) · 학생부 · 몰루 아카이브');
    expect(document.querySelector('.sd-aliases')?.textContent).toBe('별칭 무시노, · 방시노');
    expect(upperImage()?.getAttribute('src')).toBe('/assets/c-101.webp');
    expect(upperImage()?.getAttribute('width')).toBe('200');
    expect(upperImage()?.getAttribute('height')).toBe('226');
    // The full body is not asked for until it is chosen.
    expect(fullImage()).toBeNull();
    expect(pictureRadios().map((each) => each.closest('label')?.textContent)).toEqual([
      '상반신',
      '전신',
    ]);
    expect((screen.getByRole('radio', { name: '상반신' }) as HTMLInputElement).checked).toBe(true);
    const facts = document.querySelector('.sd-facts');
    expect(within(facts as HTMLElement).getByText('탱커')).toBeTruthy();
    expect(facts?.textContent).toContain('FRONT');
    expect(facts?.textContent).toContain('관통');
    expect(facts?.textContent).toContain('중장');
    expect(screen.queryByText('일본')).toBeNull();
  });

  it("marks a Japan-only student '일본', read after the name", async () => {
    serve({
      'GET /api/v1/students/7': () => Response.json(student(7, '안나', { releasedGlobal: false })),
      'GET /api/v1/stats/students/7': () => Response.json(stats(7, [])),
    });
    await open('/students/7');
    expect(spoken(heading())).toBe('안나, 일본');
  });

  it('switches to 전신 and back to 상반신 on the next student', async () => {
    serve();
    const router = await open('/students/101');
    await click(screen.getByRole('radio', { name: '전신' }));
    expect(fullImage()?.getAttribute('src')).toBe('/assets/p-101.webp');
    expect(upperImage()).toBeNull();
    await click(within(formGroup()).getByRole('link', { name: '딜러' }));
    expect(router.state.location.pathname).toBe('/students/102');
    expect((screen.getByRole('radio', { name: '상반신' }) as HTMLInputElement).checked).toBe(true);
    expect(fullImage()).toBeNull();
  });

  it('shows one picture with no switch, and none with no frame', async () => {
    serve({
      'GET /api/v1/students/8': () => Response.json(student(8, '하나', { portraitUrl: null })),
      'GET /api/v1/stats/students/8': () => Response.json(stats(8, [])),
      'GET /api/v1/students/9': () =>
        Response.json(student(9, '둘', { portraitUrl: null, collectionUrl: null })),
      'GET /api/v1/stats/students/9': () => Response.json(stats(9, [])),
    });
    await open('/students/8');
    expect(pictureRadios()).toEqual([]);
    expect(upperImage()).not.toBeNull();
    cleanup();
    await open('/students/9');
    expect(spoken(heading())).toBe('둘');
    expect(pictureRadios()).toEqual([]);
    expect(upperImage()).toBeNull();
    expect(fullImage()).toBeNull();
  });

  it('drops a picture that fails to load: 전신 goes back to 상반신 and the switch goes', async () => {
    serve();
    await open('/students/101');
    const full = screen.getByRole('radio', { name: '전신' });
    full.focus();
    await click(full);
    await act(async () => {
      fireEvent.error(fullImage() as HTMLImageElement);
      await settle();
    });
    expect(fullImage()).toBeNull();
    expect(upperImage()).not.toBeNull();
    expect(pictureRadios()).toEqual([]);
    expect(document.activeElement).toBe(heading());
    // The upper body failing too leaves the name and facts alone.
    await act(async () => {
      fireEvent.error(upperImage() as HTMLImageElement);
      await settle();
    });
    expect(upperImage()).toBeNull();
    expect(spoken(heading())).toBe('호시노(무장)');
  });
});

describe('the 폼 swap (68.2)', () => {
  it('names both 폼 by tactic role in id order, the current one marked', async () => {
    serve();
    await open('/students/102');
    const parts = within(formGroup()).getAllByRole('link');
    expect(parts.map((each) => each.textContent)).toEqual(['탱커', '딜러']);
    expect(parts.map((each) => each.getAttribute('aria-current'))).toEqual([null, 'page']);
  });

  it('replaces the entry, keeps the focus on the pressed part, and follows the new 폼', async () => {
    const held = heldAnswer();
    serve({ 'GET /api/v1/stats/students/102': held.answer });
    const router = await open('/students/101', ['/students']);
    const before = router.state.historyAction;
    const dealer = within(formGroup()).getByRole('link', { name: '딜러' });
    dealer.focus();
    await click(dealer);
    expect(router.state.location.pathname).toBe('/students/102');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(before).not.toBe('REPLACE');
    expect(document.activeElement).toBe(dealer);
    expect(dealer.getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('.sd-aliases')?.textContent).toBe('별칭 딜시노');
    // The previous 폼's rows stay until the new ones arrive.
    expect(rowLinks()).toHaveLength(2);
    await act(async () => {
      held.release(Response.json(stats(102, [row(5, { bossKey: 'boss-b', tacticCount: 4 })])));
      await settle();
    });
    expect(rowLinks()).toHaveLength(1);
    expect(document.activeElement).toBe(dealer);
    // Back leaves the detail: the entry before it was 학생부.
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(router.state.location.pathname).toBe('/students');
  });
});

describe('이 학생이 쓰인 보스 (68.3)', () => {
  it('lists the rows newest first, each a link to its filtered list, with the 조력자 mark', async () => {
    serve();
    await open('/students/101');
    expect(within(lookup()).getByText('공개 택틱 3개 기준 · 최근에 올라온 순')).toBeTruthy();
    const links = rowLinks();
    expect(links.map((each) => each.getAttribute('href'))).toEqual([
      '/tactics?boss=boss-b&content=grand_assault&terrain=street&armorType=elastic&difficulty=torment&include=101',
      '/tactics?boss=boss-a&content=total_assault&terrain=outdoor&armorType=heavy&difficulty=insane&include=101',
    ]);
    expect(links[0]?.textContent).toContain('나보스');
    expect(links[0]?.textContent).toContain('조력자로만 쓰인 택틱 1개');
    expect(links[1]?.textContent).not.toContain('조력자');
    const all = within(lookup()).getByRole('link', {
      name: '이 학생이 나오는 택틱 전체 보기(3개)',
    });
    expect(all.getAttribute('href')).toBe('/tactics?include=101');
  });

  it('shows ten rows, then ten more with 더 보기, the focus on the first new one', async () => {
    const rows = Array.from({ length: 23 }, (_, at) =>
      row(at + 1, {
        difficulty: 'hard',
        terrain: at % 2 ? 'street' : 'indoor',
        tacticCount: 1,
        bossKey: `boss-${at}`,
      }),
    );
    serve({ 'GET /api/v1/stats/students/101': () => Response.json(stats(101, rows)) });
    await open('/students/101');
    expect(rowLinks()).toHaveLength(10);
    await click(within(lookup()).getByRole('button', { name: '더 보기' }));
    expect(rowLinks()).toHaveLength(20);
    expect(document.activeElement).toBe(rowLinks()[10]);
    await click(within(lookup()).getByRole('button', { name: '더 보기' }));
    expect(rowLinks()).toHaveLength(23);
    expect(within(lookup()).queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('says there is no public tactic, with no 전체 보기 link', async () => {
    serve({ 'GET /api/v1/stats/students/101': () => Response.json(stats(101, [])) });
    await open('/students/101');
    expect(within(lookup()).getByText('아직 이 학생이 나오는 공개 택틱이 없습니다.')).toBeTruthy();
    expect(within(lookup()).queryByRole('link')).toBeNull();
  });

  it('shows the block alone failing, with 다시 시도, the profile staying', async () => {
    let fail = true;
    serve({
      'GET /api/v1/stats/students/101': () =>
        fail ? problem(500) : Response.json(stats(101, [row(1)])),
    });
    await open('/students/101');
    expect(within(lookup()).getByRole('alert').textContent).toContain(
      '이 학생이 쓰인 보스를 불러오지 못했습니다.',
    );
    expect(spoken(heading())).toBe('호시노(무장)');
    fail = false;
    await click(within(lookup()).getByRole('button', { name: '다시 시도' }));
    expect(rowLinks()).toHaveLength(1);
  });
});

describe('states (68.2)', () => {
  it('keeps the places while loading', async () => {
    const held = heldAnswer();
    serve({ 'GET /api/v1/students/101': held.answer });
    await open('/students/101');
    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
    expect(screen.getByRole('heading', { level: 2, name: '이 학생이 쓰인 보스' })).toBeTruthy();
    expect(within(main()).getByRole('link', { name: '학생부' }).getAttribute('href')).toBe(
      '/students',
    );
    await act(async () => {
      held.release(Response.json(HOSHINO_1));
      await settle();
    });
    expect(spoken(heading())).toBe('호시노(무장)');
  });

  it('goes home with the not-found notice for an unknown student and an id that is none', async () => {
    serve({
      'GET /api/v1/students/5': () => problem(404, 'studentNotFound'),
      'GET /api/v1/stats/students/5': () => problem(404, 'studentNotFound'),
    });
    let router = await open('/students/5');
    expect(router.state.location.pathname).toBe('/');
    expect(await screen.findByText('없는 주소라 홈으로 왔어요')).toBeTruthy();
    cleanup();
    router = await open('/students/abc');
    expect(router.state.location.pathname).toBe('/');
  });

  it('shows the page error line with 다시 시도 for any other failure', async () => {
    let fail = true;
    serve({
      'GET /api/v1/students/101': () => (fail ? problem(503) : Response.json(HOSHINO_1)),
    });
    await open('/students/101');
    expect(screen.getByRole('alert').textContent).toContain('학생 정보를 불러오지 못했습니다.');
    expect(within(main()).getByRole('link', { name: '학생부' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: '이 학생이 쓰인 보스' })).toBeNull();
    fail = false;
    await click(screen.getByRole('button', { name: '다시 시도' }));
    expect(spoken(heading())).toBe('호시노(무장)');
  });
});
