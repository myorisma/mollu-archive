import { Fragment, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import {
  type AddNewStudents,
  ApiError,
  fetchMyStudents,
  fetchRecruitment,
  fetchStudents,
  type RecruitmentList,
  type RecruitmentPeriodExchanges,
  removeMyStudent,
  type Student,
  saveRecruitmentSettings,
} from '../api';
import { useGameButton } from '../components/GameButton';
import { VisitorGuide } from '../components/Guards';
import { IgField } from '../components/IgField';
import { InlineHelp } from '../components/InlineHelp';
import { GuideLink } from '../components/recruitment/GuideLink';
import {
  ExchangeCard,
  ExchangeCheck,
  PeriodExchanges,
} from '../components/recruitment/PeriodExchanges';
import { PeriodSplitDialog } from '../components/recruitment/PeriodSplitDialog';
import { EventRecords } from '../components/recruitment/RecordCard';
import { Dotted } from '../components/recruitment/RecordParts';
import { StackGauge } from '../components/recruitment/StackGauge';
import { Tag } from '../components/Tag';
import { useToast } from '../components/Toast';
import { TogglePlate } from '../components/TogglePlate';
import { errorMessage } from '../errorMessages';
import {
  count,
  eventGroups,
  exchangeSpots,
  exchangeTiles,
  filterPeriods,
  periodBefore,
  periodGemsText,
  periodText,
  perPickupGemsText,
  perPickupText,
  pointsText,
  rateText,
  runWord,
  type Scope,
  STACK_RULE_LINE,
  stackDistance,
} from '../recruitment';
import { GEMS_PER_PULL } from '../recruitmentGems';
import { objectOf } from '../tactic/particles';
import { useArrivalFocus } from '../useArrivalFocus';

const TITLE = '내 모집 기록';

/** A New student a save added to 내 학생 (바로 추가, direction.md 72.7). */
export type AddedStudent = { studentId: number; name: string; updatedAt: string };

/** What the form hands the list after a save: the card to bring into view, the students it added. */
export type SavedState = { savedBanner?: number; added?: AddedStudent[] };

/**
 * `/me/recruitment` (direction.md 63.1, 63.3): the member's records by period with the stacks
 * now. Members only and private: a guest goes home with the login notice, as 내 학생.
 */
export function RecruitmentPage() {
  const { account } = useAccount();
  if (account.status === 'member') return <RecruitmentScreen />;
  return (
    <>
      <title>{`${TITLE} · 몰루 아카이브`}</title>
      {/* The guide is public: the signed-out row has its link too (72.8). */}
      <div className="rr-head">
        <h1>{TITLE}</h1>
        <GuideLink newTab={false} />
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

type Loaded = { list: RecruitmentList; students: Map<number, Student> };

/** "(HTTP 500)" of the load and save error panels (63.8). */
export function httpText(error: unknown): string {
  return error instanceof ApiError ? ` (HTTP ${error.status})` : '';
}

function RecruitmentScreen() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const record = useGameButton('ok', { small: true });

  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 불러오기 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    setFailed(null);
    Promise.all([fetchRecruitment(controller.signal), fetchStudents(controller.signal)])
      .then(([list, all]) =>
        setData({ list, students: new Map(all.students.map((student) => [student.id, student])) }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFailed(error);
      });
    return () => controller.abort();
  }, [attempt]);

  const empty = data !== null && data.list.periods.length === 0;
  const settings = data && (
    <Settings
      list={data.list}
      onSaved={(update) => setData((before) => before && { ...before, list: update(before.list) })}
    />
  );
  // Read once, then dropped from the address: a reload does not bring the notice back.
  const location = useLocation();
  const navigate = useNavigate();
  const [added] = useState(() => (location.state as SavedState | null)?.added ?? []);
  useEffect(() => {
    const state = location.state as SavedState | null;
    if (state?.added) {
      navigate(location.pathname, { replace: true, state: { savedBanner: state.savedBanner } });
    }
  }, [location, navigate]);
  return (
    <div className="rr-page">
      <title>{`${TITLE} · 몰루 아카이브`}</title>
      <div className="rr-head">
        <h1 ref={heading} tabIndex={-1}>
          {TITLE}
        </h1>
        {/* One group: where the row wraps it drops under the h1 whole, the link first (72.8). */}
        <div className="rr-head-actions">
          <GuideLink newTab={false} />
          {!empty && (
            <Link className={record.className} style={record.style} to="/me/recruitment/new">
              기록하기
            </Link>
          )}
        </div>
      </div>
      {added.length > 0 && <AddedNotice added={added} />}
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
      ) : data === null ? (
        <p role="status">불러오는 중</p>
      ) : (
        // In the order the parts are read and tabbed on a phone; from 64rem a grid puts the
        // records on the left and the rest on the right (63.3).
        <div className={`rr-columns rr-list-columns${empty ? ' is-empty' : ''}`}>
          <Stacks list={data.list} />
          {empty ? (
            // The strip stays over the empty surface: the settings act on records to come (63.7a).
            <div className="rr-records">
              {settings}
              <Empty />
            </div>
          ) : (
            <Records
              data={data}
              settings={settings}
              onList={(list) => setData((before) => before && { ...before, list })}
            />
          )}
          {!empty && <Stats stats={data.list.stats} />}
        </div>
      )}
    </div>
  );
}

