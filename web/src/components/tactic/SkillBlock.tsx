import type { Block } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { SkillSymbol } from '../SkillSymbol';
import {
  BlockContent,
  type BlockDrag,
  type BlockPress,
  blockClass,
  dragAttributes,
} from './BlockPress';
import { BlockTarget } from './BlockTarget';
import { StudentFigure } from './StudentFigure';

/** The blocks drawn as a student's face: an EX, a basic skill and a copy (spec 6.3). */
export type SkillBlockData = Extract<Block, { type: 'ex' | 'basic' | 'copy' }>;

/** The kind as the hidden text says it. */
const SPOKEN: Record<SkillBlockData['type'], string> = {
  ex: 'EX',
  basic: '기본 스킬',
  copy: '사본',
};

/**
 * An EX skill, a basic skill or a copy as one layer (direction.md 4.2 "한 겹 블록"): the student's
 * 44px face tile is the block, with no box of its own, and the name under it. An EX has no mark; a
 * basic skill has the turning arrow on the tile's corner and a copy the two overlapping sheets
 * (SkillSymbol). A copy's face is the student whose skill was copied (spec 6.3 "사본 블록"). The
 * target follows after a chevron. No letters say the kind. A screen reader hears it from one hidden
 * text: "EX 시로코", "기본 스킬 아코, 대상 보스", "사본 시로코*테러, 대상 보스". A card variant
 * stored in the document ([block.variant], spec 6.3) is kept but neither drawn nor read
 * (direction.md 4.2 "스킬 이름(변형)").
 */
export function SkillBlock({
  block,
  names,
  press,
  drag,
}: {
  block: SkillBlockData;
  names: TacticNames;
  press?: BlockPress;
  drag?: BlockDrag;
}) {
  const student = names.student(block.studentId);
  return (
    <li className={blockClass(`block block-${block.type}`, press)} {...dragAttributes(drag)}>
      <BlockContent press={press}>
        <StudentFigure
          student={student}
          size={44}
          main
          symbol={<SkillSymbol kind={block.type} />}
        />
        <span className="visually-hidden block-spoken">
          {SPOKEN[block.type]} {student.label}
        </span>
        {block.target && <BlockTarget target={block.target} names={names} />}
      </BlockContent>
      {drag?.extra}
    </li>
  );
}
