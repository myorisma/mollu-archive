import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api';
import type { TacticContent, TacticDocument } from '../../api';
import { editResponse } from '../../testing/editorFixtures';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { setPicture } from './edit';
import {
  dropGonePictures,
  fitSize,
  PICTURE_CODES,
  type PictureCode,
  pictureErrorText,
  PICTURE_LONG_SIDE,
  type PictureCanvas,
  pictureAlt,
  pictureIds,
  picturesTakenOff,
  scalePicture,
} from './pictures';

// The card pictures of the editor (plan 2026-12-08-card-pictures, sections 3.1 and 4): the client
// downscale before the upload, and the pictures the server no longer has, dropped from the cards.

/** The bytes a browser's encoder gives for [type]: a lossless WebP has a VP8L chunk, a lossy one VP8. */
function encoded(type: string, chunk: 'VP8L' | 'VP8 ' = 'VP8L'): Blob {
  if (type !== 'image/webp') return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type });
  const bytes = new TextEncoder().encode(`RIFF\0\0\0\0WEBP${chunk}`);
  return new Blob([bytes], { type });
}

/** A canvas that decodes any file as [width] × [height] and records each encode it is asked for. */
function fakeCanvas(
  width: number,
  height: number,
  webp: 'lossless' | 'lossy' | 'none' = 'lossless',
): PictureCanvas & { asked: { width: number; height: number; type: string }[] } {
  const asked: { width: number; height: number; type: string }[] = [];
  return {
    asked,
    decode: async () => ({ width, height, source: {} as CanvasImageSource, close: () => {} }),
    encode: async (_source, w, h, type) => {
      asked.push({ width: w, height: h, type });
      if (type === 'image/webp' && webp === 'none') return encoded('image/png');
      return encoded(type, webp === 'lossy' ? 'VP8 ' : 'VP8L');
    },
  };
}

describe('fitSize', () => {
  it('scales the long side down to 1600 and keeps the ratio', () => {
    expect(PICTURE_LONG_SIDE).toBe(1600);
    expect(fitSize(3840, 2160)).toEqual({ width: 1600, height: 900 });
    expect(fitSize(1440, 5120)).toEqual({ width: 450, height: 1600 });
  });

  it('leaves a picture that fits as it is', () => {
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitSize(1600, 1600)).toEqual({ width: 1600, height: 1600 });
  });
});

describe('scalePicture', () => {
  it('draws a 4K screenshot at 1600 and sends it as lossless WebP', async () => {
    const canvas = fakeCanvas(3840, 2160);
    const scaled = await scalePicture(new Blob(['x'], { type: 'image/png' }), canvas);
    expect(scaled.width).toBeLessThanOrEqual(1600);
    expect(scaled.height).toBeLessThanOrEqual(1600);
    expect([scaled.width, scaled.height]).toEqual([1600, 900]);
    expect(scaled.blob.type).toBe('image/webp');
    expect(canvas.asked).toEqual([{ width: 1600, height: 900, type: 'image/webp' }]);
  });

  it('sends PNG where the browser cannot encode WebP (it gives a PNG for it)', async () => {
    const canvas = fakeCanvas(5120, 1440, 'none');
    const scaled = await scalePicture(new Blob(['x']), canvas);
    expect([scaled.width, scaled.height]).toEqual([1600, 450]);
    expect(scaled.blob.type).toBe('image/png');
    expect(canvas.asked.at(-1)?.type).toBe('image/png');
  });

  it('sends PNG where the WebP the browser makes is lossy', async () => {
    const scaled = await scalePicture(new Blob(['x']), fakeCanvas(2000, 1000, 'lossy'));
    expect(scaled.blob.type).toBe('image/png');
  });

  it('keeps a small picture at its own size', async () => {
    const scaled = await scalePicture(new Blob(['x']), fakeCanvas(640, 480));
    expect([scaled.width, scaled.height]).toEqual([640, 480]);
    expect(['image/webp', 'image/png']).toContain(scaled.blob.type);
  });
});

function withPictures(ids: Record<string, string>): TacticContent {
  let content = editResponse(EXAMPLE as TacticDocument).tactic;
  for (const [stepId, id] of Object.entries(ids)) {
    content = setPicture(content, 0, stepId, { id });
  }
  return content;
}

const pictureOf = (content: TacticContent, stepId: string) => {
  const step = content.document.parties[0].steps.find((each) => each.id === stepId);
  return step?.kind === 'card' ? (step.picture ?? null) : null;
};

