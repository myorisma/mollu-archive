import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import {
  type ArmorType,
  type Boss,
  type Difficulty,
  fetchBosses,
  fetchRankingCompositions,
  fetchRankingSeasons,
  fetchRankingStudents,
  fetchSeasons,
  fetchStudents,
  type RankingCompositions,
  type RankingQuery,
  type RankingSeason,
  type RankingStudents,
  type Season,
  type Student,
} from '../api';
import { BossPicker } from '../components/BossPicker';
import { Dropdown } from '../components/Dropdown';
import { StudentPicker } from '../components/editor/StudentPicker';
import { useGameButton } from '../components/GameButton';
import { BossArmorIcon } from '../components/GameIcons';
import { Segments } from '../components/list/FilterPanel';
import { Pager } from '../components/Pager';
import { ResetButton } from '../components/ResetButton';
import { DifficultyWord } from '../components/raids/BossStats';
import {
  CompositionCard,
  FewestCard,
  type ResultNames,
} from '../components/ranking/RankingResults';
import { Failed, StudentUsage } from '../components/ranking/StudentUsage';
import { StudentChip } from '../components/StudentChip';
import { Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { ARMOR_TYPE_LABELS, DIFFICULTY_GAME_WORDS, TYPE_COLORS } from '../labels';
import {
  baseLine,
  difficultyChoices,
  hasTeams,
  PICK_LIMIT,
  type RankingGroup,
  readSearch,
  type SearchState,
  type SearchView,
  type SeasonChoice,
  searchAddress,
  seasonChoices,
} from '../rankingSearch';
import { TacticNames } from '../tactic/names';
import { useArrivalFocus } from '../useArrivalFocus';

const SITE = '몰루 아카이브';

type Base = {
  rankings: RankingSeason[];
  seasons: Season[];
  bosses: Boss[];
  students: Student[];
  names: TacticNames;
  role: Map<number, Student['role']>;
};

/**
 * One answer with the query it belongs to: usage and, in the 편성 view, one page of compositions.
 * The screen draws one whole answer and swaps only when every part of the next one is in.
 */
type Answer = { key: string } & (
  | {
      status: 'loaded';
      usage: RankingStudents;
      sets: RankingCompositions | null;
      shown: Shown;
    }
  | { status: 'failed'; filtered: boolean }
);

/** What an answer was asked with, for its base line, armour type and pager. */
type Shown = {
  state: SearchState;
  choice: SeasonChoice;
  armor: ArmorType | null;
  group: RankingGroup | null;
  filtered: boolean;
};

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

const VIEWS: { value: SearchView; label: string }[] = [
  { value: 'compositions', label: '편성' },
  { value: 'students', label: '학생 사용률' },
];

/** What the address resolves to against the data: each control's start where it names none. */
type Resolved = {
  bosses: Boss[];
  bossKey: string | null;
  choices: SeasonChoice[];
  choice: SeasonChoice | null;
  armors: ArmorType[];
  armor: ArmorType | null;
  difficulties: Difficulty[];
  group: RankingGroup | null;
};

function resolve(state: SearchState, base: Base): Resolved {
  const raidBosses = new Set(base.seasons.map((season) => season.bossKey));
  const bosses = base.bosses.filter((boss) => raidBosses.has(boss.key));
  const seasonOf = new Map(base.seasons.map((season) => [season.id, season]));
  const newest = base.rankings.find((ranking) => hasTeams(ranking));
  const asked = bosses.find((boss) => boss.key === state.boss)?.key;
  const bossKey =
    asked ?? (newest && seasonOf.get(newest.seasonId)?.bossKey) ?? bosses[0]?.key ?? null;
  const choices = bossKey ? seasonChoices(base.rankings, base.seasons, bossKey) : [];
  const choice = choices.find((each) => each.season.id === state.season) ?? choices[0] ?? null;
  const armors =
    choice?.season.content === 'grand_assault'
      ? choice.season.armorTypes.map((each) => each.armorType)
      : [];
  const armor = (state.armor && armors.includes(state.armor) ? state.armor : armors[0]) ?? null;
  const picked = choice ? difficultyChoices(choice.ranking, armor) : null;
  const group =
    picked?.groups.find((each) => each.difficulty && each.difficulty === state.difficulty) ??
    picked?.start ??
    null;
  return {
    bosses,
    bossKey,
    choices,
    choice,
    armors,
    armor,
    difficulties: picked?.options ?? [],
    group,
  };
}

/**
 * `/stats`, 통계 검색 (spec 11.2 "Plana Stats"; direction.md 88.14; beta): pick a boss, a season and
 * a difficulty, students to include and to leave out, and see the compositions that cleared in
 * Japan or the students they used. Everything is in the address, so back and reload keep it.
 */
export function RankingSearchPage() {
  const location = useLocation();
  const navigate = useNavigate();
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
  const go = (next: Partial<SearchState>) => {
    fromPanel.current = true;
    navigate(searchAddress(shownState({ page: 1, ...next })));
  };
  const focusHeading = () => heading.current?.focus();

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

  return (
    <div className="list-page rank-page">
      <title>
        {state.page === 1 ? `통계 검색 · ${SITE}` : `통계 검색 ${state.page}페이지 · ${SITE}`}
      </title>
      <div className="raid-title">
        <h1 ref={heading} tabIndex={-1}>
          통계 검색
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
            <Results
              state={state}
              resolved={resolved as Resolved & { choice: SeasonChoice }}
              base={ready}
              go={go}
              addressOf={(page) => searchAddress(shownState({ page }))}
              paged={paged}
              focusHeading={focusHeading}
            />
          )}
        </>
      )}
    </div>
  );
}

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
          <span className="segment-field">
            <span id={armorLabelId} className="filter-label">
              방어 타입
            </span>
            {/* One is always pressed: nothing is counted over all three (88.14). */}
            <TogglePlate
              radio={armorLabelId}
              role="radiogroup"
              aria-labelledby={armorLabelId}
              parts={resolved.armors.map((value) => ({
                value,
                label: ARMOR_TYPE_LABELS[value],
                icon: <BossArmorIcon armorType={value} size={20} />,
                type: TYPE_COLORS[value],
              }))}
              isOn={(value) => value === resolved.armor}
              onPress={(armor) => {
                if (armor !== resolved.armor) go({ armor, difficulty: null });
              }}
            />
          </span>
        )}
        {resolved.difficulties.length > 0 && (
          <Dropdown
            label="난이도"
            value={resolved.group?.difficulty ?? null}
            options={resolved.difficulties.map((value) => ({
              value,
              label: DIFFICULTY_GAME_WORDS[value],
              drawn: <DifficultyWord difficulty={value} control />,
            }))}
            onChange={(difficulty) => go({ difficulty })}
          />
        )}
      </div>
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

