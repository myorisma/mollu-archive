import { ApiError, type CardStep, type PictureRemoval, type TacticContent } from '../../api';
import { errorMessage } from '../../errorMessages';
import { timingText } from '../format';
import { setPicture } from './edit';

// The card pictures of the editor (plan 2026-12-08-card-pictures; direction.md 32.10): the client
// downscale before the upload (section 4), the upload's error words, and the pictures the server no
// longer has, dropped from the cards on load and on undo or redo (section 3.1).

/** The stored picture's long side (plan 4): the screen sends nothing larger. */
export const PICTURE_LONG_SIDE = 1600;

/** [width] × [height] with the long side at most [max], the ratio kept; a picture that fits stays. */
export function fitSize(
  width: number,
  height: number,
  max = PICTURE_LONG_SIDE,
): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const scale = max / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The decoder and the canvas the downscale draws with: the browser's ([browserCanvas]) or a test's. */
export type PictureCanvas = {
  decode(
    file: Blob,
  ): Promise<{ width: number; height: number; source: CanvasImageSource; close?: () => void }>;
  /** The source drawn at [width] × [height], encoded as [type]; null when the canvas cannot. */
  encode(
    source: CanvasImageSource,
    width: number,
    height: number,
    type: string,
    quality?: number,
  ): Promise<Blob | null>;
};

/** The largest lossless picture sent; the server refuses more than 8 MiB (plan 4). */
const MAX_LOSSLESS_BYTES = 8 * 1024 * 1024;

/** The quality of the lossy fallback for a picture over [MAX_LOSSLESS_BYTES]. */
const LOSSY_QUALITY = 0.92;

/** A picture ready to send: lossless, the long side at most [PICTURE_LONG_SIDE]. */
export type ScaledPicture = { blob: Blob; width: number; height: number; name: string };

/**
 * Whether [blob] is a lossless WebP: its first chunk is `VP8L`. A browser that cannot encode WebP
 * gives a PNG for it, and one may encode quality 1 lossy (`VP8 `): neither is taken.
 */
async function isLosslessWebp(blob: Blob): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text.startsWith('RIFF') && text.slice(8, 16) === 'WEBPVP8L';
}

/**
 * [file] drawn with the long side at most 1600 and encoded lossless (plan 4 "Client side first"):
 * WebP lossless where the browser makes it, else PNG. The server's encode is then the only lossy
 * pass. It trusts none of this and checks everything again.
 *
 * @throws when the file is not a picture the browser can read.
 */
export async function scalePicture(file: Blob, canvas: PictureCanvas): Promise<ScaledPicture> {
  const decoded = await canvas.decode(file);
  try {
    const { width, height } = fitSize(decoded.width, decoded.height);
    // Chromium encodes quality 1 as lossless WebP.
    const webp = await canvas.encode(decoded.source, width, height, 'image/webp', 1);
    let lossless: ScaledPicture;
    if (webp && webp.type === 'image/webp' && (await isLosslessWebp(webp))) {
      lossless = { blob: webp, width, height, name: 'picture.webp' };
    } else {
      const png = await canvas.encode(decoded.source, width, height, 'image/png');
      if (!png) throw new Error('The canvas gave no picture.');
      lossless = { blob: png, width, height, name: 'picture.png' };
    }
    if (lossless.blob.size <= MAX_LOSSLESS_BYTES) return lossless;
    // AI pick: a lossless picture over the server's 8 MiB would be refused (pictureTooLarge), so a
    // lossy one at quality 0.92 is sent instead: WebP where the browser makes it, else JPEG.
    const lossyWebp = await canvas.encode(
      decoded.source,
      width,
      height,
      'image/webp',
      LOSSY_QUALITY,
    );
    if (lossyWebp?.type === 'image/webp') {
      return { blob: lossyWebp, width, height, name: 'picture.webp' };
    }
    const jpeg = await canvas.encode(decoded.source, width, height, 'image/jpeg', LOSSY_QUALITY);
    return jpeg ? { blob: jpeg, width, height, name: 'picture.jpg' } : lossless;
  } finally {
    decoded.close?.();
  }
}

/** The upload's refusal codes (spec 8, `POST /tactics/{publicId}/pictures`). */
export const PICTURE_CODES = [
  'pictureTooLarge',
  'picturePixels',
  'pictureFormat',
  'pictureQuota',
  'pictureHourly',
  'pictureBusy',
] as const;
export type PictureCode = (typeof PICTURE_CODES)[number];

