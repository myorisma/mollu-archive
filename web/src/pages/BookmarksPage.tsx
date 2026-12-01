import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAccount } from '../account';
import { fetchMyBookmarks, setBookmark, type TacticList, type TacticListItem } from '../api';
import { BookmarkIcon } from '../components/icons';
import { Pager } from '../components/Pager';
import { LoginDialog } from '../components/tactic/LoginDialog';
import { SummaryCard } from '../components/tactic/SummaryCard';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import {
  BOOKMARKED,
  type BookmarkRow,
  pressRow,
  rowAnswered,
  rowFailed,
  rowNotice,
} from '../tactic/bookmarkRow';
import { askedPage } from '../tactic/listFilter';

const SITE = '몰루 아카이브';
const PATH = '/bookmarks';

function pageAddress(page: number): string {
  return page === 1 ? PATH : `${PATH}?page=${page}`;
}

function documentTitle(page: number): string {
  return page === 1 ? `북마크 · ${SITE}` : `북마크 ${page}쪽 · ${SITE}`;
}

/**
 * `/bookmarks` (plan step 11, sections 6.3 and 8; direction.md 5.9 "북마크"): the member's
 * bookmarks they may read now, newest bookmark first, 10 a page. A visitor gets the login guide,
 * as on "내 택틱". The login window of a session that ended while a card was pressed is kept here,
 * above the member's part, which goes away with the session.
 */
export function BookmarksPage() {
  const { account } = useAccount();
  const [login, setLogin] = useState<{ ended: boolean } | null>(null);
  // The card's button that was pressed, which takes the focus back if it is still there.
  const loginFrom = useRef<HTMLElement | null>(null);
  const loginWindow = login && (
    <LoginDialog
      press="bookmark"
      ended={login.ended}
      onClose={() => setLogin(null)}
      returnFocus={loginFrom}
    />
  );

  if (account.status === 'member') {
    return (
      <>
        <Bookmarks
          onLogin={(button) => {
            loginFrom.current = button;
            setLogin({ ended: true });
          }}
        />
        {loginWindow}
      </>
    );
  }
  return (
    <div className="list-page">
      <title>{documentTitle(1)}</title>
      <h1>북마크</h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '로그인 상태를 확인하지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && (
        <>
          {account.sessionEnded && (
            <p role="alert" className="error">
              {codeMessage('unauthenticated')}
            </p>
          )}
          <p>로그인하지 않았습니다. 로그인하면 북마크한 택틱을 볼 수 있습니다.</p>
          <p>
            <a className="standalone-link" href="/login">
              로그인 화면으로 가기
            </a>
          </p>
        </>
      )}
      {loginWindow}
    </div>
  );
}

type Answer = { page: number } & (
  | { status: 'loaded'; list: TacticList }
  | { status: 'failed'; error: unknown }
);

function Bookmarks({ onLogin }: { onLogin: (button: HTMLElement | null) => void }) {
  const { setSessionEnded } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const asked = askedPage(location.search);
  const page = asked ?? 1;
  const heading = useRef<HTMLHeadingElement>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [paged, setPaged] = useState(false);

  useEffect(() => {
    if (asked === null) navigate(PATH, { replace: true });
  }, [asked, navigate]);

  const shownPage = useRef(page);
  useEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    setPaged(true);
    if (navigationType === 'PUSH') heading.current?.focus();
  }, [page, navigationType]);

  useEffect(() => {
    const controller = new AbortController();
    fetchMyBookmarks(page, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setAnswer({ page, status: 'loaded', list });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (hasCode(error, 'unauthenticated')) setSessionEnded();
        else setAnswer({ page, status: 'failed', error });
      });
    return () => controller.abort();
  }, [page, setSessionEnded]);

  const current = answer?.page === page ? answer : null;
  const last = current?.status === 'loaded' ? Math.max(current.list.totalPages, 1) : null;
  const beyond = last !== null && page > last;
  useEffect(() => {
    if (last !== null && page > last) navigate(pageAddress(last), { replace: true });
  }, [page, last, navigate]);
  const list = current?.status === 'loaded' && !beyond ? current.list : null;

  return (
    <div className="list-page">
      <title>{documentTitle(page)}</title>
      <h1 ref={heading} tabIndex={-1}>
        북마크
      </h1>
      {(current === null || beyond) && <p role="status">불러오는 중입니다.</p>}
      {current?.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(current.error, '북마크를 불러오지 못했습니다.')}
        </p>
      )}
      {list &&
        (list.totalCount === 0 ? (
          <div className="list-empty">
            <p className="list-empty-title">아직 북마크한 택틱이 없습니다.</p>
            <p className="list-empty-hint">읽기 화면의 "북마크"를 누르면 여기에 모입니다.</p>
            <p>
              <a className="standalone-link" href="/tactics">
                택틱 목록 보기
              </a>
            </p>
          </div>
        ) : (
          <>
            <p className="list-count">{list.totalCount}개 · 북마크한 순서</p>
            {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
            <ul className="summary-list" role="list">
              {list.items.map((item) => (
                <BookmarkCard
                  key={item.publicId}
                  item={item}
                  onSessionEnded={(button) => {
                    onLogin(button);
                    setSessionEnded();
                  }}
                />
              ))}
            </ul>
            {list.totalPages > 1 && (
              <Pager page={page} totalPages={list.totalPages} addressOf={pageAddress} />
            )}
          </>
        ))}
      <p className="visually-hidden" aria-live="polite">
        {paged && list && list.totalPages > 1 ? `${list.totalPages}쪽 가운데 ${page}쪽입니다.` : ''}
      </p>
    </div>
  );
}

/**
 * A bookmarked tactic with "북마크 빼기" at its bottom: pressed, the bookmark goes in place and the
 * card stays as "다시 북마크" with the status line beside it (direction.md 5.9). A failure brings
 * the name back and says why in the card's notice place; 401 is the login window (5.10).
 */
function BookmarkCard({
  item,
  onSessionEnded,
}: {
  item: TacticListItem;
  onSessionEnded: (button: HTMLElement | null) => void;
}) {
  const [row, setRow] = useState<BookmarkRow>(BOOKMARKED);
  const button = useRef<HTMLButtonElement>(null);
  const waiting = useRef(false);
  const notice = rowNotice(row);

  async function press() {
    if (waiting.current) return;
    waiting.current = true;
    const before = row;
    setRow(pressRow(before));
    try {
      const answer = await setBookmark(item.publicId, !before.bookmarked);
      setRow((now) => rowAnswered(now, answer));
    } catch (error: unknown) {
      const failed = rowFailed(pressRow(before), before, error);
      setRow(failed.row);
      if (failed.login) onSessionEnded(button.current);
    } finally {
      waiting.current = false;
    }
  }

  return (
    <SummaryCard item={item}>
      <div className="summary-tools">
        <button
          ref={button}
          type="button"
          className="tool-button"
          // No aria-pressed: the name is the action and changes with it. The title tells the cards'
          // buttons apart; the words shown come first (WCAG 2.5.3).
          aria-label={`${row.bookmarked ? '북마크 빼기' : '다시 북마크'}: ${item.title.trim() || '(제목 없음)'}`}
          onClick={press}
        >
          <BookmarkIcon on={row.bookmarked} />
          {row.bookmarked ? '북마크 빼기' : '다시 북마크'}
        </button>
        <span className="summary-status" role="status">
          {notice && !notice.alert ? notice.text : ''}
        </span>
        {notice?.alert && (
          <p role="alert" className="summary-failure">
            {notice.text}
          </p>
        )}
      </div>
    </SummaryCard>
  );
}
