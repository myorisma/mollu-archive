import { describe, expect, it } from 'vitest';
import type { TacticContent } from '../../api';
import { editResponse } from '../../testing/editorFixtures';
import { EXAMPLE } from '../../testing/tacticFixtures';
import {
  draftOf,
  formationEmpty,
  locks,
  openingState,
  readDraft,
  startingContent,
  upgradeDraft,
} from './draftReader';

// Plan step 9, section 6, test 5: which drafts the editor opens.

const content = (changes: Partial<TacticContent> = {}): TacticContent => ({
  ...editResponse().tactic,
  ...changes,
});
/** As the server gives a draft back: JSON. */
const stored = (value: unknown) => JSON.parse(JSON.stringify(value)) as never;

/** [value] with the item at [path] set, or taken out for undefined. */
function changed(value: unknown, path: (string | number)[], item: unknown): unknown {
  const copy = structuredClone(value) as Record<string | number, unknown>;
  const [key, ...rest] = path;
  if (rest.length > 0) copy[key] = changed(copy[key], rest, item);
  else if (item === undefined) delete copy[key];
  else copy[key] = item;
  return copy;
}

// Plan 3.2d: a new tactic's first party has the default name from the start.
describe('startingContent', () => {
  const parties = (value: TacticContent) => value.document.parties;
  const empty = { members: [], startSkills: [], steps: [] };
  const withParties = (list: TacticContent['document']['parties']) =>
    content({ document: { schemaVersion: 2, parties: list } });

  it('gives a tactic with no party one named "파티1"', () => {
    expect(parties(startingContent(withParties([])))).toEqual([{ name: '파티1', ...empty }]);
  });

  it('names a new tactic’s one empty party, and leaves any other alone', () => {
    expect(parties(startingContent(withParties([{ ...empty }])))[0].name).toBe('파티1');
    const named = withParties([{ name: '보스 앞', ...empty }]);
    expect(startingContent(named)).toBe(named);
    const example = content();
    expect(startingContent(example)).toBe(example);
  });
});

