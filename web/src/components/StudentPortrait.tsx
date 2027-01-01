import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { splitStudentName } from '../tactic/studentName';
import { useFace } from './StudentFace';

/**
 * The card's width (direction.md 5.15 "Sizes"): large 7rem, normal 6rem, small 5rem, or `list`,
 * 4.5rem (72px) at every width (43.5 item 6).
 */
export type PortraitSize = 'large' | 'normal' | 'small' | 'list';

/** A kind rim (63.4 "Kind rim"): the tokens `--rim-<rim>-top` / `-foot`. */
export type Rim = 'regular' | 'limited' | 'fes' | 'archive';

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
 * One student as the shared student portrait (direction.md 5.15 with 43.5 item 6; spec 11.1): the
 * upper-body picture at 68:92 in a slanted panel with a 2px white-to-sky rim, and the name under it
 * as plain text on two fixed lines ([PortraitName]). Without the upper-body picture (missing, not
 * copied yet, or failed to load) the face icon at 62% on the face ground; without either, a
 * head-and-shoulders shape drawn in CSS. Each keeps the card's size, so a row never moves. The name
 * is always text, so every picture is alt="". [band] ("신규 한정", "복각", "아카이브") is the
 * translucent band across the picture's foot; in the DOM it comes after the name, so the card reads
 * "{이름}, {band}". It is a list item: a group of portraits is a `ul` ([StudentPortraits]). With [to]
 * the whole card, the sticker and the caption too, is one link (68.4); without it, no link, so a
 * card with a press of its own (the 천장 교환 New corner) never nests one.
 */
export function StudentPortrait({
  name,
  collectionUrl,
  imageUrl,
  band = null,
  size = 'normal',
  sticker = null,
  caption = null,
  missing = false,
  rim = null,
  to = null,
}: {
  name: string;
  collectionUrl?: string | null;
  imageUrl?: string | null;
  band?: string | null;
  size?: PortraitSize;
  /** A mark over the card's top-left corner, silent (the 미래시 "New" sticker, design standard 55.3). */
  sticker?: ReactNode;
  /** Lines under the name (the home's birthday date and D-day, direction.md 62.4). */
  caption?: ReactNode;
  /** Not in the member's 내 학생 (the event page, 90.3): the 미보유 look, and ", 미보유" read last. */
  missing?: boolean;
  /** The 모집 유형's rim in place of the white-to-sky one (63.4 "Kind rim", 101). */
  rim?: Rim | null;
  /** The student's detail (68.4, `portraitHref`): the whole card links there; null for none. */
  to?: string | null;
}) {
  const card = (
    <>
      <PortraitPicture collectionUrl={collectionUrl} imageUrl={imageUrl} />
      <PortraitName name={name} />
      {caption}
      {missing && <span className="visually-hidden">, 미보유</span>}
      {band && (
        <span className="portrait-badge">
          <span>{band}</span>
        </span>
      )}
      {sticker}
    </>
  );
  return (
    <li
      className={`portrait portrait-${size}${rim ? ` is-rim-${rim}` : ''}${missing ? ' is-missing' : ''}`}
    >
      {to ? (
        <Link className="portrait-link" to={to}>
          {card}
        </Link>
      ) : (
        card
      )}
    </li>
  );
}

/**
 * The slanted panel with the picture (5.15): the upper body, else the face icon, else the drawn
 * shape. Shared with 내 학생's card (direction.md 67.2), which is a button, not a [StudentPortrait].
 */
export function PortraitPicture({
  collectionUrl,
  imageUrl,
}: {
  collectionUrl?: string | null;
  imageUrl?: string | null;
}) {
  const collection = useFace(collectionUrl);
  const face = useFace(imageUrl);
  const picture = portraitPicture(collection.src, face.src);
  return (
    // The panel's casting box: a shadow on the panel itself would be cut by its slant.
    <span className="portrait-cast">
      <span className={`portrait-pic is-${picture}`}>
        <span className="portrait-frame">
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
      </span>
    </span>
  );
}

/**
 * The name under the picture (5.15 "Name"): the name in bold on the first line and a costume,
 * "주리(아르바이트)", split off onto a muted second line without its brackets. A screen reader
 * would read the two drawn lines apart, so they are hidden from it and the whole name is given
 * once as hidden text: the card reads "주리(아르바이트)". A name without a costume is drawn as is
 * and leaves the second line empty; the block keeps its height either way. A line wider than the
 * cell ends in "…" and the whole name is the block's title (direction.md 53).
 */
export function PortraitName({ name, silent = false }: { name: string; silent?: boolean }) {
  const [base, costume] = splitStudentName(name);
  // silent: the owner reads the name in its own words (the ★3 tiles, direction.md 72.3).
  if (silent) {
    return (
      <span
        className={`portrait-name${costume === undefined ? '' : ' has-costume'}`}
        title={name}
        aria-hidden="true"
      >
        <span className="portrait-base">{base}</span>
        {costume !== undefined && <span className="portrait-costume">{costume.slice(1, -1)}</span>}
      </span>
    );
  }
  if (costume === undefined) {
    return (
      <span className="portrait-name" title={name}>
        <span className="portrait-base">{base}</span>
      </span>
    );
  }
  return (
    <span className="portrait-name has-costume" title={name}>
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
