import type { Block } from '../../api';
import {
  BlockContent,
  type BlockDrag,
  type BlockPress,
  blockClass,
  dragAttributes,
} from './BlockPress';

/** A gimmick the writer typed in, in a dashed box (direction.md 4.2): "직접 입력, {label}". */
export function CustomBlock({
  block,
  press,
  drag,
}: {
  block: Extract<Block, { type: 'custom' }>;
  press?: BlockPress;
  drag?: BlockDrag;
}) {
  return (
    <li className={blockClass('block block-custom', press)} {...dragAttributes(drag)}>
      <BlockContent press={press}>
        <span className="visually-hidden">직접 입력, </span>
        <span className="block-name is-written">{block.label}</span>
      </BlockContent>
      {press?.tools}
      {drag?.extra}
    </li>
  );
}
