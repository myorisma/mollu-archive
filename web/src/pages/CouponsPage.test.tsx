import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Coupon, LoginGift, Me } from '../api';
import {
  fakeServer,
  heldAnswer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { doneToast } from '../testing/toasts';

// 쿠폰 (direction.md 89), with made-up codes and notices, on 2026-12-28 12:00 in Korea.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
  setCsrfCookie('coupon-token');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  cleanup();
});

const coupon = (code: string, changes: Partial<Coupon> = {}): Coupon => ({
  code,
  rewards: [{ item: 'pyroxene', amount: 300 }],
  startsAt: '2026-12-20T05:00:00Z',
  endsAt: '2026-12-31T14:59:00Z',
  sourceUrl: `https://example.test/notice/${code}`,
  pictureUrl: null,
  ...changes,
});

const gift = (title: string, changes: Partial<LoginGift> = {}): LoginGift => ({
  title,
  rewards: [{ item: 'pyroxene', amount: 100 }],
  startsAt: '2026-12-25T01:00:00Z',
  endsAt: '2027-01-07T14:59:00Z',
  sourceUrl: `https://example.test/gift/${encodeURIComponent(title)}`,
  pictureUrl: null,
  ...changes,
});

function serve(
  coupons: Coupon[] | (() => Response),
  me: Me | null = null,
  gifts: LoginGift[] | (() => Response | Promise<Response>) = [],
) {
  return fakeServer({
    'GET /api/v1/me': me ? () => Response.json(me) : notLoggedIn,
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/coupons': typeof coupons === 'function' ? coupons : () => Response.json(coupons),
    'GET /api/v1/login-gifts': typeof gifts === 'function' ? gifts : () => Response.json(gifts),
    'PUT /api/v1/me/coupons/GOOD1': () => new Response(null, { status: 204 }),
    'DELETE /api/v1/me/coupons/GOOD1': () => new Response(null, { status: 204 }),
    'PUT /api/v1/me/coupons/GONE1': () => problem(404, 'couponNotFound'),
  });
}

async function open() {
  const router = createMemoryRouter(routes, { initialEntries: ['/coupons'] });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1, name: '쿠폰' });
  await act(() => settle());
}

const cards = () => [...document.querySelectorAll<HTMLElement>('.cp-card')];
const main = () => screen.getByRole('main');

describe('/coupons for a guest', () => {
  it('lists the coupons with code, copy icon, rewards, until line and notice, and no checkbox', async () => {
    serve([
      coupon('GOOD1', {
        rewards: [
          { item: 'pyroxene', amount: 300 },
          { item: 'credit', amount: 100_000 },
        ],
      }),
    ]);
    await open();
    expect(document.title).toBe('쿠폰 · 몰루 아카이브');
    expect(within(main()).getByText('beta')).toBeTruthy();
    expect(main().textContent).toContain('로그인하면 등록한 쿠폰을 표시해 둘 수 있어요.');
    expect(within(main()).getByRole('button', { name: '로그인' })).toBeTruthy();

    const card = cards()[0] as HTMLElement;
    expect(card.querySelector('.cp-code')?.textContent).toBe('GOOD1');
    expect(within(card).getByRole('button', { name: '쿠폰 코드 복사' })).toBeTruthy();
    expect(
      [...within(card).getByRole('list', { name: '보상' }).children].map((li) => li.textContent),
    ).toEqual(['청휘석 ×300', '크레딧 ×100,000']);
    expect(card.querySelector('.cp-until')?.textContent).toBe('2026.12.31 23:59까지 · 3일 남음');
    expect(card.querySelector('.cp-until b')?.textContent).toBe('3일 남음');
    const source = within(card).getByRole('link', { name: '공지 보기 (새 탭)' });
    expect(source.getAttribute('href')).toBe('https://example.test/notice/GOOD1');
    expect(source.getAttribute('target')).toBe('_blank');
    expect(within(card).queryByRole('checkbox')).toBeNull();
    // No 회원 코드 place for a guest (89.6).
    expect(main().textContent).not.toContain('회원 코드 복사');
    expect(main().textContent).not.toContain('내 정보로 가기');
  });

  it('shows the picture whole with its alt, and the hidden CSS card without one or once it fails', async () => {
    serve([coupon('GOOD1', { pictureUrl: '/assets/coupons/picture/abc.webp' }), coupon('GOOD2')]);
    await open();
    const [withPicture, without] = cards() as [HTMLElement, HTMLElement];
    const picture = within(withPicture).getByRole('img', { name: '쿠폰 안내 그림' });
    expect(picture.getAttribute('src')).toBe('/assets/coupons/picture/abc.webp');
    expect(without.querySelector('.cp-fallback')?.getAttribute('aria-hidden')).toBe('true');
    expect(without.querySelector('.cp-fallback')?.textContent).toBe('쿠폰GOOD2');

    fireEvent.error(picture);
    expect(within(withPicture).queryByRole('img')).toBeNull();
    expect(withPicture.querySelector('.cp-fallback')).not.toBeNull();
  });

  it('says so when there is no coupon, links the official board, and keeps the how-to', async () => {
    serve([]);
    await open();
    expect(main().textContent).toContain('지금 쓸 수 있는 쿠폰이 없습니다.');
    expect(
      within(main()).getByRole('link', { name: '공식 공지 보기 (새 탭)' }).getAttribute('href'),
    ).toBe('https://forum.nexon.com/bluearchive/board_list?board=1039');
    expect(screen.getByRole('heading', { level: 2, name: '쿠폰 등록 방법' })).toBeTruthy();
  });

  it('shows the error panel and asks again on 다시 불러오기', async () => {
    let fail = true;
    serve(() => (fail ? problem(500) : Response.json([coupon('GOOD1')])));
    await open();
    expect(screen.getByRole('alert').textContent).toContain('쿠폰을 불러오지 못했습니다.');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await act(() => settle());
    expect(cards()).toHaveLength(1);
  });
});

