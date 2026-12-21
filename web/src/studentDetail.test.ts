import { describe, expect, it } from 'vitest';
import type { StudentDetail, StudentStatsRow } from './api';
import {
  aliasLine,
  allTacticsHref,
  formParts,
  parseStudentId,
  pictureView,
  ROW_STEP,
  rowHref,
  sampleLine,
  sortRows,
} from './studentDetail';

// The student detail's data shaping (Step 12 plan 5.2, 5.3; direction.md 68.2, 68.3). Made-up
// students and rows.

const row = (changes: Partial<StudentStatsRow>): StudentStatsRow => ({
  bossKey: 'boss-a',
  content: 'total_assault',
  terrain: 'outdoor',
  armorType: 'heavy',
  difficulty: 'insane',
  tacticCount: 1,
  assistOnlyCount: 0,
  latestAt: '2026-12-01T00:00:00Z',
  ...changes,
});

const student = (changes: Partial<StudentDetail>): StudentDetail => ({
  id: 90_001,
  name: '가나다',
  aliases: [],
  shortAliases: [],
  attackType: 'explosion',
  defenseType: 'light',
  exTags: [],
  hasUniqueItem: true,
  releasedGlobal: true,
  releasedJp: true,
  role: 'striker',
  ...changes,
});

describe('reverse lookup rows', () => {
  it('orders the rows newest first and keeps the server order between equal times', () => {
    const rows = [
      row({ bossKey: 'old', latestAt: '2026-11-01T00:00:00Z' }),
      row({ bossKey: 'tie-1', latestAt: '2026-12-10T00:00:00Z' }),
      row({ bossKey: 'new', latestAt: '2026-12-20T09:00:00Z' }),
      row({ bossKey: 'tie-2', latestAt: '2026-12-10T00:00:00Z' }),
    ];
    expect(sortRows(rows).map((each) => each.bossKey)).toEqual(['new', 'tie-1', 'tie-2', 'old']);
  });

  it('shows ten rows a step', () => {
    expect(ROW_STEP).toBe(10);
  });

  it('links a row to the list with its five filters and the student included', () => {
    const href = rowHref(
      row({
        bossKey: 'boss-b',
        content: 'grand_assault',
        terrain: 'street',
        armorType: 'elastic',
        difficulty: 'extreme',
      }),
      90_001,
    );
    expect(href).toBe(
      '/tactics?boss=boss-b&content=grand_assault&terrain=street&armorType=elastic&difficulty=extreme&include=90001',
    );
  });

  it('links 전체 보기 to the list with the student included', () => {
    expect(allTacticsHref(90_001)).toBe('/tactics?include=90001');
  });

  it('writes the sample line', () => {
    expect(sampleLine(37)).toBe('공개 택틱 37개 기준 · 최근에 올라온 순');
  });
});

describe('the address', () => {
  it('reads a positive id and nothing else', () => {
    expect(parseStudentId('10001')).toBe(10_001);
    expect(parseStudentId('0')).toBeNull();
    expect(parseStudentId('01')).toBeNull();
    expect(parseStudentId('1.5')).toBeNull();
    expect(parseStudentId('abc')).toBeNull();
    expect(parseStudentId('9999999999')).toBeNull();
    expect(parseStudentId(undefined)).toBeNull();
  });
});

describe('aliases', () => {
  it('shows up to eight and counts the rest', () => {
    const nine = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    expect(aliasLine(nine)).toEqual({ shown: nine.slice(0, 8), more: 1 });
    expect(aliasLine(['a', 'b'])).toEqual({ shown: ['a', 'b'], more: 0 });
    expect(aliasLine([])).toBeNull();
  });
});

describe('pictures', () => {
  it('offers the switch only with both pictures, starting at 상반신', () => {
    expect(pictureView('upper', true, true)).toEqual({ view: 'upper', both: true });
    expect(pictureView('full', true, true)).toEqual({ view: 'full', both: true });
  });

  it('shows the one picture there is, with no switch', () => {
    expect(pictureView('upper', true, false)).toEqual({ view: 'upper', both: false });
    expect(pictureView('full', true, false)).toEqual({ view: 'upper', both: false });
    expect(pictureView('upper', false, true)).toEqual({ view: 'full', both: false });
  });

  it('shows no picture when there is none', () => {
    expect(pictureView('upper', false, false)).toEqual({ view: null, both: false });
  });
});

describe('the 폼 plate', () => {
  it('names the parts by name when the names differ, in id order', () => {
    const one = student({ id: 2, name: '슈에링(수영복)', linkedStudentId: 1 });
    const other = student({ id: 1, name: '슌(수영복)', linkedStudentId: 2 });
    expect(formParts(one, other)).toEqual([
      { id: 1, label: '슌(수영복)', tacticRole: null },
      { id: 2, label: '슈에링(수영복)', tacticRole: null },
    ]);
  });

  it('names them by tactic role when the names are the same', () => {
    const one = student({ id: 1, name: '호시노(무장)', tacticRole: 'tanker', formNo: 1 });
    const other = student({ id: 2, name: '호시노(무장)', tacticRole: 'dealer', formNo: 2 });
    expect(formParts(one, other)).toEqual([
      { id: 1, label: '탱커', tacticRole: 'tanker' },
      { id: 2, label: '딜러', tacticRole: 'dealer' },
    ]);
  });

  it('falls back to the 폼 number when name and role are the same', () => {
    const one = student({ id: 1, tacticRole: 'tanker', formNo: 1 });
    const other = student({ id: 2, tacticRole: 'tanker', formNo: 2 });
    expect(formParts(one, other).map((part) => part.label)).toEqual(['폼 1', '폼 2']);
  });
});
