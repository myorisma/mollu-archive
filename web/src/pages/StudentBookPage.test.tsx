import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { App, routes } from '../App';
import type { Student } from '../api';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';

afterEach(() => {
  cleanup();
});

function student(id: number, name: string, changes: Partial<Student> = {}): Student {
  return {
    id,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    ...changes,
  };
}

const STUDENTS = [
  student(10, '가나', {
    releasedOn: '2021-02-04',
    school: 'Abydos',
    weaponType: 'SG',
    terrain: { street: 'a', outdoor: 'ss', indoor: 'b' },
    recruitKind: 'regular',
  }),
  student(20, '다라(수영복)', {
    releasedOn: '2023-07-01',
    role: 'special',
    aliases: ['수다라'],
    school: 'Trinity',
    weaponType: 'AR',
    terrain: { street: 's', outdoor: 'b', indoor: 'd' },
    recruitKind: 'limited',
  }),
  student(30, '마바', { releasedGlobal: false }),
];

function serve(students: () => Response | Promise<Response>, icons?: object) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': students,
    ...(icons && { 'GET /api/v1/icons': () => Response.json(icons) }),
  });
}

const list = () => Response.json({ students: STUDENTS, anyReleasedOn: true });

async function open(at = '/students') {
  const router = createMemoryRouter(routes, { initialEntries: [at] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1, name: '학생부' });
  await act(() => settle());
  return router;
}

const grid = () => screen.getByRole('list', { name: '학생 목록' });
const cards = () => within(grid()).getAllByRole('link');
/** What a screen reader reads: the text less what is hidden from it. */
function spoken(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? '';
}
const cardNames = () => cards().map(spoken);
const count = () => document.querySelector('.mys-count')?.textContent;

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
    await settle();
  });
};

