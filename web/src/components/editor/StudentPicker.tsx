import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useState,
} from 'react';
import type { Student } from '../../api';
import type { NamedStudent } from '../../tactic/names';
import {
  matchedAlias,
  SEARCH_LIMIT,
  type Searchable,
  searchStudents,
  searchText,
} from '../../tactic/studentSearch';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';

/**
 * A student the picker offers: why it cannot be picked when it cannot ([off]: the row is off),
 * whether it is picked now (the list's pickers, drawn as `aria-selected`), and a reason that one
 * of the row's actions is off while another is on ([note]: the row stays on, the reason shows).
 */
export type PickChoice = { student: Student; off?: string; pressed?: boolean; note?: string };

/** The hint before a name is typed (direction.md 5.8 "입력 전", 22절 "입력 전 안내"). */
export const SEARCH_HINT = '이름, 별칭, 초성으로 찾습니다. 예: 시로코, 수시노, ㅅㄹㅋ';

/** What the status line says (direction.md 5.8 "순서와 상한"). */
function statusText(query: string, found: number): string {
  if (searchText(query) === '') return SEARCH_HINT;
  if (found === 0) return `‘${query.trim()}’에 맞는 학생이 없습니다.`;
  if (found > SEARCH_LIMIT) {
    return `${found}명 가운데 ${SEARCH_LIMIT}명만 보여 줍니다. 검색어를 더 입력해 좁혀 보세요.`;
  }
  return `${found}명`;
}

/**
 * The search of a student picker (direction.md 5.8 "학생 고르기 창(검색)"), shared by the picker
 * window below and the editor's student add panel (plan 3.2c): the search box, the status line
 * and the found students as 44px rows, no one until a name is typed. [choices] is already the
 * list the place may take; [toNamed] gives each the editor's name, which the search matches
 * (studentSearch.ts) together with the student's aliases; a row found by an alias only says which
 * one ("별칭 수시노"). The caller keeps the [query].
 *
 * The search box is a combobox and the rows a listbox: the focus stays in the box, the arrows move
 * the active row (`aria-activedescendant`, stopping at the ends), a new query makes the first row
 * active, and Enter presses it ([onPress]). [onKeys] sees a key first and returns true when it
 * took it (the add panel's Shift+Enter and target keys). [rowEnd] draws the end of a row that is
 * on, in place of the state word; [optionHint] describes every option (`aria-describedby`).
 * [idle] lists rows before a name is typed, with their own status line (the 모집 form's pickups,
 * direction.md 94.1); [status] replaces the status line (a full list).
 */
