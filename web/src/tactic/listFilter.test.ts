import { describe, expect, it } from 'vitest';
import {
  askedPage,
  clearConditions,
  conditionChips,
  conditionCount,
  detailCount,
  detailQuery,
  EMPTY_FILTER,
  filterQuery,
  gradeLabel,
  hasConditions,
  type ListFilter,
  listQuery,
  MINE_SCREEN,
  onlyLiked,
  parseFilter,
  pickOff,
  togglePick,
  withGrade,
  withoutPick,
  withParties,
} from './listFilter';

const filter = (changes: Partial<ListFilter>): ListFilter => ({ ...EMPTY_FILTER, ...changes });

const NAMES = {
  boss: (key: string) => (key === 'binah' ? '비나' : key),
  student: (id: number) => ({ 1: '시로코', 2: '아코', 3: '미카', 4: '노노미' })[id] ?? `${id}`,
};

describe('the address of the conditions', () => {
  it("reads several types in the toggles' order, once each, and writes them back (40.6)", () => {
    const read = parseFilter('?armorType=heavy&armorType=x&armorType=light&armorType=heavy');
    expect(read.armorTypes).toEqual(['light', 'heavy']);
    expect(filterQuery(read)).toBe('armorType=light&armorType=heavy');
    expect(parseFilter('?armorType=special').armorTypes).toEqual(['special']);
    expect(parseFilter('').armorTypes).toEqual([]);
  });

  it('makes several types one condition, with one chip of their names (40.6)', () => {
    const both = filter({ armorTypes: ['light', 'heavy'] });
    const chips = conditionChips(both, NAMES);
    expect(chips.map((chip) => chip.text)).toEqual(['경장·중장']);
    expect(chips[0].without.armorTypes).toEqual([]);
    expect(conditionCount(both)).toBe(1);
  });

  it('reads every condition in the API names and forms', () => {
    const read = parseFilter(
      '?boss=binah&content=total_assault&terrain=indoor&armorType=heavy&difficulty=torment' +
        '&include=1:5&include=2&exclude=3&assist=4:7&gradeMatch=atLeast' +
        '&minParties=1&maxParties=3&sort=likes&page=2',
    );
    expect(read).toEqual({
      boss: 'binah',
      content: 'total_assault',
      terrain: 'indoor',
      armorTypes: ['heavy'],
      difficulty: 'torment',
      include: [
        { id: 1, grade: 5 },
        { id: 2, grade: null },
      ],
      exclude: [3],
      assist: { id: 4, grade: 7 },
      gradeMatch: 'atLeast',
      minParties: 1,
      maxParties: 3,
      liked: false,
      visibility: null,
      sort: 'likes',
    });
  });

  it('reads the liked filter for a member only, and asks with it for a member only (5.9)', () => {
    expect(parseFilter('?liked=true', true).liked).toBe(true);
    expect(parseFilter('?liked=true', false).liked).toBe(false);
    expect(parseFilter('?liked=yes', true).liked).toBe(false);
    expect(listQuery('?liked=true&sort=likes', 1, true)).toBe('liked=true&sort=likes');
    expect(listQuery('?liked=true&sort=likes', 1, false)).toBe('sort=likes');
    expect(filterQuery(filter({ liked: true, boss: 'binah' }))).toBe('boss=binah&liked=true');
    // The old bookmark filter is no condition any more: an old link is the public list.
    expect(parseFilter('?bookmarked=true', true)).toEqual(EMPTY_FILTER);
    expect(listQuery('?bookmarked=true', 1, true)).toBe('');
  });

  it('counts the liked filter as a condition, with its chip and its own empty case', () => {
    const only = filter({ liked: true });
    expect(hasConditions(only)).toBe(true);
    expect(onlyLiked(only)).toBe(true);
    expect(onlyLiked(filter({ liked: true, boss: 'binah' }))).toBe(false);
    expect(onlyLiked(filter({}))).toBe(false);
    expect(conditionChips(only, NAMES).map((chip) => chip.text)).toEqual(['좋아요한 택틱']);
    expect(conditionChips(only, NAMES)[0].without.liked).toBe(false);
    expect(clearConditions(only).liked).toBe(false);
  });

  it('writes them back in one order, the defaults left out', () => {
    const query = filterQuery(
      filter({
        sort: 'likes',
        include: [{ id: 1, grade: 5 }],
        boss: 'binah',
        exclude: [3, 2],
        assist: { id: 4, grade: null },
        maxParties: 3,
      }),
      2,
    );
    expect(query).toBe(
      'boss=binah&include=1%3A5&exclude=3&exclude=2&assist=4&maxParties=3&sort=likes&page=2',
    );
    expect(parseFilter(`?${query}`)).toEqual(
      filter({
        sort: 'likes',
        include: [{ id: 1, grade: 5 }],
        boss: 'binah',
        exclude: [3, 2],
        assist: { id: 4, grade: null },
        maxParties: 3,
      }),
    );
  });

  it('has nothing for the plain list: newest first, atMost, the first page', () => {
    expect(filterQuery(EMPTY_FILTER)).toBe('');
    expect(filterQuery(filter({ gradeMatch: 'atMost', sort: 'recent' }), 1)).toBe('');
    expect(parseFilter('')).toEqual(EMPTY_FILTER);
  });

  it('leaves out of the panel what it cannot read', () => {
    expect(
      parseFilter(
        '?boss=&content=pvp&difficulty=Torment&season=abc&include=1,2&include=x&include=3:0' +
          '&exclude=4:5&assist=5:10&gradeMatch=below&minParties=0&maxParties=21&sort=old',
      ),
    ).toEqual(EMPTY_FILTER);
  });

  it('keeps the first of a student given twice, and none that is both left out and wanted', () => {
    const read = parseFilter('?include=1&include=1:5&exclude=1&exclude=2&exclude=2&assist=2');
    expect(read.include).toEqual([{ id: 1, grade: null }]);
    expect(read.exclude).toEqual([2]);
    expect(read.assist).toBeNull();
  });

  it('asks the server with the address as it is, the page of the screen, nothing unknown', () => {
    // A value the panel cannot read still goes: the server says `invalidFilter`.
    expect(listQuery('?boss=nope&utm_source=x&include=1,2&page=3', 2)).toBe(
      'boss=nope&include=1%2C2&page=2',
    );
    expect(listQuery('?sort=likes&page=4', 1)).toBe('sort=likes');
  });

  it('reads the page: 1 without one, null when it is not a page number', () => {
    expect(askedPage('')).toBe(1);
    expect(askedPage('?page=7')).toBe(7);
    for (const page of ['0', '-1', '1.5', 'x', '01', '9999999999']) {
      expect(askedPage(`?page=${page}`), page).toBeNull();
    }
  });
});

