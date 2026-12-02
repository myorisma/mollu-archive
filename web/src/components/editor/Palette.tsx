import { type FormEvent, useId, useRef, useState } from 'react';
import type { CardStep, Gimmick, Member } from '../../api';
import { COPIER_STUDENT_ID, hasCopier } from '../../tactic/copy';
import { addBlock, type NewBlock, SLOTS } from '../../tactic/editor/edit';
import { partyName } from '../../tactic/format';
import { TACTIC_LIMITS, textLength } from '../../tactic/limits';
import { PlayerHand } from '../PlayerHand';
import { SkillSymbol } from '../SkillSymbol';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';
import { useEditor } from './EditorContext';
import { cardWords } from './StepsEditor';

/** A skill chip's kind, and the words it is announced with: "EX", "기본 스킬", "사본". */
type SkillKind = 'ex' | 'basic' | 'copy';
const SKILL_WORDS: Record<SkillKind, string> = { ex: 'EX', basic: '기본 스킬', copy: '사본' };

/**
 * "블록 넣기" (plan step 8, 4.12 detail 2; direction.md 5.8 "팔레트"): the left panel whose chips
 * put a block at the end of the chosen card. Its groups: the party's EX skills, its basic skills,
 * its copies (only when the party has the copier, direction.md 5.8 "사본 묶음"), the boss's
 * gimmicks, the common blocks (gimmicks of no boss) and a written-in one; of the gimmicks only
 * those that are on. With no chosen card every chip and the written-in field are
 * off, and the sentence that says why is joined to each; the faces keep their colors
 * (direction.md 5.8, 8 question 8).
 */
export function Palette({ party, card }: { party: number; card: CardStep | null }) {
  const { content, edit, names, commonGimmicks, bossGimmicks, bossGimmicksState, announce } =
    useEditor();
  const customInput = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const whyId = useId();
  const customId = useId();
  const [custom, setCustom] = useState('');
  const thisParty = content.document.parties[party];
  const members = thisParty
    ? [...thisParty.members].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
    : [];
  const full = card !== null && card.blocks.length >= TACTIC_LIMITS.BLOCKS_PER_CARD;
  const off = card === null || full;
  const customTooLong = textLength(custom) > TACTIC_LIMITS.LABEL;
  const offProps = off ? { 'aria-disabled': true, 'aria-describedby': whyId } : {};

  function put(block: NewBlock, words: string) {
    if (card === null || full) return;
    edit((now) => addBlock(now, party, card.id, block));
    announce(`${words} 블록을 넣었습니다.`);
  }

  function onCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = custom.trim();
    if (off || label === '' || customTooLong) return;
    put({ type: 'custom', label }, label);
    setCustom('');
  }

  const studentGroup = (
    label: string,
    type: SkillKind,
    shown: readonly Member[] = members,
    empty = '파티에 학생을 넣으면 나옵니다.',
  ) => (
    <PaletteGroup label={label}>
      {shown.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        shown.map((member) => (
          <StudentChipButton
            key={`${type}-${member.slot}`}
            member={member}
            type={type}
            offProps={offProps}
            onPut={() =>
              put(
                { type, studentId: member.studentId },
                `${SKILL_WORDS[type]} ${names.student(member.studentId).label}`,
              )
            }
          />
        ))
      )}
    </PaletteGroup>
  );

  // The copies: one chip for each member but the copier (spec 6.3, awaiting the user's check).
  const copied = members.filter((member) => member.studentId !== COPIER_STUDENT_ID);

  const common = commonGimmicks.filter((gimmick) => gimmick.active);
  const boss = bossGimmicks.filter((gimmick) => gimmick.active);

  const gimmickButton = (gimmick: Gimmick) => (
    <GimmickButton
      key={gimmick.id}
      gimmick={gimmick}
      offProps={offProps}
      onPut={() => put({ type: 'gimmick', gimmickId: gimmick.id }, gimmick.name)}
    />
  );

  // In place of the boss's chips when there are none to show (direction.md 5.8 "빈 보스 기믹 묶음").
  // Its "직접 입력" stays on without a chosen card: the off field it goes to says why.
  const toCustom = (
    <button type="button" className="palette-link" onClick={() => customInput.current?.focus()}>
      직접 입력
    </button>
  );
  const bossNote =
    bossGimmicksState === 'loading' ? (
      <p className="palette-note">보스 기믹을 불러오는 중입니다.</p>
    ) : bossGimmicksState === 'failed' ? (
      <p className="palette-note">
        보스 기믹을 불러오지 못했습니다. <span className="palette-nowrap">{toCustom}으로</span>{' '}
        적거나, 저장한 뒤 화면을 새로 고쳐 주세요.
      </p>
    ) : boss.length === 0 ? (
      <p className="palette-note">
        이 보스의 기믹은 아직 없습니다. <span className="palette-nowrap">{toCustom}으로</span> 적어
        주세요.
      </p>
    ) : null;

  return (
    <aside className={off ? 'palette is-off' : 'palette'} aria-labelledby={headingId}>
      <h2 id={headingId}>블록 넣기</h2>
      <p id={whyId} className="palette-target">
        {card === null ? (
          '카드를 고르면 블록을 넣을 수 있습니다.'
        ) : full ? (
          `한 카드의 블록은 ${TACTIC_LIMITS.BLOCKS_PER_CARD}개까지입니다.`
        ) : (
          <>
            넣을 곳:{' '}
            <strong>
              {thisParty ? partyName(thisParty, party) : ''}, {cardWords(card)}
            </strong>
            의 끝
          </>
        )}
      </p>
      {studentGroup('EX 스킬', 'ex')}
      {studentGroup('기본 스킬', 'basic')}
      {hasCopier(thisParty) &&
        studentGroup('사본', 'copy', copied, '파티에 다른 학생을 넣으면 나옵니다.')}
      <PaletteGroup label="보스 기믹">{bossNote ?? boss.map(gimmickButton)}</PaletteGroup>
      <PaletteGroup label="공용 블록">
        {common.length === 0 ? (
          <p className="hint">공용 블록이 없습니다.</p>
        ) : (
          common.map(gimmickButton)
        )}
      </PaletteGroup>
      <PaletteGroup label="직접 입력">
        <form className="palette-custom" onSubmit={onCustom}>
          <label htmlFor={customId} className="visually-hidden">
            직접 입력 블록 글
          </label>
          {/* Off as the chips are: it keeps the focus, says why, and takes no letters. */}
          <input
            ref={customInput}
            className="palette-custom-input"
            id={customId}
            value={custom}
            readOnly={off}
            {...offProps}
            placeholder="블록 글"
            aria-invalid={customTooLong || undefined}
            onChange={(event) => setCustom(event.target.value)}
          />
          <button
            type="submit"
            className="tool-button"
            {...(off || custom.trim() === '' || customTooLong
              ? { 'aria-disabled': true, 'aria-describedby': whyId }
              : {})}
          >
            넣기
          </button>
        </form>
        {customTooLong && <p className="hint error">{TACTIC_LIMITS.LABEL}자까지 쓸 수 있습니다.</p>}
      </PaletteGroup>
    </aside>
  );
}

