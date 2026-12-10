import { type FormEvent, useId, useRef, useState } from 'react';
import type { CardStep, Gimmick, Member, StudentExTag } from '../../api';
import { COPIER_STUDENT_ID, hasCopier } from '../../tactic/copy';
import { addBlock, SLOTS } from '../../tactic/editor/edit';
import { partyName } from '../../tactic/format';
import { TACTIC_LIMITS, textLength } from '../../tactic/limits';
import { PlayerHand } from '../PlayerHand';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';
import { focusPressed, useEditor } from './EditorContext';
import { cardWords } from './StepsEditor';
import { type PaletteItem, usePaletteChip } from './stepsDrag';

/** A skill chip's kind, and the words it is announced with: "EX", "기본 스킬", "사본". */
type SkillKind = 'ex' | 'basic' | 'copy';
const SKILL_WORDS: Record<SkillKind, string> = { ex: 'EX', basic: '기본 스킬', copy: '사본' };
/** The kind tag's word at a skill row's right end (direction.md 5.8 "Palette rows"). */
const KIND_TAG: Record<SkillKind, string> = { ex: 'EX', basic: '기본', copy: '사본' };

/**
 * "블록 넣기" (plan step 8, 4.12 detail 2; direction.md 5.8 "팔레트"): the left panel whose chips
 * put a block at the end of the chosen card when pressed, and where they are dropped when dragged:
 * into a card, or between steps as a new card (T13). Its groups: the party's EX skills, its basic
 * skills, its copies (only when the party has the copier, direction.md 5.8 "사본 묶음"), the boss's
 * gimmicks, the common blocks (gimmicks of no boss) and a written-in one; of the gimmicks only
 * those that are on. Under a member's EX chip come the student's EX step tags, one chip each in
 * the order the admin set (direction.md 5.8 "EX 단계 태그 버튼"); the server lists only the tags
 * that are on. With no chosen card every chip and the written-in field are
 * off, and the sentence that says why is joined to each; the faces keep their colors
 * (direction.md 5.8, 8 question 8).
 */
