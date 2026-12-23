import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { Student } from '../../api';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  TACTIC_ROLE_LABELS,
  TYPE_COLORS,
} from '../../labels';
import {
  EMPTY_FILTER,
  filterCount,
  type Ownership,
  type Position,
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
import { ExternalIcon } from '../icons';
import { usePicture } from '../StudentFace';
import { TogglePlate } from '../TogglePlate';

// 내 학생's 필터 및 정렬 (direction.md 67.1a, 67.1b): the same groups in three places, by the width
// of the main column: the side panel, a dropdown under a top button, or the phone's bottom sheet.

export type FilterState = {
  filter: StudentFilter;
  setFilter: (filter: StudentFilter) => void;
  order: SortOrder;
  setOrder: (order: SortOrder) => void;
  /** The orders offered; all four when left out (학생부 has 최신순 and 이름순, direction.md 68.1). */
  orders?: readonly SortOrder[];
  /** 보기 방식 and the 보유 group: 내 학생's; 학생부 has neither, nobody owns a student there (68.1). */
  view?: ViewMode;
  setView?: (view: ViewMode) => void;
  /**
   * 몰루로그에서 가져오기 (67.4), the focus back to [opener]; false when it cannot open now. No link
   * when left out (학생부).
   */
  openImport?: (opener: HTMLButtonElement | null) => boolean;
  /** The groups under the rule in place of 내 학생's: 학생부's, in its own order (direction.md 82.3). */
  groups?: ReactNode;
  /**
   * 학생부's count of the students let through, beside the title, null while loading (82.2); with it
   * the head row stays and only the groups scroll. None on 내 학생.
   */
  total?: number | null;
  /** The badge's count and 초기화 when the page filters more than [filter] (학생부). */
  count?: number;
  reset?: () => void;
};

export const ATTACK_TYPES: readonly Student['attackType'][] = [
  'explosion',
  'pierce',
  'mystic',
  'sonic',
  'chemical',
];
export const DEFENSE_TYPES: readonly Student['defenseType'][] = [
  'light',
  'heavy',
  'special',
  'elastic',
  'composite',
];
export const TACTIC_ROLES: readonly TacticRole[] = [
  'dealer',
  'tanker',
  'healer',
  'supporter',
  'vehicle',
];
export const POSITIONS: readonly { value: Position; en: string; ko: string }[] = [
  { value: 'front', en: 'FRONT', ko: '앞' },
  { value: 'middle', en: 'MIDDLE', ko: '중간' },
  { value: 'back', en: 'BACK', ko: '뒤' },
];
const OWNERSHIP: readonly { value: Ownership; label: string }[] = [
  { value: 'owned', label: '보유' },
  { value: 'missing', label: '미보유' },
];

export const CLASSES: readonly { value: Student['role']; en: string; ko: string }[] = [
  { value: 'striker', en: 'STRIKER', ko: '스트라이커' },
  { value: 'special', en: 'SPECIAL', ko: '스페셜' },
];
/** The class is for the page's focus when the plate changes its place (67.1). */
const VIEWS: readonly { value: ViewMode; label: string; className: string }[] = [
  { value: 'cards', label: '간략히', className: 'mys-view-part' },
  { value: 'table', label: '자세히', className: 'mys-view-part' },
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

/** One group: its name over the shared toggle plate, rows of [perRow] when it is too wide (67.1a). */
export function Group<T extends string>({
  legend,
  ...plate
}: { legend: string } & Omit<
  ComponentProps<typeof TogglePlate<T>>,
  'role' | 'aria-labelledby' | 'aria-describedby'
>) {
  return (
    <fieldset className="mys-group">
      <legend className="mys-legend">{legend}</legend>
      <TogglePlate {...plate} />
    </fieldset>
  );
}

/** English words drawn, the Korean hidden after them: the name starts with the visible word. */
export function EnglishWords({ en, ko }: { en: string; ko: string }) {
  return (
    <>
      <span lang="en">{en}</span> <span className="visually-hidden">{ko}</span>
    </>
  );
}

/** A tactic role's in-game icon as a mask in the part's text colour, or nothing (67.1a 역할). */
export function RoleIcon({ role }: { role: TacticRole }) {
  const url = usePicture(useIcons()?.tacticRole?.[role]);
  if (!url) return null;
  return <span className="game-icon is-large" style={maskStyle(url)} aria-hidden="true" />;
}

type GroupProps = { filter: StudentFilter; set: (part: Partial<StudentFilter>) => void };

/** 클래스 (67.1a): STRIKER and SPECIAL in their colours. */
export function ClassGroup({ filter, set }: GroupProps) {
  return (
    <Group
      legend="클래스"
      parts={CLASSES.map(({ value, en, ko }) => ({
        value,
        label: <EnglishWords en={en} ko={ko} />,
        className: `mys-class-${value}`,
      }))}
      isOn={(value) => filter.roles.includes(value)}
      onPress={(value) => set({ roles: toggled(filter.roles, value) })}
    />
  );
}

/** 공격 타입 (67.1a): the five types with their icons, pressed in their colours. */
export function AttackTypeGroup({ filter, set }: GroupProps) {
  return (
    <Group
      legend="공격 타입"
      perRow={3}
      joinWide
      parts={ATTACK_TYPES.map((value) => ({
        value,
        label: BOSS_ATTACK_LABELS[value],
        icon: <BossAttackIcon attackType={value} size={20} />,
        type: BOSS_ATTACK_COLORS[value],
      }))}
      isOn={(value) => filter.attackTypes.includes(value)}
      onPress={(value) => set({ attackTypes: toggled(filter.attackTypes, value) })}
    />
  );
}

/** 방어 타입 (67.1a): as 공격 타입. */
export function DefenseTypeGroup({ filter, set }: GroupProps) {
  return (
    <Group
      legend="방어 타입"
      perRow={3}
      joinWide
      parts={DEFENSE_TYPES.map((value) => ({
        value,
        label: ARMOR_TYPE_LABELS[value],
        icon: <BossArmorIcon armorType={value} size={20} />,
        type: TYPE_COLORS[value],
      }))}
      isOn={(value) => filter.defenseTypes.includes(value)}
      onPress={(value) => set({ defenseTypes: toggled(filter.defenseTypes, value) })}
    />
  );
}

/**
 * The groups top to bottom (67.1a): 이름 검색, 보기 방식 ([withView]), 정렬, a rule, then 보유
 * (not in the 표 view), 클래스, 공격 타입, 방어 타입, 포지션, 역할; or the page's own [groups] under the rule (학생부).
 */
export function FilterGroups({ state, withView }: { state: FilterState; withView: boolean }) {
  const { filter, setFilter, order, setOrder, orders = SORT_ORDERS, view, setView } = state;
  const searchId = useId();
  const set = (part: Partial<StudentFilter>) => setFilter({ ...filter, ...part });
  return (
    <div className="mys-groups filter-controls is-panel">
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
      {withView && view && setView && (
        <fieldset className="mys-group">
          <legend className="mys-legend">보기 방식</legend>
          <ViewPlate view={view} setView={setView} />
        </fieldset>
      )}
      <Group
        legend="정렬"
        parts={orders.map((value) => ({
          value,
          label:
            value === 'star' ? (
              <span>
                {SORT_LABELS.star} <span className="visually-hidden">성급순</span>
              </span>
            ) : (
              SORT_LABELS[value]
            ),
        }))}
        isOn={(value) => order === value}
        onPress={setOrder}
      />
      <hr className="mys-rule" />
      {state.groups ?? (
        <>
          {view === 'cards' && (
            <Group
              legend="보유"
              parts={OWNERSHIP}
              isOn={(value) => filter.ownership.includes(value)}
              onPress={(value) => set({ ownership: toggled(filter.ownership, value) })}
            />
          )}
          <ClassGroup filter={filter} set={set} />
          <AttackTypeGroup filter={filter} set={set} />
          <DefenseTypeGroup filter={filter} set={set} />
          <Group
            legend="포지션"
            parts={POSITIONS.map(({ value, en, ko }) => ({
              value,
              label: <EnglishWords en={en} ko={ko} />,
            }))}
            isOn={(value) => filter.positions.includes(value)}
            onPress={(value) => set({ positions: toggled(filter.positions, value) })}
          />
          <Group
            legend="역할"
            perRow={3}
            parts={TACTIC_ROLES.map((value) => ({
              value,
              label: TACTIC_ROLE_LABELS[value],
              icon: <RoleIcon role={value} />,
            }))}
            isOn={(value) => filter.tacticRoles.includes(value)}
            onPress={(value) => set({ tacticRoles: toggled(filter.tacticRoles, value) })}
          />
        </>
      )}
    </div>
  );
}

/** 보기 방식 (67.1a): the joined leaned plate 간략히 · 자세히, one always pressed. */
export function ViewPlate({
  view,
  setView,
}: {
  view: ViewMode;
  setView: (view: ViewMode) => void;
}) {
  return <TogglePlate parts={VIEWS} isOn={(value) => view === value} onPress={setView} />;
}

const countOf = ({ filter, view, count }: FilterState) =>
  count ?? filterCount(filter, view === 'table');
const resetOf = (state: FilterState) => state.reset ?? (() => state.setFilter(EMPTY_FILTER));

/**
 * "초기화" (40 reset mark), shown only while a filter is set. It leaves with the press: the focus
 * goes to [focusNext].
 */
function ResetAction({ state, focusNext }: { state: FilterState; focusNext: () => void }) {
  if (countOf(state) === 0) return null;
  return (
    <button
      type="button"
      className="text-action mys-reset"
      onClick={() => {
        focusNext();
        resetOf(state)();
      }}
    >
      초기화
    </button>
  );
}

/** The link under the groups that opens the import dialog (67.1a, 67.4). */
export function ImportLink({ onPress }: { onPress: (button: HTMLButtonElement) => void }) {
  return (
    <button
      type="button"
      className="text-action mys-import-link"
      aria-haspopup="dialog"
      onClick={(event) => onPress(event.currentTarget)}
    >
      <ExternalIcon />
      몰루로그에서 가져오기
    </button>
  );
}

/**
 * 학생부's count beside the title (82.2): "{n}명", "—명" while loading so the row keeps its width; a
 * live region, so a change of filter is read out.
 */
function Total({ total }: { total: number | null }) {
  return (
    <span className="mys-total" aria-live="polite">
      {`${total ?? '—'}명`}
    </span>
  );
}

/**
 * The side panel (67.1a): a surface titled 필터 및 정렬, sticky beside the grid. With a [total]
 * (학생부, 82.2) the count follows the title and the head row stays while the groups scroll.
 */
export function SidePanel({ state }: { state: FilterState }) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const counted = state.total !== undefined;
  return (
    <section
      ref={panel}
      className={counted ? 'mys-panel is-fixed-head' : 'mys-panel'}
      aria-labelledby={titleId}
    >
      <div className="mys-panel-head">
        <h2 id={titleId} className="mys-panel-title">
          <FunnelIcon />
          필터 및 정렬
        </h2>
        {counted && <Total total={state.total ?? null} />}
        <ResetAction
          state={state}
          focusNext={() => panel.current?.querySelector<HTMLElement>('.segment')?.focus()}
        />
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
 * button; so does the focus leaving it, which stays where it went. 초기화 stands after the button,
 * in its box, so that a press on it closes nothing.
 */
export function DropdownFilters({ state }: { state: FilterState }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const look = useGameButton('sub', { className: 'is-filter' });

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
    // With no new place (a press on a part in WebKit), the press decides.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !box.current?.contains(next)) close(false);
    };
    const owner = box.current;
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    owner?.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      owner?.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);

  return (
    <div className="mys-top">
      {state.view && state.setView && <ViewPlate view={state.view} setView={state.setView} />}
      <div ref={box} className="mys-dropdown-box">
        <button
          ref={button}
          type="button"
          {...look}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          <ButtonWords count={countOf(state)} />
        </button>
        {state.total !== undefined && <Total total={state.total} />}
        <ResetAction state={state} focusNext={() => button.current?.focus()} />
        <div id={panelId} className="mys-dropdown" hidden={!open}>
          <FilterGroups state={state} withView={false} />
          {state.openImport && (
            <ImportLink
              onPress={() => {
                if (state.openImport?.(button.current)) setOpen(false);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Under 40rem (67.1b): the floating 필터 및 정렬 button and the bottom sheet. */
export function SheetFilters({ state, shown }: { state: FilterState; shown: number }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const look = useGameButton('sub', { className: 'is-filter mys-float' });
  const show = useGameButton('sub', { small: true });
  return (
    <>
      <button
        ref={button}
        type="button"
        {...look}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ButtonWords count={countOf(state)} />
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)} returnFocus={button} total={state.total}>
          <FilterGroups state={state} withView />
          {state.openImport && (
            <ImportLink
              onPress={() => {
                if (state.openImport?.(button.current)) setOpen(false);
              }}
            />
          )}
          <p className="mys-sheet-foot">
            <button type="button" className="text-action" onClick={resetOf(state)}>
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

/** With a [total] (학생부, 82.2) the count follows the title, and the title stays while the body scrolls. */
function Sheet({
  onClose,
  returnFocus,
  total,
  children,
}: {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
  total?: number | null;
  children: ReactNode;
}) {
  const counted = total !== undefined;
  const nameId = useId();
  return (
    <Dialog
      title={
        counted ? (
          <>
            <span id={nameId}>필터 및 정렬</span> <Total total={total} />
          </>
        ) : (
          '필터 및 정렬'
        )
      }
      // The count is not part of the name (it is read out on its own).
      nameId={counted ? nameId : undefined}
      onClose={onClose}
      className={counted ? 'mys-sheet is-fixed-head' : 'mys-sheet'}
      returnFocus={returnFocus}
      initialFocus=".segment"
    >
      <span className="mys-grab" aria-hidden="true" />
      <div className="mys-sheet-body">{children}</div>
    </Dialog>
  );
}
