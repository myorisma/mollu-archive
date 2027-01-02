import type { TreasureRound } from './treasure';

/**
 * The 보물찾기 presets (direction.md 92.2): per event, the board and, per group of rounds, the
 * treasures on it. Numbers only, read by hand from the source each file names (spec 11.2). A
 * treasure may lie turned (rotation is always allowed), so a preset has no rotation field.
 */
export type TreasureGroup = {
  /** The rounds this board is used for; with [orLater], the last one and every round after it. */
  rounds: number[];
  orLater?: boolean;
  items: { w: number; h: number; count: number }[];
};

export type TreasurePreset = {
  eventId: number;
  /** The Korean start day (YYYY-MM-DD): the picker lists the newest first. */
  startsOn: string;
  /** The file the numbers were read from. */
  source: string;
  checkedOn: string;
  rows: number;
  cols: number;
  /**
   * The treasure names by size, `"<w>x<h>"` as the items write it (spec 11.1 "Exception: treasure
   * names and pictures"); none for an event whose names are not known (861).
   */
  names?: Record<string, string>;
  /** The page the names were read from. */
  namesSource?: string;
  groups: TreasureGroup[];
};

export function sortPresets(presets: TreasurePreset[]): TreasurePreset[] {
  return [...presets].sort((a, b) => b.startsOn.localeCompare(a.startsOn) || b.eventId - a.eventId);
}

export const TREASURE_PRESETS: TreasurePreset[] = sortPresets(
  Object.values(
    import.meta.glob<TreasurePreset>('./content/treasure/*.json', {
      eager: true,
      import: 'default',
    }),
  ),
);

/** The preset of an event, if it has one. */
export function presetOf(eventId: number): TreasurePreset | undefined {
  return TREASURE_PRESETS.find((p) => p.eventId === eventId);
}

/** The highest round the round list names: the open-ended group's (92.6). */
export function lastRound(preset: TreasurePreset): number {
  return Math.max(...preset.groups.flatMap((g) => g.rounds));
}

/** 「3회차」, and for the last round of an open-ended group 「13회차 이후」 (92.6). */
export function roundLabel(preset: TreasurePreset, round: number): string {
  const open = round === lastRound(preset) && preset.groups.some((g) => g.orLater);
  return `${round}회차${open ? ' 이후' : ''}`;
}

/** The group whose board [round] uses. */
export function groupOf(preset: TreasurePreset, round: number): TreasureGroup {
  return preset.groups.find((g) => g.rounds.includes(round)) ?? preset.groups[0];
}

/** A treasure's word: its name, or with none its size and 「보물」, unturned (「3×2 보물」; 92.6). */
export function treasureWord(preset: TreasurePreset, item: { w: number; h: number }): string {
  return preset.names?.[`${item.w}x${item.h}`] ?? `${item.w}×${item.h} 보물`;
}

/** The solver's round for one group: item ids are their place in the group, as strings. */
export function presetRound(preset: TreasurePreset, group: TreasureGroup): TreasureRound {
  return {
    rows: preset.rows,
    cols: preset.cols,
    rotate: true,
    items: group.items.map((it, index) => ({ id: String(index), ...it })),
  };
}
