import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { isNumText, NumText } from './NumText';

afterEach(() => {
  cleanup();
});

// direction.md 3.4 "Vertical place of digits and Latin capitals".
describe('number text', () => {
  it('is digits, Latin capitals and signs alone', () => {
    for (const text of ['90', 'EX', '1', 'T9 T8 T7', '5/10/—/10', '4006+', 'EMPTY', '12,345,678']) {
      expect(isNumText(text)).toBe(true);
    }
  });

  it('is not text with Hangul or lowercase, nor empty text', () => {
    for (const text of ['5성', 'Lv', 'Lv50', '3단계', '23개', 'S62 (일본 S68)', '', ' 9', '—']) {
      expect(isNumText(text)).toBe(false);
    }
  });

  it('wraps number text in span.num, and leaves the rest as it is', () => {
    const { container } = render(
      <p>
        <NumText text="EX" />|<NumText text="기본" />
      </p>,
    );
    expect(container.innerHTML).toBe('<p><span class="num">EX</span>|기본</p>');
  });
});
