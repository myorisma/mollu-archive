import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAccount } from '../account';
import {
  addMyStudents,
  fetchMyStudents,
  fetchStudents,
  type MyStudent,
  type MyStudents,
  removeMyStudents,
  type Student,
} from '../api';
import { VisitorGuide } from '../components/Guards';
import { BookGroups } from '../components/mystudents/BookGroups';
import { MollulogImport } from '../components/mystudents/MollulogImport';
import { RemoveConfirm } from '../components/mystudents/RemoveConfirm';
import { type Busy, SelectBar } from '../components/mystudents/SelectBar';
import { StudentCard } from '../components/mystudents/StudentCard';
import { StudentEditDialog } from '../components/mystudents/StudentEditDialog';
import {
  DropdownFilters,
  type FilterState,
  ImportLink,
  SheetFilters,
  SidePanel,
} from '../components/mystudents/StudentFilters';
import { StudentsTable } from '../components/mystudents/StudentsTable';
import { tableSaved, useTableEdits } from '../components/mystudents/tableEdits';
import { useToast } from '../components/Toast';
import { errorMessage } from '../errorMessages';
import {
  countLine,
  defaultSort,
  type FilterPlace,
  filterPlace,
  ownedMap,
  type SortOrder,
  sortStudents,
  toggled,
  type ViewMode,
  withFormDates,
} from '../myStudents';
import { doneLine, pickLine, splitPicks, withShown } from '../myStudentsPicks';
import { useMediaQuery } from '../navRail';
import {
  type BookFilter,
  bookFilterCount,
  bookSchools,
  EMPTY_BOOK,
  filterBook,
} from '../studentBook';
import { storage } from '../theme';
import { useEntryState, useScrollPlace } from '../useScrollPlace';

const TITLE = '내 학생';
/** 보기 방식 is remembered per device (67.1a). */
export const VIEW_STORAGE_KEY = 'mollu-archive.my-students-view';

/**
 * `/me/students` (spec Step 11l; direction.md 67): every student as small cards, owned ones in
 * colour and the rest in grey, or the owned ones as the 성장 표 (자세히). Members only and
 * private: a guest goes home with the login notice, as 내 택틱.
 */
export function MyStudentsPage() {
  const { account } = useAccount();
  if (account.status === 'member') return <MyStudentsScreen />;
  return (
    <>
      <title>{`${TITLE} · 몰루 아카이브`}</title>
      <h1>{TITLE}</h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '로그인 상태를 확인하지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && <VisitorGuide account={account} />}
    </>
  );
}

type Loaded = { students: Student[]; anyReleasedOn: boolean; owned: Map<number, MyStudent> };

function readView(): ViewMode {
  try {
    return storage()?.getItem(VIEW_STORAGE_KEY) === 'table' ? 'table' : 'cards';
  } catch {
    return 'cards';
  }
}

