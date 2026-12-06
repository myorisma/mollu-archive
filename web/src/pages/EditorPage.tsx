import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import {
  ApiError,
  fetchBosses,
  fetchBossGimmicks,
  fetchCommonGimmicks,
  fetchSeasons,
  fetchStudents,
  fetchTacticForEdit,
} from '../api';
import { Editor, type EditorData, type EditorGone } from '../components/editor/Editor';
import { VisitorGuide } from '../components/Guards';
import { errorMessage } from '../errorMessages';
import type { MyTacticsState } from './MyTacticsPage';
import type { NewTacticState } from './NewTacticPage';

const SITE = '몰루 아카이브';

type State =
  | { status: 'loading' }
  | { status: 'loaded'; data: EditorData }
  | { status: 'gone'; why: EditorGone }
  | { status: 'failed'; error: unknown };

/**
 * `/tactics/{publicId}/edit` (plan step 8, sections 4.1 and 4.8): the author's editor. A visitor
 * sees the way to the login, as on my info. The tactic, the students, the bosses, the seasons and
 * the two gimmick lists come in one go; the editor opens when all are there.
 */
export function EditorPage({ publicId }: { publicId: string }) {
  const { account } = useAccount();
  if (account.status === 'member') return <MemberEditor publicId={publicId} />;
  return (
    <>
      <title>{`택틱 편집 · ${SITE}`}</title>
      <h1>택틱 편집</h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '로그인 상태를 확인하지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && <VisitorGuide account={account} />}
    </>
  );
}

async function loadEditor(publicId: string, signal: AbortSignal): Promise<EditorData> {
  const tacticRequest = fetchTacticForEdit(publicId, signal);
  const [tactic, students, bosses, seasons, common] = await Promise.all([
    tacticRequest,
    fetchStudents(signal),
    fetchBosses(signal),
    fetchSeasons({}, signal),
    fetchCommonGimmicks(signal),
  ]);
  const bossGimmicks = await fetchBossGimmicks(tactic.tactic.bossKey, signal);
  return {
    tactic,
    students: students.students,
    bosses: bosses.bosses,
    seasons: seasons.seasons,
    commonGimmicks: common.gimmicks,
    bossGimmicks: bossGimmicks.gimmicks,
  };
}

function MemberEditor({ publicId }: { publicId: string }) {
  const { setSessionEnded } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  // The new tactic screen hands the video over in the router state (plan 4.2). Keep it once and
  // clear the state when the editor is open, or a reload or going back would put it in again.
  const [videoUrl] = useState(() => (location.state as NewTacticState | null)?.videoUrl);
  const [state, setState] = useState<State>({ status: 'loading' });
  const loaded = state.status === 'loaded';
  const hasHandOver = location.state != null;

  useEffect(() => {
    if (loaded && hasHandOver)
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [loaded, hasHandOver, navigate, location.pathname, location.search]);

  useEffect(() => {
    const controller = new AbortController();
    loadEditor(publicId, controller.signal)
      .then((data) => setState({ status: 'loaded', data }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.code === 'unauthenticated') setSessionEnded();
        else if (error instanceof ApiError && error.code === 'notAuthor')
          setState({ status: 'gone', why: 'notAuthor' });
        else if (error instanceof ApiError && error.status === 404)
          setState({ status: 'gone', why: 'notFound' });
        else setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [publicId, setSessionEnded]);

  switch (state.status) {
    case 'loading':
      return (
        <>
          <title>{`택틱을 불러오는 중 · ${SITE}`}</title>
          <p role="status">불러오는 중입니다.</p>
        </>
      );
    case 'failed':
      return (
        <>
          <title>{`택틱을 불러오지 못했습니다 · ${SITE}`}</title>
          <h1>택틱을 불러오지 못했습니다</h1>
          <p role="alert" className="error">
            {errorMessage(state.error)}
          </p>
        </>
      );
    case 'gone':
      // Deleted: on to my tactics, which says so. In place of the editor's history entry, so back
      // does not open the editor of a tactic that is gone. The move is made here, after the editor
      // and its leave guard have gone, so edits not saved do not ask to stay (plan 4.7).
      if (state.why === 'deleted') {
        const handOver: MyTacticsState = { deleted: true };
        return <Navigate to="/me/tactics" replace state={handOver} />;
      }
      return <Gone publicId={publicId} why={state.why} />;
    case 'loaded':
      return (
        <Editor
          data={state.data}
          videoUrl={videoUrl}
          onGone={(why) => setState({ status: 'gone', why })}
        />
      );
  }
}

/** The screens after the editor: not the author's (403 `notAuthor`), or not there. */
function Gone({ publicId, why }: { publicId: string; why: Exclude<EditorGone, 'deleted'> }) {
  if (why === 'notAuthor') {
    return (
      <>
        <title>{`수정할 수 없는 택틱 · ${SITE}`}</title>
        <h1>이 택틱을 수정할 수 없습니다</h1>
        <p>작성자만 수정할 수 있습니다.</p>
        <p>
          <a className="standalone-link" href={`/tactics/${encodeURIComponent(publicId)}`}>
            택틱 페이지로 가기
          </a>
        </p>
      </>
    );
  }
  return (
    <>
      <title>{`없는 택틱 · ${SITE}`}</title>
      <h1>없는 택틱입니다</h1>
      <p>주소를 다시 확인해 주세요.</p>
      <p>
        <a className="standalone-link" href="/">
          홈으로 가기
        </a>
      </p>
    </>
  );
}
