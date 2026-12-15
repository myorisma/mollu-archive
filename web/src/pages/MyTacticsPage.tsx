import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import { fetchMyTactics } from '../api';
import { VisitorGuide } from '../components/Guards';
import { FilteredTactics } from '../components/list/FilteredTactics';
import { SuspensionNotice } from '../components/SuspensionNotice';
import { errorMessage } from '../errorMessages';
import { hasConditions, type ListFilter, MINE_SCREEN } from '../tactic/listFilter';

/** What the read screen hands over in the router's state after it deleted a tactic (29.7). */
export type MyTacticsState = { deleted?: true };

/**
 * `/me/tactics` (plan step 8, section 4.11; direction.md 5.8 "내 택틱", 41): the member's own
 * tactics, 10 a page, each as the game's difficulty card (v7), with the tactic list's filter, plus
 * 공개 범위, and its own sorts (newest created first, or by likes). The list is a part of its own
 * that only a member has, so it goes with its state when the member logs out or the session ends.
 */
export function MyTacticsPage() {
  const { account } = useAccount();

  if (account.status === 'member') return <MyTactics />;
  return (
    <>
      <title>내 택틱 · 몰루 아카이브</title>
      <h1>내 택틱</h1>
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

function MyTactics() {
  const location = useLocation();
  const navigate = useNavigate();
  const deletedNotice = useRef<HTMLParagraphElement>(null);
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

  // Another page or other conditions, or the page brought back as it was: the notice is old.
  const shownSearch = useRef(location.search);
  useEffect(() => {
    if (shownSearch.current === location.search) return;
    shownSearch.current = location.search;
    setDeleted(false);
  }, [location.search]);
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setDeleted(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  return (
    <FilteredTactics
      screen={MINE_SCREEN}
      heading="내 택틱"
      notice={
        <>
          <SuspensionNotice />
          {deleted && (
            <p ref={deletedNotice} role="status" tabIndex={-1} className="done">
              택틱을 삭제했습니다.
            </p>
          )}
        </>
      }
      member
      fetchList={fetchMyTactics}
      failedWords="내 택틱을 불러오지 못했습니다."
      plainEmpty={plainEmpty}
      reloadOnShow
    />
  );
}

/** No tactic at all: the way to the tactic list (5.8); with conditions, the list's empty box. */
function plainEmpty(filter: ListFilter) {
  if (hasConditions(filter)) return null;
  return (
    <div className="list-empty">
      <p className="list-empty-title">아직 쓴 택틱이 없습니다.</p>
      <p>
        <a className="standalone-link" href="/tactics">
          택틱 목록 보기
        </a>
      </p>
    </div>
  );
}
