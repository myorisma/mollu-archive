import { describe, expect, it } from 'vitest';
import {
  matchedAlias,
  matchName,
  matchStudent,
  SEARCH_LIMIT,
  searchKeys,
  searchStudents,
  searchText,
} from './studentSearch';

const NAMES = [
  '히나',
  '히나(드레스)',
  '하나코',
  '하나에',
  '시로코',
  '시로코(수영복)',
  '시로코*테러',
  '호시노(무장)',
  '아코',
  '이로하',
  '실리카',
  '세리카(신년)',
];

const find = (query: string, names: readonly string[] = NAMES) =>
  searchStudents(names, query, (name) => ({ name }));

describe('searchText', () => {
  it('drops spaces, brackets and "*"', () => {
    expect(searchText(' 시로코 (수영복) ')).toBe('시로코수영복');
    expect(searchText('시로코*테러')).toBe('시로코테러');
    expect(searchText('호시노（무장）')).toBe('호시노무장');
  });

  it('composes decomposed Hangul and lowers Latin letters', () => {
    expect(searchText('시')).toBe('시');
    expect(searchText('ABC')).toBe('abc');
  });
});

describe('matchName', () => {
  it('finds the query inside the name', () => {
    expect(matchName('시로코', '시로')).toBe('start');
    expect(matchName('시로코(수영복)', '수영')).toBe('inside');
    expect(matchName('시로코', '아코')).toBeNull();
  });

  it('matches across the dropped brackets and spaces', () => {
    expect(matchName('시로코(수영복)', '시로코수영복')).toBe('start');
    expect(matchName('시로코(수영복)', '시로코 수영복')).toBe('start');
    expect(matchName('시로코(수영복)', '코(수')).toBe('inside');
    expect(matchName('시로코*테러', '코테')).toBe('inside');
  });

  it('takes initial consonants for syllables', () => {
    expect(matchName('시로코', 'ㅅㄹㅋ')).toBe('start');
    expect(matchName('히나', '히ㄴ')).toBe('start');
    expect(matchName('히나', 'ㅎ나')).toBe('start');
    expect(matchName('시로코(수영복)', 'ㅅㅇㅂ')).toBe('inside');
    expect(matchName('시로코', 'ㅅㄹㅎ')).toBeNull();
  });

  it('keeps double initials apart from single ones', () => {
    expect(matchName('까요', 'ㄲ')).toBe('start');
    expect(matchName('가요', 'ㄲ')).toBeNull();
    expect(matchName('까요', 'ㄱ')).toBeNull();
  });

  it('matches a bare jamo in the name as itself', () => {
    expect(matchName('ㅋ코', 'ㅋ')).toBe('start');
  });

  it('tries the last syllable final as the next initial (the input method shows 실 for 시로)', () => {
    expect(matchName('시로코', '실')).toBe('start');
    expect(matchName('하나코', '한')).toBe('start');
    expect(matchName('시로코', '시롴')).toBe('start');
    expect(matchName('이로하', '일')).toBe('start');
  });

  it('still matches the syllable with its final as it is', () => {
    expect(matchName('실리카', '실')).toBe('start');
    expect(matchName('세리카(신년)', '신')).toBe('inside');
  });

  it('moves only the second half of a double final', () => {
    // 닭 is 달 + ㄱ, so "닭" finds 달기 but not 다기.
    expect(matchName('달기', '닭')).toBe('start');
    expect(matchName('다기', '닭')).toBeNull();
    expect(matchName('갑시', '값')).toBe('start');
  });

  it('moves the final only from the last syllable', () => {
    expect(matchName('시로코', '실코')).toBeNull();
  });

  it('finds nothing for an empty query', () => {
    expect(matchName('시로코', '')).toBeNull();
    expect(matchName('시로코', '  ')).toBeNull();
    expect(matchName('시로코', '()*')).toBeNull();
  });

  it('prefers the start over a later place', () => {
    // "코" is inside 시로코 and at the start of 코코.
    expect(matchName('코코', '코')).toBe('start');
    expect(matchName('아코', '코')).toBe('inside');
  });
});

