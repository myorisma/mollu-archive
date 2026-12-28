import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAccount } from '../../account';
import { ApiError, fetchBosses, fetchStudents, type Student } from '../../api';
import { errorMessage, hasCode } from '../../errorMessages';
import { useMediaQuery } from '../../navRail';
import {
  askedPage,
  clearConditions,
  detailCount,
  detailQuery,
  filterQuery,
  type ListFilter,
  type ListScreen,
  listQuery,
  parseFilter,
} from '../../tactic/listFilter';
import { TacticNames } from '../../tactic/names';
import { useArrivalFocus } from '../../useArrivalFocus';
import { useEntryState, useScrollPlace } from '../../useScrollPlace';
import { MyTacticCard, type TacticCardItem } from '../MyTacticCard';
import { Pager } from '../Pager';
import {
  ClearButton,
  type DetailFold,
  type FilterChange,
  type FilterData,
  FilterPanel,
  FoldedPanel,
  Segments,
} from './FilterPanel';

const SITE = '몰루 아카이브';
/** Below it the panel folds (direction.md 5.9 "폰"). */
const NARROW = '(width < 48rem)';

/** The panel's data before the students and bosses come: no names, no picks. */
const NO_DATA: FilterData = { students: [], bosses: [], names: new TacticNames([], []) };

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** One page of cards, as both lists answer. */
export type CardList = { items: TacticCardItem[]; totalCount: number; totalPages: number };

/** An entry made by a key run (FilterChange). */
type KeyRunState = { keyRun: string };

type DataState =
  | { status: 'loading' }
  | { status: 'loaded'; data: FilterData }
  | { status: 'failed'; error: unknown };

/** The answer for one query; another query's answer is drawn only while the next one loads. */
type Answer = { query: string } & (
  | { status: 'loaded'; list: CardList }
  | { status: 'failed'; error: unknown }
);

/**
 * A list of tactic cards with the filter panel, the results head and its loader, and the pages
 * (direction.md 5.9, 39, 40), the conditions in the address under the API's names. The tactic
 * list and My tactics are this part with their own [screen] (41).
 */