export function Palette({ party, card }: { party: number; card: CardStep | null }) {
  const {
    content,
    edit,
    names,
    students,
    commonGimmicks,
    bossGimmicks,
    bossGimmicksState,
    announce,
    locked,
  } = useEditor();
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

  function put({ block, words }: PaletteItem) {
    if (card === null || full) return;
    edit((now) => addBlock(now, party, card.id, block));
    announce(`${words} 블록을 추가했습니다.`);
  }

  function onCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = custom.trim();
    if (off || label === '' || customTooLong) return;
    put({ block: { type: 'custom', label }, words: label });
    setCustom('');
  }

  const studentGroup = (
    label: string,
    type: SkillKind,
    shown: readonly Member[] = members,
    empty = '파티에 학생을 편성하면 나옵니다.',
  ) => (
    <PaletteGroup label={label} keys={type === 'ex' && shown.length > 0}>
      {shown.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        shown.map((member) => {
          const chip = (
            <StudentChipButton
              key={`${type}-${member.slot}`}
              member={member}
              type={type}
              shortcut={type === 'ex' ? SLOTS.indexOf(member.slot) + 1 : undefined}
              offProps={offProps}
              item={{
                block: { type, studentId: member.studentId },
                words: `${SKILL_WORDS[type]} ${names.student(member.studentId).label}`,
              }}
              onPut={put}
            />
          );
          const tags = type === 'ex' ? exTagsOf(member.studentId) : [];
          if (tags.length === 0) return chip;
          return (
            <div key={`${type}-${member.slot}`} className="pal-ex-family">
              {chip}
              {tags.map((tag) => (
                <ExTagButton
                  key={tag.id}
                  member={member}
                  tag={tag}
                  offProps={offProps}
                  item={{
                    block: { type: 'ex', studentId: member.studentId, exTagId: tag.id },
                    words: `EX ${tag.name} ${names.student(member.studentId).label}`,
                  }}
                  onPut={put}
                />
              ))}
            </div>
          );
        })
      )}
    </PaletteGroup>
  );

  /** A student's EX step tags that are on, in the admin's order (spec 6.2). */
  function exTagsOf(studentId: number): StudentExTag[] {
    const student = students.find((each) => each.id === studentId);
    return (student?.exTags ?? []).toSorted((a, b) => a.order - b.order || a.id - b.id);
  }

  // The copies: one chip for each member but the copier (spec 6.3, awaiting the user's check).
  const copied = members.filter((member) => member.studentId !== COPIER_STUDENT_ID);

  const common = commonGimmicks.filter((gimmick) => gimmick.active);
  const boss = bossGimmicks.filter((gimmick) => gimmick.active);

  const gimmickButton = (gimmick: Gimmick) => (
    <GimmickButton
      key={gimmick.id}
      gimmick={gimmick}
      offProps={offProps}
      item={{ block: { type: 'gimmick', gimmickId: gimmick.id }, words: gimmick.name }}
      onPut={put}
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
        추가하거나, 저장한 뒤 화면을 새로 고쳐 주세요.
      </p>
    ) : boss.length === 0 ? (
      <p className="palette-note">
        이 보스의 기믹은 아직 없습니다. <span className="palette-nowrap">{toCustom}으로</span>{' '}
        추가해 주세요.
      </p>
    ) : null;

  return (
    <aside
      className={off ? 'palette is-off' : 'palette'}
      aria-labelledby={headingId}
      // Locked, nothing inside takes the focus: the keyboard's way to scroll it (14 item 79).
      tabIndex={locked ? 0 : undefined}
      // A pressed chip keeps the focus, so the keys 1–6 work after it in every browser (29.8).
      onClickCapture={focusPressed}
    >
      <h2 id={headingId}>블록 추가</h2>
      {/* Locked inside the scroller, so the palette still scrolls (spec 14 item 79). */}
      <div className="palette-content" inert={locked || undefined}>
        <p id={whyId} className="palette-target">
          {card === null ? (
            '카드를 고르면 눌러서 추가할 수 있습니다. 끌어서 카드 안이나 카드 사이에 놓을 수도 있습니다.'
          ) : full ? (
            `한 카드의 블록은 ${TACTIC_LIMITS.BLOCKS_PER_CARD}개까지입니다. 다른 카드나 카드 사이로는 끌어서 놓을 수 있습니다.`
          ) : (
            <>
              추가할 곳:{' '}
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
          studentGroup('사본', 'copy', copied, '파티에 다른 학생을 편성하면 나옵니다.')}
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
              직접 입력 블록 내용
            </label>
            {/* Off as the chips are: it keeps the focus, says why, and takes no letters. */}
            <input
              ref={customInput}
              className="palette-custom-input"
              id={customId}
              value={custom}
              readOnly={off}
              {...offProps}
              placeholder="블록 내용"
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
              추가
            </button>
          </form>
          {customTooLong && (
            <p className="hint error">{TACTIC_LIMITS.LABEL}자까지 쓸 수 있습니다.</p>
          )}
        </PaletteGroup>
      </div>
    </aside>
  );
}

