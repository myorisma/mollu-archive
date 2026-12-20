import { createContext, use } from 'react';
import type { Gimmick, Student, TacticContent } from '../../api';
import type { FieldError } from '../../tactic/editor/fieldErrors';
import type { EditPlace } from '../../tactic/editor/history';
import type { EditorField } from '../../tactic/editor/reasons';
import type { TacticNames } from '../../tactic/names';
import type { PaletteDropTarget } from './stepsDrag';
import type { Owned } from './useOwned';

/** What the editor's parts share (plan step 8, section 4.3): the content and the ways to change it. */
export type EditorApi = {
  /** The content being edited. */
  content: TacticContent;
  /**
   * Applies one of edit.ts's actions to the content, as one entry of the undo history (direction.md
   * 29.8). Without [entry] the history names the edit from what changed ("EX 에이미 추가 (03:10.000
   * 카드)") and finds its party and step itself; [entry.label] names it instead, for an edit that
   * reads better by what was pressed ("되돌리기: 아루 빼기", 29.4), and [entry.place] says where
   * the undo goes back to. Typing in one text field joins one entry per visit or until a 1s pause
   * (a 성장 표 field: until it is left); one with a label is no typing. It also clears the steps header's status line.
   */
  edit: (
    change: (content: TacticContent) => TacticContent,
    entry?: { label?: string; place?: EditPlace },
  ) => void;
  /** A card or a block is picked up: no draft is sent until [finishDrag] (step 9, 4.3). */
  startDrag: () => void;
  /**
   * The drag is over; [change] is its one move, or null when nothing moves. [entry] names it in
   * the history, as [edit]'s does.
   */
  finishDrag: (
    change: ((content: TacticContent) => TacticContent) | null,
    entry?: { label?: string },
  ) => void;
  /** Each party's steps, by index, as the place a palette chip is dropped on (stepsDrag.tsx). */
  paletteDrops: Map<number, PaletteDropTarget>;
  names: TacticNames;
  /** Every student, by name: the pickers' list. */
  students: readonly Student[];
  /** The author's 내 학생 by student ID; empty until it is read (direction.md 67.5). */
  owned: Owned;
  /** Reads 내 학생 again for one press; null while a press before it is still reading. */
  askOwned: () => Promise<Owned | null>;
  /**
   * The common blocks, and the gimmicks of the boss now (the palette and the targets). The boss's
   * list is empty until its state is 'ready': never the list of the boss before.
   */
  commonGimmicks: readonly Gimmick[];
  bossGimmicks: readonly Gimmick[];
  bossGimmicksState: 'loading' | 'ready' | 'failed';
  /** The errors at the fields: the live rules and the last save's refusal. */
  errors: readonly FieldError[];
  /** One line for the screen reader, "카드를 추가했습니다" (plan 6). */
  announce: (text: string) => void;
  /**
   * Writes one line in the steps header's status line (direction.md 29.8). It is not a live
   * region: call [announce] too when a screen reader should hear it, once. 'done' draws a check
   * mark, 'error' the line in --error. The line stays until the next edit, card pick, party switch
   * or line; call it after [edit], which clears it.
   */
  showStatus: (text: string, tone?: StatusTone) => void;
  /** The steps header's status line now, or null for its standing hint. */
  status: StepsStatus | null;
  /** 실행 취소 and 다시 실행 of the document (direction.md 29.8). */
  history: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void };
  /** Shows the party at [party], as 실행 취소 does for the one it changed. */
  showParty: (party: number) => void;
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

/** How the steps header's status line looks: plain, with a check mark, or in --error. */
export type StatusTone = 'plain' | 'done' | 'error';
export type StepsStatus = { text: string; tone: StatusTone };

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const value = use(EditorContext);
  if (!value) throw new Error('useEditor needs the Editor above it');
  return value;
}

/**
 * Puts the focus on the button a click pressed inside the steps box or the palette. Safari, and
 * Firefox on macOS, leave it on the page instead, and the keys 1–6 work only with the focus in
 * there (direction.md 29.8). A script focus after a click draws no focus ring.
 */
export function focusPressed(event: React.MouseEvent<HTMLElement>) {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest<HTMLElement>('button');
  if (!button || !event.currentTarget.contains(button)) return;
  if (document.activeElement !== button) button.focus({ preventScroll: true });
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