export function FilteredTactics({
  screen,
  heading: headingText,
  headEnd,
  notice,
  member,
  waitAccount = false,
  fetchList,
  failedWords,
  plainEmpty,
  reloadOnShow = false,
  focusHeading = false,
  cardState,
}: {
  screen: ListScreen;
  /** The h1's words, also the document title's. */
  heading: string;
  /** At the h1's line end: the list's "작성". */
  headEnd?: ReactNode;
  /** Under the head: My tactics' suspension notice. */
  notice?: ReactNode;
  member: boolean;
  /** Holds the request (the list's liked link while the account loads). */
  waitAccount?: boolean;
  fetchList: (query: string, signal: AbortSignal) => Promise<CardList>;
  failedWords: string;
  /** An empty answer's box when it is not "조건에 맞는 택틱이 없습니다.", or null for that one. */
  plainEmpty: (filter: ListFilter) => ReactNode;
  /** Asks again when the browser brings the page back as it left it (its back/forward cache). */
  reloadOnShow?: boolean;
  /** Takes the focus to the h1 on the first draw: My tactics after a delete (direction.md 65.4). */
  focusHeading?: boolean;
  /** The entry state each card's link hands on: the tactic list's (fromList). */
  cardState?: unknown;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const asked = askedPage(location.search);
  const page = asked ?? 1;
  const { setSessionEnded } = useAccount();
  const address = (query: string) => (query === '' ? screen.path : `${screen.path}?${query}`);
  const applied = useMemo(
    () => parseFilter(location.search, member, screen),
    [location.search, member, screen],
  );
  const query = listQuery(location.search, page, member, screen);
  const narrow = useMediaQuery(NARROW);
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const firstFocus = useRef(focusHeading);
  useEffect(() => {
    if (firstFocus.current) heading.current?.focus();
  }, []);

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
      // The first page, as a new history entry (or, within a key run, in place of the run's):
      // back goes to the conditions before. Drawn at once (flushSync), not in a transition: a back
      // pressed right after would otherwise overtake it, and the router, back on the address the
      // screen still shows (same key, same POP), would hand the screen nothing new, leaving the
      // panel's draft and the fold on the move never drawn.
      const query = filterQuery(next, 1, screen);
      navigate(query === '' ? screen.path : `${screen.path}?${query}`, {
        flushSync: true,
        replace: run !== undefined && run === keyRun,
        state: run === undefined ? null : ({ keyRun: run } satisfies KeyRunState),
      });
    },
    [navigate, screen, keyRun],
  );

  const [data, setData] = useState<DataState>({ status: 'loading' });
  // Counts the presses of the conditions' 다시 불러오기.
  const [dataLoads, setDataLoads] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: dataLoads asks again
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
  }, [dataLoads]);

  const ready = data.status === 'loaded';
  const filterData = ready ? data.data : NO_DATA;

  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);
  // [reloads] is in the list to load again after the browser brought the page back as it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above; fetchList is the screen's
  useEffect(() => {
    if (asked === null || waitAccount) return;
    const controller = new AbortController();
    fetchList(query, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setAnswer({ query, status: 'loaded', list });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // A session that ended (the list's liked filter, or My tactics): a guest now.
        if (error instanceof ApiError && error.status === 401) setSessionEnded();
        else setAnswer({ query, status: 'failed', error });
      });
    return () => controller.abort();
  }, [query, asked, waitAccount, reloads, setSessionEnded]);

  // Back from another screen, the browser may show this page as it left it, with a tactic deleted
  // since, or the list of a session that ended: ask again.
  useEffect(() => {
    if (!reloadOnShow) return;
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setAnswer(null);
      setReloads((count) => count + 1);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [reloadOnShow]);

  // A page number that is not one goes to the first page, in place of the entry.
  // biome-ignore lint/correctness/useExhaustiveDependencies: address follows the screen
  useEffect(() => {
    if (asked === null) {
      navigate(address(listQuery(location.search, 1, true, screen)), { replace: true });
    }
  }, [asked, navigate, location.search, screen]);

  const current = answer?.query === query ? answer : null;
  const last = current?.status === 'loaded' ? Math.max(current.list.totalPages, 1) : null;
  const beyond = last !== null && page > last;
  // biome-ignore lint/correctness/useExhaustiveDependencies: address follows the screen
  useEffect(() => {
    if (last !== null && page > last) {
      navigate(address(listQuery(location.search, last, true, screen)), { replace: true });
    }
  }, [page, last, navigate, location.search, screen]);

  // The detail fold (direction.md 5.9 "Detail fold"): closed at first. It opens when a detailed
  // condition is set and the address's detailed conditions are not the ones the screen knows: the
  // first load, or a move from outside the panel (back, a link) that brings other ones. The screen
  // knows the ones last drawn and, from the moment the panel applies a change, the panel's, so its
  // own moves, a pager link and the page's own replace of a page number leave the fold as it is.
  // Nothing closes it but its own button.
  const [detailOpen, setDetailOpen] = useEntryState('list-detail', false);
  const detail = useMemo<DetailFold>(
    () => ({ open: detailOpen, setOpen: setDetailOpen }),
    [detailOpen, setDetailOpen],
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
  // The list's own failure that 조건 초기화 cannot answer (the conditions' button then asks both).
  const listFailed = current?.status === 'failed' && !refused;
  const bothFailed = listFailed && data.status === 'failed';
  const sortChange = (sort: string, move: boolean) =>
    change({ ...draft, sort }, move ? 'sort' : undefined);
  // From the change to the drawn answer (direction.md 39.2); the first load has its own words.
  const pending = current === null && answer !== null;
  // Back, or a read screen's "‹ 택틱 목록", comes back to the list's scroll place (5.10c).
  useScrollPlace(list !== null);

  return (
    <div className="list-page" data-pending={pending || undefined}>
      <title>
        {page === 1 ? `${headingText} · ${SITE}` : `${headingText} ${page}페이지 · ${SITE}`}
      </title>
      <div className="page-head list-head">
        <h1 ref={heading} tabIndex={-1}>
          {headingText}
        </h1>
        {headEnd}
      </div>
      {notice}
      {data.status === 'loading' && (
        <p role="status" className="visually-hidden">
          조건을 불러오는 중입니다.
        </p>
      )}
      {data.status === 'failed' && (
        <div className="list-failed">
          <p role="alert" className="error">
            {errorMessage(data.error, '조건 목록을 불러오지 못했습니다.')}
          </p>
          <p>
            <ReloadButton
              onPress={() => {
                // Both loads failed: one button asks for both.
                if (listFailed) {
                  setAnswer(null);
                  setReloads((count) => count + 1);
                }
                setData({ status: 'loading' });
                setDataLoads((count) => count + 1);
                heading.current?.focus();
              }}
            />
          </p>
        </div>
      )}
      {/* Drawn at once, its pickers off until the students and bosses come, so the cards below
          do not drop (direction.md 5.9 "While waiting"). */}
      {narrow ? (
        <FoldedPanel
          filter={draft}
          data={filterData}
          change={change}
          detail={detail}
          liked={screen.liked && member}
          visibility={screen.visibility}
          loading={!ready}
          failed={data.status === 'failed'}
        />
      ) : (
        <FilterPanel
          filter={draft}
          data={filterData}
          change={change}
          detail={detail}
          liked={screen.liked && member}
          visibility={screen.visibility}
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
        <Segments
          label="정렬"
          value={draft.sort}
          options={Object.entries(screen.sorts).map(([value, label]) => ({ value, label }))}
          onChange={sortChange}
        />
      </div>
      {/* The results head's loader: shown by CSS only past 150ms of pending (direction.md 39.2). */}
      <div className="list-progress" aria-hidden="true" />
      {current?.status === 'failed' && (
        <div className="list-failed">
          <p role="alert" className="error">
            {refused ? errorMessage(current.error) : errorMessage(current.error, failedWords)}
          </p>
          {/* Both loads failed: the conditions' button above asks for both. */}
          {!bothFailed && (
            <p>
              {refused ? (
                // On even when the panel could read nothing of the address.
                <button
                  type="button"
                  className="text-action text-action-danger"
                  onClick={() => change(clearConditions(draft))}
                >
                  <span aria-hidden="true">×</span>
                  조건 초기화
                </button>
              ) : (
                <ReloadButton
                  onPress={() => {
                    setAnswer(null);
                    setReloads((count) => count + 1);
                    heading.current?.focus();
                  }}
                />
              )}
            </p>
          )}
        </div>
      )}
      {list &&
        (list.totalCount === 0 ? (
          (plainEmpty(applied) ?? (
            <div className="list-empty">
              <p className="list-empty-title">조건에 맞는 택틱이 없습니다.</p>
              <p className="list-empty-hint">
                조건을 줄이거나 초기화해 보세요. 등급 조건을 걸면 성급을 입력하지 않은 택틱은
                빠집니다.
              </p>
              <p>
                <ClearButton filter={draft} change={change} />
              </p>
            </div>
          ))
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
                <MyTacticCard key={item.publicId} item={item} state={cardState} />
              ))}
            </ul>
            {list.totalPages > 1 && (
              <Pager
                page={page}
                totalPages={list.totalPages}
                addressOf={(to) => address(listQuery(location.search, to, true, screen))}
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

/** A load error's way out (rules.md §12): ask again. */
function ReloadButton({ onPress }: { onPress: () => void }) {
  return (
    <button type="button" className="text-action" onClick={onPress}>
      다시 불러오기
    </button>
  );
}