function PaletteGroup({
  label,
  keys = false,
  children,
}: {
  label: string;
  /** The EX group: the digit keys put its chips in (direction.md 29.8). */
  keys?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a form's fieldset
    <div className="palette-group" role="group" aria-labelledby={id}>
      <p id={id} className="small-label">
        {label}
        {/* The chips say their keys (aria-keyshortcuts): the group keeps its name. */}
        {keys && (
          <span className="pal-key-hint" aria-hidden="true">
            {' '}
            숫자 키 1–6
          </span>
        )}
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
  item,
  onPut,
}: {
  gimmick: Gimmick;
  offProps: Record<string, unknown>;
  item: PaletteItem;
  onPut: (item: PaletteItem) => void;
}) {
  const chip = usePaletteChip(item, () => onPut(item));
  return (
    <button
      ref={chip.ref}
      type="button"
      className="pal pal-gimmick"
      {...offProps}
      onClick={chip.click}
    >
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
 * A skill row's right end (direction.md 5.8 "Palette rows"): the digit's keycap on an EX row, then
 * the kind tag, filled in the kind's colour. Both are aria-hidden: the chip says its key in
 * aria-keyshortcuts and its kind in its group's label.
 */
function RowEnd({ kind, shortcut }: { kind: SkillKind; shortcut?: number }) {
  return (
    <span className="pal-end">
      {shortcut !== undefined && (
        // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a kbd is not focusable; the chip says its key in aria-keyshortcuts
        <kbd className="pal-key" aria-hidden="true">
          {shortcut}
        </kbd>
      )}
      <span className={`kind-tag is-${kind}`} aria-hidden="true">
        {KIND_TAG[kind]}
      </span>
    </span>
  );
}

/**
 * A skill's chip (direction.md 5.8 "Palette buttons", "Palette rows"): one frame for every kind,
 * the student's 32px face with no tab, the name on one line, then the row's end (RowEnd). Its
 * name is the student's, under the group's label ("EX 스킬").
 */
function StudentChipButton({
  member,
  type,
  shortcut,
  offProps,
  item,
  onPut,
}: {
  member: Member;
  type: SkillKind;
  /** The digit key that puts this chip's block in: the member's slot, 1–6 (direction.md 29.8). */
  shortcut?: number;
  offProps: Record<string, unknown>;
  item: PaletteItem;
  onPut: (item: PaletteItem) => void;
}) {
  const { names } = useEditor();
  const chip = usePaletteChip(item, () => onPut(item));
  const student = names.student(member.studentId);
  const face = useFace(student.imageUrl);
  return (
    <button
      ref={chip.ref}
      type="button"
      className={`pal pal-skill pal-${type}`}
      aria-keyshortcuts={shortcut === undefined ? undefined : String(shortcut)}
      {...offProps}
      onClick={chip.click}
    >
      {face.src !== null && (
        <StudentFace face={face} size={32} className="pal-face" formNo={student.formNo} />
      )}
      <StudentName name={student.name} role={student.role} formNo={student.formNo} />
      {member.assist && (
        <>
          <span className="visually-hidden">, 조력자</span>
          <span className="assist-mark" aria-hidden="true">
            조력
          </span>
        </>
      )}
      <RowEnd kind={type} shortcut={shortcut} />
    </button>
  );
}

/**
 * An EX step tag's chip under its student's EX chip (direction.md 5.8 "EX 단계 태그 버튼"): 20px
 * in, after a --line-strong L that hangs from the chip above (styles.css), the same 32px face with
 * no tab, then the name and the tag's full name: "아리스 (무장) 1충전", on two lines when it is
 * long, and the EX kind tag at the right end, with no keycap (5.8 "Palette rows"). Its name says
 * the same.
 */
function ExTagButton({
  member,
  tag,
  offProps,
  item,
  onPut,
}: {
  member: Member;
  tag: StudentExTag;
  offProps: Record<string, unknown>;
  item: PaletteItem;
  onPut: (item: PaletteItem) => void;
}) {
  const { names } = useEditor();
  const chip = usePaletteChip(item, () => onPut(item));
  const student = names.student(member.studentId);
  const face = useFace(student.imageUrl);
  return (
    <button
      ref={chip.ref}
      type="button"
      className="pal pal-skill pal-ex-tag"
      {...offProps}
      onClick={chip.click}
    >
      {face.src !== null && (
        <StudentFace face={face} size={32} className="pal-face" formNo={student.formNo} />
      )}
      <span className="pal-ex-tag-words">
        <StudentName name={student.name} role={student.role} formNo={student.formNo} />{' '}
        <span className="pal-ex-tag-name">{tag.name}</span>
      </span>
      {member.assist && (
        <>
          <span className="visually-hidden">, 조력자</span>
          <span className="assist-mark" aria-hidden="true">
            조력
          </span>
        </>
      )}
      <RowEnd kind="ex" />
    </button>
  );
}
