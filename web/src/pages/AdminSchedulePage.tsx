import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  ApiError,
  addUpdateNotice,
  type Baseline,
  type Baselines,
  type BaselinesRequest,
  type CouponList,
  type CouponNotice,
  deleteScheduleNotice,
  deleteUpdateNotice,
  editUpdateNotice,
  type ForecastItem,
  fetchAdminCoupons,
  fetchBaselines,
  fetchForecast,
  fetchMainStoryPictures,
  fetchSchedule,
  fetchUpdateNotices,
  type MainStoryPicture,
  type OfficialPictureRequest,
  previewCoupons,
  previewSchedule,
  type ScheduleEntry,
  type ScheduleError,
  type ScheduleList,
  type ScheduleNames,
  type ScheduleNotice,
  type SchedulePreview,
  type ScheduleReason,
  saveBaselines,
  saveCoupons,
  saveSchedule,
  type Terrain,
  type UpdateNotice,
  type UpdateNoticeRequest,
} from '../api';
import { Announcer, useAnnounce } from '../components/Announcer';
import { Dialog } from '../components/Dialog';
import { Choices } from '../components/editor/Choices';
import { useGameButton } from '../components/GameButton';
import { IgField, IgTextArea } from '../components/IgField';
import { ExternalIcon } from '../components/icons';
import { SubmitButton } from '../components/SubmitButton';
import { ServerTag } from '../components/Tag';
import { rewardLabel } from '../coupons';
import { errorMessage } from '../errorMessages';
import { eventName, studentName } from '../forecast';
import { KIND_LABELS, TERRAIN_LABELS } from '../labels';
import {
  type ChapterName,
  COUPON_REASON_MESSAGES,
  entryText,
  errorLine,
  mainStoryLabel,
  periodText,
  REASON_MESSAGES,
  regionText,
  scheduleErrors,
  timeText,
} from '../scheduleText';
import { dateText } from '../tactic/format';
import { useArrivalFocus } from '../useArrivalFocus';
import { OfficialPictureBox } from './OfficialPictureBox';

/** A refusal or a failure to show: the sentence, and the refused fields of a 400. */
type Problem = { message: string; errors: ScheduleError[] };

function problemOf(error: unknown, failed: string): Problem {
  return {
    message: errorMessage(error, failed),
    errors: error instanceof ApiError && error.status === 400 ? scheduleErrors(error) : [],
  };
}

/**
 * A main story entry's chapter as the picture pick names it: "2부 Vol.2 오디세이아 편 1장 전반". Each
 * entry of a notice is its own chapter (and half), so this tells the entries of a draft apart.
 */
function chapterLabel(entry: {
  part?: unknown;
  volume?: unknown;
  chapter?: unknown;
  half?: unknown;
}): string {
  // The draft is not checked yet; the label only tells its entries apart.
  return mainStoryLabel(entry as ChapterName);
}

/**
 * The draft text with each main story entry's `pictureKey` set to what [pick] gives for its chapter
 * ([chapterLabel]) and current key (undefined: none). The text as it is when nothing changes or it is not a draft
 * object; otherwise rewritten with two-space indents. Null when a change is needed but the rewrite
 * would not keep the text's own values (a repeated field, "1.0", an escape), which the server's
 * strict reading must still see.
 */
export function withPictureKeys(
  text: string,
  pick: (chapter: string, key: string | undefined) => string | undefined,
): string | null {
  let draft: { entries?: unknown };
  try {
    draft = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(draft?.entries)) return text;
  const exact = minified(text) === JSON.stringify(draft);
  let changed = false;
  for (const entry of draft.entries) {
    if (entry?.kind !== 'main_story') continue;
    const key = pick(chapterLabel(entry), entry.pictureKey);
    if (key === entry.pictureKey) continue;
    if (key === undefined) delete entry.pictureKey;
    else entry.pictureKey = key;
    changed = true;
  }
  if (!changed) return text;
  return exact ? JSON.stringify(draft, null, 2) : null;
}

