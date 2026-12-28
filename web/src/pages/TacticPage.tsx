import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { ApiError, fetchTactic, type TacticResponse, type Visibility } from '../api';
import { BackLink } from '../components/BackLink';
import { SuspensionNotice } from '../components/SuspensionNotice';
import { ReadPicturesContext } from '../components/tactic/CardPicture';
import { PictureRemovalNotice } from '../components/tactic/PictureRemovalNotice';
import { LikeMark, useReadActions } from '../components/tactic/ReadActions';
import { TacticDelete } from '../components/tactic/TacticDelete';
import { shownTitle, TacticHead } from '../components/tactic/TacticHead';
import { type PressedCards, pressCard, TacticView } from '../components/tactic/TacticView';
import { errorMessage } from '../errorMessages';
import { listEntry } from '../tactic/listFilter';
import { TacticNames } from '../tactic/names';
import { useArrivalFocusOnData } from '../useArrivalFocus';

const SITE = '몰루 아카이브';

type State =
  | { status: 'loading' }
  | { status: 'loaded'; tactic: TacticResponse }
  | { status: 'notFound' }
  | { status: 'failed'; error: unknown; retrying: boolean };

/**
 * `/tactics/{publicId}`, one tactic to read (spec 4.1; direction.md 5.7; plan step 7, section 4.1).
 * It loads the tactic itself, as the home screen does. The chosen party and the pressed cards are
 * state of this screen only: the address stays as it is (plan step 7, decision 10), and a reload
 * starts at the first party with no card pressed.
 *
 * The popup window (plan step 11, section 7.1) loads and draws the same, as [popup]: without the
 * button row and the original's line, since it only shows the tactic.
 */
export function TacticPage({ publicId, popup = false }: { publicId: string; popup?: boolean }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  // After a reload by the button, the focus goes to the new heading, not to the body that the
  // button leaves when it goes.
  const focusHeading = useRef(false);
  // Reached by a link inside the app (a list card), the focus goes to the h1 once it is drawn.
  useArrivalFocusOnData(heading, !popup && state.status !== 'loading');
  // ...and starts at the top, as a page load would, not at the list's scroll place.
  const pushed = useNavigationType() === 'PUSH';
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useEffect(() => {
    if (pushed && !popup) window.scrollTo(0, 0);
  }, []);

  // [attempt] is in the list to load again: "다시 불러오기" counts it up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    fetchTactic(publicId, controller.signal)
      .then((tactic) => setState({ status: 'loaded', tactic }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) setState({ status: 'notFound' });
        else setState({ status: 'failed', error, retrying: false });
      });
    return () => controller.abort();
  }, [publicId, attempt]);

  useEffect(() => {
    if (state.status === 'loading' || (state.status === 'failed' && state.retrying)) return;
    if (!focusHeading.current) return;
    focusHeading.current = false;
    heading.current?.focus();
  }, [state]);

  function retry() {
    if (state.status !== 'failed' || state.retrying) return;
    focusHeading.current = true;
    setState({ ...state, retrying: true });
    setAttempt((count) => count + 1);
  }

  if (state.status === 'notFound') {
    // A tactic that is not there and one the viewer may not read look the same (spec 3.3), and
    // stay at their address with a short line, not sent home (spec 7, 2026-12-04). It keeps its one
    // link to the list and has no 「‹ 택틱 목록」.
    return (
      <>
        <title>{`없거나 볼 수 없는 택틱 · ${SITE}`}</title>
        <h1 ref={heading} tabIndex={-1}>
          없거나 볼 수 없는 택틱입니다
        </h1>
        <p>
          <a className="standalone-link" href="/tactics">
            택틱 목록으로 가기
          </a>
        </p>
      </>
    );
  }

  // 「‹ 택틱 목록」 stays the same element from loading to loaded, so a focus on it is kept.
  return (
    <div className="read">
      {!popup && <ListLink />}
      {state.status === 'loading' ? (
        <>
          <title>{`택틱을 불러오는 중 · ${SITE}`}</title>
          <p role="status">불러오는 중입니다.</p>
        </>
      ) : state.status === 'failed' ? (
        <>
          <title>{`택틱을 불러오지 못했습니다 · ${SITE}`}</title>
          <h1 ref={heading} tabIndex={-1}>
            택틱을 불러오지 못했습니다
          </h1>
          <p role="alert" className="error">
            {errorMessage(state.error)}
          </p>
          <p className="read-retry">
            <button
              type="button"
              className="text-action"
              aria-disabled={state.retrying || undefined}
              onClick={retry}
            >
              다시 불러오기
            </button>
            {state.retrying && (
              <span role="status" className="hint">
                다시 불러오는 중입니다.
              </span>
            )}
          </p>
        </>
      ) : (
        <TacticRead tactic={state.tactic} heading={heading} popup={popup} />
      )}
    </div>
  );
}

