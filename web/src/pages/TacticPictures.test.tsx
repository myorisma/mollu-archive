import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticDocument, TacticPicture, TacticResponse } from '../api';
import { fakeServer, notLoggedIn, settle } from '../testing/fakeServer';
import { EXAMPLE, tacticResponse } from '../testing/tacticFixtures';

// The card pictures on the read side (plan 2026-12-08-card-pictures 5.1–5.3; direction.md 32.10
// "Read card"): a small "그림" button in the card's 시점 row; an in-page dialog on the read screen,
// a new window from the popup and the preview.

const ID = 'tc_pictures';

const STORED: TacticPicture = {
  url: '/assets/user/card-pictures/a.webp',
  thumbUrl: '/assets/user/card-pictures/thumb/a.webp',
  width: 1600,
  height: 900,
  stored: true,
};

/** The example with picture [id] on its first card (s1, 코스트 6.5). */
function withPicture(id: string): TacticDocument {
  const document = structuredClone(EXAMPLE);
  const first = document.parties[0]?.steps[0];
  if (first?.kind !== 'card') throw new Error('the example starts with a card');
  first.picture = { id };
  return document;
}

function read(changes: Partial<TacticResponse>, path = `/tactics/${ID}`) {
  fakeServer({
    'GET /api/v1/me': notLoggedIn,
    [`GET /api/v1/tactics/${ID}`]: () =>
      Response.json(tacticResponse({ publicId: ID, ...changes })),
  });
  render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);
  return settle();
}

const firstCard = () => document.querySelector('#card-s1') as HTMLElement;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the read screen', () => {
  it('opens the picture in a dialog from the card’s 그림 button, and Esc closes it', async () => {
    const tactic = tacticResponse().tactic;
    await read({
      tactic: { ...tactic, document: withPicture('p_1') },
      pictures: { p_1: STORED },
    });
    const button = within(firstCard()).getByRole('button', { name: '그림 · 코스트 6.5' });
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(within(document.querySelector('#card-s2') as HTMLElement).queryByText('그림')).toBe(
      null,
    );
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: '카드 그림' });
    const image = within(dialog).getByRole('img', { name: '카드 그림 · 6.5' });
    expect(image.getAttribute('src')).toBe(STORED.url);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent(dialog, new Event('cancel'));
    expect(screen.queryByRole('dialog')).toBe(null);
  });

  it('says 그림을 올리는 중 for a picture not stored yet, and nothing for one it does not have', async () => {
    const tactic = tacticResponse().tactic;
    const doc = withPicture('p_1');
    const second = doc.parties[0]?.steps[1];
    if (second?.kind === 'card') second.picture = { id: 'p_gone' };
    await read({
      tactic: { ...tactic, document: doc },
      pictures: { p_1: { ...STORED, stored: false } },
    });
    expect(within(firstCard()).getByText('그림을 올리는 중')).toBeTruthy();
    expect(within(firstCard()).queryByRole('button', { name: /^그림/ })).toBe(null);
    const card = document.querySelector('#card-s2') as HTMLElement;
    expect(within(card).queryByText(/그림/)).toBe(null);
  });
});

describe('the popup', () => {
  it('opens the picture in a new window with no opener, sized to it within the screen', async () => {
    const tactic = tacticResponse().tactic;
    await read(
      { tactic: { ...tactic, document: withPicture('p_1') }, pictures: { p_1: STORED } },
      `/tactics/${ID}/popup`,
    );
    const link = within(firstCard()).getByRole('link', { name: /^그림 · 코스트 6\.5/ });
    expect(link.getAttribute('href')).toBe(STORED.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.textContent).not.toContain('↗');
    expect(link.firstElementChild?.matches('svg.external-icon[aria-hidden="true"]')).toBe(true);
    expect(link.hasAttribute('aria-haspopup')).toBe(false);

    const opened = { opener: {} as unknown, location: { href: '' } };
    const open = vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window);
    vi.spyOn(window.screen, 'availWidth', 'get').mockReturnValue(1280);
    vi.spyOn(window.screen, 'availHeight', 'get').mockReturnValue(720);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(open).toHaveBeenCalledWith('', '_blank', 'popup,width=1280,height=720');
    expect(opened.opener).toBe(null);
    expect(opened.location.href).toBe(STORED.url);
    expect(click.defaultPrevented).toBe(true);
  });

  it('leaves the link to open a tab when the window is blocked', async () => {
    const tactic = tacticResponse().tactic;
    await read(
      { tactic: { ...tactic, document: withPicture('p_1') }, pictures: { p_1: STORED } },
      `/tactics/${ID}/popup`,
    );
    const link = within(firstCard()).getByRole('link', { name: /^그림/ });
    vi.spyOn(window, 'open').mockReturnValue(null);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
  });
});

