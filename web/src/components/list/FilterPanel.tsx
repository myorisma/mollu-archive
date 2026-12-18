import { type CSSProperties, type ReactNode, useId, useRef, useState } from 'react';
import type { ArmorType, Boss, Student } from '../../api';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, DIFFICULTY_LABELS, TERRAIN_LABELS } from '../../labels';
import {
  type ConditionNames,
  clearConditions,
  conditionChips,
  conditionCount,
  detailCount,
  EXCLUDE_LIMIT,
  GRADE_MATCH_LABELS,
  type GradeMatch,
  hasConditions,
  INCLUDE_LIMIT,
  isPicked,
  type ListFilter,
  PARTY_COUNTS,
  type PickKind,
  pickOff,
  togglePick,
  withGrade,
  withoutPick,
  withParties,
} from '../../tactic/listFilter';
import type { TacticNames } from '../../tactic/names';
import { VISIBILITIES } from '../../tactic/visibility';
import { BossPicker } from '../BossPicker';
import { Dropdown } from '../Dropdown';
import { StarGroup } from '../editor/StarPicker';
import { StudentPicker } from '../editor/StudentPicker';
import { BossArmorIcon, TerrainIcon } from '../GameIcons';
import { HeartIcon } from '../icons';
import { StudentChip } from '../StudentChip';

/** What the panel picks from: the base data, the students sorted by name. */
export type FilterData = {
  bosses: readonly Boss[];
  students: readonly Student[];
  names: TacticNames;
};

/**
 * How a change goes to the address: at once, every control alike (direction.md 40.5). [keyRun]: the
 * group whose choice an arrow, Home or End moved (a radio row, a star group). A run of those in one
 * group is one history entry: the first pushes, the next ones replace it. A press, Space, Enter or
 * another control ends the run.
 */
export type FilterChange = (next: ListFilter, keyRun?: string) => void;

/** The names of a phone's condition chips. */
export function conditionNames(data: FilterData): ConditionNames {
  return {
    boss: (key) => data.bosses.find((each) => each.key === key)?.name ?? key,
    student: (id) => data.names.student(id).name,
  };
}

/** "× 조건 모두 지우기": off while nothing is picked (direction.md 5.9). */
export function ClearButton({ filter, change }: { filter: ListFilter; change: FilterChange }) {
  const on = hasConditions(filter);
  return (
    <button
      type="button"
      className="tool-button danger"
      aria-disabled={on ? undefined : true}
      onClick={() => {
        if (on) change(clearConditions(filter));
      }}
    >
      <span aria-hidden="true">×</span>
      조건 초기화
    </button>
  );
}

/**
 * Whether the detailed rows are open (direction.md 5.9 "Detail fold"). The page keeps it, so it
 * lives on when the panel changes between the wide and the phone form, and the page opens it when
 * an address from outside the panel has a detailed condition.
 */
export type DetailFold = { open: boolean; setOpen: (open: boolean) => void };

/**
 * The list's panel of conditions (direction.md 5.9 "필터 판"): the boss conditions, then under a
 * dotted line, folded behind "상세 조건", the students to include, to leave out and to borrow, the
 * grade rule and the party count. [filter] is what the panel shows, ahead of the address until
 * the move to it is drawn.
 */
