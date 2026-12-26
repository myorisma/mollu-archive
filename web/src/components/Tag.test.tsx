import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KindTag, SoonTag, Tag } from './Tag';

describe('Tag', () => {
  it('has a notch only when it has a glyph', () => {
    const { container } = render(
      <>
        <Tag tone="limited" glyph="limited">
          한정
        </Tag>
        <Tag tone="regular">통상</Tag>
      </>,
    );
    const [withGlyph, bare] = [...container.querySelectorAll('.plate-tag')];
    expect(withGlyph.querySelector('.plate-tag-icon')).not.toBeNull();
    expect(withGlyph.classList.contains('is-plain')).toBe(false);
    expect(bare.querySelector('.plate-tag-icon')).toBeNull();
    expect(bare.classList.contains('is-plain')).toBe(true);
    expect(bare.classList.contains('is-regular')).toBe(true);
  });

  it('draws 예정 as a solid word tag with no glyph, the word its whole name', () => {
    const { container } = render(<SoonTag size="s" />);
    const tag = container.querySelector('.plate-tag');
    expect(tag?.className).toBe('plate-tag is-soon is-solid is-s is-plain');
    expect(tag?.textContent).toBe('예정');
    expect(tag?.querySelector('svg')).toBeNull();
    expect(tag?.getAttributeNames()).toEqual(['class']);
  });

  it('prints the kind words, 배포 for welfare', () => {
    const { container } = render(
      <>
        <KindTag kind="welfare" />
        <KindTag kind="fes" />
      </>,
    );
    expect([...container.querySelectorAll('.plate-tag-word')].map((e) => e.textContent)).toEqual([
      '배포',
      '페스',
    ]);
  });
});
