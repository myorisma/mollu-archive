import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AutosaveSnapshot } from '../../tactic/editor/autosave';
import { SaveState } from './SaveState';

// The state lines of the edit bar: "Saved time when clean" (direction.md 5.8, from 2026-12-07).

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const KEPT: AutosaveSnapshot = {
  draft: { kind: 'kept' },
  saving: false,
  discarding: false,
  keptAt: null,
};

function show(props: {
  dirty?: boolean;
  saving?: boolean;
  locked?: boolean;
  suspended?: boolean;
  savedAt?: string | null;
  draft?: AutosaveSnapshot['draft'];
}) {
  render(
    <SaveState
      locked={props.locked ?? false}
      suspended={props.suspended ?? false}
      saving={props.saving ?? false}
      dirty={props.dirty ?? false}
      savedAt={props.savedAt === undefined ? '2026-12-07T05:07:00Z' : props.savedAt}
      autosave={{
        ...KEPT,
        draft: props.draft ?? (props.dirty ? { kind: 'waiting' } : KEPT.draft),
      }}
      problems={0}
      onProblems={() => {}}
    />,
  );
  const state = document.querySelector('.editor-state') as HTMLElement;
  const live = state.querySelector('[aria-live]') as HTMLElement;
  const lines = [...state.children].map((each) => each.textContent).filter((text) => text !== '');
  return { state, live, lines, saved: state.querySelector('.saved') };
}

/** 2026-12-07 15:00 in Seoul. */
const holdNow = () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-07T06:00:00Z'));
};

describe('SaveState', () => {
  it('shows the saved time, quiet, on the first line whenever nothing is unsaved', () => {
    holdNow();
    const { lines, saved } = show({});
    expect(lines).toEqual(['저장됨 14:07']);
    expect(saved?.textContent).toBe('저장됨 14:07');
    expect(saved?.className).toBe('saved');
  });

  it('keeps the saved time out of the live region: it is not news', () => {
    const { live, saved } = show({});
    expect(saved).not.toBeNull();
    expect(live.contains(saved)).toBe(false);
    expect(saved?.closest('[aria-live]')).toBeNull();
    expect(live.textContent).toBe('');
  });

  it('gives an older save its date, and another year its year (Seoul days)', () => {
    holdNow();
    expect(show({ savedAt: '2026-12-03T10:33:00Z' }).lines).toEqual(['저장됨 12월 3일 19:33']);
    cleanup();
    expect(show({ savedAt: '2025-12-03T10:33:00Z' }).lines).toEqual([
      '저장됨 2025년 12월 3일 19:33',
    ]);
    cleanup();
    // 2026-12-06 23:59 in Seoul is yesterday, though it is the same day in UTC.
    expect(show({ savedAt: '2026-12-06T14:59:00Z' }).lines).toEqual(['저장됨 12월 6일 23:59']);
  });

  it('shows no line without a save time', () => {
    const { lines, saved } = show({ savedAt: null });
    expect(lines).toEqual([]);
    expect(saved).toBeNull();
  });

  it('gives way to the unsaved line, said in the live region, and to the saving line', () => {
    const dirty = show({ dirty: true });
    expect(dirty.saved).toBeNull();
    expect(dirty.lines[0]).toBe('저장하지 않은 편집 내용이 있습니다');
    expect(dirty.live.textContent).toBe('저장하지 않은 편집 내용이 있습니다');
    cleanup();
    const saving = show({ saving: true });
    expect(saving.saved).toBeNull();
    expect(saving.lines).toEqual(['저장하는 중']);
  });

  it('hides the saved time while the bar says the editor is out of sync', () => {
    holdNow();
    const out = show({ draft: { kind: 'unmatched' } });
    expect(out.saved).toBeNull();
    expect(out.lines).toEqual(['서버와 동기화하지 못했습니다. 저장을 누르면 다시 확인합니다']);
    cleanup();
    // Another failure, or none, leaves it.
    expect(show({ draft: { kind: 'gaveUp' } }).saved?.textContent).toBe('저장됨 14:07');
    cleanup();
    // Locked, the out-of-sync line is not shown, so the saved time is.
    expect(show({ draft: { kind: 'unmatched' }, locked: true }).lines).toEqual(['저장됨 14:07']);
  });

  it('shows the saved version’s time while the draft offer locks the editor', () => {
    holdNow();
    const { lines } = show({ locked: true });
    expect(lines).toEqual(['저장됨 14:07']);
  });

  it('says it cannot save, in place of the draft lines, while writing is suspended (59.5)', () => {
    const { lines, state } = show({ dirty: true, suspended: true, draft: { kind: 'waiting' } });
    expect(lines).toEqual(['저장하지 않은 편집 내용이 있습니다', '저장할 수 없습니다']);
    expect(state.querySelector('.draft-failed')?.textContent).toBe('저장할 수 없습니다');
  });
});