describe('searchStudents', () => {
  it('finds nothing before a query', () => {
    expect(find('')).toEqual([]);
  });

  it('puts the names that start with the query first, then the rest, each in 가나다 order', () => {
    expect(find('코')).toEqual(['시로코', '시로코(수영복)', '시로코*테러', '아코', '하나코']);
    expect(find('ㅎㄴ')).toEqual(['하나에', '하나코', '히나', '히나(드레스)']);
    expect(find('ㅎ')).toEqual([
      '하나에',
      '하나코',
      '호시노(무장)',
      '히나',
      '히나(드레스)',
      '이로하',
    ]);
  });

  it('keeps the results while 시로 is typed', () => {
    const steps = ['ㅅ', '시', '실', '시로'].map((query) => find(query));
    for (const found of steps) expect(found).toContain('시로코');
    expect(find('실')).toEqual(['시로코', '시로코(수영복)', '시로코*테러', '실리카']);
  });

  it('finds every match: the picker draws only the first SEARCH_LIMIT', () => {
    const many = Array.from({ length: 51 }, (_, at) => `학생${at}(수영복)`);
    expect(find('수영복', many)).toHaveLength(51);
    expect(SEARCH_LIMIT).toBe(20);
  });

  it('reads the name through the given function', () => {
    const items = [
      { id: 1, name: '아코' },
      { id: 2, name: '아루' },
    ];
    expect(searchStudents(items, 'ㅇ', (item) => item).map((item) => item.id)).toEqual([2, 1]);
  });
});

describe('searchKeys', () => {
  it('is the name, the swapped name of a costume student, then the aliases, as search text', () => {
    expect(searchKeys({ name: '시로코 (수영복)', aliases: ['수로코', '수 로코'] })).toEqual([
      { kind: 'name', text: '시로코수영복' },
      { kind: 'swapped', text: '수영복시로코' },
      { kind: 'alias', text: '수로코', alias: '수로코' },
    ]);
    expect(searchKeys({ name: '시로코' })).toEqual([{ kind: 'name', text: '시로코' }]);
    expect(searchKeys({ name: '시로코*테러' })).toEqual([{ kind: 'name', text: '시로코테러' }]);
  });

  it('orders a student by its name first, then by an alias only', () => {
    expect(matchStudent({ name: '시로코(수영복)' }, '수영')).toBe('inside');
    expect(matchStudent({ name: '시로코(수영복)' }, 'ㅅㄹ')).toBe('start');
    // The swapped name counts as a name that holds the query, even from its start.
    expect(matchStudent({ name: '시로코(수영복)' }, '수영복 시로코')).toBe('inside');
    expect(matchStudent({ name: '시로코(수영복)', aliases: ['수로코'] }, '수로')).toBe('alias');
    expect(matchStudent({ name: '시로코(수영복)', aliases: ['수로코'] }, '시로')).toBe('start');
    expect(matchStudent({ name: '시로코' }, ' ')).toBeNull();
  });
});

describe('matchedAlias', () => {
  it('is the alias that starts with the query, then the shortest', () => {
    const student = { name: '가', aliases: ['나다', '다라마바', '바다라', '다라'] };
    expect(matchedAlias(student, '다')).toBe('다라');
    expect(matchedAlias({ name: '가', aliases: ['나다', '다라마바'] }, '다')).toBe('다라마바');
    expect(matchedAlias({ name: '가', aliases: ['바다라', '나다라마'] }, '다라')).toBe('바다라');
  });

  it('is null when the name matches or nothing does', () => {
    expect(matchedAlias({ name: '호시노(수영복)', aliases: ['수시노'] }, '시노')).toBeNull();
    expect(matchedAlias({ name: '호시노(수영복)', aliases: ['수시노'] }, '미카')).toBeNull();
    expect(matchedAlias({ name: '호시노(수영복)', aliases: ['수시노'] }, 'ㅅㅅㄴ')).toBe('수시노');
  });
});

/**
 * The students of the acceptance examples (spec section 10, step 11f), with the aliases the
 * server gives after the import: rule, SchaleDB and file aliases, those turned off or lost in a
 * collision left out.
 */
