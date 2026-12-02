import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Slot, Student } from '../../api';
import { ROLE_LABELS } from '../../labels';
import {
  assistPickReason,
  ownPickReason,
  sameStudentOf,
  tacticAssist,
} from '../../tactic/editor/rules';
import { maskStyle, useIcons } from '../GameIcons';
import { usePicture } from '../StudentFace';
import { useEditor } from './EditorContext';
import { type PickChoice, StudentSearch } from './StudentPicker';

// The student add panel of the editor's party board (plan 3.2c; direction.md 5.8 "학생 넣기 판"):
// not a window but a region under the party row, so the target slot and the cards it fills stay
// in sight; a bottom sheet on a phone. One opening adds student after student.

export const STRIKERS: readonly Slot[] = ['striker1', 'striker2', 'striker3', 'striker4'];
export const SPECIALS: readonly Slot[] = ['special1', 'special2'];
/** The six slots in the order the target moves through them: the strikers, then the specials. */
export const SLOTS: readonly Slot[] = [...STRIKERS, ...SPECIALS];

export const slotRole = (slot: Slot): Student['role'] =>
  slot.startsWith('striker') ? 'striker' : 'special';

export const slotNumber = (slot: Slot): number => Number(slot.slice(-1));

/** "스페셜 2번". */
export const slotWords = (slot: Slot): string =>
  `${ROLE_LABELS[slotRole(slot)]} ${slotNumber(slot)}번`;

/** The first empty slot after [slot] in [SLOTS], round to the start; undefined when all are full. */
export function nextEmpty(slot: Slot, filled: ReadonlySet<Slot>): Slot | undefined {
  const from = SLOTS.indexOf(slot);
  for (let step = 1; step <= SLOTS.length; step++) {
    const each = SLOTS[(from + step) % SLOTS.length];
    if (!filled.has(each)) return each;
  }
  return undefined;
}

/** The data-focus key of the panel's search box. */
export const addSearchFocus = (party: number) => `add-search-${party}`;

/**
 * A row of the panel: the reason "편성" is off ([ownOff]) and the reason "조력자로 편성" is off
 * ([assistOff]). The row is off when both are; with one off, its reason shows on a row that is on.
 */
type AddChoice = PickChoice & { ownOff?: string; assistOff?: string };

/** What the keys do, said once under the rows (direction.md 5.8 "판 아래 키 안내 줄"). */
const OPTION_HINT = 'Enter 편성, Shift+Enter 조력자로 편성';

/**
 * The panel of party [index], putting students in [target]. [said] is its status line, the last
 * placing and the next target. [onPlace] puts a student in the target (as the assist with
 * [assist]); [onMove] moves the target; [onSay] writes the status line; [onClose] closes it (Esc,
 * "닫기"). The list holds the students of the target's role: moving the target to the other line
 * changes the list.
 */
