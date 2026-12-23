import { describe, expect, it } from 'vitest';
import type { MemberSpec, TacticContent } from '../api';
import { EXAMPLE } from '../testing/tacticFixtures';
import { fieldPlace, ruleErrors, serverErrors, stillRefused } from './editor/fieldErrors';
import { pathToField } from './editor/reasons';
import { specBreaks, uniqueItemBreaks } from './editor/specRules';
import { TACTIC_LIMITS } from './limits';
import { hasSpec, perfectSpec, SPEC_PATHS, shownSpec, specRow, specSummary } from './spec';

// Plan step 9, sections 4.5 and 4.6: how a spec is written on the screens and checked.

/** The example with [spec] on its first member. */
function content(spec: MemberSpec | null): TacticContent {
  const document = structuredClone(EXAMPLE);
  document.parties[0].members[0].spec = spec;
  return { title: '', document } as TacticContent;
}

const FULL: MemberSpec = {
  level: 87,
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
    expect(specSummary(FULL)).toEqual({ shown: '5성 · 전무 4', spoken: '5성, 전무 4성' });
    expect(specSummary({ star: 3 })).toEqual({ shown: '3성', spoken: '3성' });
    expect(specSummary({ weaponStar: 2 })).toEqual({ shown: '전무 2', spoken: '전무 2성' });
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
      level: '87',
      star: '5성, 전무 4성',
      weapon: 'Lv60',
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
      level: null,
      star: null,
      weapon: 'Lv30',
      skills: '—/7/—/—',
      equipment: null,
      uniqueItem: null,
      bond: null,
      potential: '—/—/0',
    });
    expect(Object.values(specRow({ skills: {}, equipmentTiers: [] }))).toEqual(Array(8).fill(null));
    // The star column says the student's star alone without a unique weapon star (34.1).
    expect(specRow({ star: 4 }).star).toBe('4성');
  });

  it('knows whether anything is written, a level 0 included', () => {
    expect(hasSpec({ potential: { maxHp: 0 } })).toBe(true);
    expect(hasSpec({ skills: {}, potential: { maxHp: null }, star: null })).toBe(false);
    expect(hasSpec(undefined)).toBe(false);
  });
});

describe('the unique item', () => {
  it('counts a tier written for a student with none, at its cell', () => {
    const none = () => false;
    const written = content({ uniqueItemTier: 1 });
    expect(uniqueItemBreaks(written.document, none)).toEqual([
      '/parties/0/members/0/spec/uniqueItemTier',
    ]);
    expect(uniqueItemBreaks(written.document, () => true)).toEqual([]);
    expect(uniqueItemBreaks(content({ star: 5 }).document, none)).toEqual([]);
    const [error] = ruleErrors(written, none);
    expect(error).toMatchObject({
      reason: 'noUniqueItem',
      text: '애용품이 없는 학생입니다. 애용품 칸을 비워 주세요.',
      field: { area: 'member', party: 0, slot: 'striker1', field: 'spec', spec: 'uniqueItemTier' },
    });
    // Without the students' list, everyone is taken to have one.
    expect(ruleErrors(written)).toEqual([]);
  });
});

