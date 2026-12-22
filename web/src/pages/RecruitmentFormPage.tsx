import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAccount } from '../account';
import {
  deleteRecruitmentRecord,
  fetchRecruitment,
  fetchRecruitmentBanners,
  fetchRecruitmentRecord,
  fetchStudents,
  type RecruitmentBanner,
  type RecruitmentRecordPage,
  type Student,
  saveRecruitmentRecord,
} from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { StudentPicker } from '../components/editor/StudentPicker';
import { useGameButton } from '../components/GameButton';
import { GoHome, VisitorGuide } from '../components/Guards';
import { IgField, IgTextArea } from '../components/IgField';
import { BannerPicker } from '../components/recruitment/BannerPicker';
import {
  ChipFace,
  Dotted,
  EventBand,
  KIND_WORDS,
  ResultTags,
  ScopeLabel,
  StackChange,
  scopeClass,
} from '../components/recruitment/RecordParts';
import { StackGauge } from '../components/recruitment/StackGauge';
import { useToast } from '../components/Toast';
import { TogglePlate } from '../components/TogglePlate';
import { errorMessage } from '../errorMessages';
import {
  bannerLabel,
  bannerStack,
  digitsOnly,
  type FieldError,
  type FieldName,
  type FormStudent,
  formOf,
  gemsCount,
  keptIdOf,
  kindOf,
  type Live,
  liveHalfFailures,
  liveOf,
  liveTags,
  MEMO_MAX,
  manualReasonText,
  numberOf,
  oneFormPerStudent,
  type PityTag,
  periodText,
  pickupNames,
  type RecordForm,
  rekind,
  requestOf,
  resultSentence,
  SCOPE_LABELS,
  scopeOf,
  TAG_LABELS,
  validate,
  warningText,
} from '../recruitment';
import { TacticNames } from '../tactic/names';
import { copulaOf } from '../tactic/particles';
import { useArrivalFocus } from '../useArrivalFocus';
import { httpText, type SavedState } from './RecruitmentPage';

const LIST = '/me/recruitment';

/**
 * `/me/recruitment/new` and `/me/recruitment/{bannerId}` (direction.md 63.5): one form for a new
 * record and an existing one, the banner being the record's address. Members only.
 */
export function RecruitmentFormPage() {
  const { account } = useAccount();
  const { bannerId } = useParams();
  // A banner ID is digits; anything else is an address the site does not serve (spec 7).
  if (bannerId !== undefined && !/^[1-9][0-9]{0,15}$/.test(bannerId))
    return <GoHome notice="missing" />;
  if (account.status === 'member') {
    // A new address is a new form, with nothing of the one before.
    return (
      <RecruitmentForm key={bannerId ?? 'new'} bannerId={bannerId ? Number(bannerId) : null} />
    );
  }
  return (
    <>
      <title>모집 기록하기 · 몰루 아카이브</title>
      <h1>모집 기록하기</h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '로그인 상태를 확인하지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && <VisitorGuide account={account} />}
    </>
  );
}

type Context = {
  students: Map<number, Student>;
  /** The picker's students: one per student, of two 폼 the one the banners name. */
  oneForm: Student[];
  /** A banner's pickup as the kept 폼 ([keptIdOf]), for every comparison with the chips. */
  keptId: (studentId: number) => number;
  names: TacticNames;
  /** Every recorded banner by ID, for the names in the prefill line and the warnings. */
  banners: Map<number, RecruitmentBanner>;
  /** 천장 결과 자동 계산 (63.7). */
  pityAuto: boolean;
};

const fieldId = (field: FieldName) => `rr-field-${field}`;

