import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import { ApiError, type Boss, createTactic, fetchBosses, type Member } from '../api';
import { BossConditionsFields } from '../components/editor/BossConditionsFields';
import { focusMissing } from '../components/focusMissing';
import { VisitorGuide } from '../components/Guards';
import { IgField } from '../components/IgField';
import { LoadFailed } from '../components/LoadFailed';
import { SubmitButton } from '../components/SubmitButton';
import { useFailureToast } from '../components/Toast';
import { errorMessage, hasCode } from '../errorMessages';
import {
  type ConditionsDraft,
  completeConditions,
  conditionsFromSearch,
  fitConditions,
} from '../tactic/editor/conditions';
import { readVideoUrl } from '../tactic/editor/cover';
import { reasonText } from '../tactic/editor/reasons';
import { TACTIC_LIMITS, textLength } from '../tactic/limits';
import { objectOf } from '../tactic/particles';

const SITE = '몰루 아카이브';

/**
 * What the new tactic screen hands the editor in the router's state: the reference video typed
 * here. `POST /tactics` takes the five boss conditions only (spec 8), so the editor puts the
 * video in as an edit not saved yet, and the first save sends it (plan step 8, section 4.2).
 */
export type NewTacticState = { videoUrl?: string; parties?: Member[][] };

/**
 * `/tactics/new`, the 보스 정보 screen (plan step 8, section 4.2; direction.md 5.8, 27; spec 4.1):
 * the tactic's name if one likes, the five boss conditions and, if one likes, the reference video.
 * "파티 편성으로" makes a private tactic right away (so the editor's drafts save by themselves) and
 * opens the editor by the router, with no new page load. An empty name is left to the server, which
 * names the tactic after the boss ("비나 택틱", spec 8).
 */
export function NewTacticPage() {
  const { account } = useAccount();
  return (
    <>
      <title>{`택틱 · 보스 정보 · ${SITE}`}</title>
      {/* The subtitle names the step: an h2 under the h1, in the muted ink (direction.md 5.8). */}
      <div className="new-head">
        <h1 tabIndex={-1}>택틱</h1>
        <h2 className="new-subtitle">보스 정보</h2>
      </div>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '로그인 상태를 확인하지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && <VisitorGuide account={account} />}
      {account.status === 'member' && <NewTacticForm />}
    </>
  );
}

type Bosses =
  | { status: 'loading' }
  | { status: 'loaded'; bosses: Boss[] }
  | { status: 'failed'; error: unknown; retrying: boolean };

