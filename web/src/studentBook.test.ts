import { describe, expect, it } from 'vitest';
import type { Student } from './api';
import {
  BOOK_ORDERS,
  type BookFilter,
  bookCountLine,
  bookFilterCount,
  bookQuery,
  bookSchools,
  EMPTY_BOOK,
  filterBook,
  parseBook,
  sortBook,
  terrainNote,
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

  it('count without the 보유 split', () => {
    expect(bookCountLine(ALL, 'latest')).toEqual({ count: '6명', detail: '최신순' });
    expect(bookCountLine([], 'name')).toEqual({ count: '0명', detail: '이름순' });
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

describe('학생부 redo groups (Step 12 plan A2.1 item 3)', () => {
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

  it('match 무기 종류 and 획득 유형', () => {
    expect(pick({ weaponTypes: ['SG'] })).toEqual(['가', '다']);
    expect(pick({ recruitKinds: ['limited', 'fes'] })).toEqual(['나', '다']);
    expect(pick({ weaponTypes: ['SG'], recruitKinds: ['fes'] })).toEqual(['다']);
  });

  it('지형 적성: a terrain and ranks means one of those ranks there', () => {
    expect(pick({ terrain: 'outdoor', ranks: ['ss', 's'] })).toEqual(['가', '다']);
    expect(pick({ terrain: 'indoor', ranks: ['a'] })).toEqual(['다']);
    expect(terrainNote('outdoor', ['s', 'ss'])).toBe('야외에서 SS·S');
  });

  it('지형 적성: a terrain alone means S or better there', () => {
    expect(pick({ terrain: 'street' })).toEqual(['나']);
    expect(pick({ terrain: 'outdoor' })).toEqual(['가', '다']);
    expect(terrainNote('street', [])).toBe('시가지에서 S 이상');
  });

  it('지형 적성: ranks alone means that rank on any terrain', () => {
    expect(pick({ ranks: ['d'] })).toEqual(['다']);
    expect(pick({ ranks: ['ss'] })).toEqual(['가', '나']);
    expect(terrainNote(null, ['ss'])).toBe('어느 지형이든 SS');
  });

  it('count 지형 적성 as one group on the badge', () => {
    expect(bookFilterCount(EMPTY_BOOK)).toBe(0);
    expect(
      bookFilterCount({
        ...EMPTY_BOOK,
        roles: ['special'],
        schools: ['Abydos'],
        weaponTypes: ['SG'],
        terrain: 'outdoor',
        ranks: ['s'],
        recruitKinds: ['fes'],
      }),
    ).toBe(5);
  });

  it('go into the address and come back', () => {
    const filter: BookFilter = {
      ...EMPTY_BOOK,
      schools: ['Abydos', 'ETC'],
      weaponTypes: ['SG'],
      terrain: 'outdoor',
      ranks: ['ss', 's'],
      recruitKinds: ['welfare'],
    };
    const query = bookQuery(filter, 'latest', 'latest');
    expect(query).toBe(
      'school=Abydos&school=ETC&weapon=SG&terrain=outdoor&rank=ss&rank=s&kind=welfare',
    );
    expect(parseBook(`?${query}`, 'latest').filter).toEqual(filter);
    expect(parseBook('?terrain=sea&rank=sss&school=Nowhere', 'latest').filter).toEqual(EMPTY_BOOK);
    expect(parseBook('?terrain=sea&terrain=indoor&terrain=street', 'latest').filter.terrain).toBe(
      'indoor',
    );
  });
});