describe('readDraft', () => {
  it('reads the editor’s own draft of the example', () => {
    const draft = content({ title: '초안' });
    expect(readDraft(stored(draftOf(draft)))).toEqual(stored(draft));
  });

  it('reads half-filled content: the values’ ranges are the save’s to check', () => {
    const draft = content({ title: '가'.repeat(300), bossKey: '' });
    expect(readDraft(stored(draftOf(draft)))?.bossKey).toBe('');
  });

  const first = ['tactic', 'document', 'parties', 0] as const;
  it.each<[string, (string | number)[], unknown]>([
    ['another version', ['v'], 3],
    ['no version', ['v'], undefined],
    ['no content', ['tactic'], undefined],
    ['a title that is a number', ['tactic', 'title'], 1],
    ['no document', ['tactic', 'document'], undefined],
    ['parties that are no list', ['tactic', 'document', 'parties'], {}],
    ['a member without a student', [...first, 'members', 0, 'studentId'], undefined],
    ['an unknown slot', [...first, 'members', 0, 'slot'], 'bench'],
    ['an unknown step kind', [...first, 'steps', 0, 'kind'], 'loop'],
    ['a card without blocks', [...first, 'steps', 0, 'blocks'], undefined],
    ['an unknown block type', [...first, 'steps', 0, 'blocks', 0, 'type'], 'summon'],
    ['an unknown timing', [...first, 'steps', 0, 'timing'], { type: 'later' }],
  ])('does not read %s', (_, path, item) => {
    expect(readDraft(changed(stored(draftOf(content())), path, item))).toBeNull();
  });

  it.each([null, 'text', 3, []])('does not read %j', (draft) => {
    expect(readDraft(draft)).toBeNull();
  });

  // Spec 6.3 "사본 블록": a copy reads as the other skill blocks do, without a variant.
  it('reads a copy block, with a target and without', () => {
    const copies = [
      { type: 'copy', id: 'c1', studentId: 10001, target: { kind: 'boss' } },
      { type: 'copy', id: 'c2', studentId: 20001 },
    ];
    const draft = changed(stored(draftOf(content())), [...first, 'steps', 0, 'blocks'], copies);
    const step = readDraft(draft)?.document.parties[0].steps[0];
    expect(step?.kind === 'card' ? step.blocks : null).toEqual(copies);
  });

  it.each<[string, unknown]>([
    ['a copy without a student', { type: 'copy', id: 'c1' }],
    ['a copy with a student that is text', { type: 'copy', id: 'c1', studentId: '10001' }],
    ['a copy with a wrong target', { type: 'copy', id: 'c1', studentId: 1, target: { kind: 'x' } }],
  ])('does not read %s', (_, copy) => {
    const draft = changed(stored(draftOf(content())), [...first, 'steps', 0, 'blocks'], [copy]);
    expect(readDraft(draft)).toBeNull();
  });

  // Spec 6.3 "EX 단계 태그": only an EX points at a tag, as the server reads it.
  it('reads an EX block with an EX step tag', () => {
    const blocks = [{ type: 'ex', id: 't1', studentId: 10001, exTagId: 7 }];
    const draft = changed(stored(draftOf(content())), [...first, 'steps', 0, 'blocks'], blocks);
    const step = readDraft(draft)?.document.parties[0].steps[0];
    expect(step?.kind === 'card' ? step.blocks : null).toEqual(blocks);
  });

  it.each<[string, unknown]>([
    ['an EX whose tag is text', { type: 'ex', id: 't1', studentId: 1, exTagId: '7' }],
    ['a basic skill with a tag', { type: 'basic', id: 't1', studentId: 1, exTagId: 7 }],
    ['a copy with a tag', { type: 'copy', id: 't1', studentId: 1, exTagId: 7 }],
  ])('does not read %s', (_, tagged) => {
    const draft = changed(stored(draftOf(content())), [...first, 'steps', 0, 'blocks'], [tagged]);
    expect(readDraft(draft)).toBeNull();
  });

  // Spec 6.3 "Second target of an EX block": an old EX without one reads as before (above).
  it('reads an EX block with a second target', () => {
    const blocks = [
      {
        type: 'ex',
        id: 't1',
        studentId: 20060,
        exTagId: 26,
        target: { kind: 'student', studentId: 10001 },
        secondTarget: { kind: 'student', studentId: 10002 },
      },
    ];
    const draft = changed(stored(draftOf(content())), [...first, 'steps', 0, 'blocks'], blocks);
    const step = readDraft(draft)?.document.parties[0].steps[0];
    expect(step?.kind === 'card' ? step.blocks : null).toEqual(blocks);
  });

  it.each<[string, unknown]>([
    [
      'an EX with a wrong second target',
      { type: 'ex', id: 't1', studentId: 1, secondTarget: { kind: 'x' } },
    ],
    [
      'a basic skill with a second target',
      { type: 'basic', id: 't1', studentId: 1, secondTarget: { kind: 'boss' } },
    ],
    [
      'a copy with a second target',
      { type: 'copy', id: 't1', studentId: 1, secondTarget: { kind: 'boss' } },
    ],
  ])('does not read %s', (_, block) => {
    const draft = changed(stored(draftOf(content())), [...first, 'steps', 0, 'blocks'], [block]);
    expect(readDraft(draft)).toBeNull();
  });

  it('takes out a member’s old stats', () => {
    const draft = changed(stored(draftOf(content())), [...first, 'members', 0, 'spec'], {
      star: 5,
      stats: { hp: 1, attack: 2, crit: 3 },
    });
    expect(readDraft(draft)?.document.parties[0].members[0].spec).toEqual({ star: 5 });
  });

  it('reads a draft from before the server tag went, without the tag (spec v1.25)', () => {
    for (const serverTag of ['kr', null]) {
      const draft = stored({ v: 2, tactic: { ...content(), serverTag } });
      const read = readDraft(draft);
      expect(read).not.toBeNull();
      expect(read).not.toHaveProperty('serverTag');
      expect(read).toEqual(content());
    }
  });

  it('writes the current versions into the draft it keeps', () => {
    const old = content({ document: { schemaVersion: 1, parties: [] } });
    expect(draftOf(old)).toEqual({
      v: 2,
      tactic: { ...old, document: { schemaVersion: 2, parties: [] } },
    });
    expect(draftOf(content())).toEqual({ v: 2, tactic: content() });
  });

  it('reads 퍼펙트 적용 and the starting HP of version 2', () => {
    const draft = changed(stored(draftOf(content())), [...first], {
      members: [{ slot: 'striker1', studentId: 10001, assist: false, perfect: true }],
      startSkills: [],
      startHp: { bars: 111, man: 1000 },
      steps: [],
    });
    const party = readDraft(draft)?.document.parties[0];
    expect(party?.members[0].perfect).toBe(true);
    expect(party?.startHp).toEqual({ bars: 111, man: 1000 });
  });

  // Spec 6.3 "Clear time per party": read now, written from a later release.
  it('keeps a party’s clear time', () => {
    const draft = changed(stored(draftOf(content())), [...first, 'clearTime'], '1:39.966');
    expect(readDraft(draft)?.document.parties[0]).toMatchObject({ clearTime: '1:39.966' });
  });

  it('does not read a party clear time that is not text', () => {
    const draft = changed(stored(draftOf(content())), [...first, 'clearTime'], 99_966);
    expect(readDraft(draft)).toBeNull();
  });

  it('reads the tactic info of before 2026-12-03 as text, without 원작자', () => {
    const old = { ...content(), originalAuthor: '원작선생', score: 4006, clearTimeMs: 185_250 };
    const read = readDraft(stored({ v: 2, tactic: old }));
    expect(read).not.toHaveProperty('originalAuthor');
    expect(read).not.toHaveProperty('clearTimeMs');
    expect(read?.score).toBe('4006');
    expect(read).not.toHaveProperty('clearTime');
    expect(read?.document.parties.at(-1)?.clearTime).toBe('03:05.250');
  });

  // Spec 6.3 "Drafts are not touched by V94": the cover's clear time moves into the last party.
  describe('the cover clear time of an older draft', () => {
    const party = { members: [], startSkills: [], steps: [] };
    const draft = (clearTime: unknown, parties: object[]) =>
      stored({
        v: 2,
        tactic: {
          ...content({ document: { schemaVersion: 2, parties: parties as never } }),
          clearTime,
        },
      });
    const times = (read: TacticContent | null) =>
      read?.document.parties.map((each) => each.clearTime ?? null);

    it('goes into the one party', () => {
      const read = readDraft(draft('1:39.966', [party]));
      expect(read).not.toHaveProperty('clearTime');
      expect(times(read)).toEqual(['1:39.966']);
    });

    it('goes into the last of two or more parties', () => {
      expect(times(readDraft(draft('02:41.500', [party, party, party])))).toEqual([
        null,
        null,
        '02:41.500',
      ]);
    });

    it('gives way to a time the last party has', () => {
      const read = readDraft(draft('02:41.500', [party, { ...party, clearTime: '0:47.666' }]));
      expect(read).not.toHaveProperty('clearTime');
      expect(times(read)).toEqual([null, '0:47.666']);
    });

    it.each([
      ['with no party', '1:00.000', []],
      ['when blank', '  ', [party]],
      ['when it is not text', 61_000, [party]],
      ['when null', null, [party]],
    ])('is dropped %s, and the draft still reads', (_, time, parties) => {
      const read = readDraft(draft(time, parties));
      expect(read).not.toBeNull();
      expect(read).not.toHaveProperty('clearTime');
      expect(read?.document.parties.every((each) => each.clearTime === undefined)).toBe(true);
    });
  });
});