export function StudentSearch<C extends PickChoice>({
  choices,
  toNamed,
  query,
  onQuery,
  onPress,
  onKeys,
  many = false,
  pickedWord = '선택됨',
  rowEnd,
  optionHint,
  focusKey,
  idle,
  status,
  label,
}: {
  choices: readonly C[];
  toNamed: (student: Student) => NamedStudent;
  query: string;
  onQuery: (query: string) => void;
  onPress: (choice: C) => void;
  onKeys?: (event: KeyboardEvent<HTMLInputElement>, active: C | null) => boolean;
  many?: boolean;
  pickedWord?: string;
  rowEnd?: (choice: C, active: boolean) => ReactNode;
  optionHint?: string;
  focusKey?: string;
  idle?: { choices: readonly C[]; status: string };
  status?: string;
  /** The box's own name where a page has two searches; the visible label stays. */
  label?: string;
}) {
  // The active row of a query: a new query starts at its first row.
  const [active, setActive] = useState({ query, at: 0 });
  const searchId = useId();
  const statusId = useId();
  const listId = useId();

  const searchable = (student: Student): Searchable => ({
    name: toNamed(student).name,
    aliases: student.aliases,
  });
  const typed = searchText(query) !== '';
  const found =
    !typed && idle
      ? idle.choices
      : searchStudents(choices, query, (each) => searchable(each.student));
  const shown = found.slice(0, SEARCH_LIMIT);
  const at = active.query === query ? active.at : 0;
  const current = shown.length === 0 ? -1 : Math.min(at, shown.length - 1);
  const optionId = (student: Student) => `${listId}-${student.id}`;
  const activeId = current < 0 ? undefined : optionId(shown[current].student);

  // The active row stays in sight as the arrows move it (jsdom has no scrollIntoView).
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function press(choice: C) {
    if (!choice.off) onPress(choice);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // A key that ends a Hangul syllable belongs to the input method; some browsers send the Enter
    // again once the syllable is done, and that one presses the row.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (onKeys?.(event, current < 0 ? null : shown[current])) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (current < 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive({ query, at: Math.max(0, Math.min(shown.length - 1, current + step)) });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (current >= 0) press(shown[current]);
    }
  }

  return (
    <>
      <div className="field picker-search">
        <label htmlFor={searchId}>이름으로 찾기</label>
        <IgField
          className="picker-search-input"
          id={searchId}
          aria-label={label}
          type="text"
          search
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          data-focus={focusKey}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={shown.length > 0}
          aria-activedescendant={activeId}
          aria-describedby={statusId}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onClear={() => onQuery('')}
          onKeyDown={onKeyDown}
        />
      </div>
      <p id={statusId} className="hint picker-status" aria-live="polite">
        {status ?? (!typed && idle ? idle.status : statusText(query, found.length))}
      </p>
      <div
        id={listId}
        className="picker-rows"
        role="listbox"
        aria-label="찾은 학생"
        aria-multiselectable={many || undefined}
        hidden={shown.length === 0}
      >
        {shown.map((each, index) => (
          <PickRow
            key={each.student.id}
            id={optionId(each.student)}
            student={toNamed(each.student)}
            choice={each}
            alias={matchedAlias(searchable(each.student), query)}
            active={index === current}
            describedBy={optionHint}
            end={
              rowEnd ? (
                rowEnd(each, index === current)
              ) : (
                <span className="picker-row-state" aria-hidden="true">
                  {each.pressed ? `✓ ${pickedWord}` : '편성'}
                </span>
              )
            }
            onPress={() => {
              setActive({ query, at: index });
              press(each);
            }}
          />
        ))}
      </div>
    </>
  );
}

/**
 * The student picker window (plan step 8, section 4.8; direction.md 5.8 "학생 고르기 창(검색)"):
 * a modal around [StudentSearch], each row with its state at its end ("편성", "✓ 고름", or why it
 * cannot be picked). The editor's party board adds students in its own panel (plan 3.2c); the
 * list's pickers (direction.md 5.9) use this window: they stay open with the query kept, show
 * [PickChoice.pressed] as selected, and [done] names the one primary button that closes them
 * ("다 골랐습니다") in place of "닫기". [many] marks a picker of several students: the row of the
 * picked ones above the box and `aria-multiselectable`; [pickedWord] is what a picked row says
 * after "✓" ("고름", or "조력자" in the assist picker). [returnFocus] is the button that opened
 * it, which takes the focus back when it closes (WebKit does not focus a clicked button).
 */
