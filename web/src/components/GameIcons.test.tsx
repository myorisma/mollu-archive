import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Icons, Student } from '../api';
import { type GameButtonKind, useGameButton } from './GameButton';
import { IconsGiven, LikeHeart, RoleName, TerrainName, UndoIcon } from './GameIcons';

// jsdom loads no image, so a stand-in Image keeps each one the components make; the test fires
// its error as a browser would for a key whose file is gone (404).
let loaded: FakeImage[] = [];

class FakeImage {
  onerror: (() => void) | null = null;
  crossOrigin: string | null = null;
  src = '';
  constructor() {
    loaded.push(this);
  }
}

function failLoading(url: string) {
  act(() => {
    for (const image of loaded) if (image.src === url) image.onerror?.();
  });
}

/** One class name tag. (Its prop is named `role`, so it goes through a value, not a literal.) */
function renderRole(role: Student['role']) {
  return render(
    <IconsGiven icons={ICONS}>
      <RoleName role={role} />
    </IconsGiven>,
  );
}

const ICONS: Icons = {
  terrain: { street: '/images/ui/terrain/street.png', outdoor: null, indoor: null },
  type: { attack: '/images/ui/type/attack.png', defense: null },
  role: { striker: '/images/ui/class/striker.png', special: null },
  spec: { star: null, weaponStar: null },
  startSkill: { button: null, frameHand: null, frameNext: null },
  tacticRole: { dealer: null, tanker: null, healer: null, supporter: null, vehicle: null },
  card: { roleTab: null, assist: null, digits: null, ground: null },
  common: { undo: '/images/ui/sprite/undo.png' },
  block: { manualControl: null },
  button: { subPattern: null },
  comingSoon: {},
  gacha: {},
  school: {},
  giftGrade: {},
  terrainAptitude: {},
  stackHelp: {},
};

beforeEach(() => {
  loaded = [];
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RoleName', () => {
  it('draws the lettering as a mask read by its name', () => {
    const { container, getByRole } = renderRole('striker');

    expect(getByRole('img', { name: '스트라이커' })).toBeTruthy();
    expect(container.textContent).toBe('');
  });

  it('writes the name without an address', () => {
    const { container } = renderRole('special');

    expect(container.textContent).toBe('스페셜');
    expect(container.querySelector('.role-letters')).toBeNull();
  });

  it('writes the name when the picture fails to load', () => {
    const { container, queryByRole } = renderRole('striker');

    failLoading('/images/ui/class/striker.png');

    expect(queryByRole('img')).toBeNull();
    expect(container.textContent).toBe('스트라이커');
  });
});

describe('the check before the mask', () => {
  it('asks in CORS mode, as the mask does', () => {
    renderRole('striker');

    const image = loaded.find((each) => each.src === '/images/ui/class/striker.png');
    expect(image?.crossOrigin).toBe('anonymous');
  });

  // The asset host answers per Origin (Vary: Origin): a picture asked for in both modes is two
  // cache entries the browser checks again (304) on every visit. A background never sends one.
  it('asks without CORS for a background, as the background does', () => {
    const heart = '/images/ui/sprite/heart.png';
    render(
      <IconsGiven icons={{ ...ICONS, common: { undo: null, heart } }}>
        <LikeHeart />
      </IconsGiven>,
    );

    const image = loaded.find((each) => each.src === heart);
    expect(image).toBeDefined();
    expect(image?.crossOrigin).toBeNull();
  });
});

describe('TerrainName', () => {
  it('keeps the name and drops the icon when the picture fails to load', () => {
    const { container } = render(
      <IconsGiven icons={ICONS}>
        <TerrainName terrain="street" />
      </IconsGiven>,
    );
    expect(container.querySelector('.terrain-icon')).not.toBeNull();

    failLoading('/images/ui/terrain/street.png');

    expect(container.querySelector('.terrain-icon')).toBeNull();
    expect(container.textContent).toBe('시가지');
  });
});

describe('a picture whose address changes', () => {
  const A = '/images/ui/class/striker-a.png';
  const B = '/images/ui/class/striker-b.png';
  const withStriker = (url: string): Icons => ({ ...ICONS, role: { ...ICONS.role, striker: url } });
  const tag = (url: string) => (
    <IconsGiven icons={withStriker(url)}>
      <RoleName role={'striker' as Student['role']} />
    </IconsGiven>
  );
  const maskOf = (container: HTMLElement) =>
    (container.querySelector('.role-letters') as HTMLElement | null)?.style.getPropertyValue(
      '--icon',
    );

  it("keeps the new picture when the old one's error comes late", () => {
    const { container, rerender } = render(tag(A));
    rerender(tag(B));

    failLoading(A);

    expect(maskOf(container)).toBe(`url(${JSON.stringify(B)})`);
    expect(container.textContent).toBe('');
  });

  it('tries the new address after the old one failed', () => {
    const { container, rerender } = render(tag(A));
    failLoading(A);
    expect(container.textContent).toBe('스트라이커');

    rerender(tag(B));

    expect(maskOf(container)).toBe(`url(${JSON.stringify(B)})`);
    expect(loaded.some((image) => image.src === B)).toBe(true);
  });
});

