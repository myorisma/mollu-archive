import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAccount } from '../../account';
import {
  ApiError,
  type Boss,
  fetchBossGimmicks,
  fetchTacticForEdit,
  type Gimmick,
  type Season,
  type Student,
  type TacticContent,
  type TacticEditResponse,
  type Visibility,
} from '../../api';
import { errorMessage, hasCode } from '../../errorMessages';
import { Autosave } from '../../tactic/editor/autosave';
import { type DraftNotice, openingState } from '../../tactic/editor/draftReader';
import { addParty, removeParty, sameContent, setCover } from '../../tactic/editor/edit';
import {
  type FieldError,
  fieldParty,
  fieldPlace,
  ruleErrors,
  serverErrors,
  stillRefused,
} from '../../tactic/editor/fieldErrors';
import { fitPartyKeys, removePartyKey } from '../../tactic/editor/partyKeys';
import {
  PREVIEW_WINDOW,
  type PreviewData,
  previewPath,
  previewWindowName,
} from '../../tactic/editor/preview';
import { sameStudentOf } from '../../tactic/editor/rules';
import { WriteQueue } from '../../tactic/editor/writeQueue';
import { clockText, defaultPartyName, partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { TacticNames } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { ConfirmDialog } from '../Dialog';
import { UndoIcon, useIcons } from '../GameIcons';
import { ShareIcon } from '../icons';
import { PopupButton } from '../PopupButton';
import { ShareDialog } from '../ShareDialog';
import { PartyTabs, partyPanelId, partyTabId } from '../tactic/PartyTabs';
import { BossLine } from './BossLine';
import { CoverPanel } from './CoverPanel';
import { type EditorApi, EditorContext, errorsAt, FieldErrors } from './EditorContext';
import { cellFocus } from './GrowthTable';
import { LeaveGuard } from './LeaveGuard';
import { Palette } from './Palette';
import { PartySetup } from './PartySetup';
import { SaveState } from './SaveState';
import { StepsEditor } from './StepsEditor';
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

/** Why the editor is gone: the tactic was deleted here, or the server says it is not ours or gone. */
export type EditorGone = 'deleted' | 'notAuthor' | 'notFound';

type SaveResult =
  | { kind: 'saved' }
  | { kind: 'reverted' }
  | { kind: 'rejected'; errors: FieldError[]; sent: TacticContent }
  | { kind: 'conflict'; reloadError?: string; deleting?: boolean }
  | { kind: 'failed' }
  | null;

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** A gimmick as the names hold it: a switched-off one says so after its name (plan 4.9). */
function gimmickName(gimmick: Gimmick) {
  return {
    id: gimmick.id,
    name: gimmick.active ? gimmick.name : `${gimmick.name} (사용 안 함)`,
    playerAction: gimmick.playerAction,
    arrowBefore: gimmick.arrowBefore,
  };
}

/** The data-focus key of the conflict panel's "다시 불러오기". */
const CONFLICT_RELOAD = 'conflict-reload';

/** The data-focus key of the panel that lists why a save was rejected. */
const REJECTED_PANEL = 'rejected-panel';

/** The data-focus key of the panel that says a save failed (no answer, or the server's 5xx). */
const FAILED_PANEL = 'failed-panel';

/** The key that focusLater gives for "the first error shown": the problems link's target. */
const FIRST_ERROR = '@first-error';

/** The first error shown that is not a growth table cell's: those are gone to at their cell. */
function firstShownError(selector: string): HTMLElement | undefined {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  return all.find((each) => !each.closest('.growth-table'));
}

/**
 * The tactic editor (plan step 8, section 4; direction.md 5.8): the bar with the title and the save,
 * the boss line, the cover, the palette beside the party's setup and cards, and the deletion at the
 * bottom. It holds the saved content and the edited one; "바뀜" is the two compared as trees. The
 * writes go through the automatic draft (plan step 9, 4.3), one at a time, and the save's answer
 * shows as plan step 8, 4.5 says. A tactic with a draft opens with the draft (step 9, 4.4).
 */
export function Editor({
  data,
  videoUrl,
  onGone,
}: {
  data: EditorData;
  /** A reference video from the new tactic screen, put in as an edit not saved yet (4.2). */
  videoUrl?: string;
  onGone: (why: EditorGone) => void;
}) {
  const { account, setSessionEnded } = useAccount();
  const publicId = data.tactic.publicId;
  const [queue] = useState(() => new WriteQueue(data.tactic.revision));
  const subscribe = useCallback((listener: () => void) => queue.subscribe(listener), [queue]);
  const busy = useSyncExternalStore(subscribe, () => queue.busy);

  const [opening] = useState(() => openingState(data.tactic));
  const [saved, setSaved] = useState(opening.saved);
  const [edited, setEdited] = useState(() =>
    videoUrl && opening.edited.videoUrl == null
      ? setCover(opening.edited, 'videoUrl', videoUrl)
      : opening.edited,
  );
  const [notice, setNotice] = useState<DraftNotice>(opening.notice);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [party, setParty] = useState(0);
  const [chosen, setChosen] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [chosenBlock, setChosenBlock] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult>(null);
  const [seasonCleared, setSeasonCleared] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<
    | { kind: 'reload' }
    | { kind: 'revert' }
    | { kind: 'removeParty'; index: number }
    | { kind: 'delete' }
    | null
  >(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  /** Who may read the tactic, which the share window changes (plan step 11, section 3.4). */
  const [visibility, setVisibility] = useState<Visibility>(data.tactic.visibility);
  const [sharing, setSharing] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  /** The delete was not sent because another write was in the way: said in its window. */
  const [deleteOverlap, setDeleteOverlap] = useState(false);
  const deleting = useRef(false);

  // The automatic draft. Its callbacks change the screen and never move the focus: they may come
  // while the person types.
  const [autosave] = useState(
    () =>
      new Autosave({
        publicId,
        queue,
        response: data.tactic,
        content: opening.edited,
        onSynced: (content) => {
          setSaved(content);
          setNotice(null);
        },
        onConflict: () => setResult({ kind: 'conflict' }),
        onSessionEnded: setSessionEnded,
      }),
  );
  const draft = useSyncExternalStore(autosave.subscribe, autosave.getSnapshot);
  useEffect(() => {
    autosave.start();
    return () => autosave.stop();
  }, [autosave]);
  useEffect(() => autosave.changed(edited), [autosave, edited]);
  const saving = busy || draft.saving;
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
      gimmicks: [...seen.values()].map(({ id, name, playerAction, arrowBefore }) => ({
        id,
        name,
        playerAction,
        arrowBefore,
      })),
      exTags,
      boss: {
        key: edited.bossKey,
        name: boss?.name ?? '알 수 없는 보스',
        armorType: boss?.armorType ?? edited.armorType,
        subArmorType: boss?.subArmorType,
        // The preview asks the server nothing and draws the head without boss pictures (spec 8).
        portraitUrl: null,
        lobbyBgUrl: null,
        portraitFace: { x: 50, y: 50, scale: 1 },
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
    };
  }, [edited, data, seen, exTags, authorName, icons]);
  const previewChannel = usePreviewSender(preview);
  const previewAddress = previewPath(publicId, previewChannel);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const previewWindow = useRef<Window | null>(null);

  function openPreview() {
    // Opening the same name again would load the window anew and lose its party and pressed
    // cards, so a window still open is only brought to the front.
    if (previewWindow.current && !previewWindow.current.closed) {
      previewWindow.current.focus();
      return;
    }
    const opened = window.open(previewAddress, previewWindowName(previewChannel), PREVIEW_WINDOW);
    previewWindow.current = opened;
    opened?.focus();
    setPopupBlocked(!opened);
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
    if ([CONFLICT_RELOAD, REJECTED_PANEL, FAILED_PANEL].includes(focusKey)) {
      element?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [focusKey]);

  const dirty = !sameContent(saved, edited);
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
  // "고칠 곳": the live rules, and the spec values the server refused that no live rule says: their
  // cells are in the growth table (direction.md 5.8 "성장 표").
  const problems = useMemo(() => {
    const value = ({ field }: FieldError) =>
      field?.area === 'member' && field.spec ? `${field.party} ${field.slot} ${field.spec}` : null;
    const said = new Set(live.map(value));
    const refused = errors.slice(live.length);
    return [...live, ...refused.filter((each) => value(each) !== null && !said.has(value(each)))];
  }, [live, errors]);

  const edit = useCallback((change: (content: TacticContent) => TacticContent) => {
    setEdited(change);
    setSavedAt(null);
    setResult((now) => (now?.kind === 'saved' || now?.kind === 'reverted' ? null : now));
  }, []);
  // A drop's move is applied here, and the draft hears of it before it may send again: the
  // content from before the drag is never sent at the drop.
  const latestEdited = useRef(edited);
  latestEdited.current = edited;
  const startDrag = useCallback(() => autosave.setDragging(true), [autosave]);
  const finishDrag = useCallback(
    (change: ((content: TacticContent) => TacticContent) | null) => {
      if (change) {
        const next = change(latestEdited.current);
        edit(() => next);
        autosave.changed(next);
      }
      autosave.setDragging(false);
    },
    [autosave, edit],
  );
  const announce = useCallback((text: string) => setAnnouncement(text), []);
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

  const api: EditorApi = {
    content: edited,
    edit,
    startDrag,
    finishDrag,
    names,
    students,
    commonGimmicks: data.commonGimmicks,
    bossGimmicks: bossGimmicksState === 'ready' ? bossGimmicks.list : [],
    bossGimmicksState,
    errors,
    announce,
    focusLater,
    specFolded,
    setSpecFolded,
  };

  const parties = edited.document.parties;
  const shownParty = Math.min(party, Math.max(parties.length - 1, 0));
  const chosenStep = chosen.get(shownParty) ?? null;
  const chosenCard =
    parties[shownParty]?.steps.find((step) => step.id === chosenStep && step.kind === 'card') ??
    null;

  function choose(index: number, stepId: string | null) {
    setChosen((now) => {
      const next = new Map(now);
      if (stepId === null) next.delete(index);
      else next.set(index, stepId);
      return next;
    });
  }

  async function save() {
    if (saving) return;
    autosave.changed(edited);
    setResult(null);
    const outcome = await autosave.save();
    // The answer may be late. The focus goes to a refusal's panel only if the person has not gone
    // on to something else meanwhile: it is still on "저장", or nowhere (plan step 8, 4.5).
    const at = document.activeElement;
    const stillWaiting =
      at === null || at === document.body || at.getAttribute('data-focus') === 'save';
    switch (outcome.kind) {
      case 'saved': {
        const { content: stored, sent } = outcome;
        setSaved(stored);
        // An emptied title came back as "{boss name} 택틱" (spec 8): the field shows it, unless the
        // person has typed in it while the save was on its way.
        if (stored.title !== sent.title) {
          setEdited((now) =>
            now.title === sent.title ? setCover(now, 'title', stored.title) : now,
          );
        }
        setSavedAt(outcome.updatedAt);
        setNotice(null);
        setResult({ kind: 'saved' });
        break;
      }
      case 'conflict':
        setResult({ kind: 'conflict' });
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
        setResult({ kind: 'failed' });
        if (stillWaiting) focusLater(FAILED_PANEL);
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

  /** "다시 불러오기": the tactic as it is now, opened as the editor opens one. */
  async function reload() {
    setConfirming(null);
    try {
      const fresh = await fetchTacticForEdit(publicId);
      const next = openingState(fresh);
      autosave.reloaded(fresh, next.edited);
      setVisibility(fresh.visibility);
      setSaved(next.saved);
      setEdited(next.edited);
      setNotice(next.notice);
      setSavedAt(null);
      startOver();
      setResult(null);
      announce('다른 곳에서 저장한 내용을 불러왔습니다.');
      focusLater('save');
    } catch (error: unknown) {
      if (hasCode(error, 'unauthenticated')) setSessionEnded();
      else if (hasCode(error, 'notAuthor')) onGone('notAuthor');
      else if (error instanceof ApiError && error.status === 404) onGone('notFound');
      else
        setResult((now) => ({
          kind: 'conflict',
          deleting: now?.kind === 'conflict' ? now.deleting : undefined,
          reloadError: errorMessage(error, '다시 불러오지 못했습니다.'),
        }));
    }
  }

  /** "저장된 내용으로 되돌리기": the saved content, kept as the draft at once (step 9, 4.4). */
  function revert() {
    setConfirming(null);
    setEdited(saved);
    setNotice(null);
    setSavedAt(null);
    startOver();
    setResult({ kind: 'reverted' });
    autosave.changed(saved);
    autosave.flush();
    focusLater('save');
  }

  function closeDelete() {
    setConfirming(null);
    setDeleteOverlap(false);
  }

  async function deleteTactic() {
    if (deleting.current) return;
    deleting.current = true;
    setDeleteError(null);
    setDeleteOverlap(false);
    try {
      const outcome = await autosave.remove();
      if (outcome === 'deleted') onGone('deleted');
      else if (outcome === 'overlap') setDeleteOverlap(true);
      else {
        // After someone else's write the delete is refused without being sent. Show the conflict
        // panel again: deleting before seeing the other write is what the panel guards against.
        closeDelete();
        setResult({ kind: 'conflict', deleting: true });
        // The panel is under the bar, far above the delete button: without the move nothing
        // seems to happen where the button was pressed (plan step 8, 4.5).
        focusLater(CONFLICT_RELOAD);
      }
    } catch (error: unknown) {
      closeDelete();
      if (hasCode(error, 'unauthenticated')) setSessionEnded();
      else if (error instanceof ApiError && error.status === 404) onGone('notFound');
      else setDeleteError(errorMessage(error, '택틱을 삭제하지 못했습니다.'));
    } finally {
      deleting.current = false;
    }
  }

  function addNewParty() {
    if (parties.length >= TACTIC_LIMITS.PARTIES) return;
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
    // A spec value's field is its cell in the growth table (direction.md 5.8 "성장 표").
    if (field?.area === 'member' && field.field === 'spec') {
      setSpecFolded(field.party, false);
      focusLater(cellFocus(field.party, field.slot, field.spec));
    } else focusLater(FIRST_ERROR);
  }

  // The time of a draft that holds the content as it is: what leaving would keep.
  const draftAt = draft.draft.kind === 'kept' ? draft.keptAt : null;

  return (
    <EditorContext value={api}>
      <div className="editor">
        <title>{`${edited.title.trim() || '(제목 없음)'} 편집 · 몰루 아카이브`}</title>
        <h1 className="visually-hidden">택틱 편집</h1>
        <p className="pc-notice">편집기는 PC 화면에 맞춰 만들었습니다.</p>
        {data.tactic.hidden && (
          <p role="note" className="read-notice editor-notice">
            관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.
          </p>
        )}
        <div className="editor-bar">
          <div className="editor-title">
            <input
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
            saving={saving}
            dirty={dirty}
            savedAt={savedAt}
            autosave={draft}
            problems={problems.length}
            onProblems={goToProblems}
          />
          <div className="editor-actions">
            <button
              type="button"
              ref={shareButton}
              className="tool-button"
              aria-haspopup="dialog"
              onClick={() => setSharing(true)}
            >
              <ShareIcon />
              공유
            </button>
            <PopupButton word="미리보기" onClick={openPreview} />
            <button
              type="button"
              className="primary-button"
              data-focus="save"
              aria-disabled={saving || undefined}
              onClick={save}
            >
              저장
            </button>
          </div>
          {/* In the bar, which stays in sight where the button was pressed. */}
          {popupBlocked && (
            <p role="alert" className="preview-blocked">
              브라우저가 팝업 창을 막았습니다.{' '}
              <a className="standalone-link" href={previewAddress} target="_blank" rel="noopener">
                새 탭에서 미리보기 열기
              </a>
            </p>
          )}
        </div>
        <FieldErrors
          texts={errorsAt(errors, (field) => field.area === 'cover' && field.field === 'title')}
        />
        <SaveResultView
          result={result}
          content={edited}
          onReload={() => setConfirming({ kind: 'reload' })}
          onKeep={() => setResult(null)}
        />
        {notice && (
          <p role="status" className="read-notice editor-notice draft-notice">
            {notice.kind === 'unreadable' ? (
              '임시저장본을 열 수 없어 저장된 내용을 열었습니다. 임시저장본은 다음 임시저장 때 덮어씁니다.'
            ) : (
              <>
                임시저장본을 열었습니다
                {notice.savedAt && `(${clockText(notice.savedAt)})`}. 저장된 내용과 다릅니다.{' '}
                <button
                  type="button"
                  className="notice-link has-undo-icon"
                  aria-disabled={saving || undefined}
                  onClick={() => {
                    if (!saving) setConfirming({ kind: 'revert' });
                  }}
                >
                  <UndoIcon />
                  저장된 내용으로 되돌리기
                </button>
              </>
            )}
          </p>
        )}
        <BossLine
          bosses={data.bosses}
          seasons={data.seasons}
          onSeasonCleared={() => setSeasonCleared(true)}
        />
        <CoverPanel
          key={`cover-${generation}`}
          seasons={data.seasons}
          bosses={data.bosses}
          seasonCleared={seasonCleared}
          onSeasonCleared={setSeasonCleared}
        />
        <div className="editor-grid">
          <Palette party={shownParty} card={chosenCard?.kind === 'card' ? chosenCard : null} />
          <section className="party-area" aria-labelledby="editor-parties">
            <h2 id="editor-parties" className="visually-hidden">
              파티
            </h2>
            <div className="party-bar-edit">
              {parties.length > 0 && (
                <PartyTabsWithFocus
                  names={parties.map(partyName)}
                  selected={shownParty}
                  onSelect={(index) => {
                    setParty(index);
                    setChosenBlock(null);
                  }}
                />
              )}
              <button
                type="button"
                className="tool-button"
                data-focus="add-party"
                aria-disabled={parties.length >= TACTIC_LIMITS.PARTIES || undefined}
                onClick={addNewParty}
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
                  onRemove={() => setConfirming({ kind: 'removeParty', index })}
                />
                <StepsEditor
                  party={index}
                  chosen={chosen.get(index) ?? null}
                  onChoose={(stepId) => choose(index, stepId)}
                  chosenBlock={index === shownParty ? chosenBlock : null}
                  onChooseBlock={setChosenBlock}
                />
              </div>
            ))}
          </section>
        </div>
        <section className="editor-danger" aria-labelledby="editor-delete">
          <h2 id="editor-delete">택틱 삭제</h2>
          <p className="hint">
            삭제하면 내 택틱에서 사라지고 링크로도 볼 수 없습니다. 되돌릴 수 없습니다.
          </p>
          <p>
            <button
              type="button"
              className="tool-button danger"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) setConfirming({ kind: 'delete' });
              }}
            >
              <span aria-hidden="true">×</span> 이 택틱 삭제
            </button>
            {deleteError && (
              <span role="alert" className="inline-error">
                {deleteError}
              </span>
            )}
          </p>
        </section>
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
          >
            <p>
              지금 편집 내용을 버리고, 다른 곳에서 저장한 내용을 불러옵니다. 버린 내용은 되돌릴 수
              없습니다.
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
          >
            <p>
              {parties[confirming.index]
                ? partyName(parties[confirming.index], confirming.index)
                : ''}
              의 학생과 카드를 모두 삭제합니다. 저장하기 전에는 다시 불러와 되돌릴 수 있습니다.
            </p>
          </ConfirmDialog>
        )}
        {confirming?.kind === 'revert' && (
          <ConfirmDialog
            title="저장된 내용으로 되돌릴까요?"
            confirm="되돌리기"
            danger
            onConfirm={revert}
            onCancel={() => setConfirming(null)}
          >
            <p>
              임시저장본의 편집 내용이 사라집니다. 되돌린 뒤에는 저장된 내용이 임시저장본이 됩니다.
            </p>
          </ConfirmDialog>
        )}
        {confirming?.kind === 'delete' && (
          <ConfirmDialog
            title="택틱 삭제"
            confirm="삭제"
            danger
            onConfirm={deleteTactic}
            onCancel={closeDelete}
          >
            <p>
              이 택틱을 삭제합니다. 내 택틱에서 사라지고 링크로도 볼 수 없습니다. 되돌릴 수
              없습니다.
            </p>
            {deleteOverlap && (
              <p role="alert" className="hint error">
                다른 저장과 겹쳐 삭제하지 못했습니다. 다시 눌러 주세요.
              </p>
            )}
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
        <LeaveGuard dirty={dirty} keptAt={draftAt} onAsk={() => autosave.flush()} />
      </div>
    </EditorContext>
  );
}

