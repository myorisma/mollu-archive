import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Member, Party, Slot, StartHp, Student } from '../../api';
import { readStartHp } from '../../tactic/editor/cover';
import {
  clearMember,
  renameParty,
  restoreMember,
  setAssist,
  setMember,
  setStartHp,
  setStartSkills,
  switchForm,
} from '../../tactic/editor/edit';
import type { EditorField } from '../../tactic/editor/reasons';
import { assistBlocked, assistPickReason, ownPickReason } from '../../tactic/editor/rules';
import { defaultPartyName, partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { objectOf, towards } from '../../tactic/particles';
import { RoleName } from '../GameIcons';
import { FormationCard, FormPlate, pickText } from '../tactic/FormationCard';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';
import { GrowthTable, UNDO_MS } from './GrowthTable';
import { SkillRow } from './SkillRow';
import { type PickChoice, StudentPicker } from './StudentPicker';

const STRIKERS: readonly Slot[] = ['striker1', 'striker2', 'striker3', 'striker4'];
const SPECIALS: readonly Slot[] = ['special1', 'special2'];

const ROLE_WORDS = { striker: '스트라이커', special: '스페셜' } as const;

/** The data-focus key of a slot: its card when filled, its "EMPTY" when empty. */
export const slotFocus = (party: number, slot: Slot) => `slot-${party}-${slot}`;

/** The data-focus key of a member's form button. */
export const formFocus = (party: number, slot: Slot) => `form-${party}-${slot}`;

/** The data-focus key of the start-skill mode's toggle. */
export const skillToggleFocus = (party: number) => `skill-toggle-${party}`;

type Picking = { kind: 'own'; slot: Slot } | { kind: 'assist' } | null;

/** What "되돌리기" puts back after a card was pressed out: the member and the start order. */
type Removed = { member: Member; startSkills: readonly number[]; label: string };

/**
 * One party's setup (plan 3.2b, 3.4b; direction.md 5.8 "파티 판", "편성 카드"): its name, the
 * striker and special lines of formation cards, the assist, the "선택된 스킬 카드" row with the
 * start-skill mode's toggle, and the start health. Pressing a card takes the student out, with
 * "되돌리기" for a while; with the mode on it picks the student for the start skills instead. An
 * empty slot ("EMPTY") opens the own-student picker, which leaves out the students the rules
 * would refuse there; the assist has its own picker. A broken rule shows under its line. With
 * [growth], the party's growth table comes last (direction.md 5.8 "성장 표"), where the specs are
 * typed and their errors show.
 */
export function PartySetup({
  index,
  onRemove,
  growth = false,
}: {
  index: number;
  onRemove?: () => void;
  growth?: boolean;
}) {
  const { content, edit, names, students, errors, announce, focusLater } = useEditor();
  const party = content.document.parties[index];
  const [picking, setPicking] = useState<Picking>(null);
  const [picks, setPicks] = useState(false);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [said, setSaid] = useState('');
  // The button that opened the picker, which takes the focus back when it closes without a pick.
  const opener = useRef<HTMLElement | null>(null);
  const open = (next: NonNullable<Picking>, event: MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setPicking(next);
  };
  const nameId = useId();
  const assistHintId = useId();
  const bandId = useId();
  const orderIds = useId();
  const noMembersId = useId();
  const byId = useMemo(() => new Map(students.map((each) => [each.id, each])), [students]);

  useEffect(() => {
    if (removed === null) return;
    const timer = setTimeout(() => setRemoved(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [removed]);

  if (party === undefined) return null;
  const document = content.document;
  const noMembers = party.members.length === 0;

  const errorsOf = (matches: (field: EditorField) => boolean) => errorsAt(errors, matches);
  const inLine = (field: EditorField, slots: readonly Slot[]) =>
    field.area === 'member' && field.party === index && slots.includes(field.slot);
  // A spec value's error shows at its cell in the growth table.
  const lineErrors = (slots: readonly Slot[]) =>
    errorsOf((field) => inLine(field, slots) && !isSpec(field));
  const partyErrors = (which: 'name' | 'members') =>
    errorsOf((field) => field.area === 'party' && field.party === index && field.field === which);
  const startErrors = errorsOf((field) => field.area === 'startSkills' && field.party === index);

  const blocked = assistBlocked(document);
  const blockedName = blocked ? names.student(blocked.studentId).label : '';
  const emptySlot = (role: Student['role']) =>
    (role === 'striker' ? STRIKERS : SPECIALS).find(
      (slot) => !party.members.some((member) => member.slot === slot),
    );

  function say(text: string) {
    setRemoved(null);
    setSaid(text);
  }

  function pickOwn(slot: Slot, student: Student) {
    edit((now) => setMember(now, index, slot, student.id));
    announce(`넣었습니다: ${names.student(student.id).label}`);
    setPicking(null);
    focusLater(slotFocus(index, slot));
  }

  function pickAssist(student: Student) {
    const slot = emptySlot(student.role);
    if (slot === undefined) return;
    edit((now) => setAssist(now, index, slot, student.id));
    announce(`조력자로 넣었습니다: ${names.student(student.id).label}`);
    setPicking(null);
    focusLater(slotFocus(index, slot));
  }

  /** The card pressed with the mode off: out at once, its start skill too, its blocks stay. */
  function remove(member: Member) {
    if (party === undefined) return;
    const label = names.student(member.studentId).label;
    edit((now) => clearMember(now, index, member.slot));
    setRemoved({ member, startSkills: party.startSkills, label });
    setSaid(`${objectOf(label)} 뺐습니다.`);
    focusLater(slotFocus(index, member.slot));
  }

  function takeBack() {
    if (removed === null) return;
    const { member, startSkills, label } = removed;
    edit((now) => restoreMember(now, index, member, startSkills));
    setRemoved(null);
    setSaid(`${objectOf(label)} 되돌렸습니다.`);
    focusLater(slotFocus(index, member.slot));
  }

  /** The card pressed with the mode on: picked at the end, or taken out of the start order. */
  function pick(member: Member) {
    if (party === undefined) return;
    const id = member.studentId;
    const label = names.student(id).label;
    const at = party.startSkills.indexOf(id);
    if (at >= 0) {
      edit((now) =>
        setStartSkills(
          now,
          index,
          party.startSkills.filter((each) => each !== id),
        ),
      );
      say(`${objectOf(label)} 시작 스킬에서 뺐습니다.`);
    } else if (party.startSkills.length >= TACTIC_LIMITS.START_SKILLS) {
      say('다섯 명을 다 골랐습니다. 하나를 빼고 고르세요.');
    } else {
      edit((now) => setStartSkills(now, index, [...party.startSkills, id]));
      say(`${label}: 시작 스킬 ${party.startSkills.length + 1}번.`);
    }
  }

  /** The other form of [member]'s student, and why it cannot be switched to, if it cannot. */
  function otherForm(member: Member): { id: number | null; off: string | null } {
    if (party === undefined) return { id: null, off: null };
    const id = byId.get(member.studentId)?.linkedStudentId ?? null;
    if (id === null || !byId.has(id)) return { id: null, off: '다른 폼이 학생 목록에 없습니다.' };
    if (party.members.some((each) => each.studentId === id)) {
      return { id, off: '다른 폼이 이미 이 파티에 있습니다.' };
    }
    return { id, off: null };
  }

  function changeForm(member: Member) {
    const { id, off } = otherForm(member);
    if (off !== null || id === null) {
      say(off ?? '');
      return;
    }
    edit((now) => switchForm(now, index, member.slot, id));
    say(`${towards(names.student(id).label)} 바꿨습니다.`);
    focusLater(formFocus(index, member.slot));
  }

  function toggleMode() {
    if (noMembers) return;
    setPicks(!picks);
    setRemoved(null);
    setSaid(
      picks
        ? '시작 스킬 고르기를 껐습니다. 카드를 누르면 편성에서 뺍니다.'
        : '시작 스킬 고르기를 켰습니다. 카드를 누르면 시작 스킬로 고릅니다.',
    );
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !picks) return;
    // Esc ends the mode first; a window around the board closes on the next one.
    event.preventDefault();
    event.stopPropagation();
    setPicks(false);
    setSaid('시작 스킬 고르기를 껐습니다. 카드를 누르면 편성에서 뺍니다.');
  }

  function pickerOf(open: NonNullable<Picking>) {
    if (party === undefined) return null;
    const toNamed = (student: Student) => names.student(student.id);
    if (open.kind === 'own') {
      const role = open.slot.startsWith('striker') ? 'striker' : 'special';
      // A student in this party or another is off with where it is, not left out: a search that
      // finds no one would not say why (direction.md 5.8 "어느 창이 쓰나").
      // A student of the other role is still left out.
      const choices: PickChoice[] = students
        .filter((student) => student.role === role)
        .map((student) => ({ student, off: ownPickReason(document, index, student.id) }));
      return (
        <StudentPicker
          title={`${partyName(party, index)} ${ROLE_WORDS[role]} 고르기`}
          lead={`${ROLE_WORDS[role]}만 나옵니다. 조력자는 '조력자 넣기'로 따로 넣습니다.`}
          choices={choices}
          toNamed={toNamed}
          onPick={(student) => pickOwn(open.slot, student)}
          onClose={() => setPicking(null)}
          returnFocus={opener}
        />
      );
    }
    // A student in this party is off with the reason, not left out, as in the own-student picker.
    const choices: PickChoice[] = students.map((student) => ({
      student,
      off:
        assistPickReason(document, index, student.id) ??
        (emptySlot(student.role) === undefined
          ? `${ROLE_WORDS[student.role]} 줄이 찼습니다. 한 명을 빼면 고를 수 있습니다.`
          : undefined),
    }));
    return (
      <StudentPicker
        title={`${partyName(party, index)} 조력자 고르기`}
        lead="다른 파티의 내 학생도 조력자로 빌릴 수 있습니다."
        choices={choices}
        toNamed={toNamed}
        onPick={pickAssist}
        onClose={() => setPicking(null)}
        returnFocus={opener}
      />
    );
  }

  const card = (member: Member) => {
    const student = names.student(member.studentId);
    const at = party.startSkills.indexOf(member.studentId);
    const orderId = `${orderIds}-${member.slot}`;
    const linked = byId.get(member.studentId)?.linkedStudentId ?? null;
    const form =
      linked === null ? undefined : (
        <button
          type="button"
          className="form-switch"
          data-focus={formFocus(index, member.slot)}
          // The name without "폼 n": the button says the form at its end.
          aria-label={`${student.name} 폼 바꾸기${student.formNo === null ? '' : `, 지금 ${student.formNo}번`}`}
          aria-disabled={otherForm(member).off !== null || undefined}
          onClick={() => changeForm(member)}
        >
          <FormPlate formNo={student.formNo} />
        </button>
      );
    return (
      <>
        <FormationCard
          student={student}
          spec={member.spec}
          assist={member.assist}
          pick={at >= 0 ? at : null}
          form={form}
          press={
            picks
              ? {
                  label: `${student.label} 시작 스킬`,
                  pressed: at >= 0,
                  describedBy: at >= 0 ? orderId : undefined,
                  focusKey: slotFocus(index, member.slot),
                  onPress: () => pick(member),
                }
              : {
                  label: `${student.label} 빼기`,
                  focusKey: slotFocus(index, member.slot),
                  onPress: () => remove(member),
                }
          }
        />
        {picks && at >= 0 && (
          <span id={orderId} hidden>
            {pickText(at)}
          </span>
        )}
      </>
    );
  };

  const line = (role: Student['role'], slots: readonly Slot[]) => {
    const labelId = `${nameId}-${role}`;
    return (
      <div className={`fgroup is-${role}`}>
        <p id={labelId} className="fgroup-head">
          <RoleName role={role} />
        </p>
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ul className="fcards" role="list" aria-labelledby={labelId}>
          {slots.map((slot, at) => {
            const member = party.members.find((each) => each.slot === slot);
            return (
              <li key={slot}>
                {member ? (
                  card(member)
                ) : (
                  <button
                    type="button"
                    className="fcard-empty"
                    data-focus={slotFocus(index, slot)}
                    // The name starts with what the slot shows (WCAG 2.5.3) and says which it is.
                    aria-label={`EMPTY, ${ROLE_WORDS[role]} ${at + 1}번 빈 자리 고르기`}
                    onClick={(event) => open({ kind: 'own', slot }, event)}
                  >
                    <span className="fcard-empty-box" aria-hidden="true">
                      <span lang="en">EMPTY</span>
                    </span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <FieldErrors texts={lineErrors(slots)} />
      </div>
    );
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc from the cards inside ends the mode
    <div className="party-setup" onKeyDown={keyDown}>
      <div className="party-setup-row">
        <div className="field party-name">
          <label htmlFor={nameId}>파티 이름</label>
          <input
            className="party-name-input"
            id={nameId}
            value={party.name ?? ''}
            placeholder={defaultPartyName(index)}
            maxLength={TACTIC_LIMITS.PARTY_NAME * 2}
            onChange={(event) => edit((now) => renameParty(now, index, event.target.value))}
          />
          <FieldErrors texts={partyErrors('name')} />
        </div>
        {onRemove && (
          <button type="button" className="tool-button danger party-remove" onClick={onRemove}>
            <span aria-hidden="true">×</span> 파티 지우기
          </button>
        )}
      </div>
      <div className={picks ? 'fboard is-picking' : 'fboard'}>
        {line('striker', STRIKERS)}
        {line('special', SPECIALS)}
      </div>
      <FieldErrors texts={partyErrors('members')} />
      {/* A polite live region, not role="status": it stays on the page, empty until a card is pressed. */}
      <div className="party-status" aria-live="polite">
        {said}
        {removed && (
          <>
            {' '}
            <button type="button" className="tool-button" onClick={takeBack}>
              되돌리기
            </button>
          </>
        )}
      </div>
      <div className="assist-row">
        <button
          type="button"
          className="tool-button"
          aria-disabled={blocked ? true : undefined}
          aria-describedby={assistHintId}
          onClick={(event) => {
            if (!blocked) open({ kind: 'assist' }, event);
          }}
        >
          조력자 넣기
        </button>
        <span id={assistHintId} className="choice-why">
          {blocked ? `조력자는 택틱에 한 명입니다(${blockedName}). ` : ''}
          조력자는 역할에 맞는 줄(스트라이커·스페셜)의 빈 자리에 들어갑니다.
        </span>
      </div>
      <div className="skill-area">
        <div className="skill-band-row">
          <button
            type="button"
            className="skill-toggle"
            data-focus={skillToggleFocus(index)}
            aria-label="시작 스킬 고르기"
            aria-pressed={picks}
            aria-disabled={noMembers || undefined}
            aria-describedby={noMembers ? noMembersId : undefined}
            onClick={toggleMode}
          >
            <StartSkillIcon />
          </button>
          <p id={bandId} className="skill-band">
            <span>
              {picks ? '시작 스킬 고르는 중' : '선택된 스킬 카드'} · {party.startSkills.length}/
              {TACTIC_LIMITS.START_SKILLS}
            </span>
          </p>
        </div>
        {noMembers ? (
          <p id={noMembersId} className="choice-why start-why">
            구성원을 넣으면 시작 스킬을 고를 수 있습니다.
          </p>
        ) : (
          picks && (
            <p className="skill-hint">
              위 카드를 누르면 시작 스킬로 고르고, 다시 누르면 뺍니다. Esc나 단추로 끕니다.
            </p>
          )
        )}
        <SkillRow index={index} labelledBy={bandId} onSay={say} />
        <FieldErrors texts={startErrors} />
      </div>
      <StartHpField index={index} party={party} />
      {growth && <GrowthTable index={index} />}
      {picking && pickerOf(picking)}
    </div>
  );
}

const isSpec = (field: EditorField) => field.area === 'member' && field.field === 'spec';

/**
 * The start-skill mode's picture until the game's icon comes: cards fanned out, the front one with
 * "✓" (plan 3.4b). The same picture on and off; the button's pressed look tells them apart.
 */
function StartSkillIcon() {
  return (
    <svg className="skill-toggle-icon" viewBox="0 0 34 34" aria-hidden="true">
      <rect
        x="3.5"
        y="8"
        width="12"
        height="19"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        transform="rotate(-10 9.5 17.5)"
      />
      <rect
        x="9"
        y="6.5"
        width="12"
        height="20"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <rect x="14.5" y="5" width="15" height="23" rx="2.5" fill="currentColor" />
      <path
        className="skill-toggle-tick"
        d="M18 16.5l3.2 3.2L26.5 13"
        fill="none"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The boss's health when the party goes in. */
function StartHpField({ index, party }: { index: number; party: Party }) {
  const { edit, errors } = useEditor();
  const hpId = useId();
  const hpHintId = useId();
  const unitId = useId();
  const [hpText, setHpText] = useState(() => (party.startHp ? String(party.startHp.value) : ''));
  const [unit, setUnit] = useState<StartHp['unit']>(party.startHp?.unit ?? 'man');
  const hpWrong = readStartHp(hpText) === undefined;
  const hpErrors = errorsAt(
    errors,
    (field) => field.area === 'party' && field.party === index && field.field === 'startHp',
  );

  function storeHp(text: string, nextUnit: StartHp['unit']) {
    const value = readStartHp(text);
    if (value === undefined) return;
    edit((now) => setStartHp(now, index, value === null ? null : { unit: nextUnit, value }));
  }

  return (
    <div className="start-order">
      <div className="field start-hp">
        <label htmlFor={hpId}>시작 체력</label>
        <span className="start-hp-inputs">
          <input
            className="start-hp-input"
            id={hpId}
            inputMode="decimal"
            value={hpText}
            placeholder="예: 3800"
            aria-invalid={hpWrong || hpErrors.length > 0 || undefined}
            aria-describedby={hpHintId}
            onChange={(event) => {
              setHpText(event.target.value);
              storeHp(event.target.value, unit);
            }}
          />
          <label htmlFor={unitId} className="visually-hidden">
            시작 체력 단위
          </label>
          <select
            id={unitId}
            value={unit}
            onChange={(event) => {
              const next = event.target.value as StartHp['unit'];
              setUnit(next);
              storeHp(hpText, next);
            }}
          >
            <option value="man">만</option>
            <option value="bar">줄</option>
          </select>
        </span>
        <p id={hpHintId} className={hpWrong ? 'hint error' : 'hint'}>
          {hpWrong
            ? '0 이상의 숫자를 적어 주세요. 소수점 아래는 세 자리까지입니다.'
            : '비워 두면 적지 않습니다.'}
        </p>
        <FieldErrors texts={hpErrors} />
      </div>
    </div>
  );
}
