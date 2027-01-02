import { useEffect, useId, useRef, useState } from 'react';
import { type CardStep, uploadCardPicture } from '../../api';
import { setPicture } from '../../tactic/editor/edit';
import { browserCanvas } from '../../tactic/editor/pictureCanvas';
import {
  GIVEN_UP_PICTURE,
  pictureAlt,
  pictureErrorText,
  scalePicture,
  UNREADABLE_PICTURE,
} from '../../tactic/editor/pictures';
import { Dialog } from '../Dialog';
import { useEditor } from './EditorContext';
import {
  type KnownPicture,
  largeSource,
  PICTURE_PENDING,
  PictureNoteLine,
  thumbSource,
  usePictures,
} from './PicturesContext';

/** The types the picker offers; the server checks the bytes again (plan 4). */
const ACCEPT = 'image/png,image/jpeg,image/webp';

/** The data-focus key of a card's "그림 등록" (and of 다시 고르기 in its place). */
export const pictureAddFocus = (stepId: string) => `picture-add-${stepId}`;
const pictureThumbFocus = (stepId: string) => `picture-thumb-${stepId}`;
const pictureChangeFocus = (stepId: string) => `picture-change-${stepId}`;
const pictureDialogChangeFocus = (stepId: string) => `picture-dialog-change-${stepId}`;

type Upload =
  | { kind: 'idle' }
  | { kind: 'uploading'; preview: string; controller: AbortController }
  | { kind: 'failed'; reason: string };

/**
 * The chosen card's picture (plan 2026-12-08-card-pictures, 4 and 5; direction.md 32.10): one
 * dotted slot of one size in four states (empty, uploading, failed, registered), a hidden file
 * picker, Ctrl+V while the card is chosen, and the large picture in a dialog with 바꾸기 and 지우기.
 * The file is scaled down here and its ID goes on the card when the upload answers; the local file
 * is shown at once. Under the slot, the card's notice when an undo or a load took its picture off.
 */
