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
/** The count beside the panel title (direction.md 82.2). */
const count = () => document.querySelector('.mys-panel-head .mys-total')?.textContent;
const panel = () => screen.getByRole('region', { name: '필터 및 정렬' });
const group = (legend: string) =>
  [...panel().querySelectorAll('fieldset')].find(
    (each) => each.querySelector('legend')?.textContent === legend,
  ) as HTMLElement;
const box = (name: string) => within(panel()).getByRole('combobox', { name });
/** The words of the element [box] is named by. */
const spokenLabel = (box: HTMLElement) =>
  document.getElementById(box.getAttribute('aria-labelledby') ?? '')?.textContent;

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
    await settle();
  });
};
/** Opens a dropdown group's list (82.6). */
const openBox = async (name: string) => {
  // The focus moving to it closes any other list, as in the browser.
  act(() => box(name).focus());
  await click(box(name));
  expect(box(name).getAttribute('aria-expanded')).toBe('true');
};

describe('학생부 (direction.md 68.1)', () => {
  it('shows every student to a guest, 예정 first and marked 예정, each a link', async () => {
    serve(list);
    await open();
    expect(document.title).toBe('학생부 · 몰루 아카이브');
    expect(count()).toBe('3명');
    expect(cardNames()).toEqual(['마바, 예정', '다라(수영복)', '가나']);
    // The portrait's foot band (the pickup band, 43.5 item 6), not the shared tag (user 2026-12-23).
    expect(
      [...document.querySelectorAll('.book-card .portrait-badge')].map((band) => band.textContent),
    ).toEqual(['예정']);
    expect(document.querySelector('.book-card .plate-tag')).toBeNull();
    expect(cards()[0].querySelector('.portrait-badge')).not.toBeNull();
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

  it('has no lead under the h1, and the count beside the panel title in place of the count line', async () => {
    serve(list);
    await open();
    expect(screen.queryByText(/학생을 누르면/)).toBeNull();
    expect(document.querySelector('.mys-lead, .mys-count')).toBeNull();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const head = panel.querySelector('.mys-panel-head') as HTMLElement;
    const total = within(head).getByText('3명');
    expect(total.getAttribute('aria-live')).toBe('polite');
    // Title, count, 초기화 in that order on the head row (82.2).
    await click(within(panel).getByRole('button', { name: /SPECIAL/ }));
    expect([...head.children].map((each) => each.textContent)).toEqual([
      '필터 및 정렬',
      '1명',
      '초기화',
    ]);
    // The head row is outside the groups, which scroll under it.
    expect(panel.classList).toContain('is-fixed-head');
    expect(head.nextElementSibling?.classList).toContain('mys-groups');
  });

  it('keeps the count box while loading', async () => {
    let release: () => void = () => {};
    serve(() => new Promise<Response>((done) => (release = () => done(list()))));
    const router = createMemoryRouter(routes, { initialEntries: ['/students'] });
    render(<App router={router} />);
    await screen.findByRole('heading', { level: 1, name: '학생부' });
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    expect(panel.querySelector('.mys-total')?.textContent).toBe('—명');
    await act(async () => {
      release();
      await settle();
    });
    expect(panel.querySelector('.mys-total')?.textContent).toBe('3명');
  });

  it('orders the groups as the user listed them, the last four as dropdowns, and no 보유 or ★순', async () => {
    serve(list);
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const legends = [...panel.querySelectorAll('legend')].map((each) => each.textContent);
    expect(legends).toEqual(['정렬', '모집 유형', '클래스', '공격 타입', '방어 타입', '지형 적성']);
    expect(within(panel).getAllByRole('combobox').map(spokenLabel)).toEqual([
      '학교',
      '포지션',
      '역할',
      '무기 종류',
    ]);
    // The dropdowns come after the plates.
    const lastPlate = [...panel.querySelectorAll('fieldset')].at(-1) as HTMLElement;
    for (const box of within(panel).getAllByRole('combobox'))
      expect(
        lastPlate.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    const sorts = within(panel.querySelector('fieldset') as HTMLElement).getAllByRole('button');
    expect(sorts.map((each) => each.textContent)).toEqual(['최신순', '이름순']);
    expect(screen.queryByText('몰루로그에서 가져오기')).toBeNull();
    expect(screen.queryByText('획득 유형')).toBeNull();
  });

  it('gives 통상, 한정 and 페스 the colours of 내 모집 기록, 배포 and 아카이브 the plain look', async () => {
    serve(list);
    await open();
    const kinds = within(group('모집 유형')).getAllByRole('button');
    expect(kinds.map((each) => each.textContent)).toEqual([
      '통상',
      '한정',
      '페스',
      '배포',
      '아카이브',
    ]);
    expect(
      kinds.map((each) => [...each.classList].find((c) => c.startsWith('book-recruit-')) ?? null),
    ).toEqual(['book-recruit-regular', 'book-recruit-limited', 'book-recruit-fes', null, null]);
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
    expect(count()).toBe('1명');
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

  it('puts an icon on every part of the type and 지형 적성 groups, and on the 학교 and 역할 rows', async () => {
    const each = (keys: readonly string[], base: string) =>
      Object.fromEntries(keys.map((key) => [key, `/i/${base}/${key}.png`]));
    serve(list, {
      button: { subPattern: null, okPattern: null, finalPattern: null },
      type: { attack: '/i/attack.png', defense: '/i/defense.png' },
      tacticRole: each(['dealer', 'tanker', 'healer', 'supporter', 'vehicle'], 'role'),
      terrain: each(['street', 'outdoor', 'indoor'], 'terrain'),
      school: { Abydos: '/i/school/abydos.png' },
    });
    await open();
    for (const legend of ['공격 타입', '방어 타입', '지형 적성']) {
      const parts = within(group(legend)).getAllByRole('button');
      expect(parts.length).toBeGreaterThan(1);
      for (const part of parts)
        expect(part.querySelector('.game-icon'), `${legend} ${part.textContent}`).not.toBeNull();
    }
    expect(
      within(group('지형 적성'))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['시가지', '야외', '실내']);
    await openBox('역할');
    for (const row of screen.getAllByRole('option'))
      expect(row.querySelector('.game-icon'), row.textContent ?? '').not.toBeNull();
    await openBox('학교');
    const emblem = screen.getByRole('option', { name: '아비도스' });
    expect(emblem.querySelector('.game-icon')?.getAttribute('style')).toContain('abydos.png');
    // A missing emblem leaves the word alone.
    expect(screen.getByRole('option', { name: '트리니티' }).textContent).toBe('트리니티');
  });

  it('offers a 학교 row per school in the list, and filters by 학교, 무기 종류 and 모집 유형', async () => {
    serve(list);
    const router = await open();
    await openBox('학교');
    expect(screen.getAllByRole('option').map((each) => each.textContent)).toEqual([
      '아비도스',
      '트리니티',
    ]);
    await click(screen.getByRole('option', { name: '아비도스' }));
    expect(router.state.location.search).toBe('?school=Abydos');
    expect(cardNames()).toEqual(['가나']);
    // Several picks: the list stays open.
    await click(screen.getByRole('option', { name: '트리니티' }));
    expect(box('학교').textContent).toBe('아비도스 외 1');
    expect(cardNames()).toEqual(['다라(수영복)', '가나']);
    await click(screen.getByRole('option', { name: '아비도스' }));
    await click(screen.getByRole('option', { name: '트리니티' }));
    expect(box('학교').textContent).toBe('전체');
    await openBox('무기 종류');
    await click(screen.getByRole('option', { name: 'AR 돌격소총' }));
    expect(box('무기 종류').textContent).toBe('AR');
    expect(cardNames()).toEqual(['다라(수영복)']);
    await click(screen.getByRole('option', { name: 'AR 돌격소총' }));
    await click(within(group('모집 유형')).getByRole('button', { name: '통상' }));
    expect(router.state.location.search).toBe('?kind=regular');
    expect(cardNames()).toEqual(['가나']);
  });

  it('filters 지형 적성 by the best aptitude, several terrains at once', async () => {
    serve(list);
    const router = await open();
    const terrain = (name: string) => within(group('지형 적성')).getByRole('button', { name });
    // 가나 is best outdoors (SS), 다라 in the street (S); 마바 has no aptitude.
    await click(terrain('시가지'));
    expect(cardNames()).toEqual(['다라(수영복)']);
    await click(terrain('야외'));
    expect(router.state.location.search).toBe('?terrain=street&terrain=outdoor');
    expect(cardNames()).toEqual(['다라(수영복)', '가나']);
    await click(terrain('시가지'));
    expect(cardNames()).toEqual(['가나']);
    // The panel's 초기화 lets go of the new groups too.
    await click(within(panel()).getByRole('button', { name: '초기화' }));
    expect(router.state.location.search).toBe('');
    expect(cardNames()).toHaveLength(3);
  });

  it('keeps the new groups through a reload of the address', async () => {
    serve(list);
    const router = await open();
    await click(within(group('지형 적성')).getByRole('button', { name: '야외' }));
    await openBox('무기 종류');
    await click(screen.getByRole('option', { name: 'SG 샷건' }));
    const address = `/students${router.state.location.search}`;
    expect(address).toBe('/students?terrain=outdoor&weapon=SG');
    cleanup();
    serve(list);
    await open(address);
    expect(cardNames()).toEqual(['가나']);
    expect(
      within(group('지형 적성')).getByRole('button', { name: '야외' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(box('무기 종류').textContent).toBe('SG');
  });

  it('draws a long school name short in its row and box, the full name the row name and title', async () => {
    const list = [...STUDENTS, student(40, '사차', { school: 'Tokiwadai' })];
    serve(() => Response.json({ students: list, anyReleasedOn: true }));
    await open();
    await openBox('학교');
    const row = screen.getByRole('option', { name: '토키와다이 중학교' });
    expect(spoken(row)).toBe('토키와다이 중학교');
    expect(row.querySelector('[aria-hidden="true"]')?.textContent).toBe('토키와다이');
    expect(row.getAttribute('title')).toBe('토키와다이 중학교');
    expect(screen.getByRole('option', { name: '아비도스' }).getAttribute('title')).toBeNull();
    await click(row);
    expect(box('학교').textContent).toBe('토키와다이');
  });

  it('drops an address school no student has once the list is in, in place of the entry', async () => {
    serve(list);
    const router = await open('/students?school=Sakugawa&school=Abydos');
    expect(router.state.location.search).toBe('?school=Abydos');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(cardNames()).toEqual(['가나']);
  });

  it('lets go of the grades of an older address', async () => {
    serve(list);
    const router = await open('/students?terrain=indoor&rank=b');
    // 실내 alone: nobody here is best indoors.
    expect(screen.getByText('조건에 맞는 학생이 없습니다.')).toBeTruthy();
    await click(screen.getByRole('button', { name: '필터 초기화' }));
    expect(router.state.location.search).toBe('');
    expect(within(group('지형 적성')).getAllByRole('button')).toHaveLength(3);
  });
});
