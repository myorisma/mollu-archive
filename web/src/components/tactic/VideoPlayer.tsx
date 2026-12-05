import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { playerUrl, type YouTubeVideo } from '../../tactic/youtube';
import { PlayIcon } from '../icons';

/**
 * The reference video of the read screen head (direction.md 5.10c "Reference video"): its state,
 * shared by the strip's "▶ 참고 영상" and the player under the band. Nothing of YouTube is made
 * before the press (spec 11.1, 13). The press moves the focus into the player; the close moves it
 * back to the button without scrolling, so a close from the mini player leaves the page where it is.
 */
export function useVideo() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const playerId = useId();
  // Set by a press, so the first render does not take the focus.
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (open) frame.current?.focus();
    else button.current?.focus({ preventScroll: true });
  }, [open]);

  return {
    open,
    button,
    frame,
    playerId,
    toggle: () => {
      moved.current = true;
      setOpen((now) => !now);
    },
    close: () => {
      moved.current = true;
      setOpen(false);
    },
  };
}

export type Video = ReturnType<typeof useVideo>;

/**
 * "▶ 참고 영상" on the strip: a toggle for the player, drawn only for a YouTube address. Any other
 * stored address is the link "참고 영상 ↗" in a new tab, with no player (spec 14 item 78).
 */
export function VideoControl({
  url,
  youTube,
  video,
}: {
  url: string;
  youTube: YouTubeVideo | null;
  video: Video;
}) {
  if (!youTube) {
    return (
      <a className="read-play" href={url} target="_blank" rel="noopener noreferrer nofollow ugc">
        참고 영상 <span aria-hidden="true">↗</span>
        <span className="visually-hidden"> (새 탭에서 열림)</span>
      </a>
    );
  }
  return (
    <button
      ref={video.button}
      type="button"
      className="read-play"
      aria-expanded={video.open}
      aria-controls={video.open ? video.playerId : undefined}
      onClick={video.toggle}
    >
      <PlayIcon />
      참고 영상
    </button>
  );
}

/** Where the mini player goes: beside the content column, or docked at the bottom right. */
type Mini = { mode: 'side'; width: number } | { mode: 'dock' };

/** The side mode's widest box, its narrowest, and the gap it keeps from the column (5.10c). */
const SIDE = { max: 352, min: 240, gap: 32 };

/** The class and the custom property the page gets while the player is docked. */
const DOCKED = 'has-video-dock';
const DOCK_PAD = '--video-dock-pad';
/** The room kept under the dock, past its own height. */
const DOCK_ROOM = 24;

/**
 * Side mode when the viewport is at least 40rem wide and the margin right of the content column
 * leaves at least 240px after a 32px gap; else the dock.
 */
function miniPlace(columnRight: number): Mini {
  const wide =
    typeof window.matchMedia === 'function'
      ? !window.matchMedia('(width < 40rem)').matches
      : window.innerWidth >= 640;
  const width = Math.min(SIDE.max, Math.floor(window.innerWidth - columnRight - SIDE.gap));
  return wide && width >= SIDE.min ? { mode: 'side', width } : { mode: 'dock' };
}

/**
 * The player under the band: 16:9, the band's width, then "YouTube에서 보기 ↗" and "× 영상 닫기".
 * When its place scrolls out of view above, the same box becomes a fixed mini player: the iframe
 * never moves in the DOM, so the video keeps playing, and a placeholder of the box's height keeps
 * the page from jumping. While docked, the page gets room under the dock and the scroll padding
 * that keeps a focused element clear of it (WCAG 2.4.11). There is no Esc: the focus is inside
 * YouTube's frame, so the close button is the only way out.
 */
export function VideoPlayer({
  youTube,
  url,
  video,
}: {
  youTube: YouTubeVideo;
  url: string;
  video: Video;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [mini, setMini] = useState<Mini | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  useMiniPlayer(slot, box, mini, setMini, setHeld);

  const className = mini ? `read-player is-mini is-${mini.mode}` : 'read-player';
  return (
    <div ref={slot} className="read-player-slot" style={held ? { height: held } : undefined}>
      <div
        ref={box}
        id={video.playerId}
        className={className}
        style={mini?.mode === 'side' ? { width: mini.width } : undefined}
      >
        <div className="video-box">
          <iframe
            ref={video.frame}
            className="video-player"
            src={playerUrl(youTube)}
            title="참고 영상"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
        <div className="video-bar">
          <a
            className="standalone-link"
            href={url}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
          >
            YouTube에서 보기 <span aria-hidden="true">↗</span>
            <span className="visually-hidden"> (새 탭에서 열림)</span>
          </a>
          <button type="button" className="tool-button" onClick={video.close}>
            <span aria-hidden="true">×</span> 영상 닫기
          </button>
        </div>
      </div>
    </div>
  );
}

/** Watches the player's place and turns the box into the mini player while it is out of view. */
function useMiniPlayer(
  slot: RefObject<HTMLDivElement | null>,
  box: RefObject<HTMLDivElement | null>,
  mini: Mini | null,
  setMini: (mini: Mini | null) => void,
  setHeld: (height: number | null) => void,
) {
  useEffect(() => {
    const place = slot.current;
    if (!place || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(([entry]) => {
      const above = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0;
      if (above) {
        // Hold the place at the box's height before the box leaves the flow.
        setHeld(box.current?.offsetHeight ?? null);
        setMini(miniPlace(place.getBoundingClientRect().right));
      } else {
        setMini(null);
        setHeld(null);
      }
    });
    observer.observe(place);
    return () => observer.disconnect();
  }, [slot, box, setMini, setHeld]);

  // A window that changes its width may change the place.
  const shown = mini !== null;
  useEffect(() => {
    if (!shown) return;
    const resized = () => {
      const place = slot.current;
      if (place) setMini(miniPlace(place.getBoundingClientRect().right));
    };
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, [shown, slot, setMini]);

  // The dock's room at the page's end and in its scroll padding: its height and 24px.
  const docked = mini?.mode === 'dock';
  useLayoutEffect(() => {
    if (!docked) return;
    const root = document.documentElement;
    const pad = () => {
      const height = box.current?.offsetHeight ?? 0;
      root.style.setProperty(DOCK_PAD, `${height + DOCK_ROOM}px`);
    };
    pad();
    root.classList.add(DOCKED);
    window.addEventListener('resize', pad);
    return () => {
      window.removeEventListener('resize', pad);
      root.classList.remove(DOCKED);
      root.style.removeProperty(DOCK_PAD);
    };
  }, [docked, box]);
}
