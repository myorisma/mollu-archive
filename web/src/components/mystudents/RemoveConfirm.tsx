import { type RefObject, useId, useState } from 'react';
import { errorMessage } from '../../errorMessages';
import { removeBody, removeTitle } from '../../myStudentsPicks';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';

/**
 * The remove confirm (direction.md 84.4, 84.5): what goes out and that it cannot be undone, 취소
 * first, then the red yes. [run] does the remove; while it is out the yes reads 「빼는 중」 and the
 * window stays, and a failure is said inside it. [also] is the line on the 미보유 registered with it.
 */
export function RemoveConfirm({
  names,
  confirm,
  also,
  run,
  onCancel,
  returnFocus,
}: {
  names: readonly string[];
  confirm: string;
  also?: string;
  run: () => Promise<void>;
  onCancel: () => void;
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const said = useId();
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });

  async function go() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await run();
    } catch (error) {
      setFailure(errorMessage(error, '빼지 못했습니다.'));
      setBusy(false);
    }
  }

  const cancel = () => {
    if (busy) return false;
    onCancel();
  };

  return (
    <Dialog
      title={removeTitle(names)}
      onClose={cancel}
      className="mys-confirm"
      alert
      describedBy={said}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
    >
      <div className="dialog-body">
        <p id={said}>{removeBody(names)}</p>
        {also && <p className="hint">{also}</p>}
      </div>
      {failure && (
        <p role="alert" className="error dialog-error">
          {failure}
        </p>
      )}
      <p className="dialog-actions">
        <button
          type="button"
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={cancel}
        >
          취소
        </button>
        <button
          type="button"
          className={yes.className}
          style={yes.style}
          aria-disabled={busy || undefined}
          onClick={go}
        >
          {busy ? '빼는 중' : confirm}
        </button>
      </p>
    </Dialog>
  );
}
