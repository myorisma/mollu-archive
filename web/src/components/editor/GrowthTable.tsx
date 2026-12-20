import { useId, useMemo, useState } from 'react';
import type { Member, MemberSpec, Slot } from '../../api';
import { SLOTS, setPerfect, setSpec, setSpecValues } from '../../tactic/editor/edit';
import { SPEC_RANGES } from '../../tactic/editor/specRules';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { EQUIPMENT_PATHS, readSpec, type SpecPath, shownSpec } from '../../tactic/spec';
import { NumText } from '../NumText';
import { StudentFace, useFace } from '../StudentFace';
import { useEditor } from './EditorContext';
import { GrowthName } from './GrowthName';
import { StarPicker } from './StarPicker';

/**
 * The data-focus key of a spec value's cell in the growth table: where "고칠 곳" and a refused
 * save's pointer go (direction.md 5.8 "성장 표"). The star cell holds the unique weapon's star too.
 */
export const cellFocus = (party: number, slot: Slot, path: SpecPath = 'star') =>
  `spec-${party}-${slot}-${path === 'weaponStar' ? 'star' : path}`;

type Column = { path: SpecPath; head: string; name: string };
type Group = { head: string; columns: readonly Column[] };

const EQUIPMENT: readonly SpecPath[] = EQUIPMENT_PATHS;

/**
 * The column groups in order (plan 3.3, direction.md 27): the star cell first, then the typed
 * numbers; 애용품 is the last column of 장비.
 */
const GROUPS: readonly Group[] = [
  {
    head: '기본 정보',
    columns: [
      { path: 'star', head: '성급', name: '성급' },
      { path: 'level', head: 'Lv', name: '레벨' },
      { path: 'weaponLevel', head: '전용무기 레벨', name: '전용무기 레벨' },
    ],
  },
  { head: '인연', columns: [{ path: 'bondRank', head: '랭크', name: '인연 랭크' }] },
  {
    head: '스킬',
    columns: [
      { path: 'skills.ex', head: 'EX', name: 'EX 스킬' },
      { path: 'skills.basic', head: '기본', name: '기본 스킬' },
      { path: 'skills.enhanced', head: '강화', name: '강화 스킬' },
      { path: 'skills.sub', head: '서브', name: '서브 스킬' },
    ],
  },
  {
    head: '장비',
    columns: [
      ...EQUIPMENT.map((path, at) => ({
        path,
        head: String(at + 1),
        name: `장비 ${at + 1}칸 티어`,
      })),
      { path: 'uniqueItemTier', head: '애용품', name: '애용품 티어' },
    ],
  },
  {
    head: '능력 개방',
    columns: [
      { path: 'potential.maxHp', head: '체력', name: '능력 개방 체력' },
      { path: 'potential.attack', head: '공격력', name: '능력 개방 공격력' },
      { path: 'potential.healing', head: '치유력', name: '능력 개방 치유력' },
    ],
  },
];

/** The values a star of 1 to 4 has no place for: they open at 5 (plan 3.3, AI 판단). */
const FROM_FIVE: readonly SpecPath[] = [
  'weaponLevel',
  'potential.maxHp',
  'potential.attack',
  'potential.healing',
];

/** The cells "퍼펙트 적용" writes and keeps while it is on (direction.md 27). */
const LOCKED: readonly SpecPath[] = [
  'star',
  'level',
  'weaponLevel',
  'skills.ex',
  'skills.basic',
  'skills.enhanced',
  'skills.sub',
  ...EQUIPMENT,
  'uniqueItemTier',
];

/** Whether 퍼펙트 적용 keeps [path] of [member] shut; the weapon star is the star cell's. */
function lockedBy(member: Member, path: SpecPath, hasItem: boolean): boolean {
  const cell = path === 'weaponStar' ? 'star' : path;
  return member.perfect === true && LOCKED.includes(cell) && (cell !== 'uniqueItemTier' || hasItem);
}

/**
 * Where "고칠 곳" goes for a spec value: its cell, or the row's 퍼펙트 switch while that keeps the
 * cell shut, since the value to fix is the stored one under it (PR 128 review).
 */
export function specFocus(
  member: Member | undefined,
  party: number,
  slot: Slot,
  path: SpecPath,
  hasItem: boolean,
) {
  return member && lockedBy(member, path, hasItem)
    ? perfectFocus(party, slot)
    : cellFocus(party, slot, path);
}

