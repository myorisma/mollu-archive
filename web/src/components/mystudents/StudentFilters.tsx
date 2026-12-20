import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Student } from '../../api';
import { BOSS_ATTACK_LABELS, TACTIC_ROLE_LABELS } from '../../labels';
import {
  EMPTY_FILTER,
  filterCount,
  type Ownership,
  type Position,
  plateRows,
  SORT_LABELS,
  SORT_ORDERS,
  type SortOrder,
  type StudentFilter,
  type TacticRole,
  toggled,
  type ViewMode,
} from '../../myStudents';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { BossArmorIcon, BossAttackIcon, maskStyle, useIcons } from '../GameIcons';
import { IgField } from '../IgField';
import { usePicture } from '../StudentFace';

// 내 학생's 필터 및 정렬 (direction.md 67.1a, 67.1b): the same groups in three places, by the width
// of the main column: the side panel, a dropdown under a top button, or the phone's bottom sheet.

export type FilterState = {
  filter: StudentFilter;
  setFilter: (filter: StudentFilter) => void;
  order: SortOrder;
  setOrder: (order: SortOrder) => void;
  view: ViewMode;
  setView: (view: ViewMode) => void;
};

const ATTACK_TYPES: readonly Student['attackType'][] = [
  'explosion',
  'pierce',
  'mystic',
  'sonic',
  'chemical',
];
const DEFENSE_TYPES: readonly Student['defenseType'][] = [
  'light',
  'heavy',
  'special',
  'elastic',
  'composite',
];
/** The short in-game words, so the five fit one row (67.1a 방어 타입). */
const DEFENSE_SHORT: Record<Student['defenseType'], string> = {
  light: '경장',
  heavy: '중장',
  special: '특수',
  elastic: '탄력',
  composite: '복합',
};
const TACTIC_ROLES: readonly TacticRole[] = ['dealer', 'tanker', 'healer', 'supporter', 'vehicle'];
const POSITIONS: readonly { value: Position; en: string; ko: string }[] = [
  { value: 'front', en: 'FRONT', ko: '앞' },
  { value: 'middle', en: 'MIDDLE', ko: '중간' },
  { value: 'back', en: 'BACK', ko: '뒤' },
];
const OWNERSHIP: readonly { value: Ownership; label: string }[] = [
  { value: 'owned', label: '보유' },
  { value: 'missing', label: '미보유' },
];

/** The funnel line icon (67.1b): 16px grid, 1.5px stroke, currentColor. */
export function FunnelIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="mys-funnel"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <path d="M2 3h12l-4.75 5.5v4.75l-2.5 1.25v-6z" />
    </svg>
  );
}

type PlatePart = {
  key: string;
  on: boolean;
  onPress: () => void;
  className?: string;
  words: ReactNode;
};

/** A part's side padding, both sides (51.2c: 14px each). */
const PART_PADDING = 28;

/**
 * The joined toggle plate (direction.md 51.2c): the parts on one light leaned plate, each a toggle
 * (`aria-pressed`). In a place too narrow for one row it breaks into rows of equal columns, each
 * its own plate (67.1a), by the measured width of the words.
 */
function Plate({ parts, className }: { parts: readonly PlatePart[]; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [rows, setRows] = useState<readonly number[]>([parts.length]);
  const layout = rows.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new layout draws new words to watch
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null || typeof ResizeObserver !== 'function') return;
    const words = [...element.querySelectorAll('.mys-part-words')];
    const measure = () => {
      const needs = words.map((each) => Math.ceil(each.getBoundingClientRect().width));
      const next = plateRows(
        needs.map((need) => need + PART_PADDING),
        element.clientWidth,
      );
      setRows((now) => (now.join() === next.join() ? now : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const each of [element, ...words]) observer.observe(each);
    return () => observer.disconnect();
  }, [layout]);

  let start = 0;
  return (
    <span ref={box} className={className ? `mys-plates ${className}` : 'mys-plates'}>
      {rows.map((size) => {
        const row = parts.slice(start, start + size);
        start += size;
        return (
          <span key={row[0].key} className="mys-plate">
            {row.map((part) => (
              <button
                key={part.key}
                type="button"
                className={['mys-part', part.className, part.on && 'is-on']
                  .filter(Boolean)
                  .join(' ')}
                aria-pressed={part.on}
                onClick={part.onPress}
              >
                <span className="mys-part-words">{part.words}</span>
              </button>
            ))}
          </span>
        );
      })}
    </span>
  );
}

function Group({ legend, parts }: { legend: string; parts: readonly PlatePart[] }) {
  return (
    <fieldset className="mys-group">
      <legend className="mys-legend">{legend}</legend>
      <Plate parts={parts} />
    </fieldset>
  );
}

