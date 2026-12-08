import { type RefObject, useId, useRef, useState } from 'react';
import { ApiError, changeVisibility, type TacticContent, type Visibility } from '../api';
import { errorMessage, hasCode } from '../errorMessages';
import { GONE, SHARE_SESSION_ENDED } from '../tactic/reactions';
import {
  blockedReason,
  blockersOf,
  changedText,
  joinBlockers,
  type PublishBlockers,
  publishBlockers,
  tacticLink,
  VISIBILITIES,
} from '../tactic/visibility';
import { Dialog } from './Dialog';
import { useGameButton } from './GameButton';
import { CopyIcon } from './icons';
import { useLoginPopup } from './LoginPopup';

/**
 * The share window (plan step 11, section 3.4; direction.md 5.10 "공유 창"): the three ranges as
 * radios, sent only by "바꾸기", and the link of a shared tactic with "링크 복사". A range the saved
 * content may not have is off with its reason. [content] is the saved content, which the server
 * checks; the editor passes [unsaved] when its edits differ from it, and [beforeSend] to wait for a
 * save on its way (plan 3.4: the share goes after that save's answer, outside the write queue).
 */
export function ShareDialog({
  publicId,
  visibility,
  content,
  unsaved = false,
  beforeSend,
  onChanged,
  onSessionEnded,
  onClose,
  returnFocus,
}: {
  publicId: string;
  /** The range now. */
  visibility: Visibility;
  content: TacticContent;
  unsaved?: boolean;
  beforeSend?: () => Promise<void>;
  onChanged: (visibility: Visibility) => void;
  onSessionEnded: () => void;
  onClose: () => void;
  /** The share button that opened the window, which takes the focus back (Dialog). */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const ids = useId();
  const [picked, setPicked] = useState<Visibility>(visibility);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<Visibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openLogin = useLoginPopup();
  const loginButton = useRef<HTMLButtonElement>(null);
  // One family per footer: 닫기 the small white ig-sub, 바꾸기 the small blue ig-ok (5.2).
  const close = useGameButton('sub', { small: true });
  const change = useGameButton('ok', { small: true });
  // The session ended (401): the failure line has the way to the login screen.
  const [ended, setEnded] = useState(false);
  const [copied, setCopied] = useState<'copied' | 'blocked' | null>(null);
  // What a refusal said is missing, for the content it was about: a later save makes it stale.
  const [refused, setRefused] = useState<{ content: TacticContent; blockers: PublishBlockers }>();
  const linkBox = useRef<HTMLInputElement>(null);

  const blockers = joinBlockers(
    publishBlockers(content),
    refused?.content === content ? refused.blockers : null,
  );
  // The range now is never off: the server let it be.
  const reasonOf = (value: Visibility) =>
    value === visibility ? null : blockedReason(value, blockers);
  const same = picked === visibility;
  // Nothing closes the window while the change is on the way.
  const leave = () => {
    if (!sending) onClose();
  };
  const off = same || sending || reasonOf(picked) !== null;
  const link = tacticLink(publicId);

  function pick(value: Visibility) {
    if (reasonOf(value) !== null) return;
    setPicked(value);
    setError(null);
    setEnded(false);
  }

  async function send() {
    if (off) return;
    const target = picked;
    setSending(true);
    setError(null);
    setEnded(false);
    setDone(null);
    setCopied(null);
    try {
      await beforeSend?.();
      const answer = await changeVisibility(publicId, target);
      onChanged(answer.visibility);
      setPicked(answer.visibility);
      setDone(answer.visibility);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) {
        onSessionEnded();
        setError(SHARE_SESSION_ENDED);
        setEnded(true);
      } else if (failure instanceof ApiError && failure.status === 404) {
        setError(GONE);
      } else if (hasCode(failure, 'tacticRejected') && failure instanceof ApiError) {
        const missing = blockersOf(failure.errors);
        if (missing) {
          setRefused({ content, blockers: missing });
          setError(blockedReason(target, missing));
        } else setError(errorMessage(failure, '공개 범위를 바꾸지 못했습니다.'));
      } else {
        setError(errorMessage(failure, '공개 범위를 바꾸지 못했습니다.'));
      }
    } finally {
      setSending(false);
    }
  }

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(link);
      setCopied('copied');
    } catch {
      // Blocked (no permission, an old browser): the address stays chosen for the person to copy.
      linkBox.current?.focus();
      linkBox.current?.select();
      setCopied('blocked');
    }
  }

  const sameHint = `${ids}-same`;
  const shared = visibility !== 'private';

  return (
    <Dialog
      title="공유 설정"
      onClose={leave}
      className="share-dialog"
      initialFocus="input:checked"
      returnFocus={returnFocus}
    >
      <fieldset className="visibility-list">
        <legend>누가 볼 수 있나요</legend>
        {VISIBILITIES.map(({ value, name, description }) => {
          const reason = reasonOf(value);
          const on = picked === value;
          const reasonId = `${ids}-${value}-why`;
          const descriptionId = `${ids}-${value}-text`;
          const nameId = `${ids}-${value}-name`;
          return (
            <label
              key={value}
              className={`visibility${on ? ' is-on' : ''}${reason ? ' is-off' : ''}`}
            >
              <input
                type="radio"
                className="visibility-input"
                name={`${ids}-visibility`}
                value={value}
                checked={on}
                aria-labelledby={nameId}
                aria-disabled={reason ? true : undefined}
                aria-describedby={reason ? `${descriptionId} ${reasonId}` : descriptionId}
                onChange={() => pick(value)}
              />
              <span className="visibility-dot" aria-hidden="true" />
              <span className="visibility-name" id={nameId}>
                {name}
                {value === visibility && (
                  <>
                    {' '}
                    <span className="visibility-now">지금</span>
                  </>
                )}
              </span>
              <span className="visibility-text" id={descriptionId}>
                {description}
              </span>
              {reason && (
                <span className="visibility-why" id={reasonId}>
                  {reason}
                </span>
              )}
            </label>
          );
        })}
      </fieldset>
      {unsaved && (
        <p role="note" className="read-notice share-unsaved">
          저장하지 않은 편집 내용이 있습니다. 저장된 내용이 공개됩니다.
        </p>
      )}
      {shared && (
        <div className="share-link">
          <label className="share-link-label" htmlFor={`${ids}-link`}>
            링크
          </label>
          <div className="share-link-row">
            <input
              ref={linkBox}
              id={`${ids}-link`}
              className="share-link-input"
              readOnly
              value={link}
            />
            <button type="button" className="tool-button" onClick={copy}>
              <CopyIcon />
              링크 복사
            </button>
          </div>
          <p role="status" className="share-copied">
            {copied === 'copied'
              ? '링크를 복사했습니다.'
              : copied === 'blocked'
                ? '링크를 직접 복사해 주세요.'
                : ''}
          </p>
        </div>
      )}
      {/* Always there, so a screen reader hears the words that come into it (as "링크 복사"). */}
      <p role="status" className={done ? 'done share-done' : 'share-done'}>
        {done ? changedText(done) : ''}
      </p>
      {error && (
        <p role="alert" className="hint error share-error">
          {error}
          {ended && (
            <>
              {' '}
              <button
                ref={loginButton}
                type="button"
                className="link-button text-link"
                aria-haspopup="dialog"
                onClick={() => openLogin({ returnFocus: loginButton })}
              >
                로그인
              </button>
            </>
          )}
        </p>
      )}
      {same && (
        <p id={sameHint} className="hint share-same">
          지금 범위와 같습니다.
        </p>
      )}
      <p className="dialog-actions">
        <button type="button" className={close.className} style={close.style} onClick={leave}>
          닫기
        </button>
        <button
          type="button"
          className={change.className}
          style={change.style}
          aria-disabled={off || undefined}
          aria-describedby={same ? sameHint : undefined}
          onClick={send}
        >
          바꾸기
        </button>
      </p>
    </Dialog>
  );
}
