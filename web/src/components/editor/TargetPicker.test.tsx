import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TargetPicker, TwoTargetPicker } from './TargetPicker';

// The picker reads its candidates from the editor; the backdrop rule does not depend on them.
vi.mock('./EditorContext', () => ({
  useEditor: () => ({
    content: { document: { parties: [] } },
    names: {
      student: (id: number) => ({
        id,
        name: `학생${id}`,
        role: null,
        formNo: null,
        label: `학생${id}`,
        imageUrl: null,
      }),
    },
    bossGimmicks: [],
    // Two forms of one student (the TwoTargetPicker cases).
    students: [{ id: 10002, linkedStudentId: 10003 }],
  }),
}));
vi.mock('../../tactic/editor/targets', () => ({
  targetCandidates: () => [{ kind: 'boss' }],
  memberCandidates: () => [],
  strikerCandidates: () =>
    [10001, 10002, 10003].map((studentId) => ({ kind: 'student', studentId })),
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

// direction.md 56.3: an EX whose tag takes two (spec 6.3 "Second target of an EX block").
describe('TwoTargetPicker', () => {
  function open(first: { kind: 'student'; studentId: number } | null = null) {
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(
      <TwoTargetPicker
        party={0}
        first={first}
        onPick={onPick}
        onClose={onClose}
        returnFocus={createRef()}
      />,
    );
    const chip = (id: number) => screen.getByRole('button', { name: `학생${id}` });
    const count = () => document.querySelector('.picker-count')?.textContent;
    return { onPick, onClose, chip, count };
  }
  const student = (studentId: number) => ({ kind: 'student' as const, studentId });

  it('offers the strikers only, with no 보스 and no 직접 입력', () => {
    open();
    expect(screen.getByRole('dialog', { name: '대상 선택' })).toBeTruthy();
    expect(
      screen.getByText(
        '이 파티의 스트라이커 중 2명까지 고릅니다. 두 번째를 고르면 바로 정해집니다.',
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: '보스' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: '직접 입력' })).toBeNull();
  });

  it('toggles a chip, counts, and applies both on the second press', () => {
    const { onPick, chip, count } = open();
    expect(count()).toBe('0/2');
    fireEvent.click(chip(10002));
    expect(chip(10002).getAttribute('aria-pressed')).toBe('true');
    expect(count()).toBe('1/2');
    fireEvent.click(chip(10002));
    expect(chip(10002).getAttribute('aria-pressed')).toBe('false');
    expect(count()).toBe('0/2');
    fireEvent.click(chip(10003));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(chip(10001));
    // In the order pressed.
    expect(onPick).toHaveBeenCalledExactlyOnceWith([student(10003), student(10001)]);
  });

  it('applies one with 1명으로 정하기, and at 0/2 says why and stays', () => {
    const { onPick, chip } = open();
    const one = screen.getByRole('button', { name: '1명으로 정하기' });
    expect(one.className).toBe('ig-sub is-small');
    expect(one.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(one);
    expect(onPick).not.toHaveBeenCalled();
    const why = screen.getByText('먼저 1명을 고르세요.');
    expect(why.getAttribute('aria-live')).toBe('polite');
    fireEvent.click(chip(10001));
    expect(screen.queryByText('먼저 1명을 고르세요.')).toBeNull();
    fireEvent.click(one);
    expect(onPick).toHaveBeenCalledExactlyOnceWith([student(10001)]);
  });

  it('opened from the second "+", has the target set pressed and applies on the next press', () => {
    const { onPick, chip, count } = open(student(10001));
    expect(chip(10001).getAttribute('aria-pressed')).toBe('true');
    expect(count()).toBe('1/2');
    fireEvent.click(chip(10003));
    expect(onPick).toHaveBeenCalledExactlyOnceWith([student(10001), student(10003)]);
  });

  it('keeps offering the target set when it has left the party', () => {
    const { chip, count } = open(student(10009));
    expect(chip(10009).getAttribute('aria-pressed')).toBe('true');
    expect(count()).toBe('1/2');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  // Spec 6.3: two forms of one student are one student.
  it('turns off the other form of a pressed student, and says why', () => {
    const { onPick, chip } = open(student(10002));
    expect(chip(10003).getAttribute('aria-disabled')).toBe('true');
    // PickChip's off slot, as the other chip pickers: the reason is the chip's description, and
    // the chip stays a focusable button (aria-disabled, never disabled; direction.md 51.4).
    const off = chip(10003);
    expect(document.getElementById(off.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '같은 학생의 다른 폼이 대상에 있습니다.',
    );
    expect(off.hasAttribute('disabled')).toBe(false);
    off.focus();
    expect(document.activeElement).toBe(off);
    fireEvent.click(chip(10003));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(chip(10002));
    expect(chip(10003).hasAttribute('aria-disabled')).toBe(false);
  });

  it('only closes on 1명으로 정하기 with the target already set', () => {
    const { onPick, onClose } = open(student(10001));
    fireEvent.click(screen.getByRole('button', { name: '1명으로 정하기' }));
    expect(onPick).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