describe('My tactics (direction.md 41)', () => {
  it('reads and writes 공개 범위 and its own sorts, created first by default', () => {
    const read = parseFilter(
      '?visibility=link&sort=likes&liked=true&boss=binah',
      true,
      MINE_SCREEN,
    );
    expect(read).toEqual(filter({ visibility: 'link', sort: 'likes', boss: 'binah' }));
    expect(parseFilter('', true, MINE_SCREEN)).toEqual(filter({ sort: 'created' }));
    // The list's own sort is none of My tactics'; liked is not taken.
    expect(parseFilter('?sort=recent', true, MINE_SCREEN).sort).toBe('created');
    expect(filterQuery(filter({ visibility: 'public', sort: 'created' }), 1, MINE_SCREEN)).toBe(
      'visibility=public',
    );
    expect(filterQuery(filter({ sort: 'likes' }), 2, MINE_SCREEN)).toBe('sort=likes&page=2');
    expect(listQuery('?visibility=private&liked=true&sort=likes', 1, true, MINE_SCREEN)).toBe(
      'visibility=private&sort=likes',
    );
    // The public list does not know visibility.
    expect(parseFilter('?visibility=link').visibility).toBeNull();
    expect(listQuery('?visibility=link', 1, true)).toBe('');
  });

  it('counts 공개 범위 as a condition, with its chip', () => {
    const only = filter({ visibility: 'private', sort: 'created' });
    expect(hasConditions(only)).toBe(true);
    expect(conditionChips(only, NAMES).map((chip) => chip.text)).toEqual(['비공개']);
    expect(conditionChips(only, NAMES)[0].without.visibility).toBeNull();
    expect(clearConditions(only)).toEqual(filter({ sort: 'created' }));
  });
});

