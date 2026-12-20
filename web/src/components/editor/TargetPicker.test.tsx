import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TargetPicker } from './TargetPicker';

// The picker reads its candidates from the editor; the backdrop rule does not depend on them.
vi.mock('./EditorContext', () => ({
  useEditor: () => ({ content: { document: { parties: [] } }, names: {}, bossGimmicks: [] }),
}));
vi.mock('../../tactic/editor/targets', () => ({
  targetCandidates: () => [{ kind: 'boss' }],
  memberCandidates: () => [],
}));

afterEach(cleanup);

/** The picker, its box given a place on the screen, which jsdom has not. */
function openPicker() {
  const onClose = vi.fn();
  render(<TargetPicker party={0} onPick={() => {}} onClose={onClose} returnFocus={createRef()} />);
  const dialog = document.querySelector('dialog') as HTMLDialogElement;
  dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 300);
  const pressBackdrop = () => {
    fireEvent.pointerDown(dialog, { clientX: 10, clientY: 10 });
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
  };
  return { onClose, pressBackdrop };
}

// User decision 2026-12-08: a written-in target is typed words, so it ignores the backdrop.
describe('TargetPicker on the backdrop', () => {
  it('closes with 직접 입력 empty', () => {
    const { onClose, pressBackdrop } = openPicker();
    expect(screen.getByRole('button', { name: '닫기' }).className).toBe('ig-sub is-small');
    pressBackdrop();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays with a written-in target, keeping the words', () => {
    const { onClose, pressBackdrop } = openPicker();
    const input = screen.getByRole('textbox', { name: '직접 입력' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '직접 쓴 대상' } });
    pressBackdrop();
    expect(onClose).not.toHaveBeenCalled();
    expect(input.value).toBe('직접 쓴 대상');
  });
});

// direction.md 51.4: 적용 stays on; a press with nothing written focuses the field and says why.
describe('TargetPicker with 직접 입력 empty', () => {
  it('keeps 적용 on; a press focuses the field, its error its description, and picks nothing', () => {
    const onPick = vi.fn();
    render(<TargetPicker party={0} onPick={onPick} onClose={() => {}} returnFocus={createRef()} />);
    const apply = screen.getByRole('button', { name: '적용' });
    expect(apply.hasAttribute('aria-disabled')).toBe(false);

    fireEvent.click(apply);
    const input = screen.getByRole('textbox', { name: '직접 입력' });
    expect(onPick).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '대상을 입력해 주세요.',
    );
  });
});

// direction.md 56.2: a 퇴각 block's picker offers the party's members only, with no 보스 and
// nothing written in.
describe('TargetPicker for a 퇴각 block', () => {
  it('offers no 보스 and no 직접 입력', () => {
    render(
      <TargetPicker
        party={0}
        membersOnly
        onPick={() => {}}
        onClose={() => {}}
        returnFocus={createRef()}
      />,
    );
    expect(screen.queryByRole('button', { name: '보스' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: '직접 입력' })).toBeNull();
    expect(screen.getByText('이 파티의 학생 중에서 고릅니다.')).toBeTruthy();
  });

  it('offers 보스 and 직접 입력 for a skill block', () => {
    render(
      <TargetPicker party={0} onPick={() => {}} onClose={() => {}} returnFocus={createRef()} />,
    );
    expect(screen.getByRole('button', { name: '보스' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: '직접 입력' })).toBeTruthy();
  });
});
