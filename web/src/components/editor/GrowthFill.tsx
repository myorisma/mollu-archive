import { useEffect, useRef, useState } from 'react';
import type { Member } from '../../api';
import { errorMessage } from '../../errorMessages';
import { fillLine, fillParty } from '../../myStudents';
import { restoreMembers } from '../../tactic/editor/edit';
import { useToast } from '../Toast';
import { focusPressed, useEditor } from './EditorContext';
import type { Owned } from './useOwned';

const FILL = '내 학생으로 채우기';
/** How long the read may take before the button says so: the same wait as the list's bar (39). */
const WAIT_MS = 150;
const fillFocus = (party: number) => `fill-${party}`;

/**
 * "내 학생으로 채우기" of one party's 성장 표 (direction.md 67.5, my students plan 7): the values of
 * its members the author owns go into their rows as one entry of the history, from 내 학생 as it is
 * at the press. The action toast's 되돌리기 (65.4) puts the old rows back as an entry of its own, as
 * the 편성's does (29.4), so it stays until the party's members change some other way. Not drawn
 * with no owned student. [onFill] hears what the rows were filled from.
 */
export function GrowthFill({ index, onFill }: { index: number; onFill: (from: Owned) => void }) {
  const { content, edit, owned, askOwned, showParty, focusLater, locked } = useEditor();
  const toast = useToast();
  const members = content.document.parties[index]?.members;
  /** The fill whose toast shows: the members it made, and the way to take the toast away. */
  const shown = useRef<{ after: readonly Member[]; dismiss: () => void } | null>(null);
  /** Where the party is now, for an answer or a 되돌리기 that comes later; null once it is gone. */
  const at = useRef<number | null>(index);

  useEffect(() => {
    if (shown.current === null || shown.current.after === members) return;
    shown.current.dismiss();
    shown.current = null;
  }, [members]);
  useEffect(() => {
    at.current = index;
    return () => {
      at.current = null;
    };
  }, [index]);
  useEffect(() => () => shown.current?.dismiss(), []);

  /** A press of this button is reading, and for long enough to say so. */
  const [reading, setReading] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setSlow(true), WAIT_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [reading]);

  if (members === undefined || owned.size === 0) return null;

  async function fill() {
    let from: Owned | null;
    setReading(true);
    try {
      from = await askOwned();
    } catch (error) {
      if (at.current !== null)
        toast('error', errorMessage(error, '내 학생을 불러오지 못했습니다.'));
      return;
    } finally {
      setReading(false);
    }
    const party = at.current;
    if (from === null || party === null) return;
    // Holders, not lets: the edit runs its change at once, or never while the editor is locked.
    const rows: { before?: readonly Member[]; after?: readonly Member[] } = {};
    edit(
      (now) => {
        const next = fillParty(now, party, from);
        rows.before = now.document.parties[party]?.members;
        rows.after = next.document.parties[party]?.members;
        return next;
      },
      { label: FILL, place: { party, stepId: null } },
    );
    const { before, after } = rows;
    if (before === undefined || after === undefined) return;
    onFill(from);
    const text = fillLine(before, after, from);
    if (before === after) {
      toast('done', text);
      return;
    }
    const dismiss = toast('done', text, {
      label: '되돌리기',
      // The party's one action toast (65.4): it replaces the 편성 되돌리기, and that replaces it.
      source: 'party',
      run: () => {
        shown.current = null;
        edit((now) => restoreMembers(now, after, before), { label: `되돌리기: ${FILL}` });
        toast('done', '채우기 전 값으로 되돌렸습니다.');
        if (at.current === null) return;
        showParty(at.current);
        focusLater(fillFocus(at.current));
      },
    });
    shown.current = { after, dismiss };
  }

  return (
    <button
      type="button"
      className="text-action growth-fill"
      data-focus={fillFocus(index)}
      inert={locked || undefined}
      aria-disabled={slow || undefined}
      onClick={(event) => {
        // Safari leaves the focus on the page: the toast gives it back to this button.
        focusPressed(event);
        if (!reading) void fill();
      }}
    >
      {/* Its own words stay under the others, so the button keeps their width (67.5). */}
      <span className={slow ? 'growth-fill-under' : undefined} aria-hidden={slow || undefined}>
        {FILL}
      </span>
      {slow && <span>불러오는 중…</span>}
    </button>
  );
}
