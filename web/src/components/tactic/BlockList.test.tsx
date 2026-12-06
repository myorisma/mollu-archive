import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Block } from '../../api';
import { NAMES } from '../../testing/tacticFixtures';
import { BlockList } from './BlockList';

afterEach(cleanup);

const list = (blocks: Block[]) =>
  render(<BlockList blocks={blocks} names={NAMES} />).container.querySelector('ol');

// direction.md 29.5: a block with a target is one framed plate, one without stays a bare face, and
// no step block draws a student's name under a face.
describe('BlockList', () => {
  it('frames only the blocks with a target, and draws no names under faces', () => {
    const ol = list([
      { type: 'ex', id: 'a1', studentId: 10001 },
      { type: 'ex', id: 'a2', studentId: 20001, exTagId: 702, target: { kind: 'boss' } },
      { type: 'basic', id: 'a3', studentId: 10001, target: { kind: 'student', studentId: 20001 } },
    ]);
    const items = [...(ol?.querySelectorAll(':scope > li') ?? [])];
    expect(items.map((item) => item.classList.contains('is-framed'))).toEqual([false, true, true]);
    expect(ol?.querySelector('.is-pale')).toBeNull();
    expect(ol?.className).toBe('block-list');
    expect(ol?.querySelector('.student-name:not(.is-fallback)')).toBeNull();
  });
});
