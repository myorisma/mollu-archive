import type { AutosaveSnapshot, DraftState } from '../../tactic/editor/autosave';
import { clockText } from '../../tactic/format';

/** What went wrong with the automatic draft, or null while nothing did. */
function failureText(draft: DraftState): string | null {
  switch (draft.kind) {
    case 'rejected':
      return draft.tooLarge ? '임시저장하지 못했습니다(용량 초과)' : '임시저장하지 못했습니다';
    case 'retrying':
      return `임시저장하지 못했습니다. ${draft.seconds}초 뒤 다시 합니다`;
    case 'gaveUp':
      return '임시저장하지 못했습니다. 잠시 뒤 다시 저장해 주세요';
    case 'unmatched':
      return '서버와 동기화하지 못했습니다. 저장을 누르면 다시 확인합니다';
    case 'stopped':
      return '임시저장을 멈췄습니다';
    default:
      return null;
  }
}

function draftText({ draft, keptAt }: AutosaveSnapshot): string | null {
  switch (draft.kind) {
    case 'waiting':
      return '임시저장 전';
    case 'sending':
      return '임시저장하는 중';
    case 'kept':
      return keptAt === null ? null : `임시저장됨 ${clockText(keptAt)}`;
    default:
      return null;
  }
}

/**
 * The state lines of the editor bar (direction.md 5.8 "편집 줄" and "자동 임시저장과 초안"): the
 * save's, then the automatic draft's, then the problems. A screen reader hears the first line and
 * the draft's failures, not its ordinary words, which change every few seconds. While the draft
 * offer locks the editor the lines are empty: nothing is unsaved (from 2026-12-06).
 */
export function SaveState({
  locked = false,
  saving,
  dirty,
  savedAt,
  autosave,
  problems,
  onProblems,
}: {
  locked?: boolean;
  saving: boolean;
  dirty: boolean;
  /** When "저장" last succeeded, until the next edit. */
  savedAt: string | null;
  autosave: AutosaveSnapshot;
  problems: number;
  onProblems: () => void;
}) {
  // A save takes the place of the drafts: its line says nothing about them.
  const failure = saving || locked ? null : failureText(autosave.draft);
  const note = !saving && dirty ? draftText(autosave) : null;
  return (
    <div className="editor-state">
      <span aria-live="polite">
        {saving ? (
          <span className="saving">저장하는 중</span>
        ) : dirty ? (
          <span className="dirty">저장하지 않은 편집 내용이 있습니다</span>
        ) : (
          savedAt !== null && <span className="saved">저장됨 {clockText(savedAt)}</span>
        )}
      </span>
      {note !== null && <span className="draft-note">{note}</span>}
      <span className="draft-failed" aria-live="polite">
        {failure}
      </span>
      {problems > 0 && !locked && (
        <button type="button" className="problems" onClick={onProblems}>
          수정할 곳 {problems}곳
        </button>
      )}
    </div>
  );
}
