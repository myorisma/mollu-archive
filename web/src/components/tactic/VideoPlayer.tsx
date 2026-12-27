import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { playerUrl, type YouTubeVideo } from '../../tactic/youtube';
import { useGameButton } from '../GameButton';
import { ExternalIcon, PlayIcon } from '../icons';

/**
 * The reference video of the read screen head (direction.md 5.10c "Reference video"): its state,
 * shared by the strip's "▶ 참고 영상" and the player under the band. Nothing of YouTube is made
 * before the press (spec 11.1, 13). The press moves the focus into the player; the close moves it
 * back to the button without scrolling, so a close from the mini player leaves the page where it is.
 * The player's place goes with it: when that place is above the view, the content on the screen
 * would move up by its height where the browser has no scroll anchoring (Safari), so the close
 * scrolls back by what the content moved, and by nothing where the browser already held it.
 */
export function useVideo() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const playerId = useId();
  // Set by a press, so the first render does not take the focus.
  const moved = useRef(false);
  // The content after the player's place and where it was on the screen, taken at the close.
  const kept = useRef<Kept | null>(null);

  useLayoutEffect(() => {
    if (open || !kept.current) return;
    const { anchor, top } = kept.current;
    kept.current = null;
    if (!anchor.isConnected) return;
    const shift = anchor.getBoundingClientRect().top - top;
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
  }, [open]);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (open) frame.current?.focus();
    else button.current?.focus({ preventScroll: true });
  }, [open]);

  const close = () => {
    moved.current = true;
    kept.current = keptPlace(slot.current);
    setOpen(false);
  };
  return {
    open,
    button,
    frame,
    slot,
    playerId,
    toggle: () => {
      if (open) {
        close();
        return;
      }
      moved.current = true;
      setOpen(true);
    },
    close,
  };
}

type Kept = { anchor: Element; top: number };

/**
 * Content on the screen and its top, when the player's place is above the view; null when it is
 * not, as then the content on the screen does not move. The content is what lies a third down the
 * window under the place's middle (a place in a grid may reflow its neighbours, so the element
 * right after it can move by less than what is on the screen); where the browser cannot say, the
 * first element after the place.
 */
function keptPlace(slot: HTMLElement | null): Kept | null {
  if (!slot) return null;
  const { bottom, left, right } = slot.getBoundingClientRect();
  if (bottom > 0) return null;
  let anchor: Element | null | undefined =
    typeof document.elementsFromPoint === 'function'
      ? document
          .elementsFromPoint((left + right) / 2, window.innerHeight / 3)
          .find((element) => !element.contains(slot) && !inStuckBox(element))
      : null;
  if (!anchor) {
    let node: Element | null = slot;
    while (node && !node.nextElementSibling) node = node.parentElement;
    anchor = node?.nextElementSibling;
  }
  return anchor ? { anchor, top: anchor.getBoundingClientRect().top } : null;
}

/** Whether the element or one of its ancestors stays put as the page moves (fixed or sticky). */
function inStuckBox(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const { position } = getComputedStyle(node);
    if (position === 'fixed' || position === 'sticky') return true;
  }
  return false;
}

export type Video = ReturnType<typeof useVideo>;

/**
 * "▶ 참고 영상" on the strip: a toggle for the player, drawn only for a YouTube address. Any other
 * stored address is the link "참고 영상" with the external-link icon, in a new tab, with no player
 * (spec 14 item 78).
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
        <ExternalIcon />
        참고 영상 <span className="visually-hidden">(새 탭에서 열림)</span>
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
const SIDE = { max: 370, min: 370, gap: 32 };

/** The class and the custom property the page gets while the player is docked. */
const DOCKED = 'has-video-dock';
const DOCK_PAD = '--video-dock-pad';
/** The room kept under the dock, past its own height. */
const DOCK_ROOM = 24;
/** The gap kept between a focused element and the dock: the room less the dock's 12px offset. */
const DOCK_GAP = 12;

/**
 * Side mode when the viewport is at least 40rem wide and the margin right of the content column
 * leaves at least 370px after a 32px gap; else the dock.
 */
function miniPlace(columnRight: number): Mini {
  const wide =
    typeof window.matchMedia === 'function'
      ? !window.matchMedia('(width < 40rem)').matches
      : window.innerWidth >= 640;
  const width = Math.min(
    SIDE.max,
    Math.floor(document.documentElement.getBoundingClientRect().width - columnRight - SIDE.gap),
  );
  return wide && width >= SIDE.min ? { mode: 'side', width } : { mode: 'dock' };
}

/** The content column's right end: the read screen's whole content, whose cards may reach past
    the head (33.2), or the event page's (90.8), else the player's own place. */
function contentRight(place: Element): number {
  return (place.closest('.read, .events') ?? place).getBoundingClientRect().right;
}

/**
 * The player under the band: 16:9, the band's width, then "YouTube에서 보기" (the external-link icon
 * before it) and "× 영상 닫기".
 * When its place scrolls out of view above, the same box becomes a fixed mini player: the iframe
 * never moves in the DOM, so the video keeps playing, and a placeholder of the box's height keeps
 * the page from jumping. While docked, the page gets room under the dock and the scroll padding
 * that keeps a focused element clear of it (WCAG 2.4.11). There is no Esc: the focus is inside
 * YouTube's frame, so the close button is the only way out. [miniNote], when given, fills the held
 * place while the player is small (the event page, 90.8).
 */
