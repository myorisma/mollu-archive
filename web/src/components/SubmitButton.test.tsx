import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SubmitButton } from './SubmitButton';

afterEach(cleanup);

describe('SubmitButton (direction.md 5.2 "Four colours by role")', () => {
  it.each([
    [undefined, 'ig-ok is-small'],
    ['ok', 'ig-ok is-small'],
    ['final', 'ig-final is-small'],
  ] as const)('takes the kind %s: the blue step or the yellow commit', (kind, look) => {
    render(
      <SubmitButton describedBy="hint" kind={kind}>
        저장
      </SubmitButton>,
    );
    expect(screen.getByRole('button', { name: '저장' }).className).toBe(look);
  });
});
