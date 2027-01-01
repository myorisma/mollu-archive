import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useAccount } from '../account';
import {
  type AddNewStudents,
  ApiError,
  addMyStudents,
  deleteRecruitmentRecord,
  fetchMyStudents,
  fetchRecruitment,
  fetchRecruitmentBanners,
  fetchRecruitmentRecord,
  fetchStudents,
  type RecruitmentBanner,
  type RecruitmentList,
  type RecruitmentPeriodRecords,
  type RecruitmentRecord,
  type RecruitmentRecordPage,
  type Student,
  saveRecruitmentRecord,
  saveRecruitmentSettings,
} from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { useGameButton } from '../components/GameButton';
import { useIcons } from '../components/GameIcons';
import { GoHome, VisitorGuide } from '../components/Guards';
import { IgField, IgTextArea } from '../components/IgField';
import { InlineHelp } from '../components/InlineHelp';
import { BannerPicker } from '../components/recruitment/BannerPicker';
import { type ExchangeCopy, ExchangePart } from '../components/recruitment/ExchangePart';
import { GuideLink } from '../components/recruitment/GuideLink';
import {
  ChipFace,
  Dotted,
  EventLine,
  ResultTags,
  ScopeLabel,
  StackChange,
  scopeClass,
} from '../components/recruitment/RecordParts';
import { StackGauge } from '../components/recruitment/StackGauge';
import { StarPicks } from '../components/recruitment/StarPicks';
import { Tag } from '../components/Tag';
import { useToast } from '../components/Toast';
import { TogglePlate } from '../components/TogglePlate';
import { errorMessage } from '../errorMessages';
import {
  addCopy,
  type BannerType,
  backOnSaved,
  bannerLabel,
  bannerStack,
  digitsOnly,
  exchangeTiles,
  type FieldError,
  type FieldName,
  type FormStudent,
  formOf,
  gemsCount,
  keptIdOf,
  kindOf,
  type Live,
  liveCountedParts,
  liveHalfFailures,
  liveOf,
  liveTags,
  MEMO_MAX,
  manualReasonText,
  moveCopy,
  movedForm,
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
  type Scope,
  STACK_RULE_LINE,
  scopeOf,
  star3Of,
  storedCount,
  switchUnnamed,
  TAG_LABELS,
  validate,
  warningText,
} from '../recruitment';
import { type GemBanner, periodSplits } from '../recruitmentGems';
import {
  changePeriod,
  keepSaved,
  markNew,
  type NewAction,
  type NewMarks,
  type NewView,
  newOf as newIn,
  relisted,
  seedNew,
  sentNew,
} from '../recruitmentNew';
import { copulaOf } from '../tactic/particles';
import { useArrivalFocus } from '../useArrivalFocus';
import { type AddedStudent, httpText, type SavedState } from './RecruitmentPage';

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
      {/* The guide is public: the signed-out row has its link too (72.8). */}
      <div className="rr-head">
        <h1>모집 기록하기</h1>
        <GuideLink newTab />
      </div>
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
  /** The picker's ★3 students: one per student, of two 폼 the one the banners name. */
  star3: Student[];
  /** 내 학생, for the New default, the picker's "내 학생" and the owned notice (72.3). */
  owned: Set<number>;
  /** A banner's pickup as the kept 폼 ([keptIdOf]), for every comparison with the picks. */
  keptId: (studentId: number) => number;
  /** Every recorded banner by ID, for the names in the prefill line and the warnings. */
  banners: Map<number, RecruitmentBanner>;
  /** The old rule's exchanged students by period ID, with 초회 and New (72.6). */
  exchanges: Map<
    number,
    ReturnType<
      typeof exchangeTiles<NonNullable<RecruitmentPeriodRecords['exchanges']>['students'][number]>
    >
  >;
  /** 천장 결과 자동 계산 (63.7). */
  pityAuto: boolean;
  /** New 학생을 내 학생에 (72.6). */
  addNewStudents: AddNewStudents;
  /** The member's periods, for the period's 청휘석 as typed (72.1). */
  periods: RecruitmentPeriodRecords[];
};

/** After a save that has New students to offer (72.7): the question in the save area. */
export type AskState = { ask?: { studentIds: number[]; recruitedOn: string } };

const KST = 9 * 60 * 60 * 1000;
const kstDay = (at: number) => new Date(at + KST).toISOString().slice(0, 10);

/** 모집한 날 of an added New student: the banner's (or period's) Korean start, not after today (plan 7.2). */
export function recruitedOnOf(banner: Pick<RecruitmentBanner, 'startsAt'>): string {
  const start = kstDay(Date.parse(banner.startsAt));
  const today = kstDay(Date.now());
  // ISO dates order as text: the earlier of the two.
  return [start, today].sort()[0];
}

const fieldId = (field: FieldName) => `rr-field-${field}`;

