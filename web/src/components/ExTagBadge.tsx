import type { StudentExTag } from '../api';
import { exTagBadgeFace } from '../tactic/exTags';

/**
 * An EX step tag's badge on a face's bottom right corner (direction.md 4.2 "EX 단계 태그 표시",
 * 5.8 "EX 단계 태그 단추"): a 4px round box in a --line-strong edge and a --paper ring with the
 * mark's two letters, and the number in an --ink cell after them. A mode's ON is filled with
 * --ink, its OFF is not. 16px high on a block, 15px on a palette button (styles.css). Decoration:
 * the block's hidden text and the button's name say the tag's full name.
 */
export function ExTagBadge({ tag }: { tag: StudentExTag }) {
  const face = exTagBadgeFace(tag);
  const classes = ['ex-tag-badge'];
  if (face.filled) classes.push('is-filled');
  if (face.number !== null) classes.push('has-number');
  return (
    <span className={classes.join(' ')} aria-hidden="true">
      <span className="ex-tag-text">{face.text}</span>
      {face.number !== null && <span className="ex-tag-number">{face.number}</span>}
    </span>
  );
}
