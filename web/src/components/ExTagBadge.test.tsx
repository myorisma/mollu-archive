import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { StudentExTag } from '../api';
import { ExTagBadge } from './ExTagBadge';

afterEach(cleanup);

function tag(changes: Partial<StudentExTag>): StudentExTag {
  return {
    id: 1,
    name: '태그',
    mark: 'other',
    targetCount: 1,
    number: null,
    modeState: null,
    order: 1,
    ...changes,
  };
}

function badge(changes: Partial<StudentExTag>) {
  const { container } = render(<ExTagBadge tag={tag(changes)} />);
  return container.querySelector('.label-tab') as HTMLElement;
}

// direction.md 4.2 "Label tabs": the mark's two letters, a number in its own cell, a mode's
// ON filled and OFF not.
describe('ExTagBadge', () => {
  it.each<[StudentExTag['mark'], string]>([
    ['start', '시동'],
    ['charge', '충전'],
    ['designate', '지정'],
    ['buff', '버프'],
    ['summon', '소환'],
    ['strike', '타격'],
    ['other', '기타'],
  ])('writes %s as %s, not filled and without a number', (mark, text) => {
    const drawn = badge({ mark, name: '이름 전체' });

    expect(drawn.querySelector('.label-tab-text')?.textContent).toBe(text);
    expect(drawn.querySelector('.label-tab-number')).toBeNull();
    expect(drawn.className).toBe('label-tab is-tag');
    // The tag's full name is not drawn: only the hidden text and the bubble say it.
    expect(drawn.textContent).not.toContain('이름 전체');
  });

  it('puts a number in its own cell after the letters', () => {
    const drawn = badge({ mark: 'charge', number: 2 });

    expect(drawn.querySelector('.label-tab-text')?.textContent).toBe('충전');
    const cell = drawn.querySelector('.label-tab-number');
    expect(cell?.textContent).toBe('2');
    expect(cell?.previousElementSibling?.classList.contains('label-tab-text')).toBe(true);
    expect(drawn.classList.contains('has-number')).toBe(true);
  });

  it('fills a mode’s ON and leaves its OFF open, with no number', () => {
    const on = badge({ mark: 'mode', modeState: 'on', number: 1 });
    expect(on.textContent).toBe('ON');
    expect(on.classList.contains('is-filled')).toBe(true);
    expect(on.querySelector('.label-tab-number')).toBeNull();
    // Latin words take no optical padding (styles.css).
    expect(on.classList.contains('is-latin')).toBe(true);

    const off = badge({ mark: 'mode', modeState: 'off' });
    expect(off.textContent).toBe('OFF');
    expect(off.classList.contains('is-filled')).toBe(false);
  });

  it('is hidden from screen readers', () => {
    expect(badge({ mark: 'start' }).getAttribute('aria-hidden')).toBe('true');
  });
});
