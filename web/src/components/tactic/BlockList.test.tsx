import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Block } from '../../api';
import { NAMES } from '../../testing/tacticFixtures';
import { BlockList } from './BlockList';

afterEach(cleanup);

const list = (blocks: Block[]) =>
  render(<BlockList blocks={blocks} names={NAMES} />).container.querySelector('ol');

// direction.md 4.2 "이름 줄": a card with an EX step tag's badge drops its name lines by 7px
// (styles.css, .block-list.has-ex-tag), and only that card.
describe('BlockList', () => {
  it('marks a card with a tag’s badge', () => {
    const tagged = list([
      { type: 'ex', id: 'a1', studentId: 10001 },
      { type: 'ex', id: 'a2', studentId: 20001, exTagId: 702 },
    ]);
    expect(tagged?.className).toBe('block-list has-ex-tag');
  });

  it('leaves a card without one, and one whose tag the names lack', () => {
    expect(list([{ type: 'ex', id: 'a1', studentId: 10001 }])?.className).toBe('block-list');
    expect(list([{ type: 'ex', id: 'a1', studentId: 10001, exTagId: 999 }])?.className).toBe(
      'block-list',
    );
  });
});
