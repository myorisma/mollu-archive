/**
 * The mark on a face's bottom right corner that tells a skill block's kind (direction.md 4.2
 * "기본 스킬 기호", "사본 기호", 5.8 "Palette buttons"): a 17px paper circle in a --line-strong ring
 * with a turning arrow in it for a basic skill, or two overlapping sheets for a copy. An EX has
 * none: it is the usual one. The same mark goes on the block's tile and on the palette button that
 * puts the block in. Decoration: the hidden text of the block and the name of the button say the
 * kind ("기본 스킬 아코", "사본 시로코*테러").
 */
export function SkillSymbol({ kind }: { kind: 'ex' | 'basic' | 'copy' }) {
  if (kind === 'ex') return null;
  return <span className={`skill-symbol is-${kind}`} aria-hidden="true" />;
}
