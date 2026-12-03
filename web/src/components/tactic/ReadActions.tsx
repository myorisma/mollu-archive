import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAccount } from '../../account';
import { forkTactic, setBookmark, setLike, type TacticResponse, type Visibility } from '../../api';
import {
  bookmarkReverted,
  failureOf,
  HIDDEN_FORK,
  type LOGIN_FOR,
  likeAnswered,
  likeReverted,
  pressBookmark,
  pressLike,
  type Reactions,
} from '../../tactic/reactions';
import { maskStyle, useIcons } from '../GameIcons';
import { BookmarkIcon, HeartIcon, ShareIcon } from '../icons';
import { PopupButton } from '../PopupButton';
import { ShareDialog } from '../ShareDialog';
import { usePicture } from '../StudentFace';
import { LoginDialog } from './LoginDialog';

/** The popup window's address (plan step 11, section 7.1). */
export const popupPath = (publicId: string) => `/tactics/${encodeURIComponent(publicId)}/popup`;

/** The popup's features: a narrow window, as the editor's preview (plan step 8, 4.12-9). */
export const POPUP_WINDOW = 'popup,width=520,height=800';

/**
 * The author's "편집" (direction.md 5.2 "White secondary button", 5.10): a link to the editor drawn
 * as the game's white secondary button, small (44px), bright in both themes. The game's pattern
 * lies over its right part (`GET /icons` button.subPattern); without it one deeper CSS facet does.
 */
export function EditLink({ publicId }: { publicId: string }) {
  const pattern = usePicture(useIcons()?.button?.subPattern);
  return (
    <a
      className={pattern ? 'ig-sub is-small has-art' : 'ig-sub is-small'}
      style={pattern ? maskStyle(pattern) : undefined}
      href={`/tactics/${encodeURIComponent(publicId)}/edit`}
    >
      편집
    </a>
  );
}

type Press = keyof typeof LOGIN_FOR;

/**
 * The read screen's button row (direction.md 5.10 "읽기 화면 버튼 줄"; plan step 11, section 6):
 * "복제해서 쓰기", the bookmark, the like with its count and the popup window, and for the author a
 * second line with "공유" and "편집". The like and the bookmark change at the press and go back
 * when it fails. A visitor's press, and a press after the session ended, open the login window.
 */