/** What the slot says for each code (AI wording). The server's English detail is never shown. */
const PICTURE_MESSAGES: Record<PictureCode, string> = {
  pictureTooLarge: '그림 파일이 너무 큽니다. 8MB 이하의 그림을 골라 주세요.',
  picturePixels: '그림의 화소가 너무 많습니다. 더 작은 그림을 골라 주세요.',
  pictureFormat: '읽을 수 없는 그림입니다. JPEG, PNG, WebP 그림을 골라 주세요.',
  pictureQuota:
    '저장하지 않은 그림이 너무 많습니다. 카드에 넣은 그림을 저장하면 더 올릴 수 있습니다. 그래도 안 되면 하루쯤 뒤에 다시 올려 주세요.',
  pictureHourly: '한 시간에 올릴 수 있는 그림 수를 넘었습니다. 잠시 뒤 다시 올려 주세요.',
  pictureBusy: '다른 그림을 처리하는 중입니다. 잠시 뒤 다시 올려 주세요.',
};

/** A file the browser itself cannot read: the same words as the server's `pictureFormat`. */
export const UNREADABLE_PICTURE = PICTURE_MESSAGES.pictureFormat;

/**
 * The failed slot's reason for a picture the draft names that the server no longer has: the
 * worker gave up storing it (plan 5.1). AI wording.
 */
export const GIVEN_UP_PICTURE = '그림을 저장하지 못했습니다. 다시 골라 주세요.';

/** The failed slot's reason for an upload that did not go through. */
export function pictureErrorText(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.code !== null &&
    Object.hasOwn(PICTURE_MESSAGES, error.code)
  ) {
    return PICTURE_MESSAGES[error.code as PictureCode];
  }
  return errorMessage(error, '그림을 올리지 못했습니다.');
}

/** The picture's alt, from its card (plan 5.1, AI pick): "카드 그림 · 6.5", or "카드 그림". */
export function pictureAlt(step: CardStep): string {
  const shown = timingText(step.timing);
  return shown === null ? '카드 그림' : `카드 그림 · ${shown}`;
}

/** Why a card lost its picture, said on the card (direction.md 32.10). */
export type PictureNote = 'undo' | 'saved' | 'removed';

export const PICTURE_NOTES: Record<PictureNote, string> = {
  // An undo took it off: [다시 실행] puts it back.
  undo: '되돌리기로 이 카드의 그림이 빠졌습니다',
  // The undo crossed the save that deleted it: it cannot come back.
  saved: '저장한 뒤 지운 그림이라 되살릴 수 없어 이 카드에서 빠졌습니다',
  // On load, the server no longer has it (removed by an admin, or never stored). AI wording.
  removed: '지워진 그림이라 이 카드에서 빠졌습니다',
};

type CardPlace = { party: number; stepId: string };

function cards(content: TacticContent): (CardPlace & { card: CardStep })[] {
  return content.document.parties.flatMap((party, index) =>
    party.steps.flatMap((step) =>
      step.kind === 'card' ? [{ party: index, stepId: step.id, card: step }] : [],
    ),
  );
}

/**
 * The cards of [content] whose picture an admin removed, by step ID, with the reason (design
 * standard 60). Read from the saved content before the removed pictures are dropped from it.
 */
export function removedCards(
  content: TacticContent,
  removals: readonly PictureRemoval[] | null | undefined,
): ReadonlyMap<string, string> {
  const reasons = new Map<string, string>();
  for (const removal of removals ?? []) {
    for (const id of removal.pictureIds) reasons.set(id, removal.reason);
  }
  const byStep = new Map<string, string>();
  for (const { stepId, card } of cards(content)) {
    const reason = card.picture ? reasons.get(card.picture.id) : undefined;
    if (reason !== undefined) byStep.set(stepId, reason);
  }
  return byStep;
}

/** Every picture ID on the cards of [content]. */
export function pictureIds(content: TacticContent): Set<string> {
  const ids = new Set<string>();
  for (const { card } of cards(content)) if (card.picture) ids.add(card.picture.id);
  return ids;
}

/**
 * [content] without the pictures that are not [live], and the cards that lost one (plan 3.1, "a
 * removed ID counts as no picture"). The same content when nothing is dropped.
 */
export function dropGonePictures(
  content: TacticContent,
  live: (id: string) => boolean,
): { content: TacticContent; dropped: (CardPlace & { id: string })[] } {
  const dropped: (CardPlace & { id: string })[] = [];
  let next = content;
  for (const { party, stepId, card } of cards(content)) {
    if (!card.picture || live(card.picture.id)) continue;
    dropped.push({ party, stepId, id: card.picture.id });
    next = setPicture(next, party, stepId, null);
  }
  return { content: next, dropped };
}

/** The cards that have a picture in [from] and none in [to]: what an undo from [from] takes off. */
export function picturesTakenOff(from: TacticContent, to: TacticContent): CardPlace[] {
  const now = new Map(cards(to).map((each) => [`${each.party} ${each.stepId}`, each.card]));
  return cards(from)
    .filter(({ party, stepId, card }) => {
      const after = now.get(`${party} ${stepId}`);
      return card.picture != null && after !== undefined && after.picture == null;
    })
    .map(({ party, stepId }) => ({ party, stepId }));
}
