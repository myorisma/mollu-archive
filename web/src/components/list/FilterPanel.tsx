import { type ReactNode, useId, useRef, useState } from 'react';
import type { ArmorType, Boss, Student } from '../../api';
import { BOSS_TYPE_LABELS, CONTENT_LABELS, DIFFICULTY_LABELS, TERRAIN_LABELS } from '../../labels';
import {
  type ConditionNames,
  clearConditions,
  conditionChips,
  conditionCount,
  detailCount,
  EXCLUDE_LIMIT,
  GRADE_MATCH_LABELS,
  GRADES,
  type GradeMatch,
  gradeLabel,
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
import { BossPicker } from '../BossPicker';
import { StudentPicker } from '../editor/StudentPicker';
import { BossTypeIcon, TerrainIcon } from '../GameIcons';
import { HeartIcon } from '../icons';
import { StudentChip } from '../StudentChip';

/** What the panel picks from: the base data, the students sorted by name. */
export type FilterData = {
  bosses: readonly Boss[];
  students: readonly Student[];
  names: TacticNames;
};

/**
 * How a change goes to the address (direction.md 5.9 "적용", 39.1): a select box [later] (0.5s
 * after the last change, so arrowing through a closed select makes one request); every button-type
 * choice, a pill, a picker press and "조건 모두 지우기" [now].
 */
export type FilterChange = { later: (next: ListFilter) => void; now: (next: ListFilter) => void };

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
        if (on) change.now(clearConditions(filter));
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
 * grade rule and the party count. [filter] is what the panel shows, which may be ahead of the
 * address by 0.5s.
 */
export function FilterPanel({
  filter,
  data,
  change,
  detail,
  member = false,
}: {
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  detail: DetailFold;
  /** A member also has "좋아요한 택틱" (direction.md 5.9 "좋아요한 택틱 filter"). */
  member?: boolean;
}) {
  const headId = useId();
  const detailId = useId();
  const count = detailCount(filter);
  return (
    <section className="filter" aria-labelledby={headId}>
      <div className="filter-head">
        <h2 id={headId}>조건</h2>
        <ClearButton filter={filter} change={change} />
      </div>
      <BossConditions filter={filter} data={data} change={change} member={member} />
      {/* The toggle at the start of the dotted line: a button, not <details>, so the page can
          open it (direction.md 5.9 "Detail fold"). */}
      <div className="filter-detail-bar">
        <button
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
      </div>
      <div id={detailId} className="filter-detail" hidden={!detail.open}>
        <StudentRow kind="include" filter={filter} data={data} change={change} />
        <StudentRow kind="exclude" filter={filter} data={data} change={change} />
        <StudentRow kind="assist" filter={filter} data={data} change={change} />
        <GradeMatchRow filter={filter} change={change} />
        <PartiesRow filter={filter} change={change} />
      </div>
    </section>
  );
}

/** A select box with "전체" first; one with a value has the picked look (direction.md 5.9). */
function FilterSelect<T extends string | number>({
  label,
  value,
  options,
  onChange,
  parse,
}: {
  label: string;
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (value: T | null) => void;
  parse: (raw: string) => T;
}) {
  return (
    <label className="mini-field">
      <span>{label}</span>
      <select
        className={value === null ? undefined : 'is-set'}
        value={value === null ? '' : String(value)}
        onChange={(event) => onChange(event.target.value === '' ? null : parse(event.target.value))}
      >
        <option value="">전체</option>
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const entries = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

const asIs = <T extends string>(raw: string) => raw as T;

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
  onChange: (value: T) => void;
  describedBy?: string;
}) {
  const name = useId();
  const labelId = `${name}-label`;
  return (
    <span className="segment-field">
      <span id={labelId} className={labelHidden ? 'visually-hidden' : 'filter-label'}>
        {label}
      </span>
      <span
        className="segments"
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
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
              onChange={() => onChange(option.value)}
            />
            {option.icon}
            {option.label}
          </label>
        ))}
      </span>
    </span>
  );
}

