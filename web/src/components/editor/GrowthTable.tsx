import { useEffect, useId, useMemo, useState } from 'react';
import type { Member, MemberSpec, Slot } from '../../api';
import { SLOTS, setPerfect, setSpec, setSpecValues, undoPerfect } from '../../tactic/editor/edit';
import { SPEC_RANGES } from '../../tactic/editor/specRules';
import { partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { EQUIPMENT_PATHS, readSpec, type SpecPath } from '../../tactic/spec';
import { UndoIcon } from '../GameIcons';
import { NumText } from '../NumText';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';
import { useEditor } from './EditorContext';

/**
 * The data-focus key of a spec value's cell in the growth table: where "고칠 곳" and a refused
 * save's pointer go (direction.md 5.8 "성장 표"). The star cell holds the unique weapon's star too.
 */
export const cellFocus = (party: number, slot: Slot, path: SpecPath = 'star') =>
  `spec-${party}-${slot}-${path === 'weaponStar' ? 'star' : path}`;

/** How long "되돌리기" stays after turning "퍼펙트 적용" on (plan 3.4, direction.md 27). */
export const UNDO_MS = 10_000;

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
      { path: 'weaponLevel', head: '전용무기', name: '전용무기 레벨' },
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

const STAR_REASON = '5성부터 입력할 수 있습니다.';
const LOCKED_REASON = '퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.';
const NO_ITEM_REASON = '애용품이 없는 학생입니다.';

/**
 * The star cell's choices: "" none, "1" to "5" the star, "w1" to "w4" five stars and the weapon.
 */
const STAR_CHOICES: readonly { value: string; label: string }[] = [
  { value: '', label: '선택 안 함' },
  ...Array.from({ length: TACTIC_LIMITS.STAR_MAX - TACTIC_LIMITS.STAR_MIN + 1 }, (_, at) => {
    const star = TACTIC_LIMITS.STAR_MIN + at;
    return { value: String(star), label: `${star}성` };
  }),
  ...Array.from(
    { length: TACTIC_LIMITS.WEAPON_STAR_MAX - TACTIC_LIMITS.WEAPON_STAR_MIN + 1 },
    (_, at) => {
      const weapon = TACTIC_LIMITS.WEAPON_STAR_MIN + at;
      return { value: `w${weapon}`, label: `전무 ${weapon}` };
    },
  ),
];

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

type Undo = {
  slot: Slot;
  studentId: number;
  before: MemberSpec | null;
  hasItem: boolean;
  label: string;
};

/**
 * One party's "학생 상세 스펙" table (plan 3.3, 3.4; direction.md 5.8 "성장 표", 27): a row for each
 * member, the assist too, where every spec value is typed at once. Each value goes into the tactic
 * as it is picked or typed; one out of its range goes in too and says why at its cell, as the
 * editor's other live rules do, and the server refuses the save.
 *
 * The title row has "접기" / "펼치기": open at first, folded only the title row stays, and each
 * party keeps its own while the editor is open (the editor holds it, so "고칠 곳" can open it).
 * Each row has the "퍼펙트 적용" switch right after the student: on writes the 퍼펙트 values, marks
 * the member `perfect` (spec 6.3) and keeps those cells shut; "되돌리기" brings the row back for a
 * short while. Off keeps the values and opens the cells. The student and the switch stay at the
 * left while the table scrolls sideways.
 */
export function GrowthTable({ index }: { index: number }) {
  const { content, edit, names, students, focusLater, specFolded, setSpecFolded, locked } =
    useEditor();
  const party = content.document.parties[index];
  const headId = useId();
  const bodyId = useId();
  const reasonIds = useId();
  const [undo, setUndo] = useState<Undo | null>(null);
  const [said, setSaid] = useState('');
  const items = useMemo(
    () => new Map(students.map((student) => [student.id, student.hasUniqueItem])),
    [students],
  );

  useEffect(() => {
    if (undo === null) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  if (party === undefined || party.members.length === 0) return null;
  const name = partyName(party, index);
  const folded = specFolded(index);
  // A student the editor does not know is taken to have a unique item: the server judges it.
  const hasItem = (studentId: number) => items.get(studentId) ?? true;

  function switchPerfect(member: Member, on: boolean) {
    const label = names.student(member.studentId).label;
    const item = hasItem(member.studentId);
    edit((now) => setPerfect(now, index, member.slot, on, item));
    if (on) {
      setUndo({
        slot: member.slot,
        studentId: member.studentId,
        before: member.spec ?? null,
        hasItem: item,
        label,
      });
      setSaid(`${label}에 퍼펙트를 적용했습니다.`);
    } else {
      setUndo(null);
      setSaid(`${label}의 퍼펙트 적용을 껐습니다. 값은 그대로 두었습니다.`);
    }
  }

  function takeBack() {
    if (undo === null) return;
    const { slot, studentId, before, hasItem: item, label } = undo;
    edit((now) => {
      const there = now.document.parties[index]?.members.find((each) => each.slot === slot);
      if (there?.studentId !== studentId) return now;
      // Only what 퍼펙트 wrote goes back: 인연 and 능력 개방 typed since stay.
      return undoPerfect(now, index, slot, before, item);
    });
    setUndo(null);
    setSaid(`${label}의 퍼펙트 적용을 되돌렸습니다.`);
    focusLater(perfectFocus(index, slot));
  }

  const reasons = {
    star: `${reasonIds}-star`,
    item: `${reasonIds}-item`,
    locked: `${reasonIds}-locked`,
    equipment: (at: number) => `${reasonIds}-equipment-${at}`,
  };

  return (
    <div className={folded ? 'growth is-folded' : 'growth'}>
      <div className="growth-title" inert={locked || undefined}>
        <h3 id={headId}>{name} 학생 상세 스펙</h3>
        {!folded && (
          <p className="growth-hint">
            퍼펙트 적용을 켜면 성급·레벨·전용무기·스킬·장비·애용품이 최고값으로 잠깁니다.
          </p>
        )}
        <button
          type="button"
          className="growth-fold"
          aria-expanded={!folded}
          aria-controls={bodyId}
          onClick={() => setSpecFolded(index, !folded)}
        >
          {folded ? '펼치기' : '접기'}
        </button>
      </div>
      <div id={bodyId} className="growth-body" hidden={folded}>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset names each cell by its legend */}
        <div
          className="growth-scroll"
          role="group"
          aria-labelledby={headId}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to scroll the table
          tabIndex={0}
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
                  onSay={(text) => {
                    setSaid(text);
                    setUndo(null);
                  }}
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
        <span id={reasons.locked} hidden>
          {LOCKED_REASON}
        </span>
        {EQUIPMENT.slice(1).map((_, at) => (
          <span key={EQUIPMENT[at]} id={reasons.equipment(at + 1)} hidden>
            {at + 1}칸을 먼저 입력하세요.
          </span>
        ))}
        <p className="growth-note">
          점선 칸은 막힌 칸입니다. 전용무기와 능력 개방은 5성부터, 장비는 앞 칸부터 입력합니다. 빗금
          칸은 애용품이 없는 학생입니다.
        </p>
        {/* A polite live region, not role="status": it stays on the page, empty until a switch. */}
        <p className={said ? 'growth-status' : 'growth-status is-empty'} aria-live="polite">
          {said}
          {undo && (
            <>
              {' '}
              <button type="button" className="tool-button has-undo-icon" onClick={takeBack}>
                <UndoIcon />
                되돌리기
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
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
  onSay,
}: {
  party: number;
  member: Member;
  hasItem: boolean;
  reasons: Reasons;
  onPerfect: (on: boolean) => void;
  onSay: (text: string) => void;
}) {
  const { edit, names, errors } = useEditor();
  const student = names.student(member.studentId);
  const face = useFace(student.imageUrl);
  const ids = useId();
  // The texts typed that are not the value held: an emptied cell or one that is no number.
  const [drafts, setDrafts] = useState<Partial<Record<SpecPath, string>>>({});
  const { slot, spec } = member;
  const perfect = member.perfect === true;
  const locked = (path: SpecPath) =>
    perfect && LOCKED.includes(path) && (path !== 'uniqueItemTier' || hasItem);

  const value = (path: SpecPath) => readSpec(spec, path);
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
      } else setDrafts((now) => ({ ...now, [path]: '' }));
    } else if (isNumber(typed)) {
      store(path, Number(typed));
      forget([path]);
    } else setDrafts((now) => ({ ...now, [path]: typed }));
  }

  /** Takes out an emptied equipment slot with those behind it, and says which of those went. */
  function leave(path: SpecPath) {
    if (drafts[path] !== '' || value(path) === undefined) return;
    const gone = behind(path);
    store(path, null);
    forget([path, ...gone]);
    if (gone.length === 0) return;
    const slots = gone.map((each) => `${EQUIPMENT.indexOf(each) + 1}칸`).join(', ');
    onSay(`${student.label}: ${slots}도 비웠습니다.`);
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
    // Lowered below 5: the values that open at 5 go, and it is said (plan 3.3, AI 판단).
    const cleared = low ? FROM_FIVE.filter((path) => value(path) !== undefined) : [];
    edit((now) =>
      setSpecValues(now, party, slot, [
        ['star', star],
        ['weaponStar', null],
        ...(low ? FROM_FIVE.map((path) => [path, null] as const) : []),
      ]),
    );
    if (low) forget(FROM_FIVE);
    if (cleared.length > 0) {
      onSay(`${student.label}: 5성 아래라 전용무기 레벨과 능력 개방 값을 비웠습니다.`);
    }
  }

  const low = lowStar(spec);
  const starErrors = errorsOf(['star', 'weaponStar']);
  const starId = `${ids}-star`;

  const cell = (column: Column, first: boolean) => {
    const { path } = column;
    const className = first ? 'growth-group' : undefined;
    if (path === 'star') {
      const wrong = starErrors.length > 0 ? `${starId}-error` : undefined;
      const shut = locked('star');
      const chosen = starChoice(spec);
      // A shut star cell stays focusable and described, like the shut inputs, but cannot change
      // and does not open: it holds only the chosen choice, and the press and the keys that open
      // a list are stopped (Chromium, Firefox and WebKit open a select on these).
      // A tap is stopped at its end, before the press the browser makes from it: a phone opens its
      // picker from the tap itself (iOS on the focus the tap gives), which stopping the press does
      // not reach. So a tap gives no focus either; the keyboard still reaches the cell. React adds
      // the touch end listener as not passive, so the stop holds. A swipe that scrolls the table
      // ends with a touch end that cannot be stopped, so scrolling is untouched.
      const choices = shut
        ? STAR_CHOICES.filter((choice) => choice.value === chosen)
        : STAR_CHOICES;
      return (
        <td key={path} className={className}>
          <select
            className={shut ? 'growth-star is-locked' : 'growth-star'}
            data-focus={cellFocus(party, slot, 'star')}
            aria-label={`${student.label} ${column.name}`}
            aria-invalid={wrong ? true : undefined}
            aria-disabled={shut || undefined}
            aria-describedby={
              [wrong, shut ? reasons.locked : undefined].filter(Boolean).join(' ') || undefined
            }
            value={chosen}
            onChange={(event) => {
              if (!shut) pickStar(event.target.value);
            }}
            onMouseDown={
              shut
                ? (event) => {
                    event.preventDefault();
                    event.currentTarget.focus();
                  }
                : undefined
            }
            onTouchEnd={shut ? (event) => event.preventDefault() : undefined}
            onKeyDown={
              shut
                ? (event) => {
                    if (event.key === 'Tab' || event.ctrlKey || event.metaKey) return;
                    event.preventDefault();
                  }
                : undefined
            }
          >
            {choices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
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
    const problems =
      typed !== '' && !isNumber(typed) ? ['숫자만 입력해 주세요.'] : errorsOf([path]);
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
          <StudentName
            name={student.name}
            role={student.role}
            formNo={student.formNo}
            fallback={face.src === null}
          />
          {member.assist && <span className="growth-assist">조력자</span>}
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
