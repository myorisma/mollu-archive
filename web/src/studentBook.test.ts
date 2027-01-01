import { describe, expect, it } from 'vitest';
import type { Student } from './api';
import { withFormDates } from './myStudents';
import {
  BOOK_ORDERS,
  type BookFilter,
  bookFilterCount,
  bookQuery,
  bookSchools,
  EMPTY_BOOK,
  filterBook,
  parseBook,
  sortBook,
} from './studentBook';

const EMPTY_FILTER = EMPTY_BOOK;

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

const OLD = student(1, '가나', { releasedOn: '2021-02-04' });
const NEW = student(2, '다라', { releasedOn: '2024-05-01', role: 'special', position: 'back' });
const NO_DATE = student(3, '마바', { tacticRole: 'healer' });
const JP_OLD = student(10, '사아', { releasedGlobal: false, attackType: 'pierce' });
const JP_NEW = student(20, '자차', { releasedGlobal: false, defenseType: 'heavy' });
const SHORT = student(4, '카타(수영복)', { aliases: ['수카타'] });
const ALL = [OLD, NEW, NO_DATE, JP_OLD, JP_NEW, SHORT];

const names = (list: readonly Student[]) => list.map((each) => each.name);

describe('학생부 orders (direction.md 68.1)', () => {
  it('offers 최신순 and 이름순 only', () => {
    expect(BOOK_ORDERS).toEqual(['latest', 'name']);
  });

  it('puts 예정 students first in 최신순, the newest id first, then by 출시일', () => {
    expect(names(sortBook(ALL, 'latest'))).toEqual([
      '자차',
      '사아',
      '다라',
      '가나',
      '마바',
      '카타(수영복)',
    ]);
  });

  it('orders the 예정 students by their first Japanese run, newest first, not by id block', () => {
    const upcoming = (id: number, name: string, jpReleasedOn?: string) =>
      student(id, name, { releasedGlobal: false, jpReleasedOn });
    const shuffled = [
      upcoming(26017, '이벤트', '2026-10-28'),
      upcoming(10151, '스트라이커', '2026-09-23'),
      upcoming(20065, '스페셜', '2026-12-23'),
      upcoming(10153, '같은날', '2026-10-28'),
      upcoming(10156, '스페셜과같은날', '2026-12-23'),
      upcoming(10001, '날짜없음'),
      upcoming(10002, '날짜없음2'),
      OLD,
    ];
    expect(names(sortBook(shuffled, 'latest'))).toEqual([
      '날짜없음2',
      '날짜없음',
      '스페셜',
      '스페셜과같은날',
      '이벤트',
      '같은날',
      '스트라이커',
      '가나',
    ]);
  });

  it('keeps both 폼 of a 예정 student together, by the earlier Japanese day of the two', () => {
    // Made-up pair: the link sits on 30 alone, and only 31 has a known day.
    const plain = student(30, '폼하나', { releasedGlobal: false, linkedStudentId: 31 });
    const other = student(31, '폼둘', { releasedGlobal: false, jpReleasedOn: '2026-10-01' });
    const between = student(40, '사이', { releasedGlobal: false, jpReleasedOn: '2026-09-01' });
    const newer = student(20, '최근', { releasedGlobal: false, jpReleasedOn: '2026-12-01' });
    expect(names(sortBook(withFormDates([plain, between, newer, other]), 'latest'))).toEqual([
      '최근',
      '폼둘',
      '폼하나',
      '사이',
    ]);
  });

  it('sorts by name only in 이름순, 예정 students among the rest', () => {
    expect(names(sortBook(ALL, 'name'))).toEqual([
      '가나',
      '다라',
      '마바',
      '사아',
      '자차',
      '카타(수영복)',
    ]);
  });
});