export function PictureField({ party, step }: { party: number; step: CardStep }) {
  const { edit, focusLater, announce, locked } = useEditor();
  const pictures = usePictures();
  const labelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const thumb = useRef<HTMLButtonElement>(null);
  const [upload, setUpload] = useState<Upload>({ kind: 'idle' });
  const [viewing, setViewing] = useState(false);
  const known = step.picture ? pictures.picture(step.picture.id) : undefined;
  const removedReason = pictures.removedReason(step.id);
  // The admin's line says it, so the generic "지워진 그림" note would say it twice.
  const rawNote = pictures.note(party, step.id);
  const note = removedReason !== undefined && rawNote === 'removed' ? undefined : rawNote;
  const alt = pictureAlt(step);

  // The latest [send] for the paste listener, which is added once per card.
  const send = useRef<(file: File) => void>(() => {});
  send.current = (file) => {
    if (locked || upload.kind === 'uploading') return;
    void start(file);
  };

  // The slot's controls unmount while it uploads: when the upload ends, the focus goes to the
  // control that is there then (the dialog's 바꾸기 if the dialog is open).
  const viewingNow = useRef(false);
  viewingNow.current = viewing;
  function focusAfter(key: string) {
    focusLater(viewingNow.current ? pictureDialogChangeFocus(step.id) : key);
  }

  async function start(file: File) {
    const controller = new AbortController();
    const preview = URL.createObjectURL(file);
    setUpload({ kind: 'uploading', preview, controller });
    let scaled: Awaited<ReturnType<typeof scalePicture>>;
    try {
      scaled = await scalePicture(file, browserCanvas);
    } catch {
      URL.revokeObjectURL(preview);
      if (!controller.signal.aborted) {
        setUpload({ kind: 'failed', reason: UNREADABLE_PICTURE });
        focusAfter(known ? pictureChangeFocus(step.id) : pictureAddFocus(step.id));
      }
      return;
    }
    if (controller.signal.aborted) {
      URL.revokeObjectURL(preview);
      return;
    }
    // What the editor keeps showing is the scaled picture (what is sent), not the original file.
    const local = URL.createObjectURL(scaled.blob);
    URL.revokeObjectURL(preview);
    setUpload({ kind: 'uploading', preview: local, controller });
    try {
      const answer = await uploadCardPicture(
        pictures.publicId,
        scaled.blob,
        scaled.name,
        controller.signal,
      );
      // A cancel that came as the answer did is a cancel.
      if (controller.signal.aborted) {
        URL.revokeObjectURL(local);
        return;
      }
      const { id, ...stored } = answer;
      pictures.add(id, { ...stored, local });
      pictures.picked(step.id);
      // The picture belongs to the step: an upload that lands after its card was closed still
      // goes on that card.
      edit((now) => setPicture(now, party, step.id, { id }));
      setUpload({ kind: 'idle' });
      announce('그림을 등록했습니다.');
      focusAfter(pictureThumbFocus(step.id));
    } catch (error: unknown) {
      URL.revokeObjectURL(local);
      if (controller.signal.aborted) return;
      setUpload({ kind: 'failed', reason: pictureErrorText(error) });
      // A failed replace leaves the slot registered, with no 다시 고르기: 바꾸기 is the way again.
      focusAfter(known ? pictureChangeFocus(step.id) : pictureAddFocus(step.id));
    }
  }

  function cancel() {
    if (upload.kind !== 'uploading') return;
    upload.controller.abort();
    URL.revokeObjectURL(upload.preview);
    setUpload({ kind: 'idle' });
    focusLater(pictureAddFocus(step.id));
  }

  function remove() {
    setViewing(false);
    setUpload((now) => (now.kind === 'failed' ? { kind: 'idle' } : now));
    edit((now) => setPicture(now, party, step.id, null));
    announce('그림을 지웠습니다.');
    focusLater(pictureAddFocus(step.id));
  }

  const pick = () => input.current?.click();

  // Ctrl+V on the chosen card (32.10): a picture on the clipboard is taken as if picked. Another
  // window's paste (a dialog) is that window's, and a hidden party's chosen card takes none.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('dialog') || root.current?.closest('[hidden]')) return;
      // Text pasted into a field (the memo, the title) stays that field's.
      if (target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) {
        if (hasText(event.clipboardData)) return;
      }
      const file = pastedPicture(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      send.current(file);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  // A failed upload on a registered card is a failed replace: the slot stays registered and its
  // reason shows under the row. Only a failed first upload gives the failed slot, and so does a
  // draft's picture the worker gave up on (plan 5.1), until the next pick.
  const givenUp = upload.kind === 'idle' && !known && pictures.givenUp(step.id);
  const failedFirst = (upload.kind === 'failed' && !known) || givenUp;
  const failedReason = upload.kind === 'failed' ? upload.reason : GIVEN_UP_PICTURE;
  const failedReplace = upload.kind === 'failed' && known ? upload.reason : null;
  const state =
    upload.kind === 'uploading'
      ? 'is-uploading'
      : failedFirst
        ? 'is-failed'
        : known
          ? 'is-registered'
          : 'is-empty';
  const hint = pasteHint();
  const source = known ? thumbSource(known) : null;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend would not sit above it alike
    <div ref={root} className="field picture-field" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="field-label">
        그림
      </span>
      <div className="picture-row">
        <div className={`picture-slot ${state}`}>
          {upload.kind === 'uploading' ? (
            <>
              <img className="picture-preview" src={upload.preview} alt="" />
              <progress className="picture-progress" aria-label="그림 올리는 중" />
            </>
          ) : failedFirst ? (
            <button
              type="button"
              className="picture-add"
              data-focus={pictureAddFocus(step.id)}
              onClick={pick}
            >
              다시 고르기
            </button>
          ) : known ? (
            <button
              type="button"
              ref={thumb}
              className="picture-open"
              data-focus={pictureThumbFocus(step.id)}
              aria-haspopup="dialog"
              onClick={() => setViewing(true)}
            >
              {source === null ? (
                <span className="picture-pending">
                  {PICTURE_PENDING}
                  <span className="visually-hidden">, {alt}</span>
                </span>
              ) : (
                <img src={source} alt={alt} />
              )}
              <MagnifierMark />
            </button>
          ) : (
            <button
              type="button"
              className="picture-add"
              data-focus={pictureAddFocus(step.id)}
              onClick={pick}
            >
              그림 등록
              {hint && <span className="picture-hint">{hint}</span>}
            </button>
          )}
        </div>
        {upload.kind === 'uploading' ? (
          <div className="picture-tools">
            <button type="button" className="tool-button" onClick={cancel}>
              취소
            </button>
          </div>
        ) : failedFirst ? (
          // Announced only for a failure in this visit; a given-up picture's reason, there on
          // load, is plain text (direction.md 32.10, from 2026-12-24).
          <p className="picture-reason" role={upload.kind === 'failed' ? 'alert' : undefined}>
            {failedReason}
          </p>
        ) : (
          known && (
            <div className="picture-tools">
              <button
                type="button"
                className="tool-button"
                data-focus={pictureChangeFocus(step.id)}
                onClick={pick}
              >
                바꾸기
              </button>
              <button type="button" className="picture-remove" onClick={remove}>
                지우기
              </button>
            </div>
          )
        )}
      </div>
      {failedReplace && (
        <p className="picture-reason" role="alert">
          {failedReplace}
        </p>
      )}
      {removedReason !== undefined && !known && (
        <p className="picture-reason is-removed">
          관리자가 이 카드의 그림을 지웠습니다. 지운 이유: {removedReason}
        </p>
      )}
      {note && <PictureNoteLine note={note} onRedo={pictures.redo} />}
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // The same file picked again must fire a change too.
          event.currentTarget.value = '';
          if (file) send.current(file);
        }}
      />
      {viewing && known && (
        <PictureDialog
          picture={known}
          alt={alt}
          onClose={() => setViewing(false)}
          onChange={() => {
            setViewing(false);
            pick();
          }}
          onRemove={remove}
          changeFocus={pictureDialogChangeFocus(step.id)}
          returnFocus={thumb}
        />
      )}
    </div>
  );
}

