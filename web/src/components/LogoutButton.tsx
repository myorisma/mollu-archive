import { type MouseEvent, useState } from 'react';
import { useAccount } from '../account';
import { errorMessage } from '../errorMessages';
import { useToast } from './Toast';

type Props = {
  className?: string;
  /**
   * Takes the failure's text, and in the menu drawer why a screen refused the logout, instead of
   * an error toast, and `null` when the button is pressed again. The menu drawer's foot passes it:
   * the drawer is a modal, so the text goes in a band under the account row there (SiteFrame;
   * docs/design/direction.md 31.1, 65.4 "With the phone's menu drawer open").
   */
  onError?: (message: string | null) => void;
};

/**
 * Logs out and leaves the person on the same screen, now as a visitor. The screen may ask first
 * (`mayLogOut`: the editor with edits not saved asks whether to leave them), and "no" leaves
 * everything as it was. While the request is out the button is `aria-disabled`, not `disabled`, so
 * that a failure leaves the focus on it. A failure is an error toast (65.5), until the next press.
 */
export function LogoutButton({ className, onError }: Props) {
  const { logOut, mayLogOut, holdLogoutFailure } = useAccount();
  const [sending, setSending] = useState(false);
  const toast = useToast();
  // The failure goes at the next press, or once the person is no longer a member (account.tsx).
  const report =
    onError ??
    ((message: string | null) =>
      holdLogoutFailure(message === null ? null : () => toast('error', message)));

  async function onClick(event: MouseEvent<HTMLButtonElement>) {
    if (sending) return;
    report(null);
    const may = mayLogOut(event.currentTarget.closest('dialog') ? report : undefined);
    if (may !== true && !(await may)) return;
    setSending(true);
    try {
      // On success the account becomes a visitor's and this button goes away.
      await logOut();
    } catch (failure: unknown) {
      report(errorMessage(failure, '로그아웃하지 못했습니다.'));
      setSending(false);
    }
  }

  return (
    <button
      type="button"
      className={className}
      aria-disabled={sending || undefined}
      onClick={onClick}
    >
      로그아웃
    </button>
  );
}
