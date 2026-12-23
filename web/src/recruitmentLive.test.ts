import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RecruitmentBanner, StackPrefill } from './api';
import {
  formOf,
  type Live,
  liveCountedParts,
  liveHalfFailures,
  liveOf,
  liveTags,
  type RecordForm,
  rekind,
  requestOf,
  resultSentence,
} from './recruitment';
import type { PityTag } from './recruitmentPity';
import { banner, record } from './testing/recruitmentFixtures';

// The form's live result (direction.md 63.5, 63.6; plan 5.4, 12.7): what the server would derive
// from what is typed now, before any save.

const PICKUP = { studentId: 101, kind: 'pickup' as const, pityTag: null, isNew: false };
const OTHER = { studentId: 7, kind: 'other' as const, pityTag: null, isNew: false };

function form(over: Partial<RecordForm> = {}): RecordForm {
  return {
    ...formOf(null, { value: null }),
    gemPulls: '10',
    star3Count: '1',
    students: [PICKUP],
    startStack: '58',
    endStack: '7',
    ...over,
  };
}

function live(
  typed: Partial<RecordForm> = {},
  over: {
    banner?: RecruitmentBanner;
    star3Pickups?: number;
    prefill?: StackPrefill;
    pityAuto?: boolean;
    saved?: Parameters<typeof liveOf>[0]['saved'];
  } = {},
): Live {
  return liveOf({
    banner: over.banner ?? banner(),
    star3Pickups: over.star3Pickups ?? 1,
    form: form(typed),
    prefill: over.prefill ?? { value: null },
    pityAuto: over.pityAuto ?? true,
    saved: over.saved ?? null,
  });
}