/**
 * The slot's paste hint (32.10): Ctrl+V, ⌘V on an Apple platform, and none where the pointer is a
 * touch with no hover (nothing to paste with).
 */
function pasteHint(): string | null {
  if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return null;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad|ios/i.test(platform) ? '⌘V로 붙여넣기' : 'Ctrl+V로 붙여넣기';
}

/** True when [data] carries plain text: a paste into a text field then belongs to the field. */
const hasText = (data: DataTransfer | null) => Array.from(data?.types ?? []).includes('text/plain');

/** The first picture file on the clipboard, if any. */
function pastedPicture(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const file of Array.from(data.files ?? [])) {
    if (file.type.startsWith('image/')) return file;
  }
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) return item.getAsFile();
  }
  return null;
}

/** The magnifier on the thumbnail's corner: it opens the large picture (32.10). */
function MagnifierMark() {
  return (
    <span className="picture-magnifier">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M9 9l3.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/**
 * The large picture (plan 5.2): fitted to the window, no zoom; Esc, the close button and the
 * backdrop close it, the focus back on the thumbnail. 바꾸기 and 지우기 as on the card.
 */
function PictureDialog({
  picture,
  alt,
  onClose,
  onChange,
  onRemove,
  changeFocus,
  returnFocus,
}: {
  picture: KnownPicture;
  alt: string;
  onClose: () => void;
  onChange: () => void;
  onRemove: () => void;
  changeFocus: string;
  returnFocus: React.RefObject<HTMLElement | null>;
}) {
  const source = largeSource(picture);
  return (
    <Dialog
      title="카드 그림"
      closeButton
      className="picture-dialog"
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <div className="picture-large">
        {source === null ? (
          <p className="picture-pending">{PICTURE_PENDING}</p>
        ) : (
          <img src={source} alt={alt} width={picture.width} height={picture.height} />
        )}
      </div>
      <p className="dialog-actions">
        <button type="button" className="tool-button" data-focus={changeFocus} onClick={onChange}>
          바꾸기
        </button>
        <button type="button" className="tool-button danger" onClick={onRemove}>
          지우기
        </button>
      </p>
    </Dialog>
  );
}