describe('학생부 (direction.md 68.1)', () => {
  it('shows every student to a guest, 예정 first and marked 예정, each a link', async () => {
    serve(list);
    await open();
    expect(document.title).toBe('학생부 · 몰루 아카이브');
    expect(count()).toBe('3명 최신순');
    expect(cardNames()).toEqual(['마바, 예정', '다라(수영복)', '가나']);
    // The shared tag (direction.md 69), size s, not the pickup band.
    expect(
      [...document.querySelectorAll('.book-card .plate-tag.is-s')].map((tag) => tag.textContent),
    ).toEqual(['예정']);
    expect(document.querySelector('.book-card .portrait-badge')).toBeNull();
    expect(cards().map((link) => link.getAttribute('href'))).toEqual([
      '/students/30',
      '/students/20',
      '/students/10',
    ]);
  });

  it('sorts the 폼 a banner does not name by its other 폼 in 최신순, an unknown date last', async () => {
    // Made-up two-폼 pair: a banner names 42 only.
    const pair = [
      student(41, '사아', { linkedStudentId: 42 }),
      student(42, '사아(변신)', { linkedStudentId: 41, releasedOn: '2024-01-01' }),
      student(50, '자차'),
    ];
    serve(() => Response.json({ students: [...STUDENTS, ...pair], anyReleasedOn: true }));
    await open();
    expect(cardNames()).toEqual([
      '마바, 예정',
      '사아',
      '사아(변신)',
      '다라(수영복)',
      '가나',
      '자차',
    ]);
  });

  it('has no 보유, 보기 방식, ★순, 모집순 or 몰루로그 link', async () => {
    serve(list);
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const legends = [...panel.querySelectorAll('legend')].map((each) => each.textContent);
    expect(legends).toEqual([
      '정렬',
      '클래스',
      '공격 타입',
      '방어 타입',
      '포지션',
      '역할',
      '학교',
      '무기 종류',
      '지형 적성',
      '획득 유형',
    ]);
    const sorts = within(panel.querySelector('fieldset') as HTMLElement).getAllByRole('button');
    expect(sorts.map((each) => each.textContent)).toEqual(['최신순', '이름순']);
    expect(screen.queryByText('몰루로그에서 가져오기')).toBeNull();
  });

  it('keeps the filters and the order in the address, in place of the entry', async () => {
    serve(list);
    const router = await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    await click(within(panel).getByRole('button', { name: '이름순' }));
    await click(within(panel).getByRole('button', { name: /SPECIAL/ }));
    expect(router.state.location.search).toBe('?sort=name&class=special');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(cardNames()).toEqual(['다라(수영복)']);
    expect(count()).toBe('1명 이름순');
  });

  it('reads the filters from the address, a short alias too', async () => {
    serve(list);
    await open('/students?q=%EC%88%98%EB%8B%A4%EB%9D%BC');
    expect(cardNames()).toEqual(['다라(수영복)']);
    expect(screen.getByRole('textbox', { name: '이름 검색' })).toHaveProperty('value', '수다라');
  });

  it('writes the name as it is typed', async () => {
    serve(list);
    const router = await open();
    await act(async () => {
      fireEvent.change(screen.getByRole('textbox', { name: '이름 검색' }), {
        target: { value: '가나 ' },
      });
      await settle();
    });
    expect(router.state.location.search).toBe('?q=%EA%B0%80%EB%82%98+');
    expect(screen.getByRole('textbox', { name: '이름 검색' })).toHaveProperty('value', '가나 ');
    expect(cardNames()).toEqual(['가나']);
  });

  it('reads the address again when the menu opens the plain page', async () => {
    serve(list);
    const router = await open('/students?class=special');
    expect(cardNames()).toHaveLength(1);
    await act(() => router.navigate('/students'));
    expect(cardNames()).toHaveLength(3);
  });

  it('says when no student matches, and 필터 초기화 brings them back', async () => {
    serve(list);
    const router = await open('/students?class=special&position=back');
    expect(screen.queryByRole('list', { name: '학생 목록' })).toBeNull();
    expect(screen.getByText('조건에 맞는 학생이 없습니다.')).toBeTruthy();
    await click(screen.getByRole('button', { name: '필터 초기화' }));
    expect(router.state.location.search).toBe('');
    expect(cardNames()).toHaveLength(3);
  });

  it('shows the loading line with the filters in place, then the error with 다시 시도', async () => {
    let fail = true;
    let release: () => void = () => {};
    serve(
      () =>
        new Promise<Response>((done) => {
          release = () => done(fail ? Response.json({ title: 'down' }, { status: 500 }) : list());
        }),
    );
    const router = createMemoryRouter(routes, { initialEntries: ['/students'] });
    render(<App router={router} />);
    await screen.findByRole('heading', { level: 1, name: '학생부' });
    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
    expect(screen.getByRole('region', { name: '필터 및 정렬' })).toBeTruthy();
    await act(async () => {
      release();
      await settle();
    });
    const alert = screen.getByRole('alert');
    fail = false;
    await click(within(alert).getByRole('button', { name: '다시 시도' }));
    await act(async () => {
      release();
      await settle();
    });
    expect(cardNames()).toHaveLength(3);
  });

  it('puts an icon on every part of the type, role and 지형 적성 groups, and the emblem on 학교', async () => {
    const each = (keys: readonly string[], base: string) =>
      Object.fromEntries(keys.map((key) => [key, `/i/${base}/${key}.png`]));
    serve(list, {
      button: { subPattern: null, okPattern: null, finalPattern: null },
      type: { attack: '/i/attack.png', defense: '/i/defense.png' },
      tacticRole: each(['dealer', 'tanker', 'healer', 'supporter', 'vehicle'], 'role'),
      terrain: each(['street', 'outdoor', 'indoor'], 'terrain'),
      school: { Abydos: '/i/school/abydos.png' },
      aptitude: each(['ss', 's', 'a', 'b', 'c', 'd'], 'mood'),
    });
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const group = (legend: string) =>
      [...panel.querySelectorAll('fieldset')].find(
        (each) => each.querySelector('legend')?.textContent === legend,
      ) as HTMLElement;
    for (const legend of ['공격 타입', '방어 타입', '역할', '지형 적성']) {
      const parts = within(group(legend)).getAllByRole('button');
      expect(parts.length).toBeGreaterThan(1);
      for (const part of parts)
        expect(
          part.querySelector('.game-icon, img'),
          `${legend} ${part.textContent}`,
        ).not.toBeNull();
    }
    expect(within(group('지형 적성')).getAllByRole('button')).toHaveLength(9);
    const emblem = within(group('학교')).getByRole('button', { name: '아비도스' });
    expect(emblem.querySelector('.game-icon')?.getAttribute('style')).toContain('abydos.png');
  });

  it('shows the word alone where a 학교 or 지형 적성 picture is missing', async () => {
    serve(list);
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    expect(within(panel).getByRole('button', { name: '트리니티' }).textContent).toBe('트리니티');
    expect(within(panel).getByRole('button', { name: 'SS' }).textContent).toBe('SS');
  });

  it('offers a 학교 chip per school in the list, and filters by 학교, 무기 종류 and 획득 유형', async () => {
    serve(list);
    const router = await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const schoolGroup = [...panel.querySelectorAll('fieldset')].find(
      (each) => each.querySelector('legend')?.textContent === '학교',
    ) as HTMLElement;
    expect(
      within(schoolGroup)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['아비도스', '트리니티']);
    await click(within(panel).getByRole('button', { name: '아비도스' }));
    expect(router.state.location.search).toBe('?school=Abydos');
    expect(cardNames()).toEqual(['가나']);
    await click(within(panel).getByRole('button', { name: '아비도스' }));
    await click(within(panel).getByRole('button', { name: 'AR 돌격소총' }));
    expect(cardNames()).toEqual(['다라(수영복)']);
    await click(within(panel).getByRole('button', { name: 'AR 돌격소총' }));
    await click(within(panel).getByRole('button', { name: '통상' }));
    expect(router.state.location.search).toBe('?kind=regular');
    expect(cardNames()).toEqual(['가나']);
  });

  it('filters by 지형 적성 in its three cases and says which applies', async () => {
    serve(list);
    const router = await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const note = () => panel.querySelector('.book-note')?.textContent;
    expect(note()).toBe('지형을 고르면 그 지형의 적성으로 거릅니다.');
    // A terrain alone: S or better there.
    await click(within(panel).getByRole('button', { name: '시가지' }));
    expect(cardNames()).toEqual(['다라(수영복)']);
    expect(note()).toBe('시가지에서 S 이상');
    // One terrain at a time.
    await click(within(panel).getByRole('button', { name: '야외' }));
    expect(within(panel).getByRole('button', { name: '시가지' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    // A terrain and ranks: those ranks there.
    await click(within(panel).getByRole('button', { name: 'B' }));
    expect(router.state.location.search).toBe('?terrain=outdoor&rank=b');
    expect(cardNames()).toEqual(['다라(수영복)']);
    expect(note()).toBe('야외에서 B');
    // Ranks alone: that rank on any terrain.
    await click(within(panel).getByRole('button', { name: '야외' }));
    expect(cardNames()).toEqual(['다라(수영복)', '가나']);
    expect(note()).toBe('어느 지형이든 B');
    // The panel's 초기화 lets go of the new groups too.
    await click(within(panel).getByRole('button', { name: '초기화' }));
    expect(router.state.location.search).toBe('');
    expect(cardNames()).toHaveLength(3);
  });

  it('keeps the new groups through a reload of the address', async () => {
    serve(list);
    const router = await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    await click(within(panel).getByRole('button', { name: '야외' }));
    await click(within(panel).getByRole('button', { name: 'SS' }));
    await click(within(panel).getByRole('button', { name: 'SG 샷건' }));
    const address = `/students${router.state.location.search}`;
    expect(address).toBe('/students?weapon=SG&terrain=outdoor&rank=ss');
    cleanup();
    serve(list);
    await open(address);
    const again = screen.getByRole('region', { name: '필터 및 정렬' });
    expect(cardNames()).toEqual(['가나']);
    for (const name of ['야외', 'SS', 'SG 샷건'])
      expect(within(again).getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
    expect(again.querySelector('.book-note')?.textContent).toBe('야외에서 SS');
  });

  it('draws a long school name short, the full name its accessible name and title', async () => {
    const list = [...STUDENTS, student(40, '사차', { school: 'Tokiwadai' })];
    serve(() => Response.json({ students: list, anyReleasedOn: true }));
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const chip = within(panel).getByRole('button', { name: '토키와다이 중학교' });
    expect(spoken(chip)).toBe('토키와다이 중학교');
    expect(chip.querySelector('[aria-hidden="true"]')?.textContent).toBe('토키와다이');
    expect(chip.getAttribute('title')).toBe('토키와다이 중학교');
    expect(
      within(panel).getByRole('button', { name: '아비도스' }).getAttribute('title'),
    ).toBeNull();
  });

  it('drops an address school no student has once the list is in, in place of the entry', async () => {
    serve(list);
    const router = await open('/students?school=Sakugawa&school=Abydos');
    expect(router.state.location.search).toBe('?school=Abydos');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(cardNames()).toEqual(['가나']);
  });

  it('names the two 지형 적성 plates, the rule line their description', async () => {
    serve(list);
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const note = panel.querySelector('.book-note') as HTMLElement;
    for (const name of ['지형', '적성 등급']) {
      const plate = within(panel).getByRole('group', { name });
      expect(plate.getAttribute('aria-describedby')).toBe(note.id);
    }
  });
});
