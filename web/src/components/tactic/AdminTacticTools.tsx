import { useEffect, useRef, useState } from 'react';
import { ApiError, hideTactic, suspendMember, unhideTactic } from '../../api';
import { errorMessage } from '../../errorMessages';
import { useGameButton } from '../GameButton';
import { ReasonDialog } from '../ReasonDialog';
import { useToast } from '../Toast';

/**
 * The admin's row on a tactic they did not write (direction.md 66.6; spec 11.4): "숨기기" or
 * "숨김 풀기", and "작성자 글쓰기 정지", small `ig-sub` buttons (숨기기 and 정지 with the fixed red
 * word). 숨기기 and 정지 open the 59.2 dialogs with an empty reason; 숨김 풀기 goes at once. The
 * result is a done toast; a failure stays under the row.
 */
export function AdminTacticTools({
  publicId,
  authorId,
  authorName,
  hidden,
  onHiddenChanged,
}: {
  publicId: string;
  /** The author's member ID, which the read gives the admin only. */
  authorId: number | undefined;
  authorName: string;
  hidden: boolean;
  onHiddenChanged: (hidden: boolean) => void;
}) {
  const toast = useToast();
  const [asking, setAsking] = useState<'hide' | 'suspend' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // 숨기기 and 숨김 풀기 take each other's place: one ref, and after a change the focus goes to the
  // button drawn now, as the one pressed is gone (59.1).
  const hideButton = useRef<HTMLButtonElement>(null);
  const shownHidden = useRef(hidden);
  useEffect(() => {
    if (shownHidden.current === hidden) return;
    shownHidden.current = hidden;
    hideButton.current?.focus();
  }, [hidden]);
  const suspendButton = useRef<HTMLButtonElement>(null);
  const danger = useGameButton('sub', { small: true, className: 'is-danger' });
  const plain = useGameButton('sub', { small: true });
  const author = `${authorName} 선생님`;

  async function unhide() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await unhideTactic(publicId);
      onHiddenChanged(false);
      toast('done', '숨김을 풀었습니다.');
    } catch (error: unknown) {
      setFailure(errorMessage(error, '숨김을 풀지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="read-admin">
      <p className="read-admin-row">
        <span className="read-admin-label">관리자</span>
        {hidden ? (
          <button
            ref={hideButton}
            type="button"
            className={plain.className}
            style={plain.style}
            aria-disabled={busy || undefined}
            onClick={() => void unhide()}
          >
            숨김 풀기
          </button>
        ) : (
          <button
            ref={hideButton}
            type="button"
            className={danger.className}
            style={danger.style}
            aria-haspopup="dialog"
            onClick={() => setAsking('hide')}
          >
            숨기기
          </button>
        )}
        {authorId !== undefined && (
          <button
            ref={suspendButton}
            type="button"
            className={danger.className}
            style={danger.style}
            aria-haspopup="dialog"
            onClick={() => setAsking('suspend')}
          >
            작성자 글쓰기 정지
          </button>
        )}
      </p>
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
      {asking === 'hide' && (
        <ReasonDialog
          title="이 택틱을 숨길까요?"
          line="작성자 말고는 볼 수 없게 됩니다."
          label="숨긴 이유 (작성자에게 그대로 보입니다)"
          missing="숨긴 이유를 적어 주세요."
          initial=""
          confirm="숨기기"
          confirming="숨기는 중"
          returnFocus={hideButton}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            try {
              await hideTactic(publicId, reason);
            } catch (error: unknown) {
              if (error instanceof ApiError && error.status === 404) {
                return '없거나 비공개인 택틱이라 숨길 수 없습니다.';
              }
              return errorMessage(error, '숨기지 못했습니다.');
            }
            setAsking(null);
            onHiddenChanged(true);
            toast('done', '숨겼습니다.');
            return null;
          }}
        />
      )}
      {asking === 'suspend' && authorId !== undefined && (
        <ReasonDialog
          title="이 회원의 글쓰기를 정지할까요?"
          label="정지 이유 (회원에게 그대로 보입니다)"
          missing="정지 이유를 적어 주세요."
          initial=""
          confirm="정지"
          confirming="정지하는 중"
          returnFocus={suspendButton}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            try {
              await suspendMember(authorId, reason);
            } catch (error: unknown) {
              if (error instanceof ApiError && error.code === 'adminNotSuspendable') {
                return '관리자는 정지할 수 없습니다.';
              }
              return errorMessage(error, '정지하지 못했습니다.');
            }
            setAsking(null);
            toast('done', `${author}의 글쓰기를 정지했습니다.`);
            return null;
          }}
        />
      )}
    </div>
  );
}
