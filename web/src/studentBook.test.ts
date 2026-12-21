import { describe, expect, it } from 'vitest';
import type { Student } from './api';
import { EMPTY_FILTER } from './myStudents';
import {
  BOOK_ORDERS,
  bookCountLine,
  bookQuery,
  filterBook,
  parseBook,
  sortBook,
} from './studentBook';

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

  it('puts Japan-only students first in 최신순, the newest id first, then by 출시일', () => {
    expect(names(sortBook(ALL, 'latest'))).toEqual([
      '자차',
      '사아',
      '다라',
      '가나',
      '마바',
      '카타(수영복)',
    ]);
  });

  it('sorts by name only in 이름순, Japan-only students among the rest', () => {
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
