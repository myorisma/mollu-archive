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
  maxScale,
  type Size,
  type View,
  WHOLE,
  zoomAbout,
} from '../../student/zoomView';

// The 전신 frame (user 2026-12-22): a fixed frame, the picture fitted, + / − / 처음 크기 buttons,
// Ctrl + wheel and pinch to zoom, drag (and the arrow keys) to move a cut picture. A plain wheel
// scrolls the page.

const STEP = 1.5;

export function ZoomFrame({
  src,
  box,
  onError,
}: {
  src: string;
  /**
   * The student's opaque box in picture pixels: the frame opens fitted to its height, centred on
   * its mass (centerX).
   * shortcut: the API's `portraitBox` is not there yet (a server PR adds it); the whole picture.
   */
  box?: Box;
  onError: () => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Size>({ w: 0, h: 0 });
  const [picture, setPicture] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View>(WHOLE);
  const fit = fitOf(frame, picture);
  const home = homeView(frame, picture, box);
  const cut = isCut(view, frame, picture);
  const max = maxScale(frame, picture);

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

  const zoom = (scale: number, point = { x: 0, y: 0 }) =>
    setView((now) => zoomAbout(now, scale, point, frame, picture));
  const fromCentre = (clientX: number, clientY: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    return rect
      ? { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
      : { x: 0, y: 0 };
  };

  // Ctrl + wheel zooms about the pointer; React's wheel listener is passive, so a native one.
  const latest = useRef({ view, zoom, fromCentre });
  latest.current = { view, zoom, fromCentre };
  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { view: now, zoom: to, fromCentre: at } = latest.current;
      to(now.scale * (event.deltaY < 0 ? 1.25 : 0.8), at(event.clientX, event.clientY));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  // One pointer drags a cut picture; two pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (cut || pointers.current.size > 1) event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    if (pointers.current.size === 2) {
      const [a0, b0] = [...pointers.current.values()];
      const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const was = Math.hypot(a0.x - b0.x, a0.y - b0.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        if (was > 0) {
          zoom(view.scale * (is / was), fromCentre((now.x + other.x) / 2, (now.y + other.y) / 2));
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
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [40, 0],
      ArrowRight: [-40, 0],
      ArrowUp: [0, 40],
      ArrowDown: [0, -40],
    };
    const move = moves[event.key];
    if (event.key === '+' || event.key === '=') zoom(view.scale * STEP);
    else if (event.key === '-') zoom(view.scale / STEP);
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
  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture with its tools, not a form group
    <div
      ref={frameRef}
      className={cut ? 'sd-zoom is-cut' : 'sd-zoom'}
      role="group"
      aria-label={`전신 그림, ${Math.round(view.scale * 100)}%`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the keys zoom and move the picture
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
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
      <div className="sd-zoom-tools">
        <button
          type="button"
          aria-label="확대"
          disabled={view.scale >= max - 0.001}
          onClick={() => zoom(view.scale * STEP)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="축소"
          disabled={view.scale <= 1.001}
          onClick={() => zoom(view.scale / STEP)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="처음 크기"
          disabled={atHome}
          onClick={() => setView(home)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
          </svg>
        </button>
      </div>
    </div>
  );
}