/**
 * The loaded tactic: the notices, the head (direction.md 5.10c) with the button row, the parties
 * and cards, the clear time, and for the author "택틱 삭제" at the very end (29.7). The popup has
 * neither the row, the original's line, 편집 nor the delete, and its like is a text mark
 * (direction.md 5.10 "팝업 창", 5.10c "Popup").
 */
function TacticRead({
  tactic: read,
  heading,
  popup,
}: {
  tactic: TacticResponse;
  heading: React.RefObject<HTMLHeadingElement | null>;
  popup: boolean;
}) {
  const { tactic } = read;
  const names = useMemo(() => new TacticNames(read.students, read.gimmicks, read.exTags), [read]);
  const [party, setParty] = useState(0);
  const [pressed, setPressed] = useState<PressedCards>(() => new Map());
  // The share window may change it (plan step 11, section 3.4).
  const [visibility, setVisibility] = useState<Visibility>(read.visibility);
  // Only a private tactic may have an empty title (TacticValidator), and only its author sees it.
  const title = shownTitle(tactic.title);
  const removed = useMemo(
    () => new Set((read.pictureRemovals ?? []).flatMap((each) => each.pictureIds)),
    [read.pictureRemovals],
  );

  // Inside TacticPage's one box, so the wide frame can lay the screen out in two panes (33.2).
  return (
    <>
      <title>{`${title} · ${SITE}`}</title>
      {!popup && <SuspensionNotice />}
      {read.hidden && (
        <p role="note" className="read-notice">
          관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.
          {/* The admin's reason, verbatim, on its own line (direction.md 59.3). */}
          {read.hiddenReason && (
            <span className="read-notice-reason">숨긴 이유: {read.hiddenReason}</span>
          )}
        </p>
      )}
      <PictureRemovalNotice removals={read.pictureRemovals} />
      {read.mine && visibility === 'private' && (
        <p role="note" className="read-notice">
          비공개 택틱입니다. 나만 볼 수 있습니다.
        </p>
      )}
      {popup ? (
        <TacticHead
          tactic={tactic}
          boss={read.boss}
          authorName={read.author.displayName}
          season={read.season}
          updatedAt={read.updatedAt}
          heading={heading}
          like={<LikeMark liked={read.liked} count={read.likeCount} />}
        />
      ) : (
        <ReadHead
          read={read}
          heading={heading}
          visibility={visibility}
          onVisibilityChanged={setVisibility}
        />
      )}
      <ReadPicturesContext
        value={{ pictures: read.pictures, opens: popup ? 'window' : 'dialog', removed }}
      >
        <TacticView
          document={tactic.document}
          names={names}
          party={party}
          onPartyChange={setParty}
          pressed={pressed}
          onPress={(index, stepId) => setPressed((now) => pressCard(now, index, stepId))}
          score={tactic.score}
          clearTime={tactic.clearTime}
        />
      </ReadPicturesContext>
      {!popup && read.mine && <TacticDelete publicId={read.publicId} title={tactic.title} />}
    </>
  );
}

/**
 * "‹ 택틱 목록" (direction.md 5.10c "Back link"): first in the column, opened from the list with that
 * entry's conditions and scroll place. Not in the popup, and not on the not-found page, which has
 * its own one link.
 */
function ListLink() {
  return (
    <BackLink path="/tactics" entry={listEntry(useLocation().state)}>
      택틱 목록
    </BackLink>
  );
}

/** The read screen's head with its like button and its button row (direction.md 5.10c). */
function ReadHead({
  read,
  heading,
  visibility,
  onVisibilityChanged,
}: {
  read: TacticResponse;
  heading: React.RefObject<HTMLHeadingElement | null>;
  visibility: Visibility;
  onVisibilityChanged: (visibility: Visibility) => void;
}) {
  const { like, row } = useReadActions({ read, visibility, onVisibilityChanged });
  return (
    <TacticHead
      tactic={read.tactic}
      boss={read.boss}
      authorName={read.author.displayName}
      season={read.season}
      updatedAt={read.updatedAt}
      heading={heading}
      forkedFrom={read.forkedFrom}
      like={like}
      actions={row}
    />
  );
}
