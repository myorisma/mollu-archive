import { type FormEvent, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAccount } from '../account';
import { ApiError, type Boss, createTactic, fetchBosses } from '../api';
import { BossConditionsFields } from '../components/editor/BossConditionsFields';
import { SubmitButton } from '../components/SubmitButton';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { type ConditionsDraft, completeConditions } from '../tactic/editor/conditions';
import { readVideoUrl } from '../tactic/editor/cover';
import { reasonText } from '../tactic/editor/reasons';

const SITE = '몰루 아카이브';

/**
 * What the new tactic screen hands the editor in the router's state: the reference video typed
 * here. `POST /tactics` takes the five boss conditions only (spec 8), so the editor puts the
 * video in as an edit not saved yet, and the first save sends it (plan step 8, section 4.2).
 */
export type NewTacticState = { videoUrl?: string };

/**
 * `/tactics/new` (plan step 8, section 4.2; direction.md 5.8 "새 택틱"): the five boss conditions
 * and, if one likes, the reference video. "만들기" makes a private tactic and opens the editor by
 * the router, with no new page load.
 */
export function NewTacticPage() {
  const { account } = useAccount();
  return (
    <>
      <title>{`새 택틱 · ${SITE}`}</title>
      <h1>새 택틱</h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '로그인 상태를 확인하지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && <LoginGuide sessionEnded={account.sessionEnded} />}
      {account.status === 'member' && <NewTacticForm />}
    </>
  );
}

/** A visitor's way on: the login (plan 4.1, as MePage). */
export function LoginGuide({ sessionEnded }: { sessionEnded?: boolean }) {
  return (
    <>
      {sessionEnded && (
        <p role="alert" className="error">
          {codeMessage('unauthenticated')}
        </p>
      )}
      <p>로그인하면 택틱을 쓸 수 있습니다.</p>
      <p>
        <a className="standalone-link" href="/login">
          로그인 화면으로 가기
        </a>
      </p>
    </>
  );
}

type Bosses =
  | { status: 'loading' }
  | { status: 'loaded'; bosses: Boss[] }
  | { status: 'failed'; error: unknown };

function NewTacticForm() {
  const { setSessionEnded } = useAccount();
  const navigate = useNavigate();
  const hintId = useId();
  const videoId = useId();
  const videoHintId = useId();
  const [bosses, setBosses] = useState<Bosses>({ status: 'loading' });
  const [draft, setDraft] = useState<ConditionsDraft>({});
  const [video, setVideo] = useState('');
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchBosses(controller.signal)
      .then((list) => setBosses({ status: 'loaded', bosses: list.bosses }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setBosses({ status: 'failed', error });
      });
    return () => controller.abort();
  }, []);

  const conditions = completeConditions(draft);
  const videoUrl = readVideoUrl(video);
  const videoWrong = videoUrl === undefined;
  const ready = !sending && conditions !== null && !videoWrong;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || conditions === null) return;
    setSending(true);
    setFailure(null);
    try {
      const made = await createTactic(conditions);
      const state: NewTacticState = videoUrl ? { videoUrl } : {};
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
      setFailure([errorMessage(error, '택틱을 만들지 못했습니다.')]);
    }
  }

  if (bosses.status === 'loading') return <p role="status">보스 목록을 불러오는 중입니다.</p>;
  if (bosses.status === 'failed') {
    return (
      <p role="alert" className="error">
        {errorMessage(bosses.error, '보스 목록을 불러오지 못했습니다.')}
      </p>
    );
  }

  return (
    <form className="form new-form" onSubmit={onSubmit} noValidate>
      <p className="hint new-lead">보스 조건은 나중에 편집기에서도 바꿀 수 있습니다.</p>
      <BossConditionsFields bosses={bosses.bosses} draft={draft} onChange={setDraft} />
      <div className="field">
        <label htmlFor={videoId}>
          참고 영상 <span className="optional">(선택)</span>
        </label>
        <input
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
            ? 'http나 https로 시작하는 링크를 적어 주세요.'
            : 'YouTube 링크만 받습니다. 나중에 택틱 정보에서 고칠 수 있습니다.'}
        </p>
      </div>
      <p id={hintId} className="hint">
        콘텐츠, 보스, 지형, 난이도{draft.content === 'grand_assault' ? ', 타입' : ''}을 고르면 만들
        수 있습니다.
      </p>
      <p>
        <SubmitButton ready={ready} describedBy={hintId}>
          만들기
        </SubmitButton>
      </p>
      {sending && (
        <p role="status" className="hint">
          만드는 중입니다.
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
