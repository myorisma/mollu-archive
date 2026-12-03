import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAccount } from '../account';
import { fetchMyTactics, type MyTacticItem, type MyTacticList } from '../api';
import { BossType, TerrainName } from '../components/GameIcons';
import { Pager } from '../components/Pager';
import { shownTitle } from '../components/tactic/TacticHead';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { CONTENT_LABELS, DIFFICULTY_LABELS, VISIBILITY_LABELS } from '../labels';
import { dateText } from '../tactic/format';

const SITE = '몰루 아카이브';
const PATH = '/me/tactics';

/** What the editor hands over in the router's state after it deleted a tactic. */
export type MyTacticsState = { deleted?: true };

/** A page number as the screen writes one: digits from 1, small enough for the server's Int. */
const PAGE_NUMBER = /^[1-9][0-9]{0,8}$/;

/** The page the address asks for: 1 without `?page`, null when it is not a page number. */
function askedPage(search: string): number | null {
  const value = new URLSearchParams(search).get('page');
  if (value === null) return 1;
  return PAGE_NUMBER.test(value) ? Number(value) : null;
}

/** The address of a page; the first one has no `?page`, as the account menu's link. */
function pageAddress(page: number): string {
  return page === 1 ? PATH : `${PATH}?page=${page}`;
}

function documentTitle(page: number): string {
  return page === 1 ? `내 택틱 · ${SITE}` : `내 택틱 ${page}쪽 · ${SITE}`;
}

/**
 * `/me/tactics?page=N` (plan step 8, section 4.11; direction.md 5.8 "내 택틱"): the member's own
 * tactics, last changed first, 10 a page. The list is a part of its own that only a member has,
 * so it goes with its state when the member logs out or the session ends.
 */
export function MyTacticsPage() {
  const { account } = useAccount();

  if (account.status === 'member') return <MyTactics />;
  return (
    <>
      <title>{documentTitle(1)}</title>
      <h1>내 택틱</h1>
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
          <p>로그인하지 않았습니다. 로그인하면 내 택틱을 볼 수 있습니다.</p>
          <p>
            <a className="standalone-link" href="/login">
              로그인 화면으로 가기
            </a>
          </p>
        </>
      )}
    </>
  );
}

/** The answer for one page; another page's answer is never drawn. */
type Answer = { page: number } & (
  | { status: 'loaded'; list: MyTacticList }
  | { status: 'failed'; error: unknown }
);

