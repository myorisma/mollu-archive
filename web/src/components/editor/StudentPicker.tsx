import { type KeyboardEvent, type RefObject, useEffect, useId, useState } from 'react';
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
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';

/**
 * A student the picker offers: why it cannot be picked when it cannot, and whether it is picked
 * now (the list's pickers, drawn as `aria-selected`).
 */
export type PickChoice = { student: Student; off?: string; pressed?: boolean };

/** The hint before a name is typed (direction.md 5.8 "입력 전", 22절 "입력 전 안내"). */
export const SEARCH_HINT = '이름, 별칭, 초성으로 찾습니다. 예: 시로코, 수시노, ㅅㄹㅋ';

/** What the status line says (direction.md 5.8 "순서와 상한"). */
function statusText(query: string, found: number): string {
  if (searchText(query) === '') return SEARCH_HINT;
  if (found === 0) return `‘${query.trim()}’에 맞는 학생이 없습니다.`;
  if (found > SEARCH_LIMIT) {
    return `${found}명 가운데 ${SEARCH_LIMIT}명을 보입니다. 더 적어 좁혀 보세요.`;
  }
  return `${found}명`;
}

/**
 * The student picker (plan step 8, section 4.8; direction.md 5.8 "학생 고르기 창(검색)"): a modal
 * that lists no one until a name is typed, then the matching students as 44px rows, the face, the
 * name and at the row's end its state ("넣기"/"고르기", "✓ 고름", or why it cannot be picked).
 * [choices] is already the list the place may take (rules.ts leaves out who may not be there);
 * [toNamed] gives each the editor's name, which the search matches (studentSearch.ts) together
 * with the student's aliases; a row found by an alias only says which one ("별칭 수시노").
 *
 * The search box is a combobox and the rows a listbox: the focus stays in the box, the arrows move
 * the active row (`aria-activedescendant`, stopping at the ends), a new query makes the first row
 * active, and Enter presses it. The caller closes the window on a pick when one pick is all (a
 * party place); the list's pickers (direction.md 5.9) stay open with the query kept, show
 * [PickChoice.pressed] as selected, and [done] names the one primary button that closes them
 * ("다 골랐습니다") in place of "닫기". [many] marks a picker of several students: the row of the
 * picked ones above the box, `aria-multiselectable`, and "넣기"; [pickedWord] is what a picked row
 * says after "✓" ("고름", or "조력자" in the assist picker). [returnFocus] is the button that opened
 * it, which takes the focus back when it closes (WebKit does not focus a clicked
 * button).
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
  pickedWord = '고름',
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
  const [active, setActive] = useState(0);
  const searchId = useId();
  const statusId = useId();
  const listId = useId();
  const pickedLabelId = useId();

  const searchable = (student: Student): Searchable => ({
    name: toNamed(student).name,
    aliases: student.aliases,
  });
  const found = searchStudents(choices, query, (each) => searchable(each.student));
  const shown = found.slice(0, SEARCH_LIMIT);
  const current = shown.length === 0 ? -1 : Math.min(active, shown.length - 1);
  const optionId = (student: Student) => `${listId}-${student.id}`;
  const activeId = current < 0 ? undefined : optionId(shown[current].student);
  const picked = many ? choices.filter((each) => each.pressed) : [];

  // The active row stays in sight as the arrows move it (jsdom has no scrollIntoView).
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function press(choice: PickChoice) {
    if (!choice.off) onPick(choice.student);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // A key that ends a Hangul syllable belongs to the input method; some browsers send the Enter
    // again once the syllable is done, and that one presses the row.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (current < 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(Math.max(0, Math.min(shown.length - 1, current + step)));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (current >= 0) press(shown[current]);
    }
  }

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
            고른 학생
          </p>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ul className="picker-picked-list" role="list" aria-labelledby={pickedLabelId}>
            {picked.map((each) => (
              <li key={each.student.id}>
                <PickedPill
                  student={toNamed(each.student)}
                  onRemove={() => {
                    onPick(each.student);
                    document.getElementById(searchId)?.focus();
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="field picker-search">
        <label htmlFor={searchId}>이름으로 찾기</label>
        <input
          className="picker-search-input"
          id={searchId}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={shown.length > 0}
          aria-activedescendant={activeId}
          aria-describedby={statusId}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <p id={statusId} className="hint picker-status" aria-live="polite">
        {statusText(query, found.length)}
      </p>
      <div
        id={listId}
        className="picker-rows"
        role="listbox"
        aria-label="찾은 학생"
        aria-multiselectable={many || undefined}
        hidden={shown.length === 0}
      >
        {shown.map((each, at) => (
          <PickRow
            key={each.student.id}
            id={optionId(each.student)}
            student={toNamed(each.student)}
            choice={each}
            alias={matchedAlias(searchable(each.student), query)}
            active={at === current}
            stateWord={each.pressed ? `✓ ${pickedWord}` : many ? '넣기' : '고르기'}
            onPress={() => {
              setActive(at);
              press(each);
            }}
          />
        ))}
      </div>
      <p className="dialog-actions">
        <button type="button" className={done ? 'primary-button' : 'button'} onClick={onClose}>
          {done ?? '닫기'}
        </button>
      </p>
    </Dialog>
  );
}

/**
 * One found student (direction.md 5.8 "찾은 학생 줄"): an option of the listbox, the whole row one
 * place to press. The state pill is drawn for the eye; the row's `aria-selected` says it. A row
 * that cannot be picked is `aria-disabled` with its reason in its name. A row found by an alias
 * only shows it after the name (direction.md 22절), which also puts it in the row's name.
 */
function PickRow({
  id,
  student,
  choice,
  alias,
  active,
  stateWord,
  onPress,
}: {
  id: string;
  student: NamedStudent;
  choice: PickChoice;
  alias: string | null;
  active: boolean;
  stateWord: string;
  onPress: () => void;
}) {
  const face = useFace(student.imageUrl);
  const classes = ['picker-row'];
  if (active) classes.push('is-active');
  if (choice.off) classes.push('is-off');
  if (choice.pressed) classes.push('is-picked');
  if (alias) classes.push('has-alias');
  // The row is named by its own words, the state word left out (aria-hidden; aria-selected says
  // it): "호시노(수영복) 별칭 수시노", "호시노(수영복) 이 파티에 있습니다.". Chromium puts a space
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
      {choice.off ? (
        <span className="picker-row-why">{choice.off}</span>
      ) : (
        <span className="picker-row-state" aria-hidden="true">
          {stateWord}
        </span>
      )}
    </div>
  );
}

/** A picked student above the search box (direction.md 5.8 "고른 학생 줄"): a press takes it out. */
function PickedPill({ student, onRemove }: { student: NamedStudent; onRemove: () => void }) {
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
