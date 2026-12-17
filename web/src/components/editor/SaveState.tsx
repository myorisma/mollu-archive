import { tooManyText } from '../../errorMessages';
import type { AutosaveSnapshot, DraftState } from '../../tactic/editor/autosave';
import { clockText } from '../../tactic/format';

/** What went wrong with the automatic draft, or null while nothing did. */
function failureText(draft: DraftState): string | null {
  switch (draft.kind) {
    case 'rejected':
      return draft.tooLarge ? '임시저장하지 못했습니다(용량 초과)' : '임시저장하지 못했습니다';
    case 'retrying':
      return `임시저장하지 못했습니다. ${draft.seconds}초 뒤 다시 합니다`;
    case 'limited':
      return tooManyText(draft.seconds);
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
 * the draft's failures, not its ordinary words, which change every few seconds. Whenever nothing is
 * unsaved, the first line is the saved content's time, "저장됨 14:07" ("Saved time when clean", from
 * 2026-12-07), locked by the draft offer included. It sits outside the live region: it is the bar's
 * text, not news, so opening the editor or an undo back to the saved content says nothing. A save
 * is told by its own notice, "저장했습니다". For a suspended member nothing is sent: the draft's
 * line says that it cannot save (design standard 59.5).
 */
export function SaveState({
  locked = false,
  suspended = false,
  saving,
  dirty,
  savedAt,
  autosave,
  problems,
  onProblems,
}: {
  locked?: boolean;
  /** The member's writing is suspended (spec 11.3). */
  suspended?: boolean;
  saving: boolean;
  dirty: boolean;
  /** When the saved content was saved, or null when the server did not say. */
  savedAt: string | null;
  autosave: AutosaveSnapshot;
  problems: number;
  onProblems: () => void;
}) {
  // A save takes the place of the drafts: its line says nothing about them.
  const failure = suspended
    ? '저장할 수 없습니다'
    : saving || locked
      ? null
      : failureText(autosave.draft);
  const note = !saving && dirty && !suspended ? draftText(autosave) : null;
  // Not while the bar says the editor is out of sync with the server: it would say saved and not
  // synced at once (direction.md 5.8, from 2026-12-07).
  const unsynced = failure !== null && autosave.draft.kind === 'unmatched';
  const clean = !saving && !dirty && savedAt !== null && !unsynced;
  return (
    <div className="editor-state">
      <span aria-live="polite">
        {saving ? (
          <span className="saving">저장하는 중</span>
        ) : (
          dirty && <span className="dirty">저장하지 않은 편집 내용이 있습니다</span>
        )}
      </span>
      {clean && <span className="saved">저장됨 {clockText(savedAt)}</span>}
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
