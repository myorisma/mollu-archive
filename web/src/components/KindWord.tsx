import type { TacticContent } from '../api';
import { CONTENT_LABELS } from '../labels';

type Content = TacticContent['content'];

/** Whether [kind] is 총력전 or 대결전, the kinds drawn as a word (direction.md 88.7). */
export function isRaidContent(kind: string): kind is Content {
  return kind in CONTENT_LABELS;
}

/**
 * 총력전 or 대결전 as a plain word in its kind ink, not a tag (direction.md 88.7). [piece] puts the
 * 3×16px strip piece before it, where no card edge carries the kind colour.
 */
export function KindWord({ content, piece = false }: { content: Content; piece?: boolean }) {
  const tone = content === 'grand_assault' ? 'k-grand' : 'k-total';
  return (
    <span className={`kind-word ${tone}${piece ? ' has-piece' : ''}`}>
      {CONTENT_LABELS[content]}
    </span>
  );
}
