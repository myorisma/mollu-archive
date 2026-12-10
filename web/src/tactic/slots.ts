import type { Slot } from '../api';

// The six party slots, shared by the editor and the read screen.
export const STRIKERS: readonly Slot[] = ['striker1', 'striker2', 'striker3', 'striker4'];
export const SPECIALS: readonly Slot[] = ['special1', 'special2'];
/** The slots in the order the screen draws them: strikers, then specials. */
export const SLOTS: readonly Slot[] = [...STRIKERS, ...SPECIALS];
