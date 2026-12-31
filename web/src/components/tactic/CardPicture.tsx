import { createContext, type MouseEvent, type ReactNode, use, useRef, useState } from 'react';
import type { CardStep, TacticPicture } from '../../api';
import { pictureAlt } from '../../tactic/editor/pictures';
import { timingLabel, timingText } from '../../tactic/format';
import { Dialog } from '../Dialog';
import { ExternalIcon } from '../icons';

/**
 * The card pictures of a read-side screen (plan 2026-12-08-card-pictures 5.1–5.3): the answer's
 * side map by ID, and how a picture opens: an in-page dialog on the read screen, a new browser
 * window from the popup and the preview (spec 4.1 "Card pictures").
 */
export type ReadPictures = {
  pictures: Readonly<Record<string, TacticPicture>>;
  opens: 'dialog' | 'window';
  /** IDs of pictures an admin removed, which the author sees told in place (design standard 60). */
  removed?: ReadonlySet<string>;
};

export const ReadPicturesContext = createContext<ReadPictures | null>(null);

/** Said in place of a picture the worker has not stored yet (plan 5.1, AI wording). */
const PENDING = '그림을 올리는 중';

/** Said in place of a picture an admin removed, to the author. */
const REMOVED = '관리자가 지운 그림';

/**
 * A read card's picture (direction.md 32.10 "Read card"): the small "그림" button at the card's top
 * right, the white in-game button (ig-sub, 5.2) drawn small with no pattern, in the 시점 row, with
 * the external-link icon where it opens a new window. Nothing for a card without a picture or
 * with one the server no longer has (plan 3.1); a muted line while it is not stored.
 */
export function CardPicture({ step }: { step: CardStep }) {
  const read = use(ReadPicturesContext);
  if (step.picture && read?.removed?.has(step.picture.id)) {
    return <span className="card-picture is-pending">{REMOVED}</span>;
  }
  const picture = step.picture ? read?.pictures[step.picture.id] : undefined;
  if (!read || !picture) return null;
  if (!picture.stored) return <span className="card-picture is-pending">{PENDING}</span>;
  // "그림 · 코스트 6.5": the visible word first (WCAG 2.5.3), then which card. The space is its own
  // text node: a name drops the leading space of a hidden span.
  const which =
    timingText(step.timing) === null ? null : (
      <span className="visually-hidden">· {timingLabel(step.timing)}</span>
    );
  return read.opens === 'window' ? (
    <a
      className="ig-sub card-picture"
      href={picture.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => openWindow(event, picture)}
    >
      <ExternalIcon />
      그림{which && ' '}
      {which} <span className="visually-hidden">(새 창에서 열림)</span>
    </a>
  ) : (
    <PictureDialogButton picture={picture} alt={pictureAlt(step)} which={which} />
  );
}

/**
 * The plan's window (5.3): opened empty, its opener cut, then sent to the picture, so a blocked
 * window (null) leaves the link to open a tab. `noopener` would make window.open answer null
 * either way. Sized to the picture within the screen.
 */
function openWindow(event: MouseEvent<HTMLAnchorElement>, picture: TacticPicture) {
  const width = Math.min(picture.width, window.screen.availWidth);
  const height = Math.min(picture.height, window.screen.availHeight);
  const opened = window.open('', '_blank', `popup,width=${width},height=${height}`);
  if (!opened) return;
  opened.opener = null;
  opened.location.href = picture.url;
  event.preventDefault();
}

/** The read screen's button and its dialog (plan 5.2): fitted, no zoom, the focus back after. */
function PictureDialogButton({
  picture,
  alt,
  which,
}: {
  picture: TacticPicture;
  alt: string;
  which: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="ig-sub card-picture"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        그림{which && ' '}
        {which}
      </button>
      {open && (
        <Dialog
          title="카드 그림"
          closeButton
          className="picture-dialog"
          onClose={() => setOpen(false)}
          returnFocus={button}
        >
          <div className="picture-large">
            <img src={picture.url} alt={alt} width={picture.width} height={picture.height} />
          </div>
        </Dialog>
      )}
    </>
  );
}