export function FilterPanel({
  filter,
  data,
  change,
  detail,
  liked = false,
  visibility = false,
  loading = false,
  failed = false,
  headingId,
}: {
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  detail: DetailFold;
  /** The list's "좋아요한 택틱", a member's (direction.md 5.9 "좋아요한 택틱 filter"). */
  liked?: boolean;
  /** My tactics' 공개 범위 (direction.md 41). */
  visibility?: boolean;
  /** While the students and bosses load: the panel is drawn, its pickers off (5.9 "While waiting"). */
  loading?: boolean;
  /** They failed to load: the pickers stay off, and nothing says they are still coming. */
  failed?: boolean;
  /** The folded form draws the heading before its fold and names it here (direction.md 49.1). */
  headingId?: string;
}) {
  const ownHeadingId = useId();
  const detailId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const count = detailCount(filter);
  return (
    <section className="filter surface" aria-labelledby={headingId ?? ownHeadingId}>
      {!headingId && (
        <h2 id={ownHeadingId} className="visually-hidden">
          택틱 조건
        </h2>
      )}
      <BossConditions
        filter={filter}
        data={data}
        change={change}
        liked={liked}
        visibility={visibility}
        loading={loading}
        failed={failed}
      />
      {/* The toggle at the start of the dotted line: a button, not <details>, so the page can
          open it (direction.md 5.9 "Detail fold"). */}
      <div className="filter-detail-bar">
        <button
          ref={toggleRef}
          type="button"
          className="tool-button filter-detail-toggle"
          aria-expanded={detail.open}
          aria-controls={detailId}
          onClick={() => detail.setOpen(!detail.open)}
        >
          <span className="filter-detail-chevron" aria-hidden="true" />
          상세 조건
          {count > 0 && <span className="filter-detail-count"> · {count}개 선택</span>}
        </button>
        <hr className="filter-sep" />
        {hasConditions(filter) && (
          // Quiet reset at the row's end (direction.md 49.2). It leaves with the press, so the
          // focus goes to the toggle.
          <button
            type="button"
            className="filter-reset"
            aria-label="조건 초기화"
            onClick={() => {
              change(clearConditions(filter));
              toggleRef.current?.focus();
            }}
          >
            <span className="filter-reset-icon" aria-hidden="true" />
            초기화
          </button>
        )}
      </div>
      <div id={detailId} className="filter-detail" hidden={!detail.open}>
        <StudentRow kind="include" filter={filter} data={data} change={change} loading={loading} />
        <StudentRow kind="exclude" filter={filter} data={data} change={change} loading={loading} />
        <StudentRow kind="assist" filter={filter} data={data} change={change} loading={loading} />
        <GradeMatchRow filter={filter} change={change} />
        <PartiesRow filter={filter} change={change} />
      </div>
    </section>
  );
}

const entries = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/** The armor types a boss has (spec 5): the filter offers these four as types. */
const BOSS_ARMOR_TYPES: readonly ArmorType[] = ['light', 'heavy', 'special', 'elastic'];

/** A segmented choice (direction.md 5.8, 5.9): radio buttons drawn as one row of boxes. */
export function Segments<T extends string>({
  label,
  labelHidden = false,
  value,
  options,
  onChange,
  describedBy,
}: {
  label: string;
  labelHidden?: boolean;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  /** [move]: an arrow key moved the choice, not a press. */
  onChange: (value: T, move: boolean) => void;
  describedBy?: string;
}) {
  const name = useId();
  // A browser moves a radio row's choice on an arrow key: the key comes first, then the change.
  const keyMove = useRef(false);
  const labelId = `${name}-label`;
  return (
    <span className="segment-field">
      <span id={labelId} className={labelHidden ? 'visually-hidden' : 'filter-label'}>
        {label}
      </span>
      <span
        className={wordsOnly(options) ? 'segments is-words' : 'segments'}
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        onKeyDown={(event) => {
          keyMove.current = MOVE_KEYS.has(event.key);
        }}
        onKeyUp={() => {
          keyMove.current = false;
        }}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className={option.value === value ? 'segment is-on' : 'segment'}
          >
            <input
              type="radio"
              className="choice-input"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value, keyMove.current)}
            />
            {option.icon}
            {option.label}
          </label>
        ))}
      </span>
    </span>
  );
}

/** A row with no pictures takes the field look; the picture rows keep theirs (direction.md 51.2). */
function wordsOnly(options: readonly { icon?: ReactNode }[]): boolean {
  return options.every((option) => option.icon === undefined);
}

const MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

type ToggleOption<T> = { value: T; label: string; icon?: ReactNode };

/** One pressed at most (40.6): pressing another moves the press, the pressed one lets it go. */
function Toggles<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly ToggleOption<T>[];
  onChange: (value: T | null) => void;
}) {
  return (
    <ToggleGroup
      label={label}
      options={options}
      isOn={(each) => each === value}
      onPress={(each) => onChange(each === value ? null : each)}
    />
  );
}