function BossConditions({
  filter,
  data,
  change,
  member,
}: {
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  member: boolean;
}) {
  const later = (part: Partial<ListFilter>) => change.later({ ...filter, ...part });
  const now = (part: Partial<ListFilter>) => change.now({ ...filter, ...part });
  return (
    <div className="filter-row">
      <BossPicker
        className="mini-field filter-boss"
        label="보스"
        bosses={data.bosses}
        value={filter.boss}
        onChange={(boss) => later({ boss })}
        empty="전체"
        emptyOption
      />
      <Segments
        label="콘텐츠"
        value={filter.content ?? 'all'}
        options={[{ value: 'all', label: '전체' }, ...entries(CONTENT_LABELS)]}
        onChange={(value) => now({ content: value === 'all' ? null : value })}
      />
      <FilterSelect
        label="난이도"
        value={filter.difficulty}
        options={entries(DIFFICULTY_LABELS)}
        onChange={(difficulty) => later({ difficulty })}
        parse={asIs}
      />
      <Segments
        label="지형"
        value={filter.terrain ?? 'all'}
        options={[
          { value: 'all', label: '전체' },
          ...entries(TERRAIN_LABELS).map((option) => ({
            ...option,
            icon: <TerrainIcon terrain={option.value} size={20} />,
          })),
        ]}
        onChange={(value) => now({ terrain: value === 'all' ? null : value })}
      />
      <Segments
        label="타입"
        value={filter.armorType ?? 'all'}
        options={[
          { value: 'all', label: '전체' },
          ...BOSS_ARMOR_TYPES.map((value) => ({
            value,
            label: BOSS_TYPE_LABELS[value],
            icon: <BossTypeIcon armorType={value} size={20} />,
          })),
        ]}
        onChange={(value) => now({ armorType: value === 'all' ? null : value })}
      />
      {member && (
        // One cell of the segmented look that turns on and off (aria-pressed, AI proposal). It
        // applies at once as the segmented choices do (39.1).
        <span className="segment-field">
          <span className="filter-label">좋아요</span>
          <span className="segments">
            <button
              type="button"
              className={filter.liked ? 'segment liked-toggle is-on' : 'segment liked-toggle'}
              aria-pressed={filter.liked}
              onClick={() => now({ liked: !filter.liked })}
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
 * One row of students (direction.md 5.9): the picked ones as pills, with a grade box for those to
 * include or borrow and "×" to take one out, then "+ 학생 고르기", which opens the picker. A pill
 * taken out gives the focus to that button; the picker gives it back when it closes.
 */
function StudentRow({
  kind,
  filter,
  data,
  change,
}: {
  kind: PickKind;
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
}) {
  const row = ROWS[kind];
  const labelId = useId();
  const noteId = useId();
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
                  <select
                    className={pick.grade === null ? 'grade-select' : 'grade-select is-set'}
                    aria-label={`${student.label} 등급`}
                    value={pick.grade === null ? '' : String(pick.grade)}
                    onChange={(event) =>
                      change.later(
                        withGrade(
                          filter,
                          kind,
                          pick.id,
                          event.target.value === '' ? null : Number(event.target.value),
                        ),
                      )
                    }
                  >
                    <option value="">등급 조건 없음</option>
                    {GRADES.map((grade) => (
                      <option key={grade} value={grade}>
                        {gradeLabel(grade)}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="picked-remove"
                  aria-label={`${student.label} 빼기`}
                  onClick={() => {
                    change.now(withoutPick(filter, kind, pick.id));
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
              onClick={() => setPicking(true)}
            >
              <span aria-hidden="true">+</span>
              {row.add}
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
          lead={lead}
          choices={data.students.map((student) => ({
            student,
            pressed: isPicked(filter, kind, student.id),
            off: pickOff(filter, kind, student.id),
          }))}
          toNamed={(student) => data.names.student(student.id)}
          onPick={(student) => change.now(togglePick(filter, kind, student.id))}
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
          onChange={(gradeMatch) => change.now({ ...filter, gradeMatch })}
          describedBy={noteId}
        />
        <p id={noteId} className="filter-note">
          등급을 고른 학생 모두에 적용합니다. 성급을 입력하지 않은 택틱은 빠집니다.
        </p>
      </div>
    </div>
  );
}

function PartiesRow({ filter, change }: { filter: ListFilter; change: FilterChange }) {
  const labelId = useId();
  const bound = (which: 'min' | 'max', value: number | null) => (
    <select
      className={value === null ? undefined : 'is-set'}
      aria-label={which === 'min' ? '파티 수 최소' : '파티 수 최대'}
      value={value === null ? '' : String(value)}
      onChange={(event) =>
        change.later(
          withParties(filter, which, event.target.value === '' ? null : Number(event.target.value)),
        )
      }
    >
      <option value="">제한 없음</option>
      {PARTY_COUNTS.map((count) => (
        <option key={count} value={count}>
          {count}
        </option>
      ))}
    </select>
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
  member = false,
}: {
  filter: ListFilter;
  data: FilterData;
  change: FilterChange;
  detail: DetailFold;
  member?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const summaryRef = useRef<HTMLElement>(null);
  const count = conditionCount(filter);
  const chips = conditionChips(filter, conditionNames(data));
  return (
    <>
      <details
        className="filter-fold"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary ref={summaryRef} className="fold-summary">
          조건 선택
          {count > 0 && <span className="filter-fold-count"> · {count}개 선택</span>}
        </summary>
        <FilterPanel filter={filter} data={data} change={change} detail={detail} member={member} />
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
                  change.now(chip.without);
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
