import type { CSSProperties } from 'react';
import { maskStyle, useIcons } from './GameIcons';
import { usePicture } from './StudentFace';

/**
 * The game's button family (direction.md 5.2 "Four colours by role"): white ordinary `ig-sub`,
 * blue step `ig-ok`, yellow final yes `ig-final` and red `ig-danger`, the yes that removes. Each
 * lays the game's pattern over its plate's right part, from its `GET /icons` slot; without the
 * picture one deeper CSS facet does (styles.css).
 */
export type GameButtonKind = 'sub' | 'ok' | 'final' | 'danger';

const SLOTS = {
  sub: 'subPattern',
  ok: 'okPattern',
  final: 'finalPattern',
  danger: 'dangerPattern',
} as const;

/** The class and the pattern's address for an element drawn as one of the family. */
export function useGameButton(
  kind: GameButtonKind,
  { small = false, className }: { small?: boolean; className?: string } = {},
): { className: string; style?: CSSProperties } {
  const pattern = usePicture(useIcons()?.button?.[SLOTS[kind]], 'background');
  const classes = [`ig-${kind}`];
  if (small) classes.push('is-small');
  if (pattern) classes.push('has-art');
  if (className) classes.push(className);
  return { className: classes.join(' '), style: pattern ? maskStyle(pattern) : undefined };
}
