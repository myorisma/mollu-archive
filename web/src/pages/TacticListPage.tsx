import { useLocation } from 'react-router';
import { useAccount } from '../account';
import { fetchPublicTactics } from '../api';
import { useGameButton } from '../components/GameButton';
import { FilteredTactics } from '../components/list/FilteredTactics';
import {
  fromList,
  hasConditions,
  LIST_SCREEN,
  type ListFilter,
  onlyLiked,
} from '../tactic/listFilter';

/** The list's empty answers other than "조건에 맞는 택틱이 없습니다.". */
function plainEmpty(filter: ListFilter) {
  if (onlyLiked(filter)) {
    return (
      <div className="list-empty">
        <p className="list-empty-title">아직 좋아요한 택틱이 없습니다.</p>
        <p className="list-empty-hint">택틱 페이지의 "좋아요"를 누르면 여기에 모입니다.</p>
      </div>
    );
  }
  if (hasConditions(filter)) return null;
  return (
    <div className="list-empty">
      <p className="list-empty-title">아직 전체 공개한 택틱이 없습니다.</p>
    </div>
  );
}

/**
 * `/tactics` (plan step 11, sections 4, 5 and 8; direction.md 5.9): the public tactics, newest
 * first or by likes, with the conditions in the address under the API's names. Anyone may use it;
 * a member also has "작성", the one way into writing a tactic.
 */
export function TacticListPage() {
  const { account } = useAccount();
  const location = useLocation();
  const member = account.status === 'member';
  // 작성, the list's one primary: the small blue ig-ok (direction.md 5.2).
  const write = useGameButton('ok', { small: true });
  // A link with the liked filter waits for the account: a member's list, not the public one first.
  const waitAccount =
    account.status === 'loading' && new URLSearchParams(location.search).get('liked') === 'true';
  return (
    <FilteredTactics
      screen={LIST_SCREEN}
      heading="택틱 목록"
      headEnd={
        // The one way into writing, a member's only (direction.md 5.2, 5.9).
        member && (
          <a className={write.className} style={write.style} href="/tactics/new">
            작성
          </a>
        )
      }
      member={member}
      waitAccount={waitAccount}
      fetchList={fetchPublicTactics}
      failedWords="택틱 목록을 불러오지 못했습니다."
      plainEmpty={plainEmpty}
      cardState={fromList(location)}
    />
  );
}
