import { describe, expect, it } from 'vitest';
import type { TacticContent, TacticDocument } from '../../api';
import { ApiError } from '../../api';
import { editResponse } from '../../testing/editorFixtures';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { setPicture } from './edit';
import {
  dropGonePictures,
  fitSize,
  PICTURE_CODES,
  PICTURE_LONG_SIDE,
  type PictureCanvas,
  type PictureCode,
  pictureAlt,
  pictureErrorText,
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

describe('scalePicture, a lossless result over 8 MiB', () => {
  const LIMIT = 8 * 1024 * 1024;
  const big = (type: string, head: string) => {
    const bytes = new Uint8Array(LIMIT + 1);
    bytes.set(new TextEncoder().encode(head));
    return new Blob([bytes], { type });
  };

  /** A canvas whose lossless encodes are over the limit; [lossy] says what a quality 0.92 gets. */
  function heavyCanvas(lossy: 'webp' | 'none') {
    const asked: { type: string; quality?: number }[] = [];
    const canvas: PictureCanvas = {
      decode: async () => ({
        width: 3840,
        height: 2160,
        source: {} as CanvasImageSource,
        close: () => {},
      }),
      encode: async (_source, _w, _h, type, quality) => {
        asked.push({ type, quality });
        if (type === 'image/webp' && quality === 1) return big(type, 'RIFF\0\0\0\0WEBPVP8L');
        if (type === 'image/webp' && quality === 0.92) {
          return lossy === 'webp'
            ? new Blob(['RIFF\0\0\0\0WEBPVP8 '], { type })
            : new Blob(['png'], { type: 'image/png' });
        }
        if (type === 'image/jpeg') return new Blob(['jpg'], { type });
        return big(type, 'png');
      },
    };
    return { canvas, asked };
  }

  it('falls back to WebP at quality 0.92 where the browser makes WebP', async () => {
    const { canvas, asked } = heavyCanvas('webp');
    const scaled = await scalePicture(new Blob(['x']), canvas);
    expect(scaled.blob.type).toBe('image/webp');
    expect(scaled.blob.size).toBeLessThan(LIMIT);
    expect(scaled.name).toBe('picture.webp');
    expect(asked.at(-1)).toEqual({ type: 'image/webp', quality: 0.92 });
  });

  it('falls back to JPEG at 0.92 where it does not', async () => {
    const { canvas, asked } = heavyCanvas('none');
    const scaled = await scalePicture(new Blob(['x']), canvas);
    expect(scaled.blob.type).toBe('image/jpeg');
    expect(scaled.name).toBe('picture.jpg');
    expect(asked.at(-1)).toEqual({ type: 'image/jpeg', quality: 0.92 });
  });

  it('keeps a lossless result of exactly 8 MiB', async () => {
    const canvas: PictureCanvas = {
      decode: async () => ({ width: 10, height: 10, source: {} as CanvasImageSource }),
      encode: async (_s, _w, _h, type) => {
        const bytes = new Uint8Array(LIMIT);
        bytes.set(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8L'));
        return new Blob([bytes], { type });
      },
    };
    expect((await scalePicture(new Blob(['x']), canvas)).blob.size).toBe(LIMIT);
  });
});

describe('pictureErrorText for pictureQuota', () => {
  it('says how to free the quota for pictureQuota', () => {
    const error = new ApiError(429, 'pictureQuota');
    expect(pictureErrorText(error)).toBe(
      '저장하지 않은 그림이 너무 많습니다. 카드에 넣은 그림을 저장하면 더 올릴 수 있습니다. 그래도 안 되면 하루쯤 뒤에 다시 올려 주세요.',
    );
  });
});
