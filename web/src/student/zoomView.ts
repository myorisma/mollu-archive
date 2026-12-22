// The 전신 frame's view (user 2026-12-22): one fixed frame, the picture fitted whole and centred;
// zoom up to 3×, but never past one picture pixel per CSS pixel; a cut picture can be dragged.
// Pure: the frame component measures and draws.

export type Size = { w: number; h: number };

/**
 * A box in picture pixels: the opaque part of a picture (the student without the margin), and the
 * horizontal centre of its opaque mass, [centerX], when known (the API's `portraitBox`).
 */
export type Box = { x: number; y: number; w: number; h: number; centerX?: number };

/** [scale] over the whole fit; [x], [y] the picture centre's offset from the frame centre, in px. */
export type View = { scale: number; x: number; y: number };

export const WHOLE: View = { scale: 1, x: 0, y: 0 };

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** CSS px per picture px when the whole picture fits the frame; 0 before either is measured. */
export function fitOf(frame: Size, picture: Size): number {
  if (!frame.w || !frame.h || !picture.w || !picture.h) return 0;
  return Math.min(frame.w / picture.w, frame.h / picture.h);
}

/** The largest scale: 3×, and never more than one picture pixel per CSS pixel (at least 1). */
export function maxScale(frame: Size, picture: Size): number {
  const fit = fitOf(frame, picture);
  return fit ? clamp(1 / fit, 1, 3) : 1;
}

/** [view] kept in range: the scale between 1 and the most, no gap beside a picture that is cut. */
export function clampView(view: View, frame: Size, picture: Size): View {
  const fit = fitOf(frame, picture);
  const scale = clamp(view.scale, 1, maxScale(frame, picture));
  const roomX = Math.max(0, (picture.w * fit * scale - frame.w) / 2);
  const roomY = Math.max(0, (picture.h * fit * scale - frame.h) / 2);
  // `|| 0` turns -0 into 0.
  return { scale, x: clamp(view.x, -roomX, roomX) || 0, y: clamp(view.y, -roomY, roomY) || 0 };
}

/** Whether a picture shown at [view] is cut, so it can be dragged. */
export function isCut(view: View, frame: Size, picture: Size): boolean {
  const fit = fitOf(frame, picture);
  return (
    picture.w * fit * view.scale > frame.w + 0.5 || picture.h * fit * view.scale > frame.h + 0.5
  );
}

/** Whether [view] cuts the picture at the top or the bottom: then it can move up and down. */
export function isCutUpDown(view: View, frame: Size, picture: Size): boolean {
  return picture.h * fitOf(frame, picture) * view.scale > frame.h + 0.5;
}

/**
 * The opening view (68.13): with [box] the box fills 92% of the frame's height, centred on its
 * middle up and down and on its mass (centerX, else its middle) sideways; the sides may be cut.
 * Without one the whole picture.
 */
export function homeView(frame: Size, picture: Size, box?: Box): View {
  const fit = fitOf(frame, picture);
  if (!fit || !box) return WHOLE;
  const scale = clamp((frame.h * 0.92) / (box.h * fit), 1, maxScale(frame, picture));
  const x = -((box.centerX ?? box.x + box.w / 2) - picture.w / 2) * fit * scale;
  const y = -(box.y + box.h / 2 - picture.h / 2) * fit * scale;
  return clampView({ scale, x, y }, frame, picture);
}

/** [view] zoomed to [scale] about a point given from the frame centre, the point kept in place. */
export function zoomAbout(
  view: View,
  scale: number,
  point: { x: number; y: number },
  frame: Size,
  picture: Size,
): View {
  const next = clamp(scale, 1, maxScale(frame, picture));
  const ratio = next / view.scale;
  return clampView(
    {
      scale: next,
      x: point.x - (point.x - view.x) * ratio,
      y: point.y - (point.y - view.y) * ratio,
    },
    frame,
    picture,
  );
}