const ALIASED = [
  { id: 10005, name: '호시노', aliases: [] },
  { id: 10045, name: '호시노(수영복)', aliases: ['수시노'] },
  { id: 10098, name: '호시노(무장)', aliases: ['무시노', '임시노', '방시노'] },
  { id: 10099, name: '호시노(무장)', aliases: ['무시노', '임시노', '공시노'] },
  { id: 20014, name: '사키', aliases: [] },
  { id: 10072, name: '사키(수영복)', aliases: ['수사키'] },
  { id: 20039, name: '키사키', aliases: [] },
  { id: 10145, name: '키사키(수영복)', aliases: ['수키키'] },
  { id: 10041, name: '미사키', aliases: [] },
  { id: 20049, name: '미사키(수영복)', aliases: ['수미사', '수미사키'] },
  { id: 10011, name: '슌', aliases: [] },
  { id: 10143, name: '슌(수영복)', aliases: ['수슌'] },
  { id: 10144, name: '슈에링(수영복)', aliases: ['수슌', '수슈에링'] },
  { id: 13008, name: '카요코', aliases: [] },
  { id: 10064, name: '카요코(새해)', aliases: ['뉴요코', '새요코', '정요코'] },
  { id: 10088, name: '카요코(드레스)', aliases: ['드요코'] },
  { id: 10010, name: '시로코', aliases: [] },
  { id: 10056, name: '시로코(수영복)', aliases: ['수로코'] },
];

const findIds = (query: string) =>
  searchStudents(ALIASED, query, (each) => each).map((each) => each.id);

describe('alias search (spec step 11f)', () => {
  it('finds 호시노(수영복) by either word order, the brackets, its alias and its initials', () => {
    for (const query of ['수영복 호시노', '호시노 수영복', '호시노(수영복)', '수시노', 'ㅅㅅㄴ']) {
      expect(findIds(query), query).toContain(10045);
    }
    expect(findIds('수영복 호시노')).toEqual([10045]);
    expect(findIds('수시노')).toEqual([10045]);
    // What is typed so far is enough.
    expect(findIds('수영복 호시')).toEqual([10045]);
  });

  it('finds 수사키 only on 사키(수영복) and 수키키 on 키사키(수영복)', () => {
    expect(findIds('수사키')).toEqual([10072]);
    expect(findIds('수키키')).toEqual([10145]);
  });

  it('finds both forms by a shared alias and one form by its own', () => {
    expect(new Set(findIds('수슌'))).toEqual(new Set([10143, 10144]));
    expect(new Set(findIds('무시노'))).toEqual(new Set([10098, 10099]));
    expect(new Set(findIds('임시노'))).toEqual(new Set([10098, 10099]));
    expect(findIds('공시노')).toEqual([10099]);
    expect(findIds('방시노')).toEqual([10098]);
  });

  it('finds 카요코(새해) by each of its new-year prefixes', () => {
    for (const query of ['뉴요코', '새요코', '정요코'])
      expect(findIds(query), query).toEqual([10064]);
  });

  it('puts names that start with the query, then names that hold it, then aliases only', () => {
    const items = [
      { name: '히나', aliases: ['카히나'] },
      { name: '아카리' },
      { name: '카즈사' },
      { name: '카요코(새해)' },
      { name: '미카' },
    ];
    expect(searchStudents(items, '카', (each) => each).map((each) => each.name)).toEqual([
      '카요코(새해)',
      '카즈사',
      '미카',
      '아카리',
      '히나',
    ]);
    // An alias from its start still comes after a name that only holds the query.
    const coko = [{ name: '호시노(수영복)', aliases: ['코시노'] }, { name: '아코' }];
    expect(searchStudents(coko, '코', (each) => each).map((each) => each.name)).toEqual([
      '아코',
      '호시노(수영복)',
    ]);
    // The swapped name is a name that holds the query: after the names that start with it.
    const swim = [{ name: '호시노(수영복)' }, { name: '수영' }];
    expect(searchStudents(swim, '수영', (each) => each).map((each) => each.name)).toEqual([
      '수영',
      '호시노(수영복)',
    ]);
  });
});
