import type { Block } from '../../api';
import type { TacticNames } from '../../tactic/names';
import {
  BlockContent,
  type BlockDrag,
  type BlockPress,
  blockClass,
  dragAttributes,
} from './BlockPress';
import { BlockTarget } from './BlockTarget';
import { StudentFigure } from './StudentFigure';

type SkillBlockData = Extract<Block, { type: 'ex' | 'basic' }>;

const TAGS: Record<SkillBlockData['type'], string> = { ex: 'EX', basic: '기본 스킬' };

/**
 * An EX skill or a basic skill (direction.md 4.2): the student's face with the name under it, the
 * tag, the card variant under the tag, then the target. A screen reader hears "EX 카린, 변형
 * 이름, 대상 에이미": the tag and the variant as they are, the name from a hidden text.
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
        <StudentFigure student={student} size={40} />
        <span className="block-skill">
          <span className="block-tag tag slant">{TAGS[block.type]}</span>
          <span className="visually-hidden"> {student.label}</span>
          {block.variant && (
            <span className="block-variant">
              <span className="visually-hidden">, </span>
              {block.variant}
            </span>
          )}
        </span>
        {block.target && <BlockTarget target={block.target} names={names} />}
      </BlockContent>
      {drag?.extra}
    </li>
  );
}