export function StudentAddPanel({
  index,
  target,
  said,
  onPlace,
  onMove,
  onSay,
  onClose,
}: {
  index: number;
  target: Slot;
  said: string;
  onPlace: (student: Student, assist: boolean) => void;
  onMove: (slot: Slot) => void;
  onSay: (text: string) => void;
  onClose: () => void;
}) {
  const { content, names, students } = useEditor();
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLElement>(null);
  const hintId = useId();
  const assistWhyId = useId();
  const same = useMemo(() => sameStudentOf(students), [students]);
  const document = content.document;
  const party = document.parties[index];
  const role = slotRole(target);

  // On a phone the sheet covers the lower half: the party row goes to the top, above it.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(width < 48rem)').matches) return;
    ref.current
      ?.closest('.party-setup')
      ?.querySelector('.fboard')
      ?.scrollIntoView?.({ block: 'start' });
  }, []);

  // The tactic's one assist, unless it is the student in the target, whom a new one replaces.
  const assist = tacticAssist(document);
  const assistTaken =
    assist !== null && !(assist.party === index && assist.member.slot === target)
      ? `조력자는 택틱에 한 명입니다(${names.student(assist.member.studentId).label}).`
      : undefined;

  const choices: AddChoice[] = students
    .filter((student) => student.role === role)
    .map((student) => {
      const ownOff = ownPickReason(document, index, student.id, same);
      const assistOff = assistPickReason(document, index, student.id, same) ?? assistTaken;
      return {
        student,
        ownOff,
        assistOff,
        off: ownOff && assistOff ? ownOff : undefined,
        note: ownOff && !assistOff ? ownOff : undefined,
      };
    });

  function place(choice: AddChoice, asAssist: boolean) {
    // An off row is not placed, but the status line still says why.
    if (choice.off) {
      onSay(choice.off);
      return;
    }
    const why = asAssist ? choice.assistOff : choice.ownOff;
    if (why) {
      onSay(asAssist ? why : `${why} 조력자로는 Shift+Enter로 편성합니다.`);
      return;
    }
    setQuery('');
    onPlace(choice.student, asAssist);
  }

  /** ←→ (Alt+←→ while the search box has words) move the target through the six slots. */
  function move(step: -1 | 1) {
    const at = SLOTS.indexOf(target) + step;
    if (at < 0 || at >= SLOTS.length) return;
    onMove(SLOTS[at]);
  }

  function searchKeys(event: KeyboardEvent<HTMLInputElement>, active: AddChoice | null): boolean {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // The caret takes the arrows while there are words to move in.
      if (!event.altKey && query !== '') return false;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
      return true;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active) place(active, event.shiftKey);
      return true;
    }
    return false;
  }

  function panelKeys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      // The panel first; a window around the board closes on the next one.
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    const inBox = event.target instanceof HTMLInputElement;
    if (!inBox && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }
  }

  // The look-only buttons of a row: spans drawn as buttons, as an option may hold no control
  // (axe nested-interactive); hidden, the option and its keys say them. A press keeps the focus in
  // the search box.
  const keep = (event: MouseEvent) => event.preventDefault();
  const rowEnd = (choice: AddChoice) => (
    <span className="add-acts">
      <span
        className="add-act is-own"
        aria-hidden="true"
        data-off={choice.ownOff ? true : undefined}
        onMouseDown={keep}
        onClick={(event) => {
          event.stopPropagation();
          place(choice, false);
        }}
      >
        편성
      </span>
      <span
        className="add-act is-assist"
        aria-hidden="true"
        data-off={choice.assistOff ? true : undefined}
        onMouseDown={keep}
        onClick={(event) => {
          event.stopPropagation();
          place(choice, true);
        }}
      >
        조력자로 편성
      </span>
    </span>
  );

  const filled = party?.members.length ?? 0;
  return (
    // A named section is a region (plan 3.2c: role="region", name "학생 넣기").
    <section ref={ref} className="add-panel" aria-label="학생 넣기" onKeyDown={panelKeys}>
      <div className="add-head">
        <p className="add-title">
          학생 넣기<span aria-hidden="true"> · </span>
          <span className="add-where">
            지금 자리 <TargetWords slot={target} />
          </span>
        </p>
        <span className="add-count">
          <span aria-hidden="true">
            {filled}/{SLOTS.length}
          </span>
          <span className="visually-hidden">여섯 자리 중 {filled}자리 찼음</span>
        </span>
        <button type="button" className="tool-button add-close" onClick={onClose}>
          닫기
        </button>
      </div>
      {assistTaken && (
        <p id={assistWhyId} className="hint add-assist-why">
          {assistTaken}
        </p>
      )}
      <StudentSearch
        choices={choices}
        toNamed={(student) => names.student(student.id)}
        query={query}
        onQuery={setQuery}
        onPress={(choice) => place(choice, false)}
        onKeys={searchKeys}
        rowEnd={rowEnd}
        optionHint={[hintId, assistTaken ? assistWhyId : ''].join(' ').trim()}
        focusKey={addSearchFocus(index)}
      />
      <span id={hintId} hidden>
        {OPTION_HINT}
      </span>
      <p className="add-status" role="status">
        {said}
      </p>
      <p className="add-keys">
        <span>
          <span className="add-key-set">
            <kbd>←</kbd>
            <kbd>→</kbd>
          </span>
          지금 자리 옮기기(검색 칸에 글이 있으면 Alt와 함께)
        </span>
        <span>
          <span className="add-key-set">
            <kbd>↑</kbd>
            <kbd>↓</kbd>
          </span>
          결과 고르기
        </span>
        <span>
          <kbd>Enter</kbd>편성
        </span>
        <span>
          <span className="add-key-set">
            <kbd>Shift</kbd>
            <span className="add-key-plus" aria-hidden="true">
              +
            </span>
            <kbd>Enter</kbd>
          </span>
          조력자로 편성
        </span>
        <span>
          <kbd>Esc</kbd>닫기
        </span>
      </p>
    </section>
  );
}

/**
 * "스페셜 2번" in the panel's head (direction.md 5.8 "판 머리 '지금 자리' 글꼴"): the class lettering
 * picture (or the word without it), the number in the class's colors standing in for the number
 * picture, and "번". Drawn for the eye; read as the words.
 */
function TargetWords({ slot }: { slot: Slot }) {
  const role = slotRole(slot);
  const url = usePicture(useIcons()?.role[role]);
  return (
    <span className="add-slot">
      <span className={`add-slot-look is-${role}`} aria-hidden="true">
        {url ? (
          <span className={`role-letters role-${role} add-slot-role`} style={maskStyle(url)} />
        ) : (
          <span className="add-slot-word">{ROLE_LABELS[role]}</span>
        )}
        <span className="add-slot-no slant">{slotNumber(slot)}</span>
        <span className="add-slot-bun">번</span>
      </span>
      <span className="visually-hidden">{slotWords(slot)}</span>
    </span>
  );
}
