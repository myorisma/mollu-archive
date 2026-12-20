import { type RefObject, useId, useRef, useState } from 'react';
import { REASON_MAX } from '../tactic/reports';
import { Dialog } from './Dialog';
import { useGameButton } from './GameButton';
import { IgTextArea } from './IgField';

/**
 * A confirm with a reason the person concerned reads verbatim (59.2): prefilled, editable, at
 * most 500 and required. [onConfirm] answers the failure line, or null when it went. Used by the
 * read screen's admin row (66.6).
 */
export function ReasonDialog({
  title,
  line,
  label,
  missing,
  initial,
  confirm,
  confirming,
  returnFocus,
  onCancel,
  onConfirm,
}: {
  title: string;
  line?: string;
  label: string;
  missing: string;
  initial: string;
  confirm: string;
  confirming: string;
  returnFocus: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const ids = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState(initial);
  const [empty, setEmpty] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // It removes something real: the red ig-danger, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });
  const leave = () => {
    if (!sending) onCancel();
  };

  async function send() {
    if (sending) return;
    const written = reason.trim();
    if (written === '') {
      setEmpty(true);
      field.current?.focus();
      return;
    }
    setSending(true);
    setFailure(null);
    const failed = await onConfirm(written);
    // Gone when it went: only a failure stays to be shown.
    if (failed !== null) {
      setFailure(failed);
      setSending(false);
    }
  }

  return (
    <Dialog
      title={title}
      onClose={leave}
      className="reason-dialog"
      initialFocus="textarea"
      returnFocus={returnFocus}
      backdropClose={false}
    >
      <div className="dialog-body">
        {line && <p>{line}</p>}
        <div className="field">
          <label htmlFor={`${ids}-reason`}>{label}</label>
          <IgTextArea
            ref={field}
            id={`${ids}-reason`}
            value={reason}
            maxLength={REASON_MAX}
            aria-invalid={empty || undefined}
            aria-describedby={empty ? `${ids}-missing` : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setEmpty(false);
            }}
          />
          {empty && (
            <p id={`${ids}-missing`} className="hint error">
              {missing}
            </p>
          )}
        </div>
        {failure && (
          <p role="alert" className="error">
            {failure}
          </p>
        )}
      </div>
      <p className="dialog-actions">
        <button
          type="button"
          className={yes.className}
          style={yes.style}
          aria-disabled={sending || undefined}
          onClick={() => void send()}
        >
          {sending ? confirming : confirm}
        </button>
        <button
          type="button"
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={leave}
        >
          취소
        </button>
      </p>
    </Dialog>
  );
}