/** The draft's `sourceUrl`, or undefined when the text is not a draft with one. */
function draftSource(text: string): string | undefined {
  try {
    const source = (JSON.parse(text) as { sourceUrl?: unknown })?.sourceUrl;
    return typeof source === 'string' ? source : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The coupon draft text with [key] and [source] set on each coupon, and on the gift, that has no
 * `pictureKey` yet (공식 그림 받기, official picture fetch plan, section 3; a gift's picture is the
 * same kind, spec 11.1): the text as it is when nothing changes or it is not a draft object, null
 * when the rewrite would not keep the text's own values (as [withPictureKeys]).
 */
export function withCouponPicture(text: string, key: string, source: string): string | null {
  let draft: { coupons?: unknown; gift?: unknown };
  try {
    draft = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(draft?.coupons)) return text;
  const exact = minified(text) === JSON.stringify(draft);
  let changed = false;
  for (const coupon of [...draft.coupons, draft.gift]) {
    if (coupon === null || typeof coupon !== 'object' || coupon.pictureKey !== undefined) continue;
    coupon.pictureKey = key;
    coupon.pictureSourceUrl = source;
    changed = true;
  }
  if (!changed) return text;
  return exact ? JSON.stringify(draft, null, 2) : null;
}

/** What a notice address holds, as the hint says it: 「쿠폰 2개와 접속 선물이」, 「접속 선물이」, 「쿠폰 2개가」. */
function storedParts(coupons: number, gift: boolean): string {
  if (!gift) return `쿠폰 ${coupons}개가`;
  return coupons > 0 ? `쿠폰 ${coupons}개와 접속 선물이` : '접속 선물이';
}

/** A 전술 대회 anchor as the draft writes it (plan 2026-12-22 3.1). */
export type Anchor = { eventId?: number; pickupStudents?: number[] };

/**
 * The draft text with the anchor of its [nth] `tactical_challenge` entry by start (as the preview
 * lists them) set to [anchor] (undefined: none), as [withPictureKeys] rewrites it: the text as it
 * is when nothing changes, null when the rewrite would not keep the text's own values.
 */
export function withAnchor(text: string, nth: number, anchor: Anchor | undefined): string | null {
  return withSeasonField(text, nth, 'anchor', anchor);
}

/** As [withAnchor], for the season's terrain (spec 4.1 "전술 대회 terrain"). */
export function withTerrain(
  text: string,
  nth: number,
  terrain: Terrain | undefined,
): string | null {
  return withSeasonField(text, nth, 'terrain', terrain);
}

function withSeasonField(
  text: string,
  nth: number,
  field: 'anchor' | 'terrain',
  value: Anchor | Terrain | undefined,
): string | null {
  let draft: { entries?: unknown };
  try {
    draft = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(draft?.entries)) return text;
  const exact = minified(text) === JSON.stringify(draft);
  // The preview sorts the entries by start, keeping the draft's order on a tie (a stable sort).
  const entry = draft.entries
    .filter((e) => e?.kind === 'tactical_challenge')
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[nth];
  if (!entry || JSON.stringify(entry[field]) === JSON.stringify(value)) return text;
  if (value === undefined) delete entry[field];
  else entry[field] = value;
  return exact ? JSON.stringify(draft, null, 2) : null;
}

/** [text] without the white space outside strings. */
function minified(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (/\s/.test(char)) continue;
    out += char;
  }
  return out;
}

/**
 * `/admin/schedule`, 확정 일정 (spec 7; plan 2026-11-29-future-schedule, section 5): the admin pastes
 * the draft Claude made from one notice, checks it in a table a person reads, and saves it; the
 * saved entries are listed and deleted by notice; and below, the Japan base dates of the three
 * kinds forecast from the record; and the official update notices of the home's 업데이트 소식
 * (plan 2026-12-22-home-update-news, 3.2). There is no form to edit a cell: a wrong draft is fixed and
 * pasted again. App.tsx lets only the admin reach it.
 */
export function AdminSchedulePage() {
  return (
    <Announcer>
      <SchedulePage />
    </Announcer>
  );
}

/**
 * A done line: shown under its part, and said by the page's one live region when set, since a
 * status inserted already filled may not be heard.
 */
function useDoneLine(): [string | null, (text: string | null) => void] {
  const announce = useAnnounce();
  const [done, setDone] = useState<string | null>(null);
  const set = useCallback(
    (text: string | null) => {
      setDone(text);
      if (text !== null) announce(text);
    },
    [announce],
  );
  return [done, set];
}

const OFFICIAL_SCHEDULE_KINDS = ['key_art', 'main_chapter'] as const;
const OFFICIAL_COUPON_KINDS = ['coupon'] as const;

function SchedulePage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [list, setList] = useState<ScheduleList | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [baselines, setBaselines] = useState<Baselines | null>(null);
  const [baselinesError, setBaselinesError] = useState<string | null>(null);
  const [pictures, setPictures] = useState<MainStoryPicture[]>([]);

  const reload = useCallback(async () => {
    try {
      setList(await fetchSchedule());
      setListError(null);
    } catch (error) {
      setListError(errorMessage(error, '저장한 일정을 불러오지 못했습니다.'));
    }
    try {
      setPictures(await fetchMainStoryPictures());
    } catch {
      // No list: only 그림 없음 is offered, and a key in the draft is still checked by the server.
    }
    try {
      setBaselines(await fetchBaselines());
      setBaselinesError(null);
    } catch (error) {
      setBaselinesError(errorMessage(error, '일본 기준일을 불러오지 못했습니다.'));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <div className="admin-schedule">
      <title>확정 일정 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        확정 일정
      </h1>
      <p className="hint">
        공지에서 옮긴 초안(JSON)을 붙여 넣고 미리보기로 확인한 뒤 저장합니다. 같은 공지 주소로
        저장한 항목은 새 초안으로 모두 바뀝니다.
      </p>
      <DraftSection onSaved={reload} pictures={pictures} />
      <section className="admin-section" aria-label="일정 공식 그림">
        {/* No reload when one is done: the chapter choices read story_pictures, which only the later
            fill writes. */}
        <OfficialPictureBox kinds={OFFICIAL_SCHEDULE_KINDS} />
      </section>
      <SavedSection list={list} error={listError} onChanged={reload} />
      <CouponSection />
      <UpdateNoticesSection />
      <BaselinesSection baselines={baselines} error={baselinesError} onSaved={setBaselines} />
    </div>
  );
}

function DraftSection({
  onSaved,
  pictures,
}: {
  onSaved: () => Promise<void>;
  pictures: MainStoryPicture[];
}) {
  const titleId = useId();
  const fieldId = useId();
  const saveHint = useId();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ text: string; answer: SchedulePreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useDoneLine();
  // Only the text the table shows may be saved: an edit after the preview asks for a new one.
  const ready = !busy && preview !== null && preview.text === text;
  // Both buttons stay on (51.4): 미리보기 with no draft focuses the field and says why; 저장
  // before a preview of this text moves the focus to 미리보기, which the save hint then describes.
  const errorId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const previewLook = useGameButton('sub', { small: true });
  const [noDraft, setNoDraft] = useState(false);
  const [unpreviewed, setUnpreviewed] = useState(false);
  const emptyShown = noDraft && text.trim() === '';

  function askDraft() {
    setNoDraft(true);
    field.current?.focus();
  }

  // Each main story entry's chapter key art is picked on its own (spec 11.1 "Main story chapter key
  // art"); nothing is filled in from another entry.
  const [pictureNote, setPictureNote] = useState(false);
  const [anchorNote, setAnchorNote] = useState(false);
  const [terrainNote, setTerrainNote] = useState(false);

  async function onPreview(sent = text) {
    if (busy) return;
    setPictureNote(false);
    setAnchorNote(false);
    setTerrainNote(false);
    setText(sent);
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      setPreview({ text: sent, answer: await previewSchedule(sent) });
    } catch (error) {
      setPreview(null);
      setProblem(problemOf(error, '미리보기를 불러오지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (text.trim() === '') {
      askDraft();
      return;
    }
    if (!ready) {
      setUnpreviewed(true);
      previewButton.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const saved = await saveSchedule(text);
      const count = saved.notice.entries.length;
      setDone(
        saved.replaced > 0
          ? `저장했습니다. 이 공지의 항목 ${saved.replaced}개를 새 항목 ${count}개로 바꿨습니다.`
          : `저장했습니다. 새 공지의 항목 ${count}개입니다.`,
      );
      setText('');
      setPreview(null);
      await onSaved();
    } catch (error) {
      setProblem(problemOf(error, '저장하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={titleId} className="admin-section">
      <h2 id={titleId}>초안 입력</h2>
      <form className="form" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={fieldId}>초안(JSON)</label>
          <IgTextArea
            ref={field}
            id={fieldId}
            className="schedule-draft"
            value={text}
            readOnly={busy}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={
              emptyShown || (problem !== null && problem.errors.length > 0) ? true : undefined
            }
            aria-describedby={emptyShown ? errorId : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setDone(null);
            }}
          />
          {emptyShown && (
            <p id={errorId} className="hint error">
              초안을 입력해 주세요.
            </p>
          )}
        </div>
        <p className="admin-actions">
          <button
            ref={previewButton}
            type="button"
            className={previewLook.className}
            style={previewLook.style}
            aria-disabled={busy || undefined}
            aria-describedby={unpreviewed && !ready ? saveHint : undefined}
            onClick={() => {
              if (busy) return;
              if (text.trim() === '') askDraft();
              else {
                setUnpreviewed(false);
                void onPreview();
              }
            }}
          >
            미리보기
          </button>
          <SubmitButton busy={busy} describedBy={saveHint} kind="final">
            저장
          </SubmitButton>
        </p>
        <p id={saveHint} className={unpreviewed && !ready ? 'hint error' : 'hint'}>
          미리보기로 확인한 초안만 저장할 수 있습니다. 미리보기 뒤에 초안을 수정하면 다시 미리보기를
          눌러 주세요.
        </p>
      </form>
      {problem && <ProblemPanel problem={problem} />}
      {done && <p className="done">{done}</p>}
      {preview && (
        <NoticeTable
          notice={preview.answer.notice}
          names={preview.answer.names}
          caption="미리보기"
        />
      )}
      {/* An edit after the preview hides the picks until the next one: a pick rewrites the previewed text. */}
      {preview && preview.text === text && preview.answer.notice.region === 'jp' && (
        <AnchorPicks
          entries={preview.answer.notice.entries}
          names={preview.answer.names}
          onPick={(nth, anchor) => {
            if (busy) return;
            const next = withAnchor(text, nth, anchor);
            if (next === null) {
              setAnchorNote(true);
              return;
            }
            void onPreview(next);
          }}
        />
      )}
      {preview && preview.text === text && (
        <TerrainPicks
          entries={preview.answer.notice.entries}
          onPick={(nth, terrain) => {
            if (busy) return;
            const next = withTerrain(text, nth, terrain);
            if (next === null) {
              setTerrainNote(true);
              return;
            }
            void onPreview(next);
          }}
        />
      )}
      {terrainNote && (
        <p className="hint error">
          초안을 그대로 다시 쓸 수 없어 지형을 넣지 못했습니다. terrain을 초안에 직접 적어 주세요.
        </p>
      )}
      {anchorNote && (
        <p className="hint error">
          초안을 그대로 다시 쓸 수 없어 기준을 넣지 못했습니다. anchor를 초안에 직접 적어 주세요.
        </p>
      )}
      {preview && (
        <ChapterPictures
          entries={preview.answer.notice.entries}
          region={preview.answer.notice.region}
          pictures={pictures}
          onPick={(chapter, key) => {
            if (busy) return false;
            const next = withPictureKeys(text, (c, current) => (c === chapter ? key : current));
            if (next === null) {
              setPictureNote(true);
              return false;
            }
            void onPreview(next);
            return true;
          }}
        />
      )}
      {pictureNote && (
        <p className="hint error">
          초안을 그대로 다시 쓸 수 없어 그림을 넣지 못했습니다. pictureKey를 초안에 직접 적어
          주세요.
        </p>
      )}
    </section>
  );
}

/**
 * One picture pick per main story entry of the previewed draft, from the uploaded chapter key art by
 * name (spec 11.1); a pick previews the draft again.
 */
function ChapterPictures({
  entries,
  region,
  pictures,
  onPick,
}: {
  entries: ScheduleNotice['entries'];
  region: ScheduleNotice['region'];
  pictures: MainStoryPicture[];
  /** True when the pick went on to a new preview (false: nothing changed, the old choice stays). */
  onPick: (chapter: string, key: string | undefined) => boolean;
}) {
  const chapters = new Map<string, string | undefined>();
  for (const entry of entries) {
    if (entry.kind === 'main_story')
      chapters.set(chapterLabel(entry), entry.pictureKey ?? undefined);
  }
  if (chapters.size === 0) return null;
  return (
    <div className="schedule-pictures">
      {[...chapters].map(([chapter, key]) => (
        <ChapterPicture
          key={chapter}
          chapter={chapter}
          value={key}
          region={region}
          pictures={pictures}
          onPick={(next) => onPick(chapter, next)}
        />
      ))}
    </div>
  );
}

/** The region a chapter picture belongs to, by the `kr-` / `jp-` start of its name; none: both. */
function pictureRegion(key: string): 'kr' | 'jp' | null {
  const name = key.slice(key.lastIndexOf('/') + 1);
  if (name.startsWith('kr-')) return 'kr';
  if (name.startsWith('jp-')) return 'jp';
  return null;
}

function ChapterPicture({
  chapter,
  value,
  region,
  pictures,
  onPick,
}: {
  chapter: string;
  value: string | undefined;
  region: ScheduleNotice['region'];
  pictures: MainStoryPicture[];
  onPick: (key: string | undefined) => boolean;
}) {
  const name = useId();
  // The clicked choice stays selected while the preview is on its way; the preview's answer (value)
  // replaces it, and a failed preview takes the picker away with the error shown instead.
  const [clicked, setClicked] = useState<{
    key: string | undefined;
    from: string | undefined;
  } | null>(null);
  const shown = clicked && clicked.from === value ? clicked.key : value;
  const isOther = (key: string) => {
    const own = pictureRegion(key);
    return own !== null && own !== region;
  };
  // Another region's pictures are behind a checkbox (on from the start when the entry already uses one).
  const [showOther, setShowOther] = useState(value !== undefined && isOther(value));
  const own = pictures.filter((picture) => !isOther(picture.key));
  const options: { key: string | undefined; url: string | null; label: string; tag?: string }[] = [
    { key: undefined, url: null, label: '그림 없음' },
    ...own.map((picture) => ({
      key: picture.key,
      url: picture.url,
      label: picture.key.slice(picture.key.lastIndexOf('/') + 1),
    })),
    ...(pictures.some((picture) => isOther(picture.key) && (showOther || picture.key === shown))
      ? pictures
          .filter((picture) => isOther(picture.key) && (showOther || picture.key === shown))
          .map((picture) => ({
            key: picture.key,
            url: picture.url,
            label: picture.key.slice(picture.key.lastIndexOf('/') + 1),
            tag: pictureRegion(picture.key) === 'jp' ? '일본' : '한국',
          }))
      : []),
  ];
  // Radios, not a native select (direction.md 40.4); each picture is shown beside its name.
  return (
    <fieldset className="schedule-picture-pick">
      <legend>{chapter} 그림</legend>
      {options.map((option) => (
        <label key={option.label}>
          <input
            type="radio"
            name={name}
            checked={option.key === shown}
            onChange={() => {
              if (onPick(option.key)) setClicked({ key: option.key, from: value });
            }}
          />
          <span className="schedule-picture-key" title={option.label}>
            {option.label}
          </span>
          {(option.tag || option.url) && (
            <span className="schedule-picture-extra">
              {option.tag && <span className="hint"> {option.tag}</span>}
              {option.url && <img className="schedule-picture" src={option.url} alt="" />}
            </span>
          )}
        </label>
      ))}
      {own.length === 0 && <p className="hint">이 지역 그림이 아직 없어요.</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={showOther}
          onChange={(event) => setShowOther(event.target.checked)}
        />
        다른 지역 그림도 보기
      </label>
    </fieldset>
  );
}

/** An anchor as the preview answers it. */
type StoredAnchor = { eventId?: number | null; pickupStudents?: number[] | null };

/** One anchor option: what it says and the anchor it writes. */
type AnchorOption = { label: string; anchor: Anchor | undefined };

function sameAnchor(a: Anchor | undefined, b: StoredAnchor | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.eventId != null) return a.eventId === b.eventId;
  const set = new Set(b.pickupStudents ?? []);
  return (
    b.eventId == null &&
    (a.pickupStudents ?? []).length === set.size &&
    (a.pickupStudents ?? []).every((id) => set.has(id))
  );
}

/**
 * The content a Japanese 전술 대회 season may anchor to (plan 2026-12-22 3.1, 3.4 "Admin"): the
 * 미래시's events and pickups (the Korean rows the prediction reads), and the pickups of this
 * draft. A rerun is written by its own ID, 10000 + the event ID.
 */
export function anchorOptions(
  items: readonly ForecastItem[],
  entries: ScheduleNotice['entries'],
  names: ScheduleNames,
): AnchorOption[] {
  const options: AnchorOption[] = [{ label: '기준 없음', anchor: undefined }];
  const seen = new Set<string>();
  const add = (label: string, anchor: Anchor) => {
    const key = JSON.stringify(anchor);
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ label, anchor });
  };
  const pickup = (students: { id: number; name?: string | null }[], when: string) =>
    add(`픽업 · ${students.map((student) => studentName(student)).join(', ')} · ${when}`, {
      pickupStudents: students.map((student) => student.id),
    });
  for (const entry of entries) {
    if (entry.kind !== 'pickup') continue;
    pickup(
      entry.studentIds.map((id) => ({ id, name: names.students.find((s) => s.id === id)?.name })),
      `이 초안 ${timeText(entry.startsAt)}`,
    );
  }
  for (const item of items) {
    const when = item.startsAt ? `한국 ${dateText(item.startsAt)}` : '한국 날짜 없음';
    const event = item.event;
    if (item.kind === 'event' && event?.eventId != null && event.runType !== 'permanent') {
      const id = event.runType === 'rerun' ? 10000 + event.eventId : event.eventId;
      // The pick tells a rerun from its first run by the word (eventName has no run, 77).
      const run = event.runType === 'rerun' ? ' · 복각' : '';
      add(`이벤트 · ${eventName(event)}${run} · ${when}`, { eventId: id });
    }
    if (item.kind === 'pickup' && item.students.length > 0 && !item.startsBy)
      pickup(item.students, when);
    for (const nested of item.pickups) {
      if (nested.students.length > 0) pickup(nested.students, `한국 ${dateText(nested.startsAt)}`);
    }
  }
  return options;
}

/** One anchor pick per Japanese 전술 대회 season of the previewed draft; a pick previews it again. */
function AnchorPicks({
  entries,
  names,
  onPick,
}: {
  entries: ScheduleNotice['entries'];
  names: ScheduleNames;
  onPick: (nth: number, anchor: Anchor | undefined) => void;
}) {
  const [items, setItems] = useState<ForecastItem[]>([]);
  const seasons = entries.filter(
    (entry): entry is Extract<ScheduleEntry, { kind: 'tactical_challenge' }> =>
      entry.kind === 'tactical_challenge',
  );
  const wanted = seasons.length > 0;
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    fetchForecast(controller.signal)
      .then((forecast) => setItems(forecast.items))
      .catch(() => {
        // No 미래시: only this draft's pickups are offered; an anchor typed in the draft still works.
      });
    return () => controller.abort();
  }, [wanted]);
  if (!wanted) return null;
  const options = anchorOptions(items, entries, names);
  return (
    <div className="schedule-pictures">
      {seasons.map((season, nth) => (
        <AnchorPick
          // biome-ignore lint/suspicious/noArrayIndexKey: the entries are fixed per preview, and two may share a season.
          key={nth}
          season={season.season}
          value={season.anchor}
          options={options}
          onPick={(anchor) => onPick(nth, anchor)}
        />
      ))}
    </div>
  );
}

function AnchorPick({
  season,
  value,
  options,
  onPick,
}: {
  season: number;
  value: StoredAnchor | null | undefined;
  options: AnchorOption[];
  onPick: (anchor: Anchor | undefined) => void;
}) {
  const name = useId();
  // Radios as the volume pictures (direction.md 40.4): exactly one event or pickup, or none.
  return (
    <fieldset className="schedule-picture-pick">
      <legend>전술 대회 시즌 {season} 기준</legend>
      {options.map((option) => (
        <label key={JSON.stringify(option.anchor) ?? 'none'}>
          <input
            type="radio"
            name={name}
            checked={sameAnchor(option.anchor, value)}
            onChange={() => onPick(option.anchor)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * One optional terrain pick per 전술 대회 season of the previewed draft (spec 4.1 "전술 대회
 * terrain"); a pick previews it again.
 */
function TerrainPicks({
  entries,
  onPick,
}: {
  entries: ScheduleNotice['entries'];
  onPick: (nth: number, terrain: Terrain | undefined) => void;
}) {
  const seasons = entries.filter(
    (entry): entry is Extract<ScheduleEntry, { kind: 'tactical_challenge' }> =>
      entry.kind === 'tactical_challenge',
  );
  if (seasons.length === 0) return null;
  return (
    <div className="schedule-pictures">
      {seasons.map((season, nth) => (
        <TerrainPick
          // biome-ignore lint/suspicious/noArrayIndexKey: the entries are fixed per preview, and two may share a season.
          key={nth}
          season={season.season}
          value={season.terrain ?? undefined}
          onPick={(terrain) => onPick(nth, terrain)}
        />
      ))}
    </div>
  );
}

function TerrainPick({
  season,
  value,
  onPick,
}: {
  season: number;
  value: Terrain | undefined;
  onPick: (terrain: Terrain | undefined) => void;
}) {
  const name = useId();
  // Radios as [AnchorPick]: no native <select> (direction.md 40.4).
  return (
    <fieldset className="schedule-picture-pick">
      <legend>전술 대회 시즌 {season} 지형</legend>
      {TERRAIN_OPTIONS.map((terrain) => (
        <label key={terrain ?? 'none'}>
          <input
            type="radio"
            name={name}
            checked={terrain === value}
            onChange={() => onPick(terrain)}
          />
          {terrain ? TERRAIN_LABELS[terrain] : '지형 없음'}
        </label>
      ))}
    </fieldset>
  );
}

const TERRAIN_OPTIONS: (Terrain | undefined)[] = [
  undefined,
  ...(Object.keys(TERRAIN_LABELS) as Terrain[]),
];

function ProblemPanel({
  problem,
  reasons,
}: {
  problem: Problem;
  reasons?: Record<ScheduleReason, string>;
}) {
  return (
    <div role="alert" className="error schedule-problem">
      <p>{problem.message}</p>
      {problem.errors.length > 0 && (
        <ul>
          {problem.errors.map((error) => (
            <li key={`${error.path} ${error.reason}`}>{errorLine(error, reasons)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One notice's entries as a table: period, kind, and what it is with its names. */
function NoticeTable({
  notice,
  names,
  caption,
}: {
  notice: ScheduleNotice;
  names: ScheduleNames;
  caption: string;
}) {
  return (
    <div className="schedule-table-wrap">
      <table className="schedule-table">
        <caption>
          <div className="schedule-caption">
            <span className="schedule-caption-title">{caption}</span>
            <ServerTag region={notice.region}>{regionText(notice.region)}</ServerTag>
            <span className="schedule-source">
              공지 {notice.noticeDate} ·{' '}
              <a href={notice.sourceUrl} target="_blank" rel="noreferrer noopener">
                <ExternalIcon />
                {notice.sourceUrl}
              </a>
            </span>
          </div>
        </caption>
        <thead>
          <tr>
            <th scope="col">기간</th>
            <th scope="col">종류</th>
            <th scope="col">내용</th>
          </tr>
        </thead>
        <tbody>
          {notice.entries.map((entry, index) => (
            // The entries of a notice have no ID of their own: their place is their key.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is redrawn whole
            <tr key={index}>
              <td>{periodText(entry)}</td>
              <td>{KIND_LABELS[entry.kind]}</td>
              <td>{entryText(entry, names)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 쿠폰 (spec 8 `/admin/coupons`; schedule-entry.md "Coupons"): the coupon draft of one notice is
 * pasted, previewed as a table and saved, as the schedule draft above; the saved coupons are listed
 * below it so an address already saved is seen before a save replaces its coupons.
 */
function CouponSection() {
  const titleId = useId();
  const fieldId = useId();
  const saveHint = useId();
  const errorId = useId();
  const [saved, setSaved] = useState<CouponList | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{ text: string; notice: CouponNotice } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useDoneLine();
  const ready = !busy && preview !== null && preview.text === text;
  const field = useRef<HTMLTextAreaElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const previewLook = useGameButton('sub', { small: true });
  const [noDraft, setNoDraft] = useState(false);
  const [unpreviewed, setUnpreviewed] = useState(false);
  const emptyShown = noDraft && text.trim() === '';
  const stored = preview
    ? saved?.notices.find((notice) => notice.sourceUrl === preview.notice.sourceUrl)
    : undefined;

  const reload = useCallback(async () => {
    try {
      setSaved(await fetchAdminCoupons());
      setListError(null);
    } catch (error) {
      setListError(errorMessage(error, '저장한 쿠폰을 불러오지 못했습니다.'));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // The draft's notice when each picture was asked for: the key goes only into that notice's draft.
  const askedFor = useRef(new Map<number, string | undefined>());
  const onPictureRequested = useCallback(
    (request: OfficialPictureRequest) => askedFor.current.set(request.id, draftSource(text)),
    [text],
  );
  const onPictureDone = useCallback(
    (request: OfficialPictureRequest) => {
      const key = request.storageKey;
      if (!key) return;
      const now = draftSource(text);
      if (now === undefined) {
        setDone(`받은 그림 키를 넣을 초안이 없어요. 직접 넣어 주세요: ${key}`);
        return;
      }
      // Asked with no draft yet: the draft of the notice the picture is on.
      if (now !== (askedFor.current.get(request.id) ?? request.pageUrl)) {
        setDone(`다른 공지의 초안이라 받은 그림 키를 넣지 않았어요. 직접 넣어 주세요: ${key}`);
        return;
      }
      const next = withCouponPicture(text, key, request.pageUrl);
      if (next === null) setDone(`받은 그림 키를 초안에 넣지 못했어요. 직접 넣어 주세요: ${key}`);
      else if (next !== text) {
        setText(next);
        setDone(
          '받은 그림 키를 그림이 없는 쿠폰·접속 선물에 넣었어요. 미리보기를 다시 눌러 주세요.',
        );
      } else {
        setDone(`그림이 없는 쿠폰·접속 선물이 없어 받은 그림 키를 넣지 않았어요: ${key}`);
      }
    },
    [text, setDone],
  );

  function askDraft() {
    setNoDraft(true);
    field.current?.focus();
  }

  async function onPreview() {
    if (busy) return;
    const sent = text;
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      setPreview({ text: sent, notice: await previewCoupons(sent) });
    } catch (error) {
      setPreview(null);
      setProblem(problemOf(error, '미리보기를 불러오지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (text.trim() === '') {
      askDraft();
      return;
    }
    if (!ready) {
      setUnpreviewed(true);
      previewButton.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const answer = await saveCoupons(text);
      const count = answer.notice.coupons.length;
      const gift = answer.notice.gift ? ' 접속 선물도 저장했습니다.' : '';
      setDone(
        count === 0 && answer.notice.gift
          ? answer.replaced > 0
            ? `접속 선물을 저장하고 이 공지의 쿠폰 ${answer.replaced}개를 지웠습니다.`
            : '접속 선물을 저장했습니다.'
          : (answer.replaced > 0
              ? `저장했습니다. 이 공지의 쿠폰 ${answer.replaced}개를 새 쿠폰 ${count}개로 바꿨습니다.`
              : `저장했습니다. 새 공지의 쿠폰 ${count}개입니다.`) + gift,
      );
      setText('');
      setPreview(null);
      await reload();
    } catch (error) {
      setProblem(problemOf(error, '저장하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={titleId} className="admin-section">
      <h2 id={titleId}>쿠폰</h2>
      <form className="form" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={fieldId}>쿠폰 초안(JSON)</label>
          <IgTextArea
            ref={field}
            id={fieldId}
            className="schedule-draft"
            value={text}
            readOnly={busy}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={
              emptyShown || (problem !== null && problem.errors.length > 0) ? true : undefined
            }
            aria-describedby={emptyShown ? errorId : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setDone(null);
            }}
          />
          {emptyShown && (
            <p id={errorId} className="hint error">
              초안을 입력해 주세요.
            </p>
          )}
        </div>
        <p className="admin-actions">
          <button
            ref={previewButton}
            type="button"
            className={previewLook.className}
            style={previewLook.style}
            aria-disabled={busy || undefined}
            aria-describedby={unpreviewed && !ready ? saveHint : undefined}
            onClick={() => {
              if (busy) return;
              if (text.trim() === '') askDraft();
              else {
                setUnpreviewed(false);
                void onPreview();
              }
            }}
          >
            쿠폰 미리보기
          </button>
          <SubmitButton busy={busy} describedBy={saveHint} kind="final">
            쿠폰 저장
          </SubmitButton>
        </p>
        <p id={saveHint} className={unpreviewed && !ready ? 'hint error' : 'hint'}>
          미리보기로 확인한 초안만 저장할 수 있습니다. 미리보기 뒤에 초안을 수정하면 다시 미리보기를
          눌러 주세요.
        </p>
      </form>
      {problem && <ProblemPanel problem={problem} reasons={COUPON_REASON_MESSAGES} />}
      <OfficialPictureBox
        kinds={OFFICIAL_COUPON_KINDS}
        onRequested={onPictureRequested}
        onDone={onPictureDone}
      />
      {done && <p className="done">{done}</p>}
      {preview && stored && (
        <p className="hint error">
          이 공지 주소로 저장한 {storedParts(stored.coupons.length, Boolean(stored.gift))} 있습니다.
          저장하면 모두 이 초안으로 바뀝니다.
          {stored.gift &&
            !preview.notice.gift &&
            ' 이 초안에는 접속 선물이 없어 저장한 접속 선물은 지워집니다.'}
        </p>
      )}
      {preview && <CouponTable notice={preview.notice} caption="쿠폰 미리보기" />}
      <h3>저장한 쿠폰</h3>
      {listError && (
        <p role="alert" className="error">
          {listError}
        </p>
      )}
      {!listError && saved === null && <p role="status">불러오는 중입니다.</p>}
      {saved && saved.notices.length === 0 && (
        <p className="schedule-empty">저장한 쿠폰이 없습니다.</p>
      )}
      {saved?.notices.map((notice) => (
        <div key={notice.sourceUrl} className="schedule-notice">
          <CouponTable notice={notice} caption="저장한 쿠폰" />
        </div>
      ))}
    </section>
  );
}

/** One notice's coupons as a table: code, rewards, period, and the picture key when there is one. */
function CouponTable({ notice, caption }: { notice: CouponNotice; caption: string }) {
  return (
    <div className="schedule-table-wrap">
      <table className="schedule-table">
        <caption>
          <div className="schedule-caption">
            <span className="schedule-caption-title">{caption}</span>
            <span className="schedule-source">
              공지 {notice.noticeDate} ·{' '}
              <a href={notice.sourceUrl} target="_blank" rel="noreferrer noopener">
                <ExternalIcon />
                {notice.sourceUrl}
              </a>
            </span>
          </div>
        </caption>
        <thead>
          <tr>
            <th scope="col">코드</th>
            <th scope="col">보상</th>
            <th scope="col">기간</th>
            <th scope="col">그림</th>
          </tr>
        </thead>
        <tbody>
          {notice.coupons.map((coupon) => (
            <tr key={coupon.code}>
              <td>{coupon.code}</td>
              <td>{coupon.rewards.map(rewardLabel).join(', ')}</td>
              <td>
                <span className="coupon-time">{timeText(coupon.startsAt)}</span>{' '}
                <span className="coupon-time">~ {timeText(coupon.endsAt)}</span>
              </td>
              <td className="coupon-picture-key">
                {coupon.pictureKey ?? (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="visually-hidden">없음</span>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {notice.gift && <GiftTable gift={notice.gift} />}
    </div>
  );
}

/** The notice's 접속 선물 (spec 8 `/admin/coupons` gift): title, rewards, period and picture key. */
function GiftTable({ gift }: { gift: NonNullable<CouponNotice['gift']> }) {
  return (
    <table className="schedule-table">
      <caption>접속 선물</caption>
      <thead>
        <tr>
          <th scope="col">제목</th>
          <th scope="col">보상</th>
          <th scope="col">기간</th>
          <th scope="col">그림</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{gift.title}</td>
          <td>{gift.rewards.map(rewardLabel).join(', ')}</td>
          <td>
            <span className="coupon-time">{timeText(gift.startsAt)}</span>{' '}
            <span className="coupon-time">~ {timeText(gift.endsAt)}</span>
          </td>
          <td className="coupon-picture-key">
            {gift.pictureKey ?? (
              <>
                <span aria-hidden="true">—</span>
                <span className="visually-hidden">없음</span>
              </>
            )}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function SavedSection({
  list,
  error,
  onChanged,
}: {
  list: ScheduleList | null;
  error: string | null;
  onChanged: () => Promise<void>;
}) {
  const titleId = useId();
  const [deleting, setDeleting] = useState<ScheduleNotice | null>(null);
  const [done, setDone] = useDoneLine();
  // The 이 공지 삭제 that opened the confirm, named because WebKit does not focus a clicked button.
  const deleteOpener = useRef<HTMLElement | null>(null);

  return (
    <section aria-labelledby={titleId} className="admin-section">
      <h2 id={titleId}>저장한 일정</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!error && list === null && <p role="status">불러오는 중입니다.</p>}
      {list && list.unreadable > 0 && (
        <p role="alert" className="error">
          이 화면이 읽지 못한 항목이 {list.unreadable}개 있습니다. 서버 로그를 확인해 주세요.
        </p>
      )}
      {done && <p className="done">{done}</p>}
      {list && list.notices.length === 0 && (
        <p className="schedule-empty">저장한 일정이 없습니다.</p>
      )}
      {list?.notices.map((notice) => (
        <div key={notice.sourceUrl} className="schedule-notice">
          <NoticeTable notice={notice} names={list.names} caption="저장한 공지" />
          <p className="admin-actions">
            <button
              type="button"
              className="tool-button danger"
              onClick={(event) => {
                deleteOpener.current = event.currentTarget;
                setDone(null);
                setDeleting(notice);
              }}
            >
              이 공지 삭제
            </button>
          </p>
        </div>
      ))}
      {deleting && (
        <DeleteDialog
          notice={deleting}
          onCancel={() => setDeleting(null)}
          returnFocus={deleteOpener}
          onDeleted={async (message) => {
            setDeleting(null);
            setDone(message);
            await onChanged();
          }}
        />
      )}
    </section>
  );
}

function DeleteDialog({
  notice,
  onCancel,
  returnFocus,
  onDeleted,
}: {
  notice: ScheduleNotice;
  onCancel: () => void;
  returnFocus: RefObject<HTMLElement | null>;
  onDeleted: (message: string) => Promise<void>;
}) {
  // It removes something real: the red ig-danger, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Nothing closes the window while the deletion is on the way.
  const close = () => {
    if (!busy) onCancel();
  };

  async function onConfirm() {
    setBusy(true);
    setError(null);
    try {
      await deleteScheduleNotice(notice.sourceUrl);
      await onDeleted(
        `공지 ${notice.noticeDate}의 항목 ${notice.entries.length}개를 삭제했습니다.`,
      );
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'scheduleNoticeNotFound') {
        await onDeleted(errorMessage(failure));
        return;
      }
      setError(errorMessage(failure, '삭제하지 못했습니다.'));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="이 공지의 일정을 삭제할까요?"
      onClose={close}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
    >
      <div className="dialog-body">
        <p>
          공지 {notice.noticeDate}에서 옮긴 항목 {notice.entries.length}개가 삭제되고 되돌릴 수
          없습니다. 다시 넣으려면 초안을 다시 저장해야 합니다.
        </p>
        <p className="schedule-source">{notice.sourceUrl}</p>
      </div>
      {error && (
        <p role="alert" className="error dialog-error">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button
          type="button"
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={close}
        >
          취소
        </button>
        <button
          type="button"
          className={yes.className}
          style={yes.style}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) void onConfirm();
          }}
        >
          {busy ? '삭제하는 중' : '삭제'}
        </button>
      </p>
    </Dialog>
  );
}

/** The request field of each kind of the Japan base dates. */
const BASELINE_FIELDS = {
  time_attack: 'timeAttack',
  multi_floor_raid: 'multiFloorRaid',
  pickup: 'pickup',
} as const satisfies Partial<Record<Baseline['kind'], keyof BaselinesRequest>>;

type BaselineKind = keyof typeof BASELINE_FIELDS;

/** A real day written "YYYY-MM-DD" (2026-02-30 is not one). */
function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

function isBaselineKind(kind: Baseline['kind']): kind is BaselineKind {
  return Object.hasOwn(BASELINE_FIELDS, kind);
}

function isBaselineRow(row: Baseline): row is Baseline & { kind: BaselineKind } {
  return isBaselineKind(row.kind);
}

function BaselinesSection({
  baselines,
  error,
  onSaved,
}: {
  baselines: Baselines | null;
  error: string | null;
  onSaved: (baselines: Baselines) => void;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="admin-section">
      <h2 id={titleId}>일본 기준일</h2>
      <p className="hint">
        일본 공지로 기록 시작일 이전을 빠짐없이 채웠다면, 채운 기간의 시작일을 종류마다 정합니다.
        비우면 기록 시작일을 씁니다.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!error && baselines === null && <p role="status">불러오는 중입니다.</p>}
      {baselines && (
        <>
          <p className="baseline-first">
            {baselines.firstRecordedDay
              ? `기록 시작일 ${baselines.firstRecordedDay}`
              : '아직 일본 기록이 없습니다.'}
          </p>
          <ul className="baseline-list">
            {baselines.kinds.filter(isBaselineRow).map((row) => (
              <BaselineRow key={row.kind} row={row} all={baselines} onSaved={onSaved} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function BaselineRow({
  row,
  all,
  onSaved,
}: {
  row: Baseline & { kind: BaselineKind };
  all: Baselines;
  onSaved: (baselines: Baselines) => void;
}) {
  const fieldId = useId();
  const formatId = useId();
  const stateId = useId();
  const problemId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(row.jpBackfillFrom ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useDoneLine();

  // A new stored date replaces the field, set while rendering: an effect would also run once
  // after the first render, in a later task, and wipe a date typed before it.
  const [stored, setStored] = useState(row.jpBackfillFrom);
  if (stored !== row.jpBackfillFrom) {
    setStored(row.jpBackfillFrom);
    setValue(row.jpBackfillFrom ?? '');
  }

  /** The three dates as stored, with this kind's replaced: the others stay as they are. */
  async function send(date: string | null) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setDone(null);
    const request: BaselinesRequest = { timeAttack: null, multiFloorRaid: null, pickup: null };
    for (const kind of all.kinds) {
      if (isBaselineKind(kind.kind))
        request[BASELINE_FIELDS[kind.kind]] = kind.jpBackfillFrom ?? null;
    }
    request[BASELINE_FIELDS[row.kind]] = date;
    try {
      onSaved(await saveBaselines(request));
      setDone(date === null ? '비웠습니다.' : '저장했습니다.');
    } catch (error) {
      const refused =
        error instanceof ApiError && error.status === 400
          ? scheduleErrors(error).map((entry) => REASON_MESSAGES[entry.reason])
          : [];
      setProblem(
        refused.length > 0 ? refused.join(' ') : errorMessage(error, '저장하지 못했습니다.'),
      );
    } finally {
      setBusy(false);
    }
  }

  const label = KIND_LABELS[row.kind];
  const current = row.jpBackfillFrom
    ? `지금 ${row.jpBackfillFrom}`
    : all.firstRecordedDay
      ? `기록 시작일 ${all.firstRecordedDay}`
      : '기록 시작일(아직 기록 없음)';

  return (
    <li className="baseline-row">
      <div className="field">
        <label htmlFor={fieldId}>{label}</label>
        {/* Text, not a native date box (direction.md 40.3, 40.4); checked on save. */}
        <IgField
          ref={input}
          id={fieldId}
          type="text"
          value={value}
          readOnly={busy}
          aria-describedby={`${formatId} ${stateId}${problem ? ` ${problemId}` : ''}`}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            // A pasted day often brings a space or a line end along.
            setValue(event.target.value.trim());
            setDone(null);
            setProblem(null);
          }}
        />
        <span id={formatId} className="hint">
          YYYY-MM-DD
        </span>
      </div>
      <p id={stateId} className="hint">
        {current} · 채운 일본 항목 {row.backfilledCount}개
        {row.ignored && (
          <span className="baseline-ignored"> · 채운 항목이 없어 기록 시작일을 씁니다</span>
        )}
      </p>
      <p className="admin-actions">
        <button
          type="button"
          className="text-action"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            if (isDay(value)) void send(value);
            else {
              // Empty or not a day: the press stays on and goes to the field (51.4).
              setDone(null);
              setProblem('날짜를 YYYY-MM-DD로 적어 주세요.');
              input.current?.focus();
            }
          }}
        >
          {label} 기준일 저장
        </button>
        <button
          type="button"
          className="text-action text-action-danger"
          aria-disabled={busy || row.jpBackfillFrom == null ? true : undefined}
          onClick={() => {
            if (row.jpBackfillFrom != null) void send(null);
          }}
        >
          비우기
        </button>
      </p>
      {problem && (
        <p id={problemId} role="alert" className="hint error">
          {problem}
        </p>
      )}
      {done && <p className="hint">{done}</p>}
    </li>
  );
}

/** `update_notices.title` (V60): 1 to 200 characters. */
export const MAX_NOTICE_TITLE = 200;

const NO_NOTICE: UpdateNoticeRequest = { title: '', region: 'kr', noticeDate: '', sourceUrl: '' };

/** A refused field of an update notice as a line; the title has its own length. */
function noticeErrorLine(error: ScheduleError): string {
  if (error.path === '/title' && error.reason === 'invalidText')
    return `제목: 앞뒤 공백과 줄바꿈 없이 1~${MAX_NOTICE_TITLE}자로 입력해 주세요.`;
  const place = { '/sourceUrl': '공지 주소', '/noticeDate': '공지 날짜', '/region': '서버' }[
    error.path
  ];
  return place ? `${place}: ${REASON_MESSAGES[error.reason]}` : errorLine(error);
}

/**
 * The problem of an update notice's save. A duplicate names the stored notice of that address,
 * the one the 409 carries, else the list on the screen's, so the admin edits that one instead
 * (plan 3.2).
 */
function noticeProblemOf(
  error: unknown,
  failed: string,
  stored: UpdateNotice[],
  sourceUrl: string,
): Problem {
  if (error instanceof ApiError && error.code === 'updateNoticeDuplicate') {
    const same = error.existing ?? stored.find((notice) => notice.sourceUrl === sourceUrl);
    return {
      message: same
        ? `${failed} 이미 등록된 공지 주소입니다: ${same.noticeDate} ${same.title}. 고치려면 목록에서 수정을 눌러 주세요.`
        : errorMessage(error, failed),
      errors: [],
    };
  }
  return problemOf(error, failed);
}

/** The local check before a save: the first problem, or null. */
function noticeFormProblem(request: UpdateNoticeRequest): string | null {
  if (request.title === '') return '제목을 입력해 주세요.';
  if (request.title.length > MAX_NOTICE_TITLE)
    return `제목은 ${MAX_NOTICE_TITLE}자까지입니다. 지금 ${request.title.length}자입니다.`;
  if (!isDay(request.noticeDate)) return '공지 날짜를 YYYY-MM-DD로 적어 주세요.';
  if (request.sourceUrl === '') return '공지 주소를 입력해 주세요.';
  return null;
}

/**
 * 업데이트 소식 (plan 2026-12-22-home-update-news, 3.2): one form to add an official notice, or
 * to edit one picked from the list below, and the list with edit and delete. The title is the
 * official one as it is (user 2026-12-22).
 */
function UpdateNoticesSection() {
  const titleId = useId();
  const [notices, setNotices] = useState<UpdateNotice[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<UpdateNoticeRequest>(NO_NOTICE);
  const [editing, setEditing] = useState<UpdateNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useDoneLine();
  const [deleting, setDeleting] = useState<UpdateNotice | null>(null);
  const deleteOpener = useRef<HTMLElement | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const ids = { title: useId(), date: useId(), url: useId(), region: useId(), hint: useId() };

  const reload = useCallback(async () => {
    try {
      setNotices(await fetchUpdateNotices());
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error, '업데이트 소식을 불러오지 못했습니다.'));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  function change(fields: Partial<UpdateNoticeRequest>) {
    setForm((current) => ({ ...current, ...fields }));
    setDone(null);
  }

  function reset() {
    setForm(NO_NOTICE);
    setEditing(null);
    setProblem(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // A pasted title or address often brings a space or a line end along.
    const request = { ...form, title: form.title.trim(), sourceUrl: form.sourceUrl.trim() };
    const local = noticeFormProblem(request);
    if (local !== null) {
      setProblem({ message: local, errors: [] });
      firstField.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    setDone(null);
    const failed = '저장하지 못했습니다.';
    try {
      if (editing) await editUpdateNotice(editing.id, request);
      else await addUpdateNotice(request);
      setDone(editing ? '수정했습니다.' : '추가했습니다.');
      // After the list is back, so the button keeps saying what is being sent until then.
      await reload();
      reset();
    } catch (error) {
      setProblem(noticeProblemOf(error, failed, notices ?? [], request.sourceUrl));
    } finally {
      setBusy(false);
    }
  }

  const invalid = problem !== null || undefined;
  return (
    <section aria-labelledby={titleId} className="admin-section">
      <h2 id={titleId}>업데이트 소식</h2>
      <p id={ids.hint} className="hint">
        공식 공지의 제목을 그대로 옮기고 서버·날짜·주소를 넣습니다. 홈에는 서버마다 최신 3개가
        보입니다. 같은 공지 주소는 한 번만 넣을 수 있습니다.
      </p>
      <form className="form" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={ids.title}>제목</label>
          <IgField
            ref={firstField}
            id={ids.title}
            type="text"
            value={form.title}
            readOnly={busy}
            autoComplete="off"
            aria-invalid={invalid}
            onChange={(event) => change({ title: event.target.value })}
          />
          <span className="hint">공식 공지 제목 그대로, 1~{MAX_NOTICE_TITLE}자</span>
        </div>
        {/* The plate radio row (51.2c), off while sent by aria-disabled, never disabled (51.4). */}
        <Choices
          plate
          locked={busy}
          legend="서버"
          name={ids.region}
          choices={[
            { value: 'kr', label: '한국' },
            { value: 'jp', label: '일본' },
          ]}
          value={form.region}
          onChange={(region) => change({ region })}
        />
        <div className="field">
          <label htmlFor={ids.date}>공지 날짜</label>
          {/* Text, not a native date box (direction.md 40.3, 40.4); checked on save. */}
          <IgField
            id={ids.date}
            type="text"
            value={form.noticeDate}
            readOnly={busy}
            autoComplete="off"
            aria-invalid={invalid}
            onChange={(event) => change({ noticeDate: event.target.value.trim() })}
          />
          <span className="hint">YYYY-MM-DD</span>
        </div>
        <div className="field">
          <label htmlFor={ids.url}>공지 주소</label>
          <IgField
            id={ids.url}
            type="text"
            value={form.sourceUrl}
            readOnly={busy}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid}
            onChange={(event) => change({ sourceUrl: event.target.value })}
          />
        </div>
        <p className="admin-actions">
          {editing && (
            <button
              type="button"
              className="text-action"
              onClick={() => {
                if (!busy) reset();
              }}
            >
              수정 취소
            </button>
          )}
          <SubmitButton busy={busy} describedBy={ids.hint} kind="final">
            {/* Busy is written on the button; the locked 서버 row keeps its look (direction.md 51.4).
                Both words share one cell, so the button keeps the longer width; only the shown one is
                read. */}
            <span className="notice-submit-words">
              <span aria-hidden={busy || undefined} className={busy ? 'is-hidden' : undefined}>
                {editing ? '수정 저장' : '추가'}
              </span>
              <span aria-hidden={!busy || undefined} className={busy ? undefined : 'is-hidden'}>
                {editing ? '저장하는 중' : '추가하는 중'}
              </span>
            </span>
          </SubmitButton>
        </p>
      </form>
      {problem && (
        <div role="alert" className="error schedule-problem">
          <p>{problem.message}</p>
          {problem.errors.length > 0 && (
            <ul>
              {problem.errors.map((error) => (
                <li key={`${error.path} ${error.reason}`}>{noticeErrorLine(error)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {done && <p className="done">{done}</p>}
      {loadError && (
        <p role="alert" className="error">
          {loadError}
        </p>
      )}
      {!loadError && notices === null && <p role="status">불러오는 중입니다.</p>}
      {notices && notices.length === 0 && (
        <p className="schedule-empty">등록한 업데이트 소식이 없습니다.</p>
      )}
      {notices && notices.length > 0 && (
        <ul className="update-notice-list">
          {notices.map((notice) => (
            <li key={notice.id} className="update-notice-row">
              <ServerTag region={notice.region}>
                {notice.region === 'kr' ? '한국' : '일본'}
              </ServerTag>{' '}
              {notice.noticeDate}{' '}
              <a href={notice.sourceUrl} target="_blank" rel="noreferrer noopener">
                <ExternalIcon />
                {notice.title}
              </a>{' '}
              {/* The home opens a Korean notice into the items under its address (design 71.6):
                  0 shows an address that does not match its draft's. */}
              {notice.region === 'kr' && (
                <>
                  <span
                    className={
                      notice.itemCount > 0 ? 'update-notice-count' : 'update-notice-count is-none'
                    }
                  >
                    {notice.itemCount > 0 ? `일정 ${notice.itemCount}개` : '연결된 일정 없음'}
                  </span>{' '}
                </>
              )}
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  if (busy) return;
                  setEditing(notice);
                  setForm({
                    title: notice.title,
                    region: notice.region,
                    noticeDate: notice.noticeDate,
                    sourceUrl: notice.sourceUrl,
                  });
                  setProblem(null);
                  setDone(null);
                  firstField.current?.focus();
                }}
              >
                수정
              </button>
              <button
                type="button"
                className="text-action text-action-danger"
                onClick={(event) => {
                  deleteOpener.current = event.currentTarget;
                  setDone(null);
                  setDeleting(notice);
                }}
              >
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <NoticeDeleteDialog
          notice={deleting}
          onCancel={() => setDeleting(null)}
          returnFocus={deleteOpener}
          onDeleted={async (message) => {
            setDeleting(null);
            if (editing?.id === deleting.id) reset();
            setDone(message);
            await reload();
          }}
        />
      )}
    </section>
  );
}

function NoticeDeleteDialog({
  notice,
  onCancel,
  returnFocus,
  onDeleted,
}: {
  notice: UpdateNotice;
  onCancel: () => void;
  returnFocus: RefObject<HTMLElement | null>;
  onDeleted: (message: string) => Promise<void>;
}) {
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (!busy) onCancel();
  };

  async function onConfirm() {
    setBusy(true);
    setError(null);
    try {
      await deleteUpdateNotice(notice.id);
      await onDeleted(`업데이트 소식 "${notice.title}"을 삭제했습니다.`);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'updateNoticeNotFound') {
        await onDeleted(errorMessage(failure));
        return;
      }
      setError(errorMessage(failure, '삭제하지 못했습니다.'));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="이 업데이트 소식을 삭제할까요?"
      onClose={close}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
    >
      <div className="dialog-body">
        <p>
          {notice.noticeDate} {notice.title} — 홈의 업데이트 소식에서 빠지고 되돌릴 수 없습니다.
        </p>
        <p className="schedule-source">{notice.sourceUrl}</p>
      </div>
      {error && (
        <p role="alert" className="error dialog-error">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button
          type="button"
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={close}
        >
          취소
        </button>
        <button
          type="button"
          className={yes.className}
          style={yes.style}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) void onConfirm();
          }}
        >
          {busy ? '삭제하는 중' : '삭제'}
        </button>
      </p>
    </Dialog>
  );
}