/** What a shut cell says of a stored value out of its range: the way to it and the value. */
const lockedProblem = (stored: number | undefined) =>
  `퍼펙트 적용을 끄고 고쳐 주세요.${stored === undefined ? '' : ` (저장된 값: ${stored})`}`;

const STAR_REASON = '5성부터 입력할 수 있습니다.';
const LOCKED_REASON = '퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.';
const NO_ITEM_REASON = '애용품이 없는 학생입니다.';

/** The star cell's value: "" none, "1" to "5" the star, "w1" to "w4" five stars and the weapon. */
function starChoice(spec: MemberSpec | null | undefined): string {
  const weapon = readSpec(spec, 'weaponStar');
  if (weapon !== undefined) return `w${weapon}`;
  const star = readSpec(spec, 'star');
  return star === undefined ? '' : String(star);
}

/** Whether the row's star is written and below 5: the cells of [FROM_FIVE] are off. */
function lowStar(spec: MemberSpec | null | undefined): boolean {
  const star = readSpec(spec, 'star');
  return star !== undefined && star < TACTIC_LIMITS.STAR_MAX;
}

const isNumber = (text: string) => /^\d+$/.test(text);

/** Members in the table's order: strikers, then specials, each in slot order. */
function ordered(members: readonly Member[]): Member[] {
  return [...members].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
}

/**
 * One party's "학생 상세 스펙" table (plan 3.3, 3.4; direction.md 5.8 "성장 표", 27): a row for each
 * member, the assist too, where every spec value is typed at once. Each value goes into the tactic
 * as it is picked or typed; one out of its range goes in too and says why at its cell, as the
 * editor's other live rules do, and the server refuses the save.
 *
 * It folds like 택틱 정보 (a summary with the chevron): open at first, folded only the summary
 * stays, and each party keeps its own while the editor is open (the editor holds it, so "고칠 곳" can open it).
 * Each row has the "퍼펙트 적용" switch right after the student: on marks the member `perfect`
 * (spec 6.3) and shows those cells shut at the 퍼펙트 values, over the stored ones it never writes;
 * off shows the stored values again and opens the cells (direction.md 29.4, 29.8). The
 * lines that explain the table sit together above it, and nothing is said under it after an
 * action (29.4). The student and the switch stay at the left while the table scrolls sideways.
 */
