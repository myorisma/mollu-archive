import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Member, Party, Slot, StartHp, Student, TacticContent } from '../../api';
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
import { defaultPartyName, partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { objectOf, towards } from '../../tactic/particles';
import { shownSpec } from '../../tactic/spec';
import { useGameButton } from '../GameButton';
import { RoleName, UndoIcon } from '../GameIcons';
import { PencilIcon } from '../icons';
import { FormationCard, FormPlate, pickText } from '../tactic/FormationCard';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';
import { GrowthTable } from './GrowthTable';
import { SkillRow, skillToggleFocus } from './SkillRow';
import {
  addSearchFocus,
  nextEmpty,
  SLOTS,
  SPECIALS,
  STRIKERS,
  StudentAddPanel,
  slotWords,
} from './StudentAddPanel';

const ROLE_WORDS = { striker: '스트라이커', special: '스페셜' } as const;

/** The data-focus key of a slot: its card when filled, its "EMPTY" when empty. */
export const slotFocus = (party: number, slot: Slot) => `slot-${party}-${slot}`;

/** The data-focus key of a member's form button. */
export const formFocus = (party: number, slot: Slot) => `form-${party}-${slot}`;

/**
 * The student add panel while it is open (plan 3.2c): the [target] slot, the slot it was opened
 * from, the last slot a student went in, and its status line.
 */
type Adding = { target: Slot; from: Slot; placed: Slot | null; said: string };

/** What "되돌리기" puts back after a card was pressed out: the member and the start order. */
type Removed = { member: Member; startSkills: readonly number[]; label: string };

/**
 * The party notice (direction.md 29.4): its words, the removal "되돌리기" takes back if any, and
 * the party as the notice left it. Any other change of that party is the next action, and the
 * notice goes with it.
 */
type Notice = { text: string; removed: Removed | null; party: Party | undefined };

/**
 * One party's setup (plan 3.2b, 3.2c, 3.4b; direction.md 5.8 "파티 판", "편성 카드"): its name,
 * the striker and special lines of formation cards, the "학생 편성" panel under them, the
 * "시작 스킬 순서" row with the start-skill mode's toggle, and the start health. An empty slot
 * ("EMPTY") opens the panel with that slot as its target; the panel puts students in one after
 * another, the assist too (Shift+Enter), and leaves out the students the rules would refuse there.
 * It never opens by itself, and it closes whenever every slot is filled (direction.md 27).
 * Pressing a card takes the student out, with "되돌리기" in the party notice until the next action
 * in the party (direction.md 29.4); with the mode on it picks the student for the start skills
 * instead. A broken rule shows under its line. With [growth], the
 * party's "학생 상세 스펙" table follows (direction.md 5.8 "성장 표", 27), where the specs are typed
 * and their errors show, and the start HP comes last. The panel closes when the party is not
 * [shown] (another party's tab).
 */
export function PartySetup({
  index,
  onRemove,
  growth = false,
  shown = true,
}: {
  index: number;
  onRemove?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  growth?: boolean;
  shown?: boolean;
}) {
  const { content, edit, names, students, errors, focusLater, locked } = useEditor();
  const party = content.document.parties[index];
  const [adding, setAdding] = useState<Adding | null>(null);
  const [picks, setPicks] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const nameId = useId();
  const bandId = useId();
  const orderIds = useId();
  const noMembersId = useId();
  // The white secondary of the game's family, compact, at the notice's right end (29.4).
  const undoLook = useGameButton('sub', { className: 'is-compact party-undo' });
  // Whether the focus is on "되돌리기", so it is not lost to the page when the notice goes.
  const undoFocused = useRef(false);
  const byId = useMemo(() => new Map(students.map((each) => [each.id, each])), [students]);

  // "되돌리기" gone under the focus (실행 취소 by Ctrl+Z, or any next action): the focus moves to
  // the next control, the start-skill toggle, which is always there and shows its ring.
  useEffect(() => {
    if (notice?.removed || !undoFocused.current) return;
    undoFocused.current = false;
    focusLater(skillToggleFocus(index));
  }, [notice, focusLater, index]);

  // Another party's tab closes the panel (plan 3.2c).
  if (!shown && adding !== null) setAdding(null);
  // The next action in this party, here or anywhere (a step, the growth table, 실행 취소): the
  // notice and its "되돌리기" go; there is no timer (direction.md 29.4, WCAG 2.2.1).
  if (notice !== null && notice.party !== party) setNotice(null);

  // Safari leaves the focus on the page after a mouse press on the toggle or a card, so the mode's
  // Esc comes from there too. Only that one: an Esc used already (a dialog, a name bubble) or from
  // anywhere else is not the mode's.
  const endFromPage = useRef<(event: globalThis.KeyboardEvent) => void>(() => {});
  useEffect(() => {
    if (!picks) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.target !== document.body)
        return;
      endFromPage.current(event);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [picks]);

  if (party === undefined) return null;
  const noMembers = party.members.length === 0;
  const full = SLOTS.every((slot) => party.members.some((member) => member.slot === slot));
  // Every slot filled, by a pick or by "되돌리기": the panel closes (direction.md 27).
  if (full && adding !== null) setAdding(null);

  const errorsOf = (matches: (field: EditorField) => boolean) => errorsAt(errors, matches);
  const inLine = (field: EditorField, slots: readonly Slot[]) =>
    field.area === 'member' && field.party === index && slots.includes(field.slot);
  // A spec value's error shows at its cell in the growth table.
  const lineErrors = (slots: readonly Slot[]) =>
    errorsOf((field) => inLine(field, slots) && !isSpec(field));
  const partyErrors = (which: 'name' | 'members') =>
    errorsOf((field) => field.area === 'party' && field.party === index && field.field === which);
  const startErrors = errorsOf((field) => field.area === 'startSkills' && field.party === index);

  /** Writes the party notice; [after] is the party as the action left it. */
  function say(text: string, after: Party | undefined = party, removed: Removed | null = null) {
    setNotice(text === '' ? null : { text, removed, party: after });
  }

  /** Applies [change] as one history entry, and returns the party as it left it. */
  function apply(
    change: (now: TacticContent) => TacticContent,
    entry?: Parameters<typeof edit>[1],
  ): Party | undefined {
    // A holder, not a let: the edit runs [change] at once, inside the callback.
    const out: { content?: TacticContent } = {};
    edit((now) => {
      out.content = change(now);
      return out.content;
    }, entry);
    return out.content === undefined ? party : out.content.document.parties[index];
  }

  /** An empty slot pressed: the panel opens with it as the target, or the target moves to it. */
  function openAdd(slot: Slot) {
    if (picks) {
      setPicks(false);
      setNotice(null);
    }
    setAdding((now) =>
      now === null
        ? { target: slot, from: slot, placed: null, said: '' }
        : { ...now, target: slot, said: `지금 자리 ${slotWords(slot)}.` },
    );
    focusLater(addSearchFocus(index));
  }

  /** Esc or "닫기": the focus goes back to the slot it was opened from, or the last one filled. */
  function closeAdd() {
    if (adding === null) return;
    setAdding(null);
    focusLater(slotFocus(index, adding.placed ?? adding.from));
  }

  /**
   * The student in the target, as the assist with [assist]: whoever was there goes out (3.2b's
   * removal: the start skill goes, the blocks stay), and the target goes on to the next empty
   * slot. Full, the panel closes.
   */
  function place(student: Student, assist: boolean) {
    if (party === undefined || adding === null) return;
    const slot = adding.target;
    const before = party.members.find((member) => member.slot === slot);
    // A change of the party: the notice, its "되돌리기" too, goes on the next render.
    const after = apply((now) =>
      assist ? setAssist(now, index, slot, student.id) : setMember(now, index, slot, student.id),
    );
    const out = before ? `${objectOf(names.student(before.studentId).label)} 뺐습니다. ` : '';
    const text = `${out}${objectOf(names.student(student.id).label)} ${slotWords(slot)}에 ${
      assist ? '조력자로 ' : ''
    }편성했습니다.`;
    const filled = new Set(party.members.map((member) => member.slot));
    filled.add(slot);
    const next = nextEmpty(slot, filled);
    if (next === undefined) {
      setAdding(null);
      say(`${text} 여섯 자리가 다 찼습니다.`, after);
      focusLater(slotFocus(index, slot));
      return;
    }
    setAdding({
      ...adding,
      target: next,
      placed: slot,
      said: `${text} 다음 자리 ${slotWords(next)}.`,
    });
  }

  /**
   * The card pressed with the mode off: out at once, its start skill too, its blocks stay. With
   * the panel open its slot becomes the target.
   */
  function remove(member: Member) {
    if (party === undefined) return;
    const label = names.student(member.studentId).label;
    const after = apply((now) => clearMember(now, index, member.slot));
    say(`${objectOf(label)} 뺐습니다.`, after, { member, startSkills: party.startSkills, label });
    if (adding !== null) {
      setAdding({ ...adding, target: member.slot, said: `지금 자리 ${slotWords(member.slot)}.` });
    }
    focusLater(slotFocus(index, member.slot));
  }

  /**
   * "되돌리기": the inverse of the removal as a new entry of the document history, so 실행 취소 and
   * 다시 실행 stay in one line (direction.md 29.4, 29.8); it never takes an entry out.
   */
  function takeBack() {
    const removed = notice?.removed;
    if (!removed) return;
    // Its own press sends the focus to the card, below.
    undoFocused.current = false;
    const { member, startSkills, label } = removed;
    const after = apply((now) => restoreMember(now, index, member, startSkills), {
      label: `되돌리기: ${label} 빼기`,
      place: { party: index, stepId: null },
    });
    const filled = party?.members.length ?? 0;
    // The panel, if open, closes on the render after this one; the focus goes to the card.
    const all = adding !== null && filled + 1 >= SLOTS.length ? ' 여섯 자리가 다 찼습니다.' : '';
    say(`${objectOf(label)} 되돌렸습니다.${all}`, after);
    focusLater(slotFocus(index, member.slot));
  }

  /** The card pressed with the mode on: picked at the end, or taken out of the start order. */
  function pick(member: Member) {
    if (party === undefined) return;
    const id = member.studentId;
    const label = names.student(id).label;
    const at = party.startSkills.indexOf(id);
    if (at >= 0) {
      const after = apply((now) =>
        setStartSkills(
          now,
          index,
          party.startSkills.filter((each) => each !== id),
        ),
      );
      say(`${objectOf(label)} 시작 스킬에서 뺐습니다.`, after);
    } else if (party.startSkills.length >= TACTIC_LIMITS.START_SKILLS) {
      say('다섯 명을 다 골랐습니다. 하나를 빼고 고르세요.');
    } else {
      const after = apply((now) => setStartSkills(now, index, [...party.startSkills, id]));
      say(`${label}: 시작 스킬 ${party.startSkills.length + 1}번.`, after);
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
    const after = apply((now) => switchForm(now, index, member.slot, id));
    say(`${towards(names.student(id).label)} 바꿨습니다.`, after);
    focusLater(formFocus(index, member.slot));
  }

  /** The start-skill mode on or off; on, it closes the add panel (plan 3.2c). */
  function toggleMode() {
    if (noMembers) return;
    if (!picks) setAdding(null);
    setPicks(!picks);
    say(
      picks
        ? '시작 스킬 편집 모드를 껐습니다. 카드를 누르면 편성에서 뺍니다.'
        : '시작 스킬 편집 모드를 켰습니다. 카드를 누르면 시작 스킬로 고릅니다.',
    );
  }

  function endMode(event: { preventDefault(): void; stopPropagation(): void }) {
    // Esc ends the mode first; a window around the board closes on the next one.
    event.preventDefault();
    event.stopPropagation();
    setPicks(false);
    say('시작 스킬 편집 모드를 껐습니다. 카드를 누르면 편성에서 뺍니다.');
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && picks) endMode(event);
  }

  endFromPage.current = endMode;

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
          spec={shownSpec(member, student.hasUniqueItem)}
          assist={member.assist}
          pick={at >= 0 ? at : null}
          form={form}
          target={adding?.target === member.slot}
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
                    className={adding?.target === slot ? 'fcard-empty is-target' : 'fcard-empty'}
                    data-focus={slotFocus(index, slot)}
                    // The name starts with what the slot shows (WCAG 2.5.3) and says which it is.
                    aria-label={`EMPTY, ${ROLE_WORDS[role]} ${at + 1}번 빈 자리 선택`}
                    onClick={() => openAdd(slot)}
                  >
                    <span className="fcard-empty-box" aria-hidden="true">
                      <span className="num" lang="en">
                        EMPTY
                      </span>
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
    <div className={adding ? 'party-setup is-adding' : 'party-setup'} onKeyDown={keyDown}>
      {/* Locked around the growth table, which keeps its scroller (spec 14 item 79). */}
      <div className="lock-part" inert={locked || undefined}>
        <PartyNameRow index={index} party={party} onRemove={onRemove} />
        <FieldErrors texts={partyErrors('name')} />
        <div className={picks ? 'fboard is-picking' : 'fboard'}>
          {line('striker', STRIKERS)}
          {line('special', SPECIALS)}
        </div>
        {adding && (
          <StudentAddPanel
            index={index}
            target={adding.target}
            said={adding.said}
            onPlace={place}
            onMove={(slot) =>
              setAdding({ ...adding, target: slot, said: `지금 자리 ${slotWords(slot)}.` })
            }
            onSay={(text) => setAdding({ ...adding, said: text })}
            onClose={closeAdd}
          />
        )}
        <FieldErrors texts={partyErrors('members')} />
        {/* A polite live region, not role="status": on the page, empty and boxless until a
            notice (direction.md 29.4). */}
        <div className={notice ? 'party-status' : 'party-status is-empty'} aria-live="polite">
          {notice && <span className="party-status-text">{notice.text}</span>}
          {notice?.removed && (
            <>
              {' '}
              <button
                type="button"
                {...undoLook}
                onClick={takeBack}
                onFocus={() => {
                  undoFocused.current = true;
                }}
                onBlur={() => {
                  undoFocused.current = false;
                }}
              >
                <UndoIcon />
                되돌리기
              </button>
            </>
          )}
        </div>
        <div className="skill-area">
          <div className="skill-band-row">
            <button
              type="button"
              className="skill-toggle"
              data-focus={skillToggleFocus(index)}
              aria-label="시작 스킬 편집 모드"
              aria-pressed={picks}
              aria-disabled={noMembers || undefined}
              aria-describedby={noMembers ? noMembersId : undefined}
              onClick={toggleMode}
            >
              <StartSkillIcon />
            </button>
            <div className="skill-band">
              {/* A pointer at the toggle; its name and pressed state already say this (H1). */}
              <span className="skill-band-tag" aria-hidden="true">
                ← 시작 스킬 편집 모드 {picks ? '이탈' : '진입'}
              </span>
              <span id={bandId} className="skill-band-label">
                {picks ? '시작 스킬 순서 지정 중' : '시작 스킬 순서'} · {party.startSkills.length}/
                {TACTIC_LIMITS.START_SKILLS}
              </span>
            </div>
          </div>
          {noMembers ? (
            <p id={noMembersId} className="choice-why start-why">
              학생을 편성하면 시작 스킬을 고를 수 있습니다.
            </p>
          ) : (
            picks && (
              <p className="skill-hint">
                위 카드를 누르면 시작 스킬로 고르고, 다시 누르면 뺍니다. Esc나 버튼으로 끕니다.
              </p>
            )
          )}
          <SkillRow index={index} labelledBy={bandId} onSay={(text, after) => say(text, after)} />
          <FieldErrors texts={startErrors} />
        </div>
      </div>
      {growth && <GrowthTable index={index} />}
      <div className="lock-part" inert={locked || undefined}>
        <StartHpField index={index} party={party} />
      </div>
    </div>
  );
}