describe('UndoIcon', () => {
  function undoButton(icons: Icons) {
    return render(
      <IconsGiven icons={icons}>
        <button type="button">
          <UndoIcon />
          되돌리기
        </button>
      </IconsGiven>,
    );
  }

  it('draws the icon as a hidden mask before the words, and the name stays the words', () => {
    const { container, getByRole } = undoButton(ICONS);

    const icon = container.querySelector<HTMLElement>('.undo-icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.style.getPropertyValue('--icon')).toBe('url("/images/ui/sprite/undo.png")');
    expect(getByRole('button').firstElementChild).toBe(icon);
    expect(getByRole('button', { name: '되돌리기' })).toBeTruthy();
  });

  it('leaves the words alone without the picture, or when it fails to load', () => {
    const { container } = undoButton({ ...ICONS, common: { undo: null } });
    expect(container.querySelector('.undo-icon')).toBeNull();
    expect(container.textContent).toBe('되돌리기');

    cleanup();
    const failing = undoButton(ICONS);
    failLoading('/images/ui/sprite/undo.png');
    expect(failing.container.querySelector('.undo-icon')).toBeNull();
    expect(failing.container.textContent).toBe('되돌리기');
  });
});

describe('LikeHeart (direction.md 5.9 "Like heart")', () => {
  const HEART = '/images/ui/sprite/heart.png';

  function heart(icons: Icons) {
    return render(
      <IconsGiven icons={icons}>
        <span>
          <LikeHeart />
          좋아요
        </span>
      </IconsGiven>,
    );
  }

  it('draws the game heart as a hidden background in its own colors', () => {
    const { container } = heart({ ...ICONS, common: { undo: null, heart: HEART } });

    const picture = container.querySelector<HTMLElement>('.like-heart');
    expect(picture?.getAttribute('aria-hidden')).toBe('true');
    expect(picture?.style.backgroundImage).toBe(`url("${HEART}")`);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe('좋아요');
  });

  it('draws the filled heart without the picture, or when it fails to load', () => {
    const filled = (container: HTMLElement) =>
      container.querySelector('svg.react-icon path')?.getAttribute('fill');
    const none = heart({ ...ICONS, common: { undo: null, heart: null } });
    expect(none.container.querySelector('.like-heart')).toBeNull();
    expect(filled(none.container)).toBe('currentColor');

    cleanup();
    const failing = heart({ ...ICONS, common: { undo: null, heart: HEART } });
    failLoading(HEART);
    expect(failing.container.querySelector('.like-heart')).toBeNull();
    expect(filled(failing.container)).toBe('currentColor');
    expect(failing.container.textContent).toBe('좋아요');
  });
});

/** One button of the family, as a screen draws it. */
function Probe({ kind, small }: { kind: GameButtonKind; small?: boolean }) {
  const look = useGameButton(kind, { small, className: 'extra' });
  return (
    <button type="button" className={look.className} style={look.style}>
      버튼
    </button>
  );
}

describe('useGameButton (direction.md 5.2)', () => {
  const PATTERNS = {
    subPattern: '/images/ui/button/sub.png',
    okPattern: '/images/ui/button/ok.png',
    finalPattern: '/images/ui/button/final.png',
    dangerPattern: '/images/ui/button/danger.png',
  };

  it.each([
    ['sub', PATTERNS.subPattern],
    ['ok', PATTERNS.okPattern],
    ['final', PATTERNS.finalPattern],
    ['danger', PATTERNS.dangerPattern],
  ] as const)('lays the %s pattern of /icons over the plate', (kind, url) => {
    const { container } = render(
      <IconsGiven icons={{ ...ICONS, button: PATTERNS }}>
        <Probe kind={kind} small />
      </IconsGiven>,
    );
    const button = container.querySelector('button') as HTMLButtonElement;

    expect(button.className).toBe(`ig-${kind} is-small has-art extra`);
    expect(button.style.getPropertyValue('--icon')).toBe(`url("${url}")`);
  });

  it('falls back to the CSS facet with no picture, or one that fails to load', () => {
    const empty = render(
      <IconsGiven icons={ICONS}>
        <Probe kind="ok" />
      </IconsGiven>,
    );
    expect(empty.container.querySelector('button')?.className).toBe('ig-ok extra');
    cleanup();

    const failing = render(
      <IconsGiven icons={{ ...ICONS, button: PATTERNS }}>
        <Probe kind="final" />
      </IconsGiven>,
    );
    failLoading(PATTERNS.finalPattern);
    const button = failing.container.querySelector('button') as HTMLButtonElement;
    expect(button.className).toBe('ig-final extra');
    expect(button.style.getPropertyValue('--icon')).toBe('');
  });
});
