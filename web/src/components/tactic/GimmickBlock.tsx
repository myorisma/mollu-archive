import type { Block } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { PlayerHand } from '../PlayerHand';
import {
  BlockContent,
  type BlockDrag,
  type BlockPress,
  blockClass,
  dragAttributes,
} from './BlockPress';
import { BlockTarget, BlockTargetSlot, TargetSpoken } from './BlockTarget';

/**
 * A gimmick from the list, in a dotted box (direction.md 4.2), a switched-off one too (spec 6.2).
 * One the player does by hand has the hand mark before its name (direction.md 4.2 "기믹 블록은 한
 * 모양이다"; a mask in --tag, no letters), and a screen reader hears "플레이어 조작, {name}" (plan
 * step 7, decision 7). [arrowBefore] draws nothing: the leading arrow is off (direction.md 32.9).
 *
 * A gimmick with the student target flag (퇴각, direction.md 56.2) may name one student: the
 * chevron and the 32px face after its name, inside the box, as a skill block's target, and read as
 * "퇴각, 대상 아루". In the card being edited one without a target has the "+" slot
 * ([press.addTarget]); other gimmicks have none.
 */
export function GimmickBlock({
  block,
  names,
  press,
  drag,
}: {
  block: Extract<Block, { type: 'gimmick' }>;
  names: TacticNames;
  press?: BlockPress;
  drag?: BlockDrag;
}) {
  const gimmick = names.gimmick(block.gimmickId);
  const target = block.target ?? null;
  const slot = target === null ? press?.addTarget : undefined;
  return (
    <li className={blockClass('block block-gimmick', press)} {...dragAttributes(drag)}>
      <BlockContent press={press}>
        {gimmick.playerAction && (
          <>
            <span className="visually-hidden">플레이어 조작, </span>
            <PlayerHand />
          </>
        )}
        <span className="block-name">{gimmick.name}</span>
        {target !== null && <TargetSpoken target={target} names={names} />}
      </BlockContent>
      {target !== null && (
        <BlockTarget target={target} names={names} control={press?.removeTarget} />
      )}
      {slot && <BlockTargetSlot control={slot} />}
      {press?.tools}
      {drag?.extra}
    </li>
  );
}