describe('setPicture', () => {
  it('puts a picture on a card, replaces it, and takes it off', () => {
    const on = withPictures({ s1: 'p_1' });
    expect(pictureOf(on, 's1')).toEqual({ id: 'p_1' });
    const replaced = setPicture(on, 0, 's1', { id: 'p_2' });
    expect(pictureOf(replaced, 's1')).toEqual({ id: 'p_2' });
    const off = setPicture(replaced, 0, 's1', null);
    expect(pictureOf(off, 's1')).toBeNull();
    // No empty field left behind: the card is as it was.
    const card = off.document.parties[0].steps[0];
    expect(Object.hasOwn(card, 'picture')).toBe(false);
  });
});

describe('dropGonePictures', () => {
  it('drops the pictures that are not live and says which cards lost one', () => {
    const content = withPictures({ s1: 'p_live', s2: 'p_gone' });
    const { content: kept, dropped } = dropGonePictures(content, (id) => id === 'p_live');
    expect(pictureOf(kept, 's1')).toEqual({ id: 'p_live' });
    expect(pictureOf(kept, 's2')).toBeNull();
    expect(dropped).toEqual([{ party: 0, stepId: 's2', id: 'p_gone' }]);
  });

  it('gives the same content back when every picture is live', () => {
    const content = withPictures({ s1: 'p_live' });
    const result = dropGonePictures(content, () => true);
    expect(result.content).toBe(content);
    expect(result.dropped).toEqual([]);
  });
});

describe('pictureIds and picturesTakenOff', () => {
  it('lists the pictures of every card', () => {
    expect([...pictureIds(withPictures({ s1: 'p_1', s4: 'p_2' }))].sort()).toEqual(['p_1', 'p_2']);
  });

  it('finds the cards whose picture an undo takes off', () => {
    const before = withPictures({ s1: 'p_1' });
    const after = withPictures({ s1: 'p_1', s2: 'p_2' });
    expect(picturesTakenOff(after, before)).toEqual([{ party: 0, stepId: 's2' }]);
    // A replaced picture is not taken off.
    expect(picturesTakenOff(withPictures({ s1: 'p_9' }), before)).toEqual([]);
  });
});

describe('pictureAlt', () => {
  it('names the picture by its card (plan 5.1)', () => {
    const steps = EXAMPLE.parties[0].steps;
    const card = (id: string) => {
      const step = steps.find((each) => each.id === id);
      if (step?.kind !== 'card') throw new Error(id);
      return step;
    };
    expect(pictureAlt(card('s1'))).toBe('카드 그림 · 6.5');
    expect(pictureAlt(card('s2'))).toBe('카드 그림 · 03:30.000');
    expect(pictureAlt(card('s4'))).toBe('카드 그림');
  });
});

// Every upload code of the server (spec 8), once: the type makes the list complete.
const CODES: Record<PictureCode, true> = {
  pictureTooLarge: true,
  picturePixels: true,
  pictureFormat: true,
  pictureQuota: true,
  pictureHourly: true,
  pictureBusy: true,
};

describe('pictureErrorText', () => {
  const codes = Object.keys(CODES) as PictureCode[];
  const status: Record<PictureCode, number> = {
    pictureTooLarge: 413,
    picturePixels: 400,
    pictureFormat: 400,
    pictureQuota: 429,
    pictureHourly: 429,
    pictureBusy: 503,
  };

  it('knows every code and no other', () => {
    expect([...PICTURE_CODES].sort()).toEqual([...codes].sort());
  });

  it.each(codes)('has a Korean sentence of its own for %s', (code) => {
    const text = pictureErrorText(new ApiError(status[code], code));
    expect(text).toMatch(/[가-힣]/);
    expect(text).not.toMatch(/HTTP/);
    expect(text.endsWith('.')).toBe(true);
  });

  it('gives each code another sentence', () => {
    const texts = codes.map((code) => pictureErrorText(new ApiError(status[code], code)));
    expect(new Set(texts).size).toBe(codes.length);
  });

  it('falls back to the general words for anything else', () => {
    expect(pictureErrorText(new ApiError(500, null))).toContain('그림을 올리지 못했습니다.');
    expect(pictureErrorText(new TypeError('offline'))).toContain('서버에 연결하지 못했습니다.');
  });
});