function Results({
  state,
  resolved,
  base,
  go,
  addressOf,
  paged,
  focusHeading,
}: {
  state: SearchState;
  resolved: Resolved & { choice: SeasonChoice };
  base: Base;
  go: (next: Partial<SearchState>) => void;
  addressOf: (page: number) => string;
  paged: boolean;
  focusHeading: () => void;
}) {
  const navigate = useNavigate();
  const { choice, armor, group } = resolved;
  const seasonId = choice.season.id;
  const query: Omit<RankingQuery, 'page'> = {
    armorType: armor ?? undefined,
    difficulty: group?.difficulty ?? undefined,
    include: state.include,
    exclude: state.exclude,
  };
  const filtered = state.include.length + state.exclude.length > 0;
  const compositions = state.view === 'compositions';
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
    const shown: Shown = { state, choice, armor, group, filtered };
    Promise.all([
      kept ?? fetchRankingStudents(seasonId, query, signal),
      compositions
        ? fetchRankingCompositions(seasonId, { ...query, page: state.page }, signal)
        : null,
    ])
      .then(([usage, sets]) => {
        usageKept.current = { key: usageKey, data: usage };
        setAnswer({ key, status: 'loaded', usage, sets, shown });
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

  const names: ResultNames = {
    student: (id) => base.names.student(id),
    role: (id) => base.role.get(id) ?? 'striker',
  };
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

  const { usage, sets, shown } = answer;
  const line = shown.group
    ? baseLine(shown.choice.ranking, shown.group, shown.armor, shown.filtered)
    : null;
  const empty = usage.clears === 0;
  return (
    <div className="rank-results" aria-busy={busy || undefined}>
      <div className="list-bar">
        <p className="list-count" role="status">
          클리어 {usage.clears.toLocaleString('ko-KR')}개
        </p>
        <Segments
          label="보기"
          value={state.view}
          options={VIEWS}
          onChange={(view) => go({ view, page: 1 })}
        />
      </div>
      {line && (
        <p className="filter-note rank-search-base">
          일본 서버, {line.armor && `${line.armor} `}
          {line.difficulty && (
            <>
              <DifficultyWord difficulty={line.difficulty} />{' '}
            </>
          )}
          {line.rest}
        </p>
      )}
      {empty ? (
        <div className="list-empty">
          <p className="list-empty-title">조건에 맞는 클리어가 없어요</p>
          {shown.filtered && (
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
            {!shown.filtered && sets.page === 1 && usage.fewestWeapons && (
              <FewestCard
                // A new answer closes it, as the composition cards.
                key={`${answer.key}-fewest`}
                fewest={usage.fewestWeapons}
                content={shown.choice.season.content}
                armor={shown.armor}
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
              />
            ))}
          </ol>
          {sets.totalPages > 1 && (
            <Pager page={sets.page} totalPages={sets.totalPages} addressOf={addressOf} />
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
