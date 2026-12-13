import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GrowthName, isLongName } from './GrowthName';

const show = (name: string, extra: Partial<Parameters<typeof GrowthName>[0]> = {}) =>
  render(
    <GrowthName
      name={name}
      label={name}
      formNo={null}
      tacticRole={null}
      assist={false}
      {...extra}
    />,
  ).container;

describe('isLongName', () => {
  it('turns at seven characters, spaces counted', () => {
    expect(isLongName('시로코*테러')).toBe(false); // 6
    expect(isLongName('미사카 미코토')).toBe(true); // 7
    expect(isLongName('쇼쿠호 미사키')).toBe(true); // 7
  });

  it('counts code points, not UTF-16 units', () => {
    // Six code points, eight UTF-16 units: not long.
    expect(isLongName('𠮷𠮷𠮷𠮷𠮷𠮷')).toBe(false);
    expect(isLongName('𠮷𠮷𠮷𠮷𠮷𠮷𠮷')).toBe(true);
  });
});

describe('GrowthName', () => {
  it('puts the base name on line 1 and takes the smaller size at seven characters', () => {
    const six = show('시로코*테러');
    expect(six.querySelector('.growth-name-base')?.className).toBe('growth-name-base');
    const seven = show('미사카 미코토');
    expect(seven.querySelector('.growth-name-base')?.className).toBe('growth-name-base is-long');
    expect(seven.querySelector('.growth-name-sub')).toBeNull();
  });

  it('puts the variant on line 2, with the form number on line 1', () => {
    const name = show('호시노(무장)', { formNo: 1 });
    const base = name.querySelector('.growth-name-base');
    expect(base?.textContent).toBe('호시노 폼 11');
    expect(base?.querySelector('.student-name-form')?.textContent).toBe('1');
    expect(name.querySelector('.growth-name-variant')?.textContent).toBe('(무장)');
    expect(name.querySelector('.growth-name')?.getAttribute('title')).toBe('호시노(무장)');
  });

  it('shows the assist as a hidden A badge and says ", 조력자" in the text', () => {
    const name = show('스미레(아르바이트)', { assist: true });
    const badge = name.querySelector('.growth-assist');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(badge?.textContent).toBe('A');
    expect(name.querySelector('.growth-name-sub .visually-hidden')?.textContent).toBe(', 조력자');
    expect(name.textContent).toBe('스미레(아르바이트), 조력자A');
    expect(name.textContent).not.toContain('조력자 ');
  });

  it('gives an assist without a variant a line 2 of its own, and a plain name none', () => {
    const assist = show('미사카 미코토', { assist: true });
    expect(assist.querySelector('.growth-name-variant')).toBeNull();
    expect(assist.querySelector('.growth-name-sub .growth-assist')).not.toBeNull();
    expect(show('시로코*테러').textContent).not.toContain('조력자');
  });

  it('adds the role after the variant, as the label does', () => {
    const name = show('호시노(무장)', { tacticRole: '탱커' });
    expect(name.querySelector('.growth-name-variant')?.textContent).toBe('(무장) · 탱커');
  });
});