// Spec 6.3 "Drafts": a draft of version 1 moves to version 2 by the migration's rule.
describe('upgradeDraft', () => {
  const v1 = (parties: unknown[]) => ({
    v: 1,
    tactic: { title: '초안', score: 4006, document: { schemaVersion: 1, parties } },
  });
  const v2 = (parties: unknown[]) => ({
    v: 2,
    tactic: { title: '초안', score: 4006, document: { schemaVersion: 2, parties } },
  });

  it.each<[string, unknown, unknown]>([
    ['bars', { startHp: { value: 12.5, unit: 'bar' } }, { startHp: { bars: 12.5 } }],
    ['ten thousands', { startHp: { value: 6000, unit: 'man' } }, { startHp: { man: 6000 } }],
    ['no starting HP', { name: '앞' }, { name: '앞' }],
    ['only a unit', { name: '앞', startHp: { unit: 'bar' } }, { name: '앞' }],
    ['only a value', { startHp: { value: 3 } }, {}],
    ['an unknown unit', { startHp: { value: 3, unit: 'hp' } }, {}],
    ['a value that is text', { startHp: { value: '3', unit: 'man' } }, {}],
    ['an empty starting HP', { startHp: {} }, {}],
    ['a null starting HP', { startHp: null }, {}],
    ['a party that is no object', null, null],
  ])('moves %s', (_, before, after) => {
    expect(upgradeDraft(v1([before]))).toEqual(v2([after]));
  });

  it('moves every party in order and leaves the rest of the draft alone', () => {
    const before = v1([
      { startHp: { value: 1, unit: 'bar' } },
      { startHp: { value: 2, unit: 'man' } },
    ]);
    const kept = structuredClone(before);
    expect(upgradeDraft(before)).toEqual(v2([{ startHp: { bars: 1 } }, { startHp: { man: 2 } }]));
    expect(before).toEqual(kept);
  });

  it.each<[string, unknown, unknown]>([
    ['no tactic', { v: 1 }, { v: 2 }],
    ['no document', { v: 1, tactic: { title: '제목' } }, { v: 2, tactic: { title: '제목' } }],
    [
      'a document without a version',
      { v: 1, tactic: { document: { parties: [{ startHp: { value: 7, unit: 'man' } }] } } },
      { v: 2, tactic: { document: { parties: [{ startHp: { man: 7 } }] } } },
    ],
  ])('moves a partial draft: %s', (_, before, after) => {
    expect(upgradeDraft(before)).toEqual(after);
  });

  it.each<[string, unknown]>([
    ['a draft of version 2', v2([{ startHp: { bars: 1 } }, { startHp: {} }])],
    ['another version', { v: 9, tactic: { document: { parties: [{ startHp: { value: 1 } }] } } }],
    ['no envelope', { tactic: {} }],
    ['no object', 'text'],
  ])('leaves %s as it is', (_, draft) => {
    expect(upgradeDraft(draft)).toEqual(draft);
  });

  it('opens a draft of version 1 with its starting HP moved', () => {
    let old = changed(stored(draftOf(content())), ['v'], 1);
    old = changed(old, ['tactic', 'document', 'schemaVersion'], 1);
    old = changed(old, ['tactic', 'document', 'parties', 0, 'startHp'], {
      value: 3800,
      unit: 'man',
    });
    const read = readDraft(old);
    expect(read?.document.schemaVersion).toBe(2);
    expect(read?.document.parties[0].startHp).toEqual({ man: 3800 });
  });
});

