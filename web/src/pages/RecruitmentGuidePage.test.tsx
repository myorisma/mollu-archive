import { act, cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import { fakeServer, notLoggedIn, settle, signupStatus } from '../testing/fakeServer';
import { GUIDE_SECTIONS } from './RecruitmentGuidePage';
import { ReferencesPage } from './ReferencesPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The guide as a signed-out visitor sees it: it holds no member data (plan 2026-12-22 9). */
async function openGuide() {
  const { sent } = fakeServer({
    'GET /api/v1/me': notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/guides/recruitment'] });
  render(<App router={router} />);
  await act(() => settle());
  return { router, sent };
}

const guide = () => screen.getByRole('main');

describe('/guides/recruitment (direction.md 72.8)', () => {
  it('reads without signing in and stays on its address', async () => {
    const { router, sent } = await openGuide();
    expect(router.state.location.pathname).toBe('/guides/recruitment');
    expect(screen.getByRole('heading', { level: 1, name: '모집 규칙 정리' })).toBeTruthy();
    expect(document.title).toBe('모집 규칙 정리 · 몰루 아카이브');
    // No member request: only the account check of the frame.
    expect(sent.every((request) => !request.url.includes('/me/'))).toBe(true);
  });

  it('has the lead, the meta line and the contents list of the sections in order', async () => {
    await openGuide();
    expect(
      screen.getByText('2026년 11월 10일 모집 개편 전과 후를 숫자로 정리했어요.'),
    ).toBeTruthy();
    expect(screen.getByText(/비공식 팬 정리, 기준은 공식 안내예요\.$/)).toBeTruthy();
    const contents = screen.getByRole('navigation', { name: '목차' });
    const links = within(contents).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(GUIDE_SECTIONS.map((each) => each.title));
    for (const [index, link] of links.entries()) {
      const id = GUIDE_SECTIONS[index].id;
      expect(link.getAttribute('href')).toBe(`#${id}`);
      // Each target is a section named by its h2.
      const section = document.getElementById(id);
      expect(section?.tagName).toBe('SECTION');
      expect(within(section as HTMLElement).getByRole('heading', { level: 2 }).textContent).toBe(
        GUIDE_SECTIONS[index].title,
      );
    }
  });

  it('has the sections of 72.8 in order, 한눈에 보기 first', async () => {
    await openGuide();
    const titles = within(guide())
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    // The rules now come first, the old ones after the record section.
    expect(titles).toEqual([
      '한눈에 보기',
      '11월 10일부터: 모집 스택',
      '모집 마일리지',
      '내 모집 기록에서는',
      '11월 10일 전',
      '공식 안내',
    ]);
  });

  it('compares the two rules in two cards', async () => {
    await openGuide();
    const compare = document.getElementById('compare') as HTMLElement;
    const cards = within(compare).getAllByRole('heading', { level: 3 });
    expect(cards.map((card) => card.textContent)).toEqual(['11월 10일부터', '11월 10일 전']);
    // The edge that marks the rule now goes with its card.
    expect(cards[0].parentElement?.classList.contains('is-now')).toBe(true);
    expect(cards[1].parentElement?.classList.contains('is-now')).toBe(false);
    expect(within(compare).getByText('모집 포인트 (1회 1점)')).toBeTruthy();
    expect(within(compare).getByText('★3 확정, 픽업은 50%')).toBeTruthy();
    expect(within(compare).getByText('픽업 확정')).toBeTruthy();
  });

  it('states the stacks by the Korean notices kinds, with the marks and the terms', async () => {
    await openGuide();
    const stack = document.getElementById('stack') as HTMLElement;
    expect(stack.textContent).toContain(
      '통상 스택은 픽업 모집에, 한정 스택은 특별 픽업 모집과 페스 모집에 쌓여요.',
    );
    expect(
      within(stack).getByRole('figure', { name: '스택: 100: ★3 확정 · 픽업 50%, 200: 픽업 확정' }),
    ).toBeTruthy();
    const terms = within(stack).getByRole('table');
    expect(
      within(terms)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual(['그냥 나옴', '반천장', '반천장 실패', '천장']);
    // The worked example of plan 9: 58, then the pickup on the 3rd of a 10-pull, leaves 7.
    expect(stack.textContent).toContain('스택 58에서 10회 모집');
    expect(stack.textContent).toContain('스택은 7이에요');
  });

  it('has the eight ticket marks of the mileage and the 200-pull example', async () => {
    await openGuide();
    const mileage = document.getElementById('mileage') as HTMLElement;
    expect(
      within(mileage).getByRole('figure', {
        name: '티켓을 받는 마일리지: 70, 130, 150, 170, 270, 330, 350, 370',
      }),
    ).toBeTruthy();
    expect(mileage.textContent).toContain('티켓 4장(70, 130, 150, 170)');
    expect(mileage.textContent).toContain('청휘석으로 160회');
    expect(mileage.textContent).toContain('19,200개');
  });

  it('ends 내 모집 기록에서는 with the bubbles’ two lines, then the old-rule line', async () => {
    await openGuide();
    const items = within(document.getElementById('record') as HTMLElement).getAllByRole('listitem');
    expect(items.slice(-3).map((item) => item.textContent)).toEqual([
      '바로 추가로 넣은 학생은 저장 뒤 되돌리기로 뺄 수 있어요.',
      '10회가 안 남은 티켓은 다음 기간으로 넘기거나 남은 티켓으로 보여 줘요.',
      '11월 10일 전 배너는 모집 포인트 규칙으로 보고, 스택은 계산하지 않아요.',
    ]);
  });

  it('links the two official pages in a new tab, the video as a link', async () => {
    await openGuide();
    const links = within(document.getElementById('links') as HTMLElement).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://forum.nexon.com/bluearchive/board_view?board=1018&thread=3560305',
      'https://www.youtube.com/watch?v=qWVxUMkx2Qw',
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
      expect(link.textContent).toContain('(새 탭)');
      expect(link.querySelector('svg.external-icon')).not.toBeNull();
    }
    expect(guide().querySelector('iframe, video')).toBeNull();
  });

  it('never names 리콜렉트 or 앙코르 (plan 9: the Korean notices name neither)', async () => {
    await openGuide();
    const text = `${document.title} ${guide().textContent} ${[...guide().querySelectorAll('[aria-label]')].map((each) => each.getAttribute('aria-label')).join(' ')}`;
    expect(text).toContain('페스');
    expect(text).not.toMatch(/리콜렉트|앙코르/);
  });
});

describe('/references', () => {
  it('lists the guide as a page built on the official sources', async () => {
    const router = createMemoryRouter([{ path: '/', element: <ReferencesPage /> }]);
    render(<App router={router} />);
    await act(() => settle());
    const link = screen.getByRole('link', { name: '모집 규칙 정리' });
    expect(link.getAttribute('href')).toBe('/guides/recruitment');
  });
});
