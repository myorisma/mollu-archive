import { type MouseEvent, useState } from 'react';
import { useAccount } from '../account';
import { errorMessage } from '../errorMessages';

type Props = {
  className?: string;
  /**
   * Takes the failure's text, and in the menu drawer why a screen refused the logout, instead of showing it next to the button, and `null` when the button
   * is pressed again. The site frame's foot passes it: the text goes in a band under the account
   * row (SiteFrame), as it does not fit inside it (docs/design/direction.md 31.1).
   */
  onError?: (message: string | null) => void;
};

/**
 * Logs out and leaves the person on the same screen, now as a visitor. The screen may ask first
 * (`mayLogOut`: the editor with edits not saved asks whether to leave them), and "no" leaves
 * everything as it was. While the request is out the button is `aria-disabled`, not `disabled`, so
 * that a failure leaves the focus on it.
 */
export function LogoutButton({ className, onError }: Props) {
  const { logOut, mayLogOut } = useAccount();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // With onError the text is the caller's to show, and this one stays null.
  const report = onError ?? setError;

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
    <>
      <button
        type="button"
        className={className}
        aria-disabled={sending || undefined}
        onClick={onClick}
      >
        로그아웃
      </button>
      {/* Right after the button, in its line: rose text, not the panel of a screen's error
          (docs/design/direction.md 5.4). */}
      {error && (
        <span role="alert" className="inline-error">
          {error}
        </span>
      )}
    </>
  );
}