// The author is told about a removed card picture (design standard 60; spec 11.4).

const REMOVAL = {
  count: 1,
  reason: '저작권 침해 신고',
  removedAt: '2026-12-14T05:30:00Z',
  pictureIds: ['p_gone'],
};

describe('the removal notice on the read screen', () => {
  it('tells the author, in three lines, after the hide notice', async () => {
    const tactic = tacticResponse().tactic;
    await read({
      mine: true,
      hidden: true,
      hiddenReason: '부적절한 그림',
      tactic: { ...tactic, document: withPicture('p_gone') },
      pictureRemovals: [REMOVAL],
    });
    const [, notice] = screen.getAllByRole('note');
    expect(notice.textContent).toContain(
      '관리자가 카드 그림 1장을 지웠습니다. 다른 사람에게는 그림 없이 보입니다.',
    );
    const lines = [...notice.querySelectorAll('.read-notice-reason')];
    expect(lines.map((line) => line.textContent)).toEqual([
      '지운 이유: 저작권 침해 신고',
      '권리가 있다면 molluarchive.app@gmail.com으로 다시 게시를 요청할 수 있습니다.',
    ]);
    const mail = within(notice).getByRole('link', { name: 'molluarchive.app@gmail.com' });
    expect(mail.getAttribute('href')).toBe('mailto:molluarchive.app@gmail.com');
    expect(mail.className).toBe('nowrap');
  });

  it('counts every picture of two removals and joins their reasons', async () => {
    await read({
      mine: true,
      pictureRemovals: [
        { ...REMOVAL, pictureIds: ['a', 'b'], count: 2, reason: '저작권 침해 신고' },
        { ...REMOVAL, pictureIds: ['c'], reason: '부적절한 그림' },
      ],
    });
    const notice = screen.getByRole('note');
    expect(notice.textContent).toContain('관리자가 카드 그림 3장을 지웠습니다.');
    expect(notice.textContent).toContain('지운 이유: 저작권 침해 신고 · 부적절한 그림');
  });

  it('shows a copy of the tactic the same way', async () => {
    await read({
      mine: true,
      forkedFrom: { publicId: 'orig', title: '원본', authorName: '누군가', available: true },
      pictureRemovals: [REMOVAL],
    } as Partial<TacticResponse>);
    expect(screen.getByRole('note').textContent).toContain('카드 그림 1장을 지웠습니다');
  });

  it('shows nothing to a reader who is not the author', async () => {
    await read({ mine: false });
    expect(screen.queryByRole('note')).toBe(null);
    expect(screen.queryByText(/지웠습니다/)).toBe(null);
  });

  it('puts a pending span where the removed picture was, and only on its card', async () => {
    const tactic = tacticResponse().tactic;
    const doc = withPicture('p_gone');
    await read({
      mine: true,
      tactic: { ...tactic, document: doc },
      pictureRemovals: [REMOVAL],
    });
    const span = within(firstCard()).getByText('관리자가 지운 그림');
    expect(span.className).toBe('card-picture is-pending');
    expect(within(firstCard()).queryByRole('button', { name: /^그림/ })).toBe(null);
    const other = document.querySelector('#card-s2') as HTMLElement;
    expect(within(other).queryByText('관리자가 지운 그림')).toBe(null);
  });
});
