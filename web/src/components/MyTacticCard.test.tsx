import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyTacticItem } from '../api';
import { myTacticItem } from '../testing/myTacticFixtures';
import { MyTacticCard } from './MyTacticCard';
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
    { wrapper: MemoryRouter },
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
    // The boss view (direction.md 64.1): the armor's name, heard with "방어 타입".
    expect(meta.querySelector('.ig-type')?.textContent).toBe('방어 타입 특수');
    expect(meta.querySelector('.ig-type')?.className).toContain('is-blue');
    expect(meta.querySelector('.ig-terrain')?.textContent).toBe('시가지');
    expect(meta.querySelector('.ig-score')?.textContent).toBe('점수 47,316,210');
  });

  it('is one link to the read page, named by its text, and has no other control', () => {
    const item = draw();
    expect(link().getAttribute('href')).toBe('/tactics/M1');
    expect(link().className).toBe('mine-link');
    // The English word is drawn only; the name says the Korean one.
    expect(screen.getByRole('link', { name: /^시험 보스 토먼트 2 파티 내 시험 택틱 1/ })).toBe(
      link(),
    );
    // The popup button is gone (2026-12-05): the card is the tactic list's card.
    expect(within(item).queryByRole('button')).toBeNull();
    expect([...item.children]).toEqual([link()]);
    expect(item.className).toBe('mine-item');
  });

  it.each([
    ['private', '비공개', 'muted'],
    ['link', '링크 공유', 'info'],
    ['public', '전체 공개', 'good'],
  ] as const)('tags a %s tactic with its range, in the link name', (visibility, word, tone) => {
    draw({ visibility });
    const tag = within(link()).getByText(word).closest('.plate-tag') as HTMLElement;
    expect(tag.className).toBe(`plate-tag is-${tone} is-soft is-s is-plain`);
    expect(tag.parentElement).toBe(link());
    expect(screen.getByRole('link', { name: new RegExp(word) })).toBe(link());
  });

  it('has no range tag without a range, as on the public list', () => {
    draw({ visibility: undefined });
    expect(document.querySelector('.plate-tag')).toBeNull();
  });

  it('names an untitled card by "(제목 없음)"', () => {
    draw({ title: '  ' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('(제목 없음)');
    expect(screen.getByRole('link', { name: /\(제목 없음\)/ })).toBe(link());
  });

  it('holds the full title on hover, and none on an untitled card', () => {
    const long = '가'.repeat(100);
    draw({ title: long });
    expect(screen.getByRole('heading', { level: 2 }).getAttribute('title')).toBe(long);
    cleanup();

    draw({ title: '  ' });
    expect(screen.getByRole('heading', { level: 2 }).hasAttribute('title')).toBe(false);
  });

  it('shows the score as written, and leaves it out when there is none', () => {
    draw({ score: '4006+' });
    expect(document.querySelector('.ig-score')?.textContent).toBe('점수 4006+');
    cleanup();
    // Digits alone get the separators, from the one formatter of the cards and the head (5.10c).
    draw({ score: '39528000' });
    expect(document.querySelector('.ig-score-value .num')?.textContent).toBe('39,528,000');
    cleanup();
    draw({ score: null });
    expect(document.querySelector('.ig-score')).toBeNull();
    expect(screen.queryByText('점수')).toBeNull();
    cleanup();
    draw({ score: ' ' });
    expect(document.querySelector('.ig-score')).toBeNull();
  });

  it('marks a hidden tactic, and no other', () => {
    draw({ hidden: true });
    expect(document.querySelector('.ig-top .ig-hidden')?.textContent).toBe('숨김');
    cleanup();
    draw();
    expect(document.querySelector('.ig-hidden')).toBeNull();
  });

  it('says why a hidden tactic was hidden under the card, outside its link (59.3)', () => {
    const card = draw({ hidden: true, hiddenReason: '부적절한 그림' });
    const reason = card.querySelector('.mine-hidden-reason');
    expect(reason?.textContent).toBe('숨긴 이유: 부적절한 그림');
    expect(reason?.closest('a')).toBeNull();
    expect(reason?.previousElementSibling?.className).toBe('mine-link');
    cleanup();
    draw({ hidden: true });
    expect(document.querySelector('.mine-hidden-reason')).toBeNull();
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

  it('gives the other parties no mark beside the preview: line 1 has the count', () => {
    draw({ partyCount: 4 });
    const party = document.querySelector('.mine-party') as HTMLElement;
    expect(party.querySelector('.fboard')).toBeTruthy();
    expect(party.textContent).not.toContain('+');
    expect(party.textContent).not.toContain('더');
    expect(document.querySelector('.pc')?.textContent).toBe('4 파티');
    expect(
      screen.getByRole('link', { name: /^시험 보스 토먼트 4 파티 .* 파티1 학생[^더]*$/ }),
    ).toBe(link());
    cleanup();
    draw({ partyCount: 1 });
    expect(document.querySelector('.pc')?.textContent).toBe('1 파티');
  });

  it('says so in a box when party 1 has nobody, and nothing after it', () => {
    draw({ preview: { members: [], startSkills: [] }, partyCount: 3 });
    const party = document.querySelector('.mine-party') as HTMLElement;
    expect(party.querySelector('.fboard')).toBeNull();
    expect(within(party).getByText('파티1에 아직 학생이 없습니다.').className).toBe('party-none');
    expect(party.textContent).toBe('파티1에 아직 학생이 없습니다.');
    cleanup();
    draw({ preview: { members: [], startSkills: [] }, partyCount: 0 });
    expect(document.querySelector('.pc')?.textContent).toBe('0 파티');
    expect(screen.getByText('파티1에 아직 학생이 없습니다.')).toBeTruthy();
  });

  it('reads the slots numbered from 1, strikers 1 to 4 and specials 5 and 6', () => {
    expect([1, 4, 5, 6].map(slotIndex)).toEqual([0, 3, 4, 5]);
    expect([0, 7, 1.5, -1].map(slotIndex)).toEqual([-1, -1, -1, -1]);
  });

  it('ends line 3 with the like mark, after the score, inside the link (5.8, 5.9)', () => {
    const item = draw({ likeCount: 128 });
    const mark = item.querySelector('.mine-likes') as HTMLElement;
    expect(mark.textContent).toBe('좋아요 128');
    expect(within(mark).getByText('좋아요', { exact: false }).className).toBe('visually-hidden');
    expect(link().contains(mark)).toBe(true);
    // The last part of the meta row, after the score; the terrain and the type are one unit.
    const meta = item.querySelector('.ig-meta') as HTMLElement;
    expect(mark.parentElement).toBe(meta);
    expect([...meta.children].map((part) => part.className)).toEqual([
      'ig-where',
      'ig-score',
      'mine-likes',
    ]);
    expect(item.querySelector('.ig-party .mine-likes')).toBeNull();
    // Without the game heart, the drawn filled heart; not liked, so the stylesheet grays it.
    expect(mark.className).toBe('mine-likes');
    expect(mark.querySelector('svg.react-icon path')?.getAttribute('fill')).toBe('currentColor');
  });

  it('marks a heart the viewer liked, and says so after the count', () => {
    const item = draw({ likeCount: 3, liked: true });
    const mark = item.querySelector('.mine-likes') as HTMLElement;
    expect(mark.className).toBe('mine-likes is-liked');
    expect(mark.textContent).toBe('좋아요 3, 내가 누름');
    expect(within(mark).getByText(', 내가 누름').className).toBe('visually-hidden');
    expect(screen.getByRole('link', { name: /점수 .+ 좋아요 3, 내가 누름 파티1 / })).toBe(link());
  });

  it('shows 0 likes as 0', () => {
    const item = draw({ likeCount: 0 });
    expect(item.querySelector('.mine-likes')?.textContent).toBe('좋아요 0');
  });

  it('drops the score to the middle with .num, and nothing else on the card (3.4)', () => {
    const item = draw({ score: '39528000', likeCount: 128, partyCount: 3 });
    expect(item.querySelector('.ig-score-value > .num')?.textContent).toBe('39,528,000');
    const count = item.querySelector('.mine-likes .react-count');
    expect(count?.textContent).toBe('128');
    // The hidden words stay outside the number.
    expect(count?.querySelector('.visually-hidden')).toBeNull();
    // Line 1 shares a baseline with the boss name and "파티": no .num there, nor on the Hangul.
    expect([...item.querySelectorAll('.num')].map((each) => each.textContent)).toEqual([
      '39,528,000',
    ]);
  });

  it('gives a written score .num only when it is digits, capitals and signs alone (3.4)', () => {
    for (const score of ['4006+', '12,345,678']) {
      draw({ score });
      expect(document.querySelector('.ig-score-value > .num')?.textContent).toBe(score);
      cleanup();
    }
    // A score with Hangul shares the baseline of "점수": it stays where it is.
    for (const score of ['약 3천만', '클리어']) {
      draw({ score });
      const value = document.querySelector('.ig-score-value');
      expect(value?.textContent).toBe(score);
      expect(value?.querySelector('.num')).toBeNull();
      cleanup();
    }
  });

  it('puts the like mark right after the terrain when there is no score', () => {
    const item = draw({ score: '  ', likeCount: 7 });
    const meta = item.querySelector('.ig-meta') as HTMLElement;
    expect([...meta.children].map((part) => part.className)).toEqual(['ig-where', 'mine-likes']);
    expect(meta.textContent).toMatch(/좋아요 7$/);
  });
});

describe('MyTacticCard removed pictures', () => {
  it('tells the author how many pictures an admin removed, under the card (design standard 60)', () => {
    const card = draw({ removedPictures: 3 });
    const line = card.querySelector('.mine-hidden-reason');
    expect(line?.textContent).toBe('관리자가 카드 그림 3장을 지웠습니다');
    expect(line?.closest('a')).toBeNull();
    expect(line?.previousElementSibling?.className).toBe('mine-link');
  });

  it('comes after the hide reason', () => {
    const card = draw({ hidden: true, hiddenReason: '부적절한 그림', removedPictures: 1 });
    expect(
      [...card.querySelectorAll('.mine-hidden-reason')].map((each) => each.textContent),
    ).toEqual(['숨긴 이유: 부적절한 그림', '관리자가 카드 그림 1장을 지웠습니다']);
  });

  it('says nothing without a removal', () => {
    draw();
    expect(document.querySelector('.mine-hidden-reason')).toBeNull();
    cleanup();
    draw({ removedPictures: 0 });
    expect(document.querySelector('.mine-hidden-reason')).toBeNull();
  });
});