function PaletteGroup({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a form's fieldset
    <div className="palette-group" role="group" aria-labelledby={id}>
      <p id={id} className="small-label">
        {label}
      </p>
      <div className="palette-chips">{children}</div>
    </div>
  );
}

/**
 * A gimmick's chip, the block it puts in small (direction.md 5.8): the arrow of one that has it,
 * then the hand on one the player does by hand, then the name. A screen reader hears what it hears
 * on the block: "플레이어 조작, {name}", and no arrow.
 */
function GimmickButton({
  gimmick,
  offProps,
  onPut,
}: {
  gimmick: Gimmick;
  offProps: Record<string, unknown>;
  onPut: () => void;
}) {
  return (
    <button type="button" className="pal pal-gimmick" {...offProps} onClick={onPut}>
      {gimmick.arrowBefore && (
        <span className="pal-arrow" aria-hidden="true">
          →
        </span>
      )}
      <span>
        {gimmick.playerAction && (
          <>
            <span className="visually-hidden">플레이어 조작, </span>
            <PlayerHand />
          </>
        )}
        {gimmick.name}
      </span>
    </button>
  );
}

/**
 * A skill's chip (direction.md 5.8 "팔레트 단추"): one frame for every kind, the student's 32px
 * face with the block's own corner mark (none for an EX, the turning arrow for a basic skill, the
 * two sheets for a copy), then the name on one line. Its name is the student's, under the group's
 * label ("EX 스킬").
 */
function StudentChipButton({
  member,
  type,
  offProps,
  onPut,
}: {
  member: Member;
  type: SkillKind;
  offProps: Record<string, unknown>;
  onPut: () => void;
}) {
  const { names } = useEditor();
  const student = names.student(member.studentId);
  const face = useFace(student.imageUrl);
  return (
    <button type="button" className={`pal pal-skill pal-${type}`} {...offProps} onClick={onPut}>
      {face.src !== null && (
        <span className="pal-tile">
          <StudentFace face={face} size={32} className="pal-face" formNo={student.formNo} />
          <SkillSymbol kind={type} />
        </span>
      )}
      <StudentName name={student.name} role={student.role} formNo={student.formNo} />
      {face.src === null && <SkillSymbol kind={type} />}
      {member.assist && (
        <>
          <span className="visually-hidden">, 조력자</span>
          <span className="assist-mark" aria-hidden="true">
            조력
          </span>
        </>
      )}
    </button>
  );
}
