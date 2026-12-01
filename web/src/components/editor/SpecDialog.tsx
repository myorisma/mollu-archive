import { type ReactNode, useId, useState } from 'react';
import type { Member, Slot } from '../../api';
import { clearSpec, setSpec } from '../../tactic/editor/edit';
import { SPEC_RANGES } from '../../tactic/editor/specRules';
import { EQUIPMENT_PATHS, readSpec, SPEC_PATHS, type SpecPath } from '../../tactic/spec';
import { Dialog } from '../Dialog';
import { StudentFace, useFace } from '../StudentFace';
import { Choices } from './Choices';
import { useEditor } from './EditorContext';

/** The values picked from a few; the others are typed. */
type Picked = 'star' | 'weaponStar' | 'uniqueItemTier';

const PICKED: readonly SpecPath[] = ['star', 'weaponStar', 'uniqueItemTier'];
const TYPED = SPEC_PATHS.filter((path) => !PICKED.includes(path));
const EQUIPMENT: readonly SpecPath[] = EQUIPMENT_PATHS;

type Texts = Partial<Record<SpecPath, string>>;

function textsOf(member: Member | undefined): Texts {
  return Object.fromEntries(
    TYPED.map((path) => [path, String(readSpec(member?.spec, path) ?? '')]),
  );
}

const isNumber = (text: string) => /^\d+$/.test(text);

/**
 * The spec window of one member (plan step 9, 4.5; direction.md 5.8 "스펙 창"). Every value is
 * optional, and goes into the tactic as it is picked or typed: there is no "적용". A value outside
 * its range goes in too, and shows why under its field, as the editor's other live rules do; the
 * server refuses the save. A typed text that is no whole number stays in its field alone.
 *
 * The equipment is written from the front (spec 6.3). Emptying a slot empties those behind it: at
 * once when nothing is behind, else when the field is left or the window closes, so that typing a
 * new number over an old one does not take the others with it.
 */