function RecruitmentForm({ bannerId }: { bannerId: number | null }) {
  const navigate = useNavigate();
  const toast = useToast();
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [context, setContext] = useState<Context | null>(null);
  const [page, setPage] = useState<RecruitmentRecordPage | null>(null);
  const [form, setForm] = useState<RecordForm>(() => formOf(null, { value: null }));
  const [picking, setPicking] = useState(bannerId === null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState<unknown>(null);
  const savePanel = useRef<HTMLDivElement>(null);
  const picks = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 불러오기 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    setFailed(null);
    Promise.all([
      fetchStudents(controller.signal),
      fetchRecruitment(controller.signal),
      bannerId === null ? null : fetchRecruitmentRecord(bannerId, controller.signal),
    ])
      .then(([all, list, opened]) => {
        const oneForm = oneFormPerStudent(all.students);
        setContext({
          students: new Map(all.students.map((student) => [student.id, student])),
          oneForm,
          keptId: keptIdOf(all.students),
          names: new TacticNames(oneForm, []),
          banners: new Map(
            list.periods.flatMap((period) =>
              period.records.map((record) => [record.banner.id, record.banner] as const),
            ),
          ),
          pityAuto: list.pityAuto,
        });
        if (opened) {
          setPage(opened);
          setForm(formOf(opened.record, opened.prefill));
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailed(error);
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (saveFailed !== null) savePanel.current?.focus();
  }, [saveFailed]);

  // A banner shows the 폼 it names; the chips compare its pickups as the kept 폼.
  const keep = (ids: number[]) => ids.map(context?.keptId ?? ((id: number) => id));
  // 픽업 외 (63.4): the pickups of the period's other banners, so a chip says it as it is added.
  const [otherPickupIds, setOtherPickupIds] = useState<number[]>([]);
  const chosen = page?.banner ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the banner's ID names the period
  useEffect(() => {
    if (chosen === null) return;
    const controller = new AbortController();
    setOtherPickupIds([]);
    periodPickups(chosen)
      .then((named) => {
        if (controller.signal.aborted) return;
        const ids = keep(named);
        setOtherPickupIds(ids);
        const pickupIds = keep(chosen.pickups.map((pickup) => pickup.id));
        setForm((before) => ({
          ...before,
          students: before.students.map((student) => ({
            ...student,
            kind: kindOf(student.studentId, pickupIds, ids),
          })),
        }));
      })
      // shortcut: without the period the chips stay as the server last marked them.
      .catch(() => {});
    return () => controller.abort();
  }, [chosen?.id]);

  // A warning may point at a banner the member never recorded (63.6 "{banner} 기록이 빠져 있어요"):
  // its name comes from that banner's record page. Without it the line stays general.
  const warned = page?.record?.warnings ?? [];
  const unnamed = [
    ...new Set(
      warned
        .map((warning) => warning.bannerId)
        .filter((id): id is number => id != null && context !== null && !context.banners.has(id)),
    ),
  ].join(',');
  // Each banner is asked once: an answer shrinks [unnamed] and must not cancel the others.
  const asked = useRef(new Set<number>());
  const lookups = useRef<AbortController | null>(null);
  // Declared before the lookups, so it runs first: a remount (StrictMode) cancels and asks again.
  useEffect(() => {
    const controller = new AbortController();
    lookups.current = controller;
    return () => {
      controller.abort();
      asked.current.clear();
    };
  }, []);
  useEffect(() => {
    if (unnamed === '') return;
    for (const id of unnamed.split(',').map(Number)) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      fetchRecruitmentRecord(id, lookups.current?.signal)
        .then((found) =>
          setContext(
            (before) =>
              before && { ...before, banners: new Map(before.banners).set(id, found.banner) },
          ),
        )
        // shortcut: a failed lookup keeps the general line; the warning itself still shows.
        .catch(() => {});
    }
  }, [unnamed]);

  const editing = Boolean(page?.record);
  const title = editing ? '모집 기록 고치기' : '모집 기록하기';
  const live =
    page && context
      ? liveOf({
          banner: page.banner,
          star3Pickups: page.banner.pickups.filter(
            // A student the site does not know counts as ★3, as on the server.
            (pickup) => (context.students.get(pickup.id)?.starGrade ?? 3) >= 3,
          ).length,
          form,
          prefill: page.prefill,
          pityAuto: context.pityAuto,
          saved: page.record,
        })
      : null;

  async function pick(banner: RecruitmentBanner) {
    // Only the last pick counts: an older answer that comes back later is dropped.
    const sequence = ++picks.current;
    // One record per banner: a recorded one opens at its own address (63.5).
    if (banner.recorded) {
      navigate(`${LIST}/${banner.id}`, { replace: true });
      return;
    }
    try {
      const opened = await fetchRecruitmentRecord(banner.id);
      if (sequence !== picks.current) return;
      setPage(opened);
      setForm((before) => ({
        ...before,
        students: rekind(before.students, keep(opened.banner.pickups.map((pickup) => pickup.id))),
        startStack: opened.prefill.value == null ? '' : String(opened.prefill.value),
      }));
      setPicking(false);
      setErrors([]);
    } catch (error) {
      if (sequence !== picks.current) return;
      toast('error', `배너를 불러오지 못했습니다.${httpText(error)}`);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const stack = page ? bannerStack(page.banner) : null;
    const found = validate(form, stack);
    setErrors(found);
    if (found.length > 0) {
      document.getElementById(fieldId(found[0].field))?.focus();
      return;
    }
    if (page === null || stack === null) return;
    setBusy(true);
    setSaveFailed(null);
    try {
      const manual = live !== null && live.reason !== null;
      await saveRecruitmentRecord(page.banner.id, requestOf(form, stack, manual));
      toast('done', '기록을 저장했습니다.');
      navigate(LIST, { state: { savedBanner: page.banner.id } satisfies SavedState });
    } catch (error) {
      setBusy(false);
      setSaveFailed(error);
    }
  }

  const errorOf = (field: FieldName) => errors.find((each) => each.field === field)?.text ?? null;

  return (
    <div className="rr-page">
      <title>{`${title} · 몰루 아카이브`}</title>
      <Link className="text-action rr-back" to={LIST}>
        <span aria-hidden="true">‹</span> 내 모집 기록
      </Link>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {failed ? (
        <div role="alert" className="error rr-error">
          <p>
            <strong>모집 기록을 불러오지 못했습니다.</strong> 잠시 뒤 다시 시도해 주세요.
            {httpText(failed)}
          </p>
          <button type="button" className="text-action" onClick={() => setAttempt(attempt + 1)}>
            다시 불러오기
          </button>
        </div>
      ) : context === null || (bannerId !== null && page === null) ? (
        <p role="status">불러오는 중</p>
      ) : (
        <form className="rr-columns rr-form" onSubmit={submit} noValidate>
          <div className="rr-form-parts">
            {saveFailed !== null && (
              <div ref={savePanel} tabIndex={-1} role="alert" className="error rr-error">
                <p>
                  <strong>기록을 저장하지 못했습니다.</strong> 잠시 뒤 다시 시도해 주세요.
                  {httpText(saveFailed)}
                </p>
              </div>
            )}
            <Part title="배너">
              {picking || page === null ? (
                <BannerPicker
                  chosen={page?.banner.id ?? null}
                  students={context.students}
                  onPick={pick}
                  onCancel={page === null ? null : () => setPicking(false)}
                  invalid={errorOf('banner') ? `${fieldId('banner')}-error` : null}
                  error={errorOf('banner')}
                />
              ) : (
                <ChosenBanner
                  banner={page.banner}
                  faceUrl={context.students.get(page.banner.pickups[0]?.id ?? -1)?.imageUrl}
                  onChange={bannerId === null ? () => setPicking(true) : null}
                />
              )}
            </Part>
            {page !== null && live !== null && (
              <RecordFields
                page={page}
                live={live}
                otherPickupIds={otherPickupIds}
                form={form}
                setForm={setForm}
                context={context}
                errorOf={errorOf}
              />
            )}
          </div>
          <aside className="rr-side">
            <Summary
              page={page}
              live={live}
              form={form}
              context={context}
              busy={busy}
              onDeleted={() => {
                toast('done', '기록을 삭제했습니다.');
                navigate(LIST);
              }}
            />
          </aside>
        </form>
      )}
    </div>
  );
}

/**
 * A period's banners by period ID, kept for the visit: no endpoint gives one period, so the first
 * open pages through the picker's pages, newest first, and later opens of that period ask nothing.
 */
const periods = new Map<number, Promise<RecruitmentBanner[]>>();

/** Test-only: forgets every period, so one test's banners never answer another's. */
export function forgetPeriodsForTests() {
  periods.clear();
}

async function findPeriod(periodId: number): Promise<RecruitmentBanner[]> {
  for (let page = 0; ; page++) {
    const found = await fetchRecruitmentBanners({ page });
    const period = found.periods.find((each) => each.id === periodId);
    if (period) return period.banners;
    if (!found.hasMore) return [];
  }
}

/** The pickups of [banner]'s period's other banners. Shared, so no one form cancels the ask. */
async function periodPickups(banner: RecruitmentBanner): Promise<number[]> {
  let banners = periods.get(banner.periodId);
  if (!banners) {
    banners = findPeriod(banner.periodId);
    periods.set(banner.periodId, banners);
    // A failed ask is not kept: the next open asks again.
    banners.catch(() => periods.delete(banner.periodId));
  }
  return (await banners)
    .filter((each) => each.id !== banner.id)
    .flatMap((each) => each.pickups.map((pickup) => pickup.id));
}

function Part({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="surface rr-part" aria-labelledby={id}>
      <div className="rr-surface-head">
        <h2 id={id}>{title}</h2>
        {meta && <span className="rr-surface-meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

function ChosenBanner({
  banner,
  faceUrl,
  onChange,
}: {
  banner: RecruitmentBanner;
  faceUrl: string | null | undefined;
  /** Reopens the picker; none on a saved record, whose banner is its address (63.5). */
  onChange: (() => void) | null;
}) {
  const name = pickupNames(banner);
  return (
    <div className={`rr-chosen ${scopeClass(banner)}`}>
      <span className="rr-pick-face is-large">
        <ChipFace url={faceUrl} size={56} />
      </span>
      <span className="rr-pick-text">
        <span className="rr-pick-name" title={name}>
          {name}
        </span>
        <EventBand banner={banner} />
        <span className="rr-pick-meta">
          <Dotted
            parts={[
              <ScopeLabel key="scope" scope={scopeOf(banner)} />,
              ...(banner.rerun ? ['복각'] : []),
            ]}
          />
        </span>
        {/* The period on its own line, so no "·" is left at a line's end (63.5). */}
        <span className="rr-pick-meta rr-nowrap">{periodText(banner.startsAt, banner.endsAt)}</span>
      </span>
      {onChange && (
        <button type="button" className="text-action" onClick={onChange}>
          바꾸기
        </button>
      )}
    </div>
  );
}

type SetForm = (change: (before: RecordForm) => RecordForm) => void;

/** A number field with its unit inside (51.2), digits only, its error under it. */
function NumberField({
  field,
  label,
  hint,
  unit,
  value,
  onChange,
  error,
}: {
  field: FieldName;
  label: string;
  hint?: ReactNode;
  unit?: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
}) {
  const id = fieldId(field);
  return (
    <div className="field rr-number">
      <label htmlFor={id}>
        {label}
        {hint && <span className="rr-label-hint"> {hint}</span>}
      </label>
      <IgField
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(digitsOnly(event.target.value))}
        aria-invalid={error !== null || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        end={unit && <span className="rr-unit">{unit}</span>}
      />
      {error && (
        <p id={`${id}-error`} className="hint error">
          {error}
        </p>
      )}
    </div>
  );
}

function RecordFields({
  page,
  live,
  otherPickupIds,
  form,
  setForm,
  context,
  errorOf,
}: {
  page: RecruitmentRecordPage;
  live: Live;
  otherPickupIds: number[];
  form: RecordForm;
  setForm: SetForm;
  context: Context;
  errorOf: (field: FieldName) => string | null;
}) {
  const set = (change: Partial<RecordForm>) => setForm((before) => ({ ...before, ...change }));
  const pulls = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  const memoCount = form.memo.length;
  return (
    <>
      <Part title="모집 횟수" meta="이 배너에서 한 모든 모집">
        <div className="rr-fields">
          <NumberField
            field="gemPulls"
            label="청휘석"
            unit="회"
            value={form.gemPulls}
            onChange={(gemPulls) => set({ gemPulls })}
            error={errorOf('gemPulls')}
          />
          <NumberField
            field="ticketPulls"
            label="티켓"
            unit="회"
            value={form.ticketPulls}
            onChange={(ticketPulls) => set({ ticketPulls })}
            error={errorOf('ticketPulls')}
          />
          <NumberField
            field="freePulls"
            label="무료"
            unit="회"
            value={form.freePulls}
            onChange={(freePulls) => set({ freePulls })}
            error={errorOf('freePulls')}
          />
        </div>
        <p className="rr-sum">
          <span>
            모두 <strong>{pulls}회</strong>
          </span>
          <span>
            쓴 청휘석 <strong>{gemsCount(numberOf(form.gemPulls))}개</strong>
          </span>
        </p>
      </Part>
      <StarPart
        page={page}
        otherPickupIds={otherPickupIds}
        form={form}
        setForm={setForm}
        context={context}
        errorOf={errorOf}
      />
      <StackPart
        page={page}
        live={live}
        form={form}
        setForm={setForm}
        context={context}
        errorOf={errorOf}
      />
      <Part title="메모" meta="나만 봐요">
        <IgTextArea
          aria-label="메모"
          className="rr-memo-field"
          maxLength={MEMO_MAX}
          value={form.memo}
          onChange={(event) => set({ memo: event.target.value.slice(0, MEMO_MAX) })}
        />
        <p className="rr-counter" aria-live={memoCount >= 450 ? 'polite' : undefined}>
          {memoCount} / {MEMO_MAX}
        </p>
      </Part>
    </>
  );
}

function StarPart({
  page,
  otherPickupIds,
  form,
  setForm,
  context,
  errorOf,
}: {
  page: RecruitmentRecordPage;
  otherPickupIds: number[];
  form: RecordForm;
  setForm: SetForm;
  context: Context;
  errorOf: (field: FieldName) => string | null;
}) {
  const [choosing, setChoosing] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const pickupIds = page.banner.pickups.map((pickup) => context.keptId(pickup.id));
  const add = (studentId: number) =>
    setForm((before) => ({
      ...before,
      students: [
        ...before.students,
        { studentId, kind: kindOf(studentId, pickupIds, otherPickupIds), pityTag: null },
      ],
    }));
  const nameOf = (studentId: number) => context.students.get(studentId)?.name ?? '알 수 없는 학생';
  return (
    <Part title="나온 ★3">
      <div className="rr-star-row">
        <NumberField
          field="star3Count"
          label="★3 수"
          unit="명"
          value={form.star3Count}
          onChange={(star3Count) => setForm((before) => ({ ...before, star3Count }))}
          error={errorOf('star3Count')}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={form.studentsUnnamed}
            onChange={(event) =>
              setForm((before) => ({ ...before, studentsUnnamed: event.target.checked }))
            }
          />
          <span>학생은 적지 않기</span>
        </label>
      </div>
      {!form.studentsUnnamed && (
        <>
          <p className="rr-label">
            어떤 학생이 나왔나요{' '}
            <span className="rr-quiet">
              {numberOf(form.star3Count)}명 중 {form.students.length}명
            </span>
          </p>
          <ul className="rr-chips is-form">
            {form.students.map((entry, index) => {
              const name = nameOf(entry.studentId);
              const word = KIND_WORDS[entry.kind];
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: a duplicate is two chips of one student
                <li key={index} className={`rr-chip is-${entry.kind}`}>
                  <ChipFace url={context.students.get(entry.studentId)?.imageUrl} size={26} />
                  <span className="rr-chip-name">{name}</span>
                  {word && <span className="rr-chip-word">{word}</span>}
                  <button
                    type="button"
                    className="rr-chip-remove"
                    aria-label={`${name} 빼기`}
                    onClick={() =>
                      setForm((before) => ({
                        ...before,
                        students: before.students.filter((_, at) => at !== index),
                      }))
                    }
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="rr-adds">
            {page.banner.pickups.map((pickup) => (
              <button
                key={pickup.id}
                type="button"
                className="rr-add"
                onClick={() => add(context.keptId(pickup.id))}
              >
                <span className="rr-add-shape">
                  <ChipFace url={context.students.get(pickup.id)?.imageUrl} size={26} />+{' '}
                  {pickup.name}
                </span>
              </button>
            ))}
            <button ref={opener} type="button" className="rr-add" onClick={() => setChoosing(true)}>
              <span className="rr-add-shape">+ 다른 ★3 학생 고르기</span>
            </button>
          </p>
        </>
      )}
      {choosing && (
        <StudentPicker
          title="★3 학생 고르기"
          choices={context.oneForm
            .filter((student) => student.starGrade === 3)
            .map((student) => ({ student }))}
          toNamed={(student) => context.names.student(student.id)}
          onPick={(student) => {
            setChoosing(false);
            add(student.id);
          }}
          onClose={() => setChoosing(false)}
          returnFocus={opener}
        />
      )}
    </Part>
  );
}

const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '다섯째'];

function StackPart({
  page,
  live,
  form,
  setForm,
  context,
  errorOf,
}: {
  page: RecruitmentRecordPage;
  live: Live;
  form: RecordForm;
  setForm: SetForm;
  context: Context;
  errorOf: (field: FieldName) => string | null;
}) {
  const { banner, record, prefill } = page;
  const stack = bannerStack(banner);
  const scope = scopeOf(banner);
  const colour = banner.stackScope === 'special' ? '분홍' : '파란';
  const nameOf = (id: number) => {
    const known = context.banners.get(id);
    return known ? bannerLabel(known) : null;
  };
  const from = prefill.fromBannerId == null ? null : prefill.fromBannerId;
  const fromLink =
    from === null ? null : <Link to={`${LIST}/${from}`}>{nameOf(from) ?? '지난 기록'}</Link>;
  let prefillLine: ReactNode = null;
  // The previous record of the scope may have no end stack (value null): then nothing was filled,
  // the field stays empty, and only the ask for the game's number shows.
  if (prefill.value == null) {
    prefillLine = `게임의 ${colour} 숫자를 적어 주세요.`;
  } else if (record?.startStackTyped && fromLink) {
    prefillLine = (
      <>
        직접 고친 값이에요. 지난 기록 {fromLink}의 끝 스택은{' '}
        {copulaOf(String(prefill.value), '이에요', '예요')}.
      </>
    );
  } else if (fromLink) {
    prefillLine = <>시작 스택은 지난 기록 {fromLink}의 끝 스택에서 채웠어요. 다르면 고쳐 주세요.</>;
  } else if (prefill.value === 0) {
    prefillLine = '이 스택의 첫 기록이라 0에서 시작해요.';
  }

  const manual = live.reason !== null;
  const warnings = live.warnings;
  const sentence = resultSentence(live, pickupNames(banner));
  const scopeLabel = scope ? SCOPE_LABELS[scope] : '';
  const start = form.startStack === '' ? null : numberOf(form.startStack);
  const end = form.endStack === '' ? null : numberOf(form.endStack);

  return (
    <Part title="스택" meta={<ScopeLabel scope={scope} />}>
      {stack === 'before' && <p className="hint">11월 10일 이전 배너라 스택을 적지 않아요.</p>}
      {stack === 'none' && <p className="hint">스택이 없는 배너라 스택을 적지 않아요.</p>}
      {stack === 'endOnly' && (
        <p className="hint">11월 10일에 스택이 생긴 배너라 시작 스택은 적지 않아요.</p>
      )}
      {(stack === 'full' || stack === 'endOnly') && (
        <div className="rr-fields">
          {stack === 'full' && (
            <NumberField
              field="startStack"
              label="시작 스택"
              value={form.startStack}
              onChange={(startStack) => setForm((before) => ({ ...before, startStack }))}
              error={errorOf('startStack')}
            />
          )}
          <NumberField
            field="endStack"
            label="끝 스택"
            // Under 30rem "게임의" goes, so the label keeps one line (design-followup-7).
            hint={
              <>
                <span className="rr-hint-game">게임의 </span>
                {colour} 숫자
              </>
            }
            value={form.endStack}
            onChange={(endStack) => setForm((before) => ({ ...before, endStack }))}
            error={errorOf('endStack')}
          />
        </div>
      )}
      {stack === 'full' && prefillLine && <p className="hint rr-prefill">{prefillLine}</p>}
      {stack === 'full' && scope && end !== null && (
        <StackGauge
          scope={scope}
          name="이 배너에서"
          value={end}
          start={start}
          foot={<span>{start === null ? `→ ${end}` : `${start}에서 시작 → ${end}`}</span>}
        />
      )}
      {!manual && (
        <div className={`rr-result-box ${scopeClass(banner)}`} aria-live="polite">
          <p className="rr-result">
            <ResultTags tags={liveTags(live, form)} manual={false} />
            <strong>{pickupNames(banner)}</strong>
          </p>
          {sentence && <p className="rr-result-sentence">{sentence}</p>}
        </div>
      )}
      {manual && (
        <ManualTags page={page} live={live} form={form} setForm={setForm} context={context} />
      )}
      {warnings.length > 0 && (
        <ul className="rr-warnings" aria-live="polite">
          {warnings.map((warning, index) => {
            const [line, check] = warningText(warning, {
              scopeLabel,
              star3Count: numberOf(form.star3Count),
              startStack: live.start,
              names: nameOf,
            });
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: warnings have no ID of their own
              <li key={index} id={`rr-warning-${index}`} tabIndex={-1} className="rr-warning">
                <span className="rr-warning-mark" aria-hidden="true">
                  !
                </span>
                <span>
                  {line}
                  {check && <span className="rr-warning-check">{check}</span>}
                  {warning.code === 'sameScopeInPeriod' && !manual && (
                    <button
                      type="button"
                      className="text-action"
                      onClick={() => setForm((before) => ({ ...before, ownChoice: true }))}
                    >
                      직접 고르기
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Part>
  );
}

/** The manual tags (63.6 "Manual tags"): one toggle per copy of a pickup, then the 반천장 실패 stepper. */
function ManualTags({
  page,
  live,
  form,
  setForm,
  context,
}: {
  page: RecruitmentRecordPage;
  live: Live;
  form: RecordForm;
  setForm: SetForm;
  context: Context;
}) {
  const reason = live.reason;
  const pickups = form.students
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.kind === 'pickup');
  const seen = new Map<number, number>();
  const setTag = (index: number, pityTag: PityTag) =>
    setForm((before) => ({
      ...before,
      students: before.students.map(
        (each, at): FormStudent => (at === index ? { ...each, pityTag } : each),
      ),
    }));
  const failures = liveHalfFailures(live, form);
  const setFailures = (value: number) =>
    setForm((before) => ({ ...before, halfFailures: String(Math.max(0, Math.min(value, 99))) }));
  return (
    <div className={`rr-result-box is-manual ${scopeClass(page.banner)}`}>
      {reason === 'ownChoice' ? (
        <p className="rr-manual-head">{manualReasonText('ownChoice')}</p>
      ) : (
        <p className="rr-manual-head">
          천장 결과는 직접 골라 주세요.{' '}
          {reason && <span className="rr-quiet">{manualReasonText(reason)}</span>}
        </p>
      )}
      {!form.studentsUnnamed && pickups.length === 0 && (
        <p className="rr-result">
          <ResultTags tags={[{ kind: 'noPickup', text: '픽업 못 얻음' }]} manual={false} />
        </p>
      )}
      {!form.studentsUnnamed &&
        pickups.map(({ entry, index }, nthPickup) => {
          const name = context.students.get(entry.studentId)?.name ?? '알 수 없는 학생';
          const copies = pickups.filter((each) => each.entry.studentId === entry.studentId).length;
          const nth = (seen.get(entry.studentId) ?? 0) + 1;
          seen.set(entry.studentId, nth);
          const label = copies > 1 ? `${name} · ${ORDINALS[nth - 1] ?? `${nth}번째`}` : name;
          return (
            <div key={index} className="rr-manual-row">
              <span className="rr-manual-name" id={`rr-tag-${index}`}>
                <ChipFace url={context.students.get(entry.studentId)?.imageUrl} size={26} />
                {label}
              </span>
              <TogglePlate<PityTag>
                role="group"
                aria-labelledby={`rr-tag-${index}`}
                parts={(['natural', 'half', 'ceiling'] as const).map((value) => ({
                  value,
                  label: TAG_LABELS[value],
                }))}
                // An untouched copy shows the rule's tag, which saving keeps (plan 5.4).
                isOn={(value) => (entry.pityTag ?? live.derived?.tags[nthPickup]) === value}
                onPress={(value) => setTag(index, value)}
              />
            </div>
          );
        })}
      <div className="rr-manual-row">
        <span className="rr-manual-name" id="rr-half-failures-label">
          반천장 실패
        </span>
        <span className="rr-stepper">
          <button
            type="button"
            aria-label="반천장 실패 줄이기"
            onClick={() => setFailures(failures - 1)}
          >
            −
          </button>
          <input
            inputMode="numeric"
            aria-labelledby="rr-half-failures-label"
            value={form.halfFailures === '' ? String(failures) : form.halfFailures}
            onChange={(event) =>
              setForm((before) => ({
                ...before,
                halfFailures: digitsOnly(event.target.value).slice(0, 2),
              }))
            }
          />
          <button
            type="button"
            aria-label="반천장 실패 늘리기"
            onClick={() => setFailures(failures + 1)}
          >
            +
          </button>
        </span>
      </div>
    </div>
  );
}

/** 저장할 내용 (63.5): the banner, four values, the saved result, and the actions. */
function Summary({
  page,
  live,
  form,
  context,
  busy,
  onDeleted,
}: {
  page: RecruitmentRecordPage | null;
  live: Live | null;
  form: RecordForm;
  context: Context;
  busy: boolean;
  onDeleted: () => void;
}) {
  const id = useId();
  const save = useGameButton('final', { small: true });
  const cancel = useGameButton('sub', { small: true });
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Set at once, before the next press: a second confirm or a press during a save sends nothing.
  const deletingNow = useRef(false);
  const deleteOpener = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const actions = (
    <p className="rr-actions">
      {page?.record && (
        <button
          ref={deleteOpener}
          type="button"
          className="text-action text-action-danger"
          aria-disabled={deleting || undefined}
          onClick={() => {
            if (!deletingNow.current) setConfirming(true);
          }}
        >
          삭제
        </button>
      )}
      <Link className={cancel.className} style={cancel.style} to={LIST}>
        취소
      </Link>
      <button type="submit" className={save.className} style={save.style}>
        {busy ? '저장하는 중' : '저장'}
      </button>
    </p>
  );
  if (page === null || live === null) {
    return (
      <section className="rr-note" aria-labelledby={id}>
        <h2 id={id}>배너를 먼저 골라 주세요</h2>
        <p className="hint">
          기록함 표시가 있는 배너를 고르면 그 기록을 고칩니다. 배너 하나에 기록은 하나예요.
        </p>
        {actions}
      </section>
    );
  }
  const { banner } = page;
  const pulls = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  const stack = bannerStack(banner);
  const pickupCount = form.studentsUnnamed
    ? 0
    : form.students.filter((each) => each.kind === 'pickup').length;
  const warnings = live.warnings.length;
  const name = pickupNames(banner);
  return (
    <section className={`surface rr-summary ${scopeClass(banner)}`} aria-labelledby={id}>
      <div className="rr-surface-head">
        <h2 id={id}>저장할 내용</h2>
      </div>
      <div className="rr-chosen">
        <span className="rr-pick-face">
          <ChipFace url={context.students.get(banner.pickups[0]?.id ?? -1)?.imageUrl} size={48} />
        </span>
        <span className="rr-pick-text">
          <span className="rr-pick-name" title={name}>
            {name}
          </span>
          <EventBand banner={banner} small />
          <span className="rr-pick-meta rr-nowrap">
            {periodText(banner.startsAt, banner.endsAt)}
          </span>
        </span>
      </div>
      <dl className="rr-values">
        <div>
          <dt>모집</dt>
          <dd>{pulls}회</dd>
        </div>
        <div>
          <dt>쓴 청휘석</dt>
          <dd>{gemsCount(numberOf(form.gemPulls))}개</dd>
        </div>
        <div>
          <dt>★3</dt>
          <dd>
            {numberOf(form.star3Count)}명 <small>픽업 {pickupCount}</small>
          </dd>
        </div>
        <div>
          <dt>스택</dt>
          <dd>
            {(stack === 'full' || stack === 'endOnly') && (
              <StackChange
                start={
                  stack === 'full' && form.startStack !== '' ? numberOf(form.startStack) : null
                }
                end={form.endStack === '' ? null : numberOf(form.endStack)}
              />
            )}
          </dd>
        </div>
      </dl>
      {
        <p className="rr-result">
          <ResultTags tags={liveTags(live, form)} manual={live.reason !== null} />
          {warnings > 0 && (
            <button
              type="button"
              className="text-action"
              onClick={() => document.getElementById('rr-warning-0')?.focus()}
            >
              경고 {warnings}개
            </button>
          )}
        </p>
      }
      {actions}
      {confirming && (
        <ConfirmDialog
          title="기록 삭제"
          confirm="삭제"
          danger
          onConfirm={async () => {
            if (deletingNow.current || busy) return;
            deletingNow.current = true;
            setConfirming(false);
            setDeleting(true);
            try {
              await deleteRecruitmentRecord(banner.id);
              onDeleted();
            } catch (error) {
              deletingNow.current = false;
              setDeleting(false);
              toast('error', `기록을 삭제하지 못했습니다.${httpText(error)}`);
            }
          }}
          onCancel={() => setConfirming(false)}
          returnFocus={deleteOpener}
        >
          <p>{bannerLabel(banner)} 기록을 삭제합니다. 되돌릴 수 없습니다.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
