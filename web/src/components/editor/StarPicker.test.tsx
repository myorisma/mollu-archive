import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Icons } from '../../api';
import { IconsGiven } from '../GameIcons';
import { StarPicker } from './StarPicker';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NONE: Icons = {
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
  terrainAptitude: {},
  stackHelp: {},
};

const SPRITES: Icons = {
  ...NONE,
  spec: { star: '/images/s/star.png', weaponStar: '/images/s/weapon-star.png' },
};

/** Makes window.matchMedia answer as a window [width] px wide would (1rem = 16px). */
function screenIs(width: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      const below = /^\(width < (\d+(?:\.\d+)?)rem\)$/.exec(query);
      if (!below) throw new Error(`Cannot read the media query ${query}`);
      return {
        matches: width < Number(below[1]) * 16,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
    }),
  );
}

/** The picker holding its value, as the growth table does; every pick is kept in [picks]. */
function Held({
  start = '',
  shut = false,
  icons = NONE,
  picks,
}: {
  start?: string;
  shut?: boolean;
  icons?: Icons;
  picks: string[];
}) {
  const [value, setValue] = useState(start);
  return (
    <IconsGiven icons={icons}>
      <StarPicker
        label="에이미 성급"
        value={value}
        shut={shut}
        invalid={false}
        describedBy={shut ? 'why' : undefined}
        focusKey="spec-0-striker1-star"
        onPick={(next) => {
          picks.push(next);
          if (!shut) setValue(next);
        }}
      />
      <span id="why">퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.</span>
    </IconsGiven>
  );
}

const group = () => screen.getByRole('radiogroup', { name: '에이미 성급' });
const radio = (name: string) => within(group()).getByRole('radio', { name });
const checked = () =>
  within(group())
    .getAllByRole('radio')
    .filter((each) => each.getAttribute('aria-checked') === 'true')
    .map((each) => each.getAttribute('aria-label'));
const lit = () =>
  within(group())
    .getAllByRole('radio')
    .filter((each) => each.classList.contains('is-on'))
    .map((each) => each.getAttribute('aria-label'));
const tabStops = () =>
  within(group())
    .getAllByRole('radio')
    .filter((each) => each.tabIndex === 0)
    .map((each) => each.getAttribute('aria-label'));
/** A pointer's press: detail 1, as a mouse or a tap gives. */
const press = (name: string) => fireEvent.click(radio(name), { detail: 1 });

