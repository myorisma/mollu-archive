import { type ReactNode, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount, viewerOf } from '../../account';
import { forkTactic, setLike, type TacticResponse, type Visibility } from '../../api';
import { INQUIRY_PATH, type InquiryArrival } from '../../inquiry';
import {
  failureOf,
  HIDDEN_FORK,
  type LOGIN_FOR,
  likeAnswered,
  likeReverted,
  loginText,
  pressLike,
  type Reactions,
} from '../../tactic/reactions';
import { useGameButton } from '../GameButton';
import { LikeHeart } from '../GameIcons';
import { ExternalIcon, FlagIcon, ForkIcon, HeartIcon, PencilIcon, ShareIcon } from '../icons';
import { useLoginPopup } from '../LoginPopup';
import { PopupButton, usePopupWindow } from '../PopupButton';
import { ShareDialog } from '../ShareDialog';
import { AdminTacticTools } from './AdminTacticTools';

/** The popup window's address (plan step 11, section 7.1). */
export const popupPath = (publicId: string) => `/tactics/${encodeURIComponent(publicId)}/popup`;

/** The popup's features: a narrow window, as the editor's preview (plan step 8, 4.12-9). */
export const POPUP_WINDOW = 'popup,width=520,height=800';

/**
 * The author's "편집" (strip "s1", user decision 2026-12-07): a link to the editor, the first quiet
 * utility of the row under the description, with a pencil.
 */
function EditLink({ publicId }: { publicId: string }) {
  return (
    <a className="tool-button" href={`/tactics/${encodeURIComponent(publicId)}/edit`}>
      <PencilIcon />
      편집
    </a>
  );
}

type Press = keyof typeof LOGIN_FOR;

/**
 * The read screen's reactions (direction.md 5.10c, user decision "a2l1", 2026-12-06; the behaviour
 * of 5.10; head C of the editor batch, 29.7; strip "s1", 2026-12-07): [like], the like button for
 * the head's strip, and [row], the button row under the description. The row holds tools
 * only: the author's "편집" and "공유 설정", then "복제해서 쓰기" with its copy picture, then
 * "팝업 창으로 보기", and last "신고" for anyone but the author (59.1), which opens 제안/문의 with
 * 콘텐츠 신고 and this screen's address (66.5). An admin who did not write it gets the admin row
 * under it (66.6). The failure line, the popup-blocked line and the hidden note stay under the
 * row.
 *
 * The like changes at the press and goes back when it fails; it also keeps the tactic in the
 * member's liked list (5.9; bookmarks were merged into likes on 2026-12-05). A visitor's press, and
 * a press after the session ended, open the login popup with a line of what logging in gives
 * (direction.md 5.10, 5.10a).
 */
