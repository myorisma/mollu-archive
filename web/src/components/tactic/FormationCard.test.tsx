import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Icons, MemberSpec } from '../../api';
import { TacticNames } from '../../tactic/names';
import { IconsGiven } from '../GameIcons';
import {
  digitCell,
  FormationCard,
  FormMark,
  FormPlate,
  MiniCard,
  pickText,
  shownStar,
  starsText,
} from './FormationCard';

afterEach(() => {
  cleanup();
});

const STUDENT = new TacticNames(
  [
    {
      id: 1,
      name: '시험호시노(무장)',
      tacticRole: 'tanker',
      imageUrl: null,
      attackType: 'pierce',
      formNo: 2,
    },
  ],
  [],
).student(1);
const SPEC = { star: 4, weaponStar: 2 };

const digits = (container: HTMLElement) =>
  [...container.querySelectorAll('.fcard-stars .fcard-star')].map((star) => [
    star.className,
    star.textContent,
  ]);

describe('FormPlate', () => {
  it('draws the icon alone, without "폼", while the form number is unknown', () => {
    const { container } = render(<FormPlate formNo={null} />);
    const plate = container.querySelector('.form-plate');
    expect(plate?.className).toBe('form-plate is-icon');
    expect(plate?.querySelector('.form-icon')).not.toBeNull();
    expect(plate?.querySelector('.form-no')).toBeNull();
    expect(container.textContent).toBe('');
  });

  it('draws the icon and "n번" when the form number is known', () => {
    const { container } = render(<FormPlate formNo={2} />);
    expect(container.querySelector('.form-plate')?.className).toBe('form-plate');
    expect(container.querySelector('.form-no')?.textContent).toBe('2번');
  });
});

describe('FormationCard', () => {
  it("links the base name on the read screen, named from the drawn name on; the editor's card has no link (68.4)", () => {
    const { container, unmount } = render(
      <MemoryRouter>
        <FormationCard student={STUDENT} assist={false} pick={null} nameHref="/students/1" />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: '시험호시노(무장) 학생 정보' });
    expect(link.getAttribute('href')).toBe('/students/1');
    expect(link.querySelector('.fcard-base')?.textContent).toBe('시험호시노');
    expect(container.querySelector('.fcard-variant')?.closest('a')).toBeNull();
    unmount();

    const editor = render(
      <FormationCard
        student={STUDENT}
        assist={false}
        pick={null}
        press={{ label: '빼기', focusKey: 'k', onPress: () => {} }}
      />,
    );
    expect(editor.container.querySelector('a')).toBeNull();
  });

  it('shows the weapon star when there is one, else the star, and says both', () => {
    expect(shownStar(SPEC)).toEqual({ kind: 'weapon', value: 2 });
    expect(shownStar({ star: 5, weaponStar: 0 })).toEqual({ kind: 'star', value: 5 });
    expect(shownStar({ star: 3 })).toEqual({ kind: 'star', value: 3 });
    expect(shownStar({ weaponStar: 1 })).toEqual({ kind: 'weapon', value: 1 });
    expect(shownStar(null)).toBeNull();
    expect(starsText(SPEC)).toBe('4성, 전무 2성');
    expect(starsText({ star: 3 })).toBe('3성');
    expect(starsText(null)).toBe('');
    expect(pickText(0)).toBe('1번째, 시작할 때 손에');
    expect(pickText(3)).toBe('4번째, 다음 순서');
  });

  it('draws one star that does not change by itself', () => {
    vi.useFakeTimers();
    const { container } = render(
      <FormationCard student={STUDENT} spec={SPEC} assist={false} pick={null} />,
    );

    expect(digits(container)).toEqual([['fcard-star is-weapon', '2']]);
    vi.advanceTimersByTime(5000);
    expect(digits(container)).toEqual([['fcard-star is-weapon', '2']]);
    expect(screen.getByText(', 4성, 전무 2성').className).toBe('visually-hidden');
    vi.useRealTimers();

    cleanup();
    const plain = render(
      <FormationCard student={STUDENT} spec={{ star: 4 }} assist={false} pick={null} />,
    );
    expect(digits(plain.container)).toEqual([['fcard-star is-star', '4']]);
    expect(screen.getByText(', 4성')).toBeTruthy();
  });

  it('is a button with its name, state and description in the editor', () => {
    const onPress = vi.fn();
    const { container } = render(
      <>
        <FormationCard
          student={STUDENT}
          spec={SPEC}
          assist
          pick={3}
          press={{
            label: '시험호시노 시작 스킬',
            pressed: true,
            describedBy: 'order',
            focusKey: 'k',
            onPress,
          }}
        />
        <span id="order">4번째, 다음 순서</span>
      </>,
    );

    const card = screen.getByRole('button', { name: '시험호시노 시작 스킬' });
    expect(card.getAttribute('aria-pressed')).toBe('true');
    const said = (card.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent);
    expect(said).toEqual(['조력자, 4성, 전무 2성', '4번째, 다음 순서']);
    card.click();
    expect(onPress).toHaveBeenCalledOnce();
    // The glow of 4 and 5, the attack type's color, the role letter, no level, no bracket.
    const root = container.querySelector('.fcard');
    expect(root?.className).toBe('fcard is-next');
    expect(root?.getAttribute('data-type')).toBe('pierce');
    expect(container.querySelector('.fcard-role')?.textContent).toBe('탱');
    expect(container.querySelector('.fcard-variant')?.textContent).toBe('무장');
    expect(container.textContent).not.toMatch(/Lv/);
  });

  it('is no button on the read screen, with the assist badge and the form mark', () => {
    render(
      <FormationCard
        student={STUDENT}
        spec={null}
        assist
        pick={0}
        form={<FormMark formNo={2} />}
      />,
    );

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('img', { name: '조력자' })).toBeTruthy();
    expect(screen.getByText(', 폼 2번').className).toBe('visually-hidden');
  });
});