/**
 * The period heading C's line (direction.md 78.2, design 2026-12-24): the parts in order, each one
 * line, a wrap only between parts. The last part and 「직접 고치기」 are one unit, so the action never
 * sits alone on a row; with only the total and the wide-only 청휘석, both go with it.
 */
function PeriodHeadLine({
  head,
  onFix,
}: {
  head: NonNullable<ReturnType<typeof periodGemsText>>;
  onFix: (button: HTMLButtonElement) => void;
}) {
  const fix = (
    <button
      type="button"
      className="text-action rr-period-fix"
      onClick={(event) => onFix(event.currentTarget)}
    >
      <span className="rr-period-fix-word">직접 고치기</span>
    </button>
  );
  const pulls = <span className="rr-nowrap">{head.pulls}</span>;
  const gems = (
    <span className="rr-period-gems">
      {' '}
      <span className="rr-nowrap">· {head.gems}</span>
    </span>
  );
  const typed = head.typed && <span className="rr-quiet rr-nowrap">직접 입력한 값</span>;
  const left = head.left && (
    <span className="rr-nowrap">
      · <span className="rr-period-left">{head.left}</span>
    </span>
  );
  const last = left || typed;
  // The fix button keeps one place in the tree whatever the parts are, so the focus can come back
  // to it after a save changes them (React would remount it otherwise).
  return (
    <span className="rr-period-mileage">
      {last && (
        <>
          {pulls}
          {gems}
          {typed && left && <> {typed}</>}{' '}
        </>
      )}
      <span className="rr-nowrap">
        {last || (
          <>
            {pulls}
            {gems}
          </>
        )}
        {fix}
      </span>
    </span>
  );
}

/** The 모집 스택 help (85.4), the user's words (2026-12-23, 2026-12-24): two light sentences. */
const STACK_HELP = [
  STACK_RULE_LINE,
  '게임의 숫자와 다르면 다음 기록의 시작 스택에 게임 숫자를 적어 주세요.',
];

/** The 모집 스택 surface (63.2 "List page"): both scopes from their latest record. */
function Stacks({ list }: { list: RecruitmentList }) {
  const id = useId();
  return (
    <section className="surface rr-stacks" aria-labelledby={id}>
      <div className="rr-surface-head has-help">
        <span className="rr-surface-title">
          <h2 id={id}>모집 스택</h2>
          <InlineHelp label="모집 스택" lines={STACK_HELP} />
        </span>
        <span className="rr-surface-meta">마지막 기록 기준</span>
      </div>
      {(['regular', 'special'] as const).map((scope: Scope) => {
        const now = list.stacks[scope];
        // No record yet starts at 0; a last record without an end stack is not known.
        const value = now ? (now.endStack ?? null) : 0;
        return (
          <StackGauge
            key={scope}
            scope={scope}
            value={value}
            foot={
              <>
                <span className="rr-gauge-tags">{SCOPE_TAGS[scope]}</span>
                {now === null ? (
                  <span>기록이 없어요</span>
                ) : value === null ? (
                  <span>끝 스택을 적지 않았어요</span>
                ) : (
                  <span className="rr-gauge-to">{stackDistance(value)}</span>
                )}
              </>
            }
          />
        );
      })}
    </section>
  );
}

type Stats = RecruitmentList['stats'];