describe('openingState', () => {
  const open = (draft: unknown) =>
    openingState(
      editResponse(EXAMPLE, {
        draft: draft as never,
        draftSavedAt: draft === null ? null : '2026-11-28T05:05:00Z',
      }),
    );

  it('opens the saved content without a draft', () => {
    const state = open(null);
    expect(state.edited).toBe(state.saved);
    expect(state.notice).toBeNull();
  });

  it('always opens the saved content and offers a draft that reads and differs', () => {
    const state = open(stored(draftOf(content({ title: '초안' }))));
    expect(state.edited).toBe(state.saved);
    expect(state.saved.title).toBe('시험 택틱');
    expect(state.notice?.kind).toBe('offer');
    expect(state.notice).toMatchObject({ savedAt: '2026-11-28T05:05:00Z' });
    expect(state.notice?.kind === 'offer' && state.notice.draft.title).toBe('초안');
  });

  it('offers an old draft upgraded: a v1 envelope, old fields', () => {
    const old = { v: 1, tactic: { ...content({ title: '옛 초안' }), clearTimeMs: 1000 } };
    const state = open(stored(old));
    expect(state.edited).toBe(state.saved);
    expect(state.notice?.kind).toBe('offer');
    expect(state.notice?.kind === 'offer' && state.notice.draft.title).toBe('옛 초안');
  });

  it.each([
    ['another version', { v: 3, tactic: content({ title: '새 판' }) }],
    ['a broken shape', { v: 2, tactic: { title: 1 } }],
  ])('opens the saved content and says so when the draft is of %s', (_, draft) => {
    const state = open(draft);
    expect(state.edited).toBe(state.saved);
    expect(state.edited.title).toBe('시험 택틱');
    expect(state.notice).toEqual({ kind: 'unreadable', savedAt: '2026-11-28T05:05:00Z' });
  });

  describe('over an empty saved 편성 (14 item 79)', () => {
    const openOver = (draft: unknown) =>
      openingState(
        editResponse(
          { schemaVersion: 2, parties: [] },
          { draft: draft as never, draftSavedAt: '2026-11-28T05:05:00Z' },
        ),
      );

    it('opens a readable draft directly, unlocked', () => {
      const state = openOver(stored(draftOf(content({ title: '초안' }))));
      expect(formationEmpty(state.saved)).toBe(true);
      expect(state.edited.title).toBe('초안');
      expect(state.notice).toMatchObject({ kind: 'continuing', direct: true });
      expect(state.notice?.kind === 'continuing' && state.notice.draft).toBe(state.edited);
    });

    it('says an unreadable draft and locks, as anywhere else', () => {
      const state = openOver({ v: 3 });
      expect(state.notice).toEqual({ kind: 'unreadable', savedAt: '2026-11-28T05:05:00Z' });
      expect(locks(state.notice)).toBe(true);
      expect(state.edited).toBe(state.saved);
    });
  });

  it('takes a party with members or steps as not empty', () => {
    expect(formationEmpty(content())).toBe(false);
    expect(
      formationEmpty(startingContent(content({ document: { schemaVersion: 2, parties: [] } }))),
    ).toBe(true);
  });

  it('says nothing about a draft that holds the saved content (a row the old revert left)', () => {
    const state = open(stored(draftOf(content())));
    expect(state.notice).toBeNull();
    expect(state.edited).toBe(state.saved);
  });
});
