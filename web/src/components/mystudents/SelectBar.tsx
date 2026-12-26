import { type RefObject, useLayoutEffect, useRef } from 'react';
import type { Student } from '../../api';
import { pickLine } from '../../myStudentsPicks';
import { useGameButton } from '../GameButton';
import { StudentFace, useFace } from '../StudentFace';

/** What a final is doing: the press that is out, if any. */
export type Busy = 'add' | 'remove' | null;

/**
 * The selection mode's bar (direction.md 84.4): the count by kind, up to four faces in pick order,
 * 「보이는 학생 모두 선택 (n)」, 취소, the red 「b명 빼기」 and the yellow 「a명 등록」; a final with 0
 * is not drawn. Pinned under the cards, on a phone over the screen's foot; two rows where one does
 * not fit.
 */
export function SelectBar({
  faces,
  add,
  remove,
  shown,
  allShownPicked,
  busy,
  removeButton,
  registerButton,
  onSelectAll,
  onCancel,
  onRegister,
  onRemove,
}: {
  faces: readonly Student[];
  add: number;
  remove: number;
  shown: number;
  allShownPicked: boolean;
  busy: Busy;
  removeButton: RefObject<HTMLButtonElement | null>;
  registerButton: RefObject<HTMLButtonElement | null>;
  onSelectAll: () => void;
  onCancel: () => void;
  onRegister: () => void;
  onRemove: () => void;
}) {
  const sub = useGameButton('sub', { small: true });
  const danger = useGameButton('danger', { small: true });
  const final = useGameButton('final', { small: true });
  const bar = useRef<HTMLElement>(null);

  // Its height for the page: on a phone the 필터 및 정렬 button, the list end and the footer stand
  // above it. On the root, so the footer outside the page's body sees it too.
  useLayoutEffect(() => {
    const element = bar.current;
    const page = document.documentElement;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() =>
      page.style.setProperty('--mys-bar-h', `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      page.style.removeProperty('--mys-bar-h');
    };
  }, []);
  return (
    <section ref={bar} className="mys-bar" aria-label="선택한 학생">
      <div className="mys-bar-picks">
        {/* Said by the page's live region, mounted before the first pick (84.4). */}
        <p className="mys-bar-count">{pickLine(add, remove)}</p>
        <span className="mys-bar-faces" aria-hidden="true">
          {faces.slice(0, 4).map((student) => (
            <BarFace key={student.id} student={student} />
          ))}
        </span>
        <button
          type="button"
          className="text-action mys-bar-all"
          aria-disabled={allShownPicked || busy !== null || undefined}
          onClick={() => {
            if (!allShownPicked && busy === null) onSelectAll();
          }}
        >
          {/* The (n) gives way first in a narrow bar, with the faces; the count says it (84.4). */}
          보이는 학생 모두 선택 <span className="mys-bar-n">({shown})</span>
        </button>
      </div>
      {/* A 3 digit count steps all three labels down a size, still on one row (84.4, rules §6). */}
      <div className={add >= 100 || remove >= 100 ? 'mys-bar-actions is-long' : 'mys-bar-actions'}>
        <button type="button" className={sub.className} style={sub.style} onClick={onCancel}>
          취소
        </button>
        {remove > 0 && (
          <button
            ref={removeButton}
            type="button"
            className={danger.className}
            style={danger.style}
            aria-disabled={busy !== null || undefined}
            onClick={() => {
              if (busy === null) onRemove();
            }}
          >
            {busy === 'remove' ? '빼는 중' : `${remove}명 빼기`}
          </button>
        )}
        {add > 0 && (
          <button
            ref={registerButton}
            type="button"
            className={final.className}
            style={final.style}
            aria-disabled={busy !== null || undefined}
            onClick={() => {
              if (busy === null) onRegister();
            }}
          >
            {busy === 'add' ? '등록하는 중' : `${add}명 등록`}
          </button>
        )}
      </div>
    </section>
  );
}

/** A pick's face; the drawn shape of the same box when it has none. */
function BarFace({ student }: { student: Student }) {
  const face = useFace(student.imageUrl);
  return face.src === null ? (
    <span className="mys-bar-face" />
  ) : (
    <StudentFace face={face} size={28} className="mys-bar-face" />
  );
}