// The game UI pictures of direction.md 27. jsdom loads no image, so a stand-in Image keeps each one
// the card asks for; failing it is what a browser does for a file that is gone.
describe('the card pictures', () => {
  let loaded: { src: string; crossOrigin: string | null; onerror: (() => void) | null }[] = [];

  class FakeImage {
    onerror: (() => void) | null = null;
    crossOrigin: string | null = null;
    src = '';
    constructor() {
      loaded.push(this);
    }
  }

  beforeEach(() => {
    loaded = [];
    vi.stubGlobal('Image', FakeImage);
  });

  afterEach(() => {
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

  const ALL: Icons = {
    ...NONE,
    spec: { star: '/images/s/star.png', weaponStar: '/images/s/weapon-star.png' },
    tacticRole: {
      dealer: '/images/s/dealer.png',
      tanker: '/images/s/tanker.png',
      healer: '/images/s/healer.png',
      supporter: '/images/s/supporter.png',
      vehicle: '/images/s/vehicle.png',
    },
    card: {
      roleTab: '/images/s/role-tab.png',
      assist: '/images/s/assist.png',
      digits: '/images/s/digits.png',
      ground: '/images/s/ground.png',
    },
  };

  function card(icons: Icons, spec: MemberSpec, read = true) {
    return render(
      <IconsGiven icons={icons}>
        <FormationCard
          student={STUDENT}
          spec={spec}
          assist
          pick={null}
          press={
            read ? undefined : { label: '시험호시노 빼기', focusKey: 'k', onPress: () => undefined }
          }
        />
      </IconsGiven>,
    );
  }

  const maskOf = (element: Element | null) =>
    (element as HTMLElement | null)?.style.getPropertyValue('--icon');

  function fail(url: string) {
    act(() => {
      for (const image of loaded) if (image.src === url) image.onerror?.();
    });
  }

  it('cuts one digit from the sheet: columns by 25%, the second row for 5 to 9', () => {
    expect(digitCell(0)).toEqual({ x: '0%', y: '0%' });
    expect(digitCell(4)).toEqual({ x: '100%', y: '0%' });
    expect(digitCell(5)).toEqual({ x: '0%', y: '100%' });
    expect(digitCell(7)).toEqual({ x: '50%', y: '100%' });
    expect(digitCell(9)).toEqual({ x: '100%', y: '100%' });
    expect(digitCell(10)).toBeNull();
    expect(digitCell(-1)).toBeNull();
    expect(digitCell(2.5)).toBeNull();
  });

  it('draws the sky star and the digit sprite for a unique weapon grade, the value hidden', () => {
    const { container } = card(ALL, SPEC);

    const star = container.querySelector('.fcard-star');
    expect(star?.className).toBe('fcard-star is-weapon is-sprite');
    expect(maskOf(star)).toBe('url("/images/s/weapon-star.png")');
    expect(container.querySelector('.fcard-stars')?.className).toBe('fcard-stars has-sprite');
    const glyph = container.querySelector<HTMLElement>('.fcard-digit-glyph');
    expect(maskOf(glyph)).toBe('url("/images/s/digits.png")');
    expect(glyph?.style.getPropertyValue('--digit-x')).toBe('50%');
    expect(glyph?.style.getPropertyValue('--digit-y')).toBe('0%');
    expect(container.querySelector('.fcard-digit')).toBeNull();
    expect(container.querySelector('.fcard-digit-img .visually-hidden')?.textContent).toBe('2');
  });

  it('draws the gold star for a star grade, and the second row for 5', () => {
    const { container } = card(ALL, { star: 5 });

    expect(maskOf(container.querySelector('.fcard-star.is-star.is-sprite'))).toBe(
      'url("/images/s/star.png")',
    );
    const glyph = container.querySelector<HTMLElement>('.fcard-digit-glyph');
    expect(glyph?.style.getPropertyValue('--digit-x')).toBe('0%');
    expect(glyph?.style.getPropertyValue('--digit-y')).toBe('100%');
  });

  it('draws the role tab and icon, with the letters only as hidden text', () => {
    const { container } = card(ALL, SPEC);

    const role = container.querySelector('.fcard-role');
    expect(role?.className).toBe('fcard-role has-tab has-icon');
    expect(maskOf(role)).toBe('url("/images/s/role-tab.png")');
    expect(maskOf(role?.querySelector('.fcard-role-icon') ?? null)).toBe(
      'url("/images/s/tanker.png")',
    );
    expect(role?.querySelector('.visually-hidden')?.textContent).toBe('탱');
    expect(role?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the assist sprite in place of the "A" box, named on the read screen', () => {
    card(ALL, SPEC);

    const badge = screen.getByRole('img', { name: '조력자' });
    expect(badge.className).toBe('fcard-assist is-sprite');
    expect(maskOf(badge)).toBe('url("/images/s/assist.png")');
    expect(badge.textContent).toBe('');

    cleanup();
    const editor = card(ALL, SPEC, false);
    const hidden = editor.container.querySelector('.fcard-assist');
    expect(hidden?.className).toBe('fcard-assist is-sprite');
    expect(hidden?.getAttribute('aria-hidden')).toBe('true');
  });

  it('lays the ground picture in the window, the same for every attack type, or the CSS ground', () => {
    const { container } = card(ALL, SPEC);
    const win = container.querySelector<HTMLElement>('.fcard-win');
    expect(win?.className).toBe('fcard-win has-ground');
    expect(win?.style.getPropertyValue('--card-ground')).toBe('url("/images/s/ground.png")');

    fail('/images/s/ground.png');
    expect(win?.className).toBe('fcard-win');
    expect(win?.style.getPropertyValue('--card-ground')).toBe('');

    cleanup();
    const none = card(NONE, SPEC).container.querySelector<HTMLElement>('.fcard-win');
    expect(none?.className).toBe('fcard-win');
  });

  it('lays the same ground under a start skill row card', () => {
    const { container } = render(
      <IconsGiven icons={ALL}>
        <MiniCard student={STUDENT} pick={0} />
      </IconsGiven>,
    );
    expect(container.querySelector('.fcard-mini .fcard-win')?.className).toBe(
      'fcard-win has-ground',
    );
  });

  it('keeps the CSS star, the text digit, the white box with letters and the "A" box when null', () => {
    const { container } = card(NONE, SPEC);

    expect(digits(container)).toEqual([['fcard-star is-weapon', '2']]);
    expect(container.querySelector('.fcard-stars')?.className).toBe('fcard-stars');
    expect(container.querySelector('.fcard-digit-img')).toBeNull();
    const role = container.querySelector('.fcard-role');
    expect(role?.className).toBe('fcard-role');
    expect(role?.textContent).toBe('탱');
    expect(role?.querySelector('.fcard-role-icon')).toBeNull();
    const badge = screen.getByRole('img', { name: '조력자' });
    expect(badge.className).toBe('fcard-assist');
    expect(badge.textContent).toBe('A');
  });

  it('falls back part by part when a picture fails to load', () => {
    const { container } = card(ALL, SPEC);

    fail('/images/s/digits.png');
    expect(container.querySelector('.fcard-digit')?.textContent).toBe('2');
    expect(container.querySelector('.fcard-star')?.className).toBe(
      'fcard-star is-weapon is-sprite',
    );

    fail('/images/s/weapon-star.png');
    expect(digits(container)).toEqual([['fcard-star is-weapon', '2']]);

    fail('/images/s/tanker.png');
    const role = container.querySelector('.fcard-role');
    expect(role?.className).toBe('fcard-role has-tab');
    expect(role?.textContent).toBe('탱');

    fail('/images/s/role-tab.png');
    expect(container.querySelector('.fcard-role')?.className).toBe('fcard-role');

    fail('/images/s/assist.png');
    expect(screen.getByRole('img', { name: '조력자' }).textContent).toBe('A');
    // Each picture is checked the way it is drawn: a mask in CORS mode, a background without.
    const backgrounds = ['ground', 'star', 'weapon-star', 'assist'].map(
      (n) => `/images/s/${n}.png`,
    );
    for (const image of loaded)
      expect([image.src, image.crossOrigin]).toEqual([
        image.src,
        backgrounds.includes(image.src) ? null : 'anonymous',
      ]);
  });
});
