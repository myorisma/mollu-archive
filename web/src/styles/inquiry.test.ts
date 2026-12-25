import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('lays a 보낸 문의 row by its column, not the window (F4)', () => {
    expect(onlyRule('.inquiry-sent').get('container')).toBe('inquiry-sent / inline-size');
    expect(
      onlyRule('.inquiry-row summary', ['@container inquiry-sent (inline-size >= 40rem)']).get(
        'grid-template-areas',
      ),
    ).toBe('"kind line date status"');
  });
});
