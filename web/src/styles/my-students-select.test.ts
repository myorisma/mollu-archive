import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the 내 학생 popup head name (84.5)', () => {
  it('stays on one line, steps down to 16px when long, and is cut with … only as a last resort', () => {
    const name = onlyRule('.mys-pop-name');
    expect([name.get('white-space'), name.get('overflow'), name.get('text-overflow')]).toEqual([
      'nowrap',
      'hidden',
      'ellipsis',
    ]);
    expect(onlyRule('.mys-pop-name.is-long').get('font-size')).toBe('var(--size-sm)');
  });
});

describe('the 내 학생 selection bar (84.4)', () => {
  it('spaces select-all from its (n), and hides the (n) with the faces in a narrow bar', () => {
    expect(onlyRule('.mys-bar-n').get('margin-inline-start')).toBe('0.25em');
    expect(
      onlyRule('.mys-bar-faces, .mys-bar-n', ['@container mys-bar (inline-size < 36rem)']).get(
        'display',
      ),
    ).toBe('none');
  });

  it('keeps each final on one line, a size down when a count has 3 digits', () => {
    expect(onlyRule('.mys-bar-actions > button').get('white-space')).toBe('nowrap');
    expect(
      onlyRule('.mys-bar-actions.is-long > button', [
        '@container mys-bar (inline-size < 20rem)',
      ]).get('font-size'),
    ).toBe('var(--size-xs)');
    expect(onlyRule('.mys-bar-actions > button').get('padding-inline')).toBe('var(--space-3)');
  });
});