/** The party tabs, each with a data-focus key for the focus moves after adding or removing. */
function PartyTabsWithFocus({
  names,
  selected,
  onSelect,
}: {
  names: readonly string[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // PartyTabs draws plain buttons; the keys go on after each render.
  useEffect(() => {
    ref.current?.querySelectorAll('[role="tab"]').forEach((tab, index) => {
      tab.setAttribute('data-focus', `tab-${index}`);
    });
  });
  return (
    <div ref={ref} className="party-tabs-wrap">
      <PartyTabs
        names={names}
        selected={selected}
        onSelect={onSelect}
        labelledBy="editor-parties"
      />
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
  onReload: () => void;
  onKeep: () => void;
}) {
  if (result === null) return null;
  switch (result.kind) {
    case 'saved':
      return (
        <p role="status" className="done editor-done">
          저장했습니다.
        </p>
      );
    case 'reverted':
      return (
        <p role="status" className="done editor-done">
          저장된 내용으로 되돌렸습니다.
        </p>
      );
    case 'failed':
      return (
        <p role="alert" className="error editor-panel" tabIndex={-1} data-focus={FAILED_PANEL}>
          저장하지 못했습니다. 잠시 뒤 다시 저장해 주세요.
        </p>
      );
    case 'conflict':
      return (
        <div role="alert" className="error editor-panel conflict-panel">
          <p className="panel-title">다른 곳에서 먼저 저장했습니다.</p>
          <p>
            {result.deleting
              ? '다른 탭이나 기기에서 이 택틱을 먼저 저장해서 삭제하지 않았습니다. 다른 곳의 내용을 다시 불러온 뒤 삭제할 수 있습니다. 내 편집 내용을 남겨 두고 옮겨 적을 수도 있습니다.'
              : '다른 탭이나 기기에서 이 택틱을 먼저 저장했습니다. 덮어쓰지 않았습니다. 다른 곳의 내용을 불러오거나, 내 편집 내용을 남겨 두고 옮겨 적을 수 있습니다.'}
          </p>
          {result.reloadError && <p className="field-error">{result.reloadError}</p>}
          <p className="panel-actions">
            <button
              type="button"
              className="button"
              data-focus={CONFLICT_RELOAD}
              onClick={onReload}
            >
              다시 불러오기
            </button>
            <button type="button" className="button" onClick={onKeep}>
              내 편집 내용 남기기
            </button>
          </p>
        </div>
      );
    case 'rejected':
      return (
        <div role="alert" className="error editor-panel" tabIndex={-1} data-focus={REJECTED_PANEL}>
          <p className="panel-title">
            수정할 곳이 있어 저장하지 못했습니다. {result.errors.length}곳
          </p>
          <ul className="panel-list">
            {result.errors.map((error, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the server's order is the key
              <li key={at}>
                {fieldPlace(error.field, result.sent ?? content)}: {error.text}
              </li>
            ))}
          </ul>
        </div>
      );
  }
}