/** English words drawn, the Korean hidden after them: the name starts with the visible word. */
function EnglishWords({ en, ko }: { en: string; ko: string }) {
  return (
    <>
      <span lang="en">{en}</span> <span className="visually-hidden">{ko}</span>
    </>
  );
}

/** A tactic role's in-game icon as a mask in the part's word colour, or nothing (67.1a 역할). */
function RoleIcon({ role }: { role: TacticRole }) {
  const url = usePicture(useIcons()?.tacticRole?.[role]);
  if (!url) return null;
  return (
    <span className="game-icon is-large mys-role-icon" style={maskStyle(url)} aria-hidden="true" />
  );
}

const TYPE_OF_ATTACK: Record<Student['attackType'], string> = {
  explosion: 'red',
  pierce: 'amber',
  mystic: 'blue',
  sonic: 'purple',
  chemical: 'green',
};
const TYPE_OF_DEFENSE: Record<Student['defenseType'], string> = {
  light: 'red',
  heavy: 'amber',
  special: 'blue',
  elastic: 'purple',
  composite: 'green',
};

/**
 * The groups top to bottom (67.1a): 이름 검색, 보기 방식 ([withView]), 정렬, a rule, then 보유
 * (not in the 표 view), 클래스, 공격 타입, 방어 타입, 포지션, 역할.
 */
export function FilterGroups({ state, withView }: { state: FilterState; withView: boolean }) {
  const { filter, setFilter, order, setOrder, view } = state;
  const searchId = useId();
  const set = (part: Partial<StudentFilter>) => setFilter({ ...filter, ...part });
  return (
    <div className="mys-groups">
      <div className="mys-group">
        <label className="mys-legend" htmlFor={searchId}>
          이름 검색
        </label>
        <IgField
          id={searchId}
          search
          className="mys-search"
          placeholder="학생 이름"
          autoComplete="off"
          spellCheck={false}
          value={filter.query}
          onChange={(event) => set({ query: event.target.value })}
          onClear={() => set({ query: '' })}
        />
      </div>
      {withView && <Group legend="보기 방식" parts={viewParts(state)} />}
      <Group
        legend="정렬"
        parts={SORT_ORDERS.map((each) => ({
          key: each,
          on: order === each,
          onPress: () => setOrder(each),
          words: (
            <>
              {SORT_LABELS[each]}
              {each === 'star' && (
                <>
                  {' '}
                  <span className="visually-hidden">성급순</span>
                </>
              )}
            </>
          ),
        }))}
      />
      <hr className="mys-rule" />
      {view === 'cards' && (
        <Group
          legend="보유"
          parts={OWNERSHIP.map((each) => ({
            key: each.value,
            on: filter.ownership.includes(each.value),
            onPress: () => set({ ownership: toggled(filter.ownership, each.value) }),
            words: each.label,
          }))}
        />
      )}
      <Group
        legend="클래스"
        parts={(['striker', 'special'] as const).map((role) => ({
          key: role,
          className: `is-${role}`,
          on: filter.roles.includes(role),
          onPress: () => set({ roles: toggled(filter.roles, role) }),
          words: (
            <EnglishWords
              en={role === 'striker' ? 'STRIKER' : 'SPECIAL'}
              ko={role === 'striker' ? '스트라이커' : '스페셜'}
            />
          ),
        }))}
      />
      <Group
        legend="공격 타입"
        parts={ATTACK_TYPES.map((type) => ({
          key: type,
          className: `is-type type-${TYPE_OF_ATTACK[type]}`,
          on: filter.attackTypes.includes(type),
          onPress: () => set({ attackTypes: toggled(filter.attackTypes, type) }),
          words: (
            <>
              <BossAttackIcon attackType={type} size={20} />
              {BOSS_ATTACK_LABELS[type]}
            </>
          ),
        }))}
      />
      <Group
        legend="방어 타입"
        parts={DEFENSE_TYPES.map((type) => ({
          key: type,
          className: `is-type type-${TYPE_OF_DEFENSE[type]}`,
          on: filter.defenseTypes.includes(type),
          onPress: () => set({ defenseTypes: toggled(filter.defenseTypes, type) }),
          words: (
            <>
              <BossArmorIcon armorType={type} size={20} />
              {DEFENSE_SHORT[type]}
            </>
          ),
        }))}
      />
      <Group
        legend="포지션"
        parts={POSITIONS.map((each) => ({
          key: each.value,
          on: filter.positions.includes(each.value),
          onPress: () => set({ positions: toggled(filter.positions, each.value) }),
          words: <EnglishWords en={each.en} ko={each.ko} />,
        }))}
      />
      <Group
        legend="역할"
        parts={TACTIC_ROLES.map((role) => ({
          key: role,
          on: filter.tacticRoles.includes(role),
          onPress: () => set({ tacticRoles: toggled(filter.tacticRoles, role) }),
          words: (
            <>
              <RoleIcon role={role} />
              {TACTIC_ROLE_LABELS[role]}
            </>
          ),
        }))}
      />
    </div>
  );
}