// Q17: both 줄 and 만, for a party with a student; the server refuses the save without them.
describe('시작 체력', () => {
  const withHp = (startHp: TacticContent['document']['parties'][number]['startHp']) => {
    const edited = content(null);
    edited.document.parties[0].startHp = startHp;
    return edited;
  };

  it('is required, both values, for a party with a student', () => {
    expect(ruleErrors(withHp({ bars: 111, man: 1000 }))).toEqual([]);
    for (const hp of [undefined, {}, { bars: 111 }, { man: 1000 }]) {
      expect(ruleErrors(withHp(hp))).toMatchObject([
        {
          reason: 'startHpRequired',
          text: '시작 체력을 넣어 주세요.',
          field: { area: 'party', party: 0, field: 'startHp' },
        },
      ]);
    }
  });

  it('drops the server refusal once the party has both values or no student', () => {
    const sent = withHp(undefined);
    const [error] = serverErrors(
      [{ path: '/tactic/document/parties/0/startHp', reason: 'startHpRequired' }],
      sent,
    );
    expect(stillRefused(error, sent, withHp({ bars: 111 }))).toBe(true);
    expect(stillRefused(error, sent, withHp({ bars: 111, man: 1000 }))).toBe(false);
    const empty = withHp(undefined);
    empty.document.parties[0].members = [];
    expect(stillRefused(error, sent, empty)).toBe(false);
  });

  it('is not asked of a party with no student', () => {
    const edited = withHp(undefined);
    edited.document.parties[0].members = [];
    edited.document.parties[0].startSkills = [];
    expect(ruleErrors(edited)).toEqual([]);
  });
});

describe('퍼펙트', () => {
  it('writes the highest values over the old ones, the bond and the potential left', () => {
    const before: MemberSpec = {
      level: 10,
      star: 3,
      skills: { ex: 1 },
      equipmentTiers: [2],
      bondRank: 20,
      potential: { attack: 5 },
    };
    expect(perfectSpec(before, true)).toEqual({
      level: 90,
      star: 5,
      weaponStar: 4,
      weaponLevel: 60,
      skills: { ex: 5, basic: 10, enhanced: 10, sub: 10 },
      equipmentTiers: [10, 10, 10],
      uniqueItemTier: 2,
      bondRank: 20,
      potential: { attack: 5 },
    });
  });

  it('puts no unique item in for a student with none, and leaves an old one alone', () => {
    expect(perfectSpec(null, false)).not.toHaveProperty('uniqueItemTier');
    expect(perfectSpec({ uniqueItemTier: 1 }, false).uniqueItemTier).toBe(1);
    expect(perfectSpec(undefined, true).uniqueItemTier).toBe(2);
  });

  it('is shown over the stored spec only while the member is marked', () => {
    const spec: MemberSpec = { level: 10, bondRank: 20 };
    expect(shownSpec({ spec }, true)).toBe(spec);
    expect(shownSpec({ spec, perfect: true }, true)).toEqual(perfectSpec(spec, true));
    expect(spec).toEqual({ level: 10, bondRank: 20 });
  });
});

describe('the ranges', () => {
  /** A spec with every path at the end [end] of its range, moved by [by]. */
  function at(end: 'MIN' | 'MAX', by: number): MemberSpec {
    const of = (name: string) => TACTIC_LIMITS[`${name}_${end}` as 'STAR_MIN'] + by;
    return {
      level: of('LEVEL'),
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
    // The example's party has the old-style name "1파티", which stays.
    expect(fieldPlace(errors[0].field, content(null))).toBe('1파티 · 학생 스펙');
    const unnamed = content(null);
    delete unnamed.document.parties[0].name;
    expect(fieldPlace(errors[0].field, unnamed)).toBe('파티1 · 학생 스펙');
  });

  it('name the unique weapon 전무, outside the student detail (user 2026-12-23)', () => {
    const errors = ruleErrors(content({ star: 5, weaponStar: 5, weaponLevel: 61 }));
    expect(errors.map((error) => error.text)).toEqual([
      '전무 성급은 4까지입니다.',
      '전무 레벨은 60까지입니다.',
    ]);
  });

  it('take the level from 1 to 90', () => {
    const errors = ruleErrors(content({ level: 91 }));
    expect(errors.map((error) => [error.text, error.field])).toEqual([
      [
        '레벨은 90까지입니다.',
        { area: 'member', party: 0, slot: 'striker1', field: 'spec', spec: 'level' },
      ],
    ]);
    expect(ruleErrors(content({ level: 0 }))[0].text).toBe('레벨은 1부터입니다.');
    expect(ruleErrors(content({ level: 1 }))).toEqual([]);
    expect(ruleErrors(content({ level: 90 }))).toEqual([]);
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
