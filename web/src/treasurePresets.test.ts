import { describe, expect, it } from 'vitest';
import { solve } from './treasure';
import {
  groupLabel,
  presetOf,
  presetRound,
  sortPresets,
  TREASURE_PRESETS,
  type TreasurePreset,
} from './treasurePresets';

const whole = (n: unknown) => Number.isInteger(n) && (n as number) > 0;

describe('the preset files (direction.md 92.2)', () => {
  it('names each file by its eventId', () => {
    const files = import.meta.glob<TreasurePreset>('./content/treasure/*.json', {
      eager: true,
      import: 'default',
    });
    for (const [path, preset] of Object.entries(files))
      expect(path).toBe(`./content/treasure/${preset.eventId}.json`);
  });

  it('has the events read so far, newest first', () => {
    expect(TREASURE_PRESETS.map((p) => p.eventId)).toEqual([861, 847, 842, 840]);
  });

  for (const preset of TREASURE_PRESETS)
    describe(`event ${preset.eventId}`, () => {
      it('has only our fields, with whole numbers and a source file', () => {
        expect(Object.keys(preset).sort()).toEqual(
          ['checkedOn', 'cols', 'eventId', 'groups', 'rows', 'source', 'startsOn'].sort(),
        );
        expect(preset.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(preset.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(preset.source).toMatch(
          /^alphaorderly\/blueaka_game src\/consts\/inventory-management\/events\/\w+\.ts/,
        );
        expect([preset.rows, preset.cols]).toEqual([5, 9]);
        expect(preset.groups.length).toBeGreaterThan(0);
        for (const group of preset.groups) {
          expect(group.rounds.every(whole)).toBe(true);
          expect(group.items.length).toBeGreaterThan(0);
          expect(group.items.length).toBeLessThanOrEqual(4);
          for (const it of group.items) {
            expect(Object.keys(it).sort()).toEqual(['count', 'h', 'w']);
            expect([it.w, it.h, it.count].every(whole)).toBe(true);
          }
        }
      });

      it('names the rounds 1 to N once each, the highest open-ended in the last group only', () => {
        const rounds = preset.groups.flatMap((g) => g.rounds).sort((a, b) => a - b);
        expect(rounds).toEqual(Array.from({ length: rounds.length }, (_, i) => i + 1));
        expect(preset.groups.at(-1)?.rounds).toContain(rounds.at(-1));
        const last = preset.groups.at(-1);
        expect(last?.orLater).toBe(true);
        expect(preset.groups.slice(0, -1).some((g) => g.orLater)).toBe(false);
      });

      it('fits each board and gives exact chances', () => {
        for (const group of preset.groups) {
          const result = solve(presetRound(preset, group), [], { maxStates: 1_000_000 });
          expect(result.status, groupLabel(group)).toBe('ok');
        }
      });
    });
});

describe('groupLabel and presetRound', () => {
  it("finds an event's preset, and none for an event without one", () => {
    expect(presetOf(861)?.groups).toHaveLength(5);
    expect(presetOf(801)).toBeUndefined();
  });

  it('reads the rounds as the picker shows them', () => {
    expect(groupLabel({ rounds: [1, 5, 9], items: [] })).toBe('1, 5, 9회차');
    expect(groupLabel({ rounds: [7], orLater: true, items: [] })).toBe('7회차부터');
  });

  it('always lets a treasure lie turned', () => {
    const preset: TreasurePreset = {
      eventId: 1,
      startsOn: '2026-01-01',
      source: 'made up',
      checkedOn: '2026-01-01',
      rows: 2,
      cols: 1,
      groups: [{ rounds: [1], orLater: true, items: [{ w: 2, h: 1, count: 1 }] }],
    };
    const round = presetRound(preset, preset.groups[0]);
    expect(round).toEqual({
      rows: 2,
      cols: 1,
      rotate: true,
      items: [{ id: '0', w: 2, h: 1, count: 1 }],
    });
    // A 2×1 item on a 1-wide, 2-tall board fits only turned.
    expect(solve(round, [], { maxStates: 1000 }).total).toBe(1);
  });

  it('sorts by the Korean start, newest first', () => {
    const at = (eventId: number, startsOn: string) =>
      ({ eventId, startsOn }) as unknown as TreasurePreset;
    expect(
      sortPresets([at(1, '2026-01-01'), at(2, '2026-03-01'), at(3, '2026-02-01')]).map(
        (p) => p.eventId,
      ),
    ).toEqual([2, 3, 1]);
  });
});