export function useReadActions({
  read,
  visibility,
  onVisibilityChanged,
}: {
  read: TacticResponse;
  visibility: Visibility;
  onVisibilityChanged: (visibility: Visibility) => void;
}): { like: ReactNode; row: ReactNode } {
  const { account, setSessionEnded } = useAccount();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const ids = useId();
  const { publicId } = read;
  const [reactions, setReactions] = useState<Reactions>({
    liked: read.liked,
    likeCount: read.likeCount,
  });
  // A press that waits for its answer: another press of the same button is let go (5.10).
  const waiting = useRef({ like: false });
  const [forking, setForking] = useState(false);
  /** The server said the tactic is hidden now, after the screen opened (403 `tacticHidden`). */
  const [hiddenSince, setHiddenSince] = useState(false);
  const [failure, setFailure] = useState<{ text: string; hidden?: true } | null>(null);
  const openLogin = useLoginPopup();
  const [sharing, setSharing] = useState(false);
  const { open: openWindow, blocked: popupBlocked } = usePopupWindow();
  // The buttons that open a window, which take the focus back when it closes.
  const forkButton = useRef<HTMLButtonElement>(null);
  const likeButton = useRef<HTMLButtonElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const reportButton = useRef<HTMLButtonElement>(null);
  // 공유 설정 and 복제해서 쓰기 are the compact white ig-sub, 신고 the quiet text action (direction.md
  // 51.2c, 5.10c "Row plates").
  const sub = useGameButton('sub', { className: 'is-compact' });
  const pressButtons = { fork: forkButton, like: likeButton, report: reportButton };
  const [adminHidden, setAdminHidden] = useState(read.hidden);

  // The screen knows a hidden tactic from the read (direction.md 5.10): its fork is off for its
  // author and for an admin alike.
  const forkHidden = read.hidden || hiddenSince;
  const forkOff = forkHidden || forking;
  const noteShown = forkHidden && !failure?.hidden;
  const noteId = `${ids}-note`;
  const failureId = `${ids}-failure`;

  function login(press: Press, ended: boolean) {
    openLogin({ hint: loginText(press, ended), returnFocus: pressButtons[press] });
  }

  /** The login popup, or false when the viewer may be a member (the server then answers). */
  function asksLogin(press: Press): boolean {
    if (account.status !== 'visitor') return false;
    login(press, account.sessionEnded === true);
    return true;
  }

  function failed(error: unknown, press: 'like' | 'fork') {
    const what = failureOf(error, press);
    if (what.kind === 'login') {
      // A member a moment ago: the session ended. Anyone else was not logged in to begin with.
      login(press, account.status === 'member');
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

  /** 신고 (66.5): the form, with this screen's address to report and this page as 보낸 곳. */
  function report() {
    setFailure(null);
    if (asksLogin('report')) return;
    const state: InquiryArrival = {
      from: `${pathname}${search}`,
      report: `${window.location.origin}${pathname}`,
    };
    navigate(INQUIRY_PATH, { state });
  }

  function openPopup() {
    setFailure(null);
    openWindow(popupPath(publicId), `tactic-${publicId}`, POPUP_WINDOW);
  }

  const { liked, likeCount } = reactions;

  const likeControl = (
    <button
      type="button"
      ref={likeButton}
      className="react-button read-like"
      aria-pressed={liked}
      // "128 개", spaced: the name must hold the visible "128" word for word (axe's label-in-name,
      // WCAG 2.5.3), and "128개" would be another word. It sounds the same.
      aria-label={`좋아요, ${likeCount} 개`}
      onClick={like}
    >
      {/* On, the game's heart (drawn filled without it); off, the drawn outline (5.10). */}
      {liked ? <LikeHeart /> : <HeartIcon on={false} />}
      <span className="react-count num">{likeCount}</span>
    </button>
  );

  const row = (
    <div className="read-actions">
      <div className="read-actions-row read-utilities">
        {read.mine && <EditLink publicId={publicId} />}
        {read.mine && (
          <button
            type="button"
            ref={shareButton}
            className={sub.className}
            style={sub.style}
            aria-haspopup="dialog"
            onClick={() => {
              setFailure(null);
              setSharing(true);
            }}
          >
            <ShareIcon />
            공유 설정
          </button>
        )}
        <button
          type="button"
          ref={forkButton}
          className={sub.className}
          style={sub.style}
          aria-disabled={forkOff || undefined}
          aria-describedby={forkHidden ? (noteShown ? noteId : failureId) : undefined}
          onClick={fork}
        >
          <ForkIcon />
          복제해서 쓰기
        </button>
        <PopupButton word="팝업 창으로 보기" onClick={openPopup} />
        {!read.mine && (
          <button type="button" ref={reportButton} className="text-action" onClick={report}>
            <FlagIcon />
            신고
          </button>
        )}
      </div>
      {viewerOf(account) === 'admin' && !read.mine && (
        <AdminTacticTools
          publicId={publicId}
          authorId={read.author.id ?? undefined}
          authorName={read.author.displayName}
          authorAdmin={read.author.admin === true}
          hidden={adminHidden}
          onHiddenChanged={setAdminHidden}
        />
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
            <ExternalIcon />새 탭에서 팝업 창 열기
          </a>
        </p>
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

  return { like: likeControl, row };
}

/**
 * The like as the popup window shows it (direction.md 5.10c "Popup"): the board card's text mark,
 * the heart and the count, not a button, since the popup only shows.
 */
export function LikeMark({ liked, count }: { liked: boolean; count: number }) {
  return (
    <span className={liked ? 'mine-likes read-like-mark is-liked' : 'mine-likes read-like-mark'}>
      <LikeHeart drawnToo />
      {/* Read as "좋아요 128"; the picture says nothing. */}
      <span className="visually-hidden">좋아요</span> <span className="react-count">{count}</span>
      {liked && <span className="visually-hidden">, 내가 누름</span>}
    </span>
  );
}
