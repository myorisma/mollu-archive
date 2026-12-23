import { Link } from 'react-router';
import { useAccount } from '../account';
import { closeDisplayNameReset } from '../api';
import { towards } from '../tactic/particles';
import { Dialog } from './Dialog';
import { useGameButton } from './GameButton';

/** The router state that opens the 닉네임 ✎ field on 내 정보 (direction.md 75.2). */
export const EDIT_NAME_STATE = { editName: true } as const;

/**
 * The member's one-time notice after the admin's 닉네임 초기화 (direction.md 75.2; spec 11.4): over
 * whatever page, while `GET /me` carries `displayNameReset`. Escape and the buttons close it and
 * clear it on the server; the backdrop does not (a moderation notice). Under 쓰기 정지 the name
 * cannot be changed yet, so the only button is 확인.
 */
export function DisplayNameResetNotice() {
  const { account, setMe } = useAccount();
  const go = useGameButton('ok', { small: true });
  const plain = useGameButton('sub', { small: true });
  const me = account.status === 'member' ? account.me : null;
  const reset = me?.displayNameReset;
  if (!me || !reset) return null;
  const suspended = me.writeSuspension != null;

  // Closed at once: a failed clear only brings the notice back at the next page load.
  const close = () => {
    setMe({ ...me, displayNameReset: undefined });
    closeDisplayNameReset().catch(() => {});
  };

  return (
    <Dialog
      title="닉네임이 바뀌었습니다"
      onClose={close}
      className="name-reset-notice"
      initialFocus={suspended ? 'button' : 'a'}
      backdropClose={false}
    >
      <div className="dialog-body">
        <p>
          이용 규칙에 맞지 않아 관리자가 닉네임을{' '}
          <b className="nowrap">{towards(me.displayName)}</b> 바꿨습니다.
        </p>
        {reset.reason && (
          <div className="name-reset-reason">
            <p className="name-reset-reason-label">바꾼 이유</p>
            <p>{reset.reason}</p>
          </div>
        )}
        <p className="name-reset-note">
          {suspended
            ? '글쓰기가 정지된 동안에는 닉네임을 바꿀 수 없습니다. 정지가 풀리면 내 정보에서 새 닉네임을 정할 수 있습니다.'
            : '내 정보에서 새 닉네임을 정할 수 있습니다.'}
        </p>
      </div>
      <p className="dialog-actions">
        {suspended ? (
          <button type="button" className={plain.className} style={plain.style} onClick={close}>
            확인
          </button>
        ) : (
          <>
            <Link
              to="/me"
              state={EDIT_NAME_STATE}
              className={go.className}
              style={go.style}
              onClick={close}
            >
              닉네임 바꾸러 가기
            </Link>
            <button type="button" className={plain.className} style={plain.style} onClick={close}>
              닫기
            </button>
          </>
        )}
      </p>
    </Dialog>
  );
}
