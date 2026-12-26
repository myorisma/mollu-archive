import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  type Box,
  clampView,
  fitOf,
  homeView,
  isCut,
  isCutUpDown,
  maxScale,
  type Size,
  type View,
  WHOLE,
  zoomAbout,
} from '../../student/zoomView';
import { useGameButton } from '../GameButton';

// The 전신 frame (user 2026-12-22): a fixed frame, the picture fitted, + / − / 처음 크기 buttons,
// Ctrl + wheel and pinch to zoom, drag (and the arrow keys) to move a cut picture. A plain wheel
// scrolls the page. With [onOpen], 「크게 보기」, a press that does not move and Enter open the large
// window (68.22).

const STEP = 1.5;
const WHEEL_NOTCH = 1.25;
/** A press that moves less than this is a press, not a drag. */
const PRESS_SLOP = 6;

export function ZoomFrame({
  src,
  box,
  onError,
  onOpen,
}: {
  src: string;
  /**
   * The student's opaque box in picture pixels: the frame opens fitted to its height, centred on
   * its mass (centerX); the API's `portraitBox`. Without one, the whole picture.
   */
  box?: Box;
  onError: () => void;
  /** Opens the large window, given what takes the focus back; without it nothing opens. */
  onOpen?: (from: HTMLElement) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Size>({ w: 0, h: 0 });
  const [picture, setPicture] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View>(WHOLE);
  const fit = fitOf(frame, picture);
  const home = homeView(frame, picture, box);
  const cut = isCut(view, frame, picture);
  // One finger scrolls the page until the picture can move up and down (68.13).
  const pans = isCutUpDown(view, frame, picture);
  const max = maxScale(frame, picture);
  const opener = useGameButton('sub', { small: true, className: 'sd-zoom-open' });

  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setFrame({ w: entry.contentRect.width, h: entry.contentRect.height }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Opens, and opens again when the frame or the picture changes size, at the home view.
  const homeKey = `${frame.w}|${frame.h}|${picture.w}|${picture.h}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new size goes home
  useEffect(() => setView(home), [homeKey]);

  // By a ratio of the scale at the time it applies, so two steps in one frame both count.
  const zoomBy = (ratio: number, point = { x: 0, y: 0 }) =>
    setView((now) => zoomAbout(now, now.scale * ratio, point, frame, picture));
  const fromCentre = (clientX: number, clientY: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    return rect
      ? { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
      : { x: 0, y: 0 };
  };

  // Ctrl + wheel zooms about the pointer, × 1.25 per wheel notch (100), less for a trackpad's
  // pinch; React's wheel listener is passive, so a native one.
  const latest = useRef({ zoomBy, fromCentre });
  latest.current = { zoomBy, fromCentre };
  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { zoomBy: by, fromCentre: at } = latest.current;
      by(WHEEL_NOTCH ** (-event.deltaY / 100), at(event.clientX, event.clientY));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  // One pointer drags a cut picture; two pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // Where a lone pointer went down, while it has not moved: its click opens the window.
  const press = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    press.current =
      pointers.current.size === 1 && event.button === 0
        ? { x: event.clientX, y: event.clientY }
        : null;
    // Captured, so the release reaches the frame wherever it happens.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= PRESS_SLOP) {
      press.current = null;
    }
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    // A mouse with no button down was released where the frame did not hear it.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      pointers.current.delete(event.pointerId);
      return;
    }
    const now = { x: event.clientX, y: event.clientY };
    if (pointers.current.size === 2) {
      const [a0, b0] = [...pointers.current.values()];
      const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const was = Math.hypot(a0.x - b0.x, a0.y - b0.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        if (was > 0) {
          zoomBy(is / was, fromCentre((now.x + other.x) / 2, (now.y + other.y) / 2));
        }
      }
    } else if (cut) {
      setView((was) =>
        clampView(
          { ...was, x: was.x + now.x - before.x, y: was.y + now.y - before.y },
          frame,
          picture,
        ),
      );
    }
    pointers.current.set(event.pointerId, now);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };
  // A touch the browser took over to scroll the page is no press.
  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    press.current = null;
    onPointerUp(event);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Ctrl + / − / 0 is the browser's own zoom (WCAG 1.4.4).
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // On the frame itself: a tool's Enter is that button's.
    if (event.key === 'Enter' && onOpen && event.target === event.currentTarget) {
      event.preventDefault();
      onOpen(event.currentTarget);
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [40, 0],
      ArrowRight: [-40, 0],
      ArrowUp: [0, 40],
      ArrowDown: [0, -40],
    };
    const move = moves[event.key];
    if (event.key === '+' || event.key === '=') zoomBy(STEP);
    else if (event.key === '-') zoomBy(1 / STEP);
    else if (event.key === '0') setView(home);
    else if (move && cut) {
      setView((was) =>
        clampView({ ...was, x: was.x + move[0], y: was.y + move[1] }, frame, picture),
      );
    } else return;
    event.preventDefault();
  };

  const atHome =
    Math.abs(view.scale - home.scale) < 0.001 &&
    Math.abs(view.x - home.x) < 0.5 &&
    Math.abs(view.y - home.y) < 0.5;
  // At a limit a button stays focusable, marked aria-disabled, so pressing it keeps the focus.
  const atMax = view.scale >= max - 0.001;
  const atWhole = view.scale <= 1.001;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture with its tools, not a form group
    <div
      ref={frameRef}
      className={['sd-zoom', cut && 'is-cut', pans && 'is-pan'].filter(Boolean).join(' ')}
      role="group"
      aria-label={`전신 그림, ${Math.round(view.scale * 100)}%`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the keys zoom and move the picture
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        if (press.current) onOpen?.(event.currentTarget);
        press.current = null;
      }}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        onError={onError}
        onLoad={(event) =>
          setPicture({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })
        }
        style={{
          width: picture.w * fit || undefined,
          height: picture.h * fit || undefined,
          transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) scale(${view.scale})`,
          visibility: fit ? 'visible' : 'hidden',
        }}
      />
      {onOpen && (
        <button
          type="button"
          className={opener.className}
          style={opener.style}
          onClick={(event) => onOpen(event.currentTarget)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
          </svg>
          크게 보기
        </button>
      )}
      <div className="sd-zoom-tools">
        <button
          type="button"
          aria-label="확대"
          aria-disabled={atMax}
          onClick={() => atMax || zoomBy(STEP)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="축소"
          aria-disabled={atWhole}
          onClick={() => atWhole || zoomBy(1 / STEP)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="처음 크기"
          aria-disabled={atHome}
          onClick={() => atHome || setView(home)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
          </svg>
        </button>
      </div>
    </div>
  );
}
