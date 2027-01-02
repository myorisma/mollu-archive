import { describe, expect, it } from 'vitest';
import { solve } from './treasure';
import {
  groupOf,
  lastRound,
  presetOf,
  presetRound,
  roundLabel,
  sortPresets,
  TREASURE_PRESETS,
  type TreasurePreset,
  treasureWord,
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
        const named = preset.names ? ['names', 'namesSource'] : [];
        expect(Object.keys(preset).sort()).toEqual(
          ['checkedOn', 'cols', 'eventId', 'groups', 'rows', 'source', 'startsOn', ...named].sort(),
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

      it('names every size once, or none at all (861), from the wiki page', () => {
        const sizes = new Set(preset.groups.flatMap((g) => g.items.map((i) => `${i.w}x${i.h}`)));
        if (preset.eventId === 861) {
          expect(preset.names).toBeUndefined();
          return;
        }
        expect(new Set(Object.keys(preset.names ?? {}))).toEqual(sizes);
        expect(Object.values(preset.names ?? {}).every((n) => n.trim() === n && n !== '')).toBe(
          true,
        );
        expect(preset.namesSource).toMatch(/^https:\/\/namu\.wiki\/w\//);
      });

      it('fits each board and gives exact chances', () => {
        for (const group of preset.groups) {
          const result = solve(presetRound(preset, group), [], { maxStates: 1_000_000 });
          expect(result.status, group.rounds.join(', ')).toBe('ok');
        }
      });
    });
});

describe('rounds, words and presetRound', () => {
  it("finds an event's preset, and none for an event without one", () => {
    expect(presetOf(861)?.groups).toHaveLength(5);
    expect(presetOf(801)).toBeUndefined();
  });

  it('lists one round each up to the open-ended one, which reads 「… 이후」, with its board', () => {
    const preset = presetOf(840) as TreasurePreset;
    expect(lastRound(preset)).toBe(7);
    expect(Array.from({ length: 7 }, (_, k) => roundLabel(preset, k + 1))).toEqual([
      '1회차',
      '2회차',
      '3회차',
      '4회차',
      '5회차',
      '6회차',
      '7회차 이후',
    ]);
    expect(groupOf(preset, 4)).toBe(preset.groups[0]);
    expect(groupOf(preset, 7)).toBe(preset.groups[3]);
    expect(roundLabel(presetOf(861) as TreasurePreset, 13)).toBe('13회차 이후');
  });

  it('calls a treasure by its name, else by its size and 「보물」 unturned', () => {
    expect(treasureWord(presetOf(847) as TreasurePreset, { w: 3, h: 1 })).toBe(
      '방수 핸드폰 케이스',
    );
    expect(treasureWord(presetOf(840) as TreasurePreset, { w: 1, h: 4 })).toBe('탕후루');
    expect(treasureWord(presetOf(861) as TreasurePreset, { w: 3, h: 2 })).toBe('3×2 보물');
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
