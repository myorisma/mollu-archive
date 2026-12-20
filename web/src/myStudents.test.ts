import { describe, expect, it } from 'vitest';
import type { MyStudent, Student } from './api';
import {
  cardLabel,
  countLine,
  defaultSort,
  EMPTY_FILTER,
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

  it('collapses the sidebar on 내 학생 only, measured as if it were open, and a choice wins', () => {
    // 1158px window: 1158 - 240 - 64 - 15 = 839 with the sidebar open.
    expect(narrowForPanel(839, 16, false)).toBe(true);
    // Collapsed, the column is 168px wider; measured as if open it still does not fit.
    expect(narrowForPanel(839 + 168, 16, true)).toBe(true);
    expect(narrowForPanel(840 + 168, 16, true)).toBe(false);
    const screen = { besidePage: true, narrowForEditor: false, narrowForPanel: true };
    expect(railFor(null, '/me/students', screen)).toBe(true);
    expect(railFor(null, '/me/tactics', screen)).toBe(false);
    expect(railFor(false, '/me/students', screen)).toBe(false);
    expect(railFor(null, '/me/students', { ...screen, besidePage: false })).toBe(false);
  });
});
