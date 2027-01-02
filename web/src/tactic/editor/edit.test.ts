import { describe, expect, it } from 'vitest';
import type { CardStep, Party, Season, TacticContent } from '../../api';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { TACTIC_LIMITS } from '../limits';
import {
  addBlock,
  addCard,
  addDivider,
  addParty,
  clearMember,
  handParties,
  moveBlock,
  moveParty,
  moveStartSkill,
  moveStep,
  newId,
  removeBlock,
  removeParty,
  removeStep,
  renameParty,
  restoreMember,
  restoreMembers,
  sameContent,
  setAssist,
  setBlockStudent,
  setBossConditions,
  setClearTime,
  setCover,
  setCustomLabel,
  setDividerLabel,
  setMember,
  setMemberSpec,
  setMemo,
  setPerfect,
  setSecondTarget,
  setSpec,
  setSpecValues,
  setStartHp,
  setStartSkills,
  setTarget,
  setTiming,
  switchForm,
} from './edit';

// Plan step 8, section 7, test 7: each action of the editor, as a pure function.

/** The example of spec 6.3 as the content the editor holds, a total assault on the test boss. */
function content(changes: Partial<TacticContent> = {}): TacticContent {
  return {
    title: '시험 택틱',
    description: '',
    bossKey: 'e2e-boss',
    content: 'total_assault',
    terrain: 'street',
    armorType: 'special',
    difficulty: 'insane',
    seasonId: null,
    videoUrl: null,
    score: null,
    document: structuredClone(EXAMPLE),
    ...changes,
  };
}

const at = (stepId: string, index: number) => ({ stepId, index });
const firstParty = (edited: TacticContent): Party => edited.document.parties[0];
const card = (edited: TacticContent, id: string): CardStep => {
  const step = firstParty(edited).steps.find((each) => each.id === id);
  if (step?.kind !== 'card') throw new Error(`no card ${id}`);
  return step;
};
const stepIds = (edited: TacticContent) => firstParty(edited).steps.map((step) => step.id);
const blockIds = (edited: TacticContent, id: string) => card(edited, id).blocks.map((b) => b.id);

describe('the actions', () => {
  it('never change the content they are given', () => {
    const before = content();
    const frozen = structuredClone(before);
    addParty(before);
    removeParty(before, 0);
    renameParty(before, 0, '새 이름');
    setMember(before, 0, 'striker2', 9001);
    clearMember(before, 0, 'striker1');
    addCard(before, 0, 's1', 'new-card');
    moveStep(before, 0, 0, 3);
    addBlock(before, 0, 's1', { type: 'custom', label: '직접' }, 'new-block');
    moveBlock(before, 0, at('s1', 0), at('s1', 1));
    moveBlock(before, 0, at('s1', 0), at('s2', 0));
    setTiming(before, 0, 's1', { type: 'auto' });
    setCover(before, 'title', '바뀐 제목');
    expect(before).toEqual(frozen);
  });

  it('give the same content back when they cannot apply', () => {
    const before = content();
    expect(removeParty(before, 3)).toBe(before);
    expect(renameParty(before, 3, 'x')).toBe(before);
    expect(moveStep(before, 0, 0, 0)).toBe(before);
    expect(moveStep(before, 0, -1, 2)).toBe(before);
    expect(moveStep(before, 0, 0, 4)).toBe(before);
    expect(removeStep(before, 0, 'nothing')).toBe(before);
    expect(moveBlock(before, 0, at('s1', 1), at('s1', 2))).toBe(before);
    expect(removeBlock(before, 0, 's1', 'b9')).toBe(before);
    // A divider has no blocks or timing.
    expect(addBlock(before, 0, 's3', { type: 'custom', label: 'x' })).toBe(before);
    expect(setTiming(before, 0, 's3', { type: 'auto' })).toBe(before);
    expect(clearMember(before, 0, 'striker4')).toBe(before);
  });
});

