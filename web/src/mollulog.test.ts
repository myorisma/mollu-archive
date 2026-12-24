import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyStudent, Student } from './api';
import {
  type ImportValue,
  importPreview,
  keepLine,
  MollulogError,
  type MollulogRow,
  readMollulog,
} from './mollulog';
import { fakeServer, type Sent } from './testing/fakeServer';

afterEach(() => vi.unstubAllGlobals());

const KEY = 'made-up';
const MINE = 'GET https://api.mollulog.net/v1/me/students?limit=100';
const NAMES = 'GET https://api.mollulog.net/v1/students?limit=100';
const read = (known: readonly number[] = [10]) =>
  readMollulog(KEY, new Set(known.map(String)), new AbortController().signal);

const page = (students: unknown, nextCursor: unknown = null) =>
  Response.json({ students, nextCursor });
const row = (studentUid: string, changes: Record<string, unknown> = {}): MollulogRow => ({
  studentUid,
  tier: 5,
  weaponTier: 0,
  ...changes,
});

describe('reading Mollulog (my students plan 5)', () => {
  it('reads the pages one after another, the key in the header only', async () => {
    let out = 0;
    const paged = (rows: unknown, next: string | null) => async () => {
      expect(++out).toBe(1);
      await Promise.resolve();
      out--;
      return page(rows, next);
    };
    const server = fakeServer({
      [MINE]: paged([row('10')], 'a&b'),
      [`${MINE}&cursor=a%26b`]: paged([row('20')], null),
    });
    const { rows, names } = await read([10, 20]);
    expect([...rows.keys()]).toEqual(['10', '20']);
    expect(names.size).toBe(0);
    expect(server.requests()).toEqual([MINE, `${MINE}&cursor=a%26b`]);
    for (const { url, headers } of server.sent) {
      expect(headers.get('Authorization')).toBe(`Bearer ${KEY}`);
      expect(url).not.toContain(KEY);
    }
    for (const [, init] of vi.mocked(fetch).mock.calls)
      expect(init).toMatchObject({
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
      });
  });

  it('counts a student listed twice once', async () => {
    fakeServer({ [MINE]: () => page([row('10'), row('10', { level: 5 })]) });
    expect((await read()).rows.size).toBe(1);
  });

  it('asks for the names only when a student is unknown here', async () => {
    const server = fakeServer({
      [MINE]: () => page([row('10'), row('99'), row('98')]),
      [NAMES]: () => page([{ studentUid: '10', name: '아루' }], 'n'),
      [`${NAMES}&cursor=n`]: () => page([{ studentUid: '99', name: '새 학생' }]),
    });
    const { names } = await read();
    expect([...names]).toEqual([['99', '새 학생']]);
    expect(server.requests()).toHaveLength(3);
  });

  it('goes on without the names when only their list fails, but not once stopped', async () => {
    const mine = { [MINE]: () => page([row('99')]) };
    fakeServer({ ...mine, [NAMES]: () => Response.json({ error: {} }, { status: 429 }) });
    const { rows, names } = await read();
    expect([rows.size, names.size]).toEqual([1, 0]);

    const controller = new AbortController();
    fakeServer({
      ...mine,
      [NAMES]: () => {
        controller.abort();
        throw new DOMException('stopped', 'AbortError');
      },
    });
    await expect(readMollulog(KEY, new Set(), controller.signal)).rejects.toThrow();
  });

  const failure = async (answer: (request: Sent) => Response | Promise<Response>) => {
    const server = fakeServer({ [MINE]: answer });
    const error = await read().then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(MollulogError);
    expect(server.sent).toHaveLength(1);
    const { message, key } = error as MollulogError;
    expect(message).not.toContain(KEY);
    return { message, key };
  };
  const status = (code: number) => () => Response.json({ error: {} }, { status: code });

  it('says a wrong key, their limit, and any other status', async () => {
    expect(await failure(status(401))).toEqual({
      message: '키를 확인해 주세요. (HTTP 401)',
      key: true,
    });
    expect(await failure(status(403))).toEqual({
      message: '키를 확인해 주세요. (HTTP 403)',
      key: true,
    });
    expect(await failure(status(429))).toEqual({
      message: '몰루로그 요청이 많습니다. 1분 뒤 다시 시도해 주세요.',
      key: false,
    });
    expect((await failure(status(500))).message).toBe(
      '몰루로그에서 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
  });

  it('stops on a 429 of a later page', async () => {
    const server = fakeServer({
      [MINE]: () => page([row('10')], 'b'),
      [`${MINE}&cursor=b`]: status(429),
    });
    await expect(read()).rejects.toThrow('1분 뒤');
    expect(server.sent).toHaveLength(2);
  });

  it('says when Mollulog cannot be reached', async () => {
    expect((await failure(() => Promise.reject(new TypeError('Failed to fetch')))).message).toBe(
      '몰루로그에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
  });

  it.each([
    ['no JSON', () => new Response('<html>')],
    ['null', () => Response.json(null)],
    ['no list', () => Response.json({ nextCursor: null })],
    ['a row that is no object', () => page([1])],
    ['a row with no student ID', () => page([{ tier: 5 }])],
    ['a numeric student ID', () => page([{ studentUid: 10 }])],
    ['a wrong cursor', () => page([], 3)],
  ])('refuses an answer of another shape: %s', async (_, answer) => {
    expect((await failure(answer)).message).toBe(
      '몰루로그의 응답을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
  });

  it('does not follow cursors without end', async () => {
    const server = fakeServer({
      'GET https://api.mollulog.net/v1/me/students?*': () => page([], 'again'),
    });
    await expect(read()).rejects.toThrow('응답을 읽지 못했습니다');
    expect(server.sent).toHaveLength(20);
  });

  it('sends nothing for a key that no header can carry', async () => {
    const server = fakeServer({});
    for (const key of ['키', 'a b', 'a\nb'])
      await expect(
        readMollulog(key, new Set(), new AbortController().signal),
      ).rejects.toMatchObject({ key: true, message: '키를 확인해 주세요.' });
    expect(server.sent).toHaveLength(0);
  });
});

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
    ...changes,
  };
}

const FULL = {
  level: 90,
  skillEx: 5,
  skillNormal: 10,
  skillEnhanced: 9,
  skillSub: 8,
  equip1: 10,
  equip2: 9,
  equip3: 8,
  equip1Level: 70,
  equipSpecial: 2,
  weaponTier: 3,
  weaponLevel: 50,
  abilityHp: 25,
  abilityAtk: 24,
  abilityHeal: 0,
  bond: 100,
  bondExp: 7,
};
const FULL_SPEC = {
  star: 5,
  weaponStar: 3,
  level: 90,
  weaponLevel: 50,
  bondRank: 100,
  skills: { ex: 5, basic: 10, enhanced: 9, sub: 8 },
  equipmentTiers: [10, 9, 8],
  uniqueItemTier: 2,
  potential: { maxHp: 25, attack: 24, healing: 0 },
};

const preview = (
  rows: MollulogRow[],
  students: Student[],
  mine: Partial<MyStudent>[] = [],
  unsaved: number[] = [],
  keepLower = false,
) =>
  importPreview(
    new Map(rows.map((each) => [each.studentUid, each])),
    students,
    new Map(mine.map((each) => [each.studentId as number, each as MyStudent])),
    new Set(unsaved),
    keepLower,
  );
/** One student's new values and the values left empty, over [spec] of ours when given. */
function mapped(
  values: Record<string, unknown>,
  spec?: MyStudent['spec'],
  changes: Partial<Student> = {},
  keepLower = false,
) {
  const found = preview(
    [row('10', values)],
    [student(10, '아루', changes)],
    spec && [{ studentId: 10, spec }],
    [],
    keepLower,
  );
  const [change] = [...found.updates, ...found.adds];
  return { spec: change?.spec, emptied: change?.emptied };
}
/** What the preview says of a value: "레벨 80 → 90 up". */
const said = ({ label, from, to, kind }: ImportValue) =>
  `${label} ${from ?? '없음'} → ${to ?? '없음'} ${kind}`;

describe('the import preview (my students plan 5)', () => {
  it('maps every value', () => {
    expect(mapped(FULL)).toEqual({ spec: FULL_SPEC, emptied: 0 });
  });

  it.each([
    ['tier', 1, 5, 'star'],
    ['weaponTier', 1, 4, 'weaponStar'],
    ['level', 1, 90, 'level'],
    ['weaponLevel', 1, 60, 'weaponLevel'],
    ['skillEx', 1, 5, 'skills.ex'],
    ['skillNormal', 1, 10, 'skills.basic'],
    ['skillEnhanced', 1, 10, 'skills.enhanced'],
    ['skillSub', 1, 10, 'skills.sub'],
    ['equip1', 1, 10, 'equipmentTiers.0'],
    ['equipSpecial', 1, 2, 'uniqueItemTier'],
    ['bond', 1, 100, 'bondRank'],
    ['abilityHp', 0, 25, 'potential.maxHp'],
    ['abilityAtk', 0, 25, 'potential.attack'],
    ['abilityHeal', 0, 25, 'potential.healing'],
  ])('%s fits from %i to %i, and is left empty and counted outside', (field, min, max, path) => {
    const at = (value: unknown) => {
      const { spec, emptied } = mapped({ [field]: value });
      const found = path
        .split('.')
        .reduce<unknown>((part, key) => (part as Record<string, unknown>)?.[key], spec);
      return [found, emptied];
    };
    expect(at(min)).toEqual([min, 0]);
    expect(at(max)).toEqual([max, 0]);
    for (const wrong of [max + 1, 1.5, '3', true, {}]) expect(at(wrong)).toEqual([undefined, 1]);
    // Under our range is Mollulog's "none" (its 0 for no 전용무기): nothing here, nothing emptied.
    for (const under of [min - 1, -1]) expect(at(under)).toEqual([undefined, 0]);
  });

  it('leaves an equipment tier behind an empty slot out, and counts it', () => {
    expect(mapped({ equip1: null, equip2: 5, equip3: 5 })).toEqual({
      spec: { star: 5 },
      emptied: 2,
    });
    expect(mapped({ equip1: 5, equip2: 11, equip3: 5 })).toEqual({
      spec: { star: 5, equipmentTiers: [5] },
      emptied: 2,
    });
  });

  it('leaves out what opens at ★5 for a lower star, and a 애용품 the student does not have', () => {
    expect(mapped({ tier: 3, weaponLevel: 0, abilityHp: 0 })).toEqual({
      spec: { star: 3 },
      emptied: 0,
    });
    expect(mapped({ tier: 3, weaponTier: 1, weaponLevel: 9, abilityHp: 2 })).toEqual({
      spec: { star: 3 },
      emptied: 3,
    });
    expect(mapped({ equipSpecial: 1 }, undefined, { hasUniqueItem: false })).toEqual({
      spec: { star: 5 },
      emptied: 1,
    });
  });

  it('keeps ours where Mollulog has nothing, and empties ours where its value does not fit', () => {
    expect(mapped({ level: null, weaponTier: 3, bond: 5 }, FULL_SPEC).spec).toEqual({
      ...FULL_SPEC,
      bondRank: 5,
    });
    expect(mapped({ level: 95, weaponTier: 3 }, FULL_SPEC)).toEqual({
      spec: { ...FULL_SPEC, level: undefined },
      emptied: 1,
    });
    // No 전용무기 there: neither its star nor its level here.
    for (const weaponLevel of [0, null]) {
      const { spec } = mapped({ weaponTier: 0, weaponLevel }, FULL_SPEC);
      expect(spec).not.toHaveProperty('weaponStar');
      expect(spec).not.toHaveProperty('weaponLevel');
    }
  });

  it('lists only the students that change, by name, with old and new values', () => {
    const { updates, adds } = preview(
      [row('30', { level: 90, skillEx: 5 }), row('20'), row('10', FULL)],
      [student(10, '아루'), student(20, '히나'), student(30, '세리카'), student(40, '이오리')],
      [
        { studentId: 10, spec: FULL_SPEC },
        { studentId: 30, spec: { star: 5, level: 80 }, recruitedOn: '2025-03-01' },
        { studentId: 40, spec: { level: 1 } },
      ],
    );
    expect(updates.map((each) => [each.student.name, each.values.map(said)])).toEqual([
      ['세리카', ['레벨 80 → 90 up', 'EX 없음 → 5 up']],
    ]);
    expect(adds.map((each) => each.student.name)).toEqual(['히나']);
  });

  it('names the values short, the unique weapon 전무 (93.3)', () => {
    const { updates } = preview(
      [row('10', { ...FULL, weaponTier: 4, weaponLevel: 60, bond: 20, abilityHp: 3 })],
      [student(10, '아루')],
      [{ studentId: 10, spec: FULL_SPEC }],
    );
    expect(updates[0].values.map(said)).toEqual([
      '전무 ★ 3 → 4 up',
      '전무 Lv 50 → 60 up',
      '인연 100 → 20 down',
      '개방 체력 25 → 3 down',
    ]);
  });

  it('says only 값 새로 추가 for an owned student with no value written (67.4)', () => {
    const [aru, hina] = [student(10, '아루'), student(20, '히나')];
    const { updates: changes } = preview(
      [row('10', FULL), row('20', { tier: null })],
      [aru, hina],
      [
        { studentId: 10, spec: {} },
        { studentId: 20, spec: {} },
      ],
    );
    // 히나 gets no value either: nothing changes.
    expect(changes.map((each) => [each.student, each.blank])).toEqual([[aru, true]]);
    expect(changes[0].spec).toEqual(FULL_SPEC);
  });

  it('gives the students we do not have, and does not count their values', () => {
    const found = preview([row('99', { level: 999 })], [student(10, '아루')]);
    expect(found).toEqual({
      updates: [],
      adds: [],
      unknown: ['99'],
      unsaved: 0,
      lower: { students: 0, values: 0, misfits: 0, only: 0 },
    });
  });

  it('leaves out and counts the students that would change but have unsaved values', () => {
    const found = preview(
      [row('10', { level: 90 }), row('20'), row('30')],
      [student(10, '아루'), student(20, '히나'), student(30, '세리카')],
      [
        { studentId: 10, spec: { star: 5, level: 80 } },
        { studentId: 20, spec: { star: 5 } },
      ],
      [10, 20],
    );
    expect(found.adds.map((each) => each.student.name)).toEqual(['세리카']);
    expect(found.unsaved).toBe(1);
  });
});

describe('낮아지는 값은 지금 값 유지 (direction.md 93.5)', () => {
  const OURS = { star: 5, level: 90, bondRank: 32, skills: { sub: 8 }, equipmentTiers: [10] };
  /** One owned student's row with the switch on or off. */
  const one = (values: Record<string, unknown>, keepLower: boolean, spec: object = OURS) =>
    preview([row('10', values)], [student(10, '스미레')], [{ studentId: 10, spec }], [], keepLower);

  it('keeps ours for a lower value, and writes it with the switch off', () => {
    const on = one({ bond: 28, skillSub: 10 }, true);
    expect(on.updates[0].values.map(said)).toEqual(['인연 32 → 28 kept', '서브 8 → 10 up']);
    expect(on.updates[0].spec).toMatchObject({ bondRank: 32, skills: { sub: 10 } });
    const off = one({ bond: 28, skillSub: 10 }, false);
    expect(off.updates[0].values.map(said)).toEqual(['인연 32 → 28 down', '서브 8 → 10 up']);
    expect(off.updates[0].spec).toMatchObject({ bondRank: 28, skills: { sub: 10 } });
  });

  it('drops a student whose only changes are lower values, and counts them', () => {
    const on = one({ bond: 23, equip1: 8 }, true);
    expect(on.updates).toEqual([]);
    expect(on.lower).toEqual({ students: 1, values: 2, misfits: 0, only: 1 });
    const off = one({ bond: 23, equip1: 8 }, false);
    expect(off.updates[0].values.map(said)).toEqual(['인연 32 → 23 down', '장비 1 10 → 8 down']);
    expect(off.lower).toEqual({ students: 1, values: 2, misfits: 0, only: 0 });
  });

  it('counts the same lower values and held-back students with the switch on or off', () => {
    // 표에 저장하지 못한 값 holds the student back either way; the switch line stays drawn.
    const held = (keepLower: boolean) =>
      preview(
        [row('10', { bond: 28 })],
        [student(10, '스미레')],
        [{ studentId: 10, spec: OURS }],
        [10],
        keepLower,
      );
    for (const keepLower of [true, false]) {
      const found = held(keepLower);
      expect(found.lower).toMatchObject({ students: 1, values: 1 });
      expect([found.updates, found.unsaved]).toEqual([[], 1]);
    }
  });

  it('empties a value out of range with the switch off only, beside a lower one', () => {
    const spec = { ...OURS, skills: { ex: 5 } };
    const off = one({ level: 85, skillEx: 7 }, false, spec);
    expect(off.updates[0].values.map(said)).toEqual(['레벨 90 → 85 down', 'EX 5 → 없음 emptied']);
    expect(off.updates[0].spec.skills?.ex).toBeUndefined();
    expect(off.updates[0].emptied).toBe(1);
    // On, ours stays for both, both kept: nothing is written. The EX is no lower value.
    const on = one({ level: 85, skillEx: 7 }, true, spec);
    expect(on.updates).toEqual([]);
    expect(on.lower).toEqual({ students: 1, values: 1, misfits: 1, only: 1 });
    expect(off.lower).toEqual({ students: 1, values: 1, misfits: 1, only: 0 });
  });

  it('calls no 전용무기 there a lower value, never 비움 (E5)', () => {
    const spec = { star: 5, weaponStar: 2, weaponLevel: 30 };
    const off = one({ weaponTier: 0 }, false, spec);
    expect(off.updates[0].values.map(said)).toEqual([
      '전무 ★ 2 → 없음 down',
      '전무 Lv 30 → 없음 down',
    ]);
    expect(off.updates[0].emptied).toBe(0);
    const on = one({ weaponTier: 0 }, true, spec);
    expect(on.updates).toEqual([]);
    expect(on.lower).toEqual({ students: 1, values: 2, misfits: 0, only: 1 });
  });

  it('calls a value under our range lower, so the switch keeps ours (equipment 0)', () => {
    const spec = { star: 5, equipmentTiers: [10, 9, 8], uniqueItemTier: 2 };
    const theirs = { equip1: 0, equip2: 9, equip3: 8, equipSpecial: 0 };
    const on = one(theirs, true, spec);
    expect(on.updates).toEqual([]);
    expect(on.lower).toEqual({ students: 1, values: 2, misfits: 0, only: 1 });
    const off = one(theirs, false, spec);
    expect(off.updates[0].values.map(said)).toEqual([
      '장비 1 10 → 없음 down',
      '장비 2 9 → 없음 emptied',
      '장비 3 8 → 없음 emptied',
      '애용품 2 → 없음 down',
    ]);
    expect(off.updates[0].emptied).toBe(2);
    // Their 0 first and the same tiers behind it: ours stays whole beside another change.
    const same = one({ level: 90, equip1: 0, equip2: 10, equip3: 10 }, true, {
      star: 5,
      level: 80,
      equipmentTiers: [10, 10, 10],
    });
    expect(same.updates[0].values.map(said)).toEqual(['레벨 80 → 90 up', '장비 1 10 → 없음 kept']);
    expect(same.updates[0].spec).toEqual({ star: 5, level: 90, equipmentTiers: [10, 10, 10] });
  });

  it('never empties ours with the switch on, and touches no other tier (QA case)', () => {
    const spec = { star: 5, level: 90, equipmentTiers: [10, 10, 10] };
    const theirs = { level: 85, equip1: 0, equip2: 10, equip3: 10 };
    const on = one(theirs, true, spec);
    // Only lower values: nothing written, ours stays whole.
    expect(on.updates).toEqual([]);
    expect(on.lower).toEqual({ students: 1, values: 2, misfits: 0, only: 1 });
    // A value out of range keeps ours too, shown as kept, and only its own tier is looked at.
    const wide = one({ level: 99, equip2: 11, skillSub: 10 }, true, spec);
    expect(wide.updates[0].values.map(said)).toEqual([
      '레벨 90 → 99 kept',
      '서브 없음 → 10 up',
      '장비 2 10 → 11 kept',
    ]);
    expect(wide.updates[0].spec).toEqual({ ...spec, skills: { sub: 10 } });
    expect(wide.updates[0].emptied).toBe(0);
  });

  it('says lower values and values that do not fit apart in the sub-line', () => {
    const counts = (values: number, misfits: number, only = 0) => ({
      students: 2,
      values,
      misfits,
      only,
    });
    expect(keepLine(counts(3, 0), true)).toBe('2명의 값 3개가 몰루로그 쪽이 더 낮습니다.');
    expect(keepLine(counts(0, 2), true)).toBe('2명의 값 2개는 몰루로그 값이 맞지 않습니다.');
    expect(keepLine(counts(3, 2), true)).toBe(
      '2명의 값 5개가 더 낮거나 맞지 않습니다. (더 낮음 3 · 맞지 않음 2)',
    );
    expect(keepLine(counts(3, 0, 1), true)).toBe(
      '2명의 값 3개가 몰루로그 쪽이 더 낮습니다. 낮아지는 값만 있는 1명은 그대로 둡니다.',
    );
    expect(keepLine(counts(3, 0, 1), false)).toBe('2명의 값 3개가 몰루로그 쪽이 더 낮습니다.');
    // With values that do not fit, the students left as is are not called lower.
    expect(keepLine(counts(0, 2, 1), true)).toBe(
      '2명의 값 2개는 몰루로그 값이 맞지 않습니다. 바뀌는 값이 없는 1명은 그대로 둡니다.',
    );
    expect(keepLine(counts(3, 2, 2), true)).toBe(
      '2명의 값 5개가 더 낮거나 맞지 않습니다. (더 낮음 3 · 맞지 않음 2) 바뀌는 값이 없는 2명은 그대로 둡니다.',
    );
    expect(keepLine(counts(0, 2, 1), false)).toBe('2명의 값 2개는 몰루로그 값이 맞지 않습니다.');
    // From the preview: one lower value and one that does not fit, the same on and off.
    const spec = { star: 5, level: 90, skills: { ex: 5, sub: 8 } };
    for (const keepLower of [true, false]) {
      const { lower } = one({ level: 85, skillEx: 7, skillSub: 10 }, keepLower, spec);
      expect(keepLine({ ...lower, only: 0 }, keepLower)).toBe(
        '1명의 값 2개가 더 낮거나 맞지 않습니다. (더 낮음 1 · 맞지 않음 1)',
      );
    }
  });

  it('reads the ★5 rules from a kept ★5', () => {
    const spec = { star: 5, weaponStar: 1, potential: { maxHp: 10 } };
    const on = one({ tier: 3, weaponTier: 1, abilityHp: 0, level: 70 }, true, spec);
    expect(on.updates[0].values.map(said)).toEqual([
      '성급 5 → 3 kept',
      '레벨 없음 → 70 up',
      '개방 체력 10 → 0 kept',
    ]);
    expect(on.updates[0].spec).toMatchObject({ star: 5, weaponStar: 1, potential: { maxHp: 10 } });
    // Off, the lower star shuts them: emptied, not lower.
    const off = one({ tier: 3, weaponTier: 1, abilityHp: 0, level: 70 }, false, spec);
    expect(off.updates[0].values.map(said)).toEqual([
      '성급 5 → 3 down',
      '전무 ★ 1 → 없음 emptied',
      '레벨 없음 → 70 up',
      '개방 체력 10 → 없음 emptied',
    ]);
  });

  it('never lowers an empty value of ours, nor a new student', () => {
    const found = preview(
      [row('10', { level: 1 }), row('20', { level: 1 })],
      [student(10, '아루'), student(20, '히나')],
      [{ studentId: 10, spec: { star: 5 } }],
      [],
      true,
    );
    expect(found.updates[0].values.map(said)).toEqual(['레벨 없음 → 1 up']);
    expect(found.adds[0].spec).toMatchObject({ level: 1 });
    expect(found.lower).toEqual({ students: 0, values: 0, misfits: 0, only: 0 });
  });

  it('adds up: the updates off less the lower-only are the rows on (E6)', () => {
    const rows = [
      row('10', { bond: 20 }),
      row('20', { bond: 20, level: 90 }),
      row('30', { level: 90 }),
      row('40', { level: 99 }),
    ];
    const students = [10, 20, 30, 40].map((id) => student(id, `학생${id}`));
    const mine = [10, 20, 30, 40].map((studentId) => ({
      studentId,
      spec: { star: 5, level: 80, bondRank: 30 },
    }));
    const off = preview(rows, students, mine, [], false);
    const on = preview(rows, students, mine, [], true);
    expect(off.updates).toHaveLength(4);
    expect(on.updates).toHaveLength(off.updates.length - on.lower.only);
    // 10 lower only, 20 lower and up, 40's level 99 does not fit: ours kept, so it drops out too.
    expect(on.lower).toEqual({ students: 3, values: 2, misfits: 1, only: 2 });
  });
});
