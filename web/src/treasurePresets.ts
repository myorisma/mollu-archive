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

/** "1, 5, 9회차", or with [orLater] "13회차부터". */
export function groupLabel(group: TreasureGroup): string {
  return `${group.rounds.join(', ')}회차${group.orLater ? '부터' : ''}`;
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
