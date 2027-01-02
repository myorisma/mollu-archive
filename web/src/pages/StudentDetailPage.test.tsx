import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { StudentDetail } from '../api';
import { fromBook } from '../studentDetail';
import {
  fakeServer,
  member,
  notLoggedIn,
  problem,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { detailStudent } from '../testing/studentDetail';

// The student detail (spec 7 "Student"; Step 12 plan A2.2, A6a, A10 W5; direction.md 68.6–68.8),
// on made-up students.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

type Routes = Parameters<typeof fakeServer>[0];

function serve(extra: Routes = {}) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students/101': () => Response.json(FORM_1),
    'GET /api/v1/students/102': () => Response.json(FORM_2),
    'GET /api/v1/students/103': () => Response.json(SWIM),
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

describe('header (68.6, 68.21)', () => {
  it('sends "‹ 학생부" to the list with its filters, also after a costume', async () => {
    serve({ 'GET /api/v1/students': () => Response.json({ students: [], anyReleasedOn: true }) });
    const router = await open('/students/101');
    await act(async () => {
      await router.navigate('/students/101', {
        state: fromBook({ key: 'k', search: '?sort=name' }),
      });
      await settle();
    });
    await click(screen.getByRole('link', { name: '가나(수영복)' }));
    await click(within(screen.getByRole('main')).getByRole('link', { name: '학생부' }));
    expect(router.state.location.pathname).toBe('/students');
    expect(router.state.location.search).toBe('?sort=name');
  });

  it('shows the name, the aliases, the grouped lines, the 폼 plate and the costumes', async () => {
    serve();
    await open('/students/101');
    expect(spoken(heading())).toBe('가나 무장');
    expect(document.title).toBe('가나(무장) · 학생부 · 몰루 아카이브');
    expect(spoken(document.querySelector('.sd-types') as HTMLElement)).toBe(
      '공격 타입 관통, 방어 타입 중장',
    );
    expect(spoken(document.querySelector('.sd-quiet') as HTMLElement)).toBe(
      '스트라이커, 탱커, FRONT 앞',
    );
    // 통상 has no tag; the terrain row names itself.
    expect(spoken(heading())).not.toContain('통상');
    const terrain = screen.getByRole('list', { name: '지형 적성' });
    expect(within(terrain).getAllByRole('listitem').map(spoken)).toEqual([
      '시가지 A',
      '야외 S',
      '실내 D',
    ]);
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

  it('puts the family name before the name on the h1 only, with the tag after it', async () => {
    serve({
      'GET /api/v1/students/7': () =>
        Response.json(
          detailStudent(7, '가나(수영복)', { familyName: '다라', recruitKind: 'limited' }),
        ),
    });
    await open('/students/7');
    expect(spoken(heading())).toBe('다라 가나 수영복, 한정');
    expect(document.querySelector('.sd-base')?.textContent).toBe('다라 가나');
    expect(document.querySelector('.sd-variant')?.textContent).toBe('수영복');
    // The document title keeps the name people search.
    expect(document.title).toBe('가나(수영복) · 학생부 · 몰루 아카이브');
  });

  it('shows the school and the club, and no club for "없음"', async () => {
    serve({
      'GET /api/v1/students/7': () =>
        Response.json(detailStudent(7, '안다', { clubName: '가짜 동아리' })),
      'GET /api/v1/students/8': () => Response.json(detailStudent(8, '안다', { clubName: '없음' })),
    });
    await open('/students/7');
    expect(spoken(document.querySelector('.sd-school-line') as HTMLElement)).toBe(
      '아비도스, 가짜 동아리',
    );
    cleanup();
    await open('/students/8');
    expect(spoken(document.querySelector('.sd-school-line') as HTMLElement)).toBe('아비도스');
  });

  it('keeps the 전신 frame with the face and a line when there is no full-body picture', async () => {
    serve({
      'GET /api/v1/students/7': () =>
        Response.json(detailStudent(7, '안다', { portraitUrl: null })),
    });
    await open('/students/7');
    const frame = document.querySelector('.sd-zoom.is-empty') as HTMLElement;
    expect(frame.textContent).toBe('전신 그림이 아직 없습니다');
    expect(frame.querySelector('img')?.getAttribute('src')).toBe('/assets/i-7.webp');
    expect(screen.queryByRole('radio', { name: '상반신' })).toBeNull();
  });

  it('marks a student not yet out in Korea with the 예정 line, and hides 내 학생 값 for it', async () => {
    serve({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/me/students': () =>
        Response.json({
          students: [{ studentId: 7, spec: { level: 1 }, updatedAt: '2026-12-01T00:00:00Z' }],
        }),
      'GET /api/v1/students/7': () =>
        Response.json(detailStudent(7, '안다', { releasedGlobal: false })),
    });
    await open('/students/7');
    // No 예정 in the h1 any more: the line under it says it, with no day when none is stored.
    expect(spoken(heading())).toBe('안다');
    expect(spoken(document.querySelector('.sd-soon') as HTMLElement)).toBe(
      '출시 예정, 한국 서버에 아직 없는 학생',
    );
    cleanup();
    serve({
      'GET /api/v1/students/7': () =>
        Response.json(
          detailStudent(7, '안다', {
            releasedGlobal: false,
            releasedOn: '2027-01-14',
            recruitKind: 'limited',
          }),
        ),
    });
    await open('/students/7');
    expect(spoken(heading())).toBe('안다, 한정');
    expect(document.querySelector('.sd-soon b')?.textContent).toBe('출시 예정 2027.01.14');
    expect(screen.queryByRole('button', { name: '내 학생 값' })).toBeNull();
  });

  it('swaps the 폼 with replace and keeps the tab; the growth state goes back to the maximum', async () => {
    serve();
    const router = await open('/students/101?tab=skill', ['/students']);
    await click(tab('능력치'));
    fireEvent.click(screen.getByRole('button', { name: '레벨 낮추기' }));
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

describe('지형 적성 faces (68.17)', () => {
  // Each picture is first loaded as an Image (usePicture); a test fails one as a 404 would.
  const images: { src: string; onerror: (() => void) | null }[] = [];
  class FakeImage {
    onerror: (() => void) | null = null;
    crossOrigin: string | null = null;
    src = '';
    constructor() {
      images.push(this);
    }
  }

  it('draws the face from GET /icons with a plain letter; without one, the letter by grade', async () => {
    serve({
      'GET /api/v1/icons': () =>
        Response.json({
          terrain: { street: null, outdoor: null, indoor: null },
          type: { attack: null, defense: null },
          role: { striker: null, special: null },
          spec: { star: null, weaponStar: null },
          startSkill: { button: null, frameHand: null, frameNext: null },
          tacticRole: { dealer: null, tanker: null, healer: null, supporter: null, vehicle: null },
          card: { roleTab: null, assist: null, digits: null, ground: null },
          common: { undo: null },
          block: { manualControl: null },
          button: { subPattern: null },
          comingSoon: {},
          gacha: {},
          school: {},
          giftGrade: {},
          terrainAptitude: { a: '/assets/apt-a.png', s: null, d: '/assets/apt-d.png' },
        }),
    });
    vi.stubGlobal('Image', FakeImage);
    await open('/students/101');
    const terrain = screen.getByRole('list', { name: '지형 적성' });
    const [street, outdoor, indoor] = within(terrain).getAllByRole('listitem');
    // The face is decoration (alt ""): the letter still says the grade.
    expect(within(terrain).getAllByRole('listitem').map(spoken)).toEqual([
      '시가지 A',
      '야외 S',
      '실내 D',
    ]);
    const face = street.querySelector('.sd-terrain-face') as HTMLElement;
    expect(face.style.getPropertyValue('--terrain-face')).toBe('url("/assets/apt-a.png")');
    expect(face.getAttribute('aria-hidden')).toBe('true');
    expect(street.querySelector('.sd-grade')?.className).toBe('sd-grade');
    expect(outdoor.querySelector('.sd-terrain-face')).toBeNull();
    expect(outdoor.querySelector('.sd-grade')?.className).toBe('sd-grade is-s');
    // A face that fails to load leaves the letter by grade.
    expect(indoor.querySelector('.sd-terrain-face')).not.toBeNull();
    act(() => {
      for (const image of images) if (image.src === '/assets/apt-d.png') image.onerror?.();
    });
    expect(indoor.querySelector('.sd-terrain-face')).toBeNull();
    expect(indoor.querySelector('.sd-grade')?.className).toBe('sd-grade is-d');
  });
});

describe('tabs (68.6)', () => {
  it('lists the four tabs, 능력치 first, and keeps the chosen one in the address with replace', async () => {
    serve();
    const router = await open('/students/101');
    expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual([
      '능력치',
      '스킬',
      '고유 무기',
      '프로필',
      '총력전·대결전',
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
    expect(tab('총력전·대결전').getAttribute('aria-selected')).toBe('true');
  });
});

describe('능력치 (68.7)', () => {
  it('starts at the maximum and lets the growth state drive the stats', async () => {
    serve();
    await open('/students/101');
    expect(stepper('레벨').value).toBe('90');
    expect(stepper('인연').value).toBe('50');
    const potential = screen.getByRole('group', { name: '능력 개방' });
    for (const name of ['체력', '공격력', '치유력']) {
      expect((within(potential).getByRole('textbox', { name }) as HTMLInputElement).value).toBe(
        '25',
      );
    }
    // The weapon line is hidden text now (68.18).
    expect(screen.getByText('고유 무기 ★4 · Lv.60').className).toBe('visually-hidden');
    expect(screen.getByRole('button', { name: '최대로' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    const before = statValue('공격력');
    await press('레벨 낮추기');
    expect(statValue('공격력')).not.toBe(before);
    expect(screen.getByRole('button', { name: '최대로' }).getAttribute('aria-disabled')).toBe(
      'false',
    );
    // Below Lv90 each potential keeps its value and only the hint says it does not count.
    await press('치유력 낮추기');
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

  it('draws no tier stepper for a slot without tiers', async () => {
    serve({
      'GET /api/v1/students/101': () =>
        Response.json({
          ...FORM_1,
          equipment: FORM_1.equipment.map((slot, i) => (i === 0 ? { ...slot, tiers: [] } : slot)),
        }),
    });
    await open('/students/101');
    expect(screen.queryByRole('textbox', { name: '모자' })).toBeNull();
    expect(document.body.textContent).not.toContain('Infinity');
  });

  it('counts the equipment tier in the stats', async () => {
    serve();
    await open('/students/101');
    const before = statValue('공격력');
    // "모자 − T2 +" (68.12): the small stepper, at its top.
    expect((screen.getByRole('textbox', { name: '모자' }) as HTMLInputElement).value).toBe('2');
    expect(screen.getByRole('button', { name: '모자 높이기' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await click(screen.getByRole('button', { name: '모자 낮추기' }));
    expect(statValue('공격력')).not.toBe(before);
    expect(screen.getByText('가짜 모자 1')).toBeTruthy();
  });

  it('shows the 애용품 only when the student has one, with its bond note', async () => {
    serve();
    await open('/students/101');
    expect(screen.queryByRole('textbox', { name: '애용품' })).toBeNull();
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
    expect(screen.getByRole('textbox', { name: '애용품' })).toBeTruthy();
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

  it('shows the error line without 다시 시도 when the stats are missing', async () => {
    serve({ 'GET /api/v1/students/101': () => Response.json({ ...FORM_1, stats: null }) });
    await open('/students/101');
    expect(screen.getByRole('alert').textContent).toBe('이 학생의 능력치 정보가 아직 없습니다.');
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
    expect(heading()).toBeTruthy();
  });
});

describe('스킬 and 고유 무기 (68.7)', () => {
  it('writes each skill range in its kind line, only where the API sends one', async () => {
    serve();
    await open('/students/101?tab=skill');
    const lines = [...document.querySelectorAll('.sd-skill-kind')].map((line) => line.textContent);
    // The EX: after its cost. The normal attack's range is already in its line below.
    expect(lines[0]).toBe('일반 공격');
    expect(lines[1]).toBe('EX 스킬코스트 3사거리 700');
    expect(lines[2]).toBe('기본 스킬');
  });

  it('follows the growth state set on 능력치 with a level stepper marked M at the top', async () => {
    serve();
    await open('/students/101?tab=skill');
    expect(screen.getByText('Lv.90 · ★5 · 고유 무기 ★4 · 인연 50')).toBeTruthy();
    // ★2 and up: 강화 is its "+" skill.
    expect(screen.getByRole('heading', { name: '가짜 강화+' })).toBeTruthy();
    expect(screen.getByText('고유 무기 ★2', { selector: '.sd-skill-plus' })).toBeTruthy();
    // "Lv. − 10 + M" (68.12): typed, then committed with Enter.
    const basic = screen.getByRole('textbox', { name: '가짜 기본 레벨' }) as HTMLInputElement;
    expect(basic.value).toBe('10');
    expect(basic.closest('.sd-skill-level')?.textContent).toContain('M');
    await act(async () => {
      fireEvent.change(basic, { target: { value: '7' } });
      fireEvent.keyDown(basic, { key: 'Enter' });
      await settle();
    });
    expect(basic.value).toBe('7');
    expect(basic.closest('.sd-skill-level')?.textContent).not.toContain('M');
    expect(screen.getByText('7초')).toBeTruthy();
    // The EX: its cost follows the level.
    expect(screen.getByText('코스트 3')).toBeTruthy();

    await click(screen.getByRole('button', { name: /능력치에서 바꾸기/ }));
    // Weapon ★1: the stars group's fifth gold star, then the first blue star.
    await click(screen.getByRole('radio', { name: '전무 1' }));
    await click(tab('스킬'));
    expect(screen.getByRole('heading', { name: '가짜 강화' })).toBeTruthy();
    // The skill level chosen before stays.
    expect(
      (screen.getByRole('textbox', { name: '가짜 기본 레벨' }) as HTMLInputElement).value,
    ).toBe('7');
    await click(tab('고유 무기'));
    expect(screen.getByText('고유 무기 · SG · ★1 Lv.30')).toBeTruthy();
    expect(screen.getByText('★2').closest('li')?.className).not.toContain('is-reached');
  });

  it('names a level stepper by the skill kind when the skill names are hidden', async () => {
    serve({
      'GET /api/v1/students/101': () =>
        Response.json({
          ...FORM_1,
          skills: FORM_1.skills.map((skill) => ({ ...skill, name: null })),
        }),
    });
    await open('/students/101?tab=skill');
    expect(screen.getByRole('button', { name: '기본 스킬 레벨 낮추기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^null / })).toBeNull();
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

describe('프로필 (68.8, 68.19)', () => {
  const withGifts = (changes: Partial<StudentDetail>) =>
    serve({ 'GET /api/v1/students/101': () => Response.json({ ...FORM_1, ...changes }) });

  it('lists the rows with a value and the intro as paragraphs', async () => {
    withGifts({ profile: { ...FORM_1.profile, hobby: null } });
    await open('/students/101?tab=profile');
    const labels = Array.from(document.querySelectorAll('.sd-facts dt')).map(
      (dt) => dt.textContent,
    );
    expect(labels).toEqual(['학년', '나이', '키', '생일', '성우', '디자인', '일러스트']);
    expect(Array.from(document.querySelectorAll('.sd-intro')).map((p) => p.textContent)).toEqual([
      '가짜 소개 첫 줄.',
      '가짜 소개 둘째 줄.',
    ]);
  });

  it('heads the facts with the school row, the club under the school only with a name', async () => {
    withGifts({ clubName: '가짜 동아리' });
    await open('/students/101?tab=profile');
    const row = () => document.querySelector('.sd-school-name') as HTMLElement;
    expect(row().textContent).toBe('학교 아비도스, 동아리 가짜 동아리');
    cleanup();
    withGifts({ clubName: '없음' });
    await open('/students/101?tab=profile');
    expect(row().textContent).toBe('학교 아비도스');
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
    const tiles = within(gifts.querySelector('.sd-gifts') as HTMLElement).getAllByRole('listitem');
    expect(tiles.map((li) => li.textContent)).toEqual([
      '선물 둘가장 좋아함',
      '선물 하나좋아함',
      '선물 셋좋아함',
    ]);
    // The legend line above the grid (68.14): each grade present, its word and count.
    expect([...gifts.querySelectorAll('.sd-gift-legend > li')].map((li) => li.textContent)).toEqual(
      ['가장 좋아함 1', '좋아함 2'],
    );
    // No face address yet (shortcut) and no gift icon: no img at all.
    expect(gifts.querySelector('img')).toBeNull();
  });

  it('puts the grade faces from GET /icons on the tiles and the legend, the word then hidden', async () => {
    serve({
      'GET /api/v1/icons': () =>
        Response.json({
          terrain: { street: null, outdoor: null, indoor: null },
          type: { attack: null, defense: null },
          role: { striker: null, special: null },
          spec: { star: null, weaponStar: null },
          startSkill: { button: null, frameHand: null, frameNext: null },
          tacticRole: { dealer: null, tanker: null, healer: null, supporter: null, vehicle: null },
          card: { roleTab: null, assist: null, digits: null, ground: null },
          common: { undo: null },
          block: { manualControl: null },
          button: { subPattern: null },
          comingSoon: {},
          gacha: {},
          school: {},
          giftGrade: { best: '/assets/g-best.webp', love: null, like: '/assets/g-like.webp' },
        }),
      'GET /api/v1/students/101': () =>
        Response.json({
          ...FORM_1,
          favoriteGifts: [
            { id: 1, name: '선물 하나', grade: 'best', iconUrl: null },
            { id: 2, name: '선물 둘', grade: 'love', iconUrl: null },
          ],
        }),
    });
    await open('/students/101?tab=profile');
    const gifts = screen.getByRole('region', { name: '좋아하는 선물' });
    const [best, love] = within(gifts.querySelector('.sd-gifts') as HTMLElement).getAllByRole(
      'listitem',
    );
    expect(best.querySelector('.sd-gift-face')?.getAttribute('src')).toBe('/assets/g-best.webp');
    // With a face the word is hidden text; without one (아주 좋아함) it shows.
    expect(best.querySelector('.visually-hidden')?.textContent).toBe(', 가장 좋아함');
    expect(love.querySelector('.sd-gift-face')).toBeNull();
    expect(love.querySelector('.sd-gift-grade')?.textContent).toBe('아주 좋아함');
    expect(gifts.querySelectorAll('.sd-gift-legend .sd-gift-face')).toHaveLength(1);
  });

  it('shows the name alone for a taken-down picture and nothing for taken-down text', async () => {
    withGifts({ profile: { ...FORM_1.profile, intro: null } });
    await open('/students/101?tab=profile');
    expect(screen.queryByRole('region', { name: '소개' })).toBeNull();
    expect(screen.queryByRole('region', { name: '좋아하는 선물' })).toBeNull();
  });
});

describe('tactic link (user 2026-12-22)', () => {
  it('links to the tactic list filtered by the student and asks for no tactic numbers', async () => {
    const server = serve();
    await open('/students/101');
    expect(
      screen.getByRole('link', { name: '이 학생이 쓰인 택틱 보기' }).getAttribute('href'),
    ).toBe('/tactics?include=101');
    expect(server.requests().some((request) => request.includes('/stats/'))).toBe(false);
  });
});

/**
 * A window [width] wide and [height] high with the student part [part] high, its 전신 frame 300px
 * of it, as jsdom draws none.
 */
function sized(width: number, height: number, part: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width,
  } as DOMRect);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(part);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
  vi.stubGlobal('innerHeight', height);
}

describe('wide screen (user 2026-12-22)', () => {
  it('opens the 전신 frame fitted to the portraitBox of the student', async () => {
    sized(1600, 1000, 600);
    // Every observed box is 400 × 600: the 전신 frame's size here.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe() {
          this.callback(
            [{ contentRect: { width: 400, height: 600 } } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
        }
        disconnect() {}
      },
    );
    serve({
      'GET /api/v1/students/101': () =>
        Response.json({
          ...FORM_1,
          portraitBox: { x: 300, y: 500, w: 400, h: 1000, centerX: 500 },
        }),
    });
    await open('/students/101');
    const img = document.querySelector('.sd-zoom img') as HTMLImageElement;
    Object.defineProperty(img, 'naturalWidth', { value: 1000 });
    Object.defineProperty(img, 'naturalHeight', { value: 2000 });
    await act(async () => {
      fireEvent.load(img);
      await settle();
    });
    // 1000 × 2000 fits as 300 × 600; the 1000px box fills 92% of the height: × 1.84.
    expect(screen.getByRole('group', { name: '전신 그림, 184%' })).toBeTruthy();
  });

  it('follows the new student part after a failed 폼 load and 다시 시도', async () => {
    sized(1600, 1000, 600);
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(node: Element) {
          observed.push(node);
        }
        disconnect() {}
      },
    );
    let fail = false;
    serve({
      'GET /api/v1/students/102': () =>
        fail ? Response.json({}, { status: 500 }) : Response.json(FORM_2),
    });
    await open('/students/101');
    fail = true;
    await click(
      within(screen.getByRole('group', { name: '폼' })).getByRole('link', { name: /폼 2/ }),
    );
    fail = false;
    await click(screen.getByRole('button', { name: '다시 시도' }));
    const part1 = document.querySelector('.sd-part1');
    expect(part1).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    // The observer follows the part drawn after the retry, not the one the error took away.
    expect(observed.filter((node) => node.classList.contains('sd-part1')).at(-1)).toBe(part1);
  });

  it('draws 능력치 beside the tabs from 96rem, the tabs starting at 스킬', async () => {
    sized(1600, 1000, 600);
    await openServed('/students/101');
    expect(document.querySelector('.sd')?.classList.contains('is-wide')).toBe(true);
    expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual([
      '스킬',
      '고유 무기',
      '프로필',
      '총력전·대결전',
    ]);
    expect(tab('스킬').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: '능력치' })).toBeTruthy();
    // 능력치 is in view: no growth line pointing to it.
    expect(screen.queryByRole('button', { name: /능력치에서 바꾸기/ })).toBeNull();
    // The 전신 frame only (68.17): no 상반신 | 전신 switch.
    expect(screen.queryByRole('radio', { name: '전신' })).toBeNull();
    expect(screen.getByRole('group', { name: '전신 그림, 100%' })).toBeTruthy();
  });

  it('fixes the student part, with the back link in it, only while 15rem of frame fits', async () => {
    // The rest of the part is 300px: it needs 300 + 240 + 48 = 588px of window.
    sized(1600, 588, 600);
    await openServed('/students/101');
    const part1 = document.querySelector('.sd-part1') as HTMLElement;
    expect(part1.classList.contains('is-sticky')).toBe(true);
    expect(within(part1).getByRole('link', { name: '학생부' })).toBeTruthy();
    cleanup();
    sized(1600, 587, 600);
    await openServed('/students/101');
    expect(document.querySelector('.sd-part1')?.classList.contains('is-sticky')).toBe(false);
  });

  it('lets go of the fixed part when a 폼 swap makes the identity block taller', async () => {
    sized(1600, 588, 600);
    const observed: Element[] = [];
    const callbacks: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          callbacks.push(callback);
        }
        observe(node: Element) {
          observed.push(node);
        }
        disconnect() {}
      },
    );
    await openServed('/students/101');
    const part1 = document.querySelector('.sd-part1') as HTMLElement;
    expect(part1.classList.contains('is-sticky')).toBe(true);
    // The identity block is followed, since the fixed part keeps its own height.
    expect(observed).toContain(part1.querySelector('.sd-identity'));
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(700);
    await click(
      within(screen.getByRole('group', { name: '폼' })).getByRole('link', { name: /폼 2/ }),
    );
    act(() => {
      const entry = { contentRect: { width: 400, height: 600 } } as ResizeObserverEntry;
      for (const callback of callbacks) callback([entry], {} as ResizeObserver);
    });
    expect(part1.classList.contains('is-sticky')).toBe(false);
  });

  it('keeps the tabs alone below 96rem', async () => {
    sized(1400, 1000, 600);
    await openServed('/students/101');
    expect(document.querySelector('.sd')?.classList.contains('is-wide')).toBe(false);
    expect(tab('능력치').getAttribute('aria-selected')).toBe('true');
  });
});

async function openServed(at: string) {
  serve();
  return open(at);
}
