import { describe, expect, it } from 'vitest';
import type { Member, MyStudent, Student, TacticContent } from './api';
import {
  cardLabel,
  countLine,
  defaultSort,
  EMPTY_FILTER,
  fillLine,
  fillParty,
  filterCount,
  filterPlace,
  filterStudents,
  formChanged,
  offReason,
  ownedMap,
  parseRecruitedOn,
  readForm,
  scrollCue,
  sortStudents,
  specForm,
  toggled,
  withFormDates,
  withStar,
  withStarChoice,
} from './myStudents';
import { narrowForPanel, railFor } from './navRail';

function student(id: number, name: string, changes: Partial<Student> = {}): Student {
  return {
    id,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    position: 'front',
    ...changes,
  };
}

function mine(studentId: number, changes: Partial<MyStudent> = {}): MyStudent {
  return { studentId, spec: {}, updatedAt: '2026-12-20T00:00:00Z', ...changes };
}

const ARU = student(1, '아루', { releasedOn: '2021-02-04', role: 'striker' });
const HINA = student(2, '히나', {
  releasedOn: '2021-11-01',
  role: 'striker',
  attackType: 'pierce',
  defenseType: 'heavy',
  position: 'back',
});
const SERIKA = student(3, '세리카', { role: 'striker', tacticRole: 'tanker' });
const AYANE = student(4, '아야네', {
  role: 'special',
  tacticRole: 'healer',
  position: 'back',
  releasedOn: '2021-02-04',
});
const SWIM = student(5, '아루(새해)', { releasedOn: '2022-01-25', aliases: ['설날아루'] });
const ALL = [ARU, HINA, SERIKA, AYANE, SWIM];

const names = (list: readonly Student[]) => list.map((each) => each.name);

