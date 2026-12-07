import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account';
import { readPreviewOnLoad, turnPreviewOff } from '../siteFrame';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
} from '../testing/fakeServer';
import { GUEST_HINT } from './SiteFrameParts';
import { SiteLayout } from './SiteLayout';

// The new frame, 3안 (direction.md 31), as this device's preview draws it while the switch is off.

beforeEach(() => {
  window.history.replaceState(null, '', '/?preview=layout');
  readPreviewOnLoad();
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  turnPreviewOff();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

function renderAt(path: string, heading = <h1>본문</h1>) {
  render(
    <AccountProvider>
      <SiteLayout path={path}>{heading}</SiteLayout>
    </AccountProvider>,
    { wrapper: MemoryRouter },
  );
  return document.querySelector('.frame-side') as HTMLElement;
}

/** The names of each list of a navigation: a named group's, or null for the top items. */
const lists = (nav: HTMLElement) =>
  [...nav.querySelectorAll('ul')].map((list) => {
    const labelId = list.getAttribute('aria-labelledby');
    return [
      labelId ? document.getElementById(labelId)?.textContent : null,
      ...[...list.querySelectorAll('a')].map((link) => link.textContent),
    ];
  });

const TOP = [null, '홈', '미래시', '학생부', '쿠폰'];
const RAIDS = ['총력전·대결전', '시즌·보스 정보', '택틱'];
const STORY = ['스토리', '메인 스토리', '이벤트 스토리'];
const OFFICE = [
  '나의 집무실',
  '내 택틱',
  '내 학생',
  '내 모집 기록',
  '내 총력전/대결전 기록',
  '내 정보',
];

function memberAt(
  path: string,
  logout: () => Response = () => new Response(null, { status: 204 }),
) {
  setCsrfCookie('frame-token');
  fakeServer({ 'GET /api/v1/me': () => Response.json(member()), 'POST /logout': logout });
  return renderAt(path);
}

describe('the new frame', () => {
  it('has the sidebar between the skip link and the page, outside the footer', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    expect(document.querySelector('.site-frame')).not.toBeNull();
    expect(document.querySelector('.site-framed')).toBeNull();
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole('link', { name: '본문으로 건너뛰기' }), side)).toBe(true);
    expect(follows(side, screen.getByRole('main'))).toBe(true);
    expect(screen.getByRole('contentinfo').contains(side)).toBe(false);
    expect(within(side).getByRole('link', { name: '몰루 아카이브' })).toBeTruthy();
  });

  it("gives a guest the regrouped menu and the foot's hint and 로그인, no 나의 집무실", async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    await within(foot).findByRole('button', { name: '로그인' });

    expect(lists(within(side).getByRole('navigation', { name: '사이트' }))).toEqual([
      TOP,
      RAIDS,
      STORY,
    ]);
    expect(within(foot).getByText(GUEST_HINT)).toBeTruthy();
    expect(within(side).queryByText('나의 집무실')).toBeNull();
    expect(within(foot).getByRole('button', { name: '다크 모드' })).toBeTruthy();
  });

  it("gives a member 나의 집무실 and the foot's name and 로그아웃, no 로그인", async () => {
    const side = memberAt('/me/tactics');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    await within(foot).findByRole('button', { name: '로그아웃' });

    expect(lists(within(side).getByRole('navigation', { name: '사이트' }))).toEqual([
      TOP,
      RAIDS,
      STORY,
      OFFICE,
    ]);
    expect(within(foot).getByText('테스트선생 선생님')).toBeTruthy();
    expect(within(foot).queryByRole('button', { name: '로그인' })).toBeNull();
    expect(within(foot).queryByText(GUEST_HINT)).toBeNull();
    expect(side.querySelector('[aria-current="page"]')?.textContent).toBe('내 택틱');
  });

  it('draws no account place while the account loads', () => {
    fakeServer({ 'GET /api/v1/me': () => new Promise<Response>(() => {}) });
    const side = renderAt('/terms');
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    expect(lists(side)).toEqual([TOP, RAIDS, STORY]);
    expect(
      within(foot)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['다크 모드', '끄기']);
  });

  it('shows a failed logout in a band under the account row, in the foot', async () => {
    const side = memberAt('/terms', () => problem(500));
    const foot = side.querySelector('.frame-foot') as HTMLElement;
    fireEvent.click(await within(foot).findByRole('button', { name: '로그아웃' }));

    const alert = await within(foot).findByRole('alert');
    expect(alert.textContent).toBe(
      '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(alert.previousElementSibling?.className).toBe('frame-account');
  });

  it('marks the item of /raids, named 시즌·보스 정보, and its group', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/raids');
    const current = side.querySelector('[aria-current="page"]') as HTMLElement;
    expect(current.textContent).toBe('시즌·보스 정보');
    expect(current.closest('.frame-nav-group')?.hasAttribute('data-current')).toBe(true);
  });

  it('has the preview note, whose 끄기 brings the old frame back', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    const note = side.querySelector('.frame-preview') as HTMLElement;
    expect(note.textContent).toBe('미리 보기끄기');

    act(() => {
      fireEvent.click(within(note).getByRole('button', { name: '끄기' }));
    });

    expect(document.querySelector('.site-frame')).toBeNull();
    expect(document.querySelector('.site-framed')).not.toBeNull();
    expect(localStorage.getItem('mollu-archive.preview-layout')).toBeNull();
    // The button is gone with the frame: the focus goes to the page, as the h1 here cannot take it.
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('gives the h1 the focus after 끄기 when it can take it', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms', <h1 tabIndex={-1}>본문</h1>);
    act(() => {
      fireEvent.click(within(side).getByRole('button', { name: '끄기' }));
    });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '본문' }));
  });

  it('is a landmark holding the logo, the menu and the foot', () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    const side = renderAt('/terms');
    expect(screen.getByRole('complementary', { name: '사이드 메뉴' })).toBe(side);
    expect(within(side).getByRole('link', { name: '몰루 아카이브' })).toBeDefined();
    expect(within(side).getByRole('navigation', { name: '사이트' })).toBeDefined();
    expect(side.querySelector('.frame-foot')).not.toBeNull();
  });
});
