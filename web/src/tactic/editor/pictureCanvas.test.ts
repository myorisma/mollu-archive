import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserCanvas } from './pictureCanvas';

/** A canvas element whose 2D context records what is drawn, in order. */
function fakeCanvasElement() {
  const drawn: string[] = [];
  const context = {
    fillStyle: '',
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    fillRect: (x: number, y: number, width: number, height: number) =>
      drawn.push(`fill ${context.fillStyle} ${x} ${y} ${width} ${height}`),
    drawImage: () => drawn.push('draw'),
  };
  const element = {
    width: 0,
    height: 0,
    getContext: () => context,
    toBlob: (done: (blob: Blob | null) => void, type: string) => done(new Blob(['x'], { type })),
  };
  return { element, drawn };
}

describe('browserCanvas.encode', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function encodeAs(type: string) {
    const { element, drawn } = fakeCanvasElement();
    vi.spyOn(document, 'createElement').mockReturnValue(element as unknown as HTMLElement);
    await browserCanvas.encode({} as CanvasImageSource, 30, 20, type, 0.92);
    return drawn;
  }

  it('fills white before it draws a JPEG, which keeps no transparency', async () => {
    expect(await encodeAs('image/jpeg')).toEqual(['fill #ffffff 0 0 30 20', 'draw']);
  });

  it('keeps the transparency of WebP and PNG', async () => {
    expect(await encodeAs('image/webp')).toEqual(['draw']);
    expect(await encodeAs('image/png')).toEqual(['draw']);
  });
});
