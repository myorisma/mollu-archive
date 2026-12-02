import type { Block } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { ExTagBadge } from '../ExTagBadge';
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
 *
 * An EX that points at an EX step tag (spec 6.2) has the tag's badge on the same corner instead
 * (ExTagBadge), and the tag's full name in its hidden text and its name bubble: "EX 1충전
 * 아리스(무장)", "EX 시동 네루(교복), 대상 보스". A tag the names lack draws a plain EX.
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
  const tag = names.exTag(block);
  return (
    <li className={blockClass(`block block-${block.type}`, press)} {...dragAttributes(drag)}>
      <BlockContent press={press}>
        <StudentFigure
          student={student}
          size={44}
          main
          symbol={tag ? <ExTagBadge tag={tag} /> : <SkillSymbol kind={block.type} />}
          bubble={tag ? `${student.label} ${tag.name}` : undefined}
        />
        <span className="visually-hidden block-spoken">
          {tag
            ? `${SPOKEN[block.type]} ${tag.name} ${student.label}`
            : `${SPOKEN[block.type]} ${student.label}`}
        </span>
        {block.target && <BlockTarget target={block.target} names={names} />}
      </BlockContent>
      {drag?.extra}
    </li>
  );
}
