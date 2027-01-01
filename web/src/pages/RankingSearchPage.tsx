import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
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

type Base = {
  rankings: RankingSeason[];
  seasons: Season[];
  bosses: Boss[];
  students: Student[];
  names: TacticNames;
  role: Map<number, Student['role']>;
};

type Loaded<T> = { key: string } & ({ status: 'loaded'; data: T } | { status: 'failed' });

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
  const go = (next: Partial<SearchState>) =>
    navigate(searchAddress({ ...state, page: 1, ...next }));

  return (
    <div className="list-page rank-page">
      <title>통계 검색 · 몰루 아카이브</title>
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
          onChange={(boss) => go({ boss, season: null, armor: null, difficulty: null })}
          empty="보스 선택"
        />
        {choice && (
          <Dropdown
            label="시즌"
            value={choice.season.id}
            options={resolved.choices.map((each) => ({ value: each.season.id, label: each.label }))}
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
    note: `모두 들어 있는 클리어(조력자 포함)만 셉니다. 최대 ${PICK_LIMIT}명`,
  },
  exclude: {
    label: '제외 학생',
    title: '제외 학생 선택',
    note: `한 명이라도 들어간 클리어(조력자 포함)를 뺍니다. 최대 ${PICK_LIMIT}명`,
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
  const off = (id: number) => {
    if (picks.includes(id)) return undefined;
    if (state[other].includes(id)) return `${ROWS[other].label}에 있습니다.`;
    if (picks.length >= PICK_LIMIT) return `${PICK_LIMIT}명까지 고를 수 있습니다.`;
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
          lead={`누를 때마다 넣고 뺍니다. 최대 ${PICK_LIMIT}명, 지금 ${picks.length}명`}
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
}: {
  state: SearchState;
  resolved: Resolved & { choice: SeasonChoice };
  base: Base;
  go: (next: Partial<SearchState>) => void;
}) {
  const { choice, armor, group } = resolved;
  const seasonId = choice.season.id;
  const query: Omit<RankingQuery, 'page'> = {
    armorType: armor ?? undefined,
    difficulty: group?.difficulty ?? undefined,
    include: state.include,
    exclude: state.exclude,
  };
  const key = `${seasonId} ${JSON.stringify(query)}`;
  const pageKey = `${key} ${state.page}`;
  const filtered = state.include.length + state.exclude.length > 0;
  const [usage, setUsage] = useState<Loaded<RankingStudents> | null>(null);
  const [sets, setSets] = useState<Loaded<RankingCompositions> | null>(null);
  const [loads, setLoads] = useState(0);
  const compositions = state.view === 'compositions';

  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the query; loads asks again
  useEffect(() => {
    const controller = new AbortController();
    fetchRankingStudents(seasonId, query, controller.signal)
      .then((data) => setUsage({ key, status: 'loaded', data }))
      .catch(() => {
        if (!controller.signal.aborted) setUsage({ key, status: 'failed' });
      });
    return () => controller.abort();
  }, [key, loads]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the query; loads asks again
  useEffect(() => {
    if (!compositions) return;
    const controller = new AbortController();
    fetchRankingCompositions(seasonId, { ...query, page: state.page }, controller.signal)
      .then((data) => setSets({ key: pageKey, status: 'loaded', data }))
      .catch(() => {
        if (!controller.signal.aborted) setSets({ key: pageKey, status: 'failed' });
      });
    return () => controller.abort();
  }, [pageKey, compositions, loads]);

  const names: ResultNames = {
    student: (id) => base.names.student(id),
    role: (id) => base.role.get(id) ?? 'striker',
  };
  const reload = () => {
    setUsage(null);
    setSets(null);
    setLoads((count) => count + 1);
  };
  // A refetch keeps the old results, busy, until the new ones come (88.14 "States").
  const busy = usage?.key !== key || (compositions && sets?.key !== pageKey);
  const failed = usage?.status === 'failed' || (compositions && sets?.status === 'failed');
  const counted = usage?.status === 'loaded' ? usage.data : null;
  const line = group ? baseLine(choice.ranking, group, armor, filtered) : null;

  if (failed && !busy) return <Failed reload={reload} />;
  if (counted === null) return <p className="rank-loading">불러오는 중</p>;

  const empty = counted.clears === 0;
  return (
    <div className="rank-results" aria-busy={busy || undefined}>
      <div className="list-bar">
        <p className="list-count" role="status">
          클리어 {counted.clears.toLocaleString('ko-KR')}개
        </p>
        <Segments
          label="보기"
          value={state.view}
          options={VIEWS}
          onChange={(view) => go({ view, page: 1 })}
        />
      </div>
      {line && (
        <p className="filter-note rank-base">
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
          {filtered && (
            <>
              <p className="list-empty-hint">포함 학생을 줄이거나 제외 학생을 빼 보세요.</p>
              <p>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => go({ include: [], exclude: [] })}
                >
                  조건 초기화
                </button>
              </p>
            </>
          )}
        </div>
      ) : compositions ? (
        sets?.status === 'loaded' ? (
          <>
            {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
            <ol className="rank-items" role="list">
              {!filtered && state.page === 1 && counted.fewestWeapons && (
                <FewestCard
                  fewest={counted.fewestWeapons}
                  content={choice.season.content}
                  armor={armor}
                  names={names}
                />
              )}
              {sets.data.items.map((composition, at) => (
                <CompositionCard
                  // biome-ignore lint/suspicious/noArrayIndexKey: a place on one answer is its key
                  key={`${sets.key}-${at}`}
                  place={(sets.data.page - 1) * 20 + at + 1}
                  composition={composition}
                  base={counted.clears}
                  names={names}
                />
              ))}
            </ol>
            {sets.data.totalPages > 1 && (
              <Pager
                page={state.page}
                totalPages={sets.data.totalPages}
                addressOf={(page) => searchAddress({ ...state, page })}
              />
            )}
          </>
        ) : (
          <p className="rank-loading">불러오는 중</p>
        )
      ) : (
        <StudentUsage
          students={counted.students}
          base={counted.clears}
          names={names}
          seasons={base.seasons}
          bosses={base.bosses}
        />
      )}
    </div>
  );
}
