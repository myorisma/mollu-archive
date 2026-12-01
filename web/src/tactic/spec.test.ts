import { describe, expect, it } from 'vitest';
import type { MemberSpec, TacticContent } from '../api';
import { EXAMPLE } from '../testing/tacticFixtures';
import { fieldPlace, ruleErrors, serverErrors, stillRefused } from './editor/fieldErrors';
import { pathToField } from './editor/reasons';
import { specBreaks } from './editor/specRules';
import { TACTIC_LIMITS } from './limits';
import { hasSpec, SPEC_PATHS, specRow, specSummary } from './spec';

// Plan step 9, sections 4.5 and 4.6: how a spec is written on the screens and checked.

/** The example with [spec] on its first member. */
function content(spec: MemberSpec | null): TacticContent {
  const document = structuredClone(EXAMPLE);
  document.parties[0].members[0].spec = spec;
  return { title: '', document } as TacticContent;
}

const FULL: MemberSpec = {
  star: 5,
  weaponStar: 4,
  weaponLevel: 60,
  skills: { ex: 5, basic: 10, enhanced: 10, sub: 10 },
  equipmentTiers: [9, 9, 8],
  uniqueItemTier: 2,
  bondRank: 50,
  potential: { maxHp: 25, attack: 25, healing: 0 },
};

describe('the summary under a student', () => {
  it('is the star and the unique weapon, said in full', () => {
    expect(specSummary(FULL)).toEqual({ shown: '5성 · 전무 4', spoken: '5성, 전용무기 4성' });
    expect(specSummary({ star: 3 })).toEqual({ shown: '3성', spoken: '3성' });
    expect(specSummary({ weaponStar: 2 })).toEqual({ shown: '전무 2', spoken: '전용무기 2성' });
  });

  it('is nothing with neither, whatever else is written', () => {
    expect(specSummary({ weaponLevel: 50, bondRank: 20 })).toBeNull();
    expect(specSummary({ star: null, weaponStar: null })).toBeNull();
    expect(specSummary(null)).toBeNull();
  });
});

describe('the table’s row', () => {
  it('writes every value in its column', () => {
    expect(specRow(FULL)).toEqual({
      star: '5성',
      weapon: '4성 Lv60',
      skills: '5/10/10/10',
      equipment: 'T9 T9 T8',
      uniqueItem: '2단계',
      bond: '50',
      potential: '25/25/0',
    });
  });

  it('marks what is left out of a joined column, and empties a column with nothing', () => {
    const row = specRow({ weaponLevel: 30, skills: { basic: 7 }, potential: { healing: 0 } });
    expect(row).toEqual({
      star: null,
      weapon: 'Lv30',
      skills: '—/7/—/—',
      equipment: null,
      uniqueItem: null,
      bond: null,
      potential: '—/—/0',
    });
    expect(Object.values(specRow({ skills: {}, equipmentTiers: [] }))).toEqual(Array(7).fill(null));
  });

  it('knows whether anything is written, a level 0 included', () => {
    expect(hasSpec({ potential: { maxHp: 0 } })).toBe(true);
    expect(hasSpec({ skills: {}, potential: { maxHp: null }, star: null })).toBe(false);
    expect(hasSpec(undefined)).toBe(false);
  });
});

describe('the ranges', () => {
  /** A spec with every path at the end [end] of its range, moved by [by]. */
  function at(end: 'MIN' | 'MAX', by: number): MemberSpec {
    const of = (name: string) => TACTIC_LIMITS[`${name}_${end}` as 'STAR_MIN'] + by;
    return {
      star: of('STAR'),
      weaponStar: of('WEAPON_STAR'),
      weaponLevel: of('WEAPON_LEVEL'),
      skills: { ex: of('EX_SKILL'), basic: of('SKILL'), enhanced: of('SKILL'), sub: of('SKILL') },
      equipmentTiers: Array(3).fill(of('EQUIPMENT_TIER')),
      uniqueItemTier: of('UNIQUE_ITEM_TIER'),
      bondRank: of('BOND_RANK'),
      potential: { maxHp: of('POTENTIAL'), attack: of('POTENTIAL'), healing: of('POTENTIAL') },
    };
  }

  it('take both ends and refuse one past them, at every place', () => {
    expect(specBreaks(content(at('MIN', 0)).document)).toEqual([]);
    expect(specBreaks(content(at('MAX', 0)).document)).toEqual([]);
    expect(specBreaks(content(at('MIN', -1)).document)).toHaveLength(SPEC_PATHS.length);
    expect(specBreaks(content(at('MAX', 1)).document)).toHaveLength(SPEC_PATHS.length);
  });

  it('say which value and which end, at the member’s field', () => {
    const errors = ruleErrors(content({ star: 0, skills: { ex: 6 }, equipmentTiers: [11] }));
    expect(errors.map((error) => [error.text, error.field])).toEqual([
      [
        '성급은 1부터입니다.',
        { area: 'member', party: 0, slot: 'striker1', field: 'spec', spec: 'star' },
      ],
      [
        'EX 스킬은 5까지입니다.',
        { area: 'member', party: 0, slot: 'striker1', field: 'spec', spec: 'skills.ex' },
      ],
      [
        '1칸 장비 티어는 10까지입니다.',
        { area: 'member', party: 0, slot: 'striker1', field: 'spec', spec: 'equipmentTiers.0' },
      ],
    ]);
    expect(fieldPlace(errors[0].field, content(null))).toBe('1파티 · 구성원 스펙');
  });

  it('read alike when the server refuses the value', () => {
    const sent = content({ potential: { attack: 26 } });
    const [error] = serverErrors(
      [
        {
          path: '/tactic/document/parties/0/members/0/spec/potential/attack',
          reason: 'numberOutOfRange',
        },
      ],
      sent,
    );
    expect(error.text).toBe('공격력은 25까지입니다.');
    expect(error.field).toMatchObject({ field: 'spec', spec: 'potential.attack' });
    expect(
      pathToField('/tactic/document/parties/0/members/0/spec/equipmentTiers', sent),
    ).toMatchObject({ spec: 'equipmentTiers.0' });
  });

  it('drop a refusal once the value or the student there is another', () => {
    const sent = content({ bondRank: 100, star: 5 });
    const [error] = serverErrors(
      [{ path: '/tactic/document/parties/0/members/0/spec/bondRank', reason: 'numberOutOfRange' }],
      sent,
    );
    expect(stillRefused(error, sent, content({ bondRank: 100, star: 4 }))).toBe(true);
    expect(stillRefused(error, sent, content({ bondRank: 99 }))).toBe(false);
    const other = content({ bondRank: 100 });
    other.document.parties[0].members[0].studentId = 9001;
    expect(stillRefused(error, sent, other)).toBe(false);
  });
});
