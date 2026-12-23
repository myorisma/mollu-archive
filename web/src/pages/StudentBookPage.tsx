import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { fetchStudents, type Student, type StudentList } from '../api';
import { BookGroups } from '../components/mystudents/BookGroups';
import {
  DropdownFilters,
  type FilterState,
  SheetFilters,
  SidePanel,
} from '../components/mystudents/StudentFilters';

import { PortraitName, PortraitPicture } from '../components/StudentPortrait';
import { SoonTag } from '../components/Tag';
import { errorMessage } from '../errorMessages';
import { BOOK_PATH, defaultSort, type SortOrder, withFormDates } from '../myStudents';
import {
  BOOK_ORDERS,
  type BookFilter,
  bookCountLine,
  bookFilterCount,
  bookQuery,
  bookSchools,
  EMPTY_BOOK,
  filterBook,
  parseBook,
  type SchoolChip,
  sortBook,
} from '../studentBook';
import { FROM_BOOK } from '../studentDetail';
import { useArrivalFocus } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';
import { useFilterPlace } from './MyStudentsPage';

const TITLE = '학생부';

/**
 * `/students` (spec 7 "학생부"; Step 12 plan 5.1 and A2.1; direction.md 68.1): every student, the
 * 예정 ones too, as 내 학생's grid of portrait cards with its filters and sorts less what is about the member.
 * Open to everyone. A card is a link to the student's detail. The filters and the order live in
 * the address, replaced as they change, so Back from a detail finds the same grid.
 */
export function StudentBookPage() {
  const [data, setData] = useState<StudentList | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 시도 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    setFailed(null);
    fetchStudents(controller.signal)
      .then(setData)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailed(error);
      });
    return () => controller.abort();
  }, [attempt]);

  // Until the list says otherwise, some student has a 출시일 (the default order is 최신순).
  const defaultOrder = defaultSort(data?.anyReleasedOn ?? true);
  const { filter: asked, order, setBoth } = useAddressFilter(defaultOrder);
  const schools = useMemo(() => bookSchools(data?.students ?? []), [data]);
  // Once the list is in, an address school no student has is let go of: it would match nobody and
  // leave nothing to unpress. The page draws the cleaned filter at once, and the address follows.
  const filter = useMemo(
    () => (data ? withSchools(asked, schools) : asked),
    [data, asked, schools],
  );
  const { search } = useLocation();
  const [, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (!data) return;
    const parsed = parseBook(search, defaultOrder);
    const cleaned = withSchools(parsed.filter, schools);
    // Only when the cleaned value differs, so the replaced address does not come back here.
    if (cleaned.schools.length < parsed.filter.schools.length)
      setSearchParams(bookQuery(cleaned, parsed.order, defaultOrder), { replace: true });
  }, [data, search, schools, defaultOrder, setSearchParams]);
  const filters = bookFilterCount(filter);
  const reset = () => setBoth(EMPTY_BOOK, order);
  const state: FilterState = {
    filter,
    // 내 학생's groups set their part; the page's own groups stay.
    setFilter: (next) => setBoth({ ...filter, ...next }, order),
    order,
    setOrder: (next) => setBoth(filter, next),
    orders: BOOK_ORDERS,
    moreGroups: (
      <BookGroups
        filter={filter}
        set={(part) => setBoth({ ...filter, ...part }, order)}
        schools={schools}
      />
    ),
    count: filters,
    reset,
  };

  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  // Back from a detail comes back to the grid's scroll place (68.1).
  useScrollPlace(data !== null);
  const box = useRef<HTMLDivElement>(null);
  const count = useRef<HTMLParagraphElement>(null);
  const place = useFilterPlace(box, false);
  const shown = useMemo(
    () => (data ? sortBook(filterBook(withFormDates(data.students), filter), order) : []),
    [data, filter, order],
  );
  const line = bookCountLine(shown, order);

  return (
    <div className="mys">
      <title>{`${TITLE} · 몰루 아카이브`}</title>
      <h1 ref={heading} tabIndex={-1}>
        {TITLE}
      </h1>
      <p className="mys-lead">학생을 누르면 학생 정보와 이 학생이 쓰인 택틱을 볼 수 있습니다.</p>
      <div ref={box} className={`mys-body is-${place}`}>
        <div className="mys-main">
          {place === 'dropdown' && <DropdownFilters state={state} />}
          {/* The count line keeps its height while loading (68.1 "States"). */}
          <p ref={count} className="mys-count" aria-live="polite" tabIndex={-1}>
            {data ? (
              <>
                <span className="mys-count-n">{line.count}</span>{' '}
                <span className="mys-count-detail">{line.detail}</span>
              </>
            ) : (
              <span className="mys-count-n" aria-hidden="true">
                {'\u00a0'}
              </span>
            )}
          </p>
          {data ? (
            shown.length === 0 ? (
              <div className="list-empty">
                <p className="list-empty-title">조건에 맞는 학생이 없습니다.</p>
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
            ) : (
              <ul className="mys-grid" aria-label="학생 목록">
                {shown.map((student) => (
                  <BookCard key={student.id} student={student} />
                ))}
              </ul>
            )
          ) : failed ? (
            <div role="alert" className="error">
              <p>{errorMessage(failed, '학생 목록을 불러오지 못했습니다.')}</p>
              <p>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => setAttempt(attempt + 1)}
                >
                  다시 시도
                </button>
              </p>
            </div>
          ) : (
            <p role="status">불러오는 중입니다.</p>
          )}
        </div>
        {place === 'side' && (
          <div className="mys-side">
            <SidePanel state={state} />
          </div>
        )}
        {place === 'sheet' && <SheetFilters state={state} shown={shown.length} />}
      </div>
    </div>
  );
}