describe('the live result', () => {
  it('reads the official example as the server does: 그냥 나옴, no warning', () => {
    const result = live();
    expect(result).toMatchObject({ start: 58, end: 7, pulls: 10, k: 1, reason: null });
    expect(result.derived).toEqual({ tags: ['natural'], halfFailures: 0 });
    expect(result.warnings).toEqual([]);
  });

  it('takes the prefill for an empty start stack, as the server stores it', () => {
    expect(live({ startStack: '' }, { prefill: { value: 58, fromBannerId: 2 } }).start).toBe(58);
    expect(live({ startStack: '' }).reason).toBe('noStartStack');
  });

  it('reads a banner before the rule change by the old rule: no stack, every pickup 그냥 나옴', () => {
    const before = banner({ startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' });
    const typed = {
      students: [{ ...PICKUP, pityTag: 'ceiling' as const }, PICKUP, OTHER],
      star3Count: '3',
    };
    const result = live({ ...typed, halfFailures: '2', ownChoice: true }, { banner: before });
    expect(result).toMatchObject({ start: null, end: null, reason: null, k: 2 });
    expect(result.derived).toEqual({ tags: ['natural', 'natural'], halfFailures: 0 });
    expect(result.warnings).toEqual([]);
    expect(liveTags(result, form({ ...typed, halfFailures: '2' }))).toEqual([
      { kind: 'natural', text: '그냥 나옴' },
      { kind: 'natural', text: '그냥 나옴' },
    ]);
  });

  it('gives the manual reasons in the server order', () => {
    const straddling = banner({ startsAt: '2026-11-01T02:00:00Z' });
    expect(live({}, { banner: straddling }).reason).toBe('straddlesRule');
    expect(live({}, { banner: banner({ stackScope: 'none' }) }).reason).toBe('noScope');
    expect(live({}, { star3Pickups: 2 }).reason).toBe('twoPickups');
    expect(live({ studentsUnnamed: true }).reason).toBe('studentsUnnamed');
    expect(live({ endStack: '' }).reason).toBe('noEndStack');
    const twice = { students: [PICKUP, PICKUP], star3Count: '2' };
    expect(live({ ...twice, startStack: '81', gemPulls: '30', endStack: '10' }).reason).toBe(
      'pickupsBeyondBound',
    );
    expect(live({}, { pityAuto: false }).reason).toBe('settingOff');
    expect(live({ ownChoice: true }).reason).toBe('ownChoice');
    const pinned = record({ pityMode: 'manual', manualReason: 'ownChoice' });
    expect(live({}, { saved: pinned }).reason).toBe('ownChoice');
    // The setting comes before the member's own values, as on the server.
    expect(live({ ownChoice: true }, { pityAuto: false }).reason).toBe('settingOff');
  });

  it('keeps the member’s own tags or count as their own choice, as the server does', () => {
    // A saved k = 2 record beyond the bound, with the member's tags; the start changed to 80, so
    // the rule could decide: the own tags still make it manual (RecruitmentBook ownValues).
    const twice = { star3Count: '2', gemPulls: '30', endStack: '10', startStack: '80' };
    const own = [
      { ...PICKUP, pityTag: 'half' as const },
      { ...PICKUP, pityTag: 'natural' as const },
    ];
    expect(live({ ...twice, students: [PICKUP, PICKUP] }).reason).toBeNull();
    expect(live({ ...twice, students: own }).reason).toBe('ownChoice');
    // A typed count comes only with the students unnamed (94.3): named, it is no own value.
    expect(live({ halfFailures: '1' }).reason).toBeNull();
  });

  it('says straddlesRule before noScope, as the server does', () => {
    const across = banner({ startsAt: '2026-11-01T02:00:00Z', stackScope: 'none' });
    expect(live({}, { banner: across }).reason).toBe('straddlesRule');
  });

  it('follows the typing: a saved manual record with its end stack now typed is auto again', () => {
    const noEnd = record({ pityMode: 'manual', manualReason: 'noEndStack', endStack: null });
    expect(live({}, { saved: noEnd }).reason).toBeNull();
  });

  it('warns as the server would, from what is typed', () => {
    // No ★3 count warning any more: the count is the students picked (direction.md 72.2).
    expect(live({ star3Count: '2', endStack: '10' }).warnings).toEqual([
      { code: 'endStackRange', value: 9 },
    ]);
    expect(
      live({ startStack: '45', gemPulls: '70', endStack: '7', students: [PICKUP] }).warnings,
    ).toEqual([{ code: 'halfFailureWithoutOther', value: 1 }]);
    expect(
      live({
        startStack: '45',
        gemPulls: '70',
        endStack: '7',
        students: [PICKUP, OTHER],
        star3Count: '2',
      }).warnings,
    ).toEqual([]);
    // No rule warning where the rule does not apply.
    expect(live({ studentsUnnamed: true, endStack: '10' }).warnings).toEqual([]);
    expect(live({ endStack: '10' }, { star3Pickups: 2 }).warnings).toEqual([]);
  });

  it('warns of a typed start stack against the last end, and keeps the saved warnings of other records', () => {
    const prefill = { value: 37, fromBannerId: 2 };
    expect(live({ startStack: '45', gemPulls: '70' }, { prefill }).warnings).toContainEqual({
      code: 'startStackDiffers',
      bannerId: 2,
      value: 37,
    });
    expect(live({ startStack: '37', gemPulls: '70' }, { prefill }).warnings).toEqual([]);
    const saved = record({
      warnings: [
        { code: 'endStackRange', value: 3 },
        { code: 'missingRecord', bannerId: 4 },
        { code: 'sameScopeInPeriod', bannerId: 5 },
        { code: 'otherScopeEnd', bannerId: 6, value: 7 },
      ],
    });
    expect(live({}, { saved }).warnings).toEqual([
      { code: 'missingRecord', bannerId: 4 },
      { code: 'sameScopeInPeriod', bannerId: 5 },
      { code: 'otherScopeEnd', bannerId: 6, value: 7 },
    ]);
    // The other scope's number matched the end stack as saved; a new end stack does not.
    expect(live({ endStack: '6' }, { saved }).warnings).not.toContainEqual(
      expect.objectContaining({ code: 'otherScopeEnd' }),
    );
  });
});

describe('the live tags', () => {
  it('are the derived ones while auto', () => {
    const typed = form({ startStack: '37', gemPulls: '70' });
    const result = live({ startStack: '37', gemPulls: '70' });
    expect(liveTags(result, typed)).toEqual([{ kind: 'half', text: '반천장 성공' }]);
    const crossed = form({ startStack: '45', gemPulls: '70', students: [PICKUP, OTHER] });
    expect(
      liveTags(live({ startStack: '45', gemPulls: '70', students: [PICKUP, OTHER] }), crossed),
    ).toEqual([
      { kind: 'natural', text: '그냥 나옴' },
      { kind: 'halfFail', text: '반천장 실패 1' },
    ]);
  });

  it('take the member’s own tag when manual and count 반천장 실패 from it (94.3), the derived ones otherwise', () => {
    const typed = { startStack: '37', gemPulls: '70' };
    const result = live(typed, { pityAuto: false });
    expect(liveTags(result, form(typed))).toEqual([{ kind: 'half', text: '반천장 성공' }]);
    const own = form({
      ...typed,
      students: [{ ...PICKUP, pityTag: 'ceiling' }],
      halfFailures: '2',
    });
    // The typed 2 is not the count: one 천장 from 37 is one failure.
    expect(liveTags(result, own)).toEqual([
      { kind: 'ceiling', text: '천장' },
      { kind: 'halfFail', text: '반천장 실패 1' },
    ]);
    expect(liveHalfFailures(result, form(typed))).toBe(0);
    expect(liveHalfFailures(result, own)).toBe(1);
  });

  it('say 픽업 못 얻음 with no pickup, and nothing of students not named', () => {
    const none = { students: [OTHER], startStack: '90', gemPulls: '20', endStack: '110' };
    expect(liveTags(live(none), form(none))).toEqual([
      { kind: 'noPickup', text: '픽업 못 얻음' },
      { kind: 'halfFail', text: '반천장 실패 1' },
    ]);
    const unnamed = { studentsUnnamed: true, students: [] };
    expect(liveTags(live(unnamed), form(unnamed))).toEqual([]);
  });
});

describe('the result sentence', () => {
  const NAME = '학생가(수영복)';
  const sentence = (typed: Partial<RecordForm>) => resultSentence(live(typed), NAME);

  it('says how the rule read the pulls (63.6 examples)', () => {
    expect(sentence({ startStack: '37', gemPulls: '70' })).toBe(
      '스택 37에서 63번째 모집이 100번째였고, 그때 학생가(수영복)이 나왔어요. 남은 7번으로 끝 스택 7과 맞아요.',
    );
    expect(sentence({ startStack: '45', gemPulls: '70', students: [PICKUP, OTHER] })).toBe(
      '스택 45에서 55번째 모집이 100번째였고 픽업이 아닌 ★3이 나와 반천장 실패 1이에요. 학생가(수영복)은 63번째(스택 108)에 나왔어요. 남은 7번으로 끝 스택 7과 맞아요.',
    );
  });

  it('reads the official example, 천장, no pickup and two pickups', () => {
    expect(sentence({})).toBe(
      '스택 58에서 3번째 모집(스택 61)에 학생가(수영복)이 나왔어요. 남은 7번으로 끝 스택 7과 맞아요.',
    );
    expect(sentence({ startStack: '150', gemPulls: '60', endStack: '10' })).toBe(
      '스택 150에서 50번째 모집이 200번째였고, 그때 학생가(수영복)이 천장으로 나왔어요. 남은 10번으로 끝 스택 10과 맞아요.',
    );
    expect(sentence({ students: [OTHER], startStack: '90', gemPulls: '20', endStack: '110' })).toBe(
      '스택 90에서 20번 모집하는 동안 픽업이 나오지 않아 끝 스택이 110이에요. 10번째 모집이 100번째였고 픽업이 아닌 ★3이 나와 반천장 실패 1이에요.',
    );
    expect(
      sentence({
        students: [PICKUP, PICKUP],
        star3Count: '2',
        startStack: '10',
        gemPulls: '30',
        endStack: '10',
      }),
    ).toBe(
      '스택 10에서 픽업이 2번 나왔고, 그 사이 스택이 100에 닿지 않아 모두 그냥 나옴이에요. 마지막 픽업 뒤 남은 10번으로 끝 스택 10과 맞아요.',
    );
  });

  it('adds the 반천장 실패 of an end stack past 100', () => {
    expect(
      sentence({ startStack: '10', gemPulls: '105', endStack: '100', students: [PICKUP, OTHER] }),
    ).toBe(
      '스택 10에서 5번째 모집(스택 15)에 학생가(수영복)이 나왔어요. 남은 100번으로 끝 스택 100과 맞아요. 남은 모집의 100번째에 픽업이 아닌 ★3이 나와 반천장 실패가 1 늘어요.',
    );
  });

  it('says nothing when the end stack cannot be: no pull left for the pickup', () => {
    expect(sentence({ endStack: '10' })).toBeNull();
  });

  it('says nothing when the result is manual', () => {
    expect(resultSentence(live({}, { pityAuto: false }), NAME)).toBeNull();
  });
});

describe('the kinds', () => {
  it('marks another banner’s pickup of the same period as 픽업 외 (63.4)', () => {
    expect(
      rekind(
        [OTHER, PICKUP, { studentId: 9, kind: 'other', pityTag: null, isNew: true }],
        [101],
        [7],
      ),
    ).toEqual([
      { studentId: 7, kind: 'otherPickup', pityTag: null, isNew: false },
      { studentId: 101, kind: 'pickup', pityTag: null, isNew: false },
      { studentId: 9, kind: 'other', pityTag: null, isNew: true },
    ]);
  });
});

describe('반천장 실패 of a manual record with named students (direction.md 94.3)', () => {
  const tagged = (...tags: ('natural' | 'half' | 'ceiling' | null)[]) =>
    tags.map((pityTag) => ({ ...PICKUP, pityTag }));
  const counted = (typed: Partial<RecordForm>, over: Parameters<typeof live>[1] = {}) => {
    const result = live(typed, { pityAuto: false, ...over });
    return {
      failures: liveHalfFailures(result, form(typed)),
      parts: liveCountedParts(result, form(typed)),
    };
  };

  it('counts each row of the table from the tags and stacks', () => {
    // k = 0: the end past 100 reached here.
    expect(
      counted({ students: [OTHER], startStack: '90', gemPulls: '20', endStack: '110' }),
    ).toEqual({
      failures: 1,
      parts: { ceilings: 0, end: true, passed: false },
    });
    // k = 1: a 그냥 나옴 after the 100 was passed.
    expect(
      counted({ students: tagged('natural'), startStack: '90', gemPulls: '30', endStack: '5' })
        .failures,
    ).toBe(1);
    // k ≥ 2, all 반천장 or 천장: each 천장.
    expect(
      counted({
        students: tagged('half', 'ceiling'),
        startStack: '50',
        gemPulls: '260',
        endStack: '10',
      }).failures,
    ).toBe(1);
    // k ≥ 2 with a 그냥 나옴, inside and outside the bounds: never proved, so A + B only.
    expect(
      counted({
        students: tagged('natural', 'natural'),
        startStack: '10',
        gemPulls: '50',
        endStack: '20',
      }).failures,
    ).toBe(0);
    expect(
      counted({
        students: tagged('natural', 'ceiling'),
        startStack: '50',
        gemPulls: '300',
        endStack: '105',
      }).failures,
    ).toBe(2);
    // E empty: 천장 only.
    expect(
      counted({ students: tagged('ceiling'), startStack: '10', gemPulls: '200', endStack: '' })
        .failures,
    ).toBe(1);
    // S empty: every 천장 and the end.
    expect(
      counted({ students: tagged('ceiling'), startStack: '', gemPulls: '200', endStack: '120' })
        .failures,
    ).toBe(2);
    // A banner straddling 2026-11-10 has no start stack: A + B.
    const straddling = banner({ startsAt: '2026-11-01T02:00:00Z' });
    expect(
      counted(
        { students: tagged('ceiling'), gemPulls: '200', endStack: '120' },
        { banner: straddling },
      ).failures,
    ).toBe(2);
  });

  it('keeps the 5.3 warning on the counted number, and a typed count with the students unnamed', () => {
    const typed = { students: tagged('ceiling'), startStack: '10', gemPulls: '50', endStack: '0' };
    expect(live(typed, { pityAuto: false }).warnings).toContainEqual({
      code: 'halfFailureWithoutOther',
      value: 1,
    });
    const unnamed = { studentsUnnamed: true, students: [], halfFailures: '3' };
    expect(liveHalfFailures(live(unnamed), form(unnamed))).toBe(3);
  });
});

// The same records through the request on the server (RecruitmentApiTest, the "saved" vectors): what
// the form sends and counts is what the saved record counts (review m5).
type SavedCase = {
  name: string;
  s: number;
  n: number;
  e: number;
  own: (PityTag | null)[];
  sent: (PityTag | null)[];
  expect: number;
};
const SAVED: SavedCase[] = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../server/src/test/resources/recruitment/pity-vectors.json'),
    'utf8',
  ),
).saved;

describe('a manual record with named students, as the server saves it (direction.md 94.3)', () => {
  it.each(SAVED)('$name', (vector) => {
    const typed = {
      startStack: String(vector.s),
      gemPulls: String(vector.n),
      endStack: String(vector.e),
      students: vector.own.map((pityTag) => ({ ...PICKUP, pityTag })),
    };
    const result = live(typed, { pityAuto: false });
    expect(result.reason).toBe('settingOff');
    const sent = requestOf(form(typed), 'full', true, result.derived).students;
    expect(sent.map((student) => student.pityTag)).toEqual(vector.sent);
    expect(liveHalfFailures(result, form(typed))).toBe(vector.expect);
  });
});