export function VideoPlayer({
  youTube,
  url,
  video,
  miniNote,
}: {
  youTube: YouTubeVideo;
  url: string;
  video: Video;
  miniNote?: string;
}) {
  const slot = video.slot;
  const box = useRef<HTMLDivElement>(null);
  const [mini, setMini] = useState<Mini | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  useMiniPlayer(slot, box, mini, setMini, setHeld);
  const closeLook = useGameButton('sub', { className: 'is-compact' });

  const className = mini ? `read-player is-mini is-${mini.mode}` : 'read-player';
  return (
    <div ref={slot} className="read-player-slot" style={held ? { height: held } : undefined}>
      {mini && miniNote && (
        <p className="video-mini-note">
          <span aria-hidden="true">▶</span> {miniNote}
        </p>
      )}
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
            <ExternalIcon />
            YouTube에서 보기 <span className="visually-hidden">(새 탭에서 열림)</span>
          </a>
          <button type="button" {...closeLook} onClick={video.close}>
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
        setMini(miniPlace(contentRight(place)));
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
      if (place) setMini(miniPlace(contentRight(place)));
    };
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, [shown, slot, setMini]);

  // The dock's room at the page's end and in its scroll padding: its height and 24px. A jump to the
  // end docks the player on the way, or once there; either way the scroll would stop at the old end,
  // with the page's last lines under the dock. So a page at its old end when the dock comes, or when
  // the scroll under way settles, is scrolled by the added room.
  const docked = mini?.mode === 'dock';
  useLayoutEffect(() => {
    if (!docked) return;
    const root = document.documentElement;
    const room = () => (box.current?.offsetHeight ?? 0) + DOCK_ROOM;
    const pad = () => root.style.setProperty(DOCK_PAD, `${room()}px`);
    const page = document.scrollingElement ?? root;
    const oldEnd = page.scrollHeight - window.innerHeight;
    const atOldEnd = () => oldEnd > 0 && window.scrollY >= oldEnd - 1;
    const end = atOldEnd();
    pad();
    root.classList.add(DOCKED);
    if (end) window.scrollBy({ top: room(), behavior: 'instant' });
    const stopWatch = end
      ? () => {}
      : onScrollSettled(() => {
          if (atOldEnd() && window.scrollY < page.scrollHeight - window.innerHeight - 1) {
            window.scrollBy({ top: room(), behavior: 'instant' });
          }
        });
    window.addEventListener('resize', pad);
    // Safari does not keep a focused element out of the scroll padding: where the focus lands
    // under the dock, it is scrolled clear. Checked at once and after the browser's own scroll.
    // An open dialog is above the dock (the top layer), and a fixed box does not move with the
    // page, so a focus in either is never scrolled for.
    const clear = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || box.current?.contains(target)) return;
      if (target.closest('dialog[open]') || inFixedBox(target)) return;
      keepClear(target, box.current);
      requestAnimationFrame(() => {
        if (document.activeElement === target) keepClear(target, box.current);
      });
    };
    document.addEventListener('focusin', clear);
    return () => {
      stopWatch();
      window.removeEventListener('resize', pad);
      document.removeEventListener('focusin', clear);
      root.classList.remove(DOCKED);
      root.style.removeProperty(DOCK_PAD);
    };
  }, [docked, box]);
}

/**
 * How long a scroll goes without a step before it counts as settled, where scrollend is missing;
 * also how soon a step must come for a scroll to count as under way at all.
 */
const SETTLE_MS = 150;

/**
 * Calls back once, when the scroll under way (a smooth one, as of the End key) comes to rest: at
 * its scrollend, or after a pause in its steps. Returns the stop. With no step within SETTLE_MS
 * there was no scroll under way: it stops without a call, so a later, unrelated scroll (a focus
 * move, say) is never taken for it.
 *
 * Each quiet SETTLE_MS is judged in the next frame, not in the timer: a page busy past SETTLE_MS
 * (WebKit, as the dock comes) runs the timer before the scroll steps it holds, with scrollY not yet
 * moved; the frame gets those steps (and the scrollend) first.
 */
function onScrollSettled(settled: () => void): () => void {
  let moved = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', step);
    window.removeEventListener('scrollend', done);
  };
  const done = () => {
    stop();
    settled();
  };
  const wait = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    timer = setTimeout(() => {
      frame = requestAnimationFrame(() => (moved ? done() : stop()));
    }, SETTLE_MS);
  };
  const step = () => {
    moved = true;
    wait();
  };
  window.addEventListener('scroll', step, { passive: true });
  window.addEventListener('scrollend', done);
  wait();
  return stop;
}

/** Whether the element or one of its ancestors is position: fixed. */
function inFixedBox(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (getComputedStyle(node).position === 'fixed') return true;
  }
  return false;
}

/**
 * Scrolls an element that the dock covers up until it ends 12px above the dock, as the scroll
 * padding would; never so far that its top leaves the view. An element that does not meet the
 * dock's box (above it, below the view, or beside it) is left.
 */
function keepClear(element: Element, dock: Element | null) {
  if (!dock) return;
  const rect = element.getBoundingClientRect();
  const { top, left, right } = dock.getBoundingClientRect();
  if (rect.bottom <= top || rect.top >= window.innerHeight) return;
  if (rect.right <= left || rect.left >= right) return;
  const shift = Math.min(rect.bottom - (top - DOCK_GAP), Math.max(rect.top, 0));
  if (shift >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
}
