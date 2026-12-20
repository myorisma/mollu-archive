import { useEffect, useRef } from 'react';
import { fillLine, fillParty } from '../../myStudents';
import { restoreMembers } from '../../tactic/editor/edit';
import { useToast } from '../Toast';
import { focusPressed, useEditor } from './EditorContext';

const FILL = '내 학생으로 채우기';

/**
 * "내 학생으로 채우기" of one party's 성장 표 (direction.md 67.5, my students plan 7): the values of
 * its members the author owns go into their rows as one entry of the history. The action toast's
 * 되돌리기 (65.4) puts the old rows back as an entry of its own, as the 편성's does (29.4), so it
 * stays until the party's members change some other way. Not drawn with no owned student.
 */
export function GrowthFill({ index }: { index: number }) {
  const { content, edit, owned, locked } = useEditor();
  const toast = useToast();
  const members = content.document.parties[index]?.members;
  /** The fill whose toast shows: the members it made, and the way to take the toast away. */
  const shown = useRef<{ after: typeof members; dismiss: () => void } | null>(null);

  useEffect(() => {
    if (shown.current === null || shown.current.after === members) return;
    shown.current.dismiss();
    shown.current = null;
  }, [members]);
  useEffect(() => () => shown.current?.dismiss(), []);

  if (members === undefined || owned.size === 0) return null;

  function fill() {
    if (members === undefined) return;
    const filled = fillParty(content, index, owned);
    const after = filled.document.parties[index].members;
    const text = fillLine(members, owned);
    if (filled === content) {
      toast('done', text);
      return;
    }
    edit(() => filled, { label: FILL, place: { party: index, stepId: null } });
    const dismiss = toast('done', text, {
      label: '되돌리기',
      run: () => {
        shown.current = null;
        edit((now) => restoreMembers(now, after, members), { label: `되돌리기: ${FILL}` });
        toast('done', '채우기 전 값으로 되돌렸습니다.');
      },
    });
    shown.current = { after, dismiss };
  }

  return (
    <button
      type="button"
      className="text-action growth-fill"
      inert={locked || undefined}
      onClick={(event) => {
        // Safari leaves the focus on the page: the toast gives it back to this button.
        focusPressed(event);
        fill();
      }}
    >
      {FILL}
    </button>
  );
}
