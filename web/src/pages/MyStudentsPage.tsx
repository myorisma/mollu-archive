import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAccount } from '../account';
import {
  addMyStudents,
  fetchMyStudents,
  fetchStudents,
  type MyStudent,
  type MyStudents,
  type Student,
} from '../api';
import { VisitorGuide } from '../components/Guards';
import { BookGroups } from '../components/mystudents/BookGroups';
import { MollulogImport } from '../components/mystudents/MollulogImport';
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
  type ViewMode,
  withFormDates,
} from '../myStudents';
import { useMediaQuery } from '../navRail';
import {
  type BookFilter,
  bookFilterCount,
  bookSchools,
  EMPTY_BOOK,
  filterBook,
} from '../studentBook';
import { storage } from '../theme';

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
  const [filter, setFilter] = useState<BookFilter>(EMPTY_BOOK);
  const [order, setOrder] = useState<SortOrder>(() => defaultSort(data.anyReleasedOn));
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

  const setView = (next: ViewMode) => {
    // An added student's edit dialog is about to open, over its card.
    if (adding !== null) return;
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

  async function press(student: Student, button: HTMLButtonElement) {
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
    <div ref={box} className={`mys-body is-${place}${table ? ' is-table' : ''}`}>
      <div className="mys-main">
        {place === 'dropdown' && <DropdownFilters state={state} />}
        <p ref={count} className="mys-count" aria-live="polite" tabIndex={-1}>
          <span className="mys-count-n">{line.count}</span>{' '}
          <span className="mys-count-detail">{line.detail}</span>
        </p>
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
            aria-busy={adding !== null || tableEdits.saving || undefined}
          >
            {shown.map((student) => (
              <StudentCard
                key={student.id}
                student={student}
                mine={owned.get(student.id)}
                onPress={(button) => void press(student, button)}
              />
            ))}
          </ul>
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
          onRemoved={(id) => {
            tableEdits.discard(id);
            setData((now) => {
              if (!now) return now;
              const next = new Map(now.owned);
              next.delete(id);
              return { ...now, owned: next };
            });
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