describe('/coupons with 접속 선물 (89.11)', () => {
  const heads = () =>
    within(main())
      .queryAllByRole('heading', { level: 2 })
      .map((each) => each.textContent)
      .filter((name) => name !== '쿠폰 등록 방법');
  const section = (name: string) =>
    screen.getByRole('heading', { level: 2, name }).closest('section') as HTMLElement;

  it('draws no section head without a gift', async () => {
    serve([coupon('GOOD1')]);
    await open();
    expect(heads()).toEqual([]);
    expect(cards()).toHaveLength(1);
  });

  it('puts the gifts in their own section after 쿠폰, with picture, title, rewards, until, note and notice, and no checkbox', async () => {
    serve([coupon('GOOD1', { redeemed: false })], member(), [
      gift('새해 선물', { pictureUrl: '/assets/coupons/picture/abc.webp' }),
      gift('다른 선물'),
    ]);
    await open();
    expect(heads()).toEqual(['쿠폰', '접속 선물']);
    const [first, second] = [...section('접속 선물').querySelectorAll<HTMLElement>('.cp-card')] as [
      HTMLElement,
      HTMLElement,
    ];
    expect(
      within(first).getByRole('img', { name: '접속 선물 안내 그림' }).getAttribute('src'),
    ).toBe('/assets/coupons/picture/abc.webp');
    expect(first.querySelector('.cp-gift-title')?.textContent).toBe('새해 선물');
    expect(
      [...within(first).getByRole('list', { name: '보상' }).children].map((li) => li.textContent),
    ).toEqual(['청휘석 ×100']);
    expect(first.querySelector('.cp-until')?.textContent).toBe('2027.01.07 23:59까지 · 10일 남음');
    expect(first.textContent).toContain('기간 안에 한 번 접속하면 우편으로 와요.');
    expect(
      within(first).getByRole('link', { name: '공지 보기 (새 탭)' }).getAttribute('href'),
    ).toBe('https://example.test/gift/%EC%83%88%ED%95%B4%20%EC%84%A0%EB%AC%BC');
    expect(within(first).queryByRole('checkbox')).toBeNull();
    expect(within(first).queryByRole('button')).toBeNull();
    // Without a picture: the CSS card with 「선물」 and the title, for the eye only.
    expect(second.querySelector('.cp-fallback')?.textContent).toBe('선물다른 선물');
    expect(second.querySelector('.cp-fallback')?.getAttribute('aria-hidden')).toBe('true');
    // The outer grid's rows: the longer list's two cards and the heads.
    const grid = document.querySelector<HTMLElement>('.cp-sections');
    expect(grid?.style.getPropertyValue('--cp-cards')).toBe('2');
    expect(grid?.style.getPropertyValue('--cp-rows')).toBe('3');
  });

  it('puts 접속 선물 first with no coupon, and 쿠폰 keeps its empty line without the board link', async () => {
    serve([], null, [gift('새해 선물')]);
    await open();
    expect(heads()).toEqual(['접속 선물', '쿠폰']);
    expect(section('쿠폰').textContent).toContain('지금 쓸 수 있는 쿠폰이 없습니다.');
    expect(within(section('쿠폰')).queryByRole('link')).toBeNull();
  });

  it('shows one 불러오는 중 until both lists have answered', async () => {
    const held = heldAnswer();
    serve([coupon('GOOD1')], null, held.answer);
    await open();
    expect(within(main()).getByRole('status').textContent).toBe('불러오는 중');
    expect(cards()).toHaveLength(0);
    held.release(Response.json([gift('새해 선물')]));
    await act(() => settle());
    expect(cards()).toHaveLength(2);
  });

  it('keeps the coupons when the gifts fail, with the gift panel and its own 다시 불러오기', async () => {
    let fail = true;
    serve([coupon('GOOD1')], null, () =>
      fail ? problem(500) : Response.json([gift('새해 선물')]),
    );
    await open();
    expect(heads()).toEqual(['쿠폰', '접속 선물']);
    expect(within(section('쿠폰')).queryByRole('alert')).toBeNull();
    expect(within(section('접속 선물')).getByRole('alert').textContent).toBe(
      '접속 선물을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    fail = false;
    fireEvent.click(within(section('접속 선물')).getByRole('button', { name: '다시 불러오기' }));
    await act(() => settle());
    expect(cards()).toHaveLength(2);
  });

  it.each([
    ['a gift', [gift('새해 선물')]],
    ['no gift', []],
  ])(
    'keeps a mark made while the gifts failed through their retry answering %s',
    async (_, after) => {
      const held = heldAnswer();
      let calls = 0;
      serve([coupon('GOOD1', { redeemed: false })], member(), () =>
        ++calls === 1 ? problem(500) : held.answer(),
      );
      await open();
      fireEvent.click(screen.getByRole('checkbox', { name: '등록했어요' }));
      await act(() => settle());
      fireEvent.click(within(section('접속 선물')).getByRole('button', { name: '다시 불러오기' }));
      await act(() => settle());
      // Only the gifts wait: the coupons stay on screen, the tick with them.
      expect(screen.getByRole('checkbox', { name: '등록했어요' })).toHaveProperty('checked', true);
      expect(within(section('접속 선물')).getByRole('status').textContent).toBe('불러오는 중');
      held.release(Response.json(after));
      await act(() => settle());
      expect(screen.getByRole('checkbox', { name: '등록했어요' })).toHaveProperty('checked', true);
    },
  );

  it('keeps the same coupon card through a gifts retry answering no gift: a failed save in flight puts its box back, the focus stays', async () => {
    const gifts = heldAnswer();
    const put = heldAnswer();
    let calls = 0;
    const server = fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/signup': () => Response.json(signupStatus()),
      'GET /api/v1/coupons': () => Response.json([coupon('GOOD1', { redeemed: false })]),
      'GET /api/v1/login-gifts': () => (++calls === 1 ? problem(500) : gifts.answer()),
      'PUT /api/v1/me/coupons/GOOD1': () => put.answer(),
    });
    await open();
    const card = cards()[0];
    const box = screen.getByRole('checkbox', { name: '등록했어요' });
    fireEvent.click(within(section('접속 선물')).getByRole('button', { name: '다시 불러오기' }));
    await act(() => settle());
    fireEvent.click(box);
    box.focus();
    await act(() => settle());
    gifts.release(Response.json([]));
    await act(() => settle());
    expect(cards()[0]).toBe(card);
    expect(document.activeElement).toBe(box);
    // Still saving: a second press sends nothing.
    fireEvent.click(box);
    await act(() => settle());
    expect(server.sent.filter((each) => each.method === 'PUT')).toHaveLength(1);
    put.release(problem(500));
    await act(() => settle());
    expect(box).toHaveProperty('checked', false);
  });

  it('puts 접속 선물 with its panel first when there is no coupon and the gifts fail (89.11)', async () => {
    serve([], null, () => problem(500));
    await open();
    expect(heads()).toEqual(['접속 선물', '쿠폰']);
    expect(within(section('접속 선물')).getByRole('alert')).toBeTruthy();
    expect(section('쿠폰').textContent).toContain('지금 쓸 수 있는 쿠폰이 없습니다.');
  });

  it('keeps the gifts when the coupons fail, 쿠폰 first with its panel', async () => {
    serve(() => problem(500), null, [gift('새해 선물')]);
    await open();
    expect(heads()).toEqual(['쿠폰', '접속 선물']);
    expect(within(section('쿠폰')).getByRole('alert').textContent).toContain(
      '쿠폰을 불러오지 못했습니다.',
    );
    expect(section('접속 선물').querySelectorAll('.cp-card')).toHaveLength(1);
  });
});