describe('학생부 filters', () => {
  it('match the groups and the name, short aliases too', () => {
    expect(names(filterBook(ALL, { ...EMPTY_FILTER, query: '수카타' }))).toEqual(['카타(수영복)']);
    expect(names(filterBook(ALL, { ...EMPTY_FILTER, roles: ['special'] }))).toEqual(['다라']);
    expect(names(filterBook(ALL, { ...EMPTY_FILTER, attackTypes: ['pierce'] }))).toEqual(['사아']);
    expect(names(filterBook(ALL, { ...EMPTY_FILTER, defenseTypes: ['heavy'] }))).toEqual(['자차']);
    expect(names(filterBook(ALL, { ...EMPTY_FILTER, positions: ['back'] }))).toEqual(['다라']);
    expect(names(filterBook(ALL, { ...EMPTY_FILTER, tacticRoles: ['healer'] }))).toEqual(['마바']);
  });
});

describe('the 학생부 address (68.1 "Filter state in the address")', () => {
  it('is empty for no filter and the default order', () => {
    expect(bookQuery(EMPTY_FILTER, 'latest', 'latest')).toBe('');
    expect(parseBook('', 'latest')).toEqual({ filter: EMPTY_FILTER, order: 'latest' });
  });

  it('writes every group and the order, and reads them back', () => {
    const filter = {
      ...EMPTY_FILTER,
      query: '호시노 수영복',
      roles: ['special'],
      attackTypes: ['pierce', 'mystic'],
      defenseTypes: ['heavy'],
      positions: ['back'],
      tacticRoles: ['healer', 'supporter'],
    } as const;
    const query = bookQuery(filter, 'name', 'latest');
    expect(query).toBe(
      'q=%ED%98%B8%EC%8B%9C%EB%85%B8+%EC%88%98%EC%98%81%EB%B3%B5&sort=name&class=special' +
        '&attackType=pierce&attackType=mystic&defenseType=heavy&position=back' +
        '&role=healer&role=supporter',
    );
    expect(parseBook(`?${query}`, 'latest')).toEqual({ filter, order: 'name' });
  });

  it('leaves out the order when it is the default', () => {
    expect(bookQuery(EMPTY_FILTER, 'name', 'name')).toBe('');
    expect(bookQuery(EMPTY_FILTER, 'latest', 'name')).toBe('sort=latest');
  });

  it('drops values it does not know, and the member-only orders', () => {
    expect(
      parseBook('?sort=star&class=boss&attackType=fire&position=front&position=front&x=1', 'name'),
    ).toEqual({ filter: { ...EMPTY_FILTER, positions: ['front'] }, order: 'name' });
    expect(parseBook('?sort=recruited', 'latest').order).toBe('latest');
  });

  it('keeps the groups in the plates order, whatever the address order', () => {
    expect(parseBook('?role=healer&role=dealer', 'latest').filter.tacticRoles).toEqual([
      'dealer',
      'healer',
    ]);
  });
});

