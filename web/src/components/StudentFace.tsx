import { useCallback, useEffect, useState } from 'react';

/** A student's face as one place draws it: the address to show, or null, and what to do on error. */
export type Face = { src: string | null; fail: () => void };

/**
 * The face of a student at [url], forgetting it once it fails to load (spec 4.1: the name takes
 * its place). It remembers which address failed, so a new address is tried again.
 */
export function useFace(url: string | null | undefined): Face {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const address = url ?? null;
  const fail = useCallback(() => setFailedUrl(address), [address]);
  return { src: address !== null && address !== failedUrl ? address : null, fail };
}

/**
 * A picture that is not an <img> (a CSS mask, GameIcons.tsx) at [url], or null once it fails to
 * load, so the caller writes the name instead, as [useFace] does for a face. A mask that fails is
 * only a clear layer and tells nobody, so the picture is first loaded as an Image and its error
 * counts.
 *
 * Browsers fetch mask-image in CORS mode, and in production the pictures come from the asset CDN,
 * another origin: without Access-Control-Allow-Origin the mask draws nothing. So the Image asks in
 * CORS mode too (crossOrigin), and fails exactly when the mask would. Being the same kind of
 * request, it also shares the browser's cached answer with the mask, which then does not load the
 * file again.
 *
 * A picture drawn as a CSS background or an <img> ([use] 'background') is fetched without CORS, so
 * its check asks that way too. The asset host answers per Origin (Vary: Origin), and a file asked
 * for both ways is checked again (304) on every visit.
 */
export function usePicture(
  url: string | null | undefined,
  use: 'mask' | 'background' = 'mask',
): string | null {
  const { src, fail } = useFace(url);
  useEffect(() => {
    if (src === null) return;
    const image = new Image();
    if (use === 'mask') image.crossOrigin = 'anonymous';
    image.onerror = fail;
    image.src = src;
    return () => {
      image.onerror = null;
    };
  }, [src, fail, use]);
  return src;
}

/**
 * The student icon at the asset address the API gives, as a round square with a 2px --line-strong
 * edge on the face ground (direction.md 4.2 "얼굴 둘레와 바탕", 5.5): 44px as a block's tile,
 * 40px in an event party slot (90.4), 32px in a chip, a target, a slot or the palette, 28px for
 * a start skill or a spec window's title. Nothing when there is no image or it failed. The name
 * is always there as text, so the image is decoration (alt=""). Its width and height attributes
 * are its size, so its box keeps its place before and after the image loads.
 *
 * A student with two forms has [formNo]: a small square badge with the number over the face's top
 * left (direction.md 5.8 "폼 번호"): 16px on a 44px face, 14px on a smaller one. It is drawn for
 * the eye; the name says "폼 1". Then the face sits in a frame that takes the place the image
 * took, and the badge goes over it.
 */
export function StudentFace({
  face,
  size,
  className,
  formNo = null,
}: {
  face: Face;
  size: 44 | 40 | 32 | 28;
  className: string;
  formNo?: number | null;
}) {
  if (face.src === null) return null;
  const image = (
    <img
      className={className}
      src={face.src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={face.fail}
    />
  );
  if (formNo === null) return image;
  return (
    <span className={`face-frame face-frame-${size}`}>
      {image}
      <span className="form-badge" aria-hidden="true">
        {formNo}
      </span>
    </span>
  );
}