function RecruitmentForm({ bannerId }: { bannerId: number | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  // Read once: a reload or Back must not ask again (review minor 4).
  const [askState, setAskState] = useState<AskState['ask'] | null>(null);
  useEffect(() => {
    const ask = (location.state as AskState | null)?.ask;
    if (!ask) return;
    setAskState(ask);
    navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);
  const toast = useToast();
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [context, setContext] = useState<Context | null>(null);
  const [page, setPage] = useState<RecruitmentRecordPage | null>(null);
  // The record as opened at its address; [page] follows the banner picked (plan 4.4).
  const [saved, setSaved] = useState<RecruitmentRecordPage | null>(null);
  const [form, setForm] = useState<RecordForm>(() => formOf(null, { value: null }));
  // From 2026-11-10 the member types the banner's total; the form's 청휘석 field holds the rest.
  const [total, setTotal] = useState('');
  // The form as last drawn, for a pick whose banner comes back after an edit.
  const formRef = useRef(form);
  formRef.current = form;
  const [picking, setPicking] = useState(bannerId === null);
  // The picker and 바꾸기 take each other's place, so the focus would drop to the body. Open: the
  // list (the search would raise a phone's keyboard), the page kept where it is. Close: 바꾸기,
  // unless the reader has moved on while a pick loaded.
  const changeBanner = useRef<HTMLButtonElement>(null);
  const wasPicking = useRef(picking);
  useEffect(() => {
    if (wasPicking.current === picking) return;
    wasPicking.current = picking;
    if (picking) document.getElementById(fieldId('banner'))?.focus({ preventScroll: true });
    else if (document.activeElement === document.body) changeBanner.current?.focus();
  }, [picking]);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState<unknown>(null);
  const savePanel = useRef<HTMLDivElement>(null);
  const picks = useRef(0);
  /** The pick whose record is still loading, if it is the last one. */
  const loading = useRef<number | null>(null);
  /** 저장 was pressed while the last pick loads: the button says so until it lands (design, PR 607). */
  const [waiting, setWaiting] = useState(false);
  const waitedOn = useRef<number | null>(null);
  // The period's exchanges as changed in this form (94.1); null: as saved, and not sent.
  const [swaps, setSwaps] = useState<{ periodId: number; copies: ExchangeCopy[] } | null>(null);
  const [swapSaid, setSwapSaid] = useState('');
  // For a pick: the edits as they are when its banner lands, not as they were when it was pressed.
  const swapsNow = useRef(swaps);
  swapsNow.current = swaps;
  // The banner a pick into another period emptied the edits for: said once, under the chosen
  // banner, never in 천장 교환 (design, PR 640 r2); the next pick or a save takes it away.
  const [emptiedOn, setEmptiedOn] = useState<number | null>(null);
  // New by student and period for both lists, seeded once from what is stored (94.1, review r4).
  const [marks, setMarks] = useState<NewMarks>(NO_MARKS);
  const marksNow = useRef(marks);
  marksNow.current = marks;
  // For a pick: the period on show when its banner lands, which an earlier pick may have changed.
  const pageNow = useRef<RecruitmentRecordPage | null>(null);
  pageNow.current = page;

  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 불러오기 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    setFailed(null);
    Promise.all([
      fetchStudents(controller.signal),
      fetchRecruitment(controller.signal),
      fetchMyStudents(controller.signal),
      bannerId === null ? null : fetchRecruitmentRecord(bannerId, controller.signal),
    ])
      .then(([all, list, mine, opened]) => {
        const parts = listParts(list);
        setContext({
          students: new Map(all.students.map((student) => [student.id, student])),
          star3: oneFormPerStudent(all.students).filter((student) => student.starGrade === 3),
          owned: new Set(mine.students.map((each) => each.studentId)),
          keptId: keptIdOf(all.students),
          ...parts,
        });
        const opening = opened ? formOf(opened.record, opened.prefill) : null;
        // Every period's stored exchanges, also on a new record that picks its banner later.
        setMarks(seedNew(opening?.students ?? [], parts.exchanges));
        if (opened && opening) {
          setPage(opened);
          if (opened.record) setSaved(opened);
          setForm(opening);
          setTotal(opened.record ? String(opened.record.pulls) : '');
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
  const [otherBanners, setOtherBanners] = useState<RecruitmentBanner[]>([]);
  const chosen = page?.banner ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the banner's ID names the period
  useEffect(() => {
    if (chosen === null) return;
    const controller = new AbortController();
    setOtherPickupIds([]);
    setOtherBanners([]);
    periodBanners(chosen)
      .then((others) => {
        if (controller.signal.aborted) return;
        const ids = keep(others.flatMap((each) => each.pickups.map((pickup) => pickup.id)));
        setOtherPickupIds(ids);
        setOtherBanners(others);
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

  const editing = saved !== null;
  // The record's saved banner while another one is picked: the save moves it (plan 4.4).
  const movedFrom = saved !== null && page?.banner.id !== saved.banner.id ? saved.banner.id : null;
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

  // From 2026-11-10 (72.1): the period's 청휘석 with what is typed here, or null for the old fields.
  const line =
    page && context && computedGems(page.banner, context.periods)
      ? periodLine(
          context.periods,
          page.banner,
          {
            pulls: numberOf(total),
            otherTicketPulls: numberOf(form.ticketPulls),
            freePulls: numberOf(form.freePulls),
          },
          movedFrom,
        )
      : null;

  const exchange =
    page && context && bannerStack(page.banner) === 'before'
      ? exchangeState(page, saved, context, form, swaps, marks, otherPickupIds, otherBanners)
      : null;
  const view: NewView = exchange?.view ?? {
    periodId: page?.banner.periodId ?? 0,
    held: form.students.map((each) => each.studentId),
    named: !form.studentsUnnamed,
    exchanged: [],
  };
  const studentNew = (studentId: number) => newIn(marks, view, studentId);
  const mark = (action: NewAction) => setMarks((before) => markNew(before, view, action));
  // The list's 「천장 교환」 lands here (78.1): once the part is drawn its heading takes the focus.
  const landed = useRef(false);
  const exchangeShown = exchange?.shown ?? false;
  useEffect(() => {
    if (landed.current || !exchangeShown || location.hash !== '#exchange') return;
    landed.current = true;
    const head = document.querySelector<HTMLElement>('#exchange h2');
    head?.focus();
    head?.scrollIntoView({ block: 'start' });
  }, [exchangeShown, location.hash]);

  /** The total, 다른 티켓 or 무료 changed: the rest follows (the server's gemPulls from 2026-11-10). */
  function setPulls(change: { total?: string; ticketPulls?: string; freePulls?: string }) {
    const next = change.total ?? total;
    if (change.total !== undefined) setTotal(change.total);
    // The P5 error goes as soon as the parts fit the total again; none appears while typing.
    const now = formRef.current;
    const parts =
      numberOf(change.ticketPulls ?? now.ticketPulls) + numberOf(change.freePulls ?? now.freePulls);
    if (parts <= numberOf(next)) {
      setErrors((before) => before.filter((each) => each.text !== OVER_TOTAL));
    }
    setForm((before) => {
      const ticketPulls = change.ticketPulls ?? before.ticketPulls;
      const freePulls = change.freePulls ?? before.freePulls;
      const rest = numberOf(next) - numberOf(ticketPulls) - numberOf(freePulls);
      return { ...before, ticketPulls, freePulls, gemPulls: String(rest) };
    });
  }

  async function pick(banner: RecruitmentBanner) {
    // Only the last pick counts: an older answer that comes back later is dropped.
    const sequence = ++picks.current;
    // A 저장 that waited on an earlier pick waits no more, and its failure line goes (PR 607 review).
    setWaiting(false);
    setSaveFailed(null);
    // The banner on show again, unmoved: what was typed stays (review minor 4).
    if (banner.id === page?.banner.id) {
      setPicking(false);
      return;
    }
    // A saved record back on its own banner (plan 4.4); another recorded one is off in the picker.
    const back = saved !== null && banner.id === saved.banner.id;
    // One record per banner: on a new record a recorded one opens at its own address (63.5).
    if (banner.recorded && !back) {
      navigate(`${LIST}/${banner.id}`, { replace: true });
      return;
    }
    loading.current = sequence;
    try {
      const opened = back
        ? saved
        : await fetchRecruitmentRecord(banner.id, undefined, saved?.banner.id);
      if (sequence !== picks.current) return;
      loading.current = null;
      setWaiting(false);
      // Another period: the exchange edits go, their New with them (94.1, review r6 fix 1).
      const left = pageNow.current?.banner.periodId;
      if (context && left !== undefined && left !== opened.banner.periodId) {
        const held = formRef.current.students.map((each) => each.studentId);
        const periods = [left, opened.banner.periodId];
        setMarks((before) => changePeriod(before, held, periods, context.exchanges));
      }
      setPage(opened);
      // Read as the edits are now, not as when the banner was pressed (review minor 4).
      const edits = swapsNow.current;
      const emptied = edits !== null && edits.periodId !== opened.banner.periodId;
      if (emptied) {
        setSwaps(null);
        setSwapSaid('');
      }
      setEmptiedOn(emptied ? opened.banner.id : null);
      // The old fields show the rest as 청휘석, never below 0 (more 다른 티켓 than pulls).
      const oldFields = context !== null && !computedGems(opened.banner, context.periods);
      // The pulls typed so far stay, read as they are now (an edit may land during the fetch):
      // as the total too, for a banner from 2026-11-10.
      const now = formRef.current;
      const sum = numberOf(now.gemPulls) + numberOf(now.ticketPulls) + numberOf(now.freePulls);
      setTotal(sum > 0 ? String(sum) : '');
      setForm((before) => {
        const next = {
          ...before,
          ...(oldFields && numberOf(before.gemPulls) < 0 ? { gemPulls: '0' } : {}),
          students: rekind(before.students, keep(opened.banner.pickups.map((pickup) => pickup.id))),
          startStack: opened.prefill.value == null ? '' : String(opened.prefill.value),
        };
        return saved === null
          ? next
          : back
            ? backOnSaved(next, formOf(saved.record, saved.prefill))
            : movedForm(next);
      });
      setPicking(false);
      setErrors([]);
    } catch (error) {
      if (sequence !== picks.current) return;
      loading.current = null;
      setWaiting(false);
      // The 저장 that waited on it fails with the save's own line.
      if (waitedOn.current === sequence) {
        setSaveFailed(error);
        return;
      }
      toast('error', `배너를 불러오지 못했습니다.${httpText(error)}`);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // A 저장 while a pick loads saves nothing: the form shows the picked banner first (review fix 2).
    if (loading.current === picks.current) {
      // WebKit does not focus a pressed button; the focus stays on 저장 as its text changes.
      (event.nativeEvent as SubmitEvent).submitter?.focus();
      waitedOn.current = picks.current;
      setWaiting(true);
      return;
    }
    const stack = page ? bannerStack(page.banner) : null;
    // From 2026-11-10 the server refuses 다른 티켓 + 무료 above the banner's total (plan 5.7 P5).
    const over =
      line !== null && numberOf(form.ticketPulls) + numberOf(form.freePulls) > numberOf(total);
    const found: FieldError[] = [
      ...(over
        ? [
            {
              field: numberOf(form.ticketPulls) > 0 ? 'ticketPulls' : 'freePulls',
              text: OVER_TOTAL,
            } as const,
          ]
        : []),
      ...validate(form, stack),
    ];
    // Drawn at once, so an error that shows only when refused (the picks) can take the focus.
    flushSync(() => setErrors(found));
    if (found.length > 0) {
      document.getElementById(fieldId(found[0].field))?.focus();
      return;
    }
    if (page === null || stack === null) return;
    // A refused list would refuse the record too (one request): 저장 waits for the warning (94.1).
    if (exchange?.blocked) {
      document.getElementById(EXCHANGE_WARNING)?.focus();
      return;
    }
    setBusy(true);
    setSaveFailed(null);
    try {
      const manual = live !== null && live.reason !== null;
      const answer = await saveRecruitmentRecord(
        page.banner.id,
        {
          ...requestOf(
            {
              ...form,
              students: form.students.map((each) => ({
                ...each,
                isNew: sentNew(marks, view).pulled(each.studentId),
              })),
            },
            stack,
            manual,
            live?.derived ?? null,
          ),
          ...(line ? { pulls: numberOf(total) } : {}),
          ...(exchange?.send ? { exchanges: exchange.request } : {}),
        },
        movedFrom,
      );
      const offered = answer.newStudents?.offered ?? [];
      const added = answer.newStudents?.added ?? [];
      if (added.length === 0 && offered.length > 0) {
        // 매번 묻기 (72.7): the question in the save area, at the record's own address.
        setBusy(false);
        setPage(answer);
        setSaved(answer);
        setEmptiedOn(null);
        // The period as saved (review fix 1): its points and exchanges, the form's edits and New
        // with them, unless more edits came while the list was on its way (review r2 fix 5, r6
        // minor 2): the pulled copies' New as this save stored it, the exchanges' as listed.
        const sent = swaps;
        const periodId = page.banner.periodId;
        const kept = keepSaved(marks, periodId);
        setMarks((now) => (now === marks ? kept : now));
        fetchRecruitment()
          .then((list) => {
            const parts = listParts(list);
            setContext((before) => before && { ...before, ...parts });
            if (swapsNow.current === sent && marksNow.current === kept)
              setMarks(relisted(kept, periodId, parts.exchanges.get(periodId) ?? []));
            setSwaps((now) => (now === sent ? null : now));
          })
          // shortcut: the edits stay as sent; the next open reads the saved list.
          .catch(() => {});
        navigate(`${LIST}/${page.banner.id}`, {
          replace: true,
          state: {
            ask: { studentIds: offered, recruitedOn: recruitedOnOf(page.banner) },
          } satisfies AskState,
        });
        return;
      }
      toast('done', '기록을 저장했습니다.');
      navigate(LIST, {
        state: {
          savedBanner: page.banner.id,
          added: added.map(
            (each): AddedStudent => ({
              studentId: each.studentId,
              name: context?.students.get(each.studentId)?.name ?? '알 수 없는 학생',
              updatedAt: each.updatedAt,
            }),
          ),
        } satisfies SavedState,
      });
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
      {/* From the form the guide opens a new tab, so the typed record stays (72.8; design on R3). */}
      <div className="rr-head">
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        <GuideLink newTab />
      </div>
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
                  {saveFailed instanceof ApiError &&
                  saveFailed.code &&
                  MOVE_REFUSED[saveFailed.code] ? (
                    <>
                      <strong>기록을 옮기지 못했습니다.</strong> {MOVE_REFUSED[saveFailed.code]}
                    </>
                  ) : (
                    <>
                      <strong>기록을 저장하지 못했습니다.</strong> 잠시 뒤 다시 시도해 주세요.
                      {httpText(saveFailed)}
                    </>
                  )}
                </p>
              </div>
            )}
            <Part title="배너">
              {picking || page === null ? (
                <BannerPicker
                  chosen={page?.banner.id ?? null}
                  saved={saved?.banner.id ?? null}
                  students={context.students}
                  onPick={pick}
                  onCancel={
                    page === null
                      ? null
                      : () => {
                          // A pick still loading is dropped with the picker (review fix 2).
                          ++picks.current;
                          setWaiting(false);
                          setPicking(false);
                        }
                  }
                  invalid={errorOf('banner') ? `${fieldId('banner')}-error` : null}
                  error={errorOf('banner')}
                />
              ) : (
                <ChosenBanner
                  changeRef={changeBanner}
                  banner={page.banner}
                  faceUrl={context.students.get(page.banner.pickups[0]?.id ?? -1)?.imageUrl}
                  onChange={() => setPicking(true)}
                />
              )}
              {/* Mounted through the pick, so only its words change and a reader says them. */}
              <p className="hint rr-banner-said" role="status">
                {!picking && emptiedOn === page?.banner.id
                  ? '기간이 바뀌어 고른 교환을 비웠어요.'
                  : ''}
              </p>
            </Part>
            {page !== null && live !== null && (
              <RecordFields
                page={page}
                saved={saved?.record ?? null}
                live={live}
                otherPickupIds={otherPickupIds}
                form={form}
                setForm={setForm}
                total={total}
                setPulls={setPulls}
                line={line}
                context={context}
                setContext={setContext}
                errorOf={errorOf}
                newOf={studentNew}
                mark={mark}
                exchangePart={
                  exchange?.shown ? (
                    <ExchangePart
                      copies={exchange.copies}
                      said={swapSaid}
                      onChange={(copies, said) => {
                        setSwaps({ periodId: page.banner.periodId, copies });
                        setSwapSaid(said);
                        const action = exchangeAction(exchange.copies, copies);
                        if (action) mark(action);
                      }}
                      newDefault={exchange.newDefault}
                      cap={exchange.cap}
                      dates={periodText(page.banner.startsAt, page.banner.endsAt)}
                      pickupIds={exchange.pickupIds}
                      students={context.students}
                      typeOf={exchange.typeOf}
                      firstAt={exchange.firstAt}
                      newAt={exchange.newAt}
                      checkNeeded={exchange.checkNeeded}
                      warningId={EXCHANGE_WARNING}
                    />
                  ) : null
                }
              />
            )}
          </div>
          <aside className="rr-side">
            <Summary
              page={page}
              live={live}
              form={form}
              line={line}
              context={context}
              busy={busy}
              waiting={waiting}
              asked={askState}
              onAnswered={() =>
                navigate(LIST, {
                  replace: true,
                  state: { savedBanner: saved?.banner.id ?? page?.banner.id } satisfies SavedState,
                })
              }
            />
          </aside>
          {/* 94.4: the form column's end from 64rem, after 저장할 내용 under it; never on a new record. */}
          {saved && (
            <DeleteRecord
              banner={saved.banner}
              busy={busy}
              onDeleted={() => {
                toast('done', '기록을 삭제했습니다.');
                navigate(LIST);
              }}
            />
          )}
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

/** [banner]'s period's other banners. Shared, so no one form cancels the ask. */
async function periodBanners(banner: RecruitmentBanner): Promise<RecruitmentBanner[]> {
  let banners = periods.get(banner.periodId);
  if (!banners) {
    banners = findPeriod(banner.periodId);
    periods.set(banner.periodId, banners);
    // A failed ask is not kept: the next open asks again.
    banners.catch(() => periods.delete(banner.periodId));
  }
  return (await banners).filter((each) => each.id !== banner.id);
}

/** The form's context as the list gives it: at the open, and again after a save that stays here. */
function listParts(list: RecruitmentList) {
  return {
    banners: new Map(
      list.periods.flatMap((period) =>
        period.records.map((record) => [record.banner.id, record.banner] as const),
      ),
    ),
    exchanges: new Map(
      list.periods.flatMap((period) =>
        period.exchanges
          ? [[period.id, exchangeTiles({ ...period, exchanges: period.exchanges })] as const]
          : [],
      ),
    ),
    pityAuto: list.pityAuto,
    addNewStudents: list.addNewStudents,
    periods: list.periods,
  };
}

/** A move refused on 저장 (plan 4.4): what to do, by the problem's code; others keep the general line. */
const MOVE_REFUSED: Partial<Record<string, string>> = {
  bannerRecorded: '이 배너는 이미 기록했어요. 그 기록에서 고쳐 주세요.',
  recordNotFound: '원래 기록이 지워졌어요. 새로 기록해 주세요.',
};

/** Plan 5.7 P5: a banner's 다른 티켓 + 무료 above its total, refused by the server. */
const OVER_TOTAL = '다른 티켓과 무료는 모집 횟수보다 많을 수 없어요.';

/** From the 2026-11-10 maintenance, 11:00 KST, a period's 청휘석 is computed (RecruitmentSplits.computed). */
const COMPUTED_START = Date.parse('2026-11-10T02:00:00Z');

/** Whether [banner]'s period has the computed 청휘석: a listed period says so by its gems block. */
function computedGems(banner: RecruitmentBanner, periods: RecruitmentPeriodRecords[]): boolean {
  const listed = periods.find((period) => period.id === banner.periodId);
  // shortcut: an unlisted period is placed by the banner's start, which its period's start is at or before.
  return listed ? listed.gems != null : Date.parse(banner.startsAt) >= COMPUTED_START;
}

/** The period's 청휘석 for the form (72.1): [paidPulls] × 120, its 남은 티켓, and whether the member split it. */
type PeriodLine = {
  paidPulls: number;
  leftTickets: number;
  paidBelowZero: boolean;
  override: boolean;
};

/**
 * [banner]'s period result with [typed] in place of its saved record, over the member's computed
 * periods (the server's periodGems): a period not listed yet takes its place in the chain. A record
 * moving from [movedFrom] counts in [banner]'s period only (plan 4.4).
 */
function periodLine(
  periods: RecruitmentPeriodRecords[],
  banner: RecruitmentBanner,
  typed: GemBanner,
  movedFrom: number | null,
): PeriodLine {
  const chain = periods
    .filter((period) => period.gems != null)
    .map((period) => ({
      id: period.id,
      startsAt: Date.parse(period.startsAt),
      banners: period.records
        .filter((each) => each.banner.id !== banner.id && each.banner.id !== movedFrom)
        .map((each) => ({
          pulls: each.pulls,
          otherTicketPulls: each.ticketPulls,
          freePulls: each.freePulls,
        })),
      split: period.gems?.override ?? null,
    }));
  let own = chain.find((period) => period.id === banner.periodId);
  if (!own) {
    own = { id: banner.periodId, startsAt: Date.parse(banner.startsAt), banners: [], split: null };
    chain.push(own);
  }
  own.banners.push(typed);
  // A period the move left empty is gone, its split with it, as on the server (plan 4.4, 5.7 P4).
  const counted = chain.filter((period) => period.banners.length > 0);
  counted.sort((a, b) => a.startsAt - b.startsAt || a.id - b.id);
  const { computed, split } = periodSplits(counted)[counted.indexOf(own)];
  // An overridden period shows the member's split and no 남은 티켓 (plan 5.7 P2).
  return split
    ? { paidPulls: split.gemPulls, leftTickets: 0, paidBelowZero: false, override: true }
    : {
        paidPulls: computed.paidPulls,
        leftTickets: computed.leftTickets,
        paidBelowZero: computed.paidBelowZero,
        override: false,
      };
}

/** "{x}개", with " · 남은 티켓 {n}장" when one is left (72.1, D3). */
function lineText(line: PeriodLine) {
  return (
    <>
      <strong>{gemsCount(line.paidPulls)}개</strong>
      {line.leftTickets > 0 && ` · 남은 티켓 ${line.leftTickets}장`}
    </>
  );
}

/** Help text 1 (72.5): the 청휘석 from 2026-11-10. */
const GEMS_HELP = [
  '마일리지로 받은 10회 모집 티켓은 바로 다음 10회에 쓴 것으로 보고, 나머지 모집만 청휘석으로 계산해요.',
  '이 기간 합계로 계산해서 배너 순서는 상관없고, 값은 직접 고칠 수 있어요.',
];

function Part({
  title,
  help,
  meta,
  children,
}: {
  title: string;
  /** An inline "?" right after the h2 (94.2). */
  help?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="surface rr-part" aria-labelledby={id}>
      <div className={help ? 'rr-surface-head has-help' : 'rr-surface-head'}>
        {help ? (
          <span className="rr-surface-title">
            <h2 id={id}>{title}</h2>
            {help}
          </span>
        ) : (
          <h2 id={id}>{title}</h2>
        )}
        {meta && <span className="rr-surface-meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

/** From this length the chosen name takes one size smaller under 30rem (63.5, rules.md 6). */
const LONG_CHOSEN_NAME = 12;

function ChosenBanner({
  changeRef,
  banner,
  faceUrl,
  onChange,
}: {
  changeRef: RefObject<HTMLButtonElement | null>;
  banner: RecruitmentBanner;
  faceUrl: string | null | undefined;
  /** Reopens the picker; a saved record too, which 저장 then moves (63.5, plan 4.4). */
  onChange: () => void;
}) {
  const name = pickupNames(banner);
  return (
    <div className={`rr-chosen ${scopeClass(banner)}`}>
      <span className="rr-pick-face is-large">
        <ChipFace url={faceUrl} size={56} />
      </span>
      <span className="rr-pick-text">
        <span
          className={[...name].length >= LONG_CHOSEN_NAME ? 'rr-pick-name is-long' : 'rr-pick-name'}
          title={name}
        >
          {name}
        </span>
        <EventLine banner={banner} />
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
      <button ref={changeRef} type="button" className="text-action" onClick={onChange}>
        바꾸기
      </button>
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

/**
 * 모집 횟수 from 2026-11-10 (72.1): the banner's total, 다른 티켓 and 무료 folded under it, and the
 * period's 청휘석 as typed, with the 63.6 warning row when the tickets and free pulls leave none to pay.
 */
function PullsPart({
  form,
  total,
  setPulls,
  line,
  errorOf,
}: {
  form: RecordForm;
  total: string;
  setPulls: (change: { total?: string; ticketPulls?: string; freePulls?: string }) => void;
  line: PeriodLine;
  errorOf: (field: FieldName) => string | null;
}) {
  const foldId = useId();
  const [folded, setFolded] = useState(
    () => numberOf(form.ticketPulls) + numberOf(form.freePulls) === 0,
  );
  // An error there holds the fold open, so 저장 can focus its field; the toggle is off meanwhile.
  const forced = errorOf('ticketPulls') !== null || errorOf('freePulls') !== null;
  const open = !folded || forced;
  return (
    <Part title="모집 횟수" meta="이 배너에서 한 모든 모집">
      <div className="rr-fields">
        <NumberField
          field="gemPulls"
          label="모집"
          unit="회"
          value={total}
          onChange={(value) => setPulls({ total: value })}
          error={errorOf('gemPulls')}
        />
      </div>
      <button
        type="button"
        className="text-action rr-fold"
        aria-expanded={open}
        aria-disabled={forced || undefined}
        aria-controls={foldId}
        onClick={() => {
          if (!forced) setFolded(open);
        }}
      >
        티켓·무료 나눠 적기
      </button>
      <div id={foldId} hidden={!open}>
        <div className="rr-fields">
          <NumberField
            field="ticketPulls"
            label="다른 티켓"
            unit="회"
            value={form.ticketPulls}
            onChange={(ticketPulls) => setPulls({ ticketPulls })}
            error={errorOf('ticketPulls')}
          />
          <NumberField
            field="freePulls"
            label="무료"
            unit="회"
            value={form.freePulls}
            onChange={(freePulls) => setPulls({ freePulls })}
            error={errorOf('freePulls')}
          />
        </div>
        <p className="hint">
          이벤트로 받은 모집 티켓은 '다른 티켓'에 적어요. 어느 칸에 적어도 청휘석 계산은 같아요.
        </p>
      </div>
      <p className="rr-sum has-help">
        <span aria-live="polite">이번 기간 쓴 청휘석 {lineText(line)}</span>
        {line.override && <span className="rr-quiet">직접 입력한 값</span>}
        <InlineHelp label="청휘석" lines={GEMS_HELP} />
      </p>
      {line.paidBelowZero && (
        <ul className="rr-warnings" aria-live="polite">
          <li tabIndex={-1} className="rr-warning">
            <span className="rr-warning-mark" aria-hidden="true">
              !
            </span>
            <span>
              마일리지 티켓과 다른 티켓·무료를 더하면 이번 기간 모집 횟수보다 많아요.
              <span className="rr-warning-check">
                이 기간 청휘석은 0개로 계산했어요. 다른 티켓과 무료 횟수를 확인해 주세요.
              </span>
            </span>
          </li>
        </ul>
      )}
    </Part>
  );
}

const NO_MARKS: NewMarks = {
  pulled: new Map(),
  local: new Map(),
  exchanges: new Map(),
  pressed: new Map(),
};

/** The edit 천장 교환 made, from its copies before and after: one add, removal or New press. */
function exchangeAction(before: readonly ExchangeCopy[], after: readonly ExchangeCopy[]) {
  if (after.length > before.length) {
    const added = after[after.length - 1];
    return { kind: 'addExchange', studentId: added.studentId, fallback: added.isNew } as const;
  }
  if (after.length < before.length) {
    const at = before.findIndex((each, index) => after[index]?.studentId !== each.studentId);
    return { kind: 'removeExchange', studentId: before[at].studentId } as const;
  }
  const pressed = after.find((each, index) => each.isNew !== before[index].isNew);
  return pressed
    ? ({ kind: 'toggle', studentId: pressed.studentId, isNew: pressed.isNew } as const)
    : null;
}

/** The 「천장 교환」 warning: the focus target of a 저장 it blocks. */
const EXCHANGE_WARNING = 'rr-exchange-warning';

/**
 * 「천장 교환」 of an old-rule banner's form (94.1): the period's exchanges as saved or as changed
 * here, P (the period's saved pulls without this record's, plus the pulls typed now) and its cap,
 * whether the part shows, whether 저장 waits for the over-cap warning, and what the save sends.
 */
function exchangeState(
  page: RecruitmentRecordPage,
  saved: RecruitmentRecordPage | null,
  context: Context,
  form: RecordForm,
  swaps: { periodId: number; copies: ExchangeCopy[] } | null,
  marks: NewMarks,
  otherPickupIds: number[],
  otherBanners: RecruitmentBanner[],
) {
  const periodId = page.banner.periodId;
  const period = context.periods.find((each) => each.id === periodId);
  const block = period?.exchanges ?? null;
  const tiles = period && block ? exchangeTiles({ ...period, exchanges: block }) : [];
  const changed = swaps !== null && swaps.periodId === periodId;
  const listed: readonly { studentId: number }[] = changed
    ? swaps.copies
    : tiles.map((tile) => ({ studentId: tile.id }));
  const view: NewView = {
    periodId,
    held: form.students.map((each) => each.studentId),
    named: !form.studentsUnnamed,
    exchanged: listed.map((each) => each.studentId),
  };
  const sent = sentNew(marks, view).exchanges;
  const copies = listed.map(({ studentId }) => ({
    studentId,
    isNew: newIn(marks, view, studentId),
  }));
  // This record's pulls as the period's points count them: the list's copy, which the points came
  // from too, so a save that stays here (매번 묻기) counts right until the list comes again.
  const own = period?.records.find((record) => record.banner.id === saved?.banner.id)?.pulls ?? 0;
  // The period's other records: neither this banner's nor the saved one's (moved within the period).
  const others = (period?.records ?? []).filter(
    (record) => record.banner.id !== page.banner.id && record.banner.id !== saved?.banner.id,
  );
  const typed = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  const points = Math.max(0, (block?.points ?? 0) - own + typed);
  const cap = Math.floor(points / 200);
  const checkNeeded = block?.checkNeeded ?? false;
  const picked = new Set(form.studentsUnnamed ? [] : form.students.map((each) => each.studentId));
  // 초회 (103): no pulled copy of the pickup in the period, this form's picks as typed now.
  const pulled = new Set([
    ...others.flatMap((record) =>
      record.students.filter((each) => each.kind === 'pickup').map((each) => each.studentId),
    ),
    ...(form.studentsUnnamed ? [] : form.students)
      .filter((each) => each.kind === 'pickup')
      .map((each) => each.studentId),
  ]);
  const frontAt = (index: number) =>
    copies.findIndex((each) => each.studentId === copies[index].studentId) === index;
  // New on one copy only (94.1): the front copy in 나온 학생, else the first exchange.
  const newAt = (index: number) => frontAt(index) && !picked.has(copies[index].studentId);
  const request = copies.map((each, index) => ({ studentId: each.studentId, isNew: sent[index] }));
  // New in the period's other records: an exchange added here does not start New (plan 12.1).
  const newElsewhere = new Set(
    others.flatMap((record) =>
      record.students.filter((each) => each.isNew).map((each) => each.studentId),
    ),
  );
  // With no record in the period yet the list has no block: this banner's pickups and the others'.
  const thisPickups = page.banner.pickups.map((pickup) => pickup.id);
  const banners = [page.banner, ...otherBanners].sort((a, b) => a.id - b.id);
  const types = new Map(tiles.map((tile) => [tile.id, tile.bannerType]));
  return {
    copies,
    cap,
    checkNeeded,
    // As the kept 폼, as pulled copies and saved exchanges hold them (review r2 minor 1).
    pickupIds: [
      ...new Set(
        (block
          ? block.pickups.map((pickup) => pickup.id)
          : [...thisPickups, ...otherPickupIds]
        ).map(context.keptId),
      ),
    ],
    // Kept while edited here, so taking out the last tile never drops the focus (review r2 minor 3).
    shown: points >= 200 || tiles.length > 0 || checkNeeded || copies.length > 0 || changed,
    // The server allows max(cap, the exchanges already saved).
    blocked: copies.length > Math.max(cap, tiles.length),
    // Sent when it differs from the saved list, a New moved to a pulled copy too (review fix 4).
    send:
      checkNeeded ||
      request.length !== tiles.length ||
      request.some(
        (each, index) => each.studentId !== tiles[index].id || each.isNew !== tiles[index].isNew,
      ),
    request,
    firstAt: (index: number) => frontAt(index) && !pulled.has(copies[index].studentId),
    newAt,
    view,
    newDefault: (studentId: number) =>
      !context.owned.has(studentId) &&
      !picked.has(studentId) &&
      !newElsewhere.has(studentId) &&
      !copies.some((each) => each.studentId === studentId),
    // The list row's rim (78.1): the kind of the period's lowest-ID banner with the pickup.
    typeOf: (studentId: number): BannerType =>
      types.get(studentId) ??
      block?.pickups.find((pickup) => context.keptId(pickup.id) === studentId)?.bannerType ??
      banners.find((each) => each.pickups.some((pickup) => context.keptId(pickup.id) === studentId))
        ?.type ??
      page.banner.type,
  };
}

function RecordFields({
  page,
  saved,
  live,
  otherPickupIds,
  form,
  setForm,
  total,
  setPulls,
  line,
  context,
  setContext,
  errorOf,
  newOf,
  mark,
  exchangePart,
}: {
  page: RecruitmentRecordPage;
  /** The record as saved, on its own banner even after a move (plan 4.4). */
  saved: RecruitmentRecord | null;
  live: Live;
  otherPickupIds: number[];
  form: RecordForm;
  setForm: SetForm;
  total: string;
  setPulls: (change: { total?: string; ticketPulls?: string; freePulls?: string }) => void;
  /** The period's 청휘석 from 2026-11-10; null keeps the three old fields. */
  line: PeriodLine | null;
  context: Context;
  setContext: (change: (before: Context | null) => Context | null) => void;
  errorOf: (field: FieldName) => string | null;
  /** The student's one New, for both lists (94.1). */
  newOf: (studentId: number) => boolean;
  mark: (action: NewAction) => void;
  /** 「천장 교환」 of an old-rule banner, under 모집 학생 목록 (94.1); null when it does not show. */
  exchangePart: ReactNode;
}) {
  const set = (change: Partial<RecordForm>) => setForm((before) => ({ ...before, ...change }));
  const pulls = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  const memoCount = form.memo.length;
  return (
    <>
      {line ? (
        <PullsPart form={form} total={total} setPulls={setPulls} line={line} errorOf={errorOf} />
      ) : (
        <Part title="모집 횟수" meta="이 배너에서 한 모든 모집">
          <div className="rr-fields is-three">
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
      )}
      <StarPart
        page={page}
        saved={saved}
        otherPickupIds={otherPickupIds}
        form={form}
        setForm={setForm}
        context={context}
        setContext={setContext}
        newLine={!form.studentsUnnamed || exchangePart !== null}
        errorOf={errorOf}
        newOf={newOf}
        mark={mark}
      />
      {exchangePart}
      {/* No stack part for a banner before 2026-11-10 (72.1). */}
      {bannerStack(page.banner) !== 'before' && (
        <StackPart
          page={page}
          live={live}
          form={form}
          setForm={setForm}
          context={context}
          setContext={setContext}
          errorOf={errorOf}
        />
      )}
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

/** Help text 3 (72.5): beside 모집 학생 목록. */
const STAR3_HELP = [
  '이 모집에서 나온 ★3 학생을 넣어요.',
  '스택이 있는 배너면 픽업 학생에 그냥 나옴·반천장·천장이 알아서 붙어요.',
];

/** Help text 3 (72.5): beside 천장 계산. */
const PITY_HELP = [
  '자동이면 스택 숫자로 그냥 나옴·반천장·천장을 정해요.',
  '직접 고름이면 기록마다 직접 골라요.',
];

/** Help text 4 (72.5): New and 내 학생, beside the setting. */
const NEW_HELP = [
  'New는 이 모집에서 처음 얻은 학생이에요. 그림 왼쪽 위나 N 키로 켜고 꺼요.',
  '매번 묻기는 저장한 뒤 물어보고, 바로 추가는 저장할 때 내 학생에 넣어요.',
];

/** 모집 학생 목록's first help line on a banner before 2026-11-10 (94.1 "No stacks"). */
const NO_STACKS_LINE = '11월 10일 전 배너는 스택이 없었어요.';

/**
 * 모집 학생 목록 (direction.md 94.0, 94.1; 72.2): the head with the derived "★3 n명" and the 학생은
 * 적지 않기 switch; then the chosen list and the search, or with the switch on a typed count.
 */
function StarPart({
  page,
  saved,
  otherPickupIds,
  form,
  setForm,
  context,
  setContext,
  newLine,
  errorOf,
  newOf,
  mark,
}: {
  page: RecruitmentRecordPage;
  saved: RecruitmentRecord | null;
  otherPickupIds: number[];
  form: RecordForm;
  setForm: SetForm;
  context: Context;
  setContext: SetContext;
  /** Hidden while 학생은 적지 않기 is on, except while 「천장 교환」 shows (94.1). */
  newLine: boolean;
  errorOf: (field: FieldName) => string | null;
  newOf: (studentId: number) => boolean;
  mark: (action: NewAction) => void;
}) {
  const id = useId();
  const pickupIds = page.banner.pickups.map((pickup) => context.keptId(pickup.id));
  const pulls = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  const stored = storedCount(page.record, form);
  const typed = numberOf(form.star3Count);
  const setTyped = (value: number) =>
    setForm((before) => ({ ...before, star3Count: String(Math.max(0, Math.min(value, pulls))) }));
  const countId = fieldId('star3Count');
  const error = errorOf('star3Count');
  return (
    <section className={`surface rr-part rr-star3 ${scopeClass(page.banner)}`} aria-labelledby={id}>
      <div className="rr-star3-head">
        <div className="rr-star3-title has-help">
          <h2 id={id}>모집 학생 목록</h2>
          {!form.studentsUnnamed && (
            <InlineHelp
              label="모집 학생 목록"
              lines={
                bannerStack(page.banner) === 'before' ? [NO_STACKS_LINE, ...STAR3_HELP] : STAR3_HELP
              }
            />
          )}
          {!form.studentsUnnamed && (
            <output className="rr-tally" aria-live="polite">
              ★3 <strong>{stored ?? star3Of(form)}명</strong>
            </output>
          )}
          {!form.studentsUnnamed && stored !== null && (
            <Tag tone="muted" look="soft" size="s">
              저장된 수
            </Tag>
          )}
        </div>
        <label className="rr-switch">
          <input
            type="checkbox"
            role="switch"
            aria-checked={form.studentsUnnamed}
            checked={form.studentsUnnamed}
            onChange={(event) => setForm((before) => switchUnnamed(before, event.target.checked))}
          />
          <span>학생은 적지 않기</span>
        </label>
      </div>
      {form.studentsUnnamed ? (
        <div className="rr-unnamed">
          <div className="field">
            <label htmlFor={countId}>★3 학생 수</label>
            <span className="rr-stepper">
              <button
                type="button"
                aria-label="★3 학생 수 줄이기"
                onClick={() => setTyped(typed - 1)}
              >
                −
              </button>
              <input
                id={countId}
                inputMode="numeric"
                autoComplete="off"
                value={form.star3Count}
                aria-invalid={error !== null || undefined}
                aria-describedby={error ? `${countId}-error` : undefined}
                onChange={(event) =>
                  setForm((before) => ({ ...before, star3Count: digitsOnly(event.target.value) }))
                }
              />
              <button
                type="button"
                aria-label="★3 학생 수 늘리기"
                onClick={() => setTyped(typed + 1)}
              >
                +
              </button>
            </span>
            {error && (
              <p id={`${countId}-error`} className="hint error">
                {error}
              </p>
            )}
          </div>
          <p className="hint">
            통계에는 수만 들어가요. 누가 나왔는지, New, 내 학생 추가는 기록하지 않아요.
          </p>
        </div>
      ) : (
        <StarPicks
          // A new period reads its saved New again, so a New it does not hold is asked about.
          key={page.banner.periodId}
          students={context.star3}
          picks={form.students.map((each) => ({ ...each, isNew: newOf(each.studentId) }))}
          owned={context.owned}
          pickupIds={pickupIds}
          limit={pulls}
          onAdd={(studentId) => {
            // New by default when the student is not in 내 학생 (old-rule plan 7.3); an exchange of
            // the period keeps the student's New (94.1).
            const fallback = !context.owned.has(studentId);
            mark({ kind: 'addPulled', studentId, fallback });
            setForm((before) => ({
              ...before,
              students: addCopy(
                before.students,
                studentId,
                kindOf(studentId, pickupIds, otherPickupIds),
                fallback,
              ),
            }));
          }}
          onRemove={(index) => {
            mark({ kind: 'removePulled', studentId: form.students[index].studentId });
            setForm((before) => ({
              ...before,
              students: before.students.filter((_, at) => at !== index),
            }));
          }}
          onNew={(studentId, isNew) => mark({ kind: 'toggle', studentId, isNew })}
          onMove={(from, to) =>
            setForm((before) => ({ ...before, students: moveCopy(before.students, from, to) }))
          }
          // The period's saved New exchanges too: a pulled copy shows that New (review r3 fix 3).
          savedNew={[
            ...(saved?.students ?? []).filter((each) => each.isNew).map((each) => each.studentId),
            ...(context.exchanges.get(page.banner.periodId) ?? [])
              .filter((tile) => tile.isNew)
              .map((tile) => tile.id),
          ]}
        />
      )}
      {errorOf('students') && (
        // The focus target of a save refused for too many picks (plan 6.1).
        <p id={fieldId('students')} className="hint error" tabIndex={-1}>
          {errorOf('students')}
        </p>
      )}
      {newLine && <NewLine context={context} setContext={setContext} />}
    </section>
  );
}

type SetContext = (change: (before: Context | null) => Context | null) => void;

/** The member's two settings, saved on change as on the list (72.6). */
function useSettingSave(setContext: SetContext) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  return async (change: { pityAuto?: boolean; addNewStudents?: AddNewStudents }) => {
    if (pending) return;
    setPending(true);
    try {
      await saveRecruitmentSettings(change);
      setContext((before) => before && { ...before, ...change });
    } catch (error) {
      toast('error', `설정을 바꾸지 못했습니다.${httpText(error)}`);
    } finally {
      setPending(false);
    }
  };
}

/** New 학생을 내 학생에, the last line of 모집 학생 목록 (72.6, 94.1; no 설정 part from 2026-12-28). */
function NewLine({ context, setContext }: { context: Context; setContext: SetContext }) {
  const id = useId();
  const save = useSettingSave(setContext);
  return (
    <div className="rr-foot-line has-help">
      <span className="rr-setting-label">
        <span id={id}>New 학생을 내 학생에</span>
        <InlineHelp label="New 학생을 내 학생에" lines={NEW_HELP} />
      </span>
      <TogglePlate<AddNewStudents>
        role="group"
        aria-labelledby={id}
        parts={[
          { value: 'ask', label: '매번 묻기' },
          { value: 'auto', label: '바로 추가' },
        ]}
        isOn={(value) => value === context.addNewStudents}
        onPress={(value) => {
          if (value !== context.addNewStudents) save({ addNewStudents: value });
        }}
      />
    </div>
  );
}

/** 천장 계산, or with the students unnamed the 반천장 실패 count: the last line of 스택 (72.6). */
function PityLine({
  live,
  form,
  setForm,
  context,
  setContext,
}: {
  live: Live;
  form: RecordForm;
  setForm: SetForm;
  context: Context;
  setContext: SetContext;
}) {
  const id = useId();
  const save = useSettingSave(setContext);
  return (
    <div className="rr-foot-line has-help">
      <span className="rr-setting-label">
        <span id={id}>{form.studentsUnnamed ? '반천장 실패' : '천장 계산'}</span>
        {!form.studentsUnnamed && <InlineHelp label="천장 계산" lines={PITY_HELP} />}
      </span>
      {form.studentsUnnamed ? (
        <HalfFailures live={live} form={form} setForm={setForm} labelId={id} />
      ) : (
        <TogglePlate<'auto' | 'own'>
          role="group"
          aria-labelledby={id}
          parts={[
            { value: 'auto', label: '자동' },
            { value: 'own', label: '직접 고름' },
          ]}
          isOn={(value) => (value === 'auto') === context.pityAuto}
          onPress={(value) => {
            if ((value === 'auto') !== context.pityAuto) save({ pityAuto: value === 'auto' });
          }}
        />
      )}
    </div>
  );
}

/** The 반천장 실패 count (63.6 "Manual tags"): − field +, 0 to 99. */
function HalfFailures({
  live,
  form,
  setForm,
  labelId,
}: {
  live: Live;
  form: RecordForm;
  setForm: SetForm;
  labelId: string;
}) {
  const failures = liveHalfFailures(live, form);
  const setFailures = (value: number) =>
    setForm((before) => ({ ...before, halfFailures: String(Math.max(0, Math.min(value, 99))) }));
  return (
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
        aria-labelledby={labelId}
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
  );
}

/** The form's 스택 bubble (94.2, the user's words): the shared rule line, then where to read it. */
const STACK_FORM_HELP = [
  STACK_RULE_LINE,
  '시작 스택은 모집하기 전, 끝 스택은 모집한 뒤 게임 모집 화면의 숫자를 적어 주세요.',
];

const STACK_PICTURE_NAME = '게임 모집 화면의 스택 막대: 말풍선 숫자가 스택';

/**
 * The 스택 bubble's picture (spec 11.1 "Exception: the 스택 help picture", 94.2): the picture of the
 * game's stack gauge for the banner's scope, wide when the bubble's content is 21.5rem or more and
 * narrow below (a container query; both lazy, so the hidden one is not fetched). Without an address
 * (taken down) or when one fails to load (not uploaded, or its file removed), the drawn gauge.
 */
function StackHelpPicture({ scope }: { scope: Scope }) {
  const pictures = useIcons()?.stackHelp;
  const [failed, setFailed] = useState(false);
  const wide = scope === 'regular' ? pictures?.normal : pictures?.limited;
  const narrow = scope === 'regular' ? pictures?.normalNarrow : pictures?.limitedNarrow;
  if (failed || !wide || !narrow) return <StackPicture scope={scope} />;
  const fail = () => setFailed(true);
  return (
    <span className="rr-stack-help">
      <img
        className="rr-stack-help-wide"
        src={wide}
        alt={STACK_PICTURE_NAME}
        width={425}
        height={111}
        loading="lazy"
        onError={fail}
      />
      <img
        className="rr-stack-help-narrow"
        src={narrow}
        alt={STACK_PICTURE_NAME}
        width={315}
        height={80}
        loading="lazy"
        onError={fail}
      />
    </span>
  );
}

/**
 * The 스택 bubble's fallback picture (94.2, AI pick): our own drawn gauge, not a game picture, as a help
 * bubble is no data place. The bar to 200 with its 100 mark, a bubble holding a number only and
 * outlined with "◀ 이 숫자", the magnifier square and two neutral reward slots; no student face.
 * The bubble is blue for 통상 and pink for 한정, as the banner's scope.
 */
function StackPicture({ scope }: { scope: Scope }) {
  return (
    <span className={`rr-stack-picture is-${scope}`} role="img" aria-label={STACK_PICTURE_NAME}>
      <span className="rr-stack-picture-row" aria-hidden="true">
        <span className="rr-stack-picture-bubble">
          <span className="num">37</span>
        </span>
        <span className="rr-stack-picture-this">◀ 이 숫자</span>
      </span>
      <span className="rr-stack-picture-row" aria-hidden="true">
        <span className="rr-stack-picture-lens" />
        <span className="rr-stack-picture-bar">
          <span className="rr-stack-picture-fill" />
          <span className="rr-stack-picture-mark is-half">100</span>
          <span className="rr-stack-picture-mark is-ceiling">200</span>
        </span>
        <span className="rr-stack-picture-slot">?</span>
        <span className="rr-stack-picture-slot">?</span>
      </span>
    </span>
  );
}

const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '다섯째'];

function StackPart({
  page,
  live,
  form,
  setForm,
  context,
  setContext,
  errorOf,
}: {
  page: RecruitmentRecordPage;
  live: Live;
  form: RecordForm;
  setForm: SetForm;
  context: Context;
  setContext: SetContext;
  errorOf: (field: FieldName) => string | null;
}) {
  const { banner, prefill } = page;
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
  // "Typed" follows the field, as the server counts it: a number that differs from the filled one.
  if (prefill.value == null) {
    prefillLine = `게임의 ${colour} 숫자를 적어 주세요.`;
  } else if (form.startStack !== '' && numberOf(form.startStack) !== prefill.value && fromLink) {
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
    <Part
      title="스택"
      help={
        <InlineHelp
          label="스택"
          lines={STACK_FORM_HELP}
          picture={scope && <StackHelpPicture scope={scope} />}
        />
      }
      meta={<ScopeLabel scope={scope} />}
    >
      {stack === 'none' && <p className="hint">스택이 없는 배너라 스택을 적지 않아요.</p>}
      {stack === 'endOnly' && (
        <p className="hint">2026년 11월 10일에 스택이 생긴 배너라 시작 스택은 적지 않아요.</p>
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
      <PityLine
        live={live}
        form={form}
        setForm={setForm}
        context={context}
        setContext={setContext}
      />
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
      {/* With the students unnamed the count is typed in 스택 (72.6); named, it is counted (94.3). */}
      {!form.studentsUnnamed && <CountedFailures live={live} form={form} />}
    </div>
  );
}

/**
 * The 반천장 실패 of a manual record with named students (94.3): counted from the tags and stacks,
 * never typed. The tag, "{n}번", then which parts it counted. In the box's live region.
 */
function CountedFailures({ live, form }: { live: Live; form: RecordForm }) {
  const failures = liveHalfFailures(live, form);
  const parts = liveCountedParts(live, form);
  const named = [
    parts.ceilings > 0 && `천장 ${parts.ceilings}번`,
    parts.end && '끝 스택 100 이상',
    parts.passed && '픽업 전 100번째',
  ].filter((part): part is string => typeof part === 'string');
  return (
    <div className="rr-manual-row rr-counted" aria-live="polite">
      <span className="rr-counted-count">
        <Tag tone="bad" look="soft">
          반천장 실패
        </Tag>
        <strong>{failures}번</strong>
      </span>
      <span className="rr-quiet">
        {named.length > 0 ? `${named.join(', ')}에서 셈 · 직접 적지 않아요` : '직접 적지 않아요'}
      </span>
    </div>
  );
}

/** 저장할 내용 (63.5): the banner, four values, the saved result, and the actions. */
function Summary({
  page,
  live,
  form,
  line,
  context,
  busy,
  waiting,
  asked,
  onAnswered,
}: {
  page: RecruitmentRecordPage | null;
  live: Live | null;
  form: RecordForm;
  line: PeriodLine | null;
  context: Context;
  busy: boolean;
  /** 저장 waits on a banner pick still loading. */
  waiting: boolean;
  asked: AskState['ask'] | null;
  onAnswered: () => void;
}) {
  const id = useId();
  const save = useGameButton('final', { small: true });
  const cancel = useGameButton('sub', { small: true });
  // 72.2: picked students the switch keeps out of the save.
  const dropped = form.studentsUnnamed ? form.students.length : 0;
  const actions = (
    <>
      {asked && asked.studentIds.length > 0 && (
        <AddConfirm asked={asked} students={context.students} onAnswered={onAnswered} />
      )}
      {dropped > 0 && <p className="rr-dropped">고른 학생 {dropped}명은 저장되지 않아요</p>}
      <p className="rr-actions">
        <Link className={cancel.className} style={cancel.style} to={LIST}>
          취소
        </Link>
        <button type="submit" className={save.className} style={save.style}>
          {busy ? '저장하는 중' : waiting ? '불러오는 중' : '저장'}
        </button>
      </p>
    </>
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
          <EventLine banner={banner} />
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
        {line ? (
          <div>
            <dt>이번 기간 쓴 청휘석</dt>
            <dd>
              {lineText(line)}
              {line.override && <small> 직접 입력한 값</small>}
            </dd>
          </div>
        ) : (
          <div>
            <dt>쓴 청휘석</dt>
            <dd>{gemsCount(numberOf(form.gemPulls))}개</dd>
          </div>
        )}
        <div>
          <dt>★3</dt>
          <dd>
            {storedCount(page?.record ?? null, form) ?? star3Of(form)}명{' '}
            <small>픽업 {pickupCount}</small>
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
    </section>
  );
}

/**
 * 이 기록 삭제 (94.4): a dashed hairline, the danger text action and one line, after everything
 * else; the press opens the confirm (63.8 "Delete") with 취소 first.
 */
function DeleteRecord({
  banner,
  busy,
  onDeleted,
}: {
  banner: RecruitmentBanner;
  busy: boolean;
  onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Set at once, before the next press: a second confirm or a press during a save sends nothing.
  const deletingNow = useRef(false);
  const opener = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  return (
    <div className="rr-delete">
      <button
        ref={opener}
        type="button"
        className="text-action text-action-danger"
        aria-disabled={deleting || undefined}
        onClick={() => {
          if (!deletingNow.current) setConfirming(true);
        }}
      >
        {deleting ? '삭제하는 중' : '이 기록 삭제'}
      </button>
      <p className="hint">기록과 메모가 지워지고 되돌릴 수 없어요.</p>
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
          returnFocus={opener}
        >
          <p>{bannerLabel(banner)} 기록을 삭제합니다. 되돌릴 수 없습니다.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/**
 * The add-to-내 학생 confirmation (direction.md 72.7; old-rule plan 7.3), in the save area after a
 * save with New students to offer: 추가 (★3, the banner's start) with the box that turns 바로 추가
 * on, or 건너뛰기. The server marked them offered at the save, so the question never comes back.
 * [skipScope] names where it is not asked again: this record, or the list's period.
 */
export function AddConfirm({
  asked,
  students,
  onAnswered,
  skipScope = '이 기록',
}: {
  asked: NonNullable<AskState['ask']>;
  students: ReadonlyMap<number, Student>;
  onAnswered: (added: boolean) => void;
  skipScope?: '이 기록' | '이 기간';
}) {
  const id = useId();
  const add = useGameButton('final', { small: true });
  const skip = useGameButton('sub', { small: true });
  const toast = useToast();
  const [always, setAlways] = useState(false);
  const [sending, setSending] = useState(false);
  const { studentIds, recruitedOn } = asked;
  async function onAdd() {
    if (sending) return;
    setSending(true);
    try {
      await addMyStudents(studentIds, { star: 3, recruitedOn });
    } catch (error) {
      setSending(false);
      toast('error', `내 학생에 추가하지 못했습니다.${httpText(error)}`);
      return;
    }
    toast('done', '내 학생에 추가했습니다.');
    if (always) {
      try {
        await saveRecruitmentSettings({ addNewStudents: 'auto' });
      } catch (error) {
        // The add went through; only the setting failed (review minor 5).
        toast('error', `설정을 바로 추가로 바꾸지 못했습니다.${httpText(error)}`);
      }
    }
    // A box that stays open (a student saved meanwhile) keeps a live 추가.
    setSending(false);
    onAnswered(true);
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: the question reads as a paragraph, not a legend
    <div className="rr-ask" role="group" aria-labelledby={id}>
      <p id={id} className="rr-ask-question">
        저장했어요. New 학생 {studentIds.length}명을 내 학생에도 추가할까요?
      </p>
      <ul className="rr-ask-faces">
        {studentIds.map((studentId) => {
          const student = students.get(studentId);
          return (
            <li key={studentId}>
              <ChipFace url={student?.imageUrl} size={40} />
              <span>{student?.name ?? '알 수 없는 학생'}</span>
            </li>
          );
        })}
      </ul>
      {/* The yes on the right, 건너뛰기 on the left (user, 2027-01-01). */}
      <div className="rr-ask-actions">
        <button
          type="button"
          className={skip.className}
          style={skip.style}
          onClick={() => onAnswered(false)}
        >
          건너뛰기
        </button>
        <button
          type="button"
          className={add.className}
          style={add.style}
          aria-disabled={sending || undefined}
          onClick={onAdd}
        >
          추가
        </button>
      </div>
      <div className="rr-ask-auto">
        <label className="check">
          <input
            type="checkbox"
            checked={always}
            onChange={(event) => setAlways(event.target.checked)}
          />
          <span>앞으로 모든 모집 기록에서 묻지 않고 바로 추가</span>
        </label>
        {/* The form's line under 모집 학생 목록; the list keeps its own words (review minor 2). */}
        <span className="rr-ask-note">
          {skipScope === '이 기록'
            ? '모집 학생 목록 아래에서 다시 바꿀 수 있어요'
            : '설정에서 다시 바꿀 수 있어요'}
        </span>
      </div>
      <p className="hint">건너뛰면 {skipScope}에서는 다시 묻지 않아요.</p>
    </div>
  );
}
