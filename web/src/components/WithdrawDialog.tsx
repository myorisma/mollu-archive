import { type RefObject, useId, useRef, useState } from 'react';
import { useAccount } from '../account';
import { WITHDRAW_FAILED } from '../accountLinks';
import { ApiError } from '../api';
import { errorMessage, hasCode } from '../errorMessages';
import { Dialog } from './Dialog';
import { useGameButton } from './GameButton';

/**
 * The withdrawal confirm (direction.md 5.8 dialog at 32rem, 5.10b): from 내 정보 (`DELETE /me`),
 * and from the login popup's re-consent step (`DELETE /signup/member`, 5.10a). [leave] sends the
 * request; on success the person is a guest who just left, and [onLeft], if given, runs.
 */
export function WithdrawDialog({
  leave,
  onLeft,
  onFailure,
  onClose,
  returnFocus,
}: {
  leave: () => Promise<void>;
  onLeft?: () => void;
  /** A failure the caller takes over (true): the confirm just closes. */
  onFailure?: (failure: unknown) => boolean;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { setSessionEnded, setWithdrawn } = useAccount();
  const hintId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkRef = useRef<HTMLInputElement>(null);
  // A press without the check moves the focus to it, its hint its error (51.4).
  const [missed, setMissed] = useState(false);
  // It removes something real: the red ig-danger, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });

  async function onConfirm() {
    if (busy) return;
    if (!confirmed) {
      setMissed(true);
      checkRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await leave();
      // A guest now: 내 정보 sends them home with "탈퇴했습니다." (VisitorGuide).
      setWithdrawn();
      onLeft?.();
    } catch (failure: unknown) {
      setBusy(false);
      if (onFailure?.(failure)) {
        onClose();
        return;
      }
      if (hasCode(failure, 'unauthenticated')) {
        onClose();
        setSessionEnded();
        return;
      }
      // The code's message when the server gave one (spec 8), else the dialog's own line.
      setError(
        failure instanceof ApiError && failure.code !== null
          ? errorMessage(failure)
          : WITHDRAW_FAILED,
      );
    }
  }

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog
      title="탈퇴할까요?"
      onClose={close}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
      className="withdraw-dialog"
    >
      <div className="dialog-body">
        <p>탈퇴하면 아래 내용이 바로 삭제되고 되돌릴 수 없습니다.</p>
        <ul>
          <li>내가 쓴 택틱 모두(비공개·링크 공유·전체 공개, 임시저장본 포함)</li>
          <li>내 좋아요</li>
          <li>연결한 로그인 방법과 패스키</li>
        </ul>
        <p>
          다른 회원이 복제해 간 택틱은 그 회원의 것으로 남고, 내가 보낸 신고와 기믹 제안은 이름 없이
          남습니다. 같은 로그인 방법으로 다시 가입할 수 있습니다.
        </p>
        <label className="check">
          <input
            ref={checkRef}
            type="checkbox"
            checked={confirmed}
            aria-invalid={(missed && !confirmed) || undefined}
            aria-describedby={hintId}
            aria-disabled={busy || undefined}
            onChange={(event) => {
              if (!busy) setConfirmed(event.target.checked);
            }}
          />
          되돌릴 수 없다는 것을 확인했습니다
        </label>
        <p id={hintId} className={missed && !confirmed ? 'hint error' : 'hint'}>
          확인에 체크하면 탈퇴할 수 있습니다.
        </p>
      </div>
      {error && (
        <p role="alert" className="error dialog-error">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button
          type="button"
          className={yes.className}
          style={yes.style}
          aria-disabled={busy || undefined}
          aria-describedby={hintId}
          onClick={onConfirm}
        >
          {busy ? '탈퇴하는 중' : '탈퇴하기'}
        </button>
        <button
          type="button"
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={close}
        >
          취소
        </button>
      </p>
    </Dialog>
  );
}