describe('the grades', () => {
  it('are stars to 5 and the unique weapon after', () => {
    expect([1, 5, 6, 9].map(gradeLabel)).toEqual(['1성', '5성', '전무 1', '전무 4']);
  });

  it('are picked per student of include and assist', () => {
    const start = filter({ include: [{ id: 1, grade: null }], assist: { id: 4, grade: null } });
    expect(withGrade(start, 'include', 1, 8).include).toEqual([{ id: 1, grade: 8 }]);
    expect(withGrade(start, 'assist', 4, 3).assist).toEqual({ id: 4, grade: 3 });
    expect(withGrade(start, 'assist', 9, 3)).toBe(start);
  });
});

describe('the party count', () => {
  it('takes the other bound along so the lowest is never above the highest', () => {
    expect(withParties(filter({ maxParties: 2 }), 'min', 3)).toMatchObject({
      minParties: 3,
      maxParties: 3,
    });
    expect(withParties(filter({ minParties: 4 }), 'max', 2)).toMatchObject({
      minParties: 2,
      maxParties: 2,
    });
    expect(withParties(filter({ minParties: 1, maxParties: 3 }), 'max', null)).toMatchObject({
      minParties: 1,
      maxParties: null,
    });
  });
});

describe('the pickers', () => {
  it('put a student in and take it out again', () => {
    const once = togglePick(EMPTY_FILTER, 'include', 1);
    expect(once.include).toEqual([{ id: 1, grade: null }]);
    expect(togglePick(once, 'include', 1).include).toEqual([]);
    expect(togglePick(togglePick(EMPTY_FILTER, 'exclude', 3), 'exclude', 3).exclude).toEqual([]);
  });

  it('pick one assist, another in its place, and the same one out again', () => {
    const one = togglePick(EMPTY_FILTER, 'assist', 4);
    expect(togglePick(one, 'assist', 5).assist).toEqual({ id: 5, grade: null });
    expect(togglePick(one, 'assist', 4).assist).toBeNull();
  });

  it('turn off who is in another row, with the reason', () => {
    const picked = filter({
      include: [{ id: 1, grade: null }],
      exclude: [3],
      assist: { id: 4, grade: null },
    });
    expect(pickOff(picked, 'include', 3)).toBe('제외 학생에 있습니다.');
    expect(pickOff(picked, 'assist', 3)).toBe('제외 학생에 있습니다.');
    expect(pickOff(picked, 'exclude', 1)).toBe('포함 학생에 있습니다.');
    expect(pickOff(picked, 'exclude', 4)).toBe('조력자로 골랐습니다.');
    // Include and assist may hold the same student.
    expect(pickOff(picked, 'include', 4)).toBeUndefined();
    expect(pickOff(picked, 'assist', 1)).toBeUndefined();
    expect(togglePick(picked, 'include', 3)).toBe(picked);
  });

  it('turn off the rest at the limit, never a picked one', () => {
    const full = filter({
      include: Array.from({ length: 20 }, (_, at) => ({ id: at + 1, grade: null })),
    });
    expect(pickOff(full, 'include', 21)).toBe('20명까지 고를 수 있습니다.');
    expect(pickOff(full, 'include', 20)).toBeUndefined();
    const twenty = filter({ exclude: Array.from({ length: 20 }, (_, at) => at + 1) });
    expect(pickOff(twenty, 'exclude', 21)).toBe('20명까지 고를 수 있습니다.');
  });

  it('take a pill out by its "×"', () => {
    const picked = filter({
      include: [{ id: 1, grade: 5 }],
      exclude: [3],
      assist: { id: 4, grade: null },
    });
    expect(withoutPick(picked, 'include', 1).include).toEqual([]);
    expect(withoutPick(picked, 'exclude', 3).exclude).toEqual([]);
    expect(withoutPick(picked, 'assist', 4).assist).toBeNull();
  });
});

