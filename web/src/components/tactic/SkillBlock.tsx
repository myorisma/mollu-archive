import type { Block } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { ExTagBadge } from '../ExTagBadge';
import {
  BlockContent,
  type BlockDrag,
  type BlockPress,
  blockClass,
  dragAttributes,
} from './BlockPress';
import { BlockTarget, BlockTargetSlot, PlusMark, TargetSpoken } from './BlockTarget';
import { StudentFigure } from './StudentFigure';

/** The blocks drawn as a student's face: an EX, a basic skill and a copy (spec 6.3). */
export type SkillBlockData = Extract<Block, { type: 'ex' | 'basic' | 'copy' }>;

/** The kind's word on a basic skill's or a copy's label tab; an EX has none (direction.md 4.2). */
const TAB: Record<'basic' | 'copy', string> = { basic: '기본', copy: '사본' };

/** The kind as the hidden text says it. */
const SPOKEN: Record<SkillBlockData['type'], string> = {
  ex: 'EX',
  basic: '기본 스킬',
  copy: '사본',
};

/**
 * An EX skill, a basic skill or a copy (direction.md 4.2 "한 겹 블록", 29.5): the student's 44px
 * face tile, with no name under it. A block with a target is one framed plate, [face › target]
 * (is-framed: a 44px plate on fog, 8px round, 1.5px --line-strong line, 4.2 "Frame spacing"); a block
 * without one stays a bare face, except in the card being edited, where it keeps a pale frame
 * round its face and the "+" of [press.addTarget] (is-pale, direction.md 29.6 "Fd").
 *
 * An EX has no mark; a basic skill and a copy have a filled label tab, "기본" or "사본", in the
 * tile's bottom right corner (direction.md 4.2 "Label tabs"). A copy's face is the student whose
 * skill was copied (spec 6.3 "사본 블록"). The tab is aria-hidden: a screen reader hears the kind
 * from one hidden text: "EX 시로코", "기본 스킬 아코, 대상 보스", "사본 시로코*테러, 대상 보스".
 * A card variant stored in the document ([block.variant], spec 6.3) is kept but neither drawn nor
 * read (direction.md 4.2 "스킬 이름(변형)").
 *
 * An EX that points at an EX step tag (spec 6.2) has the tag's paper tab on the same corner
 * (ExTagBadge), and the tag's full name in its hidden text and its name bubble: "EX 1충전
 * 아리스(무장)", "EX 시동 네루(교복), 대상 보스". A tag the names lack draws a plain EX.
 */
export function SkillBlock({
  block,
  names,
  press,
  drag,
  editing = false,
}: {
  block: SkillBlockData;
  names: TacticNames;
  press?: BlockPress;
  drag?: BlockDrag;
  /**
   * Drawn as in the card being edited without a press: the copy a drag carries keeps the pale
   * plate and a "+" drawn for the eye only.
   */
  editing?: boolean;
}) {
  const student = names.student(block.studentId);
  const tag = names.exTag(block);
  const target = block.target ?? null;
  const second = block.type === 'ex' ? (block.secondTarget ?? null) : null;
  const slot =
    target !== null
      ? undefined
      : (press?.addTarget ??
        (editing ? (
          <span className="block-tool target-add" aria-hidden="true">
            <PlusMark />
          </span>
        ) : undefined));
  let kind = `block block-${block.type}`;
  if (target !== null) kind += ' is-framed';
  else if (slot) kind += ' is-framed is-pale';
  const symbol = tag ? (
    <ExTagBadge tag={tag} />
  ) : (
    block.type !== 'ex' && (
      <span className={`label-tab is-${block.type}`} aria-hidden="true">
        <span className="label-tab-text">{TAB[block.type]}</span>
      </span>
    )
  );
  return (
    <li className={blockClass(kind, press)} {...dragAttributes(drag)}>
      <BlockContent press={press}>
        <StudentFigure
          student={student}
          size={44}
          main
          symbol={symbol}
          bubble={tag ? `${student.label} ${tag.name}` : undefined}
        />
        <span className="visually-hidden block-spoken">
          {tag
            ? `${SPOKEN[block.type]} ${tag.name} ${student.label}`
            : `${SPOKEN[block.type]} ${student.label}`}
        </span>
        {target !== null && <TargetSpoken target={target} second={second} names={names} />}
      </BlockContent>
      {target !== null && (
        <BlockTarget
          target={target}
          names={names}
          control={press?.removeTarget}
          second={second}
          secondControl={press?.removeSecondTarget}
          after={press?.addSecondTarget}
        />
      )}
      {slot && <BlockTargetSlot control={slot} />}
      {press?.tools}
      {drag?.extra}
    </li>
  );
}