describe('the how-to', () => {
  it('has three parts with iOS pressed, the web steps, and Steam saying the in-game entry is not confirmed', async () => {
    serve([]);
    await open();
    const plate = screen.getByRole('group', { name: '플랫폼' });
    const parts = within(plate).getAllByRole('button');
    expect(parts.map((part) => part.textContent)).toEqual(['iOS', '갤럭시', '스팀(PC)']);
    expect(parts.map((part) => part.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    const howTo = () => screen.getByRole('region', { name: '쿠폰 등록 방법' });
    expect(
      within(howTo())
        .getByRole('link', { name: '공식 쿠폰 등록 페이지 (새 탭)' })
        .getAttribute('href'),
    ).toBe('https://mcoupon.nexon.com/bluearchive');
    expect(howTo().textContent).not.toContain('「쿠폰」에서');

    fireEvent.click(parts[1] as HTMLElement);
    expect(howTo().textContent).toContain('「메뉴 모음」 › 「계정」 › 「쿠폰」에서');
    fireEvent.click(parts[2] as HTMLElement);
    expect(howTo().textContent).toContain(
      '게임 안에서 등록하는 경로는 공식 안내에서 확인하지 못했어요.',
    );
    expect(howTo().textContent).toContain('2026년 12월 24일 확인');
    // The checked day keeps one line (direction.md 102).
    expect(within(howTo()).getByText('2026년 12월 24일').className).toBe('nowrap');
  });
});

describe('/coupons for a member', () => {
  it("shows the member's own 회원 코드 with its copy icon", async () => {
    serve([], member({ memberCode: 'ABCDEFGHIJ123' }));
    await open();
    expect(main().textContent).toContain('내 회원 코드');
    expect(within(main()).getByRole('button', { name: '회원 코드 복사' })).toBeTruthy();
    expect(main().textContent).not.toContain('로그인하면');
  });

  it('points to 내 정보 when no 회원 코드 is saved', async () => {
    serve([], member({ memberCode: null }));
    await open();
    expect(within(main()).getByRole('link', { name: '내 정보로 가기' }).getAttribute('href')).toBe(
      '/me',
    );
  });

  it('puts the redeemed coupons last, marks and unmarks with PUT and DELETE, and toasts', async () => {
    const server = serve(
      [coupon('DONE1', { redeemed: true }), coupon('GOOD1', { redeemed: false })],
      member(),
    );
    await open();
    expect(cards().map((card) => card.querySelector('.cp-code')?.textContent)).toEqual([
      'GOOD1',
      'DONE1',
    ]);
    const [good, done] = cards() as [HTMLElement, HTMLElement];
    expect(done.textContent).toContain('등록함');
    expect(within(done).getByRole('checkbox', { name: '등록했어요' })).toHaveProperty(
      'checked',
      true,
    );
    expect(main().textContent).toContain('등록 여부는 직접 표시한 것만 남습니다.');

    const box = within(good).getByRole('checkbox', { name: '등록했어요' });
    fireEvent.click(box);
    await act(() => settle());
    const put = server.sent.find((each) => each.method === 'PUT');
    expect(put?.url).toBe('/api/v1/me/coupons/GOOD1');
    expect(put?.headers.get('X-XSRF-TOKEN')).toBe('coupon-token');
    expect(box).toHaveProperty('checked', true);
    expect(good.textContent).toContain('등록함');
    expect(doneToast()).toBe('등록함으로 표시했습니다.');
    // The card stays where it is until the next load.
    expect(cards()[0]).toBe(good);

    fireEvent.click(box);
    await act(() => settle());
    expect(server.requests()).toContain('DELETE /api/v1/me/coupons/GOOD1');
    expect(box).toHaveProperty('checked', false);
    expect(doneToast()).toBe('등록 표시를 지웠습니다.');
  });

  it('puts the box back and says why when the mark is refused', async () => {
    serve([coupon('GONE1', { redeemed: false })], member());
    await open();
    const box = screen.getByRole('checkbox', { name: '등록했어요' });
    fireEvent.click(box);
    await act(() => settle());
    expect(box).toHaveProperty('checked', false);
    expect(screen.getByRole('alert').textContent).toContain(
      '등록 표시를 저장하지 못했습니다. 기간이 끝난 쿠폰입니다.',
    );
  });

  it('sends one PUT for two presses while the first is saving', async () => {
    const held = heldAnswer();
    const server = fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/signup': () => Response.json(signupStatus()),
      'GET /api/v1/coupons': () => Response.json([coupon('GOOD1', { redeemed: false })]),
      'GET /api/v1/login-gifts': () => Response.json([]),
      'PUT /api/v1/me/coupons/GOOD1': held.answer,
    });
    await open();
    const box = screen.getByRole('checkbox', { name: '등록했어요' });
    // Both presses before the first PUT answers.
    act(() => {
      fireEvent.click(box);
      fireEvent.click(box);
    });
    await act(() => settle());
    held.release(new Response(null, { status: 204 }));
    await act(() => settle());
    expect(server.requests().filter((each) => each.startsWith('PUT '))).toHaveLength(1);
    expect(server.requests().filter((each) => each.startsWith('DELETE '))).toHaveLength(0);
    expect(box).toHaveProperty('checked', true);
  });

  it('describes each box by its coupon code', async () => {
    serve([coupon('GOOD1', { redeemed: false })], member());
    await open();
    const box = screen.getByRole('checkbox', { name: '등록했어요' });
    expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'GOOD1',
    );
  });

  it('turns a card ended once its end passes while the page is open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
    serve([coupon('GOOD1', { endsAt: '2026-12-28T03:00:10Z', redeemed: false })], member());
    await open();
    const until = () => cards()[0]?.querySelector('.cp-until') as HTMLElement;
    expect(until().classList.contains('is-ended')).toBe(false);
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(until().classList.contains('is-ended')).toBe(true);
    expect(until().textContent).toBe('2026.12.28 12:00까지종료');
  });

  it('keeps the unticked box of an ended coupon off: no request, no toast, the reason told', async () => {
    const server = serve(
      [coupon('GOOD1', { endsAt: '2026-12-28T02:59:00Z', redeemed: false })],
      member(),
    );
    await open();
    const box = screen.getByRole('checkbox', { name: '등록했어요' });
    expect(box.getAttribute('aria-disabled')).toBe('true');
    expect(box.hasAttribute('disabled')).toBe(false);
    const described = (box.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join('');
    expect(described).toBe('GOOD1 · 기간이 끝나 표시할 수 없어요');
    fireEvent.click(box);
    await act(() => settle());
    expect(box).toHaveProperty('checked', false);
    expect(server.requests().some((each) => each.startsWith('PUT '))).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(doneToast()).toBe('');
  });

  it('keeps the ticked box of an ended coupon live, so it can be unmarked', async () => {
    const server = serve(
      [coupon('GOOD1', { endsAt: '2026-12-28T02:59:00Z', redeemed: true })],
      member(),
    );
    await open();
    const box = screen.getByRole('checkbox', { name: '등록했어요' });
    expect(box.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(box);
    await act(() => settle());
    expect(server.requests()).toContain('DELETE /api/v1/me/coupons/GOOD1');
    expect(box).toHaveProperty('checked', false);
    expect(doneToast()).toBe('등록 표시를 지웠습니다.');
    // Unticked now, and ended: off.
    expect(box.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('a long reward', () => {
  it('carries its whole words in its title, for the "…" of a narrow card', async () => {
    const label = '가나다라마바사아자차카타파하가나다라마바';
    serve([coupon('GOOD1', { rewards: [{ item: 'other', amount: 20, label }] })]);
    await open();
    const reward = within(cards()[0] as HTMLElement).getByRole('listitem');
    expect(label).toHaveLength(20);
    expect(reward.getAttribute('title')).toBe(`${label} ×20`);
    // Only the words shorten: the amount is its own part.
    expect(reward.querySelector('.reward-word')?.textContent).toBe(label);
    expect(reward.querySelector('.reward-amount')?.textContent).toBe('×20');
  });
});
