import type { StudentExTag } from '../api';

// The EX step tags (spec 6.2 "EX 단계 태그", direction.md 4.2 "EX 단계 태그 표시"): a block and a
// palette button show a tag as a badge of its mark's two letters, not its full name. The full name
// is only in the hidden text, the name bubble and the palette.

export type ExTagMark = StudentExTag['mark'];

/** A mark's letters on the badge, the one table of them. A mode tag says ON or OFF instead. */
export const EX_TAG_MARKS: Record<Exclude<ExTagMark, 'mode'>, string> = {
  start: '시동',
  charge: '충전',
  designate: '지정',
  buff: '버프',
  summon: '소환',
  strike: '타격',
  other: '기타',
};

/** What a badge shows: its letters, its number cell (none for a mode) and whether it is filled. */
export type ExTagBadgeFace = { text: string; number: number | null; filled: boolean };

export function exTagBadgeFace(tag: StudentExTag): ExTagBadgeFace {
  if (tag.mark === 'mode') {
    const on = tag.modeState === 'on';
    return { text: on ? 'ON' : 'OFF', number: null, filled: on };
  }
  return { text: EX_TAG_MARKS[tag.mark], number: tag.number ?? null, filled: false };
}