function NewTacticForm() {
  const { setSessionEnded } = useAccount();
  const navigate = useNavigate();
  const location = useLocation();
  // A composition of 보스 통계 hands over its conditions in the address and, for a member, its
  // parties in the router's state (spec 11.2 "From a composition to tactics").
  const [asked] = useState(() => conditionsFromSearch(location.search));
  const [handed] = useState(() => (location.state as NewTacticState | null)?.parties);
  const hintId = useId();
  const saveNoteId = useId();
  const nameId = useId();
  const nameHintId = useId();
  const videoId = useId();
  const videoHintId = useId();
  const [bosses, setBosses] = useState<Bosses>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<ConditionsDraft>({});
  const [name, setName] = useState('');
  const [video, setVideo] = useState('');
  const [sending, setSending] = useState(false);
  /** The server's list of places to fix; a failure without one is an error toast (65.5). */
  const [failure, setFailure] = useState<string[] | null>(null);
  const failed = useFailureToast();

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt asks for the same list again
  useEffect(() => {
    const controller = new AbortController();
    fetchBosses(controller.signal)
      .then((list) => {
        setBosses({ status: 'loaded', bosses: list.bosses });
        setDraft((now) => (Object.keys(now).length > 0 ? now : fitConditions(asked, list.bosses)));
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setBosses({ status: 'failed', error, retrying: false });
      });
    return () => controller.abort();
  }, [attempt]);

  const conditions = completeConditions(draft);
  const videoUrl = readVideoUrl(video);
  const videoWrong = videoUrl === undefined;
  const title = name.trim();
  const nameWrong = textLength(title) > TACTIC_LIMITS.TITLE;
  // The button stays on (51.4): a press with a condition missing or a field wrong marks the unset
  // conditions and moves the focus to the first wrong field, after the render that marks them.
  const [missing, setMissing] = useState(false);
  const [focusAsked, setFocusAsked] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (focusAsked > 0) focusMissing(form.current);
  }, [focusAsked]);
  const bossName =
    bosses.status === 'loaded'
      ? bosses.bosses.find((each) => each.key === draft.bossKey)?.name
      : undefined;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    if (conditions === null || videoWrong || nameWrong) {
      setMissing(true);
      setFocusAsked((count) => count + 1);
      return;
    }
    setSending(true);
    setFailure(null);
    failed(null);
    try {
      // An empty name is left out: the server names the tactic after the boss (spec 8).
      const made = await createTactic(title === '' ? conditions : { ...conditions, title });
      const state: NewTacticState = {
        ...(videoUrl ? { videoUrl } : {}),
        ...(handed ? { parties: handed } : {}),
      };
      navigate(`/tactics/${encodeURIComponent(made.publicId)}/edit`, { state });
    } catch (error: unknown) {
      setSending(false);
      if (hasCode(error, 'unauthenticated')) {
        setSessionEnded();
        return;
      }
      if (error instanceof ApiError && error.errors.length > 0) {
        setFailure([errorMessage(error), ...error.errors.map((each) => reasonText(each.reason))]);
        return;
      }
      failed(errorMessage(error, '택틱을 저장하지 못했습니다.'));
    }
  }

  if (bosses.status === 'loading') return <p role="status">보스 목록을 불러오는 중입니다.</p>;
  if (bosses.status === 'failed') {
    return (
      <LoadFailed
        message={errorMessage(bosses.error, '보스 목록을 불러오지 못했습니다.')}
        retrying={bosses.retrying}
        onRetry={() => {
          setBosses({ ...bosses, retrying: true });
          setAttempt((count) => count + 1);
        }}
        after={() => document.querySelector<HTMLElement>('.new-head h1')}
      />
    );
  }

  return (
    <form ref={form} className="form new-form surface" onSubmit={onSubmit} noValidate>
      <div className="field">
        <label htmlFor={nameId}>
          택틱 제목 <span className="optional">(선택)</span>
        </label>
        <IgField
          id={nameId}
          type="text"
          autoComplete="off"
          value={name}
          aria-invalid={nameWrong || undefined}
          aria-describedby={nameHintId}
          onChange={(event) => setName(event.target.value)}
        />
        <p id={nameHintId} className={nameWrong ? 'hint error' : 'hint'}>
          {nameWrong
            ? `택틱 제목은 ${TACTIC_LIMITS.TITLE}자까지입니다.`
            : bossName
              ? `비우면 '${bossName} 택틱'으로 저장됩니다. 나중에 편집기에서 바꿀 수 있습니다.`
              : "비우면 '비나 택틱'처럼 보스 이름으로 저장됩니다. 나중에 편집기에서 바꿀 수 있습니다."}
        </p>
      </div>
      <p className="hint">보스 조건은 나중에 편집기에서도 바꿀 수 있습니다.</p>
      <BossConditionsFields
        bosses={bosses.bosses}
        draft={draft}
        onChange={setDraft}
        missing={missing}
      />
      <div className="field">
        <label htmlFor={videoId}>
          참고 영상 <span className="optional">(선택)</span>
        </label>
        <IgField
          id={videoId}
          type="url"
          inputMode="url"
          value={video}
          placeholder="https://www.youtube.com/watch?v=…"
          aria-invalid={videoWrong || undefined}
          aria-describedby={videoHintId}
          onChange={(event) => setVideo(event.target.value)}
        />
        <p id={videoHintId} className={videoWrong ? 'hint error' : 'hint'}>
          {videoWrong
            ? 'http나 https로 시작하는 링크를 입력해 주세요.'
            : 'YouTube 링크만 받습니다. 나중에 택틱 정보에서 수정할 수 있습니다.'}
        </p>
      </div>
      <p id={hintId} className="hint">
        {objectOf(
          `콘텐츠, 보스, 지형, 난이도${draft.content === 'grand_assault' ? ', 방어 타입' : ''}`,
        )}{' '}
        고르면 파티 편성으로 넘어갈 수 있습니다.
      </p>
      <div className="new-submit">
        <SubmitButton busy={sending} describedBy={`${hintId} ${saveNoteId}`}>
          파티 편성으로
        </SubmitButton>
        <p id={saveNoteId} className="hint">
          누르면 택틱이 비공개로 바로 저장됩니다. 이후 편집 내용은 자동으로 임시저장됩니다.
        </p>
      </div>
      {sending && (
        <p role="status" className="hint">
          저장하는 중입니다.
        </p>
      )}
      {failure && (
        <div role="alert" className="error">
          {failure.map((line) => (
            <p key={line} className="error-line">
              {line}
            </p>
          ))}
        </div>
      )}
    </form>
  );
}
