import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import { fetchMyTactics } from '../api';
import { VisitorGuide } from '../components/Guards';
import { FilteredTactics } from '../components/list/FilteredTactics';
import { SuspensionNotice } from '../components/SuspensionNotice';
import { useToast } from '../components/Toast';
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
  const toast = useToast();
  // Keep the editor's hand over once and clear the state, or a reload would say it again.
  const [deleted] = useState(() => (location.state as MyTacticsState | null)?.deleted === true);
  const handedOver = location.state != null;

  useEffect(() => {
    if (handedOver)
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [handedOver, navigate, location.pathname, location.search]);

  // The result of the delete is a toast (direction.md 65.4); the button that had the focus is gone
  // with the editor, so the list's heading takes it.
  useEffect(() => {
    if (deleted) toast('done', '택틱을 삭제했습니다.');
  }, [deleted, toast]);

  return (
    <FilteredTactics
      screen={MINE_SCREEN}
      heading="내 택틱"
      notice={<SuspensionNotice />}
      member
      fetchList={fetchMyTactics}
      failedWords="내 택틱을 불러오지 못했습니다."
      plainEmpty={plainEmpty}
      reloadOnShow
      focusHeading={deleted}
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
