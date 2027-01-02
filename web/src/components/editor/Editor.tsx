import {
  use,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';

import { useAccount, useWriteSuspension } from '../../account';
import {
  ApiError,
  type Boss,
  fetchBossGimmicks,
  fetchTacticForEdit,
  type Gimmick,
  type Member,
  type Season,
  type Student,
  type TacticContent,
  type TacticEditResponse,
  type Visibility,
} from '../../api';
import { errorMessage, hasCode, tooManyText } from '../../errorMessages';
import { Autosave, type ForeignWrite, type SavedOutcome } from '../../tactic/editor/autosave';
import {
  type DraftNotice,
  formationEmpty,
  locks,
  openingState,
} from '../../tactic/editor/draftReader';
import {
  addBlock,
  addParty,
  handParties,
  newId,
  removeParty,
  SLOTS,
  sameContent,
  setCover,
} from '../../tactic/editor/edit';
import {
  type FieldError,
  fieldParty,
  fieldPlace,
  problemsOf,
  ruleErrors,
  serverErrors,
  stillRefused,
} from '../../tactic/editor/fieldErrors';
import { describeEdit, EditHistory, type EditPlace } from '../../tactic/editor/history';
import { fitPartyKeys, removePartyKey } from '../../tactic/editor/partyKeys';
import {
  dropGonePictures,
  PICTURE_NOTES,
  type PictureNote,
  pictureIds,
  picturesTakenOff,
  removedCards,
} from '../../tactic/editor/pictures';
import {
  bossPictures,
  PREVIEW_WINDOW,
  type PreviewData,
  previewPath,
  previewWindowName,
} from '../../tactic/editor/preview';
import { sameStudentOf } from '../../tactic/editor/rules';
import { WriteQueue } from '../../tactic/editor/writeQueue';
import { defaultPartyName, noticeClockText, partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { TacticNames } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { ConfirmDialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { useIcons } from '../GameIcons';
import { ShareIcon } from '../icons';
import { PopupButton, usePopupWindow } from '../PopupButton';
import { ShareDialog } from '../ShareDialog';
import { SkipLink, SkipSlot } from '../SiteFrameParts';
import { SuspensionNotice } from '../SuspensionNotice';
import { useToast } from '../Toast';
import { PartyTabs, partyPanelId, partyTabId } from '../tactic/PartyTabs';
import { PictureRemovalNotice } from '../tactic/PictureRemovalNotice';
import { blockWords } from './BlockTools';
import { BossLine } from './BossLine';
import { CoverPanel } from './CoverPanel';
import { type EditorApi, EditorContext, errorsAt, FieldErrors } from './EditorContext';
import { clearTimeFocus, startHpFocus } from './FixedDivider';
import { specFocus } from './GrowthTable';
import { LeaveGuard } from './LeaveGuard';
import { Palette } from './Palette';
import { PartySetup } from './PartySetup';
import { type KnownPicture, noteKey, type PicturesApi, PicturesContext } from './PicturesContext';
import { revealStep } from './revealStep';
import { SaveState } from './SaveState';
import { ShortcutsMenu } from './ShortcutsMenu';
import { cardWords, StepsEditor, stepFocus, timingFocus } from './StepsEditor';
import { slotWords } from './StudentAddPanel';
import { PaletteDrag, type PaletteDropTarget } from './stepsDrag';
import { useOwned } from './useOwned';
import { usePreviewSender } from './usePreviewSender';

/** What the editor needs from the server before it opens (plan step 8, sections 4.8 and 4.9). */
export type EditorData = {
  tactic: TacticEditResponse;
  students: readonly Student[];
  bosses: readonly Boss[];
  seasons: readonly Season[];
  commonGimmicks: readonly Gimmick[];
  bossGimmicks: readonly Gimmick[];
};

/**
 * The title field's hint: a title left empty is saved as "{boss name} 택틱" (spec 8), the boss
 * being the one in the editor at the save.
 */
export function untitledHint(bossName: string | undefined): string {
  return bossName === undefined
    ? "비우면 '보스 이름 택틱'으로 저장됩니다."
    : `비우면 '${bossName} 택틱'으로 저장됩니다.`;
}

/** Why the editor is gone: the server says the tactic is not ours or gone. */
export type EditorGone = 'notAuthor' | 'notFound';

/**
 * The answer of the last save that stays under the bar; the done ones and a failed one are toasts
 * (65.5), a failed one until the next save or discard takes it away.
 */
type SaveResult =
  | { kind: 'rejected'; errors: FieldError[]; sent: TacticContent }
  /** Someone else's write met: [by] says whether they saved or only changed the draft. */
  | { kind: 'conflict'; by: ForeignWrite; reloadError?: string }
  /** [retryAfter]: over the write limits (429), the seconds to wait. */
  | { kind: 'failed'; retryAfter?: number }
  | null;

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** A gimmick as the names hold it: a switched-off one says so after its name (plan 4.9). */
function gimmickName(gimmick: Gimmick) {
  return {
    id: gimmick.id,
    name: gimmick.active ? gimmick.name : `${gimmick.name} (사용 안 함)`,
    playerAction: gimmick.playerAction,
    arrowBefore: gimmick.arrowBefore,
    studentTarget: gimmick.studentTarget,
  };
}

/** The data-focus key of the draft notice (direction.md 5.8 "Draft notice"). */
const DRAFT_NOTICE = 'draft-notice';

/** The hint of an off 저장 when nothing is unsaved (direction.md 29.1). */
export const NOTHING_TO_SAVE = '저장할 편집 내용이 없습니다.';

/** The data-focus key of the conflict panel's "다시 불러오기". */
const CONFLICT_RELOAD = 'conflict-reload';

/** The data-focus key of the panel that lists why a save was rejected. */
const REJECTED_PANEL = 'rejected-panel';

/** The key that focusLater gives for "the first error shown": the problems link's target. */
const FIRST_ERROR = '@first-error';

/** How long a block put in by a digit key shows its ring (direction.md 29.8). */
const FLASH_MS = 1200;

/**
 * A field the keys leave alone (direction.md 29.8): there the browser's own undo stays and a digit
 * is typed. Buttons, checkboxes and the like are not text fields.
 */
export function isTextField(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  if (!(target instanceof HTMLInputElement)) return false;
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(
    target.type,
  );
}

/** The first error shown that is not a growth table cell's: those are gone to at their cell. */
function firstShownError(selector: string): HTMLElement | undefined {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  return all.find((each) => !each.closest('.growth-table'));
}

const NO_REMOVED: ReadonlyMap<string, string> = new Map();
const NO_NOTES: ReadonlyMap<string, PictureNote> = new Map();
const NO_STEPS: ReadonlySet<string> = new Set();

/** The pictures of an edit answer, by ID: those the server still has (plan 3.1). */
const knownPictures = (response: TacticEditResponse): ReadonlyMap<string, KnownPicture> =>
  new Map(Object.entries(response.pictures));

/**
 * [state] without the pictures the server no longer has (plan 2026-12-08-card-pictures, 3.1): the
 * saved content, the edited one and the offered draft, each the same object as before where they
 * were one. [notes] names the edited cards that lost one the saved content names too. A picture
 * only the draft names was an upload the worker gave up on (plan 5.1): its card's step ID is in
 * [givenUp], and its slot shows the failed state until the next pick.
 */
function withoutGonePictures(
  state: ReturnType<typeof openingState>,
  pictures: ReadonlyMap<string, KnownPicture>,
): ReturnType<typeof openingState> & {
  notes: ReadonlyMap<string, PictureNote>;
  givenUp: ReadonlySet<string>;
} {
  const live = (id: string) => pictures.has(id);
  const inSaved = pictureIds(state.saved);
  const saved = dropGonePictures(state.saved, live).content;
  const edited = dropGonePictures(state.edited, live);
  const editedContent = state.edited === state.saved ? saved : edited.content;
  const givenUp = new Set<string>();
  const draftOf = (draft: TacticContent) => {
    const dropped = dropGonePictures(draft, live);
    for (const each of dropped.dropped) if (!inSaved.has(each.id)) givenUp.add(each.stepId);
    return draft === state.edited ? editedContent : dropped.content;
  };
  const notice: DraftNotice =
    state.notice?.kind === 'offer' || state.notice?.kind === 'continuing'
      ? { ...state.notice, draft: draftOf(state.notice.draft) }
      : state.notice;
  const notes = new Map(
    edited.dropped
      .filter((each) => inSaved.has(each.id))
      .map((each) => [noteKey(each.party, each.stepId), 'removed' as const]),
  );
  return {
    saved,
    edited: editedContent,
    notice,
    notes: notes.size > 0 ? notes : NO_NOTES,
    givenUp: givenUp.size > 0 ? givenUp : NO_STEPS,
  };
}

/**
 * The tactic editor (plan step 8, section 4; direction.md 5.8): the bar with the title and the save,
 * the boss line, the cover, and the palette beside the party's setup and cards (the delete is at the
 * read screen's end, direction.md 29.7). It holds the saved content and the edited one; "바뀜" is
 * the two compared as trees. The writes go through the automatic draft (plan step 9, 4.3), one at a
 * time, and the save's answer shows as plan step 8, 4.5 says. It always opens the saved content; a
 * draft that differs is offered above it, and until the author answers the editor is locked (spec
 * 6.1, 14 item 79).
 */
export function Editor({
  data,
  videoUrl,
  handed,
  onGone,
}: {
  data: EditorData;
  /** A reference video from the new tactic screen, put in as an edit not saved yet (4.2). */
  videoUrl?: string;
  /** A composition's parties from 보스 통계 (spec 11.2), put in as an edit not saved yet. */
  handed?: Member[][];
  onGone: (why: EditorGone) => void;
}) {
  const { account, setSessionEnded } = useAccount();
  const { owned, ask: askOwned } = useOwned();
  /** The server refuses the member's writes (spec 11.3): nothing is sent (design standard 59.5). */
  const suspended = useWriteSuspension() !== null;
  const suspensionId = useId();
  const publicId = data.tactic.publicId;
  const [queue] = useState(() => new WriteQueue(data.tactic.revision));
  const subscribe = useCallback((listener: () => void) => queue.subscribe(listener), [queue]);
  const busy = useSyncExternalStore(subscribe, () => queue.busy);

  const [opening] = useState(() =>
    withoutGonePictures(openingState(data.tactic), knownPictures(data.tactic)),
  );
  /** The card pictures the server has, and those uploaded here (plan 3.1, 5.1). */
  const [known, setKnown] = useState(() => knownPictures(data.tactic));
  // The local files' object URLs are freed with the editor, and when a reload replaces the pictures.
  const knownNow = useRef(known);
  knownNow.current = known;
  useEffect(
    () => () => {
      for (const each of knownNow.current.values()) if (each.local) URL.revokeObjectURL(each.local);
    },
    [],
  );
  /** The pictures a save deleted: an undo that brings one back cannot keep it (plan 3.4). */
  const [deletedBySave] = useState(() => new Set<string>());
  /** Why cards lost their pictures, until the next edit (direction.md 32.10). */
  const [notes, setNotes] = useState(opening.notes);
  /**
   * The admin's removals still told to the author, and the cards they took a picture from (design
   * standard 60): it ends when a save lands, a card's own line when a new picture is set.
   */
  const [removals, setRemovals] = useState(() => data.tactic.pictureRemovals ?? []);
  const [removedAt, setRemovedAt] = useState(() =>
    removedCards(data.tactic.tactic, data.tactic.pictureRemovals),
  );
  /** The cards whose draft picture the worker gave up on, by step ID, until the next pick (5.1). */
  const [givenUp, setGivenUp] = useState(opening.givenUp);
  const [saved, setSaved] = useState(opening.saved);
  // The hand-over only on an editor that accepts edits: a locked one has none (spec 6.1).
  const [edited, setEdited] = useState(() => {
    if (locks(opening.notice)) return opening.edited;
    const withVideo =
      videoUrl && opening.edited.videoUrl == null
        ? setCover(opening.edited, 'videoUrl', videoUrl)
        : opening.edited;
    return handed ? handParties(withVideo, handed) : withVideo;
  });
  const [notice, setNotice] = useState<DraftNotice>(opening.notice);
  const locked = locks(notice);
  // The backstop of the lock, which does not depend on `inert`: edit() and the drop read it.
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const skipSlot = use(SkipSlot);
  /** A "버리기" is on its way: what a 409 check finds is the discard's to show. */
  const discarding = useRef(false);
  /**
   * A save landed with [stored]: the pictures it no longer names are forgotten, and those it
   * deleted, not the removed ones it [dropped], are marked so. Set below.
   */
  const savedOver = useRef<(stored: TacticContent, dropped?: readonly string[]) => void>(() => {});
  /** Shows a landed save; set below, once what it uses is there. */
  const applySaved = useRef<(outcome: SavedOutcome) => void>(() => {});
  const noticeRef = useRef<HTMLElement>(null);
  /** A press on the locked editor: the notice says what to do first. */
  const [hint, setHint] = useState(false);
  /** Why the last "버리기" failed, as its error toast says it (65.5); null while it did not. */
  const [discardError, setDiscardError] = useState<string | null>(null);
  /** The read after another writer's write failed: the notice offers only "다시 불러오기". */
  const [rereadError, setRereadError] = useState<string | null>(null);
  /** When the saved content was saved: the bar shows it while nothing is unsaved (5.8). */
  const [savedAt, setSavedAt] = useState<string | null>(data.tactic.updatedAt);
  const [generation, setGeneration] = useState(0);
  const [party, setParty] = useState(0);
  const [chosen, setChosen] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [chosenBlock, setChosenBlock] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult>(null);
  const toast = useToast();
  // A lasting toast tells about this editor: it goes when the editor closes (design, PR 688), and
  // an answer that comes back after that raises none.
  const lasting = useRef<(() => void)[]>([]);
  const closed = useRef(false);
  /** The undo's toast with 다시 실행 for a picture it took off: the next edit or undo takes it away. */
  const pictureToast = useRef<(() => void) | null>(null);
  const lastingToast = (text: string) => {
    if (!closed.current) lasting.current.push(toast('lasting', text));
  };
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      for (const dismiss of lasting.current) dismiss();
      pictureToast.current?.();
    };
  }, []);
  // A failed save and a failed 버리기 are error toasts (65.5 "From 2027-01-02"): each goes when
  // the next try, a discard or a reload clears its state, as the panel and the line did.
  const failedRetry = result?.kind === 'failed' ? (result.retryAfter ?? null) : undefined;
  useEffect(() => {
    if (failedRetry === undefined) return;
    return toast(
      'error',
      failedRetry === null
        ? '저장하지 못했습니다. 잠시 뒤 다시 저장해 주세요.'
        : `저장하지 못했습니다. ${tooManyText(failedRetry)}`,
    );
  }, [failedRetry, toast]);
  useEffect(() => {
    if (discardError !== null) return toast('error', discardError);
  }, [discardError, toast]);
  const [seasonCleared, setSeasonCleared] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<
    { kind: 'reload' } | { kind: 'discard' } | { kind: 'removeParty'; index: number } | null
  >(null);
  // The button that opened the confirm, named because WebKit does not focus a clicked one.
  const confirmOpener = useRef<HTMLElement | null>(null);
  const ask = (next: NonNullable<typeof confirming>, event: React.MouseEvent<HTMLElement>) => {
    confirmOpener.current = event.currentTarget;
    setConfirming(next);
  };
  /** Who may read the tactic, which the share window changes (plan step 11, section 3.4). */
  const [visibility, setVisibility] = useState<Visibility>(data.tactic.visibility);
  const [sharing, setSharing] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);

  // The automatic draft. Its callbacks change the screen and never move the focus: they may come
  // while the person types.
  const [autosave] = useState(() => {
    const made = new Autosave({
      publicId,
      queue,
      response: data.tactic,
      content: opening.edited,
      held: locks(opening.notice),
      onSynced: (content, at) => {
        // A discard shows what it found itself.
        if (discarding.current) return;
        savedOver.current(content);
        setSaved(content);
        setSavedAt(at);
        setNotice(null);
        setDiscardError(null);
      },
      // Before the snapshot stops saying "saving", so the bar never shows the saved edits as
      // unsaved for a render in between (direction.md 5.8).
      onSaved: (outcome) => applySaved.current(outcome),
      // While locked only a discard writes: it reads the tactic again instead of the panel.
      onConflict: (by) => {
        if (lockedRef.current) return;
        setResult({ kind: 'conflict', by });
        // The continuing notice goes while the panel speaks: a focus inside it would fall to the
        // page, so it goes to the panel's "다시 불러오기". Elsewhere the focus stays.
        const at = document.activeElement;
        if (at && noticeRef.current?.contains(at)) setFocusKey(CONFLICT_RELOAD);
      },
      onSessionEnded: setSessionEnded,
    });
    if (opening.notice?.kind === 'continuing') made.continueWith(opening.edited);
    return made;
  });
  const draft = useSyncExternalStore(autosave.subscribe, autosave.getSnapshot);
  useEffect(() => {
    // A suspended member's draft would be refused: it is never sent.
    if (suspended) return;
    autosave.start();
    return () => autosave.stop();
  }, [autosave, suspended]);
  useEffect(() => autosave.changed(edited), [autosave, edited]);
  const saving = busy || draft.saving;
  /** The notice's buttons wait while a save or a discard is on its way. */
  const noticeBusy = saving || draft.discarding;
  // The share goes after a write on its way, a save above all, so that what was just saved is
  // what goes public (plan step 11, 3.4). It changes no revision and so is not in the queue.
  const writesDone = useCallback(
    () =>
      new Promise<void>((resolve) => {
        const stops: (() => void)[] = [];
        const check = () => {
          if (queue.busy || autosave.getSnapshot().saving) return;
          for (const stop of stops.splice(0)) stop();
          resolve();
        };
        stops.push(queue.subscribe(check), autosave.subscribe(check));
        check();
      }),
    [queue, autosave],
  );
  const [bossGimmicks, setBossGimmicks] = useState<{
    key: string;
    list: readonly Gimmick[];
    failed?: boolean;
  }>({ key: data.tactic.tactic.bossKey, list: data.bossGimmicks });
  // Every gimmick seen, so a block of the boss before a boss change keeps its name.
  const [seen, setSeen] = useState<ReadonlyMap<number, Gimmick>>(
    () => new Map([...data.commonGimmicks, ...data.bossGimmicks].map((each) => [each.id, each])),
  );

  const students = useMemo(() => data.students.toSorted(byName), [data.students]);
  // The EX step tags the blocks may point at: the students' switched-on ones, which the palette
  // puts in, and the document's own, switched-off ones too (spec 6.2).
  const exTags = useMemo(
    () => [...data.tactic.exTags, ...data.students.flatMap((student) => student.exTags)],
    [data.tactic.exTags, data.students],
  );
  const names = useMemo(
    () => new TacticNames(data.students, [...seen.values()].map(gimmickName), exTags),
    [data.students, seen, exTags],
  );

  // What the preview window draws (plan 4.12-9): the edited content and its names, as the read
  // response would give them. A switched-off gimmick has no mark there, as on the read screen.
  const authorName = account.status === 'member' ? account.me.displayName : '';
  const icons = useIcons();
  const preview = useMemo<PreviewData>(() => {
    const boss = data.bosses.find((each) => each.key === edited.bossKey);
    const season = data.seasons.find((each) => each.id === edited.seasonId);
    return {
      content: edited,
      students: data.students,
      gimmicks: [...seen.values()].map(
        ({ id, name, playerAction, arrowBefore, studentTarget }) => ({
          id,
          name,
          playerAction,
          arrowBefore,
          studentTarget,
        }),
      ),
      exTags,
      boss: {
        key: edited.bossKey,
        name: boss?.name ?? '알 수 없는 보스',
        armorType: boss?.armorType ?? edited.armorType,
        subArmorType: boss?.subArmorType,
        ...bossPictures(boss, edited.difficulty, edited.terrain),
      },
      season: season
        ? {
            id: season.id,
            jpDisplay: season.jp?.display ?? null,
            globalDisplay: season.global?.display ?? null,
          }
        : null,
      authorName,
      icons,
      pictures: Object.fromEntries(
        [...known].map(([id, { local, ...picture }]) => [
          id,
          local ? { ...picture, url: local, thumbUrl: local, stored: true } : picture,
        ]),
      ),
    };
  }, [edited, data, seen, exTags, authorName, icons, known]);
  const previewChannel = usePreviewSender(preview);
  const previewAddress = previewPath(publicId, previewChannel);
  const openWindow = usePopupWindow('새 탭에서 미리보기 열기');

  function openPreview() {
    openWindow(previewAddress, previewWindowName(previewChannel), PREVIEW_WINDOW);
  }

  // The boss's gimmicks follow the boss conditions (plan 4.9).
  useEffect(() => {
    if (edited.bossKey === bossGimmicks.key) return;
    const key = edited.bossKey;
    const controller = new AbortController();
    fetchBossGimmicks(key, controller.signal)
      .then((list) => {
        setBossGimmicks({ key, list: list.gimmicks });
        setSeen(
          (now) => new Map([...now, ...list.gimmicks.map((each) => [each.id, each] as const)]),
        );
      })
      .catch(() => {
        // The names stay as they are; the targets offer no gimmick of the new boss, and the
        // palette says that the list did not come.
        if (!controller.signal.aborted) setBossGimmicks({ key, list: [], failed: true });
      });
    return () => controller.abort();
  }, [edited.bossKey, bossGimmicks.key]);

  // The focus moves of plan 6, after the render that made the element.
  useEffect(() => {
    if (focusKey === null) return;
    setFocusKey(null);
    const element =
      focusKey === FIRST_ERROR
        ? (firstShownError('.party-panel:not([hidden]) .field-error') ??
          firstShownError('.field-error'))
        : (document.querySelector<HTMLElement>(`dialog[open] [data-focus="${focusKey}"]`) ??
          document.querySelector<HTMLElement>(`[data-focus="${focusKey}"]`));
    element?.focus();
    // The panels of a refused write are far above the bar's buttons. Focusing scrolls only when the
    // focus moves, and in WebKit a button may have it still: a click there does not focus a button.
    if ([CONFLICT_RELOAD, REJECTED_PANEL].includes(focusKey)) {
      element?.scrollIntoView?.({ block: 'nearest' });
    }
    // WebKit stops the focus scroll at the input's edge: its message below stays out of the window.
    if (element?.classList.contains('clear-time-input')) {
      element.closest('.steps-closing')?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [focusKey]);

  const dirty = !sameContent(saved, edited);
  // Nothing to save (direction.md 29.1), unless the draft line asks for 저장 to check the server
  // again ("저장을 누르면 다시 확인합니다"): then 저장 stays on even with the saved content.
  const clean = !dirty && draft.draft.kind !== 'unmatched';
  const saveHintId = useId();
  const saveLook = useGameButton('final', { small: true, className: 'editor-save' });
  const hasUniqueItem = useMemo(() => {
    const items = new Map(data.students.map((student) => [student.id, student.hasUniqueItem]));
    return (studentId: number) => items.get(studentId) ?? true;
  }, [data.students]);
  const sameStudent = useMemo(() => sameStudentOf(data.students), [data.students]);
  const live = useMemo(
    () => ruleErrors(edited, hasUniqueItem, sameStudent),
    [edited, hasUniqueItem, sameStudent],
  );
  const errors = useMemo(
    () =>
      result?.kind === 'rejected'
        ? [...live, ...result.errors.filter((each) => stillRefused(each, result.sent, edited))]
        : live,
    [live, result, edited],
  );
  const problems = useMemo(() => problemsOf(live, errors.slice(live.length)), [live, errors]);

  // The content as the last edit left it, ahead of the render: each edit applies to it, so edits in
  // one event follow each other and the history sees what each one changed.
  const latestEdited = useRef(edited);
  latestEdited.current = edited;
  /** The edited content replaced, outside the history (a reload, a draft, a save's title). */
  const replaceEdited = useCallback((next: TacticContent) => {
    latestEdited.current = next;
    setEdited(next);
  }, []);

  savedOver.current = (stored, dropped = []) => {
    const now = pictureIds(stored);
    const gone = [...pictureIds(saved)].filter((id) => !now.has(id));
    for (const id of gone) if (!dropped.includes(id)) deletedBySave.add(id);
    gone.push(...dropped);
    if (gone.length === 0) return;
    // A picture the save deleted cannot come back: the undo's 다시 실행 goes.
    pictureToast.current?.();
    pictureToast.current = null;
    setKnown((map) => {
      const next = new Map(map);
      for (const id of gone) {
        const local = next.get(id)?.local;
        if (local) URL.revokeObjectURL(local);
        next.delete(id);
      }
      return next;
    });
  };

  applySaved.current = ({ content: stored, sent, updatedAt, dropped }) => {
    savedOver.current(stored, dropped);
    setSaved(stored);
    // An emptied title came back as "{boss name} 택틱" (spec 8): the field shows it, unless the
    // person has typed in it while the save was on its way.
    if (stored.title !== sent.title) {
      const now = latestEdited.current;
      if (now.title === sent.title) replaceEdited(setCover(now, 'title', stored.title));
    }
    // The removed pictures the server dropped come off the cards too, as on load (plan 3.1).
    if (dropped.length > 0) {
      const off = dropGonePictures(latestEdited.current, (id) => !dropped.includes(id));
      if (off.content !== latestEdited.current) replaceEdited(off.content);
      const lost = new Map(
        off.dropped.map((each) => [noteKey(each.party, each.stepId), 'removed' as const]),
      );
      setNotes(lost.size > 0 ? lost : NO_NOTES);
    }
    setRemovals([]);
    setRemovedAt(NO_REMOVED);
    setSavedAt(updatedAt);
    setNotice(null);
    setDiscardError(null);
    setResult(null);
    toast('done', '저장했습니다.');
  };

  // The undo history (direction.md 29.8): cleared when the content is replaced, kept on a save.
  const [history] = useState(() => new EditHistory());
  const [, setHistoryShown] = useState(0);
  const historyChanged = useCallback(() => setHistoryShown((now) => now + 1), []);
  useEffect(() => {
    void generation;
    history.clear();
    // The content was replaced: the undo's 다시 실행 has nothing left to put back.
    pictureToast.current?.();
    pictureToast.current = null;
    historyChanged();
  }, [generation, history, historyChanged]);
  /** Counts the visits to text fields: typing in one visit is one entry. */
  const typingVisit = useRef(0);
  useEffect(() => {
    const visited = (event: FocusEvent) => {
      if (isTextField(event.target)) typingVisit.current += 1;
    };
    document.addEventListener('focusin', visited);
    return () => document.removeEventListener('focusin', visited);
  }, []);
  const namesRef = useRef(names);
  namesRef.current = names;

  const edit = useCallback(
    (
      change: (content: TacticContent) => TacticContent,
      entry?: { label?: string; place?: EditPlace },
    ) => {
      if (lockedRef.current) return;
      const before = latestEdited.current;
      const after = change(before);
      if (after === before) return;
      latestEdited.current = after;
      setEdited(after);
      setNotes(NO_NOTES);
      pictureToast.current?.();
      pictureToast.current = null;
      const named = namesRef.current;
      const found = describeEdit(before, after, {
        block: (block) => blockWords(block, named),
        student: (id) => named.student(id).label,
      });
      const active = document.activeElement;
      history.record(before, after, {
        label: entry?.label ?? found.label,
        party: entry?.place ? entry.place.party : found.party,
        stepId: entry?.place ? entry.place.stepId : found.stepId,
        // A labelled edit is a press, whatever field has the focus by now.
        typing:
          entry?.label === undefined && isTextField(active)
            ? { visit: typingVisit.current, untilBlur: active.closest('.growth-table') !== null }
            : null,
        at: Date.now(),
      });
      historyChanged();
    },
    [history, historyChanged],
  );
  // A drop's move is applied here, and the draft hears of it before it may send again: the
  // content from before the drag is never sent at the drop.
  const dragging = useRef(false);
  const startDrag = useCallback(() => {
    dragging.current = true;
    autosave.setDragging(true);
  }, [autosave]);
  const finishDrag = useCallback(
    (change: ((content: TacticContent) => TacticContent) | null, entry?: { label?: string }) => {
      dragging.current = false;
      if (change && !lockedRef.current) {
        const next = change(latestEdited.current);
        edit(() => next, entry);
        autosave.changed(next);
      }
      autosave.setDragging(false);
    },
    [autosave, edit],
  );
  const [paletteDrops] = useState(() => new Map<number, PaletteDropTarget>());
  // The same words again are a new announcement: the region is emptied and they come back on the
  // next frame, as a screen reader may skip a string it has just said (VoiceOver does).
  const said = useRef('');
  const announce = useCallback((text: string) => {
    const again = said.current === text;
    said.current = text;
    if (!again) {
      setAnnouncement(text);
      return;
    }
    setAnnouncement('');
    requestAnimationFrame(() => {
      if (said.current === text) setAnnouncement(text);
    });
  }, []);
  const focusLater = useCallback((key: string) => setFocusKey(key), []);
  // Each party's key while the editor is open (partyKeys.ts): a count that changed some other way
  // (a reload, a draft) keeps the keys from the front and mints the rest.
  const mintedKeys = useRef(0);
  const mintKey = () => `party-${++mintedKeys.current}`;
  const [heldKeys, setPartyKeys] = useState(() =>
    fitPartyKeys([], edited.document.parties.length, mintKey),
  );
  const partyKeys = fitPartyKeys(heldKeys, edited.document.parties.length, mintKey);
  if (partyKeys !== heldKeys) setPartyKeys(partyKeys);
  // The keys each shown content had, for 실행 취소 and 다시 실행 to bring back with it: fitted from
  // the front, a party brought back before the others would take its neighbour's key.
  const [keysOfContent] = useState(() => new WeakMap<TacticContent, readonly string[]>());
  keysOfContent.set(edited, partyKeys);
  // The folded "학생 상세 스펙" tables, by party key: a removed party's neighbour keeps its own.
  const [foldedSpecs, setFoldedSpecs] = useState<ReadonlySet<string>>(() => new Set());
  const specFolded = useCallback(
    (at: number) => foldedSpecs.has(partyKeys[at] ?? ''),
    [foldedSpecs, partyKeys],
  );
  const setSpecFolded = useCallback(
    (at: number, folded: boolean) => {
      const key = partyKeys[at];
      if (key === undefined) return;
      setFoldedSpecs((now) => {
        if (now.has(key) === folded) return now;
        const next = new Set(now);
        if (folded) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    [partyKeys],
  );

  // Until the new boss's list is there, the one held is the boss before's.
  const bossGimmicksState =
    bossGimmicks.key !== edited.bossKey ? 'loading' : bossGimmicks.failed ? 'failed' : 'ready';

  const showParty = (at: number) => {
    setParty(at);
    setChosenBlock(null);
  };

  const api: EditorApi = {
    content: edited,
    edit,
    startDrag,
    finishDrag,
    paletteDrops,
    names,
    students,
    owned,
    askOwned,
    commonGimmicks: data.commonGimmicks,
    bossGimmicks: bossGimmicksState === 'ready' ? bossGimmicks.list : [],
    bossGimmicksState,
    errors,
    announce,
    showParty,
    focusLater,
    specFolded,
    setSpecFolded,
    locked,
    history: {
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      undo: () => travel('undo'),
      redo: () => travel('redo'),
    },
  };

  // Its own context, which changes only with the pictures and the notices (PicturesContext.tsx).
  const showingOffer = notice?.kind === 'offer';
  const redoPicture = useRef(() => {});
  redoPicture.current = () => travel('redo');
  const pictures = useMemo<PicturesApi>(
    () => ({
      publicId,
      picture: (id) => known.get(id),
      note: (at, stepId) => notes.get(noteKey(at, stepId)),
      // While the saved content is shown under the offer, the draft's cards are not on screen.
      removedReason: (stepId) => removedAt.get(stepId),
      givenUp: (step) =>
        !showingOffer && givenUp.has(step.id) && !(step.picture && known.has(step.picture.id)),
      add: (id, picture) => setKnown((now) => new Map(now).set(id, picture)),
      picked: (stepId) => {
        setRemovedAt((now) => {
          if (!now.has(stepId)) return now;
          const next = new Map(now);
          next.delete(stepId);
          return next;
        });
        setGivenUp((now) => {
          if (!now.has(stepId)) return now;
          const next = new Set(now);
          next.delete(stepId);
          return next;
        });
      },
    }),
    [publicId, known, notes, givenUp, removedAt, showingOffer],
  );

  const parties = edited.document.parties;
  const shownParty = Math.min(party, Math.max(parties.length - 1, 0));
  const chosenStep = chosen.get(shownParty) ?? null;
  const chosenCard =
    parties[shownParty]?.steps.find((step) => step.id === chosenStep && step.kind === 'card') ??
    null;

  /**
   * 실행 취소 or 다시 실행 (direction.md 29.8): the content before or after the entry, then the
   * party it touched, its step picked and in sight, and a toast saying what was undone.
   */
  function travel(way: 'undo' | 'redo') {
    if (lockedRef.current) return;
    const entry = way === 'undo' ? history.undo() : history.redo();
    if (!entry) return;
    // A picture the server no longer has is dropped from the restored cards, and each card that
    // lost one says why (plan 3.1, direction.md 32.10).
    const { content, dropped } = dropGonePictures(
      way === 'undo' ? entry.before : entry.after,
      (id) => known.has(id),
    );
    const lost = new Map<string, PictureNote>(
      dropped.map((each) => [
        noteKey(each.party, each.stepId),
        deletedBySave.has(each.id) ? 'saved' : 'removed',
      ]),
    );
    // A picture the undo took off is said by the undo's toast, with 다시 실행 (65.5 "From
    // 2027-01-02"); the cards keep the other notes.
    const takenOff =
      way === 'undo' &&
      picturesTakenOff(entry.after, content).some(
        (each) => !lost.has(noteKey(each.party, each.stepId)),
      );
    setNotes(lost.size > 0 ? lost : NO_NOTES);
    latestEdited.current = content;
    setEdited(content);
    // By the entry's own content: dropGonePictures may hand back a new object the map never saw.
    const keys = keysOfContent.get(way === 'undo' ? entry.before : entry.after);
    if (keys) setPartyKeys(keys);
    historyChanged();
    const list = content.document.parties;
    if (entry.party !== null && list.length > 0) {
      const at = Math.min(entry.party, list.length - 1);
      showParty(at);
      const step = list[at].steps.find((each) => each.id === entry.stepId);
      if (step) {
        setChosen((now) => new Map(now).set(at, step.id));
        setReveal({ stepId: step.id });
      }
    }
    // What was undone is a toast (65.5), read through its live region. An undo that took a picture
    // off says only that, with 다시 실행 (design, PR 701).
    const done = `${way === 'undo' ? '실행 취소' : '다시 실행'}: ${entry.label}`;
    pictureToast.current?.();
    pictureToast.current = null;
    if (takenOff) {
      pictureToast.current = toast('done', PICTURE_NOTES.undo, {
        label: '다시 실행',
        redo: true,
        run: () => redoPicture.current(),
        source: 'picture',
      });
    } else toast('done', done);
    const said = new Set([...lost.values()].map((note) => PICTURE_NOTES[note]));
    if (said.size > 0) announce([...said].join('. '));
  }

  /**
   * A digit key 1–6 (direction.md 29.8): the plain EX of the student in that 편성 slot (1–4 the
   * strikers, 5–6 the specials; an empty slot does not shift the keys) at the end of the chosen
   * card, as its palette chip puts it.
   */
  function putEx(digit: number) {
    const slot = SLOTS[digit - 1];
    if (slot === undefined) return;
    // Why nothing was added: a toast with the "!" mark, which its live region reads (51.4, 65.5).
    const why = (text: string) => toast('refused', text);
    if (chosenCard?.kind !== 'card') {
      why('카드를 먼저 고르세요.');
      return;
    }
    const member = parties[shownParty]?.members.find((each) => each.slot === slot);
    if (!member) {
      why(`${slotWords(slot)} 자리가 비어 있습니다.`);
      return;
    }
    if (chosenCard.blocks.length >= TACTIC_LIMITS.BLOCKS_PER_CARD) {
      why(`한 카드의 블록은 ${TACTIC_LIMITS.BLOCKS_PER_CARD}개까지입니다.`);
      return;
    }
    const id = newId();
    const words = `EX ${names.student(member.studentId).label}`;
    edit((now) =>
      addBlock(now, shownParty, chosenCard.id, { type: 'ex', studentId: member.studentId }, id),
    );
    toast('done', `${objectOf(words)} ${cardWords(chosenCard)} 끝에 추가했습니다.`);
    setReveal({ stepId: chosenCard.id, blockId: id });
  }

  // The keys of the editor (direction.md 29.8), and no others (T8): Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y
  // anywhere in it but a text field, whose own undo stays; the digits and Esc (closes the open card
  // or divider) only in the steps box and the palette (WCAG 2.1.4), so the party board's own keys
  // never meet them. A dialog, or a name bubble (it takes Esc first, NameBubble.tsx), comes first.
  // Never while composing, while locked or while something is carried.
  const root = useRef<HTMLDivElement>(null);
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (event.defaultPrevented || event.isComposing || event.key === 'Process') return;
    if (lockedRef.current || dragging.current) return;
    const target = event.target instanceof Element ? event.target : null;
    // The toasts too, so Ctrl+Z on a toast's 되돌리기 undoes as well (65.4); the digits and Esc
    // stay in the steps box and the palette, below.
    const inEditor =
      target === document.body ||
      (target && (root.current?.contains(target) || target.closest('.toasts')));
    if (!target || !inEditor || target.closest('dialog') || isTextField(target)) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const undo = key === 'z' && !event.shiftKey;
      const redo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!undo && !redo) return;
      event.preventDefault();
      travel(undo ? 'undo' : 'redo');
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    // A select takes a digit to find an option, and Esc to close its list.
    if (!target.closest('.steps-box, .palette') || target instanceof HTMLSelectElement) return;
    if (event.key === 'Escape') {
      if (chosenStep === null) return;
      event.preventDefault();
      choose(shownParty, null);
      setChosenBlock(null);
      // The step is drawn anew closed: the focus follows to its button, as a press on it does.
      focusLater(stepFocus(chosenStep));
      return;
    }
    if (!/^[1-6]$/.test(event.key)) return;
    event.preventDefault();
    putEx(Number(event.key));
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keys.current(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  // A step to bring into sight after the render that drew it, and a block put in by a key, which
  // flashes the focus ring for a moment (direction.md 29.8).
  const [reveal, setReveal] = useState<{ stepId: string; blockId?: string } | null>(null);
  useEffect(() => {
    if (reveal === null) return;
    setReveal(null);
    const step = document.querySelector<HTMLElement>(`[data-focus="step-${reveal.stepId}"]`);
    if (reveal.blockId === undefined) {
      if (step) revealStep(step.closest('li') ?? step);
      return;
    }
    const block = document
      .querySelector<HTMLElement>(`[data-focus="block-${reveal.blockId}"]`)
      ?.closest<HTMLElement>('li');
    if (!block) return;
    block.setAttribute('data-flash', '');
    block.scrollIntoView?.({ block: 'nearest' });
    window.setTimeout(() => block.removeAttribute('data-flash'), FLASH_MS);
  }, [reveal]);

  function choose(index: number, stepId: string | null) {
    setChosen((now) => {
      const next = new Map(now);
      if (stepId === null) next.delete(index);
      else next.set(index, stepId);
      return next;
    });
  }

  async function save() {
    if (suspended) return;
    if (lockedRef.current) {
      pressWhileLocked();
      return;
    }
    // Nothing to save: 저장 is off and a press does nothing (direction.md 29.1).
    if (saving || draft.discarding || clean) return;
    autosave.changed(edited);
    setResult(null);
    const outcome = await autosave.save();
    // The answer may be late. The focus goes to a refusal's panel only if the person has not gone
    // on to something else meanwhile: it is still on "저장", or nowhere (plan step 8, 4.5).
    const at = document.activeElement;
    const stillWaiting =
      at === null || at === document.body || at.getAttribute('data-focus') === 'save';
    switch (outcome.kind) {
      case 'saved':
        // Shown already, by applySaved through the autosave's onSaved.
        break;
      case 'conflict':
        setResult({ kind: 'conflict', by: autosave.foreignWrite });
        // The panel is at the top and "저장" in the sticky bar: pressed further down, nothing
        // would seem to happen (plan 4.5). Here and not in the panel, so that only a pressed
        // save moves the focus.
        if (stillWaiting) focusLater(CONFLICT_RELOAD);
        break;
      case 'rejected':
        setResult({
          kind: 'rejected',
          errors: serverErrors(outcome.errors, outcome.content),
          sent: outcome.content,
        });
        if (stillWaiting) focusLater(REJECTED_PANEL);
        break;
      case 'failed':
        setResult({ kind: 'failed', retryAfter: outcome.retryAfter });
        break;
      case 'ended':
        setSessionEnded();
        break;
      case 'gone':
        onGone(outcome.why);
        break;
    }
  }

  /** The parts of the screen that belong to the content before it was replaced. */
  function startOver() {
    setGeneration((now) => now + 1);
    setChosen(new Map());
    setChosenBlock(null);
    setParty(0);
    setSeasonCleared(false);
  }

  /** The tactic as read again, opened as the editor opens one. Gives what it opened. */
  function applyFresh(fresh: TacticEditResponse) {
    const pictures = knownPictures(fresh);
    for (const each of known.values()) if (each.local) URL.revokeObjectURL(each.local);
    const next = withoutGonePictures(openingState(fresh), pictures);
    setKnown(pictures);
    setNotes(next.notes);
    setRemovals(fresh.pictureRemovals ?? []);
    setRemovedAt(removedCards(fresh.tactic, fresh.pictureRemovals));
    setGivenUp(next.givenUp);
    autosave.reloaded(fresh, next.edited, locks(next.notice));
    if (next.notice?.kind === 'continuing') autosave.continueWith(next.edited);
    setVisibility(fresh.visibility);
    setSaved(next.saved);
    replaceEdited(next.edited);
    setNotice(next.notice);
    setSavedAt(fresh.updatedAt);
    setHint(false);
    setDiscardError(null);
    setRereadError(null);
    startOver();
    return next;
  }

  /** What a failed read of the tactic ends in, when it is not a message on the screen. */
  function readEnded(error: unknown): boolean {
    if (hasCode(error, 'unauthenticated')) setSessionEnded();
    else if (hasCode(error, 'notAuthor')) onGone('notAuthor');
    else if (error instanceof ApiError && error.status === 404) onGone('notFound');
    else return false;
    return true;
  }

  /** "다시 불러오기": the tactic as it is now, opened as the editor opens one. */
  async function reload() {
    setConfirming(null);
    const by = autosave.foreignWrite;
    try {
      const next = applyFresh(await fetchTacticForEdit(publicId));
      setResult(null);
      announce(
        by === 'draft'
          ? '다른 곳에서 바꾼 내용을 불러왔습니다.'
          : '다른 곳에서 저장한 내용을 불러왔습니다.',
      );
      // An offer brought back takes the focus as on opening (direction.md 5.8 "Focus").
      focusLater(locks(next.notice) ? DRAFT_NOTICE : 'save');
    } catch (error: unknown) {
      if (readEnded(error)) return;
      const reloadError = errorMessage(error, '다시 불러오지 못했습니다.');
      if (lockedRef.current) {
        setRereadError(reloadError);
        focusLater(DRAFT_NOTICE);
      } else setResult({ kind: 'conflict', by, reloadError });
    }
  }

  /** "버리기" met someone else's write while locked: the tactic is read again and shown fresh. */
  async function rereadAfterConflict() {
    try {
      const next = applyFresh(await fetchTacticForEdit(publicId));
      // It changes what is on screen: a done toast that stays until 닫기 (65.4), and no earlier
      // result line stays beside it.
      setResult(null);
      lastingToast(
        '다른 곳에서 이 택틱이 바뀌어 임시저장본을 버리지 않았습니다. 바뀐 내용을 다시 불러왔습니다.',
      );
      focusLater(locks(next.notice) ? DRAFT_NOTICE : 'save');
    } catch (error: unknown) {
      if (readEnded(error)) return;
      setRereadError(errorMessage(error, '다시 불러오지 못했습니다.'));
      focusLater(DRAFT_NOTICE);
    }
  }

  /**
   * A press on the locked editor or on 저장 (direction.md 5.8 "Press while locked"): nothing
   * changes, the focus goes to the notice and the notice says what to do first. The page does not
   * scroll when the notice is in sight under the bar.
   */
  function pressWhileLocked() {
    setHint(true);
    const panel = noticeRef.current;
    if (!panel) return;
    const bar = document.querySelector('.editor-bar')?.getBoundingClientRect().bottom ?? 0;
    const box = panel.getBoundingClientRect();
    panel.focus({ preventScroll: box.top >= bar && box.bottom <= window.innerHeight });
  }

  /** "이어서 편집": the draft becomes the edited content. Nothing is sent (spec 14 item 79). */
  function continueDraft() {
    if (notice?.kind !== 'offer' || noticeBusy) return;
    autosave.continueWith(notice.draft);
    replaceEdited(notice.draft);
    setNotice({ kind: 'continuing', savedAt: notice.savedAt, draft: notice.draft, direct: false });
    setGeneration((now) => now + 1);
    setHint(false);
    setDiscardError(null);
    announce('임시저장본을 열었습니다.');
    // Never 저장: a second Enter must not publish an old draft.
    focusLater(DRAFT_NOTICE);
  }

  /** "저장된 내용 보기": back to the offer, before any edit, with no request. */
  function showSaved() {
    if (notice?.kind !== 'continuing' || noticeBusy) return;
    autosave.hold();
    replaceEdited(saved);
    setNotice({ kind: 'offer', savedAt: notice.savedAt, draft: notice.draft });
    setGeneration((now) => now + 1);
    setDiscardError(null);
    focusLater(DRAFT_NOTICE);
  }

  /**
   * "버리기" confirmed: the server's draft is emptied. Not optimistic: the screen changes only when
   * the server has answered (spec 14 item 79).
   */
  async function discardDraft() {
    setConfirming(null);
    if (discarding.current) return;
    discarding.current = true;
    const wasLocked = lockedRef.current;
    setHint(false);
    setDiscardError(null);
    try {
      const outcome = await autosave.discard();
      switch (outcome.kind) {
        case 'discarded':
          setSaved(outcome.saved);
          replaceEdited(outcome.saved);
          setNotice(null);
          setGivenUp(NO_STEPS);
          setSavedAt(outcome.savedAt);
          startOver();
          // The toast replaces the result line: a failed save line must not stay beside it.
          setResult(null);
          // A save of ours had landed unanswered before it: that changes what is on screen, so
          // its toast stays until 닫기 (65.4).
          if (outcome.earlierSave) {
            lastingToast('앞서 누른 저장이 이미 반영되어 있었습니다. 저장된 내용을 불러왔습니다.');
          } else toast('done', '임시저장본을 버렸습니다.');
          focusLater('save');
          break;
        case 'conflict':
          // While continuing, the conflict panel is up already, as for any write.
          if (wasLocked) await rereadAfterConflict();
          break;
        case 'failed':
          setDiscardError(
            `임시저장본을 버리지 못했습니다. ${
              outcome.retryAfter === undefined
                ? '잠시 뒤 다시 눌러 주세요.'
                : tooManyText(outcome.retryAfter)
            }`,
          );
          break;
        case 'ended':
          setSessionEnded();
          break;
        case 'gone':
          onGone(outcome.why);
          break;
      }
    } finally {
      discarding.current = false;
    }
  }

  // Opened with an offer or an unreadable draft: the focus starts on the notice itself.
  const focusedOnOpen = useRef(false);
  useEffect(() => {
    if (focusedOnOpen.current) return;
    focusedOnOpen.current = true;
    if (lockedRef.current) noticeRef.current?.focus();
  }, []);

  function addNewParty() {
    if (parties.length >= TACTIC_LIMITS.PARTIES) {
      // On at the limit (51.4): a toast with the "!" mark says it, each press (65.5).
      toast('refused', `파티는 최대 ${TACTIC_LIMITS.PARTIES}개까지 만들 수 있습니다.`);
      return;
    }
    edit(addParty);
    setParty(parties.length);
    setChosenBlock(null);
    announce(`${objectOf(defaultPartyName(parties.length))} 추가했습니다.`);
    focusLater(`tab-${parties.length}`);
  }

  function removeShownParty(index: number) {
    setConfirming(null);
    const name = partyName(parties[index] ?? {}, index);
    edit((now) => removeParty(now, index));
    setPartyKeys(removePartyKey(partyKeys, index));
    setChosen(new Map());
    setChosenBlock(null);
    setParty(Math.max(0, index - 1));
    announce(`${objectOf(name)} 삭제했습니다.`);
    focusLater(index > 0 ? `tab-${index - 1}` : 'add-party');
  }

  function goToProblems() {
    const first = problems[0];
    if (!first) return;
    const at = fieldParty(first.field);
    if (at !== null && at !== shownParty) setParty(at);
    const { field } = first;
    // A spec value's field is its cell in the growth table (direction.md 5.8 "성장 표"), or the
    // row's 퍼펙트 switch while that keeps the cell shut.
    if (field?.area === 'member' && field.field === 'spec') {
      setSpecFolded(field.party, false);
      const member = edited.document.parties[field.party]?.members.find(
        (each) => each.slot === field.slot,
      );
      const item = member === undefined || hasUniqueItem(member.studentId);
      focusLater(specFocus(member, field.party, field.slot, field.spec ?? 'star', item));
    } else if (field?.area === 'party' && field.field === 'startHp') {
      // The first empty 시작 체력 input, as a spec value goes to its cell.
      const hp = edited.document.parties[field.party]?.startHp;
      focusLater(startHpFocus(field.party, hp?.bars != null && hp?.man == null ? 'man' : 'bars'));
    } else if (field?.area === 'party' && field.field === 'clearTime') {
      focusLater(clearTimeFocus(field.party));
    } else if (field?.area === 'step' && field.field === 'timing') {
      // The open card says it at the timing field, not in a .field-error: open it and go there.
      choose(field.party, field.stepId);
      focusLater(timingFocus(field.stepId));
    } else focusLater(FIRST_ERROR);
  }

  // The time of a draft that holds the content as it is: what leaving would keep.
  const draftAt = draft.draft.kind === 'kept' ? draft.keptAt : null;
  // "택틱 수정으로 건너뛰기" (direction.md 46): to the shown party's steps, after the frame's first
  // link. Not while locked: the steps are inert then, so the focus could not land there.
  const shownPanel = partyPanelId(shownParty);
  const stepsSkip =
    skipSlot && !locked && parties.length > 0
      ? createPortal(
          <SkipLink
            href={'#' + shownPanel}
            target={() =>
              document.getElementById(shownPanel)?.querySelector<HTMLElement>('.steps-box') ?? null
            }
          >
            택틱 수정으로 건너뛰기
          </SkipLink>,
          skipSlot,
        )
      : null;

  return (
    <EditorContext value={api}>
      {stepsSkip}
      <div className="editor" ref={root}>
        <title>{`${edited.title.trim() || '(제목 없음)'} 편집 · 몰루 아카이브`}</title>
        <h1 className="visually-hidden">택틱 편집</h1>
        {/* Back to the read page, in this tab: a top line of its own above the sticky bar, which
            keeps its one row (direction.md 5.8, 51.3). LeaveGuard asks first while an edit is
            unsaved. */}
        <Link className="text-action editor-back" to={`/tactics/${encodeURIComponent(publicId)}`}>
          <span aria-hidden="true">‹</span>
          택틱 페이지로 가기
        </Link>
        <p className="pc-notice">편집기는 PC 화면에 맞춰 만들었습니다.</p>
        <SuspensionNotice id={suspensionId} className="editor-notice" />
        {data.tactic.hidden && (
          <p role="note" className="read-notice editor-notice">
            관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.
          </p>
        )}
        <PictureRemovalNotice removals={removals} className="read-notice editor-notice" />
        <div className="editor-bar">
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: only a pointer reaches the inert field */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it catches presses on the lock */}
          <div className="editor-title" onClick={locked ? pressWhileLocked : undefined}>
            <input
              inert={locked || undefined}
              className="editor-title-input"
              aria-label="택틱 제목"
              value={edited.title}
              placeholder={untitledHint(
                data.bosses.find((each) => each.key === edited.bossKey)?.name,
              )}
              aria-invalid={
                errorsAt(errors, (field) => field.area === 'cover' && field.field === 'title')
                  .length > 0 || undefined
              }
              onChange={(event) => edit((now) => setCover(now, 'title', event.target.value))}
            />
          </div>
          <SaveState
            locked={locked}
            suspended={suspended}
            saving={saving}
            dirty={dirty}
            savedAt={savedAt}
            autosave={draft}
            problems={problems.length}
            onProblems={goToProblems}
          />
          <div className="editor-actions">
            <ShortcutsMenu />
            {/* One joined plate behind two buttons (direction.md 5.8 "Edit bar buttons"). */}
            <div className="edit-pair">
              <button
                type="button"
                ref={shareButton}
                className="popup-button"
                aria-haspopup="dialog"
                aria-disabled={suspended || undefined}
                aria-describedby={suspended ? suspensionId : undefined}
                onClick={() => {
                  if (!suspended) setSharing(true);
                }}
              >
                <ShareIcon />
                공유 설정
              </button>
              <PopupButton word="미리보기" onClick={openPreview} />
            </div>
            <button
              type="button"
              {...saveLook}
              data-focus="save"
              aria-disabled={
                suspended || saving || locked || draft.discarding || clean || undefined
              }
              aria-describedby={
                suspended ? suspensionId : clean && !locked ? saveHintId : undefined
              }
              onClick={save}
            >
              저장
            </button>
            {clean && !locked && !suspended && (
              <span id={saveHintId} className="visually-hidden">
                {NOTHING_TO_SAVE}
              </span>
            )}
          </div>
        </div>
        <FieldErrors
          texts={errorsAt(errors, (field) => field.area === 'cover' && field.field === 'title')}
        />
        <SaveResultView
          result={result}
          content={edited}
          onReload={(event) => ask({ kind: 'reload' }, event)}
          onKeep={() => setResult(null)}
        />
        {/* While the conflict panel speaks, "…을 이어서 편집하고 있습니다" would say otherwise: the
            continuing notice waits until the panel is gone (내 편집 내용 남기기) or replaced. */}
        {notice && !(result?.kind === 'conflict' && notice.kind === 'continuing') && (
          <DraftNoticePanel
            panelRef={noticeRef}
            notice={notice}
            untouched={notice.kind === 'continuing' && edited === notice.draft}
            busy={noticeBusy}
            hint={hint}
            rereadError={rereadError}
            onContinue={continueDraft}
            onDiscard={(event) => {
              if (!noticeBusy) ask({ kind: 'discard' }, event);
            }}
            onShowSaved={showSaved}
            onReload={reload}
          />
        )}
        {/* The locked area, from the boss line to the last party panel (direction.md 5.8 "Locked
            editor"): its content is inert, and a press that falls through it lands here. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard cannot reach inert content */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: it catches presses on the lock */}
        <div
          className={locked ? 'editor-lock is-locked' : 'editor-lock'}
          onClick={
            locked
              ? (event) => {
                  const target = event.target as Element;
                  const live =
                    target.closest('[inert]') === null &&
                    target.closest(
                      'button, a[href], input, select, textarea, summary, [role="tab"]',
                    );
                  if (!live) pressWhileLocked();
                }
              : undefined
          }
        >
          {locked && <LockChip onGo={pressWhileLocked} />}
          <div className="lock-part" inert={locked || undefined}>
            <BossLine
              bosses={data.bosses}
              seasons={data.seasons}
              onSeasonCleared={() => setSeasonCleared(true)}
            />
          </div>
          {/* Its summary stays live, so the saved description and video can be read; only the
              fields inside are inert (direction.md 5.8 "Locked editor"). */}
          <CoverPanel
            key={`cover-${generation}`}
            seasons={data.seasons}
            bosses={data.bosses}
            seasonCleared={seasonCleared}
            onSeasonCleared={setSeasonCleared}
          />
          <div className="editor-grid">
            {/* Its chips are dragged to the shown party's steps as well as pressed (T13). */}
            <PaletteDrag target={() => paletteDrops.get(shownParty)}>
              <Palette party={shownParty} card={chosenCard?.kind === 'card' ? chosenCard : null} />
            </PaletteDrag>
            <section className="party-area" aria-labelledby="editor-parties">
              <h2 id="editor-parties" className="visually-hidden">
                파티
              </h2>
              <div className="party-bar-edit">
                {parties.length > 0 && (
                  <div className="party-tabs-wrap">
                    <PartyTabs
                      names={parties.map(partyName)}
                      selected={shownParty}
                      onSelect={(index) => {
                        setParty(index);
                        setChosenBlock(null);
                      }}
                      labelledBy="editor-parties"
                    />
                  </div>
                )}
                <button
                  type="button"
                  className="tool-button"
                  data-focus="add-party"
                  aria-disabled={locked || undefined}
                  onClick={locked ? pressWhileLocked : addNewParty}
                >
                  + 파티 추가
                </button>
              </div>
              <FieldErrors
                texts={errorsAt(
                  errors,
                  (field) => field.area === 'parties' || field.area === 'document',
                )}
              />
              {parties.length === 0 && (
                <p className="party-empty">파티가 없습니다. 파티를 추가하세요.</p>
              )}
              {parties.map((_, index) => (
                <div
                  key={`${generation}-${partyKeys[index]}`}
                  id={partyPanelId(index)}
                  className="party-panel"
                  role="tabpanel"
                  aria-labelledby={partyTabId(index)}
                  hidden={index !== shownParty}
                >
                  <PartySetup
                    index={index}
                    shown={index === shownParty}
                    growth
                    onRemove={(event) => {
                      if (!lockedRef.current) ask({ kind: 'removeParty', index }, event);
                    }}
                  />
                  <div className="lock-part" inert={locked || undefined}>
                    <PicturesContext value={pictures}>
                      <StepsEditor
                        party={index}
                        chosen={chosen.get(index) ?? null}
                        onChoose={(stepId) => choose(index, stepId)}
                        chosenBlock={index === shownParty ? chosenBlock : null}
                        onChooseBlock={setChosenBlock}
                      />
                    </PicturesContext>
                  </div>
                </div>
              ))}
            </section>
          </div>
        </div>
        <p className="visually-hidden" aria-live="polite">
          {announcement}
        </p>
        {confirming?.kind === 'reload' && (
          <ConfirmDialog
            title="다시 불러오기"
            confirm="다시 불러오기"
            danger
            onConfirm={reload}
            onCancel={() => setConfirming(null)}
            returnFocus={confirmOpener}
          >
            <p>
              지금 편집 내용을 버리고, 다른 곳에서{' '}
              {result?.kind === 'conflict' && result.by === 'draft' ? '바꾼' : '저장한'} 내용을
              불러옵니다. 버린 내용은 되돌릴 수 없습니다.
            </p>
          </ConfirmDialog>
        )}
        {confirming?.kind === 'removeParty' && (
          <ConfirmDialog
            title="파티 삭제"
            confirm="파티 삭제"
            danger
            onConfirm={() => removeShownParty(confirming.index)}
            onCancel={() => setConfirming(null)}
            returnFocus={confirmOpener}
          >
            <p>
              {parties[confirming.index]
                ? partyName(parties[confirming.index], confirming.index)
                : ''}
              의 학생과 카드를 모두 삭제합니다. 저장하기 전에는 다시 불러와 되돌릴 수 있습니다.
            </p>
          </ConfirmDialog>
        )}
        {confirming?.kind === 'discard' && (
          <ConfirmDialog
            title="임시저장본을 버릴까요?"
            confirm="버리기"
            danger
            onConfirm={discardDraft}
            onCancel={() => setConfirming(null)}
            returnFocus={confirmOpener}
          >
            <p>
              {formationEmpty(saved)
                ? '저장된 편성은 비어 있습니다. 버리면 저장하지 않은 편집 내용이 모두 사라지고, 되돌릴 수 없습니다.'
                : '저장하지 않은 편집 내용이 사라지고, 되돌릴 수 없습니다. 저장된 내용은 바뀌지 않습니다.'}
            </p>
          </ConfirmDialog>
        )}
        {sharing && (
          <ShareDialog
            publicId={publicId}
            visibility={visibility}
            content={saved}
            unsaved={dirty}
            beforeSend={writesDone}
            onChanged={setVisibility}
            onSessionEnded={setSessionEnded}
            onClose={() => setSharing(false)}
            returnFocus={shareButton}
          />
        )}
        <LeaveGuard
          dirty={dirty}
          keptAt={draftAt}
          onAsk={() => autosave.flush()}
          onLeave={() => autosave.leave()}
        />
      </div>
    </EditorContext>
  );
}

/**
 * The chip on the locked frame's top edge (direction.md 5.8 "Locked editor", variant E): it says
 * the frame holds the saved content and stays under the bar while the page scrolls. Its button is
 * outside the inert content and does what a press on the lock does.
 */
export function LockChip({ onGo }: { onGo: () => void }) {
  return (
    <div className="lock-tag">
      <p className="lock-chip">
        저장된 내용 <span className="lock-chip-sub">· 읽기 전용 ·</span>{' '}
        <button type="button" className="lock-chip-go" onClick={onGo}>
          선택하러 가기
        </button>
      </p>
    </div>
  );
}

/** The answer of the last save, under the bar (plan 4.5). */
function SaveResultView({
  result,
  content,
  onReload,
  onKeep,
}: {
  result: SaveResult;
  content: TacticContent;
  onReload: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onKeep: () => void;
}) {
  // 다시 불러오기 drops the edits: the red ig-danger; 남기기 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });
  if (result === null) return null;
  switch (result.kind) {
    case 'failed':
      // An error toast (65.5 "From 2027-01-02"), raised by the editor.
      return null;
    case 'conflict':
      return (
        <div role="alert" className="error editor-panel conflict-panel">
          {/* A save of the tactic, or only its draft written or discarded (QA of PR 89). */}
          <p className="panel-title">
            {result.by === 'draft'
              ? '다른 곳에서 먼저 편집했습니다.'
              : '다른 곳에서 먼저 저장했습니다.'}
          </p>
          <p>
            {result.by === 'draft'
              ? '다른 탭이나 기기에서 이 택틱의 임시저장본을 먼저 바꿨습니다.'
              : '다른 탭이나 기기에서 이 택틱을 먼저 저장했습니다.'}{' '}
            덮어쓰지 않았습니다. 다른 곳의 내용을 불러오거나, 내 편집 내용을 남겨 두고 옮겨 적을 수
            있습니다.
          </p>
          {result.reloadError && <p className="field-error">{result.reloadError}</p>}
          <p className="panel-actions">
            <button type="button" className={no.className} style={no.style} onClick={onKeep}>
              내 편집 내용 남기기
            </button>
            <button
              type="button"
              className={yes.className}
              style={yes.style}
              data-focus={CONFLICT_RELOAD}
              onClick={onReload}
            >
              다시 불러오기
            </button>
          </p>
        </div>
      );
    case 'rejected': {
      // The items put right since go at once, by the fields' own rule; none left, no panel.
      const left = result.errors.filter((error) => stillRefused(error, result.sent, content));
      if (result.errors.length > 0 && left.length === 0) return null;
      return (
        <div role="alert" className="error editor-panel" tabIndex={-1} data-focus={REJECTED_PANEL}>
          <p className="panel-title">수정할 곳이 있어 저장하지 못했습니다. {left.length}곳</p>
          <ul className="panel-list">
            {left.map((error, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the server's order is the key
              <li key={at}>
                {fieldPlace(error.field, result.sent)}: {error.text}
              </li>
            ))}
          </ul>
        </div>
      );
    }
  }
}

/** The notice's sentences: the first labels the notice (direction.md 5.8 "Draft notice"). */
function noticeSentences(notice: Exclude<DraftNotice, null>): { first: string; rest: string } {
  const at = notice.savedAt === null ? null : noticeClockText(notice.savedAt);
  switch (notice.kind) {
    case 'offer':
      return {
        first:
          at === null
            ? '저장하지 않은 편집 내용이 있습니다.'
            : `${at}에 저장하지 않은 편집 내용이 있습니다.`,
        rest: '아래는 저장된 내용입니다. 이어서 편집할지 버릴지 선택하면 편집할 수 있습니다.',
      };
    case 'unreadable':
      return {
        first: at === null ? '임시저장본을 열 수 없습니다.' : `임시저장본(${at})을 열 수 없습니다.`,
        rest: '아래는 저장된 내용입니다. 새로 고쳐도 열리지 않으면 임시저장본을 버려야 편집할 수 있습니다.',
      };
    case 'continuing':
      return {
        first:
          at === null
            ? '임시저장본을 이어서 편집하고 있습니다.'
            : `임시저장본(${at})을 이어서 편집하고 있습니다.`,
        rest: `${notice.direct ? '저장된 편성은 아직 비어 있습니다. ' : ''}택틱 페이지에는 저장해야 보입니다.`,
      };
  }
}

/**
 * The draft notice (direction.md 5.8): under the bar, above the boss line. A labelled section that
 * takes the focus, not a live region, since it holds buttons; each button is described by the
 * sentences. The hint and the failure are lines of their own.
 */
function DraftNoticePanel({
  panelRef,
  notice,
  untouched,
  busy,
  hint,
  rereadError,
  onContinue,
  onDiscard,
  onShowSaved,
  onReload,
}: {
  panelRef: React.Ref<HTMLElement>;
  notice: Exclude<DraftNotice, null>;
  /** Continuing, and nothing edited since: "저장된 내용 보기" may still go back. */
  untouched: boolean;
  busy: boolean;
  hint: boolean;
  rereadError: string | null;
  onContinue: () => void;
  onDiscard: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onShowSaved: () => void;
  onReload: () => void;
}) {
  const id = useId();
  const { first, rest } = noticeSentences(notice);
  const off = busy || undefined;
  const described = { 'aria-describedby': `${id}-text` };
  // The notice's buttons at the compact size (direction.md 29.1): 이어서 편집 the blue step,
  // 버리기 the red ig-danger (5.2 "Four colours by role").
  const continueLook = useGameButton('ok', { className: 'is-compact' });
  const discardLook = useGameButton('danger', { className: 'is-compact' });
  const discard = (
    <button type="button" {...discardLook} {...described} aria-disabled={off} onClick={onDiscard}>
      버리기
    </button>
  );
  return (
    <section
      ref={panelRef}
      className="read-notice editor-notice draft-notice"
      aria-labelledby={`${id}-first`}
      tabIndex={-1}
      data-focus={DRAFT_NOTICE}
    >
      <p id={`${id}-text`} className="draft-text">
        <span id={`${id}-first`}>{first}</span> {rest}
      </p>
      <p className="draft-hint" aria-live="polite">
        {hint &&
          (notice.kind === 'unreadable'
            ? '임시저장본을 버려야 편집할 수 있습니다. 저장된 내용은 미리보기로 볼 수 있습니다.'
            : '먼저 이어서 편집 또는 버리기를 선택해 주세요. 저장된 내용은 미리보기로 볼 수 있습니다.')}
      </p>
      {rereadError !== null && (
        <p role="alert" className="draft-error">
          {rereadError}
        </p>
      )}
      <p className="draft-actions">
        {rereadError !== null ? (
          <button type="button" className="text-action" {...described} onClick={onReload}>
            다시 불러오기
          </button>
        ) : notice.kind === 'offer' ? (
          <>
            {discard}
            <button
              type="button"
              {...continueLook}
              {...described}
              aria-disabled={off}
              onClick={onContinue}
            >
              이어서 편집
            </button>
          </>
        ) : notice.kind === 'unreadable' ? (
          discard
        ) : (
          <>
            {untouched && !notice.direct && (
              <button
                type="button"
                className="notice-link"
                {...described}
                aria-disabled={off}
                onClick={onShowSaved}
              >
                저장된 내용 보기
              </button>
            )}
            {discard}
          </>
        )}
      </p>
    </section>
  );
}
