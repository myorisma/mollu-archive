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
  student(10, '가나', { releasedOn: '2021-02-04' }),
  student(20, '다라(수영복)', { releasedOn: '2023-07-01', role: 'special', aliases: ['수다라'] }),
  student(30, '마바', { releasedGlobal: false }),
];

function serve(students: () => Response | Promise<Response>) {
  return fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': students,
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
  it('shows every student to a guest, Japan-only first and marked 일본, each a link', async () => {
    serve(list);
    await open();
    expect(document.title).toBe('학생부 · 몰루 아카이브');
    expect(count()).toBe('3명 최신순');
    expect(cardNames()).toEqual(['마바, 일본', '다라(수영복)', '가나']);
    expect(cards().map((link) => link.getAttribute('href'))).toEqual([
      '/students/30',
      '/students/20',
      '/students/10',
    ]);
  });

  it('has no 보유, 보기 방식, ★순, 모집순 or 몰루로그 link', async () => {
    serve(list);
    await open();
    const panel = screen.getByRole('region', { name: '필터 및 정렬' });
    const legends = [...panel.querySelectorAll('legend')].map((each) => each.textContent);
    expect(legends).toEqual(['정렬', '클래스', '공격 타입', '방어 타입', '포지션', '역할']);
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
});
