import { createContext, use } from 'react';
import type { Gimmick, Student, TacticContent } from '../../api';
import type { FieldError } from '../../tactic/editor/fieldErrors';
import type { EditorField } from '../../tactic/editor/reasons';
import type { TacticNames } from '../../tactic/names';

/** What the editor's parts share (plan step 8, section 4.3): the content and the ways to change it. */
export type EditorApi = {
  /** The content being edited. */
  content: TacticContent;
  /** Applies one of edit.ts's actions to the content. */
  edit: (change: (content: TacticContent) => TacticContent) => void;
  /** A card or a block is picked up: no draft is sent until [finishDrag] (step 9, 4.3). */
  startDrag: () => void;
  /** The drag is over; [change] is its one move, or null when nothing moves. */
  finishDrag: (change: ((content: TacticContent) => TacticContent) | null) => void;
  names: TacticNames;
  /** Every student, by name: the pickers' list. */
  students: readonly Student[];
  /**
   * The common blocks, and the gimmicks of the boss now (the palette and the targets). The boss's
   * list is empty until its state is 'ready': never the list of the boss before.
   */
  commonGimmicks: readonly Gimmick[];
  bossGimmicks: readonly Gimmick[];
  bossGimmicksState: 'loading' | 'ready' | 'failed';
  /** The errors at the fields: the live rules and the last save's refusal. */
  errors: readonly FieldError[];
  /** One line for the screen reader, "2번 카드를 위로 옮겼습니다" (plan 6). */
  announce: (text: string) => void;
  /** Moves the focus, after the next render, to the element with data-focus=[key]. */
  focusLater: (key: string) => void;
  /**
   * Whether a party's "학생 상세 스펙" table is folded (direction.md 27). Kept per party for as long
   * as the editor is open, so that a party tab keeps its own; a new visit opens them all again.
   */
  specFolded: (party: number) => boolean;
  setSpecFolded: (party: number, folded: boolean) => void;
  /**
   * The draft offer is unanswered (spec 6.1): the parts make their content `inert`, inside their
   * scroll containers, so the saved tactic can still be scrolled and read.
   */
  locked?: boolean;
};

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const value = use(EditorContext);
  if (!value) throw new Error('useEditor needs the Editor above it');
  return value;
}

/** The error texts at the fields [matches] picks, each once. */
export function errorsAt(
  errors: readonly FieldError[],
  matches: (field: EditorField) => boolean,
): string[] {
  const texts = errors
    .filter((error) => error.field !== null && matches(error.field))
    .map((error) => error.text);
  return [...new Set(texts)];
}

/** Errors under a field, in rose Bold (direction.md 5.4 "입력칸 아래 오류"). */
export function FieldErrors({ texts, id }: { texts: readonly string[]; id?: string }) {
  if (texts.length === 0) return null;
  return (
    <div id={id} className="field-errors">
      {texts.map((text) => (
        <p key={text} className="field-error" tabIndex={-1}>
          {text}
        </p>
      ))}
    </div>
  );
}
