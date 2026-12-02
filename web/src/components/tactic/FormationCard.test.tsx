import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TacticNames } from '../../tactic/names';
import { FormationCard, FormMark, pickText, shownStar, starsText } from './FormationCard';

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

describe('FormationCard', () => {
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
