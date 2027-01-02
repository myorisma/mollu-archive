import {
  type FormEvent,
  Fragment,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useAccount } from '../account';
import { ApiError, deletePasskey, fetchMyPasskeys, type Passkey, renamePasskey } from '../api';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { isUnauthenticated, type PasskeyOutcome, registerPasskey } from '../passkey';
import { dateText } from '../tactic/format';
import { textLength } from '../tactic/limits';
import { ConfirmDialog, Dialog } from './Dialog';
import { useGameButton } from './GameButton';
import { IgField } from './IgField';
import { EditButton, InlineEdit } from './InlineEdit';
import { LoadFailed } from './LoadFailed';
import { KeyMark } from './LoginMarks';
import type { SaveRefusal } from './Namecard';
import { useToast } from './Toast';

/**
 * The parts of "2026.12.01 등록 · 2026.12.17 사용", or "· 사용 기록 없음" (65.2), Korea's days
 * (direction.md 102). Each part stays whole; a narrow row breaks only between them.
 */
export function passkeyDates(passkey: Passkey): string[] {
  const used = passkey.lastUsedAt ? `${dateText(passkey.lastUsedAt)} 사용` : '사용 기록 없음';
  return passkey.createdAt ? [`${dateText(passkey.createdAt)} 등록`, used] : [used];
}

/** The longest name the server takes (PasskeyLabelFilter): the list row stays one line. */
export const PASSKEY_LABEL_MAX = 40;

/** The name rule of the server (PasskeyLabelFilter): 1 to 40 after trimming, no control character. */
export function labelProblem(raw: string): string | null {
  const label = raw.trim();
  const length = textLength(label);
  if (length < 1 || length > PASSKEY_LABEL_MAX || /\p{Cc}/u.test(label)) {
    return codeMessage('invalidPasskeyLabel');
  }
  return null;
}

/** The first "패스키 N" no passkey of the list is named. */
export function nextLabel(passkeys: readonly Passkey[]): string {
  const taken = new Set(passkeys.map((passkey) => passkey.label));
  let number = passkeys.length + 1;
  while (taken.has(`패스키 ${number}`)) number += 1;
  return `패스키 ${number}`;
}

/** What a registration that did not end in a passkey says (direction.md 5.10a). */
function failureText(outcome: Exclude<PasskeyOutcome, { kind: 'done' }>): string {
  switch (outcome.kind) {
    case 'none':
      return '패스키를 등록하지 않았습니다. 다시 누르면 등록할 수 있습니다.';
    case 'exists':
      return '이 기기에는 이미 등록한 패스키가 있습니다.';
    case 'unsupported':
      return '이 브라우저에서는 패스키를 쓸 수 없습니다.';
    case 'failed':
      return errorMessage(outcome.error, '패스키를 등록하지 못했습니다.');
    default:
      return '패스키를 등록하지 못했습니다.';
  }
}

/**
 * The 패스키 area of 인증 및 보안 (spec 3.2, 7; direction.md 5.10b, 65.2): the h3 row with
 * "+ 패스키 추가", which opens the add dialog, and a block with a row per passkey: the key mark, the
 * name and ✎, the dates, and 삭제. Results show as toasts (65.4).
 */