export function StudentPicker({
  title,
  lead,
  choices,
  toNamed,
  onPick,
  onClose,
  done,
  many = false,
  pickedWord = '선택됨',
  returnFocus,
}: {
  title: string;
  lead?: string;
  choices: readonly PickChoice[];
  toNamed: (student: Student) => NamedStudent;
  onPick: (student: Student) => void;
  onClose: () => void;
  done?: string;
  many?: boolean;
  pickedWord?: string;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const [query, setQuery] = useState('');
  const pickedLabelId = useId();
  // One footer button that changes family as you pick: 닫기 white, the done word yellow (5.2).
  const doneLook = useGameButton('final', { small: true });
  const closeLook = useGameButton('sub', { small: true });
  const picked = many ? choices.filter((each) => each.pressed) : [];

  return (
    <Dialog
      title={title}
      onClose={onClose}
      className="picker is-search"
      initialFocus="input"
      returnFocus={returnFocus}
    >
      {lead && <p className="hint picker-lead">{lead}</p>}
      {picked.length > 0 && (
        <div className="picker-picked">
          <p id={pickedLabelId} className="picker-picked-label">
            선택한 학생
          </p>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ul className="picker-picked-list" role="list" aria-labelledby={pickedLabelId}>
            {picked.map((each) => (
              <li key={each.student.id}>
                <PickedPill
                  student={toNamed(each.student)}
                  onRemove={(event) => {
                    onPick(each.student);
                    event.currentTarget
                      .closest('dialog')
                      ?.querySelector<HTMLElement>('.picker-search-input > input')
                      ?.focus();
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
      <StudentSearch
        choices={choices}
        toNamed={toNamed}
        query={query}
        onQuery={setQuery}
        onPress={(choice) => onPick(choice.student)}
        many={many}
        pickedWord={pickedWord}
        rowEnd={
          many
            ? undefined
            : (choice) => (
                <span className="picker-row-state" aria-hidden="true">
                  {choice.pressed ? `✓ ${pickedWord}` : '선택'}
                </span>
              )
        }
      />
      <p className="dialog-actions">
        <button
          type="button"
          className={(done ? doneLook : closeLook).className}
          style={(done ? doneLook : closeLook).style}
          onClick={onClose}
        >
          {done ?? '닫기'}
        </button>
      </p>
    </Dialog>
  );
}

/**
 * One found student (direction.md 5.8 "찾은 학생 줄"): an option of the listbox, the whole row one
 * place to press. The end of the row ([end]: the state word, or the add panel's buttons) is drawn
 * for the eye; the row's `aria-selected` says the state. A row that cannot be picked is
 * `aria-disabled` with its reason in its name; a reason that turns one action off ([PickChoice.note])
 * is in its name too. A row found by an alias only shows it after the name (direction.md 22절),
 * which also puts it in the row's name.
 */
function PickRow({
  id,
  student,
  choice,
  alias,
  active,
  describedBy,
  end,
  onPress,
}: {
  id: string;
  student: NamedStudent;
  choice: PickChoice;
  alias: string | null;
  active: boolean;
  describedBy?: string;
  end: ReactNode;
  onPress: () => void;
}) {
  const face = useFace(student.imageUrl);
  const classes = ['picker-row'];
  if (active) classes.push('is-active');
  if (choice.off) classes.push('is-off');
  if (choice.pressed) classes.push('is-picked');
  if (alias) classes.push('has-alias');
  const why = choice.off ?? choice.note;
  // The row is named by its own words, the end left out (aria-hidden; aria-selected says the
  // state): "호시노(수영복) 별칭 수시노", "호시노(수영복) 이 파티에 있습니다.". Chromium puts a space
  // between the boxes. No aria-label: axe reads the visible text of a row with one, the state word
  // in, the boxes run together and a squeezed alias out, so no label matched it (WCAG 2.5.3).
  // No comma either: a hidden one is a block to Chromium and read " , ".
  return (
    // The focus stays in the search box (aria-activedescendant), which takes the keys for its
    // options; a press keeps the focus there.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox handles the keys for its options
    <div
      id={id}
      className={classes.join(' ')}
      role="option"
      aria-selected={choice.pressed ?? false}
      aria-disabled={choice.off ? true : undefined}
      aria-describedby={choice.off ? undefined : describedBy}
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {/* A student without a face keeps its place, so the names line up. */}
      {face.src === null ? (
        <span className="picker-row-face is-empty" aria-hidden="true" />
      ) : (
        <StudentFace face={face} size={32} className="picker-row-face" formNo={student.formNo} />
      )}
      <StudentName
        name={student.name}
        role={student.role}
        formNo={student.formNo}
        fallback={face.src === null}
      />
      {alias && <span className="picker-row-alias">별칭 {alias}</span>}
      {why && <span className="picker-row-why">{why}</span>}
      {!choice.off && end}
    </div>
  );
}

/** A picked student above the search box (direction.md 5.8 "고른 학생 줄"): a press takes it out. */
function PickedPill({
  student,
  onRemove,
}: {
  student: NamedStudent;
  onRemove: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const face = useFace(student.imageUrl);
  return (
    <button
      type="button"
      className="picker-picked-pill"
      aria-label={`${student.label} 빼기`}
      onClick={onRemove}
    >
      <StudentFace face={face} size={32} className="picker-picked-face" formNo={student.formNo} />
      <StudentName
        name={student.name}
        role={student.role}
        formNo={student.formNo}
        fallback={face.src === null}
        hidden
      />
      <span aria-hidden="true">×</span>
    </button>
  );
}