export function GrowthTable({ index }: { index: number }) {
  const { content, edit, students, specFolded, setSpecFolded, locked } = useEditor();
  const party = content.document.parties[index];
  const headId = useId();
  const reasonIds = useId();
  const items = useMemo(
    () => new Map(students.map((student) => [student.id, student.hasUniqueItem])),
    [students],
  );

  if (party === undefined || party.members.length === 0) return null;
  const folded = specFolded(index);
  // A student the editor does not know is taken to have a unique item: the server judges it.
  const hasItem = (studentId: number) => items.get(studentId) ?? true;

  function switchPerfect(member: Member, on: boolean) {
    edit((now) => setPerfect(now, index, member.slot, on));
  }

  const reasons = {
    star: `${reasonIds}-star`,
    item: `${reasonIds}-item`,
    locked: `${reasonIds}-locked`,
    equipment: (at: number) => `${reasonIds}-equipment-${at}`,
  };

  return (
    <>
      {/* Heading navigation skips a fold, so the hidden h3 comes right before it (direction.md 45). */}
      <h3 className="visually-hidden">학생 상세 스펙</h3>
      {/* Its own area that folds like 택틱 정보: the same summary and chevron (direction.md 32.2,
          32.8 Q19; 29.2). The summary stays live while locked, as 택틱 정보's does. */}
      <details
        className="growth"
        open={!folded}
        onToggle={(event) => setSpecFolded(index, !event.currentTarget.open)}
      >
        <summary className="fold-summary">
          <span id={headId}>학생 상세 스펙</span>{' '}
          <span className="summary-hint">
            성급, 레벨, 전용무기, 스킬, 장비, 애용품 · 퍼펙트 적용
          </span>
        </summary>
        <div className="growth-body">
          {/* The function guides, together above the table (direction.md 29.4 "표 위로 가자"). */}
          <div className="growth-guides">
            <p className="growth-hint">
              퍼펙트 적용을 켜면 성급·레벨·전용무기·스킬·장비·애용품이 최고값으로 잠깁니다.
              {/* Visible while a row is on, and what its shut cells point at (PR 128 review). */}
              {party.members.some((member) => member.perfect) && (
                <>
                  {' '}
                  <span id={reasons.locked}>{LOCKED_REASON}</span>
                </>
              )}
            </p>
            <p className="growth-note">
              점선 칸은 막힌 칸입니다. 전용무기와 능력 개방은 5성부터, 장비는 앞 칸부터 입력합니다.
              빗금 칸은 애용품이 없는 학생입니다.
            </p>
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset names each cell by its legend */}
          <div
            className="growth-scroll"
            role="group"
            aria-labelledby={headId}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to scroll the table
            tabIndex={0}
            onFocus={(event) => keepClear(event.currentTarget, event.target)}
          >
            {/* Locked inside the scroller, so the table still scrolls sideways (14 item 79). */}
            <table className="growth-table" inert={locked || undefined}>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className="growth-who">
                    학생
                  </th>
                  <th scope="col" rowSpan={2} className="growth-perfect-cell">
                    퍼펙트 적용
                  </th>
                  {GROUPS.map((group) => (
                    <th
                      key={group.head}
                      scope="colgroup"
                      colSpan={group.columns.length}
                      className="growth-group"
                    >
                      {group.head}
                    </th>
                  ))}
                </tr>
                <tr>
                  {GROUPS.flatMap((group) =>
                    group.columns.map((column, at) => (
                      <th
                        key={column.path}
                        scope="col"
                        className={at === 0 ? 'growth-group' : undefined}
                      >
                        <NumText text={column.head} />
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {ordered(party.members).map((member) => (
                  <GrowthRow
                    key={`${member.slot}-${member.studentId}`}
                    party={index}
                    member={member}
                    hasItem={hasItem(member.studentId)}
                    reasons={reasons}
                    onPerfect={(on) => switchPerfect(member, on)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {/* The reasons of the cells that are off, which the cells point at. */}
          <span id={reasons.star} hidden>
            {STAR_REASON}
          </span>
          <span id={reasons.item} hidden>
            {NO_ITEM_REASON}
          </span>
          {EQUIPMENT.slice(1).map((_, at) => (
            <span key={EQUIPMENT[at]} id={reasons.equipment(at + 1)} hidden>
              {at + 1}칸을 먼저 입력하세요.
            </span>
          ))}
        </div>
      </details>
    </>
  );
}

/**
 * Scrolls a focused cell out from under the sticky student and 퍼펙트 적용 columns, or into the box
 * when it is out of it. The scroller's scroll padding is those columns' width, so Chromium and
 * Firefox stop a focus there by themselves; WebKit does not for a focus by Shift+Tab or by the
 * script, so the scroll is asked here, where the padding is kept. A control wider than the room
 * right of the columns (the 성급 chip on a phone) is centred by the browser, half under them, so
 * its start edge is put at them instead and the screen edge cuts its tail. 내 학생's table, whose only
 * sticky column is the names, has an end padding too: the shade over its end (67.2).
 */
export function keepClear(scroller: HTMLElement, target: EventTarget) {
  if (!(target instanceof HTMLElement) || target === scroller) return;
  if (target.closest('.growth-who, .growth-perfect-cell')) return;
  const sticky = (
    scroller.querySelector('tbody .growth-perfect-cell') ??
    scroller.querySelector('tbody .growth-who')
  )?.getBoundingClientRect();
  const end = Number.parseFloat(getComputedStyle(scroller).scrollPaddingInlineEnd) || 0;
  const box = target.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (sticky !== undefined) {
    const room = view.left + scroller.clientLeft + scroller.clientWidth - end - sticky.right;
    if (box.width > room) {
      // Already clear of the columns, it stays: asked again, Chromium nudges it a few pixels.
      const toStart = () => {
        if (target.getBoundingClientRect().left < sticky.right)
          target.scrollIntoView?.({ block: 'nearest', inline: 'start' });
      };
      toStart();
      // WebKit scrolls to the cell's end from a timer that can come after the next frame, which
      // puts its start under them: asked again in the one after.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (document.activeElement === target) toStart();
        }),
      );
      return;
    }
  }
  if ((sticky !== undefined && box.left < sticky.right) || box.right > view.right - end) {
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
}

/** The data-focus key of a row's "퍼펙트 적용" switch. */
const perfectFocus = (party: number, slot: Slot) => `perfect-${party}-${slot}`;

type Reasons = { star: string; item: string; locked: string; equipment: (at: number) => string };

/**
 * One member's row. A typed text that is no whole number stays in its cell alone; so does an
 * emptied equipment slot with values behind it, until the cell is left, so that typing a new
 * number over an old one does not take the others with it (spec 6.3, the spec window's rule).
 */
function GrowthRow({
  party,
  member,
  hasItem,
  reasons,
  onPerfect,
}: {
  party: number;
  member: Member;
  hasItem: boolean;
  reasons: Reasons;
  onPerfect: (on: boolean) => void;
}) {
  const { edit, names, errors } = useEditor();
  const student = names.student(member.studentId);
  const face = useFace(student.imageUrl);
  const ids = useId();
  // The texts typed that are not the value held (an emptied cell or one that is no number), each
  // with the value held then (of): once an undo changes the value, the cell shows it again.
  const [held, setDrafts] = useState<
    Partial<Record<SpecPath, { text: string; of: number | undefined }>>
  >({});
  const { slot } = member;
  const spec = shownSpec(member, hasItem);
  const perfect = member.perfect === true;
  const locked = (path: SpecPath) => lockedBy(member, path, hasItem);

  const value = (path: SpecPath) => readSpec(spec, path);
  const drafts = Object.fromEntries(
    Object.entries(held).flatMap(([path, draft]) =>
      draft.of === value(path as SpecPath) ? [[path, draft.text]] : [],
    ),
  ) as Partial<Record<SpecPath, string>>;
  const text = (path: SpecPath) => drafts[path] ?? String(value(path) ?? '');
  const store = (path: SpecPath, next: number | null) =>
    edit((now) => setSpec(now, party, slot, path, next));
  const forget = (paths: readonly SpecPath[]) =>
    setDrafts((now) => {
      const next = { ...now };
      for (const path of paths) delete next[path];
      return next;
    });
  const errorsOf = (paths: readonly SpecPath[]) => [
    ...new Set(
      errors
        .filter(
          ({ field }) =>
            field?.area === 'member' &&
            field.party === party &&
            field.slot === slot &&
            field.field === 'spec' &&
            paths.includes(field.spec ?? 'star'),
        )
        .map((error) => error.text),
    ),
  ];

  /** The equipment slots behind [path] that have a value. */
  const behind = (path: SpecPath) => {
    const at = EQUIPMENT.indexOf(path);
    return at < 0 ? [] : EQUIPMENT.slice(at + 1).filter((each) => value(each) !== undefined);
  };

  function type(path: SpecPath, typed: string) {
    if (typed === '') {
      if (behind(path).length === 0) {
        store(path, null);
        forget([path]);
      } else setDrafts((now) => ({ ...now, [path]: { text: '', of: value(path) } }));
    } else if (isNumber(typed)) {
      store(path, Number(typed));
      forget([path]);
    } else setDrafts((now) => ({ ...now, [path]: { text: typed, of: value(path) } }));
  }

  /** Takes out an emptied equipment slot, and those behind it with it. */
  function leave(path: SpecPath) {
    if (drafts[path] !== '' || value(path) === undefined) return;
    store(path, null);
    forget([path, ...behind(path)]);
  }

  function pickStar(choice: string) {
    if (choice === '') {
      edit((now) =>
        setSpecValues(now, party, slot, [
          ['star', null],
          ['weaponStar', null],
        ]),
      );
      return;
    }
    if (choice.startsWith('w')) {
      edit((now) =>
        setSpecValues(now, party, slot, [
          ['star', TACTIC_LIMITS.STAR_MAX],
          ['weaponStar', Number(choice.slice(1))],
        ]),
      );
      return;
    }
    const star = Number(choice);
    const low = star < TACTIC_LIMITS.STAR_MAX;
    // Lowered below 5: the values that open at 5 go (plan 3.3); 실행 취소 brings them back.
    edit((now) =>
      setSpecValues(now, party, slot, [
        ['star', star],
        ['weaponStar', null],
        ...(low ? FROM_FIVE.map((path) => [path, null] as const) : []),
      ]),
    );
    if (low) forget(FROM_FIVE);
  }

  const low = lowStar(spec);
  const starRaw = errorsOf(['star', 'weaponStar']);
  const starErrors =
    starRaw.length > 0 && locked('star')
      ? [lockedProblem(readSpec(member.spec, 'weaponStar') ?? readSpec(member.spec, 'star'))]
      : starRaw;
  const starId = `${ids}-star`;

  const cell = (column: Column, first: boolean) => {
    const { path } = column;
    const className = first ? 'growth-group' : undefined;
    if (path === 'star') {
      const wrong = starErrors.length > 0 ? `${starId}-error` : undefined;
      const shut = locked('star');
      // A shut star cell stays focusable and described, like the shut inputs, but cannot change.
      return (
        <td key={path} className={className}>
          <StarPicker
            label={`${student.label} ${column.name}`}
            value={starChoice(spec)}
            shut={shut}
            invalid={wrong !== undefined}
            describedBy={
              [wrong, shut ? reasons.locked : undefined].filter(Boolean).join(' ') || undefined
            }
            focusKey={cellFocus(party, slot, 'star')}
            onPick={(choice) => {
              if (!shut) pickStar(choice);
            }}
          />
          {wrong && (
            <span id={wrong} className="field-error growth-error">
              {starErrors.join(' ')}
            </span>
          )}
        </td>
      );
    }
    const { min, max } = SPEC_RANGES[path];
    const typed = text(path);
    const at = EQUIPMENT.indexOf(path);
    const front = at > 0 ? EQUIPMENT[at - 1] : undefined;
    const none = path === 'uniqueItemTier' && !hasItem;
    const shut = locked(path);
    const why = shut
      ? reasons.locked
      : low && FROM_FIVE.includes(path)
        ? reasons.star
        : none
          ? reasons.item
          : front !== undefined && (value(front) === undefined || drafts[front] === '')
            ? reasons.equipment(at)
            : undefined;
    const errorsHere = errorsOf([path]);
    const problems =
      typed !== '' && !isNumber(typed)
        ? ['숫자만 입력해 주세요.']
        : shut && errorsHere.length > 0
          ? [lockedProblem(readSpec(member.spec, path))]
          : errorsHere;
    const id = `${ids}-${path}`;
    const wrong = problems.length > 0 ? `${id}-error` : undefined;
    const off = why !== undefined;
    return (
      <td
        key={path}
        className={
          [className, off && !shut && 'is-off', none && 'is-none'].filter(Boolean).join(' ') ||
          undefined
        }
      >
        <input
          id={id}
          className={shut ? 'growth-input is-locked' : 'growth-input'}
          data-focus={cellFocus(party, slot, path)}
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          // A student without a unique item has an empty cell, not an unwritten one.
          placeholder={none ? undefined : '–'}
          aria-label={`${student.label} ${column.name} ${min}~${max}`}
          value={typed}
          readOnly={off}
          aria-disabled={off || undefined}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={[wrong, why].filter(Boolean).join(' ') || undefined}
          onChange={(event) => {
            if (!off) type(path, event.target.value.trim());
          }}
          onBlur={() => leave(path)}
        />
        {wrong && (
          <span id={wrong} className="field-error growth-error">
            {problems.join(' ')}
          </span>
        )}
      </td>
    );
  };

  return (
    <tr className={perfect ? 'is-perfect' : undefined}>
      <th scope="row" className="growth-who">
        <span className="growth-who-in">
          <StudentFace face={face} size={28} className="spec-face" formNo={student.formNo} />
          <GrowthName
            name={student.name}
            label={student.label}
            formNo={student.formNo}
            tacticRole={student.role}
            assist={member.assist}
          />
        </span>
      </th>
      <td className="growth-perfect-cell">
        {/* role="switch" with aria-checked: a two-state control whose words are ON and OFF. */}
        <button
          type="button"
          role="switch"
          aria-checked={perfect}
          className="growth-switch"
          data-focus={perfectFocus(party, slot)}
          aria-label={`${student.label} 퍼펙트 적용`}
          onClick={() => {
            if (!perfect) forget(LOCKED);
            onPerfect(!perfect);
          }}
        >
          <span className="growth-switch-text" aria-hidden="true">
            {perfect ? 'ON' : 'OFF'}
          </span>
          <span className="growth-switch-knob" aria-hidden="true" />
        </button>
      </td>
      {GROUPS.flatMap((group) => group.columns.map((column, at) => cell(column, at === 0)))}
    </tr>
  );
}