describe('ids', () => {
  it('are new for each step and block, in the form the server takes', () => {
    const ids = new Set(Array.from({ length: 50 }, newId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,36}$/);

    const withCard = addCard(content(), 0, null);
    const added = firstParty(withCard).steps.at(-1);
    expect(added?.id).toMatch(/^[a-z0-9-]{36}$/);
    expect(stepIds(withCard).slice(0, -1)).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('stay when a step or a block moves', () => {
    const steps = moveStep(content(), 0, 3, 0);
    expect(stepIds(steps)).toEqual(['s4', 's1', 's2', 's3']);
    expect(firstParty(steps).steps[0]).toEqual(firstParty(content()).steps[3]);

    const blocks = moveBlock(content(), 0, at('s1', 1), at('s1', 0));
    expect(blockIds(blocks, 's1')).toEqual(['b2', 'b1']);
    expect(card(blocks, 's1').blocks[0]).toEqual(card(content(), 's1').blocks[1]);
  });

  it('stay when a party moves, with all its steps', () => {
    const two = addCard(addParty(content()), 1, null, 'p2-card');
    const swapped = moveParty(two, 1, 0);
    expect(swapped.document.parties.map((each) => each.steps.map((step) => step.id))).toEqual([
      ['p2-card'],
      ['s1', 's2', 's3', 's4'],
    ]);
    expect(moveParty(two, 0, 2)).toBe(two);
  });
});

describe('moving', () => {
  it('goes to the first and the last place and no further', () => {
    expect(stepIds(moveStep(content(), 0, 1, 0))).toEqual(['s2', 's1', 's3', 's4']);
    expect(stepIds(moveStep(content(), 0, 2, 3))).toEqual(['s1', 's2', 's4', 's3']);
    expect(stepIds(moveStep(content(), 0, 0, 3))).toEqual(['s2', 's3', 's4', 's1']);
    // Past either end: nothing moves.
    expect(moveStep(content(), 0, 0, -1)).toEqual(content());
    expect(moveStep(content(), 0, 3, 4)).toEqual(content());
    expect(moveBlock(content(), 0, at('s4', 1), at('s4', 2))).toEqual(content());
  });
});

/** A card of [count] written-in blocks. */
const cardOfMany = (id: string, count: number): CardStep => ({
  kind: 'card',
  id,
  timing: { type: 'auto' },
  blocks: Array.from({ length: count }, (_, n) => ({
    type: 'custom',
    id: `${id}-${n}`,
    label: `${n}`,
  })),
});

describe('moving a block to another card', () => {
  it('takes it out of its card and puts it at the index of the other, as it was', () => {
    const before = content();
    const [b1, b2] = card(before, 's1').blocks;
    const others = blockIds(before, 's4');

    const moved = moveBlock(before, 0, at('s1', 0), at('s4', 1));

    expect(blockIds(moved, 's1')).toEqual([b2.id]);
    expect(blockIds(moved, 's4')).toEqual([others[0], b1.id, ...others.slice(1)]);
    expect(card(moved, 's4').blocks[1]).toEqual(b1);
    expect(blockIds(moveBlock(before, 0, at('s1', 0), at('s4', others.length)), 's4')).toEqual([
      ...others,
      b1.id,
    ]);
  });

  it('does not move to a full card, a divider, a missing card or past the end', () => {
    const before = content();
    before.document.parties[0].steps.push(cardOfMany('full', TACTIC_LIMITS.BLOCKS_PER_CARD));

    expect(moveBlock(before, 0, at('s1', 0), at('full', 0))).toBe(before);
    expect(moveBlock(before, 0, at('s1', 0), at('s3', 0))).toBe(before);
    expect(moveBlock(before, 0, at('s1', 0), at('nothing', 0))).toBe(before);
    expect(moveBlock(before, 0, at('s1', 9), at('s4', 0))).toBe(before);
    expect(moveBlock(before, 0, at('s1', 0), at('s4', 99))).toBe(before);
    // Within the full card a block still changes place.
    expect(blockIds(moveBlock(before, 0, at('full', 0), at('full', 1)), 'full')[1]).toBe('full-0');
  });
});

describe('parties', () => {
  it('are added empty at the end with their default name, up to the limit', () => {
    const added = addParty(content());
    expect(added.document.parties[1]).toEqual({
      name: '파티2',
      members: [],
      startSkills: [],
      steps: [],
    });

    let full = content();
    while (full.document.parties.length < TACTIC_LIMITS.PARTIES) full = addParty(full);
    expect(addParty(full)).toBe(full);
  });

  it('take their steps and blocks with them when removed', () => {
    const removed = removeParty(addParty(content()), 0);
    expect(removed.document.parties).toEqual([
      { name: '파티1', members: [], startSkills: [], steps: [] },
    ]);
  });

  // Plan 3.2d: only a default name nobody changed follows its party's new place.
  const named = (...names: (string | undefined)[]) => {
    let next: TacticContent = { ...content(), document: { ...content().document, parties: [] } };
    for (const name of names) {
      next = addParty(next);
      next = renameParty(next, next.document.parties.length - 1, name ?? '');
    }
    return next;
  };
  const names = (next: TacticContent) => next.document.parties.map((party) => party.name ?? null);

  it('renumber the default names behind a removed one, and keep the changed ones', () => {
    const three = named('파티1', '파티2', '파티3', '보스 앞', '파티9');
    expect(names(removeParty(three, 1))).toEqual(['파티1', '파티2', '보스 앞', '파티9']);
    expect(names(removeParty(three, 0))).toEqual(['파티1', '파티2', '보스 앞', '파티9']);
    expect(names(removeParty(named('파티1', undefined, '파티3'), 0))).toEqual([null, '파티2']);
  });

  it('renumber the default names of moved parties', () => {
    const three = named('파티1', '보스 앞', '파티3');
    expect(names(moveParty(three, 2, 0))).toEqual(['파티1', '파티2', '보스 앞']);
    expect(names(moveParty(three, 0, 1))).toEqual(['보스 앞', '파티2', '파티3']);
  });

  it('lose the name when it is emptied', () => {
    expect(firstParty(renameParty(content(), 0, '보스 앞')).name).toBe('보스 앞');
    expect('name' in firstParty(renameParty(content(), 0, ''))).toBe(false);
  });
});

describe('members', () => {
  it('go into their slot, in slot order, in place of whoever was there', () => {
    const set = setMember(content(), 0, 'striker2', 9001);
    expect(firstParty(set).members.map((each) => [each.slot, each.studentId, each.assist])).toEqual(
      [
        ['striker1', 10001, false],
        ['striker2', 9001, false],
        ['special1', 20001, true],
      ],
    );
    const replaced = setMember(set, 0, 'striker2', 10002);
    expect(firstParty(replaced).members[1]).toEqual({
      slot: 'striker2',
      studentId: 10002,
      assist: false,
    });
  });

  it('take the assist mark through setAssist', () => {
    const set = setAssist(content(), 0, 'striker3', 9001);
    expect(firstParty(set).members.find((each) => each.slot === 'striker3')).toEqual({
      slot: 'striker3',
      studentId: 9001,
      assist: true,
    });
  });

  it('take their start skills with them when they leave', () => {
    // 10001 and 20001 start; 10001 leaves.
    const cleared = clearMember(content(), 0, 'striker1');
    expect(firstParty(cleared).members.map((each) => each.studentId)).toEqual([20001]);
    expect(firstParty(cleared).startSkills).toEqual([20001]);
    // A student put in place of a starting one: the start skill goes too.
    expect(firstParty(setMember(content(), 0, 'special1', 20002)).startSkills).toEqual([10001]);
    // Their blocks stay: the server decides on save.
    expect(card(cleared, 's1')).toEqual(card(content(), 's1'));
  });

  it('come back to their slot with their spec and the start order they left', () => {
    const before = content();
    const [gone] = firstParty(before).members;
    const cleared = clearMember(before, 0, 'striker1');
    const back = restoreMember(cleared, 0, gone, firstParty(before).startSkills);
    expect(firstParty(back).members).toEqual(firstParty(before).members);
    expect(firstParty(back).startSkills).toEqual([10001, 20001]);
    // A slot filled meanwhile is not taken.
    const taken = setMember(cleared, 0, 'striker1', 9001);
    expect(restoreMember(taken, 0, gone, [10001, 20001])).toBe(taken);
  });

  it('come back with only their own start skill, other changes to the order kept', () => {
    const before = content();
    const [gone] = firstParty(before).members;
    const cleared = clearMember(before, 0, 'striker1');
    // Meanwhile 9001 joins and starts first: 10001 goes back before 20001, after 9001.
    const joined = setStartSkills(setMember(cleared, 0, 'striker2', 9001), 0, [9001, 20001]);
    expect(firstParty(restoreMember(joined, 0, gone, [10001, 20001])).startSkills).toEqual([
      9001, 10001, 20001,
    ]);
    // The ones after it all gone: it goes at the end.
    const alone = setStartSkills(joined, 0, [9001]);
    expect(firstParty(restoreMember(alone, 0, gone, [10001, 20001])).startSkills).toEqual([
      9001, 10001,
    ]);
    // It was no start skill: the order stays as it is now.
    expect(firstParty(restoreMember(joined, 0, gone, [20001])).startSkills).toEqual([9001, 20001]);
  });

  it('turn into their other form in place, the spec, the assist and the start skill kept', () => {
    const before = content();
    const switched = switchForm(before, 0, 'striker1', 10002);
    const [member] = firstParty(switched).members;
    expect(member).toEqual({ ...firstParty(before).members[0], studentId: 10002 });
    expect(firstParty(switched).startSkills).toEqual([10002, 20001]);
    expect(switchForm(before, 0, 'striker4', 10002)).toBe(before);
    expect(switchForm(before, 0, 'striker1', 10001)).toBe(before);
  });

  it('move in the start order, and stay at a place out of it', () => {
    const three = setStartSkills(content(), 0, [10001, 20001, 9001]);
    expect(firstParty(moveStartSkill(three, 0, 0, 2)).startSkills).toEqual([20001, 9001, 10001]);
    expect(firstParty(moveStartSkill(three, 0, 2, 0)).startSkills).toEqual([9001, 10001, 20001]);
    expect(moveStartSkill(three, 0, 0, 3)).toBe(three);
    expect(moveStartSkill(three, 0, 1, 1)).toBe(three);
  });

  it('start in the order of the five slots, no more than five', () => {
    expect(firstParty(setStartSkills(content(), 0, [20001])).startSkills).toEqual([20001]);
    expect(firstParty(setStartSkills(content(), 0, [1, 2, 3, 4, 5, 6])).startSkills).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it('give the party a start health or none', () => {
    const none = setStartHp(content(), 0, null);
    expect('startHp' in firstParty(none)).toBe(false);
    expect(firstParty(setStartHp(none, 0, { bars: 12.5, man: 1000 })).startHp).toEqual({
      bars: 12.5,
      man: 1000,
    });
  });

  it('give the party a clear time, and emptying one it does not have changes nothing', () => {
    const timed = setClearTime(content(), 0, '0:52.300');
    expect(firstParty(timed).clearTime).toBe('0:52.300');
    expect('clearTime' in firstParty(setClearTime(timed, 0, null))).toBe(false);
    // No new content, so no undo step that undoes nothing (a space typed in the empty field).
    const none = content();
    expect(setClearTime(none, 0, null)).toBe(none);
  });
});

describe('steps', () => {
  it('go right after the chosen step, or at the end', () => {
    expect(stepIds(addCard(content(), 0, 's1', 'new'))).toEqual(['s1', 'new', 's2', 's3', 's4']);
    expect(stepIds(addCard(content(), 0, null, 'new'))).toEqual(['s1', 's2', 's3', 's4', 'new']);
    expect(stepIds(addDivider(content(), 0, 's4', '3페이즈', 'new'))).toEqual([
      's1',
      's2',
      's3',
      's4',
      'new',
    ]);
    // A step that is not there any more: at the end.
    expect(stepIds(addCard(content(), 0, 'gone', 'new')).at(-1)).toBe('new');
  });

  it('start as an empty card with no timing, or a divider', () => {
    expect(card(addCard(content(), 0, null, 'new'), 'new')).toEqual({
      kind: 'card',
      id: 'new',
      timing: { type: 'none' },
      blocks: [],
    });
    const divided = addDivider(content(), 0, null, '', 'new');
    expect(firstParty(divided).steps.at(-1)).toEqual({ kind: 'divider', id: 'new', label: '' });
    expect(firstParty(setDividerLabel(divided, 0, 'new', '끝')).steps.at(-1)).toEqual({
      kind: 'divider',
      id: 'new',
      label: '끝',
    });
  });

  it('stop at the limit of a party', () => {
    let full = content({
      document: { schemaVersion: 2, parties: [{ members: [], startSkills: [], steps: [] }] },
    });
    for (let at = 0; at < TACTIC_LIMITS.STEPS_PER_PARTY; at += 1) full = addCard(full, 0, null);
    expect(addCard(full, 0, null)).toBe(full);
  });

  it('take their blocks with them when removed', () => {
    expect(stepIds(removeStep(content(), 0, 's2'))).toEqual(['s1', 's3', 's4']);
  });

  it('take every timing kind, and a memo or none', () => {
    for (const timing of [
      { type: 'cost', value: 6.5 },
      { type: 'timeRemaining', value: '01:29.000' },
      { type: 'auto' },
      { type: 'immediate' },
      { type: 'none' },
    ] as const) {
      expect(card(setTiming(content(), 0, 's1', timing), 's1').timing).toEqual(timing);
    }
    expect(card(setMemo(content(), 0, 's2', '메모'), 's2').memo).toBe('메모');
    expect('memo' in card(setMemo(content(), 0, 's1', ''), 's1')).toBe(false);
  });
});

describe('blocks', () => {
  it("go at the end of the chosen card from the palette's chips", () => {
    let edited = addBlock(content(), 0, 's2', { type: 'ex', studentId: 20001 }, 'x1');
    edited = addBlock(edited, 0, 's2', { type: 'basic', studentId: 10001 }, 'x2');
    edited = addBlock(edited, 0, 's2', { type: 'gimmick', gimmickId: 7 }, 'x3');
    edited = addBlock(edited, 0, 's2', { type: 'custom', label: '직접 입력' }, 'x4');
    expect(card(edited, 's2').blocks.slice(2)).toEqual([
      { type: 'ex', id: 'x1', studentId: 20001 },
      { type: 'basic', id: 'x2', studentId: 10001 },
      { type: 'gimmick', id: 'x3', gimmickId: 7 },
      { type: 'custom', id: 'x4', label: '직접 입력' },
    ]);
    // Each card a fresh id when none is given.
    const fresh = addBlock(content(), 0, 's2', { type: 'custom', label: 'a' });
    expect(blockIds(fresh, 's2')[2]).toMatch(/^[a-z0-9-]{36}$/);
  });

  it('stop at the limit of a card', () => {
    let full = content();
    while (card(full, 's1').blocks.length < TACTIC_LIMITS.BLOCKS_PER_CARD) {
      full = addBlock(full, 0, 's1', { type: 'custom', label: 'x' });
    }
    expect(addBlock(full, 0, 's1', { type: 'custom', label: 'x' })).toBe(full);
  });

  it('change their student, target and text, and keep a stored variant', () => {
    // No tool writes a variant any more (direction.md 4.2); one already stored stays (spec 6.3).
    const stored = structuredClone(content());
    const first = card(stored, 's1').blocks[0];
    if (first.type !== 'ex') throw new Error('b1 is not an EX');
    first.variant = '카드 변형';
    let edited = setBlockStudent(stored, 0, 's1', 'b1', 10001);
    edited = setTarget(edited, 0, 's1', 'b1', { kind: 'boss' });
    edited = setCustomLabel(edited, 0, 's4', 'b5', '바뀐 글');
    expect(card(edited, 's1').blocks[0]).toEqual({
      type: 'ex',
      id: 'b1',
      studentId: 10001,
      target: { kind: 'boss' },
      variant: '카드 변형',
    });
    expect(card(edited, 's4').blocks[0]).toEqual({ type: 'custom', id: 'b5', label: '바뀐 글' });

    const cleared = setTarget(edited, 0, 's1', 'b1', null);
    expect(card(cleared, 's1').blocks[0]).toEqual({
      type: 'ex',
      id: 'b1',
      studentId: 10001,
      variant: '카드 변형',
    });
    // A gimmick block takes a student (퇴각, spec 6.3); a written-in block has no target.
    const retreat = setTarget(content(), 0, 's2', 'b3', { kind: 'student', studentId: 10001 });
    expect(card(retreat, 's2').blocks[0]).toMatchObject({
      type: 'gimmick',
      target: { kind: 'student', studentId: 10001 },
    });
    expect(card(setTarget(retreat, 0, 's2', 'b3', null), 's2').blocks[0]).not.toHaveProperty(
      'target',
    );
    expect(setTarget(content(), 0, 's4', 'b5', { kind: 'boss' })).toEqual(content());
  });

  // Spec 6.3 "사본 블록": a copy goes in, takes a target and goes out as a skill block does.
  it('take a copy like the other skill blocks', () => {
    let edited = addBlock(content(), 0, 's2', { type: 'copy', studentId: 10001 }, 'c1');
    expect(card(edited, 's2').blocks.at(-1)).toEqual({ type: 'copy', id: 'c1', studentId: 10001 });
    edited = setTarget(edited, 0, 's2', 'c1', { kind: 'student', studentId: 20001 });
    edited = setBlockStudent(edited, 0, 's2', 'c1', 20001);
    expect(card(edited, 's2').blocks.at(-1)).toEqual({
      type: 'copy',
      id: 'c1',
      studentId: 20001,
      target: { kind: 'student', studentId: 20001 },
    });
    edited = setTarget(edited, 0, 's2', 'c1', null);
    expect(card(edited, 's2').blocks.at(-1)).toEqual({ type: 'copy', id: 'c1', studentId: 20001 });
    expect(blockIds(removeBlock(edited, 0, 's2', 'c1'), 's2')).toEqual(blockIds(content(), 's2'));
  });

  // Spec 6.5 2: a step tag is its student's, so another student's block has none.
  it('drop an EX step tag when the student changes, and keep it when not', () => {
    let edited = addBlock(content(), 0, 's2', { type: 'ex', studentId: 10001, exTagId: 701 }, 't1');
    edited = setBlockStudent(edited, 0, 's2', 't1', 10001);
    expect(card(edited, 's2').blocks.at(-1)).toEqual({
      type: 'ex',
      id: 't1',
      studentId: 10001,
      exTagId: 701,
    });
    edited = setBlockStudent(edited, 0, 's2', 't1', 20001);
    expect(card(edited, 's2').blocks.at(-1)).toEqual({ type: 'ex', id: 't1', studentId: 20001 });
  });

  // Spec 6.3 "Second target of an EX block" (from 2026-12-28).
  describe('with a second target', () => {
    const aris = { kind: 'student', studentId: 10001 } as const;
    const shiroko = { kind: 'student', studentId: 10002 } as const;
    function two(): TacticContent {
      let edited = addBlock(
        content(),
        0,
        's2',
        { type: 'ex', studentId: 20060, exTagId: 26 },
        't1',
      );
      edited = setTarget(edited, 0, 's2', 't1', aris);
      return setSecondTarget(edited, 0, 's2', 't1', shiroko);
    }
    const base = { type: 'ex', id: 't1', studentId: 20060, exTagId: 26 };

    it('keep both, and the second beside the first', () => {
      expect(card(two(), 's2').blocks.at(-1)).toEqual({
        ...base,
        target: aris,
        secondTarget: shiroko,
      });
      const second = setSecondTarget(two(), 0, 's2', 't1', null);
      expect(card(second, 's2').blocks.at(-1)).toEqual({ ...base, target: aris });
    });

    it('move the second into the first place when the first is taken out', () => {
      const edited = setTarget(two(), 0, 's2', 't1', null);
      expect(card(edited, 's2').blocks.at(-1)).toEqual({ ...base, target: shiroko });
    });

    it('drop the second with the tag when the student changes', () => {
      const edited = setBlockStudent(two(), 0, 's2', 't1', 10003);
      expect(card(edited, 's2').blocks.at(-1)).toEqual({
        type: 'ex',
        id: 't1',
        studentId: 10003,
        target: aris,
      });
      // The same student keeps it all.
      expect(setBlockStudent(two(), 0, 's2', 't1', 20060)).toEqual(two());
    });

    it('keep both when a member leaves or switches form', () => {
      const blocks = (edited: TacticContent) => card(edited, 's2').blocks;
      expect(blocks(clearMember(two(), 0, 'striker1'))).toEqual(blocks(two()));
      expect(blocks(switchForm(two(), 0, 'striker1', 10099))).toEqual(blocks(two()));
    });

    it('never put a second beside a target that is no student, or on another block', () => {
      let boss = addBlock(content(), 0, 's2', { type: 'ex', studentId: 20060, exTagId: 26 }, 't1');
      boss = setTarget(boss, 0, 's2', 't1', { kind: 'boss' });
      expect(setSecondTarget(boss, 0, 's2', 't1', shiroko)).toEqual(boss);
      const basic = addBlock(content(), 0, 's2', { type: 'basic', studentId: 10001 }, 'k1');
      const withTarget = setTarget(basic, 0, 's2', 'k1', aris);
      expect(setSecondTarget(withTarget, 0, 's2', 'k1', shiroko)).toEqual(withTarget);
      // A first target that is no student drops the second.
      const replaced = setTarget(two(), 0, 's2', 't1', { kind: 'boss' });
      expect(card(replaced, 's2').blocks.at(-1)).toEqual({ ...base, target: { kind: 'boss' } });
    });
  });

  it('go one by one', () => {
    expect(blockIds(removeBlock(content(), 0, 's4', 'b5'), 's4')).toEqual(['b6']);
  });
});

describe('the cover', () => {
  /** A merged season of the test boss, street, total assault. */
  const season = (changes: Partial<Season> = {}): Season => ({
    id: 70,
    bossKey: 'e2e-boss',
    content: 'total_assault',
    terrain: 'street',
    jp: { display: '83', startsAt: '2026-05-01T00:00:00Z', endsAt: '2026-05-08T00:00:00Z' },
    global: { display: '80', startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-11-08T00:00:00Z' },
    armorTypes: [{ armorType: 'special', openDifficulty: 'torment' }],
    ...changes,
  });
  const tagged = content({ seasonId: 70 });

  it('changes a field', () => {
    expect(setCover(content(), 'title', '새 제목').title).toBe('새 제목');
    expect(setCover(content({ score: '4006+' }), 'score', null).score).toBeNull();
  });

  it('keeps a season that still fits', () => {
    const fit = setBossConditions(
      tagged,
      {
        bossKey: 'e2e-boss',
        content: 'total_assault',
        terrain: 'street',
        armorType: 'special',
        difficulty: 'torment',
      },
      [season()],
    );
    expect(fit).toEqual({ content: { ...tagged, difficulty: 'torment' }, seasonCleared: false });
  });

  it('takes the season off and says so when the conditions no longer fit', () => {
    const terrain = setBossConditions(
      tagged,
      {
        bossKey: 'e2e-boss',
        content: 'total_assault',
        terrain: 'indoor',
        armorType: 'special',
        difficulty: 'insane',
      },
      [season()],
    );
    expect(terrain.seasonCleared).toBe(true);
    expect(terrain.content.seasonId).toBeNull();
    expect(terrain.content.terrain).toBe('indoor');
  });

  it("checks a grand assault's armor type against the season's", () => {
    const grand = content({ content: 'grand_assault', seasonId: 70 });
    const seasons = [season({ content: 'grand_assault' })];
    const conditions = {
      bossKey: 'e2e-boss',
      content: 'grand_assault',
      terrain: 'street',
      difficulty: 'insane',
    } as const;
    expect(
      setBossConditions(grand, { ...conditions, armorType: 'special' }, seasons).seasonCleared,
    ).toBe(false);
    expect(
      setBossConditions(grand, { ...conditions, armorType: 'light' }, seasons).seasonCleared,
    ).toBe(true);
  });

  it('leaves a season it does not know, and no season at all', () => {
    const indoor = {
      bossKey: 'e2e-boss',
      content: 'total_assault',
      terrain: 'indoor',
      armorType: 'special',
      difficulty: 'insane',
    } as const;
    expect(setBossConditions(tagged, indoor, []).seasonCleared).toBe(false);
    expect(setBossConditions(content(), indoor, [season()]).seasonCleared).toBe(false);
  });
});

// Plan step 9, section 6, test 6.
describe('a member’s spec', () => {
  /** 20001 in special1 has no spec in the example; 10001 in striker1 has one. */
  const special = (edited: TacticContent) => firstParty(edited).members[1];
  const set = (edited: TacticContent, path: Parameters<typeof setSpec>[3], value: number | null) =>
    setSpec(edited, 0, 'special1', path, value);

  it('takes a value at its path and makes the groups on the way', () => {
    let edited = set(content(), 'star', 3);
    edited = set(edited, 'skills.sub', 7);
    edited = set(edited, 'potential.maxHp', 0);
    edited = set(edited, 'equipmentTiers.0', 9);
    edited = set(edited, 'equipmentTiers.1', 8);
    expect(special(edited).spec).toEqual({
      star: 3,
      skills: { sub: 7 },
      potential: { maxHp: 0 },
      equipmentTiers: [9, 8],
    });
    expect(firstParty(edited).members[0]).toEqual(firstParty(content()).members[0]);
  });

  it('leaves an emptied item out, with the group and the spec it leaves empty', () => {
    let edited = set(set(set(content(), 'star', 3), 'skills.ex', 2), 'potential.attack', 1);
    edited = set(edited, 'skills.ex', null);
    edited = set(edited, 'potential.attack', null);
    expect(special(edited).spec).toEqual({ star: 3 });
    expect(Object.keys(special(edited).spec ?? {})).toEqual(['star']);
    edited = set(edited, 'star', null);
    expect('spec' in special(edited)).toBe(false);
    // Back to nothing written, the content is the saved one again.
    expect(sameContent(edited, content())).toBe(true);
  });

  it('writes the equipment from the front and empties what is behind an emptied slot', () => {
    // No gap in the list: the second slot cannot be written before the first.
    expect(set(content(), 'equipmentTiers.1', 5)).toEqual(content());
    let edited = content();
    for (const at of [0, 1, 2] as const) edited = set(edited, `equipmentTiers.${at}`, at + 7);
    expect(special(edited).spec?.equipmentTiers).toEqual([7, 8, 9]);
    expect(special(set(edited, 'equipmentTiers.1', null)).spec?.equipmentTiers).toEqual([7]);
    expect('spec' in special(set(edited, 'equipmentTiers.0', null))).toBe(false);
  });

  it('gives the same content when nothing changes or no one is in the slot', () => {
    const before = content();
    expect(setSpec(before, 0, 'striker1', 'star', 5)).toBe(before);
    expect(setSpec(before, 0, 'striker1', 'bondRank', null)).toBe(before);
    expect(setSpec(before, 0, 'striker2', 'star', 5)).toBe(before);
    expect(setMemberSpec(before, 0, 'special1', null)).toBe(before);
  });

  it('goes whole with setMemberSpec, and with the student', () => {
    expect('spec' in firstParty(setMemberSpec(content(), 0, 'striker1', null)).members[0]).toBe(
      false,
    );
    expect('spec' in firstParty(setMember(content(), 0, 'striker1', 9001)).members[0]).toBe(false);
  });
});

describe('a whole spec', () => {
  const special = (edited: TacticContent) => firstParty(edited).members[1];

  it('puts several values in their order, the equipment from the front', () => {
    const next = setSpecValues(content(), 0, 'special1', [
      ['equipmentTiers.0', 9],
      ['equipmentTiers.1', 8],
      ['level', 90],
    ]);
    expect(special(next).spec).toEqual({ equipmentTiers: [9, 8], level: 90 });
  });

  it('replaces the spec, drops an empty one, and gives the same content for the same', () => {
    const before = content();
    const spec = firstParty(before).members[0].spec;
    expect(setMemberSpec(before, 0, 'striker1', structuredClone(spec))).toBe(before);
    expect(special(setMemberSpec(before, 0, 'special1', { level: 1 })).spec).toEqual({ level: 1 });
    expect('spec' in firstParty(setMemberSpec(before, 0, 'striker1', {})).members[0]).toBe(false);
    expect('spec' in firstParty(setMemberSpec(before, 0, 'striker1', null)).members[0]).toBe(false);
  });
});

describe('restoreMembers', () => {
  it('finds the party wherever it is now, and changes nothing once its members changed', () => {
    const before = addParty(content());
    const old = firstParty(before).members;
    const filled = setSpec(before, 0, 'striker1', 'level', 50);
    const from = firstParty(filled).members;
    const back = restoreMembers(moveParty(filled, 0, 1), from, old);
    expect(back.document.parties[1].members).toEqual(old);
    expect(back.document.parties[0].members).toEqual([]);
    const later = setSpec(filled, 0, 'striker1', 'level', 51);
    expect(restoreMembers(later, from, old)).toBe(later);
  });
});

// direction.md 27, spec 6.3 `perfect`.
describe('퍼펙트 적용', () => {
  const special = (edited: TacticContent) => firstParty(edited).members[1];

  it('only marks the member: the stored values stay under it, and off shows them again', () => {
    const before = content();
    const on = setPerfect(before, 0, 'special1', true);
    expect(special(on).perfect).toBe(true);
    expect(special(on).spec).toEqual(special(before).spec);
    expect(setPerfect(on, 0, 'special1', true)).toBe(on);

    const off = setPerfect(on, 0, 'special1', false);
    expect('perfect' in special(off)).toBe(false);
    expect(special(off)).toEqual(special(before));
    // Off on a member that is not on changes nothing; the same content comes back.
    expect(setPerfect(before, 0, 'special1', false)).toBe(before);
    expect(setPerfect(before, 0, 'striker2', true)).toBe(before);
  });

  it('keeps the mark through a form switch and loses it with the student', () => {
    const on = setPerfect(content(), 0, 'special1', true);
    expect(special(switchForm(on, 0, 'special1', 20002)).perfect).toBe(true);
    expect('perfect' in special(setMember(on, 0, 'special1', 20003))).toBe(false);
  });
});

describe('sameContent', () => {
  it('is the same tree, whatever the key order or an empty optional field', () => {
    expect(sameContent(content(), content())).toBe(true);
    const reordered = { ...content(), title: '시험 택틱' };
    expect(sameContent(reordered, content())).toBe(true);
    // The server writes an empty optional field as null; the actions drop it.
    const dropped = renameParty(content(), 0, '');
    const asNull = renameParty(content(), 0, '');
    (asNull.document.parties[0] as Party).name = null;
    expect(sameContent(dropped, asNull)).toBe(true);
  });

  it('sees any change, in order too', () => {
    expect(sameContent(setCover(content(), 'title', 'x'), content())).toBe(false);
    expect(sameContent(moveStep(content(), 0, 0, 1), content())).toBe(false);
    expect(
      sameContent(setTiming(content(), 0, 's1', { type: 'cost', value: 6.6 }), content()),
    ).toBe(false);
    expect(sameContent([1, 2], [1, 2, 3])).toBe(false);
    expect(sameContent(0, null)).toBe(false);
    expect(sameContent('', null)).toBe(false);
  });
});

describe('handParties', () => {
  const empty = content({ document: { ...structuredClone(EXAMPLE), parties: [] } });
  const handed = [
    [
      { slot: 'special1' as const, studentId: 20, assist: false },
      { slot: 'striker1' as const, studentId: 1, assist: true },
    ],
    [],
    [{ slot: 'striker1' as const, studentId: 2, assist: false }],
  ];

  it('puts a composition of 보스 통계 into a tactic with no member, in slot order and default names', () => {
    const parties = handParties(empty, handed).document.parties;
    expect(parties.map((party) => party.members.map((member) => member.slot))).toEqual([
      ['striker1', 'special1'],
      ['striker1'],
    ]);
    expect(
      parties.every((party) => party.steps.length === 0 && party.startSkills.length === 0),
    ).toBe(true);
  });

  it('never overwrites a tactic that already has members', () => {
    const filled = content();
    expect(handParties(filled, handed)).toBe(filled);
  });

  it('keeps to the party limit', () => {
    const many = Array.from({ length: TACTIC_LIMITS.PARTIES + 2 }, () => handed[0]);
    expect(handParties(empty, many).document.parties).toHaveLength(TACTIC_LIMITS.PARTIES);
  });
});