/** Each toggles on its own (40.6, 타입): [onChange] gets the pressed ones in the toggles' order. */
function SeveralToggles<T extends string>({
  label,
  values,
  options,
  onChange,
}: {
  label: string;
  values: readonly T[];
  options: readonly ToggleOption<T>[];
  onChange: (values: T[]) => void;
}) {
  return (
    <ToggleGroup
      label={label}
      several
      options={options}
      isOn={(each) => values.includes(each)}
      onPress={(pressed) =>
        onChange(
          options
            .map((option) => option.value)
            .filter((each) => (each === pressed) !== values.includes(each)),
        )
      }
    />
  );
}

/**
 * A segmented filter with no "전체" (direction.md 40.6): toggle buttons in a group described
 * "고르지 않으면 모두", one pressed at most or, for 타입, several. Pressing a pressed one lets it go;
 * none pressed is every value.
 */
function ToggleGroup<T extends string>({
  label,
  several = false,
  options,
  isOn,
  onPress,
}: {
  label: string;
  several?: boolean;
  options: readonly ToggleOption<T>[];
  isOn: (value: T) => boolean;
  onPress: (value: T) => void;
}) {
  const id = useId();
  return (
    <span className="segment-field">
      <span id={`${id}-label`} className="filter-label">
        {label}
        {/* For the eye; the description below says it to a screen reader. */}
        {several && (
          <span className="filter-label-note" aria-hidden="true">
            여러 개
          </span>
        )}
      </span>
      <span id={`${id}-hint`} className="visually-hidden">
        {several ? '여러 개 고를 수 있고, 고르지 않으면 모두' : '고르지 않으면 모두'}
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: the segmented row; a fieldset's legend is no flex item */}
      <span
        className={
          wordsOnly(options) ? 'segments toggle-segments is-words' : 'segments toggle-segments'
        }
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        // Under 40rem one row of equal columns (40.6).
        style={{ '--columns': options.length } as CSSProperties}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={isOn(option.value) ? 'segment is-on' : 'segment'}
            aria-pressed={isOn(option.value)}
            onClick={() => onPress(option.value)}
          >
            {option.icon}
            {option.label}
          </button>
        ))}
      </span>
    </span>
  );
}

function BossConditions({
  filter,
  data,
  change,
  liked,
  visibility,
  loading,
  failed,
}: {
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  liked: boolean;
  visibility: boolean;
  loading: boolean;
  failed: boolean;
}) {
  const set = (part: Partial<ListFilter>) => change({ ...filter, ...part });
  return (
    <div className="filter-row">
      <BossPicker
        className="mini-field filter-boss"
        label="보스"
        bosses={data.bosses}
        value={filter.boss}
        onChange={(boss) => set({ boss })}
        // While the bosses load the box says so (51.4), not "전체"; a failed load falls back to it.
        empty={loading && !failed ? '불러오는 중' : '전체'}
        emptyOption
        disabled={loading}
      />
      <Toggles
        label="콘텐츠"
        value={filter.content}
        options={entries(CONTENT_LABELS)}
        onChange={(content) => set({ content })}
      />
      <Dropdown
        label="난이도"
        value={filter.difficulty}
        empty="전체"
        options={entries(DIFFICULTY_LABELS)}
        onChange={(difficulty) => set({ difficulty })}
      />
      <Toggles
        label="지형"
        value={filter.terrain}
        options={entries(TERRAIN_LABELS).map((option) => ({
          ...option,
          icon: <TerrainIcon terrain={option.value} size={20} />,
        }))}
        onChange={(terrain) => set({ terrain })}
      />
      <SeveralToggles
        label="방어 타입"
        values={filter.armorTypes}
        options={BOSS_ARMOR_TYPES.map((value) => ({
          value,
          label: ARMOR_TYPE_LABELS[value],
          icon: <BossArmorIcon armorType={value} size={20} />,
        }))}
        onChange={(armorTypes) => set({ armorTypes })}
      />
      {visibility && (
        <Toggles
          label="공개 범위"
          value={filter.visibility}
          options={VISIBILITIES.map((each) => ({ value: each.value, label: each.name }))}
          onChange={(value) => set({ visibility: value })}
        />
      )}
      {liked && (
        // One cell of the segmented look that turns on and off (aria-pressed, AI proposal). It
        // applies at once as the segmented choices do (39.1).
        <span className="segment-field">
          <span className="filter-label">좋아요</span>
          <span className="segments is-words">
            <button
              type="button"
              className={filter.liked ? 'segment liked-toggle is-on' : 'segment liked-toggle'}
              aria-pressed={filter.liked}
              onClick={() => set({ liked: !filter.liked })}
            >
              <HeartIcon on={filter.liked} />
              좋아요한 택틱
            </button>
          </span>
        </span>
      )}
    </div>
  );
}

