import type { RefObject } from 'react';
import { type LOGIN_FOR, loginText } from '../../tactic/reactions';
import { Dialog } from '../Dialog';

/**
 * "로그인이 필요합니다" (direction.md 5.10): what logging in gives, by the button pressed, with
 * "로그인이 끝났습니다." first when the session ended ([ended]), and the way to the login screen.
 * The read screen's row and the bookmark screen's cards open it.
 */
export function LoginDialog({
  press,
  ended,
  onClose,
  returnFocus,
}: {
  press: keyof typeof LOGIN_FOR;
  ended: boolean;
  onClose: () => void;
  /** The pressed button, which takes the focus back (Dialog). */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog title="로그인이 필요합니다" onClose={onClose} returnFocus={returnFocus}>
      <p className="dialog-body">{loginText(press, ended)}</p>
      <p className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>
          닫기
        </button>
        <a className="primary-button" href="/login">
          로그인 화면으로 가기
        </a>
      </p>
    </Dialog>
  );
}