/**
 * The name row above the 편성 (direction.md 32.8): the name in large text with a pencil, and
 * "{n}파티 삭제" at its right end. The pencil swaps the name for a field whose draft reaches the
 * document, and so the tab, only when the edit is finished: Enter or leaving commits as one undo
 * step, Esc puts the old name back.
 */
function PartyNameRow({
  index,
  party,
  onRemove,
}: {
  index: number;
  party: Party;
  onRemove?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const { edit, focusLater } = useEditor();
  const [draft, setDraft] = useState<string | null>(null);
  // Enter and Esc end the edit before the field's own blur, which must not commit again.
  const open = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const editing = draft !== null;
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);

  function finish(commit: boolean, refocus: boolean) {
    if (!open.current || draft === null) return;
    open.current = false;
    if (commit) {
      edit((now) =>
        (now.document.parties[index]?.name ?? '') === draft ? now : renameParty(now, index, draft),
      );
    }
    setDraft(null);
    if (refocus) focusLater(nameEditFocus(index));
  }

  return (
    <div className="party-name-row">
      {draft === null ? (
        <>
          <p className="party-name-text" title={partyName(party, index)}>
            {partyName(party, index)}
          </p>
          <button
            type="button"
            className="tool-button party-name-edit"
            data-focus={nameEditFocus(index)}
            aria-label="파티 이름 바꾸기"
            onClick={() => {
              open.current = true;
              setDraft(party.name ?? '');
            }}
          >
            <PencilIcon />
          </button>
        </>
      ) : (
        // .field: the site's input look.
        <div className="field party-name">
          <input
            ref={field}
            className="party-name-input"
            aria-label="파티 이름"
            value={draft}
            placeholder={defaultPartyName(index)}
            maxLength={TACTIC_LIMITS.PARTY_NAME * 2}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              finish(event.key === 'Enter', true);
            }}
            onBlur={() => finish(true, false)}
          />
        </div>
      )}
      {onRemove && (
        <button type="button" className="tool-button danger party-remove" onClick={onRemove}>
          {index + 1}파티 삭제
        </button>
      )}
    </div>
  );
}

