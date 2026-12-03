import type { CSSProperties } from 'react';
import { maskStyle, useIcons } from './GameIcons';
import { usePicture } from './StudentFace';

/**
 * The game's button family (direction.md 5.2): white secondary `ig-sub`, blue confirm `ig-ok` and
 * yellow final `ig-final`. Each lays the game's pattern over its plate's right part, from its
 * `GET /icons` slot; without the picture one deeper CSS facet does (styles.css).
 */
export type GameButtonKind = 'sub' | 'ok' | 'final';

const SLOTS = { sub: 'subPattern', ok: 'okPattern', final: 'finalPattern' } as const;

/** The class and the pattern's address for an element drawn as one of the family. */
export function useGameButton(
  kind: GameButtonKind,
  { small = false, className }: { small?: boolean; className?: string } = {},
): { className: string; style?: CSSProperties } {
  const pattern = usePicture(useIcons()?.button?.[SLOTS[kind]]);
  const classes = [`ig-${kind}`];
  if (small) classes.push('is-small');
  if (pattern) classes.push('has-art');
  if (className) classes.push(className);
  return { className: classes.join(' '), style: pattern ? maskStyle(pattern) : undefined };
}
