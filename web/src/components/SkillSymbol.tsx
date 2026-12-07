import { useFace } from './StudentFace';

/**
 * The mark on a face's bottom right corner that tells a skill block's kind (direction.md 4.2
 * "기본 스킬 기호", "사본 기호", 5.8 "Palette buttons"): a 17px paper circle in a --line-strong ring
 * with a turning arrow in it for a basic skill. An EX has none: it is the usual one. A copy shows
 * the copier's face (리오, [copierImageUrl]) in a rounded square with the same rings, 20px on a
 * block's 44px face and 18px on the palette's 32px face (direction.md 29.5); with no picture, or
 * one that fails, it falls back to two overlapping sheets in the circle. The same mark goes on the
 * block's tile and on the palette button that puts the block in. Decoration: the hidden text of
 * the block and the name of the button say the kind ("기본 스킬 아코", "사본 시로코*테러").
 */
export function SkillSymbol({
  kind,
  copierImageUrl = null,
}: {
  kind: 'ex' | 'basic' | 'copy';
  copierImageUrl?: string | null;
}) {
  const face = useFace(kind === 'copy' ? copierImageUrl : null);
  if (kind === 'ex') return null;
  if (kind === 'copy' && face.src !== null) {
    return (
      <span className="skill-symbol is-copy is-copier" aria-hidden="true">
        <img src={face.src} alt="" width={20} height={20} loading="lazy" onError={face.fail} />
      </span>
    );
  }
  return <span className={`skill-symbol is-${kind}`} aria-hidden="true" />;
}