const nameEditFocus = (party: number) => `party-name-${party}`;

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

/**
 * The boss's HP when the party goes in (spec 6.3): the number of HP bars (줄) and the HP in ten
 * thousands (만), below the "학생 상세 스펙" table (direction.md 27): "[111] 줄 / [1000] 만". Both
 * are required to save a party with a student (Q17).
 */
/** The data-focus key of a 시작 체력 input: where "고칠 곳" goes for its party (PR 128 review). */
export const startHpFocus = (party: number, part: 'bars' | 'man') => `start-hp-${party}-${part}`;

function StartHpField({ index, party }: { index: number; party: Party }) {
  const { edit, errors } = useEditor();
  const barsId = useId();
  const manId = useId();
  const hintId = useId();
  const errorsId = useId();
  // The typed text, with the value it wrote (of): an undo, or another party in this panel after
  // one, changes the value, and the field shows the document again.
  const [typed, setTyped] = useState<Record<'bars' | 'man', { text: string; of: number | null }>>();
  const stored = (part: 'bars' | 'man') => party.startHp?.[part] ?? null;
  const shown = (part: 'bars' | 'man') =>
    typed && typed[part].of === stored(part) ? typed[part].text : numberText(stored(part));
  const barsText = shown('bars');
  const manText = shown('man');
  const wrong = readStartHp(barsText) === undefined || readStartHp(manText) === undefined;
  const hpErrors = errorsAt(
    errors,
    (field) => field.area === 'party' && field.party === index && field.field === 'startHp',
  );
  const describedBy =
    [wrong && hintId, hpErrors.length > 0 && errorsId].filter(Boolean).join(' ') || undefined;

  function store(nextBars: string, nextMan: string) {
    const bars = readStartHp(nextBars);
    const man = readStartHp(nextMan);
    if (bars === undefined || man === undefined) {
      setTyped({
        bars: { text: nextBars, of: stored('bars') },
        man: { text: nextMan, of: stored('man') },
      });
      return;
    }
    const startHp: StartHp = {};
    if (bars !== null) startHp.bars = bars;
    if (man !== null) startHp.man = man;
    setTyped({ bars: { text: nextBars, of: bars }, man: { text: nextMan, of: man } });
    edit((now) => setStartHp(now, index, bars === null && man === null ? null : startHp));
  }

  return (
    <div className="start-order">
      <fieldset className="field start-hp start-hp-field">
        <legend className="field-label">시작 체력</legend>
        <span className="start-hp-inputs">
          <input
            className="start-hp-input"
            id={barsId}
            data-focus={startHpFocus(index, 'bars')}
            inputMode="decimal"
            value={barsText}
            aria-invalid={readStartHp(barsText) === undefined || hpErrors.length > 0 || undefined}
            aria-required={party.members.length > 0 || undefined}
            aria-describedby={describedBy}
            onChange={(event) => store(event.target.value, manText)}
          />
          <label htmlFor={barsId}>줄</label>
          <span aria-hidden="true">/</span>
          <input
            className="start-hp-input"
            id={manId}
            data-focus={startHpFocus(index, 'man')}
            inputMode="decimal"
            value={manText}
            aria-invalid={readStartHp(manText) === undefined || hpErrors.length > 0 || undefined}
            aria-required={party.members.length > 0 || undefined}
            aria-describedby={describedBy}
            onChange={(event) => store(barsText, event.target.value)}
          />
          <label htmlFor={manId}>만</label>
        </span>
        {wrong && (
          <p id={hintId} className="hint error">
            0 이상의 숫자를 입력해 주세요. 소수점 아래는 세 자리까지입니다.
          </p>
        )}
        <FieldErrors texts={hpErrors} id={errorsId} />
      </fieldset>
    </div>
  );
}

/** A stored number as the field shows it, or an empty field. */
function numberText(value: number | null | undefined): string {
  return value == null ? '' : String(value);
}
