import { Fragment, type ReactNode } from 'react';
import type { Block } from '../../api';
import type { TacticNames } from '../../tactic/names';
import type { BlockDrag, BlockPress } from './BlockPress';
import { CustomBlock } from './CustomBlock';
import { GimmickBlock } from './GimmickBlock';
import { SkillBlock } from './SkillBlock';

/**
 * A card's blocks in the order they happen (direction.md 5.5). The triangle between two blocks is
 * drawn by styles.css (li + li::before), decoration that is not read. In the editor's chosen card
 * [pressOf] makes each block a button that chooses it (direction.md 5.8 "블록"), [renderBlock]
 * draws a block that can be dragged, and [slot] is the empty place where a dragged block would
 * land, before the block at [slot.before]. A card with an EX step tag's badge drops its name lines
 * by 7px (has-ex-tag, styles.css), so that the badge below a tile does not touch them
 * (direction.md 4.2 "이름 줄").
 */
export function BlockList({
  blocks,
  names,
  pressOf,
  renderBlock,
  slot,
}: {
  blocks: readonly Block[];
  names: TacticNames;
  pressOf?: (block: Block) => BlockPress;
  renderBlock?: (block: Block, press: BlockPress | undefined) => ReactNode;
  slot?: { before: number; size: { width: number; height: number } } | null;
}) {
  const place = slot && (
    <li className="block-slot" aria-hidden="true" style={slot.size} key="slot" />
  );
  const tagged = blocks.some((block) => names.exTag(block) !== null);
  return (
    // WebKit drops the list role of a list styled `list-style: none` unless it is given.
    // biome-ignore lint/a11y/noRedundantRoles: needed for WebKit, see above
    <ol className={tagged ? 'block-list has-ex-tag' : 'block-list'} role="list">
      {blocks.map((block, at) => {
        const press = pressOf?.(block);
        return (
          <Fragment key={block.id}>
            {slot?.before === at && place}
            {renderBlock ? (
              renderBlock(block, press)
            ) : (
              <BlockItem block={block} names={names} press={press} />
            )}
          </Fragment>
        );
      })}
      {slot && slot.before >= blocks.length && place}
    </ol>
  );
}

/** One block of a list, by its kind. */
export function BlockItem({
  block,
  names,
  press,
  drag,
}: {
  block: Block;
  names: TacticNames;
  press?: BlockPress;
  drag?: BlockDrag;
}) {
  switch (block.type) {
    case 'ex':
    case 'basic':
    case 'copy':
      return <SkillBlock block={block} names={names} press={press} drag={drag} />;
    case 'gimmick':
      return <GimmickBlock block={block} names={names} press={press} drag={drag} />;
    case 'custom':
      return <CustomBlock block={block} press={press} drag={drag} />;
  }
  return null;
}
