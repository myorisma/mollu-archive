import type { ReactNode } from 'react';
import { useFace } from './StudentFace';

/**
 * The card's width (direction.md 5.15 "Sizes"): large 7rem, normal 6rem, small 5rem, or `list`,
 * the 미래시's 6rem that turns 5rem under 48rem.
 */
export type PortraitSize = 'large' | 'normal' | 'small' | 'list';

/** Which picture the card shows, in the fallback order of 5.15. */
export type PortraitPicture = 'collection' | 'face' | 'shape';

/** The first picture of the fallback order that has an address, given the ones that failed. */
export function portraitPicture(
  collectionSrc: string | null,
  faceSrc: string | null,
): PortraitPicture {
  if (collectionSrc !== null) return 'collection';
  if (faceSrc !== null) return 'face';
  return 'shape';
}

/**
 * One student as the shared student portrait (direction.md 5.15; spec 11.1): the upper-body
 * picture on top, the name plate under it, in one box with an 8px corner and a 2px --line-strong
 * edge. Without the upper-body picture (missing, not copied yet, or failed to load) the face icon
 * at 62% on the face ground; without either, a head-and-shoulders shape drawn in CSS. Each keeps
 * the card's size, so a row never moves. The name is always text, so every picture is alt="".
 * A rerun gets the "복각" tag on the picture's top left; in the DOM it comes after the name, so the
 * card reads "{이름}, 복각". It is a list item: a group of portraits is a `ul` ([StudentPortraits]).
 */
export function StudentPortrait({
  name,
  collectionUrl,
  imageUrl,
  rerun = false,
  size = 'normal',
}: {
  name: string;
  collectionUrl?: string | null;
  imageUrl?: string | null;
  rerun?: boolean;
  size?: PortraitSize;
}) {
  const collection = useFace(collectionUrl);
  const face = useFace(imageUrl);
  const picture = portraitPicture(collection.src, face.src);
  return (
    <li className={`portrait portrait-${size}`}>
      <span className={`portrait-pic is-${picture}`}>
        {picture === 'collection' && (
          <img
            className="portrait-image"
            src={collection.src ?? undefined}
            alt=""
            loading="lazy"
            onError={collection.fail}
          />
        )}
        {picture === 'face' && (
          <img
            className="portrait-face"
            src={face.src ?? undefined}
            alt=""
            loading="lazy"
            onError={face.fail}
          />
        )}
        {picture === 'shape' && (
          <span className="portrait-shape" aria-hidden="true">
            <span />
          </span>
        )}
      </span>
      <span className="portrait-name">{name}</span>
      {rerun && <span className="portrait-badge">복각</span>}
    </li>
  );
}

/** Several portraits in one wrapping row (5.15 "Group"): a list, read as the names in order. */
export function StudentPortraits({ children }: { children: ReactNode }) {
  return <ul className="portraits">{children}</ul>;
}
