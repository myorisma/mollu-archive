import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAccount } from '../account';
import {
  ApiError,
  fetchBosses,
  fetchPublicTactics,
  fetchStudents,
  type Student,
  type TacticList,
} from '../api';
import { useGameButton } from '../components/GameButton';
import {
  ClearButton,
  type DetailFold,
  type FilterChange,
  type FilterData,
  FilterPanel,
  FoldedPanel,
  Segments,
} from '../components/list/FilterPanel';
import { MyTacticCard } from '../components/MyTacticCard';
import { Pager } from '../components/Pager';
import { errorMessage, hasCode } from '../errorMessages';
import { useMediaQuery } from '../navRail';
import {
  askedPage,
  clearConditions,
  detailCount,
  detailQuery,
  filterQuery,
  hasConditions,
  type ListSort,
  listQuery,
  onlyLiked,
  parseFilter,
  SORT_LABELS,
} from '../tactic/listFilter';
import { TacticNames } from '../tactic/names';
import { useArrivalFocus } from '../useArrivalFocus';

const SITE = '몰루 아카이브';
const PATH = '/tactics';
/** Below it the panel folds (direction.md 5.9 "폰"). */
const NARROW = '(width < 48rem)';

/** The panel's data before the students and bosses come: no names, no picks. */
const NO_DATA: FilterData = { students: [], bosses: [], names: new TacticNames([], []) };

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

function documentTitle(page: number): string {
  return page === 1 ? `택틱 목록 · ${SITE}` : `택틱 목록 ${page}페이지 · ${SITE}`;
}

function address(query: string): string {
  return query === '' ? PATH : `${PATH}?${query}`;
}

/** An entry made by a key run (FilterChange). */
type KeyRunState = { keyRun: string };

type DataState =
  | { status: 'loading' }
  | { status: 'loaded'; data: FilterData }
  | { status: 'failed'; error: unknown };

/** The answer for one query; another query's answer is drawn only while the next one loads. */
type Answer = { query: string } & (
  | { status: 'loaded'; list: TacticList }
  | { status: 'failed'; error: unknown }
);

/**
 * `/tactics` (plan step 11, sections 4, 5 and 8; direction.md 5.9): the public tactics, newest
 * first or by likes, with the conditions in the address under the API's names. Anyone may use it;
 * a member also has "작성", the one way into writing a tactic.
 */
