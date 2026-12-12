import type { PictureCanvas } from './pictures';

/**
 * The browser's own decoder and canvas (plan 2026-12-08-card-pictures, 4 "Client side first"). The
 * picture is decoded upright: createImageBitmap applies the EXIF orientation by default.
 */
export const browserCanvas: PictureCanvas = {
  async decode(file) {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      close: () => bitmap.close(),
    };
  },
  encode(source, width, height, type, quality) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return Promise.resolve(null);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    // JPEG keeps no transparency, and toBlob turns it black: laid on white, as the server's JPEG.
    if (type === 'image/jpeg') {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(source, 0, 0, width, height);
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  },
};