export function SpecDialog({
  party,
  slot,
  focus,
  onClose,
}: {
  party: number;
  slot: Slot;
  /** The value that takes the focus first: the one "고칠 곳" goes to. */
  focus?: SpecPath;
  onClose: () => void;
}) {
  const { content, edit, names, errors, announce } = useEditor();
  const member = content.document.parties[party]?.members.find((each) => each.slot === slot);
  const student = names.student(member?.studentId ?? 0);
  const face = useFace(student.imageUrl);
  const [texts, setTexts] = useState(() => textsOf(member));
  const [said, setSaid] = useState('');
  const ids = useId();
  // Fixed at the first render: the window's focus moves once.
  const [initialFocus] = useState(() => (focus ? `[data-spec="${focus}"] input` : 'input:checked'));
  if (member === undefined) return null;

  const value = (path: SpecPath) => readSpec(member.spec, path);
  const store = (path: SpecPath, next: number | null) =>
    edit((now) => setSpec(now, party, slot, path, next));
  const errorOf = (path: SpecPath) =>
    errors.find(
      ({ field }) =>
        field?.area === 'member' &&
        field.party === party &&
        field.slot === slot &&
        field.spec === path,
    )?.text;

  /** The equipment slots behind [path] that have a value. */
  const behind = (path: SpecPath) => {
    const at = EQUIPMENT.indexOf(path);
    return at < 0 ? [] : EQUIPMENT.slice(at + 1).filter((each) => value(each) !== undefined);
  };

  function type(path: SpecPath, text: string) {
    setTexts((now) => ({ ...now, [path]: text }));
    if (text === '') {
      if (behind(path).length === 0) store(path, null);
    } else if (isNumber(text)) store(path, Number(text));
  }

  /** Takes out an emptied equipment slot with those behind it, and says which of those went. */
  function leave(path: SpecPath, say: (text: string) => void) {
    if (texts[path] !== '' || value(path) === undefined) return;
    const gone = behind(path);
    store(path, null);
    if (gone.length === 0) return;
    setTexts((now) => ({ ...now, ...Object.fromEntries(gone.map((each) => [each, ''])) }));
    const slots = gone.map((each) => `${EQUIPMENT.indexOf(each) + 1}칸`).join(', ');
    say(`${slots}도 비웠습니다.`);
  }

  function close() {
    // Esc or "닫기" with an emptied slot that was not left yet. The window's own live region goes
    // with it, so the editor's says it.
    const emptied = EQUIPMENT.find((path) => texts[path] === '' && value(path) !== undefined);
    if (emptied) leave(emptied, announce);
    onClose();
  }

  function clear() {
    edit((now) => clearSpec(now, party, slot));
    setTexts(textsOf(undefined));
    setSaid('스펙을 모두 지웠습니다.');
  }

  const picked = (path: Picked, legend: string, unit: string) => {
    const { min, max } = SPEC_RANGES[path];
    const error = errorOf(path);
    const numbers = Array.from({ length: max - min + 1 }, (_, at) => String(min + at));
    return (
      <div data-spec={path}>
        <Choices
          legend={legend}
          name={`${ids}-${path}`}
          choices={[
            { value: '', label: '고르지 않음' },
            ...numbers.map((each) => ({ value: each, label: `${each}${unit}` })),
          ]}
          value={String(value(path) ?? '')}
          onChange={(next) => store(path, next === '' ? null : Number(next))}
        />
        {error && <p className="field-error">{error}</p>}
      </div>
    );
  };

  const typed = (path: SpecPath, label: string) => {
    const { min, max } = SPEC_RANGES[path];
    const text = texts[path] ?? '';
    const at = EQUIPMENT.indexOf(path);
    const front = at > 0 ? EQUIPMENT[at - 1] : undefined;
    const off = front !== undefined && (value(front) === undefined || texts[front] === '');
    const error = text !== '' && !isNumber(text) ? '숫자만 적어 주세요.' : errorOf(path);
    const id = `${ids}-${path}`;
    const wrong = error ? `${id}-error` : undefined;
    const why = off ? `${id}-why` : undefined;
    return (
      <div className="field spec-number" data-spec={path} key={path}>
        <label htmlFor={id}>
          {label}{' '}
          <span className="spec-range">
            {min}~{max}
          </span>
        </label>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          value={text}
          readOnly={off}
          aria-disabled={off || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={[wrong, why].filter(Boolean).join(' ') || undefined}
          onChange={(event) => type(path, event.target.value.trim())}
          onBlur={() => leave(path, setSaid)}
        />
        {error && (
          <p id={wrong} className="field-error">
            {error}
          </p>
        )}
        {off && (
          <p id={why} className="spec-why">
            {at}칸을 먼저 적으세요.
          </p>
        )}
      </div>
    );
  };

  const group = (legend: string, children: ReactNode) => (
    <fieldset className="spec-group">
      <legend>{legend}</legend>
      <div className="spec-row">{children}</div>
    </fieldset>
  );

  return (
    <Dialog
      title={
        <span className="spec-title">
          <StudentFace face={face} size={28} className="spec-face" formNo={student.formNo} />
          {student.label} 스펙
        </span>
      }
      onClose={close}
      className="spec-dialog"
      initialFocus={initialFocus}
    >
      <p className="hint">
        모두 비워 둘 수 있습니다. 고친 값은 바로 택틱에 들어가고 저장할 때 함께 저장됩니다.
      </p>
      {group(
        '성장',
        <>
          <div className="spec-full">{picked('star', '성급', '성')}</div>
          {picked('weaponStar', '전용무기', '성')}
          {typed('weaponLevel', '전용무기 레벨')}
        </>,
      )}
      {group(
        '스킬 레벨',
        <>
          {typed('skills.ex', 'EX')}
          {typed('skills.basic', '기본')}
          {typed('skills.enhanced', '강화')}
          {typed('skills.sub', '서브')}
        </>,
      )}
      {group(
        '장비 티어',
        EQUIPMENT.map((path, at) => typed(path, `${at + 1}칸`)),
      )}
      {group(
        '그 밖',
        <>
          {picked('uniqueItemTier', '애용품', '단계')}
          {typed('bondRank', '인연 랭크')}
        </>,
      )}
      {group(
        '능력 개방',
        <>
          {typed('potential.maxHp', '최대 체력')}
          {typed('potential.attack', '공격력')}
          {typed('potential.healing', '치유력')}
        </>,
      )}
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
      <p className="dialog-actions">
        <button type="button" className="tool-button" onClick={clear}>
          스펙 모두 지우기
        </button>
        <button type="button" className="primary-button" onClick={close}>
          닫기
        </button>
      </p>
    </Dialog>
  );
}
