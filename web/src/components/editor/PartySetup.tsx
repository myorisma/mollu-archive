import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Member, Party, Slot, Student, TacticContent } from '../../api';
import {
  clearMember,
  renameParty,
  restoreMember,
  setAssist,
  setMember,
  setStartSkills,
  switchForm,
} from '../../tactic/editor/edit';
import type { EditorField } from '../../tactic/editor/reasons';
import { defaultPartyName, partyName } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { objectOf, towards } from '../../tactic/particles';
import { shownSpec } from '../../tactic/spec';
import { RoleName } from '../GameIcons';
import { IgField } from '../IgField';
import { PencilIcon } from '../icons';
import { useToast } from '../Toast';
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
 * The 편성 of [party] (direction.md 29.4 "No timer"): who is in which slot, as the assist, with
 * 퍼펙트. A change of it ends the removal's toast; a step or growth edit does not.
 */
const formationOf = (party: Party | undefined) =>
  party?.members
    .map(
      (member) => `${member.slot}:${member.studentId}:${member.assist}:${member.perfect === true}`,
    )
    .join() ?? '';

/**
 * One party's setup (plan 3.2b, 3.2c, 3.4b; direction.md 5.8 "파티 판", "편성 카드"): its name,
 * the striker and special lines of formation cards, the "학생 편성" panel under them, the
 * "시작 스킬 순서" row with the start-skill mode's toggle, and the start health. An empty slot
 * ("EMPTY") opens the panel with that slot as its target; the panel puts students in one after
 * another, the assist too (Shift+Enter), and leaves out the students the rules would refuse there.
 * It never opens by itself, and it closes whenever every slot is filled (direction.md 27).
 * Pressing a card takes the student out, with "되돌리기" in an action toast until 닫기 or the next
 * 편성 change in the party (direction.md 29.4, 65.4), and the party's other results are toasts too;
 * with the mode on it picks the student for the start skills instead. A broken rule shows under its line. With [growth], the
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
  const toast = useToast();
  /** The removal's toast while it shows: the 편성 it left, and the way to take it away. */
  const undoToast = useRef<{ formation: string; dismiss: () => void } | null>(null);
  // The toast's 되돌리기 comes later: it runs the latest render's takeBack, with the party as it is.
  const takeBackNow = useRef<(removed: Removed) => void>(() => {});
  const nameId = useId();
  const bandId = useId();
  const orderIds = useId();
  const noMembersId = useId();
  const byId = useMemo(() => new Map(students.map((each) => [each.id, each])), [students]);

  // The next 편성 change in this party, here or anywhere (실행 취소 too), ends the removal's toast;
  // there is no timer (direction.md 29.4, WCAG 2.2.1). Leaving the editor ends it as well. Gone
  // under the focus, the focus moves to the start-skill toggle, which is always there.
  const formation = formationOf(party);
  useEffect(() => {
    if (undoToast.current === null || undoToast.current.formation === formation) return;
    const lost = document.activeElement?.closest('.toasts') != null;
    undoToast.current.dismiss();
    undoToast.current = null;
    if (lost) focusLater(skillToggleFocus(index));
  }, [formation, focusLater, index]);
  useEffect(() => () => undoToast.current?.dismiss(), []);

  // Another party's tab closes the panel (plan 3.2c).
  if (!shown && adding !== null) setAdding(null);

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

  /** The party's result as a toast (65.5); 'refused' when the press did nothing. */
  function say(text: string, kind: 'done' | 'refused' = 'done') {
    if (text !== '') toast(kind, text);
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
    if (picks) setPicks(false);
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
    // A change of the 편성: the removal's toast goes on the next render.
    apply((now) =>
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
      say(`${text} 여섯 자리가 다 찼습니다.`);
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
    const removed = { member, startSkills: party.startSkills, label };
    const dismiss = toast('done', `${objectOf(label)} 뺐습니다.`, {
      label: '되돌리기',
      source: 'party',
      // 닫기 gives the focus to the emptied slot: the card that raised it is gone.
      back: () =>
        document.querySelector<HTMLElement>(`[data-focus="${slotFocus(index, member.slot)}"]`),
      run: () => takeBackNow.current(removed),
    });
    undoToast.current = { formation: formationOf(after), dismiss };
    if (adding !== null) {
      setAdding({ ...adding, target: member.slot, said: `지금 자리 ${slotWords(member.slot)}.` });
    }
    focusLater(slotFocus(index, member.slot));
  }

  /**
   * "되돌리기": the inverse of the removal as a new entry of the document history, so 실행 취소 and
   * 다시 실행 stay in one line (direction.md 29.4, 29.8); it never takes an entry out.
   */
  function takeBack({ member, startSkills, label }: Removed) {
    undoToast.current = null;
    apply((now) => restoreMember(now, index, member, startSkills), {
      label: `되돌리기: ${label} 빼기`,
      place: { party: index, stepId: null },
    });
    const filled = party?.members.length ?? 0;
    // The panel, if open, closes on the render after this one; the focus goes to the card.
    const all = adding !== null && filled + 1 >= SLOTS.length ? ' 여섯 자리가 다 찼습니다.' : '';
    say(`${objectOf(label)} 되돌렸습니다.${all}`);
    focusLater(slotFocus(index, member.slot));
  }
  takeBackNow.current = takeBack;

  /** The card pressed with the mode on: picked at the end, or taken out of the start order. */
  function pick(member: Member) {
    if (party === undefined) return;
    const id = member.studentId;
    const label = names.student(id).label;
    const at = party.startSkills.indexOf(id);
    if (at >= 0) {
      apply((now) =>
        setStartSkills(
          now,
          index,
          party.startSkills.filter((each) => each !== id),
        ),
      );
      say(`${objectOf(label)} 시작 스킬에서 뺐습니다.`);
    } else if (party.startSkills.length >= TACTIC_LIMITS.START_SKILLS) {
      say('다섯 명을 다 골랐습니다. 하나를 빼고 고르세요.', 'refused');
    } else {
      apply((now) => setStartSkills(now, index, [...party.startSkills, id]));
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
      say(off ?? '', 'refused');
      return;
    }
    apply((now) => switchForm(now, index, member.slot, id));
    say(`${towards(names.student(id).label)} 바꿨습니다.`);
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
    <div
      className={adding ? 'party-setup surface is-adding' : 'party-setup surface'}
      onKeyDown={keyDown}
    >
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
          <SkillRow index={index} labelledBy={bandId} onSay={say} />
          <FieldErrors texts={startErrors} />
        </div>
      </div>
      {growth && <GrowthTable index={index} />}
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
        <IgField
          ref={field}
          className="party-name"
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