function MyTactics() {
  const { setSessionEnded } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const asked = askedPage(location.search);
  const page = asked ?? 1;
  const heading = useRef<HTMLHeadingElement>(null);
  const deletedNotice = useRef<HTMLParagraphElement>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);
  const [paged, setPaged] = useState(false);
  // Keep the editor's hand over once and clear the state, or a reload would say it again.
  const [deleted, setDeleted] = useState(
    () => (location.state as MyTacticsState | null)?.deleted === true,
  );
  const handedOver = location.state != null;

  useEffect(() => {
    if (handedOver)
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [handedOver, navigate, location.pathname, location.search]);

  // The button that had the focus is gone with the editor: the notice takes it, and is read.
  useEffect(() => {
    deletedNotice.current?.focus();
  }, []);

  useEffect(() => {
    if (asked === null) navigate(PATH, { replace: true });
  }, [asked, navigate]);

  // A move to another page: a pager link (PUSH) takes the focus to the heading, the top of the
  // new page. Back and forward leave it to the browser.
  const shownPage = useRef(page);
  useEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    setDeleted(false);
    setPaged(true);
    if (navigationType === 'PUSH') heading.current?.focus();
  }, [page, navigationType]);

  // [reloads] is in the list to load again after the browser brought the page back as it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    fetchMyTactics(page, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setAnswer({ page, status: 'loaded', list });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (hasCode(error, 'unauthenticated')) setSessionEnded();
        else setAnswer({ page, status: 'failed', error });
      });
    return () => controller.abort();
  }, [page, reloads, setSessionEnded]);

  // Back from another screen, the browser may show this page as it left it (its back/forward
  // cache), with a tactic deleted since, or the list of a session that ended: ask again.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setAnswer(null);
      setDeleted(false);
      setReloads((count) => count + 1);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const current = answer?.page === page ? answer : null;
  // A page past the last one (an old address, or tactics deleted since) goes to the last one,
  // or to the first when there is none.
  const last = current?.status === 'loaded' ? Math.max(current.list.totalPages, 1) : null;
  const beyond = last !== null && page > last;

  useEffect(() => {
    if (last !== null && page > last) navigate(pageAddress(last), { replace: true });
  }, [page, last, navigate]);

  const list = current?.status === 'loaded' && !beyond ? current.list : null;

  return (
    <div className="mine">
      <title>{documentTitle(page)}</title>
      {/* No write button: writing starts from the tactic list's 작성 (direction.md 5.8, 5.9). */}
      <div className="page-head">
        <h1 ref={heading} tabIndex={-1}>
          내 택틱
        </h1>
      </div>
      {deleted && (
        <p ref={deletedNotice} role="status" tabIndex={-1} className="done">
          택틱을 지웠습니다.
        </p>
      )}
      {(current === null || beyond) && <p role="status">불러오는 중입니다.</p>}
      {current?.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(current.error, '내 택틱을 불러오지 못했습니다.')}
        </p>
      )}
      {list &&
        (list.totalCount === 0 ? (
          <div className="mine-empty">
            <p>아직 쓴 택틱이 없습니다.</p>
            <p>
              <a className="standalone-link" href="/tactics">
                택틱 목록 보기
              </a>
            </p>
          </div>
        ) : (
          <>
            <p className="mine-count">{list.totalCount}개 · 최근에 고친 순서</p>
            <ul className="mine-list">
              {list.items.map((item) => (
                <TacticItem key={item.publicId} item={item} />
              ))}
            </ul>
            {list.totalPages > 1 && (
              <Pager page={page} totalPages={list.totalPages} addressOf={pageAddress} />
            )}
          </>
        ))}
      {/* Says which page came after a move; always here, so a screen reader hears the change. */}
      <p className="visually-hidden" aria-live="polite">
        {paged && list && list.totalPages > 1 ? `${list.totalPages}쪽 가운데 ${page}쪽입니다.` : ''}
      </p>
    </div>
  );
}

/** One tactic: title, boss line, tags, and the ways to edit and to read it. */
function TacticItem({ item }: { item: MyTacticItem }) {
  const title = shownTitle(item.title);
  const address = `/tactics/${encodeURIComponent(item.publicId)}`;
  return (
    <li className="mine-item">
      <div className="mine-text">
        <h2 className={item.title.trim() === '' ? 'mine-title is-empty' : 'mine-title'}>{title}</h2>
        <p className="mine-meta">
          {item.boss.name} · {CONTENT_LABELS[item.content]} · {DIFFICULTY_LABELS[item.difficulty]} ·{' '}
          <TerrainName terrain={item.terrain} /> · <BossType armorType={item.armorType} /> · 고친 날{' '}
          <time dateTime={item.updatedAt}>{dateText(item.updatedAt)}</time>
        </p>
        <ul className="mine-tags" aria-label="상태">
          <li className="mine-tag">{VISIBILITY_LABELS[item.visibility]}</li>
          {item.hidden && <li className="mine-tag is-hidden">숨김</li>}
          {item.hasDraft && <li className="mine-tag is-draft">임시저장본 있음</li>}
        </ul>
      </div>
      <div className="mine-actions">
        {/* The same words on every item: the title in the name tells the links apart. A label,
            not hidden text, so the name has no stray space. */}
        <a className="tool-button" href={`${address}/edit`} aria-label={`고치기: ${title}`}>
          고치기
        </a>
        <a className="standalone-link" href={address} aria-label={`읽기: ${title}`}>
          읽기
        </a>
      </div>
    </li>
  );
}