function MyStudentsScreen() {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // Back from a student (the card names link there, 68.4) finds the list where it was.
  useScrollPlace(data !== null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 시도 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    setFailed(null);
    Promise.all([
      fetchStudents(controller.signal),
      tableSaved().then(() => fetchMyStudents(controller.signal)),
    ])
      .then(([list, mine]) =>
        setData({
          students: list.students,
          anyReleasedOn: list.anyReleasedOn,
          owned: ownedMap(mine.students),
        }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailed(error);
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="mys">
      <title>{`${TITLE} · 몰루 아카이브`}</title>
      <h1>{TITLE}</h1>
      {data ? (
        <StudentsView data={data} setData={setData} />
      ) : failed ? (
        <div role="alert" className="error">
          <p>{errorMessage(failed, '내 학생을 불러오지 못했습니다.')}</p>
          <p>
            <button type="button" className="text-action" onClick={() => setAttempt(attempt + 1)}>
              다시 시도
            </button>
          </p>
        </div>
      ) : (
        <p role="status">불러오는 중입니다.</p>
      )}
    </div>
  );
}

/** Where the filters go by the width of the main column (67.1): measured on this page's box. */
export function useFilterPlace(box: RefObject<HTMLElement | null>, table: boolean): FilterPlace {
  const phone = useMediaQuery('(width < 40rem)');
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  // Not measured (jsdom): the side panel.
  return filterPlace(width ?? Number.POSITIVE_INFINITY, rem, phone, table);
}

/** What the edit dialog is open on: the student, the card that opened it, and whether it was added. */
type Editing = { student: Student; button: HTMLButtonElement; added: boolean };

function StudentsView({
  data,
  setData,
}: {
  data: Loaded;
  setData: (update: (now: Loaded | null) => Loaded | null) => void;
}) {
  // Kept per history entry, so Back from a student finds them as they were.
  const [filter, setFilter] = useEntryState<BookFilter>('my-students-filter', EMPTY_BOOK);
  const [order, setOrder] = useEntryState<SortOrder>(
    'my-students-order',
    defaultSort(data.anyReleasedOn),
  );
  const [view, setViewState] = useState<ViewMode>(readView);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const count = useRef<HTMLParagraphElement>(null);
  const toast = useToast();
  const table = view === 'table';
  const place = useFilterPlace(box, table);
  /** The filter's place when a 보기 방식 part was pressed, until the new view is drawn. */
  const pressedIn = useRef<FilterPlace | null>(null);

  const [selecting, setSelecting] = useState(false);
  const [picks, setPicks] = useState<number[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [asking, setAsking] = useState(false);
  const selectButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const registerButton = useRef<HTMLButtonElement>(null);
  /** A final just went with its count: the focus moves to the one left (84.4; rules.md focus). */
  const refocus = useRef<'remove' | 'register' | null>(null);
  /** The mode just closed: the focus goes back to 「여러 명 선택」 (84.4). */
  const left = useRef(false);
  const phone = useMediaQuery('(width < 40rem)');

  const leave = () => {
    setSelecting(false);
    setPicks([]);
    left.current = true;
  };

  const setView = (next: ViewMode) => {
    // An added student's edit dialog is about to open, over its card.
    if (adding !== null || busy !== null) return;
    // 자세히 has no selection mode: it drops the picks (84.4).
    if (next === 'table' && selecting) {
      setSelecting(false);
      setPicks([]);
    }
    if (next !== view) pressedIn.current = place;
    setViewState(next);
    try {
      storage()?.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Not remembered: the page keeps it.
    }
  };

  const { students, owned } = data;
  const shown = useMemo(
    () =>
      sortStudents(
        filterBook(withFormDates(students), filter, owned, table),
        owned,
        order,
        filter.ownership.length === 0,
      ),
    [students, owned, filter, order, table],
  );
  const line = countLine(shown, owned, order, table);
  const schools = useMemo(() => bookSchools(students), [students]);
  const filters = bookFilterCount(filter, table);
  const reset = () => setFilter(EMPTY_BOOK);
  const set = (part: Partial<BookFilter>) => setFilter({ ...filter, ...part });
  const openImport = (opener: HTMLButtonElement | null) => {
    // An added student's edit dialog is about to open.
    if (adding !== null) return false;
    // The import compares with what is saved, and leaves out the rows that cannot be.
    tableEdits.leaveTable();
    returnFocus.current = opener;
    setImporting(true);
    return true;
  };
  // 학생부's groups after 보유 (direction.md 84.2); the count stays on the count line.
  const state: FilterState = {
    filter,
    setFilter: set,
    order,
    setOrder,
    view,
    setView,
    openImport,
    groups: <BookGroups filter={filter} set={set} schools={schools} />,
    count: filters,
    reset,
  };

  const takeList = (list: MyStudents) =>
    setData((now) => (now ? { ...now, owned: ownedMap(list.students) } : now));
  const tableEdits = useTableEdits(students, owned, takeList);

  // The pressed plate went with its place: the focus goes to the one that replaces it (67.1).
  useEffect(() => {
    if (pressedIn.current !== null && pressedIn.current !== place)
      box.current?.querySelector<HTMLElement>('.mys-view-part.is-on')?.focus();
    pressedIn.current = null;
  });

  // The card that opened the dialog may be filtered out by what was done in it.
  useEffect(() => {
    if (editing === null && !importing && returnFocus.current?.isConnected === false) {
      returnFocus.current = null;
      count.current?.focus();
    }
  }, [editing, importing]);

  useEffect(() => {
    if (!selecting && left.current) selectButton.current?.focus();
    left.current = false;
  }, [selecting]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after the picks change
  useEffect(() => {
    const target = refocus.current === 'remove' ? removeButton : registerButton;
    if (refocus.current !== null && busy === null) {
      refocus.current = null;
      target.current?.focus();
    }
  }, [picks, busy, asking]);

  // Esc leaves the mode as 취소 does, while no window is open (84.4).
  // biome-ignore lint/correctness/useExhaustiveDependencies: leave only sets state
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || busy !== null) return;
      if (document.querySelector('dialog[open], .mys-dropdown:not([hidden])')) return;
      // Used here: the toasts leave it (65.4).
      event.preventDefault();
      leave();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selecting, busy]);

  const split = splitPicks(picks, owned);
  const byId = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const shownIds = shown.map((student) => student.id);
  const picked = new Set(picks);

  async function register() {
    setBusy('add');
    try {
      takeList(await addMyStudents(split.add));
      toast('done', doneLine(split.add.length, 0));
      // The 보유 picks stay, with only their final (84.4 "Mixed picks").
      if (split.remove.length > 0) {
        refocus.current = 'remove';
        setPicks(split.remove);
      } else leave();
    } catch (error) {
      toast('error', errorMessage(error, '학생을 추가하지 못했습니다.'));
    } finally {
      setBusy(null);
    }
  }

  /** The confirm's yes: the remove, then the 미보유 picks' add; the last answer is the list. */
  async function removePicks() {
    setBusy('remove');
    try {
      const list = await removeMyStudents(split.remove);
      for (const id of split.remove) tableEdits.discard(id);
      takeList(list);
    } catch (error) {
      setBusy(null);
      throw error;
    }
    setAsking(false);
    try {
      if (split.add.length > 0) takeList(await addMyStudents(split.add));
    } catch (error) {
      // The remove went through: say so before the add's error.
      toast('done', doneLine(0, split.remove.length));
      toast('error', errorMessage(error, '학생을 추가하지 못했습니다.'));
      refocus.current = 'register';
      setPicks(split.add);
      setBusy(null);
      return;
    }
    toast('done', doneLine(split.add.length, split.remove.length));
    setBusy(null);
    leave();
  }

  async function press(student: Student, button: HTMLButtonElement) {
    if (selecting) {
      if (busy === null) setPicks(toggled(picks, student.id));
      return;
    }
    // One card at a time: not while an add or a table save is out, nor over an open dialog.
    if (adding !== null || editing !== null || tableEdits.saving) return;
    returnFocus.current = button;
    if (owned.has(student.id)) {
      setEditing({ student, button, added: false });
      return;
    }
    setAdding(student.id);
    try {
      takeList(await addMyStudents([student.id]));
      setEditing({ student, button, added: true });
    } catch (error) {
      toast('error', errorMessage(error, '학생을 추가하지 못했습니다.'));
    } finally {
      setAdding(null);
    }
  }

  const nothingOwned = owned.size === 0;
  const editingMine = editing ? owned.get(editing.student.id) : undefined;

  return (
    <div
      ref={box}
      className={`mys-body is-${place}${table ? ' is-table' : ''}${selecting && picks.length > 0 ? ' has-bar' : ''}`}
    >
      <div className="mys-main">
        {place === 'dropdown' && <DropdownFilters state={state} />}
        <div className="mys-count-line">
          <p ref={count} className="mys-count" aria-live="polite" tabIndex={-1}>
            <span className="mys-count-n">{line.count}</span>{' '}
            <span className="mys-count-detail">{line.detail}</span>
          </p>
          {!table && (
            <button
              ref={selectButton}
              type="button"
              className="text-action mys-select"
              onClick={() => {
                // Not while a grey card is being added or the table saves (its popup would open over the mode).
                if (busy !== null || adding !== null || tableEdits.saving) return;
                if (selecting) leave();
                else setSelecting(true);
              }}
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                <rect
                  x="2"
                  y="2"
                  width="12"
                  height="12"
                  rx="2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path d="M5 8.2l2 2 4-4.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
              {selecting ? '선택 끝내기' : phone ? '선택' : '여러 명 선택'}
            </button>
          )}
        </div>
        {nothingOwned && !table && (
          <p className="mys-empty-line">
            아직 보유한 학생이 없습니다. 흑백 학생을 눌러 추가하거나 몰루로그에서 가져올 수
            있습니다.
          </p>
        )}
        {shown.length === 0 ? (
          <div className="list-empty">
            <p className="list-empty-title">
              {table && nothingOwned && filters === 0
                ? '아직 보유한 학생이 없습니다.'
                : '조건에 맞는 학생이 없습니다.'}
            </p>
            {filters > 0 && (
              <p>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    count.current?.focus();
                    reset();
                  }}
                >
                  필터 초기화
                </button>
              </p>
            )}
          </div>
        ) : table ? (
          <StudentsTable students={shown} owned={owned} table={tableEdits} />
        ) : (
          <ul
            className="mys-grid"
            aria-label="학생 목록"
            aria-busy={adding !== null || busy !== null || tableEdits.saving || undefined}
          >
            {shown.map((student) => (
              <StudentCard
                key={student.id}
                student={student}
                mine={owned.get(student.id)}
                picked={selecting ? picked.has(student.id) : undefined}
                onPress={(button) => void press(student, button)}
              />
            ))}
          </ul>
        )}
        {/* Mounted before the first pick, so the first count is said (84.4). */}
        <p className="visually-hidden" aria-live="polite">
          {selecting && picks.length > 0 ? pickLine(split.add.length, split.remove.length) : ''}
        </p>
        {selecting && picks.length > 0 && (
          <SelectBar
            faces={picks.flatMap((id) => byId.get(id) ?? [])}
            add={split.add.length}
            remove={split.remove.length}
            shown={shown.length}
            allShownPicked={shownIds.every((id) => picked.has(id))}
            busy={busy}
            removeButton={removeButton}
            registerButton={registerButton}
            onSelectAll={() => setPicks(withShown(picks, shownIds))}
            onCancel={() => {
              if (busy === null) leave();
            }}
            onRegister={() => void register()}
            onRemove={() => setAsking(true)}
          />
        )}
      </div>
      {place === 'side' && (
        <div className="mys-side is-fixed-head">
          <SidePanel state={state} />
          <ImportLink onPress={openImport} />
        </div>
      )}
      {place === 'sheet' && <SheetFilters state={state} shown={shown.length} />}
      {importing && (
        <MollulogImport
          students={students}
          owned={owned}
          table={tableEdits}
          returnFocus={returnFocus}
          onSaved={takeList}
          onClose={() => setImporting(false)}
        />
      )}
      {editing && editingMine && (
        <StudentEditDialog
          key={editing.student.id}
          student={editing.student}
          mine={editingMine}
          added={editing.added}
          returnFocus={returnFocus}
          onSaved={(list) => {
            tableEdits.discard(editing.student.id);
            takeList(list);
          }}
          onRemoved={(list) => {
            tableEdits.discard(editing.student.id);
            takeList(list);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {asking && (
        <RemoveConfirm
          names={split.remove.map((id) => byId.get(id)?.name ?? '')}
          confirm={`${split.remove.length}명 빼기`}
          also={
            split.add.length > 0
              ? `선택한 미보유 ${split.add.length}명은 함께 등록됩니다.`
              : undefined
          }
          run={removePicks}
          onCancel={() => setAsking(false)}
          returnFocus={removeButton}
        />
      )}
    </div>
  );
}
