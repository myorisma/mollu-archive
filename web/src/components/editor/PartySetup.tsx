import { type MouseEvent, useId, useRef, useState } from 'react';
import type { Member, Party, Slot, StartHp, Student } from '../../api';
import { readStartHp } from '../../tactic/editor/cover';
import {
  clearMember,
  renameParty,
  setAssist,
  setMember,
  setStartHp,
  setStartSkills,
} from '../../tactic/editor/edit';
import type { FieldError } from '../../tactic/editor/fieldErrors';
import type { EditorField } from '../../tactic/editor/reasons';
import {
  assistBlocked,
  assistPickReason,
  ownPickReason,
  startSkillChoices,
} from '../../tactic/editor/rules';
import { partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { specSummary } from '../../tactic/spec';
import { RoleName } from '../GameIcons';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';
import { ChipPicker } from './ChipPicker';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';
import { type PickChoice, StudentPicker } from './StudentPicker';

const STRIKERS: readonly Slot[] = ['striker1', 'striker2', 'striker3', 'striker4'];
const SPECIALS: readonly Slot[] = ['special1', 'special2'];

const ROLE_WORDS = { striker: '스트라이커', special: '스페셜' } as const;

/** The data-focus key of a filled slot's button that opens the spec window. */
export const specFocus = (party: number, slot: Slot) => `spec-${party}-${slot}`;

/** The data-focus key of a slot: its remove button when filled, its pick button when empty. */
export const slotFocus = (party: number, slot: Slot) => `slot-${party}-${slot}`;

type Picking =
  | { kind: 'own'; slot: Slot }
  | { kind: 'assist' }
  | { kind: 'start'; index: number }
  | null;

/**
 * One party's setup (plan step 8, sections 3.5 and 4.8; direction.md 5.8 "파티 판"): its name, the
 * striker and special lines of slots, the assist, the start order in its two parts and the start
 * health. An empty slot opens the own-student picker, which leaves out the students the rules
 * would refuse there; the assist has its own picker. A broken rule shows under its line.
 */
export function PartySetup({ index, onRemove }: { index: number; onRemove?: () => void }) {
  const { content, edit, names, students, errors, announce, focusLater } = useEditor();
  const party = content.document.parties[index];
  const [picking, setPicking] = useState<Picking>(null);
  // The button that opened the picker, which takes the focus back when it closes without a pick.
  const opener = useRef<HTMLElement | null>(null);
  const open = (next: NonNullable<Picking>, event: MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    setPicking(next);
  };
  const nameId = useId();
  const assistHintId = useId();
  if (party === undefined) return null;
  const document = content.document;

  const errorsOf = (matches: (field: EditorField) => boolean) => errorsAt(errors, matches);
  const inLine = (field: EditorField, slots: readonly Slot[]) =>
    field.area === 'member' && field.party === index && slots.includes(field.slot);
  const lineErrors = (slots: readonly Slot[]) =>
    errorsOf((field) => inLine(field, slots) && !isSpec(field));
  // A spec value's field is in the student's window, so its line says whose it is.
  const specErrors = (slots: readonly Slot[]) => {
    const texts = errors.flatMap(({ field, text }: FieldError) => {
      if (field?.area !== 'member' || !isSpec(field) || !inLine(field, slots)) return [];
      const member = party.members.find((each) => each.slot === field.slot);
      return member ? [`${names.student(member.studentId).label} 스펙: ${text}`] : [];
    });
    return [...new Set(texts)];
  };
  const partyErrors = (which: 'name' | 'members' | 'startHp') =>
    errorsOf((field) => field.area === 'party' && field.party === index && field.field === which);

  const blocked = assistBlocked(document);
  const blockedName = blocked ? names.student(blocked.studentId).label : '';
  const emptySlot = (role: Student['role']) =>
    (role === 'striker' ? STRIKERS : SPECIALS).find(
      (slot) => !party.members.some((member) => member.slot === slot),
    );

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

  function remove(member: Member) {
    edit((now) => clearMember(now, index, member.slot));
    announce(`뺐습니다: ${names.student(member.studentId).label}`);
    focusLater(slotFocus(index, member.slot));
  }

  function pickerOf(open: NonNullable<Picking>) {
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
    if (open.kind === 'assist') {
      // A student in this party is off with the reason, not left out, as in the
      // own-student picker.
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
    const ids = startSkillChoices(party, open.index) ?? [];
    const choices = ids.flatMap((id) => students.filter((each) => each.id === id));
    return (
      <ChipPicker
        title={`시작 스킬 ${open.index + 1}번 고르기`}
        lead="이 파티의 구성원 가운데 다른 칸에 넣지 않은 학생이 나옵니다."
        students={choices}
        toNamed={toNamed}
        onPick={(student) => {
          edit((now) => setStartSkills(now, index, [...party.startSkills, student.id]));
          announce(`시작 스킬 ${open.index + 1}번: ${names.student(student.id).label}`);
          setPicking(null);
          focusLater(`start-${index}-${open.index}`);
        }}
        onClose={() => setPicking(null)}
        returnFocus={opener}
      />
    );
  }

  const line = (role: Student['role'], slots: readonly Slot[]) => {
    const labelId = `${nameId}-${role}`;
    const count = party.members.filter((member) => slots.includes(member.slot)).length;
    return (
      <div className="slot-group">
        <p id={labelId} className="small-label">
          <RoleName role={role} /> {count}
        </p>
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ul className="slots" role="list" aria-labelledby={labelId}>
          {slots.map((slot, at) => {
            const member = party.members.find((each) => each.slot === slot);
            return (
              <li key={slot}>
                {member ? (
                  <FilledSlot member={member} party={index} onRemove={() => remove(member)} />
                ) : (
                  <button
                    type="button"
                    className="slot is-empty"
                    data-focus={slotFocus(index, slot)}
                    aria-label={`${ROLE_WORDS[role]} ${at + 1}번 자리 고르기`}
                    onClick={(event) => open({ kind: 'own', slot }, event)}
                  >
                    고르기
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <FieldErrors texts={lineErrors(slots)} />
        <div className="spec-line-errors">
          <FieldErrors texts={specErrors(slots)} />
        </div>
      </div>
    );
  };

  return (
    <div className="party-setup">
      <div className="party-setup-row">
        <div className="field party-name">
          <label htmlFor={nameId}>파티 이름</label>
          <input
            className="party-name-input"
            id={nameId}
            value={party.name ?? ''}
            placeholder={`${index + 1}파티`}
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
      {line('striker', STRIKERS)}
      {line('special', SPECIALS)}
      <FieldErrors texts={partyErrors('members')} />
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
      <StartSkills
        index={index}
        party={party}
        onPick={(at, event) => open({ kind: 'start', index: at }, event)}
      />
      {picking && pickerOf(picking)}
    </div>
  );
}

const isSpec = (field: EditorField) => field.area === 'member' && field.field === 'spec';

/**
 * A student in their slot: the face and name are the button of the spec window (direction.md 5.8
 * "스펙 창"), with the read screen's one-line summary under the name, then "×". The button is
 * named by its content, as the read screen's names are, and not by an aria-label: the drawn form
 * number and the summary are not in "{label} 스펙 고치기" (WCAG 2.5.3, axe).
 */
function FilledSlot({
  member,
  party,
  onRemove,
}: {
  member: Member;
  party: number;
  onRemove: () => void;
}) {
  const { names, spec, openSpec } = useEditor();
  const student = names.student(member.studentId);
  const face = useFace(student.imageUrl);
  const summary = specSummary(member.spec);
  const assistId = useId();
  const summaryId = useId();
  const open = spec?.party === party && spec.slot === member.slot;
  const described = [member.assist && assistId, summary && summaryId].filter(Boolean).join(' ');
  return (
    <span className={open ? 'slot is-member is-open' : 'slot is-member'}>
      <button
        type="button"
        className="slot-open"
        data-focus={specFocus(party, member.slot)}
        aria-haspopup="dialog"
        aria-describedby={described || undefined}
        onClick={() => openSpec(party, member.slot)}
      >
        <StudentFace face={face} size={28} className="student-chip-image" formNo={student.formNo} />
        <span className="slot-open-text">
          <span className="slot-open-name">
            <StudentName
              name={student.name}
              role={student.role}
              formNo={student.formNo}
              fallback={face.src === null}
            />
            {member.assist && (
              <span className="assist-mark" aria-hidden="true">
                조력
              </span>
            )}
          </span>
          {summary && (
            <span className="slot-spec" aria-hidden="true">
              {summary.shown}
            </span>
          )}
        </span>{' '}
        <span className="visually-hidden">스펙 고치기</span>
      </button>
      {/* Outside the button, so they describe it and are no part of its name. */}
      {member.assist && (
        <span id={assistId} hidden>
          조력자
        </span>
      )}
      {summary && (
        <span id={summaryId} hidden>
          {summary.spoken}
        </span>
      )}
      <button
        type="button"
        className="slot-remove"
        data-focus={slotFocus(party, member.slot)}
        aria-label={`${student.label} 빼기`}
        onClick={onRemove}
      >
        <span aria-hidden="true">×</span>
      </button>
    </span>
  );
}

/** The start order: five slots in "시작할 때 손에" (1 to 3) and "다음 순서" (4, 5), then the start health. */
function StartSkills({
  index,
  party,
  onPick,
}: {
  index: number;
  party: Party;
  onPick: (at: number, event: MouseEvent<HTMLElement>) => void;
}) {
  const { edit, names, errors, announce, focusLater } = useEditor();
  const hpId = useId();
  const hpHintId = useId();
  const unitId = useId();
  const noMembersId = useId();
  const [hpText, setHpText] = useState(() => (party.startHp ? String(party.startHp.value) : ''));
  const [unit, setUnit] = useState<StartHp['unit']>(party.startHp?.unit ?? 'man');
  const hpWrong = readStartHp(hpText) === undefined;
  const texts = errorsAt(errors, (field) => field.area === 'startSkills' && field.party === index);
  const hpErrors = errorsAt(
    errors,
    (field) => field.area === 'party' && field.party === index && field.field === 'startHp',
  );

  function storeHp(text: string, nextUnit: StartHp['unit']) {
    const value = readStartHp(text);
    if (value === undefined) return;
    edit((now) => setStartHp(now, index, value === null ? null : { unit: nextUnit, value }));
  }

  const slot = (at: number) => {
    const id = party.startSkills[at];
    const number = <span className="start-number">{at + 1}</span>;
    if (id !== undefined) {
      const student = names.student(id);
      return (
        <span className="slot start-slot">
          {number}
          <StartFace id={id} />
          <button
            type="button"
            className="slot-remove"
            data-focus={`start-${index}-${at}`}
            aria-label={`시작 스킬 ${at + 1}번 ${student.label} 빼기`}
            onClick={() => {
              edit((now) =>
                setStartSkills(
                  now,
                  index,
                  party.startSkills.filter((_, each) => each !== at),
                ),
              );
              announce(`시작 스킬에서 뺐습니다: ${student.label}`);
              focusLater(`start-${index}-${Math.min(at, party.startSkills.length - 1)}`);
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        </span>
      );
    }
    if (at === party.startSkills.length) {
      const off = party.members.length === 0;
      return (
        <button
          type="button"
          className="slot is-empty start-slot"
          data-focus={`start-${index}-${at}`}
          // The name holds "2 고르기", what the button shows (WCAG 2.5.3).
          aria-label={`시작 스킬 ${at + 1} 고르기`}
          aria-disabled={off || undefined}
          aria-describedby={off ? noMembersId : undefined}
          onClick={(event) => {
            if (!off) onPick(at, event);
          }}
        >
          {number} 고르기
        </button>
      );
    }
    return (
      <span className="slot is-blank start-slot">
        {number}
        <span className="visually-hidden">빈 칸</span>
      </span>
    );
  };

  const part = (label: string, slots: number[]) => (
    <div className="slot-group">
      <p className="small-label">{label}</p>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ol className="start-order-slots" role="list" aria-label={`시작 스킬: ${label}`}>
        {slots.map((at) => (
          <li key={at}>{slot(at)}</li>
        ))}
      </ol>
    </div>
  );

  return (
    <div className="start-order">
      {part('시작 스킬: 시작할 때 손에', [0, 1, 2].slice(0, TACTIC_LIMITS.START_SKILLS_IN_HAND))}
      {part(
        '다음 순서',
        Array.from(
          { length: TACTIC_LIMITS.START_SKILLS - TACTIC_LIMITS.START_SKILLS_IN_HAND },
          (_, at) => at + TACTIC_LIMITS.START_SKILLS_IN_HAND,
        ),
      )}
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
      {party.members.length === 0 && (
        <p id={noMembersId} className="choice-why start-why">
          구성원을 넣으면 시작 스킬을 고를 수 있습니다.
        </p>
      )}
      <FieldErrors texts={texts} />
    </div>
  );
}

function StartFace({ id }: { id: number }) {
  const { names } = useEditor();
  const student = names.student(id);
  const face = useFace(student.imageUrl);
  return (
    <>
      <StudentFace face={face} size={28} className="student-chip-image" formNo={student.formNo} />
      <StudentName
        name={student.name}
        role={student.role}
        formNo={student.formNo}
        fallback={face.src === null}
      />
    </>
  );
}
