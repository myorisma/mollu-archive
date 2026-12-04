import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyTacticItem } from '../api';
import { myTacticItem } from '../testing/myTacticFixtures';
import { MyTacticCard, shownScore } from './MyTacticCard';
import { slotIndex } from './tactic/PartyPreview';

// The My tactics card v7 (direction.md 5.8 "내 택틱"; spec 7, 14 item 69).

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function draw(changes: Partial<MyTacticItem> = {}) {
  render(
    <ul>
      <MyTacticCard item={myTacticItem(changes)} />
    </ul>,
  );
  return screen.getByRole('listitem');
}

const link = () => screen.getByRole('link');

/** An Image that fails at once, as a gone file does, so usePicture drops the address. */
class FailingImage {
  onerror: (() => void) | null = null;
  crossOrigin = '';
  set src(_value: string) {
    queueMicrotask(() => this.onerror?.());
  }
}

describe('MyTacticCard', () => {
  it('draws the three lines, and a screen reader hears the Korean difficulty', () => {
    draw();
    const top = document.querySelector('.ig-top') as HTMLElement;
    expect(within(top).getByText('시험 보스')).toBeTruthy();
    const word = within(top).getByText('TORMENT');
    expect(word.getAttribute('lang')).toBe('en');
    expect(word.getAttribute('aria-hidden')).toBe('true');
    expect(within(top).getByText('토먼트').className).toBe('visually-hidden');
    // The party count is one unit: the tick, the number, "파티".
    expect(top.querySelector('.pc')?.textContent).toBe('2 파티');
    // The difficulty and the count wrap together, after the boss name.
    const rank = top.querySelector('.ig-rank') as HTMLElement;
    expect([...rank.children].map((part) => part.className)).toEqual([
      'ig-diff',
      'visually-hidden',
      'pc',
    ]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('내 시험 택틱 1');
    const meta = document.querySelector('.ig-meta') as HTMLElement;
    expect(meta.querySelector('.ig-type')?.textContent).toBe('신비');
    expect(meta.querySelector('.ig-type')?.className).toContain('is-blue');
    expect(meta.querySelector('.ig-terrain')?.textContent).toBe('시가지');
    expect(meta.querySelector('.ig-score')?.textContent).toBe('점수 47,316,210');
  });

  it('is one link to the read page, named by its text, with the popup button beside it', () => {
    const item = draw();
    expect(link().getAttribute('href')).toBe('/tactics/M1');
    expect(link().className).toBe('mine-link');
    // The English word is drawn only; the name says the Korean one.
    expect(screen.getByRole('link', { name: /^시험 보스 토먼트 2 파티 내 시험 택틱 1/ })).toBe(
      link(),
    );
    const popup = within(item).getByRole('button', {
      name: '팝업 창으로 보기: 내 시험 택틱 1 (새 창에서 열림)',
    });
    expect(link().contains(popup)).toBe(false);
    expect(popup.parentElement).toBe(item);
    expect(popup.className).toBe('popup-button is-icon-only mine-popup');
  });

  it('names an untitled card by "(제목 없음)"', () => {
    draw({ title: '  ' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('(제목 없음)');
    expect(
      screen.getByRole('button', { name: '팝업 창으로 보기: (제목 없음) (새 창에서 열림)' }),
    ).toBeTruthy();
  });

  it('shows the score as written, and leaves it out when there is none', () => {
    draw({ score: '4006+' });
    expect(document.querySelector('.ig-score')?.textContent).toBe('점수 4006+');
    cleanup();
    draw({ score: null });
    expect(document.querySelector('.ig-score')).toBeNull();
    expect(screen.queryByText('점수')).toBeNull();
    cleanup();
    draw({ score: ' ' });
    expect(document.querySelector('.ig-score')).toBeNull();
    expect(shownScore(undefined)).toBeNull();
  });

  it('marks a hidden tactic, and no other', () => {
    draw({ hidden: true });
    expect(document.querySelector('.ig-top .ig-hidden')?.textContent).toBe('숨김');
    cleanup();
    draw();
    expect(document.querySelector('.ig-hidden')).toBeNull();
  });

  it('puts the boss picture on its face point and the lobby background behind it', () => {
    draw();
    const boss = document.querySelector('img.ig-boss') as HTMLImageElement;
    expect(boss.getAttribute('src')).toBe('/assets/bosses/banner-insane/e2e-boss.png');
    expect(boss.getAttribute('alt')).toBe('');
    expect(boss.style.getPropertyValue('--fx')).toBe('25');
    expect(boss.style.getPropertyValue('--fy')).toBe('60');
    expect(boss.style.getPropertyValue('--s')).toBe('1');
    expect(document.querySelector('.ig-none')).toBeNull();
    const background = document.querySelector('.ig-bg') as HTMLElement;
    expect(background.className).toBe('ig-bg');
    expect(background.style.backgroundImage).toContain(
      '/assets/bosses/lobby-bg/e2e-boss/street.png',
    );
  });

  it('draws a close-up picture at its own scale', () => {
    draw({
      boss: {
        ...myTacticItem().boss,
        portraitFace: { x: 36, y: 62, scale: 0.75 },
      },
    });
    const boss = document.querySelector('img.ig-boss') as HTMLImageElement;
    expect(boss.style.getPropertyValue('--fx')).toBe('36');
    expect(boss.style.getPropertyValue('--s')).toBe('0.75');
  });

  it('draws the CSS stand-ins when the pictures have no address', () => {
    draw({
      boss: { key: 'e2e-boss', name: '시험 보스', portraitFace: { x: 50, y: 50, scale: 1 } },
      terrain: 'outdoor',
    });
    expect(document.querySelector('img.ig-boss')).toBeNull();
    const none = document.querySelector('.ig-none') as HTMLElement;
    expect(none.textContent).toBe('시험 보스');
    expect(none.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(document.querySelector('.ig-bg')?.className).toBe('ig-bg is-fallback is-outdoor');
  });

  it('draws the CSS stand-ins when a picture fails to load', async () => {
    vi.stubGlobal('Image', FailingImage);
    draw();
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('.ig-bg')?.className).toBe('ig-bg is-fallback is-street');
    fireEvent.error(document.querySelector('img.ig-boss') as HTMLImageElement);
    expect(document.querySelector('img.ig-boss')).toBeNull();
    expect(document.querySelector('.ig-none')?.textContent).toBe('시험 보스');
  });

  it('previews party 1: strikers then specials in slot order, glow and 조력자, no star or role', () => {
    draw();
    const party = document.querySelector('.mine-party') as HTMLElement;
    const board = party.querySelector('.fboard') as HTMLElement;
    expect(board.getAttribute('aria-hidden')).toBe('true');
    const cards = [...board.querySelectorAll('.fcard')];
    expect(cards.map((card) => card.getAttribute('data-type'))).toEqual([
      'explosion',
      'pierce',
      'mystic',
    ]);
    // 시작 스킬: 10002 first, 20001 second, both in hand; 10001 is not picked.
    expect(cards.map((card) => card.className)).toEqual([
      'fcard',
      'fcard is-hand',
      'fcard is-hand',
    ]);
    expect(cards[1].querySelector('.fcard-assist')).toBeTruthy();
    expect(cards[0].querySelector('.fcard-assist')).toBeNull();
    expect(board.querySelector('.fcard-stars, .fcard-role, .fcard-label')).toBeNull();
    expect(board.querySelectorAll('.fgroup')).toHaveLength(2);
    // No ids: the same preview may repeat on a page.
    expect(party.querySelector('[id]')).toBeNull();
    expect(party.textContent).toContain('파티1 학생10001, 학생10002(조력자), 학생20001');
  });

  it('adds "+N" for the other parties', () => {
    draw({ partyCount: 4 });
    const more = document.querySelector('.more-parties') as HTMLElement;
    expect(more.textContent).toBe('+3파티 3개 더');
    expect(within(more).getByText('+3').getAttribute('aria-hidden')).toBe('true');
    cleanup();
    draw({ partyCount: 1 });
    expect(document.querySelector('.more-parties')).toBeNull();
    expect(document.querySelector('.pc')?.textContent).toBe('1 파티');
  });

  it('says so in a box when party 1 has nobody, the "+N" after it', () => {
    draw({ preview: { members: [], startSkills: [] }, partyCount: 3 });
    const party = document.querySelector('.mine-party') as HTMLElement;
    expect(party.querySelector('.fboard')).toBeNull();
    expect(within(party).getByText('파티1에 아직 학생이 없습니다.').className).toBe('party-none');
    expect(party.querySelector('.more-parties')?.textContent).toBe('+2파티 2개 더');
    cleanup();
    draw({ preview: { members: [], startSkills: [] }, partyCount: 0 });
    expect(document.querySelector('.pc')?.textContent).toBe('0 파티');
    expect(screen.getByText('파티1에 아직 학생이 없습니다.')).toBeTruthy();
    expect(document.querySelector('.more-parties')).toBeNull();
  });

  it('reads the slots numbered from 1, strikers 1 to 4 and specials 5 and 6', () => {
    expect([1, 4, 5, 6].map(slotIndex)).toEqual([0, 3, 4, 5]);
    expect([0, 7, 1.5, -1].map(slotIndex)).toEqual([-1, -1, -1, -1]);
  });

  it('opens the popup window of the read page, and the same window again', () => {
    const window1 = { closed: false, focus: vi.fn() };
    const open = vi.fn(() => window1);
    vi.stubGlobal('open', open);
    draw();
    const popup = screen.getByRole('button', { name: /^팝업 창으로 보기/ });
    fireEvent.click(popup);
    fireEvent.click(popup);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      '/tactics/M1/popup',
      'tactic-M1',
      'popup,width=520,height=800',
    );
    expect(window1.focus).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers a new tab when the browser blocks the window', () => {
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    draw();
    fireEvent.click(screen.getByRole('button', { name: /^팝업 창으로 보기/ }));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('브라우저가 팝업 창을 막았습니다. 새 탭에서 팝업 창 열기');
    const tab = within(alert).getByRole('link', { name: '새 탭에서 팝업 창 열기' });
    expect(tab.getAttribute('href')).toBe('/tactics/M1/popup');
    expect(tab.getAttribute('target')).toBe('_blank');
  });

  it('with likes, has the like mark after the party preview, inside the link (5.9)', () => {
    render(
      <ul>
        <MyTacticCard item={myTacticItem()} likes={128} />
      </ul>,
    );
    const item = screen.getByRole('listitem');
    expect(within(item).queryByRole('button')).toBeNull();
    const mark = item.querySelector('.mine-likes') as HTMLElement;
    expect(mark.textContent).toBe('좋아요 128');
    expect(within(mark).getByText('좋아요', { exact: false }).className).toBe('visually-hidden');
    expect(link().contains(mark)).toBe(true);
    // Right of the preview plate on its row (the stylesheet moves it to the corner when narrow).
    expect(mark.parentElement?.className).toBe('ig-party');
    expect(mark.previousElementSibling?.className).toBe('mine-party');
    // Without the game heart, the drawn filled heart.
    expect(mark.querySelector('svg.react-icon path')?.getAttribute('fill')).toBe('currentColor');
  });

  it('shows no like mark without likes, and 0 likes as 0', () => {
    draw();
    expect(document.querySelector('.mine-likes')).toBeNull();
    cleanup();
    render(
      <ul>
        <MyTacticCard item={myTacticItem()} likes={0} />
      </ul>,
    );
    expect(document.querySelector('.mine-likes')?.textContent).toBe('좋아요 0');
  });
});
