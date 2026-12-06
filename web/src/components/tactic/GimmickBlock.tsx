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

/**
 * A gimmick from the list, in a dotted box (direction.md 4.2), a switched-off one too (spec 6.2).
 * One the player does by hand has the hand mark before its name (direction.md 4.2 "기믹 블록은 한
 * 모양이다"; a mask in --tag, no letters), and a screen reader hears "플레이어 조작, {name}" (plan
 * step 7, decision 7). A gimmick with [arrowBefore] has an arrow before its box in place of the
 * triangle (spec 6.2, direction.md 5.8 "블록 앞 화살표"), drawn by styles.css (li.has-arrow::before):
 * decoration that is not read.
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
  return (
    <li
      className={blockClass(
        gimmick.arrowBefore ? 'block block-gimmick has-arrow' : 'block block-gimmick',
        press,
      )}
      {...dragAttributes(drag)}
    >
      <BlockContent press={press}>
        {gimmick.playerAction && (
          <>
            <span className="visually-hidden">플레이어 조작, </span>
            <PlayerHand />
          </>
        )}
        <span className="block-name">{gimmick.name}</span>
      </BlockContent>
      {press?.tools}
      {drag?.extra}
    </li>
  );
}
