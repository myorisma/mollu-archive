import type { ReactNode } from 'react';
import { splitStudentName } from '../tactic/studentName';
import { useFace } from './StudentFace';

/**
 * The card's width (direction.md 5.15 "Sizes"): large 7rem, normal 6rem, small 5rem, or `list`,
 * 4.25rem (68px) at every width, or `compact`, the 미래시's 40px picture in a 4.5rem cell (43.1).
 */
export type PortraitSize = 'large' | 'normal' | 'small' | 'list' | 'compact';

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
 * picture in a box of 68:92 with an 8px corner and a 2px --line-strong edge, and the name under it
 * on two fixed lines ([PortraitName]). Without the upper-body picture (missing, not copied yet, or
 * failed to load) the face icon at 62% on the face ground; without either, a head-and-shoulders
 * shape drawn in CSS. Each keeps the card's size, so a row never moves. The name is always text,
 * so every picture is alt="". A rerun gets the "복각" strip across the picture's foot; in the DOM it
 * comes after the name, so the card reads "{이름}, 복각". It is a list item: a group of portraits is
 * a `ul` ([StudentPortraits]).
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
      <PortraitName name={name} />
      {rerun && (
        <span className="portrait-badge">
          <span>복각</span>
        </span>
      )}
    </li>
  );
}

/**
 * The name under the picture (5.15 "Name"): the name in bold on the first line and a costume,
 * "주리(아르바이트)", split off onto a muted second line without its brackets. A screen reader
 * would read the two drawn lines apart, so they are hidden from it and the whole name is given
 * once as hidden text: the card reads "주리(아르바이트)". A name without a costume is drawn as is
 * and leaves the second line empty; the block keeps its height either way.
 */
function PortraitName({ name }: { name: string }) {
  const [base, costume] = splitStudentName(name);
  if (costume === undefined) {
    return (
      <span className="portrait-name">
        <span className="portrait-base">{base}</span>
      </span>
    );
  }
  return (
    <span className="portrait-name has-costume">
      <span className="visually-hidden">{name}</span>
      <span className="portrait-base" aria-hidden="true">
        {base}
      </span>
      <span className="portrait-costume" aria-hidden="true">
        {costume.slice(1, -1)}
      </span>
    </span>
  );
}

/** Several portraits in one wrapping row (5.15 "Group"): a list, read as the names in order. */
export function StudentPortraits({ children }: { children: ReactNode }) {
  return <ul className="portraits">{children}</ul>;
}