export function PasskeySection() {
  const { setSessionEnded } = useAccount();
  const titleId = useId();
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [listFailed, setListFailed] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Passkey | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // The 삭제 that opened the confirm, named because WebKit does not focus a clicked button.
  const deleteOpener = useRef<HTMLElement | null>(null);

  const ended = useCallback(
    (error: unknown) => {
      if (!isUnauthenticated(error) && !hasCode(error, 'unauthenticated')) return false;
      setSessionEnded();
      return true;
    },
    [setSessionEnded],
  );

  const load = useCallback(
    (signal?: AbortSignal) => {
      setListLoading(true);
      fetchMyPasskeys(signal)
        .then((list) => {
          setPasskeys(list);
          setListFailed(null);
        })
        .catch((error: unknown) => {
          if (signal?.aborted || ended(error)) return;
          setListFailed(errorMessage(error, '패스키 목록을 불러오지 못했습니다.'));
        })
        .finally(() => setListLoading(false));
    },
    [ended],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function rename(passkey: Passkey, draft: string): Promise<SaveRefusal | null> {
    const label = draft.trim();
    if (label === passkey.label) return null;
    try {
      await renamePasskey(passkey.id, label);
      setPasskeys(
        (list) => list?.map((each) => (each.id === passkey.id ? { ...each, label } : each)) ?? null,
      );
      toast('done', '패스키 이름을 수정했습니다.');
      return null;
    } catch (error: unknown) {
      if (ended(error)) return null;
      if (hasCode(error, 'passkeyNotFound')) load();
      return {
        text: errorMessage(error, '패스키 이름을 수정하지 못했습니다.'),
        wrong: error instanceof ApiError && error.status === 400,
      };
    }
  }

  async function remove(passkey: Passkey) {
    setDeleting(null);
    try {
      await deletePasskey(passkey.id);
      toast('done', '패스키를 삭제했습니다.');
      load();
    } catch (error: unknown) {
      if (!ended(error)) {
        toast('error', errorMessage(error, '패스키를 삭제하지 못했습니다.'));
      }
    }
    addButton.current?.focus();
  }

  return (
    <section aria-labelledby={titleId} className="me-area">
      <div className="me-area-head">
        <h3 id={titleId}>패스키</h3>
        <button
          ref={addButton}
          type="button"
          className="text-action"
          aria-haspopup="dialog"
          onClick={() => setAdding(true)}
        >
          + 패스키 추가
        </button>
      </div>
      {listFailed && (
        <LoadFailed
          message={listFailed}
          retrying={listLoading}
          onRetry={() => load()}
          after={() => addButton.current}
        />
      )}
      {passkeys && passkeys.length === 0 && (
        <p className="me-block me-block-empty">등록한 패스키가 없습니다.</p>
      )}
      {passkeys && passkeys.length > 0 && (
        // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
        <ul className="me-block" role="list">
          {passkeys.map((passkey) => (
            <li key={passkey.id} className="me-row">
              <span className="me-row-mark">
                <KeyMark />
              </span>
              <span className="passkey-text">
                <InlineEdit
                  className="passkey-name-line"
                  label="패스키 이름"
                  value={passkey.label}
                  onEditing={(open) => setEditing(open ? passkey.id : null)}
                  view={(opener) => (
                    <span className="passkey-label-row">
                      <span className="passkey-label">{passkey.label}</span>
                      <EditButton label="패스키 이름 수정" opener={opener} />
                    </span>
                  )}
                  check={labelProblem}
                  save={(draft) => rename(passkey, draft)}
                />
                {editing !== passkey.id && (
                  <span className="passkey-date">
                    {passkeyDates(passkey).map((part, index) => (
                      <Fragment key={part}>
                        {index > 0 && ' · '}
                        <span className="nowrap">{part}</span>
                      </Fragment>
                    ))}
                  </span>
                )}
              </span>
              {editing !== passkey.id && (
                <button
                  type="button"
                  className="text-action text-action-danger"
                  aria-label={`삭제: ${passkey.label}`}
                  onClick={(event) => {
                    deleteOpener.current = event.currentTarget;
                    setDeleting(passkey);
                  }}
                >
                  삭제
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <PasskeyAddDialog
          suggested={nextLabel(passkeys ?? [])}
          returnFocus={addButton}
          onEnded={ended}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            toast('done', '패스키를 등록했습니다.');
            load();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="패스키 삭제"
          confirm="삭제"
          danger
          onConfirm={() => remove(deleting)}
          onCancel={() => setDeleting(null)}
          returnFocus={deleteOpener}
        >
          {`${deleting.label}: 삭제하면 이 패스키로는 더 로그인할 수 없습니다.`}
        </ConfirmDialog>
      )}
    </section>
  );
}

/**
 * The 패스키 추가 dialog (direction.md 5.10b): the name, prefilled with the next free "패스키 N",
 * and 등록, which starts WebAuthn inside its own click (the browser needs the person's press).
 * While it runs: "등록하는 중" and the step line. A refusal or a failure keeps the dialog with
 * its line, and the button reads "다시 등록". 등록 is never off (51.4): a name the rule refuses
 * keeps the field with the reason under it.
 */
function PasskeyAddDialog({
  suggested,
  returnFocus,
  onAdded,
  onClose,
  onEnded,
}: {
  suggested: string;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onAdded: () => void;
  onClose: () => void;
  onEnded: (error: unknown) => boolean;
}) {
  const fieldId = useId();
  const hintId = useId();
  const problemId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState(suggested);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const finalLook = useGameButton('final', { small: true });
  const subLook = useGameButton('sub', { small: true });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const refused = labelProblem(label);
    if (refused !== null) {
      setProblem(refused);
      field.current?.focus();
      return;
    }
    setBusy(true);
    setFailure(null);
    const outcome = await registerPasskey(label.trim());
    setBusy(false);
    if (outcome.kind === 'done') {
      onAdded();
      return;
    }
    if (outcome.kind === 'failed' && onEnded(outcome.error)) return;
    setFailure(failureText(outcome));
  }

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog title="패스키 추가" onClose={close} initialFocus="input" returnFocus={returnFocus}>
      <form onSubmit={onSubmit}>
        <div className="dialog-body">
          <p>등록하면 다음부터 로그인 팝업의 "패스키로 로그인"으로 로그인할 수 있습니다.</p>
          <div className="field">
            <label htmlFor={fieldId}>패스키 이름</label>
            <IgField
              ref={field}
              id={fieldId}
              type="text"
              value={label}
              readOnly={busy}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={problem !== null || undefined}
              aria-describedby={problem ? `${problemId} ${hintId}` : hintId}
              onChange={(event) => {
                setLabel(event.target.value);
                setProblem(null);
              }}
            />
            {problem && (
              <p id={problemId} role="alert" className="hint error">
                {problem}
              </p>
            )}
            <p id={hintId} className="hint">
              목록에서 알아보는 데 씁니다. 나중에 수정할 수 있습니다.
            </p>
          </div>
          {busy && (
            <p role="status" className="hint">
              브라우저 창에서 패스키를 만들어 주세요
            </p>
          )}
        </div>
        {failure && (
          <p role="alert" className="error dialog-error">
            {failure}
          </p>
        )}
        <p className="dialog-actions">
          <button type="button" className={subLook.className} style={subLook.style} onClick={close}>
            취소
          </button>
          <button type="submit" className={finalLook.className} style={finalLook.style}>
            {busy ? '등록하는 중' : failure ? '다시 등록' : '등록'}
          </button>
        </p>
      </form>
    </Dialog>
  );
}