const VIEWS = [
  ['cards', '간략히'],
  ['table', '자세히'],
] as const;

/** 보기 방식's parts (67.1a): 간략히 · 자세히, one always pressed. */
const viewParts = ({ view, setView }: FilterState): PlatePart[] =>
  VIEWS.map(([value, words]) => ({
    key: value,
    on: view === value,
    onPress: () => setView(value),
    words,
  }));

const countOf = ({ filter, view }: FilterState) => filterCount(filter, view === 'table');

/** "초기화" (40 reset mark), shown only while a filter is set. */
function ResetAction({ state }: { state: FilterState }) {
  if (countOf(state) === 0) return null;
  return (
    <button
      type="button"
      className="text-action mys-reset"
      onClick={() => state.setFilter(EMPTY_FILTER)}
    >
      초기화
    </button>
  );
}

/** The side panel (67.1a): a surface titled 필터 및 정렬, sticky beside the grid. */
export function SidePanel({ state }: { state: FilterState }) {
  const titleId = useId();
  return (
    <section className="mys-panel" aria-labelledby={titleId}>
      <div className="mys-panel-head">
        <h2 id={titleId} className="mys-panel-title">
          <FunnelIcon />
          필터 및 정렬
        </h2>
        <ResetAction state={state} />
      </div>
      <FilterGroups state={state} withView />
    </section>
  );
}

/** The button's words, with the count badge when filters are set (67.1b). */
function ButtonWords({ count }: { count: number }) {
  return (
    <>
      <FunnelIcon />
      필터 및 정렬
      {count > 0 && (
        <>
          {' '}
          <span className="mys-badge">필터 {count}</span>
        </>
      )}
    </>
  );
}

/**
 * Step 2 (67.1): 보기 방식 and the 필터 및 정렬 button above the count; the button opens a
 * non-modal dropdown panel. Esc, the button or a press outside closes it, the focus back on the
 * button.
 */
export function DropdownFilters({ state }: { state: FilterState }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const look = useGameButton('sub', { small: true, className: 'mys-filter-button' });

  useEffect(() => {
    if (!open) return;
    const close = (focus: boolean) => {
      setOpen(false);
      if (focus) button.current?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    const onPress = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [open]);

  return (
    <div className="mys-top">
      <Plate parts={viewParts(state)} className="is-top" />
      <div ref={box} className="mys-dropdown-box">
        <button
          ref={button}
          type="button"
          className={look.className}
          style={look.style}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          <ButtonWords count={countOf(state)} />
        </button>
        <div id={panelId} className="mys-dropdown" hidden={!open}>
          <div className="mys-panel-head">
            <ResetAction state={state} />
          </div>
          <FilterGroups state={state} withView={false} />
        </div>
      </div>
    </div>
  );
}

/** Under 40rem (67.1b): the floating 필터 및 정렬 button and the bottom sheet. */
export function SheetFilters({ state, shown }: { state: FilterState; shown: number }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const look = useGameButton('sub', { small: true, className: 'mys-float' });
  const show = useGameButton('sub', { small: true });
  return (
    <>
      <button
        ref={button}
        type="button"
        className={look.className}
        style={look.style}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ButtonWords count={countOf(state)} />
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)} returnFocus={button}>
          <FilterGroups state={state} withView />
          <p className="mys-sheet-foot">
            <button
              type="button"
              className="text-action"
              onClick={() => state.setFilter(EMPTY_FILTER)}
            >
              초기화
            </button>
            <button
              type="button"
              className={show.className}
              style={show.style}
              onClick={() => setOpen(false)}
            >
              {`${shown}명 보기`}
            </button>
          </p>
        </Sheet>
      )}
    </>
  );
}

function Sheet({
  onClose,
  returnFocus,
  children,
}: {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  return (
    <Dialog
      title="필터 및 정렬"
      onClose={onClose}
      className="mys-sheet"
      returnFocus={returnFocus}
      initialFocus=".mys-part"
    >
      <span className="mys-grab" aria-hidden="true" />
      <div className="mys-sheet-body">{children}</div>
    </Dialog>
  );
}
