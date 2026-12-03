import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Member, Party, TacticDocument } from '../../api';
import {
  assistBlocked,
  assistPickReason,
  compositionBreaks,
  ownPickedAt,
  ownPickParty,
  ownPickReason,
  type RuleBreak,
  SAVE_DOCUMENT_ROOT,
  sameStudentOf,
  splitStartSkills,
  startSkillChoices,
  tacticAssist,
} from './rules';

// Plan step 8, section 7, test 8: the screen's rules give the server's answers. The cases are the
// server's file (TacticValidatorTest reads it too), so a rule changed on one side alone fails here
// or there.

type RuleCase = { name: string; document: TacticDocument; errors: RuleBreak[] };
type RuleFile = {
  links: { studentId: number; linkedStudentId: number }[];
  cases: RuleCase[];
};

function readFile(): RuleFile {
  // A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
  const file = join(
    import.meta.dirname,
    '../../../../server/src/test/resources/tactic/composition-rules.json',
  );
  return JSON.parse(readFileSync(file, 'utf8')) as RuleFile;
}

const FILE = readFile();
const CASES = FILE.cases;
/** The file's links, as `GET /students` gives them: the server's students say the same. */
const SAME = sameStudentOf(
  FILE.links.map((link) => ({ id: link.studentId, linkedStudentId: link.linkedStudentId })),
);

/** In any order, as the file says. */
const sorted = (breaks: readonly RuleBreak[]) =>
  [...breaks].sort((a, b) => `${a.path} ${a.reason}`.localeCompare(`${b.path} ${b.reason}`));

const member = (slot: Member['slot'], studentId: number, assist = false): Member => ({
  slot,
  studentId,
  assist,
});
const party = (members: Member[], startSkills: number[] = []): Party => ({
  members,
  startSkills,
  steps: [],
});
const doc = (...parties: Party[]): TacticDocument => ({ schemaVersion: 2, parties });

describe('compositionBreaks', () => {
  it('has the cases of the server file', () => {
    // A file that lost its cases would pass every test below.
    expect(CASES.length).toBeGreaterThanOrEqual(13);
    expect(new Set(CASES.flatMap((each) => each.errors.map((error) => error.reason)))).toEqual(
      new Set([
        'multipleAssists',
        'studentTwiceInParty',
        'studentInTwoParties',
        'tooManyStartSkills',
        'duplicateStartSkill',
      ]),
    );
  });

  it('has pair cases and their links', () => {
    expect(FILE.links.length).toBeGreaterThan(0);
    const paired = new Set(FILE.links.flatMap((link) => [link.studentId, link.linkedStudentId]));
    const pairCases = CASES.filter((each) =>
      each.document.parties.some((p) => p.members.some((m) => paired.has(m.studentId))),
    );
    expect(pairCases.length).toBeGreaterThanOrEqual(4);
  });

  it.each(CASES.map((each) => [each.name, each] as const))('%s', (_, ruleCase) => {
    expect(sorted(compositionBreaks(ruleCase.document, SAME))).toEqual(sorted(ruleCase.errors));
  });

  it('pairs the forms by a link on either side', () => {
    const one = sameStudentOf([{ id: 7, linkedStudentId: 8 }, { id: 8 }]);
    const other = sameStudentOf([{ id: 7 }, { id: 8, linkedStudentId: 7 }]);
    for (const same of [one, other]) {
      expect([same(7), same(8), same(9)]).toEqual([7, 7, 9]);
      expect(
        compositionBreaks(doc(party([member('striker1', 8), member('striker2', 7)])), same),
      ).toEqual([{ reason: 'studentTwiceInParty', path: '/parties/0/members/1/studentId' }]);
    }
    // Without the links the two are two students.
    expect(compositionBreaks(doc(party([member('striker1', 8), member('striker2', 7)])))).toEqual(
      [],
    );
  });

  it('points from the document, which the save body has under /tactic/document', () => {
    expect(SAVE_DOCUMENT_ROOT).toBe('/tactic/document');
    const [first] = compositionBreaks(
      doc(party([member('striker1', 1, true), member('striker2', 2, true)])),
    );
    expect(first.path).toBe('/parties/0/members/1/assist');
  });

  it('finds a start skill of no member, as the server does before the rules', () => {
    expect(compositionBreaks(doc(party([member('striker1', 1)], [1, 2])))).toEqual([
      { reason: 'startSkillNotMember', path: '/parties/0/startSkills/1' },
    ]);
  });

  it('gives nothing for an empty tactic', () => {
    expect(compositionBreaks(doc())).toEqual([]);
    expect(compositionBreaks(doc(party([])))).toEqual([]);
  });
});