export function ReadActions({
  read,
  visibility,
  onVisibilityChanged,
}: {
  read: TacticResponse;
  visibility: Visibility;
  onVisibilityChanged: (visibility: Visibility) => void;
}) {
  const { account, setSessionEnded } = useAccount();
  const navigate = useNavigate();
  const ids = useId();
  const { publicId } = read;
  const [reactions, setReactions] = useState<Reactions>({
    liked: read.liked,
    likeCount: read.likeCount,
    bookmarked: read.bookmarked,
  });
  // A press that waits for its answer: another press of the same button is let go (5.10).
  const waiting = useRef({ like: false, bookmark: false });
  const [forking, setForking] = useState(false);
  /** The server said the tactic is hidden now, after the screen opened (403 `tacticHidden`). */
  const [hiddenSince, setHiddenSince] = useState(false);
  const [failure, setFailure] = useState<{ text: string; hidden?: true } | null>(null);
  const [login, setLogin] = useState<{ press: Press; ended: boolean } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const popup = useRef<Window | null>(null);
  // The buttons that open a window, which take the focus back when it closes.
  const forkButton = useRef<HTMLButtonElement>(null);
  const bookmarkButton = useRef<HTMLButtonElement>(null);
  const likeButton = useRef<HTMLButtonElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const pressButtons = { fork: forkButton, bookmark: bookmarkButton, like: likeButton };

  // The screen knows a hidden tactic from the read (direction.md 5.10): its fork is off for its
  // author and for an admin alike.
  const forkHidden = read.hidden || hiddenSince;
  const forkOff = forkHidden || forking;
  const noteShown = forkHidden && !failure?.hidden;
  const noteId = `${ids}-note`;
  const failureId = `${ids}-failure`;

  /** The login window, or false when the viewer may be a member (the server then answers). */
  function asksLogin(press: Press): boolean {
    if (account.status !== 'visitor') return false;
    setLogin({ press, ended: account.sessionEnded === true });
    return true;
  }

  function failed(error: unknown, press: Press) {
    const what = failureOf(error, press);
    if (what.kind === 'login') {
      // A member a moment ago: the session ended. Anyone else was not logged in to begin with.
      setLogin({ press, ended: account.status === 'member' });
      setSessionEnded();
      return;
    }
    if (what.hidden) setHiddenSince(true);
    setFailure({ text: what.text, hidden: what.hidden });
  }

  async function fork() {
    setFailure(null);
    if (forkOff || asksLogin('fork')) return;
    setForking(true);
    try {
      const made = await forkTactic(publicId);
      // The new tactic's editor, as after "만들기" (plan 6.1).
      navigate(`/tactics/${encodeURIComponent(made.publicId)}/edit`);
    } catch (error: unknown) {
      setForking(false);
      failed(error, 'fork');
    }
  }

  async function like() {
    setFailure(null);
    if (waiting.current.like || asksLogin('like')) return;
    waiting.current.like = true;
    const before = reactions;
    setReactions(pressLike);
    try {
      const answer = await setLike(publicId, !before.liked);
      setReactions((now) => likeAnswered(now, answer));
    } catch (error: unknown) {
      setReactions((now) => likeReverted(now, before));
      failed(error, 'like');
    } finally {
      waiting.current.like = false;
    }
  }

  async function bookmark() {
    setFailure(null);
    if (waiting.current.bookmark || asksLogin('bookmark')) return;
    waiting.current.bookmark = true;
    const before = reactions;
    setReactions(pressBookmark);
    try {
      const answer = await setBookmark(publicId, !before.bookmarked);
      setReactions((now) => ({ ...now, bookmarked: answer.bookmarked }));
    } catch (error: unknown) {
      setReactions((now) => bookmarkReverted(now, before));
      failed(error, 'bookmark');
    } finally {
      waiting.current.bookmark = false;
    }
  }

  function openPopup() {
    setFailure(null);
    // Opening the same name again would load the window anew: one still open comes to the front.
    if (popup.current && !popup.current.closed) {
      popup.current.focus();
      return;
    }
    const opened = window.open(popupPath(publicId), `tactic-${publicId}`, POPUP_WINDOW);
    popup.current = opened;
    opened?.focus();
    setPopupBlocked(!opened);
  }

  const { liked, likeCount, bookmarked } = reactions;

  return (
    <div className="read-actions">
      <div className="read-actions-row">
        <button
          type="button"
          ref={forkButton}
          className="primary-button"
          aria-disabled={forkOff || undefined}
          aria-describedby={forkHidden ? (noteShown ? noteId : failureId) : undefined}
          onClick={fork}
        >
          복제해서 쓰기
        </button>
        <button
          ref={bookmarkButton}
          type="button"
          className="react-button"
          aria-pressed={bookmarked}
          onClick={bookmark}
        >
          <BookmarkIcon on={bookmarked} />
          북마크
        </button>
        <button
          type="button"
          ref={likeButton}
          className="react-button"
          aria-pressed={liked}
          // "128 개", spaced: the name must hold the visible "좋아요 128" word for word (axe's
          // label-in-name, WCAG 2.5.3), and "128개" would be another word. It sounds the same.
          aria-label={`좋아요, ${likeCount} 개`}
          onClick={like}
        >
          <HeartIcon on={liked} />
          좋아요 <span className="react-count">{likeCount}</span>
        </button>
        <PopupButton word="팝업 창으로 보기" onClick={openPopup} />
      </div>
      {read.mine && (
        <div className="read-actions-own">
          <span className="read-actions-label">내가 쓴 택틱</span>
          <button
            type="button"
            ref={shareButton}
            className="tool-button"
            aria-haspopup="dialog"
            onClick={() => {
              setFailure(null);
              setSharing(true);
            }}
          >
            <ShareIcon />
            공유
          </button>
          <EditLink publicId={publicId} />
        </div>
      )}
      {failure && (
        <p role="alert" id={failureId} className="read-actions-failure">
          {failure.text}
        </p>
      )}
      {noteShown && (
        <p id={noteId} className="read-actions-note">
          {HIDDEN_FORK}
        </p>
      )}
      {popupBlocked && (
        <p role="alert" className="read-popup-blocked">
          브라우저가 팝업 창을 막았습니다.{' '}
          <a className="standalone-link" href={popupPath(publicId)} target="_blank" rel="noopener">
            새 탭에서 팝업 창 열기
          </a>
        </p>
      )}
      {login && (
        <LoginDialog
          press={login.press}
          ended={login.ended}
          onClose={() => setLogin(null)}
          returnFocus={pressButtons[login.press]}
        />
      )}
      {sharing && (
        <ShareDialog
          publicId={publicId}
          visibility={visibility}
          content={read.tactic}
          onChanged={onVisibilityChanged}
          onSessionEnded={setSessionEnded}
          onClose={() => setSharing(false)}
          returnFocus={shareButton}
        />
      )}
    </div>
  );
}