const ROWS: Record<
  PickKind,
  { label: string; add: string; title: string; note: string; limit: number | null }
> = {
  include: {
    label: '포함 학생',
    add: '학생 선택',
    title: '포함 학생 선택',
    note: `모두 들어 있는 택틱입니다. 조력자로만 쓴 택틱은 세지 않습니다. 최대 ${INCLUDE_LIMIT}명`,
    limit: INCLUDE_LIMIT,
  },
  exclude: {
    label: '제외 학생',
    add: '학생 선택',
    title: '제외 학생 선택',
    note: `한 명이라도 들어간 택틱(조력자 포함)을 뺍니다. 최대 ${EXCLUDE_LIMIT}명`,
    limit: EXCLUDE_LIMIT,
  },
  assist: {
    label: '조력자',
    add: '조력자 선택',
    title: '조력자 선택',
    note: '이 학생을 조력자로 쓴 택틱입니다.',
    limit: null,
  },
};

/**
 * One row of students (direction.md 5.9): the picked ones as pills, with the star group (40.7) for
 * those to include or borrow and "×" to take one out, then "+ 학생 고르기", which opens the picker. A pill
 * taken out gives the focus to that button; the picker gives it back when it closes.
 */
function StudentRow({
  kind,
  filter,
  data,
  change,
  loading,
}: {
  kind: PickKind;
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  loading: boolean;
}) {
  const row = ROWS[kind];
  const labelId = useId();
  const noteId = useId();
  const gradeHintId = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const picks =
    kind === 'include'
      ? filter.include
      : kind === 'exclude'
        ? filter.exclude.map((id) => ({ id, grade: null }))
        : filter.assist
          ? [filter.assist]
          : [];
  const count = picks.length;
  const lead =
    row.limit === null
      ? '한 명만 고릅니다. 다시 누르면 뺍니다.'
      : `누를 때마다 넣고 뺍니다. 최대 ${row.limit}명, 지금 ${count}명`;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid row; a fieldset's legend is no grid item
    <div className="filter-section" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="filter-label">
        {row.label}
      </span>
      <div>
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ul className="filter-picks" role="list">
          {picks.map((pick) => {
            const student = data.names.student(pick.id);
            return (
              <li key={pick.id} className="picked">
                <StudentChip student={student} tacticRole={student.role} />
                {kind !== 'exclude' && (
                  <StarGroup
                    label={`${student.label} 등급`}
                    value={starValue(pick.grade)}
                    shut={false}
                    invalid={false}
                    describedBy={gradeHintId}
                    focusKey={`grade-${kind}-${pick.id}`}
                    onPick={(value, move) =>
                      change(
                        withGrade(filter, kind, pick.id, gradeOf(value)),
                        move ? `grade-${kind}-${pick.id}` : undefined,
                      )
                    }
                  />
                )}
                <button
                  type="button"
                  className="picked-remove"
                  aria-label={`${student.label} 빼기`}
                  onClick={() => {
                    change(withoutPick(filter, kind, pick.id));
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
              className="tool-button"
              aria-haspopup="dialog"
              aria-label={row.title}
              aria-describedby={noteId}
              aria-disabled={loading || undefined}
              onClick={() => {
                if (!loading) setPicking(true);
              }}
            >
              <span aria-hidden="true">+</span>
              {row.add}
            </button>
          </li>
        </ul>
        <p id={noteId} className="filter-note">
          {row.note}
        </p>
        <span id={gradeHintId} className="visually-hidden">
          별을 고르지 않으면 등급 조건 없음
        </span>
      </div>
      {picking && (
        <StudentPicker
          title={row.title}
          lead={lead}
          choices={data.students.map((student) => ({
            student,
            pressed: isPicked(filter, kind, student.id),
            off: pickOff(filter, kind, student.id),
          }))}
          toNamed={(student) => data.names.student(student.id)}
          onPick={(student) => change(togglePick(filter, kind, student.id))}
          onClose={() => setPicking(false)}
          done="선택 완료"
          many={kind !== 'assist'}
          pickedWord={kind === 'assist' ? '조력자' : undefined}
          returnFocus={addRef}
        />
      )}
    </div>
  );
}

function GradeMatchRow({ filter, change }: { filter: ListFilter; change: FilterChange }) {
  const noteId = useId();
  return (
    <div className="filter-section">
      <span className="filter-label" aria-hidden="true">
        등급 기준
      </span>
      <div>
        <Segments<GradeMatch>
          label="등급 기준"
          labelHidden
          value={filter.gradeMatch}
          options={entries(GRADE_MATCH_LABELS)}
          onChange={(gradeMatch, move) =>
            change({ ...filter, gradeMatch }, move ? 'gradeMatch' : undefined)
          }
          describedBy={noteId}
        />
        <p id={noteId} className="filter-note">
          등급을 고른 학생 모두에 적용합니다. 성급을 입력하지 않은 택틱은 빠집니다.
        </p>
      </div>
    </div>
  );
}

/** A grade (1–5 the stars, 6–9 전무 1–4) as the star group's value, and back (direction.md 40.7). */
const starValue = (grade: number | null) =>
  grade === null ? '' : grade <= 5 ? String(grade) : `w${grade - 5}`;
const gradeOf = (value: string) =>
  value === '' ? null : value.startsWith('w') ? 5 + Number(value.slice(1)) : Number(value);

function PartiesRow({ filter, change }: { filter: ListFilter; change: FilterChange }) {
  const labelId = useId();
  const bound = (which: 'min' | 'max', value: number | null) => (
    <Dropdown
      label={which === 'min' ? '파티 수 최소' : '파티 수 최대'}
      labelHidden
      value={value}
      empty="제한 없음"
      options={PARTY_COUNTS.map((count) => ({ value: count, label: String(count) }))}
      onChange={(count) => change(withParties(filter, which, count))}
    />
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid row; a fieldset's legend is no grid item
    <div className="filter-section" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="filter-label">
        파티 수
      </span>
      <div className="range">
        {bound('min', filter.minParties)}
        <span aria-hidden="true">~</span>
        {bound('max', filter.maxParties)}
      </div>
    </div>
  );
}

/**
 * Below 48rem the panel folds (direction.md 5.9 "폰"): "조건 고르기 · 8개 고름", closed at first,
 * and while it is closed the picked conditions as pills under it, each with its "×", the detailed
 * ones too. The detail fold sits inside it, as on the wide panel.
 */
export function FoldedPanel({
  filter,
  data,
  change,
  detail,
  liked = false,
  visibility = false,
  loading = false,
  failed = false,
}: {
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  detail: DetailFold;
  liked?: boolean;
  visibility?: boolean;
  loading?: boolean;
  failed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const summaryRef = useRef<HTMLElement>(null);
  const headingId = useId();
  const count = conditionCount(filter);
  const chips = conditionChips(filter, conditionNames(data));
  return (
    <>
      {/* Before the fold, so heading navigation finds it while the fold is closed. */}
      <h2 id={headingId} className="visually-hidden">
        택틱 조건
      </h2>
      <details
        className="filter-fold"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary ref={summaryRef} className="fold-summary">
          조건 선택
          {count > 0 && <span className="filter-fold-count"> · {count}개 선택</span>}
        </summary>
        <FilterPanel
          filter={filter}
          data={data}
          change={change}
          detail={detail}
          liked={liked}
          visibility={visibility}
          loading={loading}
          failed={failed}
          headingId={headingId}
        />
      </details>
      {!open && chips.length > 0 && (
        // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
        <ul className="filter-summary" role="list" aria-label="선택한 조건">
          {chips.map((chip) => (
            <li key={chip.key} className="cond">
              {chip.text}
              <button
                type="button"
                aria-label={`${chip.text} 빼기`}
                onClick={() => {
                  change(chip.without);
                  summaryRef.current?.focus();
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