describe('the pickers', () => {
  // Party 0: own 1 and 2, assist 3. Party 1: own 4, assist none.
  const tactic = doc(
    party([member('striker1', 1), member('striker2', 2), member('special1', 3, true)]),
    party([member('striker1', 4)]),
  );

  it('turn off in the own-student picker a student of this party, with the reason', () => {
    // 1 and 2 are own students of party 0, 3 its assist: all are in this party.
    for (const id of [1, 2, 3]) expect(ownPickReason(tactic, 0, id)).toBe('이 파티에 있습니다.');
    expect(ownPickReason(tactic, 1, 4)).toBe('이 파티에 있습니다.');
  });

  it("turn off in the own-student picker another party's own student, naming that party", () => {
    expect(ownPickReason(tactic, 0, 4)).toBe('파티2에 있습니다.');
    expect(ownPickReason(tactic, 1, 1)).toBe('파티1에 있습니다.');
    const named = doc({ ...tactic.parties[0], name: '보스 파티' }, tactic.parties[1]);
    expect(ownPickReason(named, 1, 2)).toBe('보스 파티에 있습니다.');
  });

  it("leave another party's assist on in the own-student picker (spec 6.5)", () => {
    // 3 is party 0's assist only: party 1 may take it as its own student.
    expect(ownPickReason(tactic, 1, 3)).toBeUndefined();
    expect(ownPickReason(tactic, 0, 5)).toBeUndefined();
  });

  it('say where a student the own-student picker cannot take is', () => {
    // Party 0: its own students and assist (1, 2, 3) and party 1's own student (4).
    expect([1, 2, 3, 4, 5].map((id) => ownPickParty(tactic, 0, id))).toEqual([0, 0, 0, 1, null]);
    // Party 0's assist (3) is no own student there: party 1 may take it.
    expect([1, 2, 3, 4, 5].map((id) => ownPickParty(tactic, 1, id))).toEqual([0, 0, null, 1, null]);
  });

  it("turn off in the assist picker this party's students only, with the reason", () => {
    const off = (p: number) =>
      [1, 2, 3, 4, 5].filter((id) => assistPickReason(tactic, p, id) !== undefined);
    expect(off(1)).toEqual([4]);
    expect(off(0)).toEqual([1, 2, 3]);
    expect(off(5)).toEqual([]);
    expect(assistPickReason(tactic, 0, 1)).toBe('이 파티에 있습니다.');
    // Another party's own student may be this party's assist (spec 6.5).
    expect(assistPickReason(tactic, 1, 1)).toBeUndefined();
  });

  it('give the picks the rules allow: no pick of either picker breaks a rule', () => {
    const everyone = [1, 2, 3, 4, 5];
    for (const id of everyone.filter((each) => ownPickParty(tactic, 1, each) === null)) {
      const picked = doc(
        tactic.parties[0],
        party([...tactic.parties[1].members, member('striker2', id)]),
      );
      expect(compositionBreaks(picked), `own ${id}`).toEqual([]);
    }
    const noAssist = doc(party([member('striker1', 1)]), party([member('striker1', 4)]));
    for (const id of everyone.filter((each) => assistPickReason(noAssist, 1, each) === undefined)) {
      const picked = doc(
        noAssist.parties[0],
        party([...noAssist.parties[1].members, member('special1', id, true)]),
      );
      expect(compositionBreaks(picked), `assist ${id}`).toEqual([]);
    }
  });

  it('turn off the other form of a student as the student itself (plan 6절 21)', () => {
    // 10 and 11 are the two forms of one student. Party 0: own 10. Party 1: own 4.
    const same = sameStudentOf([{ id: 10, linkedStudentId: 11 }]);
    const forms = doc(party([member('striker1', 10)]), party([member('striker1', 4)]));
    expect(ownPickReason(forms, 0, 11, same)).toBe('같은 학생의 다른 폼이 이 파티에 있습니다.');
    expect(ownPickReason(forms, 1, 11, same)).toBe('같은 학생의 다른 폼이 파티1에 있습니다.');
    expect(ownPickReason(forms, 1, 10, same)).toBe('파티1에 있습니다.');
    expect(ownPickedAt(forms, 1, 11, same)).toEqual({ party: 0, otherForm: true });
    expect(assistPickReason(forms, 0, 11, same)).toBe('같은 학생의 다른 폼이 이 파티에 있습니다.');
    // The assist may be the other form of another party's own student.
    expect(assistPickReason(forms, 1, 11, same)).toBeUndefined();
    // Without the links the forms are two students.
    expect(ownPickReason(forms, 0, 11)).toBeUndefined();
    // A pick the panel allows breaks no rule.
    const asAssist = doc(
      forms.parties[0],
      party([member('striker1', 4), member('special1', 11, true)]),
    );
    expect(compositionBreaks(asAssist, same)).toEqual([]);
  });

  it('block a second assist anywhere in the tactic', () => {
    expect(tacticAssist(tactic)).toEqual({ party: 0, member: member('special1', 3, true) });
    expect(assistBlocked(tactic)).toEqual({ studentId: 3 });
    expect(assistBlocked(doc(party([member('striker1', 1)])))).toBeNull();
  });

  it('give each start-order slot the members not in another slot', () => {
    const team = party(
      [member('striker1', 1), member('striker2', 2), member('striker3', 3), member('special1', 4)],
      [2, 4],
    );
    expect(startSkillChoices(team, 0)).toEqual([1, 2, 3]);
    expect(startSkillChoices(team, 1)).toEqual([1, 3, 4]);
    expect(startSkillChoices(team, 2)).toEqual([1, 3]);
    expect(startSkillChoices(team, 4)).toEqual([1, 3]);
    // Five slots and no more.
    expect(startSkillChoices(team, 5)).toBeNull();
    expect(startSkillChoices(team, -1)).toBeNull();
  });

  it('split the start order into the three in hand and the rest', () => {
    expect(splitStartSkills([1, 2, 3, 4, 5])).toEqual({ inHand: [1, 2, 3], next: [4, 5] });
    expect(splitStartSkills([1, 2])).toEqual({ inHand: [1, 2], next: [] });
  });
});
