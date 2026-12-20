import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAccount } from '../../account';
import { ApiError, deleteTactic } from '../../api';
import type { MyTacticsState } from '../../pages/MyTacticsPage';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { useLoginPopup } from '../LoginPopup';
import { shownTitle } from './TacticHead';

/** The section's line, and the dialog's after the title (direction.md 29.7, "2 짧게"). */
export const DELETE_TEXT =
  '삭제하면 내 택틱에서 사라지고 링크로도 볼 수 없습니다. 되돌릴 수 없습니다.';

/** The line under the button when the delete failed for any reason but 401 or 404. */
export const DELETE_FAILED = '택틱을 삭제하지 못했습니다.';

/** The login popup's words: after the session ended, the first line says so. */
const deleteLogin = (ended: boolean) =>
  `${ended ? '로그인이 만료되었습니다. ' : ''}로그인하면 택틱을 삭제할 수 있습니다.`;

/**
 * "택틱 삭제" (direction.md 29.7, user decision "1 D (추천)", 2026-12-06): the author's delete, at
 * the very end of the read screen, never in the popup. It has the shape of 내 정보's 탈퇴 (5.10b): an
 * h2, one line, and the quiet danger text action (51.3), after a 1px rule, so it is never next to an
 * everyday button. The dialog (32rem, "취소" first) names the tactic.
 *
 * After 204, and after a 404 (it is gone already, which is what was asked), My tactics opens with
 * "택틱을 삭제했습니다." in place of this history entry, so back does not return to a page that is
 * gone. A 401 opens the login popup, and so does every later press while the viewer is a visitor
 * (as the row's asksLogin): no DELETE is sent that is bound to fail. Anything else closes the
 * dialog and says so under the button.
 * The delete takes no revision (spec 8): the read screen holds no unsaved edits.
 */
export function TacticDelete({ publicId, title }: { publicId: string; title: string }) {
  const titleId = useId();
  const navigate = useNavigate();
  const { account, setSessionEnded } = useAccount();
  const openLogin = useLoginPopup();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // It removes something real: the red ig-danger, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });

  function gone() {
    const handOver: MyTacticsState = { deleted: true };
    navigate('/me/tactics', { replace: true, state: handOver });
  }

  async function onConfirm() {
    if (busy) return;
    setBusy(true);
    try {
      await deleteTactic(publicId);
      gone();
    } catch (error: unknown) {
      setBusy(false);
      if (error instanceof ApiError && error.status === 404) {
        gone();
        return;
      }
      setOpen(false);
      if (error instanceof ApiError && error.status === 401) {
        setSessionEnded();
        openLogin({ hint: deleteLogin(true), returnFocus: opener });
        return;
      }
      setFailed(true);
    }
  }

  const close = () => {
    if (!busy) setOpen(false);
  };

  return (
    <section aria-labelledby={titleId} className="read-delete">
      <h2 id={titleId}>택틱 삭제</h2>
      <p className="hint">{DELETE_TEXT}</p>
      <p>
        <button
          ref={opener}
          type="button"
          className="text-action text-action-danger"
          aria-haspopup="dialog"
          onClick={() => {
            setFailed(false);
            if (account.status === 'visitor') {
              openLogin({ hint: deleteLogin(account.sessionEnded === true), returnFocus: opener });
              return;
            }
            setOpen(true);
          }}
        >
          이 택틱 삭제
        </button>
      </p>
      {failed && (
        <p role="alert" className="read-delete-failure">
          {DELETE_FAILED}
        </p>
      )}
      {open && (
        <Dialog
          title="택틱을 삭제할까요?"
          onClose={close}
          initialFocus=".dialog-cancel"
          returnFocus={opener}
          className="delete-dialog"
        >
          <div className="dialog-body">
            <p className="delete-dialog-title">{shownTitle(title)}</p>
            <p>{DELETE_TEXT}</p>
          </div>
          <p className="dialog-actions">
            <button
              type="button"
              className={yes.className}
              style={yes.style}
              aria-disabled={busy || undefined}
              onClick={onConfirm}
            >
              {busy ? '삭제하는 중' : '삭제'}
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
      )}
    </section>
  );
}