/** [filter] with only the schools that have a chip. */
function withSchools(filter: BookFilter, schools: readonly SchoolChip[]): BookFilter {
  const schoolsKept = filter.schools.filter((code) => schools.some((chip) => chip.value === code));
  return schoolsKept.length < filter.schools.length ? { ...filter, schools: schoolsKept } : filter;
}

/**
 * The filter and the order, kept in the address with replace (68.1). The page holds what was
 * last written, so typing in the name field never waits on the router; an address it did not
 * write (the menu's 학생부 pressed on a filtered page) is read again.
 */
function useAddressFilter(defaultOrder: SortOrder) {
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState(location.search);
  const written = useRef(location.search);
  if (location.search !== written.current) {
    written.current = location.search;
    setSearch(location.search);
  }
  const { filter, order } = useMemo(() => parseBook(search, defaultOrder), [search, defaultOrder]);
  const setBoth = (nextFilter: BookFilter, nextOrder: SortOrder) => {
    const query = bookQuery(nextFilter, nextOrder, defaultOrder);
    const next = query === '' ? '' : `?${query}`;
    written.current = next;
    setSearch(next);
    // Drawn at once, not in the router's transition: a render in between would read the old
    // address as one the page did not write and put the field back (FilteredTactics does the same).
    navigate(`${BOOK_PATH}${next}`, { replace: true, flushSync: true });
  };
  return { filter, order, setBoth };
}

/**
 * One student (68.1 "Card"): 내 학생's portrait card in colour with no star band, the whole card a
 * link to the detail. A 예정 student (not out in Korea, A2.1) gets the shared tag "예정" (size s) at
 * the picture's top left (direction.md 69), after the name in the DOM: the link reads "안나, 예정".
 */
function BookCard({ student }: { student: Student }) {
  return (
    <li className="portrait portrait-small mys-card">
      <Link
        className="mys-card-button book-card"
        to={`${BOOK_PATH}/${student.id}`}
        state={FROM_BOOK}
      >
        <PortraitPicture collectionUrl={student.collectionUrl} imageUrl={student.imageUrl} />
        <PortraitName name={student.name} />
        {!student.releasedGlobal && (
          <>
            <span className="visually-hidden">, </span>
            <SoonTag size="s" />
          </>
        )}
      </Link>
    </li>
  );
}
