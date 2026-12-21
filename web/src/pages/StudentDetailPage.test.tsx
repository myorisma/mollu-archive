import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { App, routes } from '../App';
import type { Boss, StudentDetail } from '../api';
import {
  fakeServer,
  member,
  notLoggedIn,
  problem,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { detailStudent, statsRow, studentStats } from '../testing/studentDetail';

// The student detail (spec 7 "Student"; Step 12 plan A2.2, A6a, A10 W5; direction.md 68.6–68.8),
// on made-up students, bosses and rows.

afterEach(() => {
  cleanup();
});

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

const FORM_1 = detailStudent(101, '가나(무장)', {
  formNo: 1,
  linkedStudentId: 102,
  shortAliases: ['무가나', '방가나'],
  alts: [{ id: 103, name: '가나(수영복)', imageUrl: null }],
});
const FORM_2 = detailStudent(102, '가나(무장)', {
  formNo: 2,
  linkedStudentId: 101,
  tacticRole: 'dealer',
});
const SWIM = detailStudent(103, '가나(수영복)', {
  alts: [{ id: 101, name: '가나(무장)', imageUrl: null }],
});

/** Twelve rows: the 능력치 aside shows five, 택틱 통계 ten then 더 보기. */
const ROWS = Array.from({ length: 12 }, (_, i) =>
  statsRow(i + 1, {
    bossKey: i % 2 === 0 ? 'boss-a' : 'boss-b',
    difficulty: i === 11 ? 'torment' : 'insane',
    tacticCount: i === 11 ? 12 : 1,
    publicTacticCount: i === 11 ? 37 : 4,
    assistOnlyCount: i === 11 ? 3 : 0,
  }),
);

type Routes = Parameters<typeof fakeServer>[0];

function serve(extra: Routes = {}) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/bosses': () =>
      Response.json({ bosses: [boss('boss-a', '가보스'), boss('boss-b', '나보스')] }),
    'GET /api/v1/students': () =>
      Response.json({
        anyReleasedOn: false,
        students: [
          { ...detailStudent(201, '다라'), imageUrl: '/i/201.webp' },
          { ...detailStudent(202, '마바사아자차카타파하'), imageUrl: null },
        ],
      }),
    'GET /api/v1/students/101': () => Response.json(FORM_1),
    'GET /api/v1/students/102': () => Response.json(FORM_2),
    'GET /api/v1/students/103': () => Response.json(SWIM),
    'GET /api/v1/stats/students/101': () => Response.json(studentStats(101, ROWS)),
    'GET /api/v1/stats/students/102': () => Response.json(studentStats(102, [])),
    'GET /api/v1/stats/students/103': () => Response.json(studentStats(103, [])),
    'GET /api/v1/stats/students/101/partners': () =>
      Response.json({
        studentId: 101,
        tacticCount: 20,
        partners: [
          { studentId: 201, tacticCount: 13 },
          { studentId: 202, tacticCount: 5 },
        ],
      }),
    'GET /api/v1/stats/students/102/partners': () =>
      Response.json({ studentId: 102, tacticCount: 0, partners: [] }),
    'GET /api/v1/stats/students/103/partners': () =>
      Response.json({ studentId: 103, tacticCount: 0, partners: [] }),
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

const heading = () => screen.getByRole('heading', { level: 1 });
const tab = (name: string) => screen.getByRole('tab', { name });
const statValue = (label: string) =>
  screen.getByText(label, { selector: '.sd-stats dt' }).nextElementSibling?.textContent;
const stepper = (label: string) => screen.getByRole('textbox', { name: label }) as HTMLInputElement;
const press = (name: string) => click(screen.getByRole('button', { name }));

describe('header (68.6)', () => {
  it('shows the name, the aliases, the badges, the 폼 plate and the costumes', async () => {
    serve();
    await open('/students/101');
    expect(spoken(heading())).toBe('가나(무장)');
    expect(document.title).toBe('가나(무장) · 학생부 · 몰루 아카이브');
    const badges = screen.getByRole('list', { name: '학생 정보' });
    expect(spoken(badges)).toContain('탱커');
    expect(spoken(badges)).toContain('관통');
    expect(spoken(badges)).toContain('중장');
    expect(spoken(badges)).toContain('통상');
    expect(spoken(badges)).toContain('시가지 A');
    const forms = screen.getByRole('group', { name: '폼' });
    expect(within(forms).getAllByRole('link').map(spoken)).toEqual(['폼 1 탱커', '폼 2 딜러']);
    const costumes = screen.getByRole('list', { name: '다른 의상' });
    expect(
      within(costumes)
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-label')),
    ).toEqual(['가나(무장)', '가나(수영복)']);
    expect(
      within(costumes).getByRole('link', { name: '가나(무장)' }).getAttribute('aria-current'),
    ).toBe('page');
  });

  it("marks a student not yet out in Korea '예정', and hides 내 학생 값 for it", async () => {
    serve({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/me/students': () =>
        Response.json({
          students: [{ studentId: 7, spec: { level: 1 }, updatedAt: '2026-12-01T00:00:00Z' }],
        }),
      'GET /api/v1/students/7': () =>
        Response.json(detailStudent(7, '안다', { releasedGlobal: false })),
      'GET /api/v1/stats/students/7': () => Response.json(studentStats(7, [])),
      'GET /api/v1/stats/students/7/partners': () =>
        Response.json({ studentId: 7, tacticCount: 0, partners: [] }),
    });
    await open('/students/7');
    expect(spoken(heading())).toBe('안다, 예정');
    expect(screen.queryByRole('button', { name: '내 학생 값' })).toBeNull();
  });

  it('swaps the 폼 with replace and keeps the tab; the growth state goes back to the maximum', async () => {
    serve();
    const router = await open('/students/101?tab=skill', ['/students']);
    await click(tab('능력치'));
    fireEvent.click(screen.getByRole('button', { name: '레벨 줄이기' }));
    await act(() => settle());
    expect(stepper('레벨').value).toBe('89');
    await click(tab('스킬'));
    await click(
      within(screen.getByRole('group', { name: '폼' })).getByRole('link', { name: /폼 2/ }),
    );
    expect(router.state.location.pathname).toBe('/students/102');
    expect(router.state.location.search).toBe('?tab=skill');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(screen.getByText(/Lv\.90 · ★5/)).toBeTruthy();
  });

  it('is the not-found page for an unknown student', async () => {
    serve({ 'GET /api/v1/students/9': () => problem(404, 'studentNotFound') });
    await open('/students/9');
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});

describe('tabs (68.6)', () => {
  it('lists the five tabs, 능력치 first, and keeps the chosen one in the address with replace', async () => {
    serve();
    const router = await open('/students/101');
    expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual([
      '능력치',
      '스킬',
      '고유 무기',
      '택틱 통계',
      '프로필',
    ]);
    expect(tab('능력치').getAttribute('aria-selected')).toBe('true');
    await click(tab('프로필'));
    expect(router.state.location.search).toBe('?tab=profile');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('sd-tab-profile');
  });

  it('opens the tab of the address, and 능력치 for an unknown one', async () => {
    serve();
    await open('/students/101?tab=weapon');
    expect(tab('고유 무기').getAttribute('aria-selected')).toBe('true');
    cleanup();
    serve();
    await open('/students/101?tab=voice');
    expect(tab('능력치').getAttribute('aria-selected')).toBe('true');
  });

  it('moves between tabs with the arrow keys', async () => {
    serve();
    await open('/students/101');
    fireEvent.keyDown(tab('능력치'), { key: 'ArrowLeft' });
    await act(() => settle());
    expect(tab('프로필').getAttribute('aria-selected')).toBe('true');
  });
});

describe('능력치 (68.7)', () => {
  it('starts at the maximum and lets the growth state drive the stats', async () => {
    serve();
    await open('/students/101');
    expect(stepper('레벨').value).toBe('90');
    expect(stepper('인연').value).toBe('50');
    const potential = screen.getByRole('group', { name: '능력 개방' });
    for (const name of ['최대 체력', '공격력', '치유력']) {
      expect((within(potential).getByRole('textbox', { name }) as HTMLInputElement).value).toBe(
        '25',
      );
    }
    expect(screen.getByText('고유 무기 ★4 · Lv.60')).toBeTruthy();
    expect(screen.getByRole('button', { name: '최대로' })).toHaveProperty('disabled', true);
    const before = statValue('공격력');
    await press('레벨 줄이기');
    expect(statValue('공격력')).not.toBe(before);
    expect(screen.getByRole('button', { name: '최대로' })).toHaveProperty('disabled', false);
    // Below Lv90 each potential keeps its value and only the hint says it does not count.
    await press('치유력 줄이기');
    expect(
      (within(potential).getByRole('textbox', { name: '치유력' }) as HTMLInputElement).value,
    ).toBe('24');
    expect(
      (within(potential).getByRole('textbox', { name: '공격력' }) as HTMLInputElement).value,
    ).toBe('25');
    expect(screen.getByText('Lv90·고유 무기 ★1부터 적용')).toBeTruthy();
    await press('최대로');
    expect(stepper('레벨').value).toBe('90');
    expect(statValue('공격력')).toBe(before);
    expect(screen.queryByText('Lv90·고유 무기 ★1부터 적용')).toBeNull();
  });

  it('counts the equipment tier in the stats', async () => {
    serve();
    await open('/students/101');
    const before = statValue('공격력');
    const hat = screen.getByRole('combobox', { name: '모자' });
    expect(hat.textContent).toBe('T2');
    await click(hat);
    await click(screen.getByRole('option', { name: 'T1' }));
    expect(statValue('공격력')).not.toBe(before);
    expect(screen.getByText('가짜 모자 1')).toBeTruthy();
  });

  it('shows the 애용품 only when the student has one, with its bond note', async () => {
    serve();
    await open('/students/101');
    expect(screen.queryByRole('combobox', { name: '애용품' })).toBeNull();
    cleanup();
    serve({
      'GET /api/v1/students/101': () =>
        Response.json({
          ...FORM_1,
          gear: {
            name: '가짜 애용품',
            iconUrl: null,
            bondRanks: [15, 20],
            releasedGlobal: true,
            releasedJp: true,
            statTypes: ['MaxHP_Base'],
            statValues: [[100, 200]],
          },
        }),
    });
    await open('/students/101');
    expect(screen.getByRole('combobox', { name: '애용품' })).toBeTruthy();
    expect(screen.getByText('인연 Lv.20부터 적용').className).toContain('is-reached');
  });

  it('shows "내 학생 값" only to an owner, applies the row and saves nothing', async () => {
    const server = serve({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/me/students': () =>
        Response.json({
          students: [
            {
              studentId: 101,
              spec: { level: 70, star: 5, weaponStar: 2, bondRank: 20 },
              updatedAt: '2026-12-01T00:00:00Z',
            },
          ],
        }),
    });
    await open('/students/101');
    expect(screen.getByText('내 학생 값은 이 화면에만 적용되고 저장되지 않습니다.')).toBeTruthy();
    await press('내 학생 값');
    expect(stepper('레벨').value).toBe('70');
    expect(stepper('인연').value).toBe('20');
    expect(screen.getByText('고유 무기 ★2 · Lv.40')).toBeTruthy();
    expect(server.requests().filter((call) => !call.startsWith('GET'))).toEqual([]);
    cleanup();
    serve({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/me/students': () => Response.json({ students: [] }),
    });
    await open('/students/101');
    expect(screen.queryByRole('button', { name: '내 학생 값' })).toBeNull();
  });

  it('shows the first five boss rows beside the stats', async () => {
    serve();
    await open('/students/101');
    const aside = screen.getByRole('complementary', { name: '이 학생이 쓰인 보스' });
    expect(within(aside).getAllByRole('link')).toHaveLength(5);
    await click(within(aside).getByRole('button', { name: /택틱 통계에서 12개 보스 모두 보기/ }));
    expect(tab('택틱 통계').getAttribute('aria-selected')).toBe('true');
  });

  it('shows the error line without 다시 시도 when the stats are missing', async () => {
    serve({ 'GET /api/v1/students/101': () => Response.json({ ...FORM_1, stats: null }) });
    await open('/students/101');
    expect(screen.getByRole('alert').textContent).toBe('이 학생의 능력치 정보가 아직 없습니다.');
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
    expect(heading()).toBeTruthy();
  });
});

describe('스킬 and 고유 무기 (68.7)', () => {
  it('follows the growth state set on 능력치 and reads the slider as "Lv.7" or "Lv.10 (M)"', async () => {
    serve();
    await open('/students/101?tab=skill');
    expect(screen.getByText('Lv.90 · ★5 · 고유 무기 ★4 · 인연 50')).toBeTruthy();
    // ★2 and up: 강화 is its "+" skill.
    expect(screen.getByRole('heading', { name: '가짜 강화+' })).toBeTruthy();
    expect(screen.getByText('고유 무기 ★2', { selector: '.sd-skill-plus' })).toBeTruthy();
    // The sliders in row order: EX, 기본, 강화, 서브.
    const basic = screen.getAllByRole('slider')[1] as HTMLInputElement;
    expect(basic.labels?.[0]?.textContent).toBe('Lv.10 (M)');
    await act(async () => {
      fireEvent.change(basic, { target: { value: '7' } });
      await settle();
    });
    expect(screen.getByText('Lv.7')).toBeTruthy();
    expect(screen.getByText('7초')).toBeTruthy();
    // The EX: its cost follows the level.
    expect(screen.getByText('코스트 3')).toBeTruthy();

    await click(screen.getByRole('button', { name: /능력치에서 바꾸기/ }));
    // Weapon ★1: the stars group's fifth gold star, then the first blue star.
    await click(screen.getByRole('radio', { name: '전무 1' }));
    await click(tab('스킬'));
    expect(screen.getByRole('heading', { name: '가짜 강화' })).toBeTruthy();
    // The skill level chosen before stays.
    expect(screen.getByText('Lv.7')).toBeTruthy();
    await click(tab('고유 무기'));
    expect(screen.getByText('고유 무기 · SG · ★1 Lv.30')).toBeTruthy();
    expect(screen.getByText('★2').closest('li')?.className).not.toContain('is-reached');
  });

  it('shows the weapon type as text without its picture, and the description as paragraphs', async () => {
    serve();
    await open('/students/101?tab=weapon');
    expect(document.querySelector('.sd-weapon-picture')?.textContent).toBe('SG');
    expect(
      Array.from(document.querySelectorAll('.sd-weapon-desc')).map((each) => each.textContent),
    ).toEqual(['첫 줄.', '둘째 줄.']);
    expect(screen.getByText(/시가지 적성 \+1/).closest('li')?.className).toBe('is-reached');
  });
});

describe('택틱 통계 (68.8)', () => {
  it('shows 출전률 and the 조력 count per row, ten rows then 더 보기', async () => {
    serve();
    await open('/students/101?tab=tactics');
    const rows = () => document.querySelectorAll<HTMLAnchorElement>('.sd-lookup .sd-row');
    expect(rows()).toHaveLength(10);
    const newest = rows()[0];
    expect(spoken(newest)).toContain('출전률 37개 중 12개 · 32%');
    expect(spoken(newest)).toContain('조력자로만 쓰인 택틱 3개');
    await press('더 보기');
    expect(rows()).toHaveLength(12);
    expect(
      screen.getByRole('link', { name: /이 학생이 나오는 택틱 전체 보기\(23개\)/ }),
    ).toBeTruthy();
  });

  it('lists 함께 쓰는 학생 with their counts and shares', async () => {
    serve();
    await open('/students/101?tab=tactics');
    const partners = screen.getByRole('region', { name: '함께 쓰는 학생' });
    expect(within(partners).getByText('공개 택틱 20개 기준 · 같은 택틱에 나온 횟수')).toBeTruthy();
    const links = within(partners).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/students/201',
      '/students/202',
    ]);
    expect(links[0].textContent).toContain('13개 65%');
  });

  it('shows the partners error alone with 다시 시도, and no block without a public tactic', async () => {
    serve({ 'GET /api/v1/stats/students/101/partners': () => problem(500) });
    await open('/students/101?tab=tactics');
    const partners = screen.getByRole('region', { name: '함께 쓰는 학생' });
    expect(within(partners).getByRole('button', { name: '다시 시도' })).toBeTruthy();
    expect(document.querySelectorAll('.sd-lookup .sd-row')).toHaveLength(10);
    cleanup();
    serve();
    await open('/students/102?tab=tactics');
    expect(screen.getByText('아직 이 학생이 나오는 공개 택틱이 없습니다.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: '함께 쓰는 학생' })).toBeNull();
  });
});

describe('프로필 (68.8)', () => {
  const withGifts = (changes: Partial<StudentDetail>) =>
    serve({ 'GET /api/v1/students/101': () => Response.json({ ...FORM_1, ...changes }) });

  it('lists the rows with a value and the intro as paragraphs', async () => {
    withGifts({ profile: { ...FORM_1.profile, hobby: null } });
    await open('/students/101?tab=profile');
    const labels = Array.from(document.querySelectorAll('.sd-facts dt')).map(
      (dt) => dt.textContent,
    );
    expect(labels).toEqual(['학교', '학년', '나이', '키', '생일', '성우', '디자인', '일러스트']);
    expect(screen.getByText('아비도스')).toBeTruthy();
    expect(Array.from(document.querySelectorAll('.sd-intro')).map((p) => p.textContent)).toEqual([
      '가짜 소개 첫 줄.',
      '가짜 소개 둘째 줄.',
    ]);
  });

  it('lists the gifts in one row 가장 좋아함 → 좋아함, each tile with its grade word', async () => {
    withGifts({
      favoriteGifts: [
        { id: 1, name: '선물 하나', grade: 'like', iconUrl: null },
        { id: 2, name: '선물 둘', grade: 'best', iconUrl: null },
        { id: 3, name: '선물 셋', grade: 'like', iconUrl: null },
      ],
    });
    await open('/students/101?tab=profile');
    const gifts = screen.getByRole('region', { name: '좋아하는 선물' });
    const tiles = within(gifts).getAllByRole('listitem');
    expect(tiles.map((li) => li.textContent)).toEqual([
      '선물 둘가장 좋아함',
      '선물 하나좋아함',
      '선물 셋좋아함',
    ]);
    // No face address yet (shortcut) and no gift icon: no img at all.
    expect(gifts.querySelector('img')).toBeNull();
  });

  it('shows the name alone for a taken-down picture and nothing for taken-down text', async () => {
    withGifts({ profile: { ...FORM_1.profile, intro: null } });
    await open('/students/101?tab=profile');
    expect(screen.queryByRole('region', { name: '소개' })).toBeNull();
    expect(screen.queryByRole('region', { name: '좋아하는 선물' })).toBeNull();
  });
});
