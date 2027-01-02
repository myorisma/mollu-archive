import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import {
  type ArmorType,
  type Boss,
  type Difficulty,
  fetchBosses,
  fetchRankingClears,
  fetchRankingCompositions,
  fetchRankingSeasons,
  fetchRankingStudents,
  fetchSeasons,
  fetchStudents,
  type RankingClears,
  type RankingCompositions,
  type RankingQuery,
  type RankingSeason,
  type RankingStudents,
  type Season,
  type Student,
} from '../api';
import { BackLink } from '../components/BackLink';
import { BossPicker } from '../components/BossPicker';
import { Dropdown } from '../components/Dropdown';
import { StudentPicker } from '../components/editor/StudentPicker';
import { useGameButton } from '../components/GameButton';
import { BossArmorIcon } from '../components/GameIcons';
import { IgField } from '../components/IgField';
import { Pager } from '../components/Pager';
import { ResetButton } from '../components/ResetButton';
import { DifficultyWord } from '../components/raids/BossStats';
import {
  ClearCard,
  CompositionCard,
  FewestCard,
  type HandedParty,
  type ResultNames,
  TacticLinks,
} from '../components/ranking/RankingResults';
import { NoTeams, StatsSummary, type SummaryBase } from '../components/ranking/StatsSummary';
import { Failed, StudentUsage } from '../components/ranking/StudentUsage';
import { StudentChip } from '../components/StudentChip';
import { Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { ARMOR_TYPE_LABELS, DIFFICULTY_GAME_WORDS, TYPE_COLORS } from '../labels';
import {
  baseLine,
  difficultyChoices,
  PICK_LIMIT,
  platinumClears,
  type RankingGroup,
  readSearch,
  type SearchState,
  type SeasonChoice,
  type StatsTab,
  searchAddress,
  seasonChoices,
  TABS,
} from '../rankingSearch';
import {
  difficultyAt,
  handedParties,
  newTacticHref,
  tacticSearchHref,
  teamsLeftOut,
} from '../rankingStats';
import { keepOrigin, statsBack, statsOrigin, useStatsNavigate } from '../statsOrigin';
import { TacticNames } from '../tactic/names';
import { useArrivalFocus } from '../useArrivalFocus';
import { TabList } from './StudentDetailPage';

const SITE = '몰루 아카이브';
const PANEL_ID = 'stats-panel';
const PLATINUM = 'platinum';

type Base = {
  rankings: RankingSeason[];
  seasons: Season[];
  bosses: Boss[];
  students: Student[];
  names: TacticNames;
  role: Map<number, Student['role']>;
  byId: Map<number, Student>;
};

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;
const number = (value: number) => value.toLocaleString('ko-KR');

/** What the address resolves to against the data: each control's start where it names none. */
type Resolved = {
  bosses: Boss[];
  bossKey: string | null;
  choices: SeasonChoice[];
  choice: SeasonChoice | null;
  armors: ArmorType[];
  /** null: 종합 (요약 of a 대결전) or a 총력전. */
  armor: ArmorType | null;
  difficulties: Difficulty[];
  /** 「플래티넘 안」 is there for this type (spec 8 `platinumTeamClears`). */
  canPlatinum: boolean;
  /** Counting inside platinum; else [group]. */
  platinum: boolean;
  group: RankingGroup | null;
};

function resolve(state: SearchState, base: Base): Resolved {
  const raidBosses = new Set(base.seasons.map((season) => season.bossKey));
  const bosses = base.bosses.filter((boss) => raidBosses.has(boss.key));
  const seasonOf = new Map(base.seasons.map((season) => [season.id, season]));
  const newest = base.rankings[0];
  const asked = bosses.find((boss) => boss.key === state.boss)?.key;
  const bossKey =
    asked ?? (newest && seasonOf.get(newest.seasonId)?.bossKey) ?? bosses[0]?.key ?? null;
  const choices = bossKey ? seasonChoices(base.rankings, base.seasons, bossKey) : [];
  const choice =
    choices.find((each) => each.season.id === state.season) ??
    choices.find((each) => each.ranking !== null) ??
    choices[0] ??
    null;
  const armors =
    choice?.season.content === 'grand_assault'
      ? choice.season.armorTypes.map((each) => each.armorType)
      : [];
  // 종합 only on 요약; the other tabs count one type, the first when none is picked (88.17).
  const armor =
    state.armor && armors.includes(state.armor)
      ? state.armor
      : state.tab === 'summary'
        ? null
        : (armors[0] ?? null);
  const ranking = choice?.ranking ?? null;
  const picked = ranking ? difficultyChoices(ranking, armor) : null;
  const canPlatinum =
    ranking !== null &&
    (armors.length === 0 || armor !== null) &&
    platinumClears(ranking, armor) > 0;
  const asks = picked?.groups.find(
    (each) => each.difficulty && each.difficulty === state.difficulty,
  );
  const platinum = !asks && canPlatinum;
  return {
    bosses,
    bossKey,
    choices,
    choice,
    armors,
    armor,
    difficulties: picked?.options ?? [],
    canPlatinum,
    platinum,
    group: asks ?? (platinum ? null : (picked?.start ?? null)),
  };
}

/**
 * `/stats`, 보스 통계 (spec 11.2 "Plana Stats"; direction.md 88.14, 88.17; beta): a boss's Japanese
 * seasons by their cut, graphs and figures (요약), the records by rank (순위별), and the compositions
 * and students that cleared (많이 쓴 편성, 학생 사용률). Everything is in the address.
 */
export function BossStatsPage() {
  const location = useLocation();
  const navigate = useStatsNavigate();
  const navigationType = useNavigationType();
  const state = useMemo(() => readSearch(location.search), [location.search]);
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [base, setBase] = useState<Base | 'loading' | 'failed'>('loading');
  const [baseLoads, setBaseLoads] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: baseLoads asks again
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      fetchRankingSeasons(signal),
      fetchSeasons({}, signal),
      fetchBosses(signal),
      fetchStudents(signal),
    ])
      .then(([rankings, seasons, bosses, students]) => {
        const sorted = students.students.toSorted(byName);
        setBase({
          rankings: rankings.seasons,
          seasons: seasons.seasons,
          bosses: bosses.bosses,
          students: sorted,
          names: new TacticNames(sorted, []),
          role: new Map(sorted.map((student) => [student.id, student.role])),
          byId: new Map(sorted.map((student) => [student.id, student])),
        });
      })
      .catch(() => {
        if (!signal.aborted) setBase('failed');
      });
    return () => controller.abort();
  }, [baseLoads]);

  const ready = typeof base === 'object' ? base : null;
  const resolved = useMemo(() => (ready ? resolve(state, ready) : null), [state, ready]);
  // The panel's own moves; a page change that is not one came from a pager link.
  const fromPanel = useRef(false);
  /** The address with the boss and season on screen, so a newer raid never changes it. */
  const shownState = (next: Partial<SearchState>): SearchState => ({
    ...state,
    boss: resolved?.bossKey ?? state.boss,
    season: resolved?.choice?.season.id ?? state.season,
    ...next,
  });
  const go = (next: Partial<SearchState>, replace = false) => {
    fromPanel.current = true;
    navigate(searchAddress(shownState({ page: 1, ...next })), { replace });
  };
  const focusHeading = () => heading.current?.focus();

  // Under 40rem the tab row scrolls inside itself (68.6): keep the chosen tab in view, also on load.
  const tabsShown = Boolean(ready && resolved?.choice);
  // Only the row's own scrollLeft: scrollIntoView would move the page too.
  useEffect(() => {
    const tab = tabsShown ? document.getElementById(`stats-tab-${state.tab}`) : null;
    const row = tab?.parentElement;
    if (!tab || !row) return;
    const shown = tab.getBoundingClientRect();
    const room = row.getBoundingClientRect();
    if (shown.left < room.left) row.scrollLeft -= room.left - shown.left;
    else if (shown.right > room.right) row.scrollLeft += shown.right - room.right;
  }, [tabsShown, state.tab]);

  // A pager link (PUSH) takes the focus to the heading and says the page, as the 택틱 목록.
  const [paged, setPaged] = useState(false);
  const shownPage = useRef(state.page);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new address, by its key
  useEffect(() => {
    const panel = fromPanel.current;
    fromPanel.current = false;
    if (shownPage.current === state.page) return;
    shownPage.current = state.page;
    setPaged(!panel);
    if (navigationType === 'PUSH' && !panel) {
      window.scrollTo(0, 0);
      focusHeading();
    }
  }, [location.key]);

  const tabLabel = TABS.find((each) => each.value === state.tab)?.label ?? '요약';
  const pageWord = state.page === 1 ? '' : ` ${state.page}페이지`;
  const back = statsBack(statsOrigin(location.state));
  return (
    <div className="list-page rank-page stats-page">
      <title>{`보스 통계${state.tab === 'summary' ? '' : ` · ${tabLabel}`}${pageWord} · ${SITE}`}</title>
      {/* The page that opened it (direction.md 88.19): a link, never a step back in history. */}
      <BackLink path={back.path} entry={back.entry}>
        {back.label}
      </BackLink>
      <div className="raid-title">
        <h1 ref={heading} tabIndex={-1}>
          보스 통계
        </h1>
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      {base === 'failed' && (
        <Failed
          reload={() => {
            setBase('loading');
            setBaseLoads((count) => count + 1);
            focusHeading();
          }}
        />
      )}
      {base === 'loading' && <p className="rank-loading">불러오는 중</p>}
      {ready && resolved && (
        <>
          <Filters state={state} resolved={resolved} base={ready} go={go} />
          {resolved.choice === null ? (
            <div className="list-empty">
              <p className="list-empty-title">아직 집계된 시즌이 없어요</p>
              <p className="list-empty-hint">시즌이 끝나고 며칠 뒤에 올라와요.</p>
            </div>
          ) : (
            <>
              <TabList<StatsTab>
                tabs={TABS}
                tab={state.tab}
                // With replace, as 88.16 and 학생 상세's tabs: the arrows pile up no history.
                onSelect={(tab) => go({ tab }, true)}
                panelId={PANEL_ID}
                label="보스 통계 탭"
                idPrefix="stats-tab"
              />
              <div
                id={PANEL_ID}
                role="tabpanel"
                aria-labelledby={`stats-tab-${state.tab}`}
                className="stats-panel"
              >
                {resolved.choice.ranking === null ? (
                  <div className="list-empty">
                    <p className="list-empty-title">이 시즌은 순위 자료가 없습니다.</p>
                  </div>
                ) : (
                  <Panel
                    state={state}
                    resolved={resolved as Resolved & { choice: Ranked }}
                    base={ready}
                    go={go}
                    addressOf={(page) => searchAddress(shownState({ page }))}
                    paged={paged}
                    focusHeading={focusHeading}
                  />
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

type Ranked = SeasonChoice & { ranking: RankingSeason };

function Filters({
  state,
  resolved,
  base,
  go,
}: {
  state: SearchState;
  resolved: Resolved;
  base: Base;
  go: (next: Partial<SearchState>) => void;
}) {
  const detailId = useId();
  const armorLabelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const toggleLook = useGameButton('sub', { className: 'is-filter filter-detail-toggle' });
  const picks = state.include.length + state.exclude.length;
  const [open, setOpen] = useState(picks > 0);
  const { choice } = resolved;
  // 순위별 runs by rank over every difficulty; 요약 has neither (88.17 "Filters per tab").
  const counted = state.tab === 'comps' || state.tab === 'usage';
  const whole = state.tab === 'summary';
  const armorParts = [
    ...(whole ? [{ value: 'all' as const, label: '종합', className: 'stats-armor-all' }] : []),
    ...resolved.armors.map((value) => ({
      value,
      label: ARMOR_TYPE_LABELS[value],
      icon: <BossArmorIcon armorType={value} size={20} />,
      type: TYPE_COLORS[value],
    })),
  ];
  type DifficultyValue = Difficulty | typeof PLATINUM;
  return (
    <section className="filter surface rank-filter" aria-label="통계 조건">
      <div className="filter-row">
        <BossPicker
          className="mini-field filter-boss"
          label="보스"
          bosses={resolved.bosses}
          value={resolved.bossKey}
          onChange={(boss) => {
            if (boss !== resolved.bossKey)
              go({ boss, season: null, armor: null, difficulty: null });
          }}
          empty="보스 선택"
        />
        {choice && (
          <Dropdown
            label="시즌"
            value={choice.season.id}
            options={resolved.choices.map((each) => ({
              value: each.season.id,
              label: each.label,
              short: each.short,
              detail: each.detail,
            }))}
            onChange={(season) => go({ season, armor: null, difficulty: null })}
          />
        )}
        {resolved.armors.length > 0 && (
          <span className="segment-field stats-armors">
            <span id={armorLabelId} className="filter-label">
              방어 타입
            </span>
            <TogglePlate
              radio={armorLabelId}
              role="radiogroup"
              aria-labelledby={armorLabelId}
              parts={armorParts}
              isOn={(value) =>
                value === 'all' ? resolved.armor === null : value === resolved.armor
              }
              onPress={(value) => {
                const armor = value === 'all' ? null : value;
                if (armor !== resolved.armor) go({ armor, difficulty: null });
              }}
            />
          </span>
        )}
        {counted && (resolved.canPlatinum || resolved.difficulties.length > 0) && (
          <Dropdown<DifficultyValue>
            label="난이도"
            value={resolved.platinum ? PLATINUM : (resolved.group?.difficulty ?? null)}
            options={[
              ...(resolved.canPlatinum
                ? [{ value: PLATINUM as DifficultyValue, label: '플래티넘 안' }]
                : []),
              ...resolved.difficulties.map((value) => ({
                value: value as DifficultyValue,
                label: DIFFICULTY_GAME_WORDS[value],
                drawn: <DifficultyWord difficulty={value} control />,
              })),
            ]}
            onChange={(value) => go({ difficulty: value === PLATINUM ? null : value })}
          />
        )}
      </div>
      {counted && (
        <>
          <div className="filter-detail-bar">
            <button
              ref={toggleRef}
              type="button"
              {...toggleLook}
              aria-expanded={open}
              aria-controls={detailId}
              onClick={() => setOpen(!open)}
            >
              <span className="filter-detail-chevron" aria-hidden="true" />
              상세 조건
              {picks > 0 && <span className="filter-detail-count"> · {picks}개 선택</span>}
            </button>
            <hr className="filter-sep" />
            {picks > 0 && (
              <ResetButton
                label="조건 초기화"
                onReset={() => {
                  go({ include: [], exclude: [] });
                  toggleRef.current?.focus();
                }}
              />
            )}
          </div>
          <div id={detailId} className="filter-detail" hidden={!open}>
            <PickRow kind="include" state={state} base={base} go={go} />
            <PickRow kind="exclude" state={state} base={base} go={go} />
          </div>
        </>
      )}
    </section>
  );
}

const ROWS = {
  include: {
    label: '포함 학생',
    title: '포함 학생 선택',
    note: `모두 들어 있는 클리어(조력자 포함)만 셉니다. 최대 ${PICK_LIMIT.include}명`,
  },
  exclude: {
    label: '제외 학생',
    title: '제외 학생 선택',
    note: `한 명이라도 들어간 클리어(조력자 포함)를 뺍니다. 최대 ${PICK_LIMIT.exclude}명`,
  },
};

/** 「포함 학생」 or 「제외 학생」, as the 택틱 목록's rows without grades (88.14 "Filter box"). */
function PickRow({
  kind,
  state,
  base,
  go,
}: {
  kind: 'include' | 'exclude';
  state: SearchState;
  base: Base;
  go: (next: Partial<SearchState>) => void;
}) {
  const row = ROWS[kind];
  const other = kind === 'include' ? 'exclude' : 'include';
  const labelId = useId();
  const noteId = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const addLook = useGameButton('sub', { className: 'is-filter' });
  const [picking, setPicking] = useState(false);
  const picks = state[kind];
  const limit = PICK_LIMIT[kind];
  const off = (id: number) => {
    if (picks.includes(id)) return undefined;
    if (state[other].includes(id)) return `${ROWS[other].label}에 있습니다.`;
    if (picks.length >= limit) return `${limit}명까지 고를 수 있습니다.`;
    return undefined;
  };
  const set = (next: number[]) => go({ [kind]: next });
  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid row; a fieldset's legend is no grid item
    <div className="filter-section" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="filter-label">
        {row.label}
      </span>
      <div>
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ul className="filter-picks" role="list">
          {picks.map((id) => {
            const student = base.names.student(id);
            return (
              <li key={id} className="picked">
                <StudentChip student={student} tacticRole={student.role} />
                <button
                  type="button"
                  className="picked-remove"
                  aria-label={`${student.label} 빼기`}
                  onClick={() => {
                    set(picks.filter((each) => each !== id));
                    addRef.current?.focus();
                  }}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            );
          })}
          <li>
            <button
              ref={addRef}
              type="button"
              {...addLook}
              aria-haspopup="dialog"
              aria-label={row.title}
              aria-describedby={noteId}
              onClick={() => setPicking(true)}
            >
              <span aria-hidden="true">+</span>
              학생 선택
            </button>
          </li>
        </ul>
        <p id={noteId} className="filter-note">
          {row.note}
        </p>
      </div>
      {picking && (
        <StudentPicker
          title={row.title}
          lead={`누를 때마다 넣고 뺍니다. 최대 ${limit}명, 지금 ${picks.length}명`}
          choices={base.students.map((student) => ({
            student,
            pressed: picks.includes(student.id),
            off: off(student.id),
          }))}
          toNamed={(student) => base.names.student(student.id)}
          onPick={(student) => {
            if (off(student.id)) return;
            set(
              picks.includes(student.id)
                ? picks.filter((each) => each !== student.id)
                : [...picks, student.id],
            );
          }}
          onClose={() => setPicking(false)}
          done="선택 완료"
          many
          returnFocus={addRef}
        />
      )}
    </div>
  );
}

/**
 * The two links under an open record or composition, from the query [shown] was asked with (an
 * answer kept while the next loads keeps its own); [at] rank and score find its difficulty.
 */
const footOf =
  (shown: PanelProps['resolved'], names: ResultNames, at: { rank: number; score: number } | null) =>
  (parties: HandedParty[]) => {
    const { choice, armor } = shown;
    const difficulty = at
      ? difficultyAt(choice.ranking, armor, at.rank, at.score)
      : shown.platinum
        ? null
        : (shown.group?.difficulty ?? null);
    return (
      <TacticLinks
        find={tacticSearchHref(
          choice.season.bossKey,
          parties.flatMap((party) => party.map((member) => member.studentId)),
        )}
        write={newTacticHref({
          bossKey: choice.season.bossKey,
          content: choice.season.content,
          terrain: choice.season.terrain,
          armorType: armor,
          difficulty,
        })}
        parties={handedParties(parties, names.role)}
      />
    );
  };

type PanelProps = {
  state: SearchState;
  resolved: Resolved & { choice: Ranked };
  base: Base;
  go: (next: Partial<SearchState>) => void;
  addressOf: (page: number) => string;
  paged: boolean;
  focusHeading: () => void;
};

/** The query of the counted tabs and 요약's cards: 플래티넘 안 or the group (spec 8). */
function countedQuery(resolved: Resolved, state: SearchState): Omit<RankingQuery, 'page'> {
  return {
    armorType: resolved.armor ?? undefined,
    ...(resolved.platinum
      ? { within: 'platinum' as const }
      : { difficulty: resolved.group?.difficulty ?? undefined }),
    include: state.include,
    exclude: state.exclude,
  };
}

/** The base line over the counted lists and 요약's cards (88.17 "Base"). */
function BaseLine({
  resolved,
  filtered,
}: {
  resolved: Resolved & { choice: Ranked };
  filtered: boolean;
}) {
  const { ranking } = resolved.choice;
  if (resolved.platinum) {
    const clears = platinumClears(ranking, resolved.armor);
    return (
      <>
        {resolved.armor && `${ARMOR_TYPE_LABELS[resolved.armor]} · `}플래티넘 안 ·{' '}
        {number(ranking.platinumRank)}위까지 · {number(clears)}개 기준
        {filtered ? ' 중 조건에 맞는 클리어' : ''}
      </>
    );
  }
  if (!resolved.group) return null;
  const line = baseLine(ranking, resolved.group, resolved.armor, filtered);
  return (
    <>
      일본 서버, {line.armor && `${line.armor} `}
      {line.difficulty && (
        <>
          <DifficultyWord difficulty={line.difficulty} />{' '}
        </>
      )}
      {line.rest}
    </>
  );
}

function Panel(props: PanelProps) {
  const { state, base, go } = props;
  // 요약 has no 난이도: its cards count 플래티넘 안 or the most clears, whatever another tab left in
  // the address (88.17).
  const resolved =
    state.tab === 'summary'
      ? (resolve({ ...state, difficulty: null }, base) as PanelProps['resolved'])
      : props.resolved;
  const { choice, armor } = resolved;
  const names: ResultNames = {
    student: (id) => base.names.student(id),
    role: (id) => base.role.get(id) ?? 'striker',
  };
  if (state.tab === 'rank')
    return <RankPanel {...props} names={names} footFor={(at) => footOf(resolved, names, at)} />;
  if (state.tab === 'comps' || state.tab === 'usage')
    return teamsLeftOut(choice.ranking) ? <NoTeams /> : <Results {...props} names={names} />;
  const summaryBase: SummaryBase | null =
    choice.season.content === 'grand_assault' && armor === null
      ? null
      : resolved.platinum || resolved.group
        ? {
            query: countedQuery(resolved, { ...state, include: [], exclude: [] }),
            line: <BaseLine resolved={resolved} filtered={false} />,
            clears: resolved.platinum
              ? platinumClears(choice.ranking, armor)
              : (resolved.group?.teamClears ?? 0),
            platinum: resolved.platinum,
          }
        : null;
  return (
    <StatsSummary
      choice={choice}
      choices={resolved.choices}
      armor={armor}
      base={summaryBase}
      names={names}
      students={base.byId}
      foot={footOf(resolved, names, null)}
      seeAll={(tab) => go({ tab, difficulty: null, include: [], exclude: [] })}
      openSeason={(season) => go({ season, difficulty: null })}
    />
  );
}

/**
 * One answer with the query it belongs to: usage and, on 많이 쓴 편성, one page of compositions.
 * The screen draws one whole answer and swaps only when every part of the next one is in.
 */
type Answer = { key: string } & (
  | {
      status: 'loaded';
      usage: RankingStudents;
      sets: RankingCompositions | null;
      filtered: boolean;
      /** What it was asked with, for its base line while a next answer loads. */
      shown: PanelProps['resolved'];
    }
  | { status: 'failed'; filtered: boolean }
);

function Results({
  state,
  resolved,
  base,
  go,
  addressOf,
  paged,
  focusHeading,
  names,
}: PanelProps & { names: ResultNames }) {
  const navigate = useStatsNavigate();
  const kept = keepOrigin(useLocation().state);
  const { choice } = resolved;
  const seasonId = choice.season.id;
  const query = countedQuery(resolved, state);
  const filtered = state.include.length + state.exclude.length > 0;
  const compositions = state.tab === 'comps';
  const usageKey = `${seasonId} ${JSON.stringify(query)}`;
  const key = `${usageKey} ${compositions ? state.page : 'students'}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [loads, setLoads] = useState(0);
  // A page of the same query reuses its usage.
  const usageKept = useRef<{ key: string; data: RankingStudents } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the query; loads asks again
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const kept = usageKept.current?.key === usageKey ? usageKept.current.data : null;
    Promise.all([
      kept ?? fetchRankingStudents(seasonId, query, signal),
      compositions
        ? fetchRankingCompositions(seasonId, { ...query, page: state.page }, signal)
        : null,
    ])
      .then(([usage, sets]) => {
        usageKept.current = { key: usageKey, data: usage };
        setAnswer({ key, status: 'loaded', usage, sets, filtered, shown: resolved });
      })
      .catch(() => {
        if (!signal.aborted) setAnswer({ key, status: 'failed', filtered });
      });
    return () => controller.abort();
  }, [key, loads]);

  // Past the last page (an old link, a shorter list): go to the last one, as the 택틱 목록.
  const current = answer?.key === key && answer.status === 'loaded' ? answer : null;
  const last = current?.sets ? Math.max(current.sets.totalPages, 1) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the address follows the answer
  useEffect(() => {
    if (last !== null && state.page > last) navigate(addressOf(last), { replace: true });
  }, [last, state.page]);

  const reload = () => {
    usageKept.current = null;
    setAnswer(null);
    setLoads((count) => count + 1);
    focusHeading();
  };
  const reset = () => {
    go({ include: [], exclude: [] });
    focusHeading();
  };

  // A refetch keeps the old answer, busy, until the new one is whole (88.14 "States").
  const busy = answer?.key !== key;
  if (answer?.status === 'failed' && !busy) {
    return <Failed reload={reload} reset={answer.filtered ? reset : undefined} />;
  }
  if (answer?.status !== 'loaded') {
    // At the results' final size, so the page does not jump when they come (88.14 "States").
    return <p className="rank-loading is-results">불러오는 중</p>;
  }

  const { usage, sets } = answer;
  const empty = usage.clears === 0;
  return (
    <div className="rank-results" aria-busy={busy || undefined}>
      <p className="list-count" role="status">
        클리어 {usage.clears.toLocaleString('ko-KR')}개
      </p>
      <p className="filter-note rank-search-base">
        <BaseLine resolved={answer.shown} filtered={answer.filtered} />
      </p>
      {empty ? (
        <div className="list-empty">
          <p className="list-empty-title">조건에 맞는 클리어가 없어요</p>
          {answer.filtered && (
            <>
              <p className="list-empty-hint">포함 학생을 줄이거나 제외 학생을 빼 보세요.</p>
              <p>
                <button type="button" className="text-action" onClick={reset}>
                  조건 초기화
                </button>
              </p>
            </>
          )}
        </div>
      ) : sets ? (
        <>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ol className="rank-items" role="list">
            {!answer.filtered && sets.page === 1 && usage.fewestWeapons && (
              <FewestCard
                fewest={usage.fewestWeapons}
                content={answer.shown.choice.season.content}
                armor={answer.shown.armor}
                names={names}
              />
            )}
            {sets.items.map((composition, at) => (
              <CompositionCard
                // biome-ignore lint/suspicious/noArrayIndexKey: a place on one answer is its key
                key={`${answer.key}-${at}`}
                place={(sets.page - 1) * 20 + at + 1}
                composition={composition}
                base={usage.clears}
                names={names}
                foot={footOf(answer.shown, names, null)}
              />
            ))}
          </ol>
          {sets.totalPages > 1 && (
            <Pager
              page={sets.page}
              totalPages={sets.totalPages}
              addressOf={addressOf}
              state={kept}
            />
          )}
          {/* Says which page came after a pager move; always here, so a screen reader hears it. */}
          <p className="visually-hidden" aria-live="polite">
            {paged && sets.totalPages > 1
              ? `${sets.totalPages}페이지 가운데 ${sets.page}페이지입니다.`
              : ''}
          </p>
        </>
      ) : (
        <StudentUsage
          students={usage.students}
          base={usage.clears}
          names={names}
          seasons={base.seasons}
          bosses={base.bosses}
        />
      )}
    </div>
  );
}

/**
 * 순위별 (88.17 "순위별 tab"): the records from 1위 to the platinum rank, 50 a page, the first open;
 * 「순위로 가기」 opens the page with that rank.
 */
function RankPanel({
  state,
  resolved,
  go,
  addressOf,
  paged,
  focusHeading,
  names,
  footFor,
}: PanelProps & {
  names: ResultNames;
  footFor: (at: { rank: number; score: number }) => (parties: HandedParty[]) => ReactNode;
}) {
  const navigate = useStatsNavigate();
  const kept = keepOrigin(useLocation().state);
  const { choice, armor } = resolved;
  const seasonId = choice.season.id;
  const key = `${seasonId} ${armor} ${state.page}`;
  const list = `${seasonId} ${armor}`;
  const [answer, setAnswer] = useState<{
    key: string;
    list: string;
    value: RankingClears | 'failed';
  } | null>(null);
  const [loads, setLoads] = useState(0);
  const fieldId = useId();
  const [rankText, setRankText] = useState('');
  const [jumping, setJumping] = useState(false);
  const jumpLoad = useRef<AbortController | null>(null);
  const goLook = useGameButton('sub', { small: true });

  // Another tab, season, type or page (or leaving) drops a jump still on its way.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the list the jump was for
  useEffect(
    () => () => {
      jumpLoad.current?.abort();
      setJumping(false);
    },
    [key],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the query; loads asks again
  useEffect(() => {
    const controller = new AbortController();
    fetchRankingClears(
      seasonId,
      { armorType: armor ?? undefined, page: state.page },
      controller.signal,
    )
      .then((value) => setAnswer({ key, list, value }))
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ key, list, value: 'failed' });
      });
    return () => controller.abort();
  }, [key, loads]);

  const fresh = answer?.key === key && answer.value !== 'failed' ? answer.value : null;
  // Another page of the same list keeps the last one, busy (rules 12); another season or type
  // waits with 불러오는 중, as its rows read by the type.
  const current = answer && answer.list === list && answer.value !== 'failed' ? answer.value : null;
  const last = fresh ? Math.max(fresh.totalPages, 1) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the address follows the answer
  useEffect(() => {
    if (last !== null && state.page > last) navigate(addressOf(last), { replace: true });
  }, [last, state.page]);

  const jump = (event: FormEvent) => {
    event.preventDefault();
    const rank = Number(rankText);
    if (jumping || !Number.isInteger(rank) || rank < 1) return;
    const controller = new AbortController();
    jumpLoad.current = controller;
    setJumping(true);
    // Past the platinum rank the list has no more: its last page.
    const asked = Math.min(rank, choice.ranking.platinumRank);
    fetchRankingClears(seasonId, { armorType: armor ?? undefined, rank: asked }, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) go({ page: found.page });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ key, list, value: 'failed' });
      })
      .finally(() => {
        if (!controller.signal.aborted) setJumping(false);
      });
  };

  const platinum = number(choice.ranking.platinumRank);
  const note = armor
    ? `${ARMOR_TYPE_LABELS[armor]} · 1위부터 ${platinum}위까지, 한 쪽에 50개. 순위는 총점 순위라 ${ARMOR_TYPE_LABELS[armor]} 점수가 순서대로 줄지 않을 수 있습니다.`
    : `1위부터 ${platinum}위까지, 한 쪽에 50개.`;
  const busy = answer?.key !== key;
  if (answer?.value === 'failed' && !busy) {
    return (
      <Failed
        reload={() => {
          setAnswer(null);
          setLoads((count) => count + 1);
          focusHeading();
        }}
      />
    );
  }
  // No clear pages: a season before the re-read (spec 8), or one whose teams were left out.
  if (fresh && fresh.totalCount === 0) {
    return teamsLeftOut(choice.ranking) ? (
      <NoTeams />
    ) : (
      <div className="list-empty">
        <p className="list-empty-title">자료 준비 중</p>
        <p className="list-empty-hint">다음 자료 갱신 뒤에 보입니다.</p>
      </div>
    );
  }
  return (
    <div className="rank-results" aria-busy={busy || undefined}>
      <div className="stats-rank-bar">
        <p className="filter-note">{note}</p>
        <form className="stats-rank-jump" onSubmit={jump}>
          <label htmlFor={fieldId} className="filter-label">
            순위로 가기
          </label>
          <IgField
            id={fieldId}
            className="stats-rank-field"
            inputMode="numeric"
            pattern="[0-9]*"
            value={rankText}
            onChange={(event) => setRankText(event.target.value.replace(/[^0-9]/g, ''))}
          />
          <button type="submit" {...goLook} aria-disabled={jumping || undefined}>
            이동
          </button>
        </form>
      </div>
      {!current || current.items.length === 0 ? (
        <p className="rank-loading is-results">불러오는 중</p>
      ) : (
        <>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ol className="rank-items" role="list">
            {current.items.map((clear, at) => (
              <ClearCard
                key={`${answer?.key}-${clear.rank}`}
                clear={clear}
                armor={armor}
                names={names}
                opened={at === 0}
                foot={footFor({ rank: clear.rank, score: clear.score })}
              />
            ))}
          </ol>
          {current.totalPages > 1 && (
            <Pager
              page={current.page}
              totalPages={current.totalPages}
              addressOf={addressOf}
              state={kept}
            />
          )}
          <p className="visually-hidden" aria-live="polite">
            {paged && current.totalPages > 1
              ? `${current.totalPages}페이지 가운데 ${current.page}페이지입니다.`
              : ''}
          </p>
        </>
      )}
    </div>
  );
}
