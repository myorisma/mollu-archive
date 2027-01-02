import { createContext, use } from 'react';
import type { CardStep, TacticPicture } from '../../api';
import { PICTURE_NOTES, type PictureNote, pictureAlt } from '../../tactic/editor/pictures';
import { Tag } from '../Tag';

/**
 * A card picture the editor knows (plan 2026-12-08-card-pictures, 3.1 and 5.1): as the edit answer
 * lists it, or as this editor uploaded it, then with [local], the chosen file's object URL, shown
 * at once while the worker may not have stored it yet.
 */
export type KnownPicture = TacticPicture & { local?: string };

/**
 * The card pictures of the editor, apart from [EditorContext] so that the memoized steps are drawn
 * again only when a picture or a card's notice changes, not on every edit.
 */
export type PicturesApi = {
  publicId: string;
  /** The picture of [id], or undefined for one the server no longer has. */
  picture: (id: string) => KnownPicture | undefined;
  /** Why the card lost its picture, until the next edit (direction.md 32.10). */
  note: (party: number, stepId: string) => PictureNote | undefined;
  /** An admin's reason for removing the card's picture, until a new one is set (standard 60). */
  removedReason: (stepId: string) => string | undefined;
  /** The card's draft picture was an upload the worker gave up on (plan 5.1): the failed slot. */
  givenUp: (stepId: string) => boolean;
  /** An uploaded picture, before its ID goes on a card. */
  add: (id: string, picture: KnownPicture) => void;
  /** A picture went on the card: it is given up no more. */
  picked: (stepId: string) => void;
  /** 다시 실행 of the 'undo' notice. */
  redo: () => void;
};

export const PicturesContext = createContext<PicturesApi | null>(null);

export function usePictures(): PicturesApi {
  const value = use(PicturesContext);
  if (!value) throw new Error('usePictures needs the Editor above it');
  return value;
}

/** The key of a card's notice. */
export const noteKey = (party: number, stepId: string) => `${party} ${stepId}`;

/** The address a thumbnail shows: the local file, else the stored one; null while not stored. */
export function thumbSource(picture: KnownPicture): string | null {
  return picture.local ?? (picture.stored ? picture.thumbUrl : null);
}

/** The large picture's address, as [thumbSource]. */
export function largeSource(picture: KnownPicture): string | null {
  return picture.local ?? (picture.stored ? picture.url : null);
}

/** Said in place of a picture the worker has not stored yet (plan 5.1, AI wording). */
export const PICTURE_PENDING = '그림을 올리는 중';

/** A card's notice: why it lost its picture, with 다시 실행 after an undo (direction.md 32.10). */
export function PictureNoteLine({ note, onRedo }: { note: PictureNote; onRedo: () => void }) {
  return (
    <p className="picture-note">
      {PICTURE_NOTES[note]}
      {note === 'undo' && (
        <>
          {' '}
          <button type="button" className="picture-note-redo" onClick={onRedo}>
            다시 실행
          </button>
        </>
      )}
    </p>
  );
}

/**
 * A closed card's picture (direction.md 37.2): a fixed-size thumbnail that is not a control (the
 * card's band opens the card), and the card's notice. Nothing for a card with neither.
 */
export function ClosedCardPicture({ party, step }: { party: number; step: CardStep }) {
  const pictures = usePictures();
  const known = step.picture ? pictures.picture(step.picture.id) : undefined;
  const note = pictures.note(party, step.id);
  const source = known ? thumbSource(known) : null;
  return (
    <>
      {known && (
        <span className="picture-thumb">
          {source === null ? (
            <span className="picture-pending">{PICTURE_PENDING}</span>
          ) : (
            <img src={source} alt={pictureAlt(step)} loading="lazy" />
          )}
        </span>
      )}
      {note && <PictureNoteLine note={note} onRedo={pictures.redo} />}
    </>
  );
}

/**
 * 「그림 실패」 after a closed card's band, while its picture is one the worker gave up on
 * (direction.md 32.10, from 2026-12-24); the open card's slot says why. Nothing otherwise.
 */
export function GivenUpTag({ step }: { step: CardStep }) {
  const pictures = usePictures();
  // The load takes the given-up ID off the card, so only [givenUp] remembers it. A new pick ends
  // it (and so any later 지우기); a save keeps it (design, 2027-01-02).
  const known = step.picture ? pictures.picture(step.picture.id) : undefined;
  if (known || !pictures.givenUp(step.id)) return null;
  return (
    <Tag tone="warn" look="soft" size="s">
      그림 실패
    </Tag>
  );
}
