import { type RefObject, useId, useRef, useState } from 'react';
import { ApiError, type ReportReason, reportTactic } from '../../api';
import { errorMessage } from '../../errorMessages';
import { GONE } from '../../tactic/reactions';
import { REASON_MAX, REPORT_REASONS } from '../../tactic/reports';
import { Dialog } from '../Dialog';
import { IgTextArea } from '../IgField';

/** What the window shows after a press of "신고하기". */
type Outcome = 'sent' | 'already';

/** The line of a refused report other than 409 (direction.md 59.1, 59.5, 59.6). */
function failureText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'writeSuspended') {
    return '글쓰기가 정지된 계정이라 신고할 수 없습니다.';
  }
  if (error instanceof ApiError && error.status === 404) return GONE;
  return errorMessage(error);
}

/**
 * "택틱 신고" (direction.md 59.1; spec 11.3): the reasons as the share window's radio rows, none
 * chosen at first, an optional note with its counter, and the hint that only the admin reads it.
 * A press without a reason, or with 기타 and no note, says why on the field and moves the focus
 * there (51.5). Sent, the body becomes the done notice; a report still pending (409) the notice
 * that it is; either with one "닫기".
 */
export function ReportDialog({
  publicId,
  onClose,
  returnFocus,
}: {
  publicId: string;
  onClose: () => void;
  /** The "신고" button, which takes the focus back. */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const ids = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<'reason' | 'note' | null>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const firstRadio = useRef<HTMLInputElement>(null);
  const noteBox = useRef<HTMLTextAreaElement>(null);
  // Nothing closes the window while the report is on the way.
  const leave = () => {
    if (!sending) onClose();
  };

  const reasonError = `${ids}-reason-error`;
  const noteError = `${ids}-note-error`;
  const counter = `${ids}-counter`;
  const hint = `${ids}-hint`;

  async function send() {
    if (sending) return;
    setFailure(null);
    if (reason === null) {
      setProblem('reason');
      firstRadio.current?.focus();
      return;
    }
    const written = note.trim();
    if (reason === 'other' && written === '') {
      setProblem('note');
      noteBox.current?.focus();
      return;
    }
    setProblem(null);
    setSending(true);
    try {
      await reportTactic(publicId, reason, written || undefined);
      setOutcome('sent');
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'alreadyReported') setOutcome('already');
      else setFailure(failureText(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      title="택틱 신고"
      onClose={leave}
      className="report-dialog"
      initialFocus={outcome ? undefined : 'input'}
      returnFocus={returnFocus}
      closeButton
      backdropClose={false}
    >
      {outcome ? (
        <>
          {outcome === 'sent' ? (
            <p role="status" className="done">
              신고를 보냈습니다. 관리자가 확인하고 처리합니다.
            </p>
          ) : (
            <p role="status" className="read-notice">
              이미 신고한 택틱입니다. 관리자가 확인하고 있습니다.
            </p>
          )}
          <p className="dialog-actions">
            <button type="button" className="button dialog-cancel" onClick={onClose}>
              닫기
            </button>
          </p>
        </>
      ) : (
        <>
          <fieldset className="visibility-list report-reasons">
            <legend>신고 이유</legend>
            {REPORT_REASONS.map(({ value, name }, index) => {
              const on = reason === value;
              return (
                <label key={value} className={on ? 'visibility is-on' : 'visibility'}>
                  <input
                    ref={index === 0 ? firstRadio : undefined}
                    type="radio"
                    className="visibility-input"
                    name={`${ids}-reason`}
                    value={value}
                    checked={on}
                    aria-invalid={problem === 'reason' || undefined}
                    aria-describedby={problem === 'reason' ? reasonError : undefined}
                    onChange={() => {
                      setReason(value);
                      if (problem === 'reason') setProblem(null);
                    }}
                  />
                  <span className="visibility-dot" aria-hidden="true" />
                  <span className="visibility-name">{name}</span>
                </label>
              );
            })}
            {problem === 'reason' && (
              <p id={reasonError} className="hint error">
                신고 이유를 골라 주세요.
              </p>
            )}
          </fieldset>
          <div className="field report-note">
            <label htmlFor={`${ids}-note`}>자세한 내용 (선택)</label>
            <IgTextArea
              ref={noteBox}
              id={`${ids}-note`}
              value={note}
              maxLength={REASON_MAX}
              aria-invalid={problem === 'note' || undefined}
              aria-describedby={
                problem === 'note' ? `${counter} ${hint} ${noteError}` : `${counter} ${hint}`
              }
              onChange={(event) => {
                setNote(event.target.value);
                if (problem === 'note') setProblem(null);
              }}
            />
            <span id={counter} className="report-counter">
              {note.length} / {REASON_MAX}
            </span>
            {problem === 'note' && (
              <p id={noteError} className="hint error">
                기타를 고르면 자세한 내용을 적어 주세요.
              </p>
            )}
          </div>
          <p id={hint} className="hint">
            관리자만 봅니다. 작성자에게 신고한 사람을 알리지 않습니다.
          </p>
          {failure && (
            <p role="alert" className="inline-error report-error">
              {failure}
            </p>
          )}
          <p className="dialog-actions">
            <button
              type="button"
              className="tool-button"
              aria-disabled={sending || undefined}
              onClick={() => void send()}
            >
              {sending ? '보내는 중' : '신고하기'}
            </button>
            <button type="button" className="button dialog-cancel" onClick={leave}>
              취소
            </button>
          </p>
        </>
      )}
    </Dialog>
  );
}
