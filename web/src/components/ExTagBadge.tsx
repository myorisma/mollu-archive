import type { StudentExTag } from '../api';
import { exTagBadgeFace } from '../tactic/exTags';

/**
 * An EX step tag's label tab in a face's bottom right corner (direction.md 4.2 "Label tabs"):
 * paper with --ink letters, the mark's two letters and the number in an --ink cell after them. A
 * mode's ON is filled with --ink, its OFF is not; these two Latin words take no optical padding
 * (styles.css). Decoration: the block's hidden text and its name bubble say the tag's full name.
 */
export function ExTagBadge({ tag }: { tag: StudentExTag }) {
  const face = exTagBadgeFace(tag);
  const classes = ['label-tab', 'is-tag'];
  if (face.filled) classes.push('is-filled');
  if (face.number !== null) classes.push('has-number');
  if (tag.mark === 'mode') classes.push('is-latin');
  return (
    <span className={classes.join(' ')} aria-hidden="true">
      <span className="label-tab-text">{face.text}</span>
      {face.number !== null && <span className="label-tab-number">{face.number}</span>}
    </span>
  );
}
