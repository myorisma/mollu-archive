import { describe, expect, it } from 'vitest';
import {
  clampView,
  fitOf,
  homeView,
  isCut,
  isCutUpDown,
  maxScale,
  WHOLE,
  zoomAbout,
} from './zoomView';

// The 전신 frame's view math, on made-up sizes: a 400 × 600 frame and a 1000 × 2000 picture, so the
// whole fit is 0.3 CSS px per picture px (the height decides).

const FRAME = { w: 400, h: 600 };
const PICTURE = { w: 1000, h: 2000 };

describe('the 전신 view', () => {
  it('fits the whole picture and zooms to 3× at most, never past one picture pixel', () => {
    expect(fitOf(FRAME, PICTURE)).toBe(0.3);
    expect(maxScale(FRAME, PICTURE)).toBe(3);
    // A small picture: 1 / fit is under 3.
    expect(maxScale(FRAME, { w: 200, h: 400 })).toBe(1);
    expect(fitOf({ w: 0, h: 0 }, PICTURE)).toBe(0);
  });

  it('opens on the whole picture without a box', () => {
    expect(homeView(FRAME, PICTURE)).toEqual(WHOLE);
    expect(isCut(WHOLE, FRAME, PICTURE)).toBe(false);
  });

  it('opens with a box filling the height, centred on it', () => {
    // The student is the middle half of the height, right of centre.
    const view = homeView(FRAME, PICTURE, { x: 500, y: 500, w: 400, h: 1000 });
    expect(view.scale).toBeCloseTo(1.84);
    // The box centre (700, 1000) would move 110 px left; the picture, 552 px wide, has 76 to spare.
    expect(view.x).toBeCloseTo(-76);
    expect(view.y).toBeCloseTo(0);
    expect(isCut(view, FRAME, PICTURE)).toBe(true);
  });

  it('centres sideways on the opaque mass (centerX) when given, not on the box middle', () => {
    // A wide picture, so there is room to move sideways: 2000 × 2000 in a 400 × 600 frame.
    const wide = { w: 2000, h: 2000 };
    const box = { x: 600, y: 500, w: 800, h: 1000 };
    // Box middle 1000 is the picture middle: no move.
    expect(homeView(FRAME, wide, box).x).toBeCloseTo(0);
    // The mass at 1100: 100 picture px right of the middle, at 0.2 × 2.76 CSS px each.
    const view = homeView(FRAME, wide, { ...box, centerX: 1100 });
    expect(view.scale).toBeCloseTo(2.76);
    expect(view.x).toBeCloseTo(-100 * 0.2 * 2.76);
  });

  it('keeps no gap beside a cut picture and none at all at the whole fit', () => {
    expect(clampView({ scale: 1, x: 50, y: -50 }, FRAME, PICTURE)).toEqual(WHOLE);
    const zoomed = clampView({ scale: 2, x: 1000, y: 1000 }, FRAME, PICTURE);
    // At 2× the picture is 600 × 1200: 100 px to spare each side, 300 above and below.
    expect(zoomed).toEqual({ scale: 2, x: 100, y: 300 });
  });

  it('zooms about a point, keeping it in place', () => {
    const view = zoomAbout(WHOLE, 2, { x: 0, y: 100 }, FRAME, PICTURE);
    expect(view).toEqual({ scale: 2, x: 0, y: -100 });
    expect(zoomAbout(view, 10, { x: 0, y: 0 }, FRAME, PICTURE).scale).toBe(3);
    expect(zoomAbout(view, 0.1, { x: 0, y: 0 }, FRAME, PICTURE)).toEqual(WHOLE);
  });

  it('tells a cut at the top or bottom from a cut at the sides only', () => {
    const square = { w: 2000, h: 2000 };
    // 400 × 400 whole in 400 × 600; × 1.5 cuts the sides only, × 2 the top and bottom too.
    expect(isCut({ ...WHOLE, scale: 1.5 }, FRAME, square)).toBe(true);
    expect(isCutUpDown({ ...WHOLE, scale: 1.5 }, FRAME, square)).toBe(false);
    expect(isCutUpDown({ ...WHOLE, scale: 2 }, FRAME, square)).toBe(true);
  });

  it('gives the same view for centerX at the box middle as for no centerX (edge coordinates)', () => {
    // The server stores centerX in edge coordinates: a symmetric shape gives x + w / 2.
    const box = { x: 300, y: 500, w: 400, h: 1000 };
    expect(homeView(FRAME, PICTURE, { ...box, centerX: box.x + box.w / 2 })).toEqual(
      homeView(FRAME, PICTURE, box),
    );
  });
});