describe('StarPicker on a wide screen (option S3)', () => {
  it('is 5 stars over 4 전무 stars, no slot for none, and lights up to the value', () => {
    render(<Held start="w3" picks={[]} />);
    const lines = group().querySelectorAll('.star-pick-line');
    expect([...lines].map((line) => line.children.length)).toEqual([5, 4]);
    expect(
      within(group())
        .getAllByRole('radio')
        .map((each) => each.getAttribute('aria-label')),
    ).toEqual(['1성', '2성', '3성', '4성', '5성', '전무 1', '전무 2', '전무 3', '전무 4']);
    expect(screen.queryByRole('radio', { name: '선택 안 함' })).toBeNull();
    expect(checked()).toEqual(['전무 3']);
    expect(lit()).toEqual(['1성', '2성', '3성', '4성', '5성', '전무 1', '전무 2', '전무 3']);
    // "고칠 곳" goes to the tab stop.
    expect(radio('전무 3').getAttribute('data-focus')).toBe('spec-0-striker1-star');
  });

  it('picks the star pressed, and the lit last star pressed again empties the value', () => {
    const picks: string[] = [];
    render(<Held start="w3" picks={picks} />);
    press('5성');
    expect(checked()).toEqual(['5성']);
    expect(lit()).toEqual(['1성', '2성', '3성', '4성', '5성']);
    press('5성');
    expect(checked()).toEqual([]);
    expect(lit()).toEqual([]);
    press('2성');
    press('전무 3');
    press('전무 3');
    expect(picks).toEqual(['5', '', '2', 'w3', '']);
    // A key's press (detail 0) on the checked radio keeps it, as a radio does.
    press('4성');
    fireEvent.click(radio('4성'));
    expect(checked()).toEqual(['4성']);
  });

  it('takes a 전무 star at any star: 전무 2 on a 3성 row is 5성 and 전무 2', () => {
    const picks: string[] = [];
    render(<Held start="3" picks={picks} />);
    // Not off: the weapon stars are hollow like any unlit star.
    expect(radio('전무 2').getAttribute('aria-disabled')).toBeNull();
    press('전무 2');
    expect(picks).toEqual(['w2']);
    expect(lit()).toEqual(['1성', '2성', '3성', '4성', '5성', '전무 1', '전무 2']);
  });

  it('empties with Delete or Backspace in the group, the focus staying where it is', () => {
    const picks: string[] = [];
    render(<Held start="3" picks={picks} />);
    radio('3성').focus();
    fireEvent.keyDown(radio('3성'), { key: 'Delete' });
    expect(checked()).toEqual([]);
    expect(document.activeElement).toBe(radio('3성'));
    // The focused radio keeps the tab stop while it has the focus.
    expect(tabStops()).toEqual(['3성']);
    fireEvent.keyDown(radio('3성'), { key: 'ArrowRight' });
    expect(checked()).toEqual(['4성']);
    fireEvent.keyDown(radio('4성'), { key: 'Backspace' });
    expect(picks).toEqual(['', '4', '']);
    // Gone from the group, the tab stop is "1성" again.
    fireEvent.blur(radio('4성'), { relatedTarget: document.body });
    expect(tabStops()).toEqual(['1성']);
  });

  it('moves and picks with the arrows, Home and End, with one tab stop on the checked star', () => {
    render(<Held start="5" picks={[]} />);
    expect(tabStops()).toEqual(['5성']);
    radio('5성').focus();
    fireEvent.keyDown(radio('5성'), { key: 'ArrowRight' });
    expect(checked()).toEqual(['전무 1']);
    expect(document.activeElement).toBe(radio('전무 1'));
    fireEvent.keyDown(radio('전무 1'), { key: 'ArrowLeft' });
    fireEvent.keyDown(radio('5성'), { key: 'ArrowUp' });
    expect(checked()).toEqual(['4성']);
    fireEvent.keyDown(radio('4성'), { key: 'End' });
    expect(checked()).toEqual(['전무 4']);
    expect(document.activeElement).toBe(radio('전무 4'));
    // The radio pattern wraps.
    fireEvent.keyDown(radio('전무 4'), { key: 'ArrowDown' });
    expect(checked()).toEqual(['1성']);
    fireEvent.keyDown(radio('1성'), { key: 'ArrowLeft' });
    expect(checked()).toEqual(['전무 4']);
    fireEvent.keyDown(radio('전무 4'), { key: 'Home' });
    expect(checked()).toEqual(['1성']);
    expect(document.activeElement).toBe(radio('1성'));
    expect(tabStops()).toEqual(['1성']);
    // Tab goes on out of the group.
    expect(fireEvent.keyDown(radio('1성'), { key: 'Tab' })).toBe(true);
  });

  it('with no value, Tab lands on 1성', () => {
    render(<Held picks={[]} />);
    expect(tabStops()).toEqual(['1성']);
    expect(checked()).toEqual([]);
    expect(radio('1성').getAttribute('data-focus')).toBe('spec-0-striker1-star');
  });

  it('shut by 퍼펙트 적용: focusable and described, but no press or key changes it', () => {
    const picks: string[] = [];
    render(<Held start="w4" shut picks={picks} />);
    expect(group().getAttribute('aria-disabled')).toBe('true');
    expect(radio('3성').getAttribute('aria-disabled')).toBe('true');
    expect(
      document.getElementById(group().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.');
    expect(lit()).toHaveLength(9);
    press('3성');
    expect(document.activeElement).toBe(radio('3성'));
    for (const key of ['ArrowLeft', 'Home', 'End', 'Delete', 'Backspace']) {
      expect(fireEvent.keyDown(radio('3성'), { key }), key).toBe(false);
    }
    expect(picks).toEqual([]);
    expect(checked()).toEqual(['전무 4']);
    // No hover preview on a shut row.
    fireEvent.pointerEnter(radio('1성'), { pointerType: 'mouse' });
    expect(group().querySelectorAll('.is-fading, .is-preview')).toHaveLength(0);
  });

  it('previews up to the pointer: unlit stars at half, lit ones past it faded', () => {
    render(<Held start="4" picks={[]} />);
    fireEvent.pointerEnter(radio('전무 1'), { pointerType: 'mouse' });
    const named = (selector: string) =>
      [...group().querySelectorAll(selector)].map((each) => each.getAttribute('aria-label'));
    expect(named('.is-preview')).toEqual(['5성', '전무 1']);
    fireEvent.pointerLeave(radio('전무 1'));
    fireEvent.pointerEnter(radio('2성'), { pointerType: 'mouse' });
    expect(named('.is-fading')).toEqual(['3성', '4성']);
    expect(named('.is-preview')).toEqual([]);
  });

  it('draws the GET /icons sprites, and the CSS star for a sprite that is missing', () => {
    const { unmount } = render(<Held start="w1" icons={SPRITES} picks={[]} />);
    expect(group().style.getPropertyValue('--sp-star')).toBe('url("/images/s/star.png")');
    expect(group().style.getPropertyValue('--sp-weapon')).toBe('url("/images/s/weapon-star.png")');
    expect(group().querySelectorAll('.star-pick-s.is-sprite')).toHaveLength(9);
    unmount();

    render(
      <Held
        start="w1"
        icons={{ ...NONE, spec: { star: '/images/s/star.png', weaponStar: null } }}
        picks={[]}
      />,
    );
    expect(group().style.getPropertyValue('--sp-weapon')).toBe('');
    expect(group().querySelectorAll('.is-star.is-sprite')).toHaveLength(5);
    expect(group().querySelectorAll('.is-weapon.is-sprite')).toHaveLength(0);
    // The control works the same without its pictures.
    press('전무 3');
    expect(checked()).toEqual(['전무 3']);
  });
});

describe('StarPicker on a phone (option S4)', () => {
  const chip = () => screen.getByRole('button', { name: /^에이미 성급/ });
  /** The digits drawn on the chip, which are not its name. */
  const drawn = () => chip().querySelector('[aria-hidden]')?.textContent;

  it('is a chip with the value that opens the same stars in a popover, closed by a press', async () => {
    screenIs(390);
    const picks: string[] = [];
    render(<Held start="w3" icons={SPRITES} picks={picks} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole('button', { name: '에이미 성급 5성, 전무 3' })).toBe(chip());
    expect(drawn()).toBe('53');
    // A name in words, not an aria-label, which axe would hold against the drawn "53".
    expect(chip().hasAttribute('aria-label')).toBe(false);
    expect(chip().getAttribute('data-focus')).toBe('spec-0-striker1-star');
    expect(chip().getAttribute('aria-expanded')).toBe('false');
    expect(chip().querySelectorAll('.star-chip-i.is-sprite')).toHaveLength(2);

    await act(async () => {
      fireEvent.click(chip());
    });
    expect(chip().getAttribute('aria-expanded')).toBe('true');
    const pop = document.getElementById(chip().getAttribute('aria-controls') ?? '');
    expect(pop?.contains(group())).toBe(true);
    expect(within(group()).getAllByRole('radio')).toHaveLength(9);
    expect(screen.queryByRole('radio', { name: '선택 안 함' })).toBeNull();
    // The focus goes to the checked star.
    expect(document.activeElement).toBe(radio('전무 3'));

    press('3성');
    expect(picks).toEqual(['3']);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole('button', { name: '에이미 성급 3성' })).toBe(chip());
    expect(drawn()).toBe('3');
    expect(document.activeElement).toBe(chip());

    // Pressed again on its lit last star, it empties, and the chip says "–".
    await act(async () => {
      fireEvent.click(chip());
    });
    press('3성');
    expect(picks).toEqual(['3', '']);
    expect(screen.getByRole('button', { name: '에이미 성급' })).toBe(chip());
    expect(drawn()).toBe('–');
  });

  it('keeps the popover open while the arrows pick, and Escape closes it to the chip', async () => {
    screenIs(390);
    const picks: string[] = [];
    render(<Held picks={picks} />);
    expect(drawn()).toBe('–');
    await act(async () => {
      fireEvent.click(chip());
    });
    // No value: the focus lands on 1성.
    expect(document.activeElement).toBe(radio('1성'));
    fireEvent.keyDown(radio('1성'), { key: 'ArrowRight' });
    fireEvent.keyDown(radio('2성'), { key: 'Delete' });
    fireEvent.keyDown(radio('2성'), { key: 'End' });
    expect(picks).toEqual(['2', '', 'w4']);
    expect(group()).toBeTruthy();
    fireEvent.keyDown(radio('전무 4'), { key: 'Escape' });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.activeElement).toBe(chip());
    expect(screen.getByRole('button', { name: '에이미 성급 5성, 전무 4' })).toBe(chip());
  });

  it('shut by 퍼펙트 적용, the chip is described and does not open', async () => {
    screenIs(390);
    render(<Held start="w4" shut picks={[]} />);
    expect(chip().getAttribute('aria-disabled')).toBe('true');
    expect(chip().getAttribute('aria-expanded')).toBeNull();
    expect(chip().getAttribute('aria-describedby')).toBe('why');
    await act(async () => {
      fireEvent.click(chip());
    });
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('is the wide picker from 37.5rem', () => {
    screenIs(600);
    render(<Held start="2" picks={[]} />);
    expect(group()).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^에이미 성급/ })).toBeNull();
  });

  it('listens to the phone query once, not again on every render', () => {
    const added = vi.fn();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        addEventListener: added,
        removeEventListener: () => {},
      })),
    );
    render(<Held start="2" picks={[]} />);
    press('3성');
    press('4성');
    press('전무 1');
    expect(added).toHaveBeenCalledTimes(1);
  });
});