describe('filters (direction.md 67.1a)', () => {
  const owned = ownedMap([mine(2), mine(4)]);

  it('takes none pressed in a group as every value', () => {
    expect(filterStudents(ALL, owned, EMPTY_FILTER)).toHaveLength(5);
  });

  it('ORs within a group and ANDs across groups', () => {
    const filter = { ...EMPTY_FILTER, positions: ['back' as const], roles: ['striker' as const] };
    expect(names(filterStudents(ALL, owned, filter))).toEqual(['히나']);
    const either = { ...EMPTY_FILTER, attackTypes: ['pierce' as const, 'explosion' as const] };
    expect(filterStudents(ALL, owned, either)).toHaveLength(5);
  });

  it('filters by ownership, and the table keeps owned students only without the 보유 group', () => {
    expect(names(filterStudents(ALL, owned, { ...EMPTY_FILTER, ownership: ['missing'] }))).toEqual([
      '아루',
      '세리카',
      '아루(새해)',
    ]);
    const missing = { ...EMPTY_FILTER, ownership: ['missing' as const] };
    expect(names(filterStudents(ALL, owned, missing, true))).toEqual(['히나', '아야네']);
  });

  it('searches names and aliases as the student picker does', () => {
    expect(names(filterStudents(ALL, owned, { ...EMPTY_FILTER, query: '아루' }))).toEqual([
      '아루',
      '아루(새해)',
    ]);
    expect(names(filterStudents(ALL, owned, { ...EMPTY_FILTER, query: '설날' }))).toEqual([
      '아루(새해)',
    ]);
  });

  it('counts the set groups and toggles values', () => {
    expect(filterCount(EMPTY_FILTER, false)).toBe(0);
    expect(filterCount({ ...EMPTY_FILTER, query: ' 아 ', roles: ['special'] }, false)).toBe(2);
    // The 표 view has no 보유 group: a 보유 chip left from the cards does not count there.
    expect(filterCount({ ...EMPTY_FILTER, ownership: ['owned'] }, false)).toBe(1);
    expect(filterCount({ ...EMPTY_FILTER, ownership: ['owned'] }, true)).toBe(0);
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('sorts (direction.md 67.1 "Sort")', () => {
  it('defaults to 이름순 while no student has a 출시일', () => {
    expect(defaultSort(false)).toBe('name');
    expect(defaultSort(true)).toBe('latest');
  });

  it('sorts 최신순 newest first, an unknown date last, then by name; owned first', () => {
    const owned = ownedMap([mine(1)]);
    expect(names(sortStudents(ALL, owned, 'latest', false))).toEqual([
      '아루(새해)',
      '히나',
      '아루',
      '아야네',
      '세리카',
    ]);
    expect(names(sortStudents(ALL, owned, 'latest', true))).toEqual([
      '아루',
      '아루(새해)',
      '히나',
      '아야네',
      '세리카',
    ]);
  });

  it('dates both 폼 of a two-폼 student by the earlier 출시일, also once a filter splits them', () => {
    // Made-up pair: a banner names 21 only; the link sits on 20 alone.
    const plain = student(20, '사아', { linkedStudentId: 21, tacticRole: 'tanker' });
    const armed = student(21, '사아(변신)', { releasedOn: '2024-01-01' });
    const dated = withFormDates([ARU, plain, armed, SERIKA]);
    expect(dated.map((each) => each.releasedOn ?? null)).toEqual([
      '2021-02-04',
      '2024-01-01',
      '2024-01-01',
      null,
    ]);
    const tankers = filterStudents(dated, new Map(), { ...EMPTY_FILTER, tacticRoles: ['tanker'] });
    expect(names(sortStudents(tankers, new Map(), 'latest', false))).toEqual(['사아', '세리카']);
  });

  it('sorts ★순 by the star then the weapon star, and 모집순 by 모집한 날', () => {
    const owned = ownedMap([
      mine(1, { spec: { star: 5, weaponStar: 2 }, recruitedOn: '2025-01-01' }),
      mine(2, { spec: { star: 5, weaponStar: 3 } }),
      mine(3, { spec: { star: 3 }, recruitedOn: '2026-01-01' }),
    ]);
    expect(names(sortStudents(ALL, owned, 'star', true))).toEqual([
      '히나',
      '아루',
      '세리카',
      '아루(새해)',
      '아야네',
    ]);
    expect(names(sortStudents(ALL, owned, 'recruited', true))).toEqual([
      '세리카',
      '아루',
      '히나',
      '아루(새해)',
      '아야네',
    ]);
  });

  it('says the count, the split and the order', () => {
    const owned = ownedMap([mine(1)]);
    expect(countLine(ALL, owned, 'name', false)).toEqual({
      count: '5명',
      detail: '보유 1 · 미보유 4 · 이름순',
    });
    expect(countLine([ARU], owned, 'star', true)).toEqual({
      count: '1명',
      detail: '보유 학생 · ★순',
    });
  });
});

describe('the values (direction.md 67.3, the editor 성장 표 rules)', () => {
  it('sets the star cell, emptying the values that open at 5 under ★5', () => {
    expect(withStarChoice({ level: 90 }, 'w3')).toEqual({ level: 90, star: 5, weaponStar: 3 });
    expect(withStarChoice({ star: 5, weaponLevel: 30, potential: { maxHp: 5 } }, '4')).toEqual({
      star: 4,
    });
    expect(withStarChoice({ star: 5, weaponStar: 1 }, '')).toEqual({});
  });

  it('reads a form, or says what is wrong where', () => {
    const form = specForm(mine(1, { spec: { star: 5, level: 90 }, recruitedOn: '2025-03-01' }));
    expect(readForm(form, true)).toEqual({
      ok: true,
      spec: { star: 5, level: 90 },
      recruitedOn: '2025-03-01',
    });
    const wrong = {
      ...form,
      texts: { ...form.texts, level: '91', 'skills.ex': 'a' },
      date: '2025-02-30',
    };
    const read = readForm(wrong, true);
    expect(read.ok).toBe(false);
    expect(read.ok ? null : Object.keys(read.problems).sort()).toEqual([
      'date',
      'level',
      'skills.ex',
    ]);
  });

  it('turns off what the editor turns off', () => {
    const form = withStar(specForm(mine(1, { spec: { star: 5, weaponLevel: 30 } })), '3');
    expect(form.texts.weaponLevel).toBe('');
    expect(offReason(form, 'weaponLevel', true)).toBe('5성부터 입력할 수 있습니다.');
    expect(offReason(form, 'uniqueItemTier', false)).toBe('애용품이 없는 학생입니다.');
    expect(offReason(form, 'equipmentTiers.1', true)).toBe('1칸을 먼저 입력하세요.');
    expect(offReason(form, 'equipmentTiers.0', true)).toBeNull();
    // Every slot behind an empty one, not the next alone.
    const gap = specForm(mine(1, { spec: { equipmentTiers: [8, 7, 6] } }));
    gap.texts['equipmentTiers.0'] = '';
    expect(offReason(gap, 'equipmentTiers.2', true)).toBe('2칸을 먼저 입력하세요.');
  });

  it('tells a changed form from a saved one', () => {
    const saved = mine(1, { spec: { star: 5 }, recruitedOn: null });
    expect(formChanged(specForm(saved), saved, true)).toBe(false);
    expect(formChanged({ ...specForm(saved), date: '2026-12-20' }, saved, true)).toBe(true);
  });

  it('takes 모집한 날 as empty, a real date, or wrong', () => {
    expect(parseRecruitedOn('  ')).toBeNull();
    expect(parseRecruitedOn('2024-02-29')).toBe('2024-02-29');
    expect(parseRecruitedOn('2023-02-29')).toBeUndefined();
    expect(parseRecruitedOn('2024/02/01')).toBeUndefined();
  });

  it('names a card for a screen reader', () => {
    expect(cardLabel('아루', undefined)).toBe('아루, 미보유, 눌러서 보유로 추가');
    expect(cardLabel('아루', mine(1, { spec: { star: 5 } }))).toBe('아루, ★5');
    expect(cardLabel('아루', mine(1, { spec: { star: 5, weaponStar: 3 } }))).toBe(
      '아루, 전용무기 ★3',
    );
    expect(cardLabel('아루', mine(1))).toBe('아루');
  });
});

describe('layout by the main column (direction.md 67.1)', () => {
  it('cues the sides of the table with hidden columns, 1px of them as none (67.2)', () => {
    const cue = (left: number, room = 341) => scrollCue(left, room, 1171);
    expect(cue(0)).toEqual({ start: false, end: true });
    expect(cue(1)).toEqual({ start: false, end: true });
    expect(cue(2)).toEqual({ start: true, end: true });
    expect(cue(828)).toEqual({ start: true, end: true });
    // Scrolled positions are fractions at some zooms: the end is within 1px.
    expect(cue(829.4)).toEqual({ start: true, end: false });
    expect(cue(830)).toEqual({ start: true, end: false });
    expect(cue(0, 1171)).toEqual({ start: false, end: false });
  });

  it('puts the filters beside from 52.5rem, in a dropdown under it, in a sheet on a phone', () => {
    expect(filterPlace(840, 16, false, false)).toBe('side');
    expect(filterPlace(839, 16, false, false)).toBe('dropdown');
    expect(filterPlace(2000, 16, true, false)).toBe('sheet');
  });

  it('puts them beside the table only where both fit whole, from 94rem', () => {
    expect(filterPlace(1504, 16, false, true)).toBe('side');
    expect(filterPlace(1503, 16, false, true)).toBe('dropdown');
    expect(filterPlace(2000, 16, true, true)).toBe('sheet');
  });

  it('collapses the sidebar on 내 학생 and 학생부 only, measured as if it were open, and a choice wins', () => {
    // 1158px window: 1158 - 240 - 64 - 15 = 839 with the sidebar open.
    expect(narrowForPanel(839, 16, false)).toBe(true);
    // Collapsed, the column is 168px wider; measured as if open it still does not fit.
    expect(narrowForPanel(839 + 168, 16, true)).toBe(true);
    expect(narrowForPanel(840 + 168, 16, true)).toBe(false);
    const screen = { besidePage: true, narrowForEditor: false, narrowForPanel: true };
    expect(railFor(null, '/me/students', screen)).toBe(true);
    expect(railFor(null, '/me/tactics', screen)).toBe(false);
    // 학생부 keeps the same step (direction.md 68.1).
    expect(railFor(null, '/students', screen)).toBe(true);
    expect(railFor(false, '/students', screen)).toBe(false);
    expect(railFor(false, '/me/students', screen)).toBe(false);
    expect(railFor(null, '/me/students', { ...screen, besidePage: false })).toBe(false);
  });
});

describe('내 학생으로 채우기 (67.5, my students plan 7)', () => {
  const mine = (studentId: number, spec: MyStudent['spec']): MyStudent => ({
    studentId,
    spec,
    recruitedOn: null,
    updatedAt: '2026-12-20T00:00:00Z',
  });
  const content = (...parties: Member[][]) =>
    ({
      document: {
        schemaVersion: 2,
        parties: parties.map((members) => ({ members, startSkills: [], steps: [] })),
      },
    }) as unknown as TacticContent;
  const row = (studentId: number, changes: Partial<Member> = {}): Member => ({
    slot: 'striker1',
    studentId,
    assist: false,
    ...changes,
  });
  const specOf = (after: TacticContent, party = 0, member = 0) =>
    after.document.parties[party].members[member].spec;

  it('copies every value of an owned student, over what the row had', () => {
    const spec = {
      star: 5,
      weaponStar: 3,
      level: 90,
      weaponLevel: 50,
      bondRank: 20,
      skills: { ex: 5, basic: 10, enhanced: 9, sub: 8 },
      equipmentTiers: [9, 8, 7],
      uniqueItemTier: 2,
      potential: { maxHp: 1, attack: 25, healing: 3 },
    };
    const before = content([row(1, { spec: { star: 3, level: 12, skills: { ex: 1 } } })]);
    expect(specOf(fillParty(before, 0, ownedMap([mine(1, spec)])))).toEqual(spec);
  });

  it('leaves what 내 학생 does not say, and a student not in it', () => {
    const before = content([
      row(1, { spec: { level: 80, equipmentTiers: [9, 9, 9] } }),
      row(2, { slot: 'striker2', spec: { level: 70 } }),
    ]);
    const after = fillParty(before, 0, ownedMap([mine(1, { star: 4, equipmentTiers: [7] })]));
    expect(specOf(after)).toEqual({ star: 4, level: 80, equipmentTiers: [7, 9, 9] });
    expect(after.document.parties[0].members[1]).toBe(before.document.parties[0].members[1]);
  });

  it('keeps the star cell one value: no old weapon star or ★5 value under a lower star', () => {
    const before = content([
      row(1, { spec: { star: 5, weaponStar: 4, weaponLevel: 60, potential: { attack: 25 } } }),
      row(2, { slot: 'striker2', spec: { star: 5, weaponStar: 4 } }),
      row(3, { slot: 'striker3', spec: { star: 3 } }),
    ]);
    const after = fillParty(
      before,
      0,
      ownedMap([mine(1, { star: 4 }), mine(2, { star: 5 }), mine(3, { weaponLevel: 40 })]),
    );
    expect(specOf(after, 0, 0)).toEqual({ star: 4 });
    expect(specOf(after, 0, 1)).toEqual({ star: 5 });
    expect(specOf(after, 0, 2)).toEqual({ star: 3 });
  });

  it('fills under a 퍼펙트 row, which stays 퍼펙트, and only the party asked for', () => {
    const before = content([row(1)], [row(1, { perfect: true })]);
    const after = fillParty(before, 1, ownedMap([mine(1, { level: 50 })]));
    expect(after.document.parties[0]).toBe(before.document.parties[0]);
    expect(after.document.parties[1].members[0]).toEqual(
      row(1, { perfect: true, spec: { level: 50 } }),
    );
  });

  it('gives the same content back when nothing changes', () => {
    const before = content([row(1, { spec: { level: 50 } }), row(2, { slot: 'striker2' })]);
    const owned = ownedMap([mine(1, { level: 50 }), mine(2, {})]);
    expect(fillParty(before, 0, owned)).toBe(before);
  });

  it('leaves a 조력자 alone, though the author owns the student', () => {
    const before = content([row(1, { assist: true, spec: { level: 80 } })]);
    const owned = ownedMap([mine(1, { level: 50 })]);
    expect(fillParty(before, 0, owned)).toBe(before);
  });

  /** The toast's sentence for a party of [members] filled from [owned]. */
  const said = (members: Member[], owned: MyStudent[]) => {
    const map = ownedMap(owned);
    const slots = ['striker1', 'striker2', 'striker3', 'special1'] as const;
    members = members.map((member, at) => ({ ...member, slot: slots[at] }));
    const after = fillParty(content(members), 0, map).document.parties[0].members;
    return fillLine(members, after, map);
  };
  const helper = row(9, { slot: 'special1', assist: true });

  it('says how many rows changed and how many students are not in 내 학생', () => {
    const owned = [mine(1, { level: 50 }), mine(2, { level: 60 }), mine(9, { level: 1 })];
    expect(said([row(1), row(3), row(4), helper], owned)).toBe(
      '1명을 채웠습니다. 2명은 내 학생에 없습니다.',
    );
    expect(said([row(1), row(2), helper], owned)).toBe('2명을 채웠습니다.');
    // Filled again after one value was typed over: the other row is as it was.
    expect(said([row(1, { spec: { level: 50 } }), row(2, { spec: { level: 9 } })], owned)).toBe(
      '1명을 채웠습니다.',
    );
  });

  it('says why nothing changed', () => {
    const owned = [mine(1, { level: 50 }), mine(2, {})];
    const same = row(1, { spec: { level: 50 } });
    expect(said([same, row(2)], owned)).toBe('바꿀 값이 없습니다.');
    expect(said([same, row(3)], owned)).toBe('바꿀 값이 없습니다. 1명은 내 학생에 없습니다.');
    expect(said([row(3), row(4), helper], owned)).toBe('2명은 내 학생에 없습니다.');
    expect(said([row(2)], owned)).toBe('내 학생에 적은 값이 없습니다.');
    expect(said([row(2), row(3)], owned)).toBe(
      '내 학생에 적은 값이 없습니다. 1명은 내 학생에 없습니다.',
    );
    expect(said([helper], owned)).toBe('채울 학생이 없습니다.');
  });
});
