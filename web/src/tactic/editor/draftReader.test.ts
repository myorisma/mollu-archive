import { describe, expect, it } from 'vitest';
import type { TacticContent } from '../../api';
import { editResponse } from '../../testing/editorFixtures';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { draftOf, openingState, readDraft, startingContent } from './draftReader';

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
    content({ document: { schemaVersion: 1, parties: list } });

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
    ['another version', ['v'], 2],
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

  it('takes out a member’s old stats', () => {
    const draft = changed(stored(draftOf(content())), [...first, 'members', 0, 'spec'], {
      star: 5,
      stats: { hp: 1, attack: 2, crit: 3 },
    });
    expect(readDraft(draft)?.document.parties[0].members[0].spec).toEqual({ star: 5 });
  });

  it('reads a draft from before the server tag went, without the tag (spec v1.25)', () => {
    for (const serverTag of ['kr', null]) {
      const draft = stored({ v: 1, tactic: { ...content(), serverTag } });
      const read = readDraft(draft);
      expect(read).not.toBeNull();
      expect(read).not.toHaveProperty('serverTag');
      expect(read).toEqual(content());
    }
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

  it('opens a draft that reads, and keeps the saved content beside it', () => {
    const state = open(stored(draftOf(content({ title: '초안' }))));
    expect(state.edited.title).toBe('초안');
    expect(state.saved.title).toBe('시험 택틱');
    expect(state.notice).toEqual({ kind: 'opened', savedAt: '2026-11-28T05:05:00Z' });
  });

  it('opens the saved content and says so when the draft does not read', () => {
    const state = open({ v: 2, tactic: content({ title: '새 판' }) });
    expect(state.edited.title).toBe('시험 택틱');
    expect(state.notice).toEqual({ kind: 'unreadable' });
  });

  it('says nothing about a draft that holds the saved content', () => {
    expect(open(stored(draftOf(content()))).notice).toBeNull();
  });
});