export function TacticListPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const asked = askedPage(location.search);
  const page = asked ?? 1;
  const { account, setSessionEnded } = useAccount();
  const member = account.status === 'member';
  // 작성, the list's one primary: the small blue ig-ok (direction.md 5.2).
  const write = useGameButton('ok', { small: true });
  const applied = useMemo(() => parseFilter(location.search, member), [location.search, member]);
  const query = listQuery(location.search, page, member);
  // A link with the liked filter waits for the account: a member's list, not the public one first.
  const waitAccount =
    account.status === 'loading' && new URLSearchParams(location.search).get('liked') === 'true';
  const narrow = useMediaQuery(NARROW);
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);

  // What the panel shows: the address's conditions, or the change just applied ahead of them.
  const [draft, setDraft] = useState(applied);
  // A move of the panel's: the focus stays where it is, even when the page goes back to 1.
  const fromPanel = useRef(false);
  // The detailed conditions the fold knows (detailQuery), null before the first draw.
  const knownDetail = useRef<string | null>(null);

  useEffect(() => {
    setDraft(applied);
  }, [applied]);

  // The key run (FilterChange) the entry on screen belongs to, marked in its history state. Only
  // the screen's own moves continue one: back or forward to such an entry ends it.
  const keyRun =
    navigationType === 'POP' ? undefined : (location.state as KeyRunState | null)?.keyRun;

  // Every control applies at once (direction.md 40.5).
  const change = useCallback<FilterChange>(
    (next, run) => {
      setDraft(next);
      fromPanel.current = true;
      // The fold reads a move to these details as the panel's own, drawn or not.
      knownDetail.current = detailQuery(next);
      // The first page, as a new history entry: back goes to the conditions before. Drawn at once
      // (flushSync), not in a transition: a back pressed right after would otherwise overtake it,
      // and the router, back on the address the screen still shows (same key, same POP), would
      // hand the screen nothing new, leaving the panel's draft and the fold on the move never
      // drawn.
      navigate(address(filterQuery(next)), {
        flushSync: true,
        replace: run !== undefined && run === keyRun,
        state: run === undefined ? null : ({ keyRun: run } satisfies KeyRunState),
      });
    },
    [navigate, keyRun],
  );

  const [data, setData] = useState<DataState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([fetchStudents(signal), fetchBosses(signal)])
      .then(([students, bosses]) => {
        if (signal.aborted) return;
        const sorted = students.students.toSorted(byName);
        setData({
          status: 'loaded',
          data: {
            students: sorted,
            bosses: bosses.bosses,
            names: new TacticNames(sorted, []),
          },
        });
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setData({ status: 'failed', error });
      });
    return () => controller.abort();
  }, []);

  const ready = data.status === 'loaded';
  const filterData = ready ? data.data : NO_DATA;

  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(() => {
    if (asked === null || waitAccount) return;
    const controller = new AbortController();
    fetchPublicTactics(query, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setAnswer({ query, status: 'loaded', list });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // The liked filter of a session that ended: a guest now, whose list is the public one.
        if (error instanceof ApiError && error.status === 401) setSessionEnded();
        else setAnswer({ query, status: 'failed', error });
      });
    return () => controller.abort();
  }, [query, asked, waitAccount, setSessionEnded]);

  // A page number that is not one goes to the first page, in place of the entry.
  useEffect(() => {
    if (asked === null) navigate(address(listQuery(location.search, 1, true)), { replace: true });
  }, [asked, navigate, location.search]);

  const current = answer?.query === query ? answer : null;
  const last = current?.status === 'loaded' ? Math.max(current.list.totalPages, 1) : null;
  const beyond = last !== null && page > last;
  useEffect(() => {
    if (last !== null && page > last) {
      navigate(address(listQuery(location.search, last, true)), { replace: true });
    }
  }, [page, last, navigate, location.search]);

  // The detail fold (direction.md 5.9 "Detail fold"): closed at first. It opens when a detailed
  // condition is set and the address's detailed conditions are not the ones the screen knows: the
  // first load, or a move from outside the panel (back, a link) that brings other ones. The screen
  // knows the ones last drawn and, from the moment the panel applies a change, the panel's, so its
  // own moves, a pager link and the page's own replace of a page number leave the fold as it is.
  // Nothing closes it but its own button.
  const [detailOpen, setDetailOpen] = useState(false);
  const detail = useMemo<DetailFold>(
    () => ({ open: detailOpen, setOpen: setDetailOpen }),
    [detailOpen],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new address, by its key
  useEffect(() => {
    const now = detailQuery(applied);
    const before = knownDetail.current;
    knownDetail.current = now;
    if (before !== now && detailCount(applied) > 0) setDetailOpen(true);
  }, [location.key]);

  // A pager link (PUSH) takes the focus to the heading and says the page; back and forward and the
  // panel's own moves leave the focus alone.
  const [paged, setPaged] = useState(false);
  const shownPage = useRef(page);
  // Every move (the key) uses up the panel's mark, also one that stays on the same page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const panel = fromPanel.current;
    fromPanel.current = false;
    if (shownPage.current === page) return;
    shownPage.current = page;
    setPaged(!panel);
    if (navigationType === 'PUSH' && !panel) heading.current?.focus();
  }, [location.key, page, navigationType]);

  // The list on screen: this query's, or the one before while this one loads.
  const list =
    current?.status === 'failed'
      ? null
      : answer?.status === 'loaded' && !beyond
        ? answer.list
        : null;
  const refused = current?.status === 'failed' && hasCode(current.error, 'invalidFilter');
  const sortChange = (sort: ListSort, move: boolean) =>
    change({ ...draft, sort }, move ? 'sort' : undefined);
  // From the change to the drawn answer (direction.md 39.2); the first load has its own words.
  const pending = current === null && answer !== null;

  return (
    <div className="list-page" data-pending={pending || undefined}>
      <title>{documentTitle(page)}</title>
      <div className="page-head list-head">
        <h1 ref={heading} tabIndex={-1}>
          택틱 목록
        </h1>
        {/* The one way into writing, a member's only (direction.md 5.2, 5.9). */}
        {member && (
          <a className={write.className} style={write.style} href="/tactics/new">
            작성
          </a>
        )}
      </div>
      {data.status === 'loading' && (
        <p role="status" className="visually-hidden">
          조건을 불러오는 중입니다.
        </p>
      )}
      {data.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(data.error, '조건 목록을 불러오지 못했습니다.')}
        </p>
      )}
      {/* Drawn at once, its pickers off until the students and bosses come, so the cards below
          do not drop (direction.md 5.9 "While waiting"). */}
      {narrow ? (
        <FoldedPanel
          filter={draft}
          data={filterData}
          change={change}
          detail={detail}
          member={member}
          loading={!ready}
          failed={data.status === 'failed'}
        />
      ) : (
        <FilterPanel
          filter={draft}
          data={filterData}
          change={change}
          detail={detail}
          member={member}
          loading={!ready}
          failed={data.status === 'failed'}
        />
      )}
      <div className="list-bar">
        <p className="list-count" role="status">
          {list
            ? `${list.totalCount}개`
            : current === null && answer === null
              ? '불러오는 중입니다.'
              : ''}
        </p>
        <Segments<ListSort>
          label="정렬"
          value={draft.sort}
          options={(Object.keys(SORT_LABELS) as ListSort[]).map((value) => ({
            value,
            label: SORT_LABELS[value],
          }))}
          onChange={sortChange}
        />
      </div>
      {/* The results head's loader: shown by CSS only past 150ms of pending (direction.md 39.2). */}
      <div className="list-progress" aria-hidden="true" />
      {current?.status === 'failed' && (
        <div className="list-failed">
          <p role="alert" className="error">
            {refused
              ? errorMessage(current.error)
              : errorMessage(current.error, '택틱 목록을 불러오지 못했습니다.')}
          </p>
          {refused && (
            <p>
              {/* On even when the panel could read nothing of the address. */}
              <button
                type="button"
                className="tool-button danger"
                onClick={() => change(clearConditions(draft))}
              >
                <span aria-hidden="true">×</span>
                조건 초기화
              </button>
            </p>
          )}
        </div>
      )}
      {list &&
        (list.totalCount === 0 ? (
          <div className="list-empty">
            {onlyLiked(applied) ? (
              <>
                <p className="list-empty-title">아직 좋아요한 택틱이 없습니다.</p>
                <p className="list-empty-hint">택틱 페이지의 "좋아요"를 누르면 여기에 모입니다.</p>
              </>
            ) : hasConditions(applied) ? (
              <>
                <p className="list-empty-title">조건에 맞는 택틱이 없습니다.</p>
                <p className="list-empty-hint">
                  조건을 줄이거나 초기화해 보세요. 등급 조건을 걸면 성급을 입력하지 않은 택틱은
                  빠집니다.
                </p>
                <p>
                  <ClearButton filter={draft} change={change} />
                </p>
              </>
            ) : (
              <p className="list-empty-title">아직 전체 공개한 택틱이 없습니다.</p>
            )}
          </div>
        ) : (
          <>
            {/* The My tactics card with the like mark (5.9). The liked filter draws the same card,
                with no remove button: unliking is done on the read screen, and the card leaves the
                filter at the next fetch (spec 14 item 74). */}
            <ul
              className="mine-list board-list"
              // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
              role="list"
              aria-busy={pending || undefined}
            >
              {list.items.map((item) => (
                <MyTacticCard key={item.publicId} item={item} />
              ))}
            </ul>
            {list.totalPages > 1 && (
              <Pager
                page={page}
                totalPages={list.totalPages}
                addressOf={(to) => address(listQuery(location.search, to, true))}
              />
            )}
          </>
        ))}
      {/* Says which page came after a pager move; always here, so a screen reader hears it. */}
      <p className="visually-hidden" aria-live="polite">
        {paged && list && list.totalPages > 1
          ? `${list.totalPages}페이지 가운데 ${page}페이지입니다.`
          : ''}
      </p>
    </div>
  );
}