describe('학생부 redo groups (Step 12 plan A2.1 item 3; spec 7 from 2026-12-23)', () => {
  const aptitude = (street: string, outdoor: string, indoor: string) =>
    ({ street, outdoor, indoor }) as Student['terrain'];
  const A = student(101, '가', {
    school: 'Abydos',
    weaponType: 'SG',
    terrain: aptitude('a', 'ss', 'b'),
    recruitKind: 'regular',
  });
  const B = student(102, '나', {
    school: 'Nowhere',
    weaponType: 'AR',
    terrain: aptitude('s', 'b', 'ss'),
    recruitKind: 'limited',
  });
  const C = student(103, '다', {
    school: 'Gehenna',
    weaponType: 'SG',
    terrain: aptitude('d', 's', 'a'),
    recruitKind: 'fes',
  });
  const BLANK = student(104, '라');
  const SOME = [A, B, C, BLANK];
  const pick = (part: Partial<BookFilter>) => names(filterBook(SOME, { ...EMPTY_BOOK, ...part }));

  it('match 학교 by code, 그 외 for a school with no short name, and nothing for a missing one', () => {
    expect(pick({ schools: ['Abydos'] })).toEqual(['가']);
    expect(pick({ schools: ['ETC'] })).toEqual(['나']);
    expect(pick({ schools: ['Abydos', 'Gehenna'] })).toEqual(['가', '다']);
  });

  it('offer a chip per school in the list: the mock order, then by code, 그 외 last', () => {
    const at = (id: number, school: string | null) => student(id, `s${id}`, { school });
    const chips = bookSchools([
      at(1, 'Sakugawa'),
      at(2, 'ETC'),
      at(3, 'Trinity'),
      at(4, 'Odyssey'),
      at(5, 'Abydos'),
      at(6, 'Abydos'),
      at(7, 'Nowhere'),
      at(8, null),
    ]);
    expect(chips).toEqual([
      { value: 'Abydos', label: '아비도스', full: '아비도스' },
      { value: 'Trinity', label: '트리니티', full: '트리니티' },
      { value: 'Odyssey', label: '오디세이아', full: '오디세이아' },
      { value: 'Sakugawa', label: '사쿠가와', full: '사쿠가와 중학교' },
      { value: 'ETC', label: '그 외', full: '그 외' },
    ]);
    expect(bookSchools([at(1, 'Gehenna')]).map((chip) => chip.value)).toEqual(['Gehenna']);
  });

  it('match 무기 종류 and 모집 유형', () => {
    expect(pick({ weaponTypes: ['SG'] })).toEqual(['가', '다']);
    expect(pick({ recruitKinds: ['limited', 'fes'] })).toEqual(['나', '다']);
    expect(pick({ weaponTypes: ['SG'], recruitKinds: ['fes'] })).toEqual(['다']);
  });

  it('지형 적성: a terrain matches the students whose best aptitude is there, whatever the grade', () => {
    // 가 is best outdoors (SS), 나 indoors (SS), 다 outdoors (S): 다's S outdoors still counts.
    expect(pick({ terrains: ['outdoor'] })).toEqual(['가', '다']);
    expect(pick({ terrains: ['indoor'] })).toEqual(['나']);
    // 나 has S in the street, but its best is indoors.
    expect(pick({ terrains: ['street'] })).toEqual([]);
    expect(pick({ terrains: ['street', 'indoor'] })).toEqual(['나']);
  });

  it('지형 적성: a tie at the top grade matches each tied terrain; no aptitude matches none', () => {
    const tied = student(105, '마', { terrain: aptitude('s', 'a', 's') });
    const both = [tied, BLANK];
    const of = (terrains: BookFilter['terrains']) =>
      names(filterBook(both, { ...EMPTY_BOOK, terrains }));
    expect(of(['street'])).toEqual(['마']);
    expect(of(['indoor'])).toEqual(['마']);
    expect(of(['outdoor'])).toEqual([]);
  });

  it('count 지형 적성 as one group on the badge', () => {
    expect(bookFilterCount(EMPTY_BOOK)).toBe(0);
    expect(
      bookFilterCount({
        ...EMPTY_BOOK,
        roles: ['special'],
        schools: ['Abydos'],
        weaponTypes: ['SG'],
        terrains: ['outdoor', 'street'],
        recruitKinds: ['fes'],
      }),
    ).toBe(5);
  });

  it('go into the address and come back', () => {
    const filter: BookFilter = {
      ...EMPTY_BOOK,
      schools: ['Abydos', 'ETC'],
      weaponTypes: ['SG'],
      terrains: ['street', 'outdoor'],
      recruitKinds: ['welfare'],
    };
    const query = bookQuery(filter, 'latest', 'latest');
    expect(query).toBe(
      'kind=welfare&terrain=street&terrain=outdoor&school=Abydos&school=ETC&weapon=SG',
    );
    expect(parseBook(`?${query}`, 'latest').filter).toEqual(filter);
    // The grades of before 2026-12-23 are let go of.
    expect(parseBook('?terrain=sea&rank=ss&school=Nowhere', 'latest').filter).toEqual(EMPTY_BOOK);
    expect(parseBook('?terrain=indoor&rank=b', 'latest').filter.terrains).toEqual(['indoor']);
  });
});