describe('the picked conditions', () => {
  const picked = filter({
    boss: 'binah',
    content: 'total_assault',
    difficulty: 'torment',
    include: [
      { id: 1, grade: 5 },
      { id: 2, grade: null },
    ],
    exclude: [3],
    assist: { id: 4, grade: 7 },
    minParties: 1,
    maxParties: 3,
    sort: 'likes',
  });

  it('read as a phone lists them', () => {
    expect(conditionChips(picked, NAMES).map((chip) => chip.text)).toEqual([
      '비나',
      '총력전',
      '토먼트',
      '시로코 5성 이하',
      '아코',
      '미카 제외',
      '노노미 조력자 전무 2 이하',
      '파티 1~3개',
    ]);
    expect(conditionCount(picked)).toBe(8);
    expect(
      conditionChips(filter({ include: [{ id: 1, grade: 5 }], gradeMatch: 'exact' }), NAMES)[0]
        .text,
    ).toBe('시로코 5성');
    expect(conditionChips(filter({ minParties: 2 }), NAMES)[0].text).toBe('파티 2개 이상');
    expect(conditionChips(filter({ maxParties: 2 }), NAMES)[0].text).toBe('파티 2개 이하');
  });

  it('each go alone by their "×"', () => {
    const chips = conditionChips(picked, NAMES);
    expect(chips.find((chip) => chip.key === 'boss')?.without.boss).toBeNull();
    const parties = chips.find((chip) => chip.key === 'parties')?.without;
    expect([parties?.minParties, parties?.maxParties]).toEqual([null, null]);
    expect(chips.find((chip) => chip.key === 'include-1')?.without.include).toEqual([
      { id: 2, grade: null },
    ]);
  });

  it('all go by "조건 초기화", the order stays', () => {
    expect(clearConditions(picked)).toEqual(filter({ sort: 'likes' }));
    expect(hasConditions(picked)).toBe(true);
    expect(hasConditions(filter({ sort: 'likes' }))).toBe(false);
    // The grade rule alone is something to take back, though no chip shows it.
    expect(hasConditions(filter({ gradeMatch: 'exact' }))).toBe(true);
  });
});

describe('the detail fold count (direction.md 5.9 "Detail fold")', () => {
  it('counts the detailed rows with a value of their own, not the students in them', () => {
    expect(detailCount(EMPTY_FILTER)).toBe(0);
    // The first group and the order are no detailed rows.
    expect(
      detailCount(filter({ boss: 'binah', content: 'total_assault', liked: true, sort: 'likes' })),
    ).toBe(0);
    expect(
      detailCount(
        filter({
          include: [
            { id: 1, grade: null },
            { id: 2, grade: 5 },
          ],
        }),
      ),
    ).toBe(1);
    expect(detailCount(filter({ exclude: [3, 4] }))).toBe(1);
    expect(detailCount(filter({ assist: { id: 4, grade: null } }))).toBe(1);
    expect(detailCount(filter({ gradeMatch: 'atLeast' }))).toBe(1);
    expect(detailCount(filter({ minParties: 2 }))).toBe(1);
    expect(detailCount(filter({ minParties: 1, maxParties: 3 }))).toBe(1);
    expect(
      detailCount(
        filter({
          include: [{ id: 1, grade: null }],
          exclude: [3],
          assist: { id: 4, grade: 7 },
          gradeMatch: 'exact',
          maxParties: 3,
        }),
      ),
    ).toBe(5);
  });
});

describe('the detailed conditions alone (direction.md 5.9 "Detail fold")', () => {
  it('leave out the page, the order and the first group', () => {
    const detailed = filter({ include: [{ id: 1, grade: 5 }], gradeMatch: 'exact', maxParties: 3 });
    expect(detailQuery(detailed)).toBe('include=1%3A5&gradeMatch=exact&maxParties=3');
    expect(detailQuery({ ...detailed, boss: 'binah', liked: true, sort: 'likes' })).toBe(
      detailQuery(detailed),
    );
    expect(detailQuery(filter({ boss: 'binah' }))).toBe('');
    expect(detailQuery(filter({ exclude: [3] }))).not.toBe(detailQuery(filter({ exclude: [4] })));
  });
});