/** The banner kinds a group counts, as solid small tags (63.2, 63.3). */
const KIND_TAGS = {
  regular: (
    <Tag tone="regular" size="s">
      통상
    </Tag>
  ),
  limited: (
    <Tag tone="limited" size="s">
      한정
    </Tag>
  ),
  fes: (
    <Tag tone="fes" size="s">
      페스
    </Tag>
  ),
};

/** Which banners a scope holds, under its gauge (63.2). */
const SCOPE_TAGS: Record<Scope, ReactNode> = {
  regular: KIND_TAGS.regular,
  special: (
    <>
      {KIND_TAGS.limited}
      {KIND_TAGS.fes}
    </>
  ),
};

/**
 * 통계, layout b (63.3): the summary, a card each for 일반 and 페스 (apart, as their rates differ),
 * then the three result counts.
 */
function Stats({ stats }: { stats: Stats }) {
  const id = useId();
  const groups = [
    [
      '일반 확률',
      stats.general,
      <>
        {KIND_TAGS.regular}
        {KIND_TAGS.limited}
      </>,
    ],
    ['페스 확률', stats.fes, KIND_TAGS.fes],
  ] as const;
  const results = [
    ['반천장 성공', 'good', stats.halfSuccesses],
    ['반천장 실패', 'bad', stats.halfFailures],
    ['천장', 'info', stats.ceilings],
  ] as const;
  return (
    <section className="surface rr-stats" aria-labelledby={id}>
      <div className="rr-surface-head">
        <h2 id={id}>통계</h2>
        <span className="rr-surface-meta">기록 {count(stats.records)}개</span>
      </div>
      <dl className="rr-stat-sum">
        <div>
          <dt>총 모집 횟수</dt>
          <dd>{count(stats.general.pulls + stats.fes.pulls)}회</dd>
        </div>
        <div>
          {/* Really spent (95.2); its pull count is the tile on its left (95.3). */}
          <dt>사용한 청휘석</dt>
          <dd>{count(stats.gemsSpent)}</dd>
        </div>
      </dl>
      {groups.map(([name, row, tags], index) => {
        // An old-rule exchange is a pickup obtained (old-rule plan 3.6). "학생은 적지 않기" records
        // count in 모집 and ★3 only (plan 6).
        const pickups = row.pickups + row.exchanges;
        return (
          <section key={name} className="rr-stat-card" aria-labelledby={`${id}-${index}`}>
            <div className="rr-stat-head">
              <h3 id={`${id}-${index}`}>{name}</h3>
              {tags}
              <span className="rr-stat-pulls">{count(row.pulls)}회 모집</span>
            </div>
            <dl className="rr-stat-figures">
              <div className="rr-stat-star">
                <dt>★3</dt>
                <dd>
                  <strong>{rateText(row.star3, row.pulls) ?? '—'}</strong>
                  <small>{count(row.star3)}명</small>
                </dd>
              </div>
              <div>
                <dt>
                  픽업 1명당
                  {pickups > 0 && (
                    <>
                      {' '}
                      <small className="rr-stat-basis">{count(pickups)}명 기준</small>
                    </>
                  )}
                </dt>
                <dd>
                  <dl className="rr-stat-pair">
                    <div>
                      <dt>
                        <span className="visually-hidden">픽업 1명당 </span>횟수
                      </dt>
                      <dd>
                        <strong>{perPickupText(row.namedPulls, pickups)}</strong>
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <span className="visually-hidden">픽업 1명당 </span>청휘석 환산
                      </dt>
                      <dd>
                        <strong title={`모집 1회 = 청휘석 ${GEMS_PER_PULL}으로 환산`}>
                          {perPickupGemsText(row.namedPulls, pickups)}
                        </strong>
                      </dd>
                    </div>
                  </dl>
                </dd>
              </div>
            </dl>
          </section>
        );
      })}
      <dl className="rr-stat-results">
        {results.map(([word, tone, n]) => (
          <div key={word}>
            <dt>
              <Tag tone={tone} look="soft" size="s">
                {word}
              </Tag>
            </dt>
            <dd>{count(n)}회</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The two list settings as one strip under the records head (63.7a): each its name, its "?" with
 * the old help line, and its segments.
 */
function Settings({
  list,
  onSaved,
}: {
  list: RecruitmentList;
  onSaved: (update: (list: RecruitmentList) => RecruitmentList) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: two settings in a row, named by a hidden label
    <div className="rr-strip" role="group" aria-label="기록 설정">
      <Setting pityAuto={list.pityAuto} onSaved={onSaved} />
      <AddSetting
        value={list.addNewStudents}
        onSaved={(addNewStudents) => onSaved((before) => ({ ...before, addNewStudents }))}
      />
    </div>
  );
}

/** One setting of the strip (63.7a): the name and its "?" as one pair, then the segments. */
function StripSetting({
  name,
  help,
  status = null,
  busy = false,
  children,
}: {
  name: string;
  help: string;
  /** The live line after the segments (「바꾸는 중」 or the failure); null for a setting without one. */
  status?: string | null;
  /** Saving: under 40rem the words are only read out, the pressed segment shows it (63.7a). */
  busy?: boolean;
  children: (nameId: string) => ReactNode;
}) {
  const id = useId();
  return (
    // has-help: the bubble opens under its own setting (70).
    <span className="rr-strip-setting has-help">
      <span className="rr-strip-pair">
        <span id={id} className="rr-strip-name">
          {name}
        </span>
        <InlineHelp label={name} lines={[help]} />
      </span>
      <span className="rr-strip-control">{children(id)}</span>
      {status !== null && (
        <span className={`rr-strip-status${busy ? ' is-busy' : ''}`} role="status">
          {status}
        </span>
      )}
    </span>
  );
}

/** 천장 결과 자동 계산 (63.7): saved on change; the records come again, recalculated. */
function Setting({
  pityAuto,
  onSaved,
}: {
  pityAuto: boolean;
  onSaved: (update: (list: RecruitmentList) => RecruitmentList) => void;
}) {
  const toast = useToast();
  const [pending, setPending] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  async function change(next: boolean) {
    if (pending !== null || next === pityAuto) return;
    setPending(next);
    setFailed(false);
    try {
      await saveRecruitmentSettings({ pityAuto: next });
    } catch (error) {
      toast('error', `설정을 바꾸지 못했습니다.${httpText(error)}`);
      setFailed(true);
      setPending(null);
      return;
    }
    // Saved: the toggle says so even if the recalculated records do not come.
    onSaved((list) => ({ ...list, pityAuto: next }));
    try {
      const list = await fetchRecruitment();
      onSaved(() => list);
    } catch (error) {
      toast('error', `모집 기록을 다시 불러오지 못했습니다.${httpText(error)}`);
    } finally {
      setPending(null);
    }
  }
  const shown = pending ?? pityAuto;
  return (
    <StripSetting
      name="천장 결과 자동 계산"
      help="끄면 기록마다 그냥 나옴·반천장·천장을 직접 고릅니다."
      status={pending !== null ? '바꾸는 중' : failed ? '설정을 바꾸지 못했습니다.' : ''}
      busy={pending !== null}
    >
      {(id) => (
        <TogglePlate<'on' | 'off'>
          role="group"
          aria-labelledby={id}
          aria-busy={pending !== null || undefined}
          parts={(['on', 'off'] as const).map((value) => ({
            value,
            label: value === 'on' ? '켬' : '끔',
            // The segment just pressed shows the save (63.7a, design's pick under 40rem).
            className: pending !== null && (value === 'on') === pending ? 'is-pending' : undefined,
          }))}
          isOn={(value) => (value === 'on') === shown}
          onPress={(value) => change(value === 'on')}
        />
      )}
    </StripSetting>
  );
}

/**
 * New 학생을 내 학생에 (direction.md 72.6; old-rule plan 7.3), beside the 천장 setting: 매번 묻기 asks
 * after each save, 바로 추가 adds the New students at once. Saved on change.
 */
function AddSetting({
  value,
  onSaved,
}: {
  value: AddNewStudents;
  onSaved: (value: AddNewStudents) => void;
}) {
  const toast = useToast();
  const [pending, setPending] = useState<AddNewStudents | null>(null);
  async function change(next: AddNewStudents) {
    if (pending !== null || next === value) return;
    setPending(next);
    try {
      await saveRecruitmentSettings({ addNewStudents: next });
      onSaved(next);
    } catch (error) {
      toast('error', `설정을 바꾸지 못했습니다.${httpText(error)}`);
    } finally {
      setPending(null);
    }
  }
  return (
    <StripSetting
      name="New 학생을 내 학생에"
      help="저장할 때 내 학생에 없던 New 학생을 추가할지 정해요."
    >
      {(id) => (
        <TogglePlate<AddNewStudents>
          role="group"
          aria-labelledby={id}
          parts={[
            { value: 'ask', label: '매번 묻기' },
            { value: 'auto', label: '바로 추가' },
          ]}
          isOn={(each) => each === (pending ?? value)}
          onPress={change}
        />
      )}
    </StripSetting>
  );
}

/**
 * After a save with 바로 추가 (direction.md 72.7): an action toast names the students it added, with
 * 되돌리기 (65.5), which takes out of 내 학생 only the rows this add made and nothing has changed
 * since (old-rule plan 7.3). A failed 되돌리기 raises it again. Draws nothing itself.
 */
export function AddedNotice({ added }: { added: AddedStudent[] }) {
  const toast = useToast();
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per add; the caller keys it
  useEffect(() => {
    const names = added.map((each) => each.name).join(', ');
    const raise = () =>
      toast('done', `${objectOf(names)} 내 학생에 추가했어요.`, {
        label: '되돌리기',
        run: () => void undo(),
        source: 'recruitment-added',
      });
    // The failure goes at the next 되돌리기, as the others do (65.5).
    let failed: (() => void) | null = null;
    async function undo() {
      failed?.();
      failed = null;
      try {
        const now = await fetchMyStudents();
        const unchanged = added.filter((each) =>
          now.students.some(
            (row) => row.studentId === each.studentId && row.updatedAt === each.updatedAt,
          ),
        );
        for (const each of unchanged) await removeMyStudent(each.studentId);
      } catch (error) {
        failed = toast('error', `되돌리지 못했습니다.${httpText(error)}`);
        raise();
        return;
      }
      toast('done', '내 학생에서 다시 뺐습니다.');
    }
    raise();
  }, []);
  return null;
}

function Empty() {
  const first = useGameButton('ok', { small: true });
  return (
    <section className="surface rr-empty" aria-label="기록">
      <p className="rr-empty-line">아직 모집 기록이 없어요.</p>
      <p className="hint">
        배너마다 몇 번 모집했는지, 어떤 ★3이 나왔는지 적으면 스택과 천장 결과를 계산해 드려요.
      </p>
      <Link className={first.className} style={first.style} to="/me/recruitment/new">
        첫 기록하기
      </Link>
    </section>
  );
}

/** The label on the rule between the two recruitment rules (85.1, AI pick). */
const RULE_CHANGE = '2026년 11월 10일 모집 규칙 변경';

/** The records by period, newest first, with the search (63.3 "Records"). */
function Records({
  data,
  settings,
  onList,
}: {
  data: Loaded;
  settings: ReactNode;
  onList: (list: RecruitmentList) => void;
}) {
  const toast = useToast();
  // Only the newest refetch is drawn: a late old answer would show an old list, and the next save
  // of the exchanges would send it back whole.
  const fetches = useRef(0);
  async function refresh() {
    const at = ++fetches.current;
    try {
      const fresh = await fetchRecruitment();
      if (at === fetches.current) onList(fresh);
    } catch (error) {
      if (at === fetches.current) {
        toast('error', `모집 기록을 다시 불러오지 못했습니다.${httpText(error)}`);
      }
    }
  }
  // A saved exchange shows at once; the list comes again for 통계, which counts it (plan 3.6).
  function exchangesSaved(periodId: number, exchanges: RecruitmentPeriodExchanges) {
    fetches.current++;
    onList({
      ...data.list,
      periods: data.list.periods.map((each) =>
        each.id === periodId ? { ...each, exchanges } : each,
      ),
    });
    refresh();
  }
  // 직접 고치기 (78.2): the period whose dialog is open, and its button to take the focus back.
  const [fixing, setFixing] = useState<number | null>(null);
  const fixOpener = useRef<HTMLButtonElement | null>(null);
  const fixed = data.list.periods.find((period) => period.id === fixing);
  const [query, setQuery] = useState('');
  const periods = useMemo(() => filterPeriods(data.list.periods, query), [data, query]);
  // The rule goes before the first period under the old rule, when records show on both sides (85.1).
  const firstOld = periods.findIndex(periodBefore);
  const shown = (some: typeof periods) => some.some((period) => period.records.length > 0);
  const ruleAt =
    firstOld > 0 && shown(periods.slice(0, firstOld)) && shown(periods.slice(firstOld))
      ? firstOld
      : -1;
  const wholeOf = (period: (typeof periods)[number]) =>
    data.list.periods.find((each) => each.id === period.id) ?? period;
  const total = data.list.periods.reduce((sum, period) => sum + period.records.length, 0);
  const headingId = useId();
  const saved = (useLocation().state as SavedState | null)?.savedBanner;
  useEffect(() => {
    if (saved !== undefined)
      document.getElementById(`record-${saved}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [saved]);

  return (
    <section className="rr-records" aria-labelledby={headingId}>
      <div className="rr-records-head">
        <h2 id={headingId}>
          기록 <span className="rr-count">{total}개</span>
        </h2>
        <IgField
          search
          className="rr-search"
          aria-label="학생·이벤트 이름 찾기"
          placeholder="학생·이벤트 이름 찾기"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => setQuery('')}
        />
      </div>
      {settings}
      {periods.length === 0 && <p className="hint">찾는 기록이 없어요.</p>}
      {periods.map((period, index) => {
        const points = pointsText(period);
        const head = periodGemsText(period);
        const groups = eventGroups(period.records);
        const whole = wholeOf(period);
        const block = period.exchanges;
        // A period with records: a card per event (85.3b), judged on the whole period so the
        // search does not move one; the button only while 200 or more points are left (78.1).
        const spots =
          block && whole.records.length > 0
            ? exchangeSpots(
                // The whole period: the search must not move 초회 onto an exchange (plan 12.1).
                exchangeTiles({ records: whole.records, exchanges: block }),
                eventGroups(whole.records),
                groups,
                block.canExchange && block.pickups.length > 0,
              )
            : null;
        const card = (key: number | null) => {
          const spot = spots?.get(key);
          return (
            spot && (
              <ExchangeCard key="exchange" spot={spot} period={whole} students={data.students} />
            )
          );
        };
        return (
          <Fragment key={period.id}>
            {index === ruleAt && (
              // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot hold the label drawn on the line
              <div role="separator" aria-label={RULE_CHANGE} className="rr-rule">
                <span>{RULE_CHANGE}</span>
              </div>
            )}
            <div className="rr-period">
              {/* An old-rule period's heading takes the focus when its last exchange goes (78.1). */}
              <p className="rr-period-head" tabIndex={period.exchanges ? -1 : undefined}>
                <span className="rr-period-days">
                  {periodText(period.startsAt, period.endsAt)}
                  {runWord([
                    ...period.records.map((each) => each.banner.type),
                    ...(period.exchanges?.students.map((each) => each.bannerType) ?? []),
                  ])}
                </span>
                {head && (
                  <PeriodHeadLine
                    head={head}
                    onFix={(button) => {
                      fixOpener.current = button;
                      setFixing(period.id);
                    }}
                  />
                )}
                {!head && points && (
                  <span className="rr-period-mileage is-points">
                    <Dotted parts={points.split(' · ')} />
                  </span>
                )}
              </p>
              {period.gems?.paidBelowZero && (
                <ul className="rr-warnings">
                  <li className="rr-warning">
                    <span className="rr-warning-mark" aria-hidden="true">
                      !
                    </span>
                    <span>
                      마일리지 티켓과 다른 티켓·무료를 더하면 이번 기간 모집 횟수보다 많아요.
                    </span>
                  </li>
                </ul>
              )}
              {block && !spots && (
                // A period with no record left keeps the row with its × and New (85.3b, 94.1).
                <PeriodExchanges
                  period={{ ...whole, exchanges: block }}
                  students={data.students}
                  onSaved={(exchanges) => exchangesSaved(period.id, exchanges)}
                  onRefresh={refresh}
                />
              )}
              {spots && block?.checkNeeded && <ExchangeCheck />}
              {card(null)}
              {groups.map((group) => (
                <EventRecords
                  key={group.event?.id ?? 'none'}
                  group={group}
                  students={data.students}
                >
                  {group.event && card(group.event.id)}
                </EventRecords>
              ))}
            </div>
          </Fragment>
        );
      })}
      {fixed?.gems && (
        <PeriodSplitDialog
          period={fixed}
          gems={fixed.gems}
          returnFocus={fixOpener}
          onList={onList}
          onClose={() => setFixing(null)}
        />
      )}
    </section>
  );
}
