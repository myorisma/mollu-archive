import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Icons } from '../api';
import { IconsGiven } from './GameIcons';
import { PlayerHand } from './PlayerHand';

// jsdom loads no image, so a stand-in Image keeps each one; the test fires its error as a browser
// would for a key whose file is gone (404).
let loaded: { src: string; onerror: (() => void) | null }[] = [];

class FakeImage {
  onerror: (() => void) | null = null;
  crossOrigin: string | null = null;
  src = '';
  constructor() {
    loaded.push(this);
  }
}

const HAND = '/images/ui/sprite/manual-control.png';

function icons(manualControl: string | null): Icons {
  return {
    terrain: { street: null, outdoor: null, indoor: null },
    type: { attack: null, defense: null },
    role: { striker: null, special: null },
    spec: { star: null, weaponStar: null },
    startSkill: { button: null, frameHand: null, frameNext: null },
    tacticRole: { dealer: null, tanker: null, healer: null, supporter: null, vehicle: null },
    card: { roleTab: null, assist: null, digits: null, ground: null },
    common: { undo: null, heart: null },
    block: { manualControl },
    comingSoon: {},
    gacha: {},
    button: { subPattern: null },
  };
}

function hand(given: Icons | null) {
  return render(
    <IconsGiven icons={given}>
      <span>
        <span className="visually-hidden">플레이어 조작, </span>
        <PlayerHand />
        퍼즈컨
      </span>
    </IconsGiven>,
  );
}

beforeEach(() => {
  loaded = [];
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PlayerHand (direction.md 32.9, spec 11.1)', () => {
  it('draws the game hand from block.manualControl as a hidden picture', () => {
    const { container } = hand(icons(HAND));

    const picture = container.querySelector<HTMLElement>('.hand-cursor');
    expect(picture?.getAttribute('aria-hidden')).toBe('true');
    expect(picture?.style.backgroundImage).toBe(`url("${HAND}")`);
    expect(container.querySelector('.player-hand')).toBeNull();
    expect(container.textContent).toBe('플레이어 조작, 퍼즈컨');
  });

  it('draws the drawn hand when the slot is null, there are no icons, or the picture fails', () => {
    for (const given of [icons(null), null]) {
      const { container } = hand(given);
      expect(container.querySelector('.hand-cursor')).toBeNull();
      expect(container.querySelector('.player-hand')?.getAttribute('aria-hidden')).toBe('true');
      cleanup();
    }

    const failing = hand(icons(HAND));
    act(() => {
      for (const image of loaded) if (image.src === HAND) image.onerror?.();
    });
    expect(failing.container.querySelector('.hand-cursor')).toBeNull();
    expect(failing.container.querySelector('.player-hand')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(failing.container.textContent).toBe('플레이어 조작, 퍼즈컨');
  });

  it('takes the same room with the picture and with the drawn hand, so names do not shift', () => {
    // jsdom has no layout, so compare the boxes the stylesheet gives each state.
    const style = document.createElement('style');
    style.textContent = readFileSync(join(import.meta.dirname, '..', 'styles.css'), 'utf8');
    document.head.append(style);
    const box = (node: Element | null) => {
      const css = getComputedStyle(node as Element);
      return [css.width, css.height, css.marginInlineEnd];
    };
    const picture = box(hand(icons(HAND)).container.querySelector('.hand-cursor'));
    cleanup();
    const drawn = box(hand(icons(null)).container.querySelector('.player-hand'));
    style.remove();

    expect(picture).toEqual(['14px', '14px', '4px']);
    expect(drawn).toEqual(picture);
  });
});
