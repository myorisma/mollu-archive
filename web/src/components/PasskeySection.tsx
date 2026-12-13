import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAccount } from '../account';
import { deletePasskey, fetchMyPasskeys, type Passkey } from '../api';
import { errorMessage, hasCode } from '../errorMessages';
import { isUnauthenticated, registerPasskey } from '../passkey';
import { textLength } from '../tactic/limits';
import { ConfirmDialog } from './Dialog';

const day = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });

/** The longest name the field takes (AI proposal: the list row stays one line). */
export const PASSKEY_LABEL_MAX = 40;

type Result = { kind: 'done'; text: string } | { kind: 'failed'; text: string } | null;

/**
 * 내 정보's passkeys (spec 3.2, 7: registration is built with the login popup, 2026-12-04): the
 * list, "패스키 등록", and a delete for each. A passkey registered here signs in from the login
 * popup next time. The look follows the screen's other sections (AI proposal).
 */
export function PasskeySection({ level = 2 }: { level?: 2 | 3 } = {}) {
  // Under the "로그인 방법" section of 내 정보 it is an h3 (direction.md 5.10b).
  const Heading = level === 3 ? 'h3' : 'h2';
  const { setSessionEnded } = useAccount();
  const titleId = useId();
  const hintId = useId();
  const labelId = useId();
  const tooLongId = useId();
  const [label, setLabel] = useState('');
  // Counted as the server counts it (code points), not as `maxLength` (UTF-16 units).
  const tooLong = textLength(label.trim()) > PASSKEY_LABEL_MAX;
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [listFailed, setListFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [deleting, setDeleting] = useState<Passkey | null>(null);
  const registerButton = useRef<HTMLButtonElement>(null);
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
      fetchMyPasskeys(signal)
        .then((list) => {
          setPasskeys(list);
          setListFailed(null);
        })
        .catch((error: unknown) => {
          if (signal?.aborted || ended(error)) return;
          setListFailed(errorMessage(error, '패스키 목록을 불러오지 못했습니다.'));
        });
    },
    [ended],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function register() {
    if (busy || tooLong) return;
    setBusy(true);
    setResult(null);
    const outcome = await registerPasskey(label.trim() || defaultLabel);
    setBusy(false);
    if (outcome.kind === 'done') {
      setLabel('');
      setResult({ kind: 'done', text: '패스키를 등록했습니다.' });
      load();
    } else if (outcome.kind === 'none') {
      setResult({
        kind: 'failed',
        text: '패스키를 등록하지 않았습니다. 다시 누르면 등록할 수 있습니다.',
      });
    } else if (outcome.kind === 'exists') {
      setResult({ kind: 'failed', text: '이 기기에는 이미 등록한 패스키가 있습니다.' });
    } else if (outcome.kind === 'unsupported') {
      setResult({ kind: 'failed', text: '이 브라우저에서는 패스키를 쓸 수 없습니다.' });
    } else if (outcome.kind === 'failed' && !ended(outcome.error)) {
      setResult({
        kind: 'failed',
        text: errorMessage(outcome.error, '패스키를 등록하지 못했습니다.'),
      });
    }
  }

  // An empty name gets the next number, as the placeholder shows.
  const defaultLabel = `패스키 ${(passkeys?.length ?? 0) + 1}`;

  async function remove(passkey: Passkey) {
    setDeleting(null);
    setResult(null);
    try {
      await deletePasskey(passkey.id);
      setResult({ kind: 'done', text: '패스키를 삭제했습니다.' });
      load();
    } catch (error: unknown) {
      if (!ended(error)) {
        setResult({ kind: 'failed', text: errorMessage(error, '패스키를 삭제하지 못했습니다.') });
      }
    }
    registerButton.current?.focus();
  }

  return (
    <section aria-labelledby={titleId} className="passkeys">
      <Heading id={titleId}>패스키</Heading>
      <p id={hintId} className="hint">
        패스키를 등록하면 다음부터 로그인 팝업의 "패스키로 로그인"으로 로그인할 수 있습니다. 이름은
        목록에서 알아보는 데 씁니다.
      </p>
      {listFailed && (
        <p role="alert" className="error">
          {listFailed}
        </p>
      )}
      {passkeys && passkeys.length > 0 && (
        // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
        <ul className="passkey-list" role="list">
          {passkeys.map((passkey) => (
            <li key={passkey.id}>
              <span className="passkey-text">
                <span className="passkey-label">{passkey.label}</span>
                {passkey.createdAt && (
                  <span className="passkey-date">
                    <time dateTime={passkey.createdAt}>
                      {day.format(new Date(passkey.createdAt))}
                    </time>{' '}
                    등록
                  </span>
                )}
              </span>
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
            </li>
          ))}
        </ul>
      )}
      <div className="field passkey-new">
        <label className="passkey-name-label" htmlFor={labelId}>
          패스키 이름
        </label>
        {/* Adding is a row: "+", the name, the text action (direction.md 51.3). */}
        <span className="passkey-plus" aria-hidden="true">
          +
        </span>
        <input
          id={labelId}
          className="passkey-name"
          type="text"
          value={label}
          placeholder={defaultLabel}
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? tooLongId : undefined}
          readOnly={busy}
          onChange={(event) => setLabel(event.target.value)}
        />
        <button
          ref={registerButton}
          type="button"
          className="text-action"
          aria-disabled={busy || tooLong || undefined}
          aria-describedby={hintId}
          onClick={register}
        >
          패스키 등록
        </button>
      </div>
      {tooLong && (
        <p id={tooLongId} role="alert" className="hint error">
          {`이름은 ${PASSKEY_LABEL_MAX}자까지입니다.`}
        </p>
      )}
      {result?.kind === 'done' && (
        <p role="status" className="done">
          {result.text}
        </p>
      )}
      {result?.kind === 'failed' && (
        <p role="alert" className="error">
          {result.text}
        </p>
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
