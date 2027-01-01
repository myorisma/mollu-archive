import type { Party, TacticContent, TacticError } from '../../api';
import { partyName } from '../format';
import { TACTIC_LIMITS } from '../limits';
import { readSpec } from '../spec';
import { type EditorField, pathToField, reasonText } from './reasons';
import { compositionBreaks, SAVE_DOCUMENT_ROOT, type SameStudent } from './rules';
import { specBreaks, specProblem, uniqueItemBreaks } from './specRules';

// The errors the editor shows at its fields (plan step 8, sections 3.5 and 4.5): the composition
// rules broken now, checked at every edit, and the fields the server refused at the last save.
// Both go through the same pathToField and reasonText, so they read alike, at the same place.

export type FieldError = {
  /** The field it is shown at, or null for one the editor has no field for (the panel only). */
  field: EditorField | null;
  reason: string;
  text: string;
  /** A live rule (gone once the rule holds again) or the server's refusal of the last save. */
  source: 'rule' | 'server';
};

/** The cost's own numberOutOfRange sentence: the shared one cannot name the cap (QA of PR 132). */
export const COST_RANGE_TEXT = `코스트는 0 이상 ${TACTIC_LIMITS.MAX_COST} 이하, 소수점 아래 세 자리까지입니다.`;

/**
 * The composition rules [content] breaks now, then the spec values outside their ranges and the
 * unique items of students with none. [hasUniqueItem] says whether a student has one; a student
 * the editor does not know is taken to have one. [same] counts the two forms of a student as one
 * ([sameStudentOf]). A cost over the cap is one of the ranges, as the spec values are.
 */
export function ruleErrors(
  content: TacticContent,
  hasUniqueItem: (studentId: number) => boolean = () => true,
  same?: SameStudent,
): FieldError[] {
  const at = (path: string) => pathToField(`${SAVE_DOCUMENT_ROOT}${path}`, content);
  return [
    ...compositionBreaks(content.document, same).map(
      (broken): FieldError => ({
        field: at(broken.path),
        reason: broken.reason,
        text: reasonText(broken.reason),
        source: 'rule',
      }),
    ),
    ...specBreaks(content.document).map(
      (broken): FieldError => ({
        field: at(broken.path),
        reason: 'numberOutOfRange',
        text: broken.text,
        source: 'rule',
      }),
    ),
    ...content.document.parties.flatMap((party, p) =>
      party.steps.flatMap((step, s): FieldError[] =>
        step.kind === 'card' &&
        step.timing.type === 'cost' &&
        step.timing.value > TACTIC_LIMITS.MAX_COST
          ? [
              {
                field: at(`/parties/${p}/steps/${s}/timing/value`),
                reason: 'numberOutOfRange',
                text: COST_RANGE_TEXT,
                source: 'rule',
              },
            ]
          : [],
      ),
    ),
    ...uniqueItemBreaks(content.document, hasUniqueItem).map(
      (path): FieldError => ({
        field: at(path),
        reason: 'noUniqueItem',
        text: reasonText('noUniqueItem'),
        source: 'rule',
      }),
    ),
    // 시작 체력 is required, both 줄 and 만, for a party with a student (Q17); the server refuses it too.
    ...content.document.parties.flatMap((party, p): FieldError[] =>
      party.members.length > 0 && !hasStartHp(party)
        ? [
            {
              field: at(`/parties/${p}/startHp`),
              reason: 'startHpRequired',
              text: reasonText('startHpRequired'),
              source: 'rule',
            },
          ]
        : [],
    ),
  ];
}

/** The server's refusal of the content [sent], at the fields it points at. */
export function serverErrors(errors: readonly TacticError[], sent: TacticContent): FieldError[] {
  return errors.map((error) => {
    const field = pathToField(error.path, sent);
    return {
      field,
      reason: error.reason,
      text: specText(field, error.reason, sent) ?? reasonText(error.reason),
      source: 'server',
    };
  });
}

/** Both 시작 체력 values are there (Q17). */
const hasStartHp = (party: Party) => party.startHp?.bars != null && party.startHp?.man != null;

type MemberField = Extract<EditorField, { area: 'member' }>;

function memberOf(content: TacticContent, field: MemberField) {
  return content.document.parties[field.party]?.members.find((each) => each.slot === field.slot);
}

/**
 * A spec value's own range sentence, or the cost's, as the live rule says it, for the server's
 * number refusal.
 */
function specText(field: EditorField | null, reason: string, sent: TacticContent): string | null {
  if (reason !== 'numberOutOfRange') return null;
  if (field?.area === 'step' && field.field === 'timing') return COST_RANGE_TEXT;
  if (field?.area !== 'member' || !field.spec) return null;
  const value = readSpec(memberOf(sent, field)?.spec, field.spec);
  return value === undefined ? null : specProblem(field.spec, value);
}

/**
 * Whether the server's refusal [error] of [sent] still says something about [now]. A refused spec
 * value is dropped as soon as the value or the student there is another one: its cell in the growth
 * table then shows that it is put right. So is a missing 시작 체력 once the party has both values or
 * no student, and a refused cost once the card's timing is another one. Other errors stay until the
 * next save.
 */
export function stillRefused(error: FieldError, sent: TacticContent, now: TacticContent): boolean {
  const { field } = error;
  if (error.reason === 'numberOutOfRange' && field?.area === 'step' && field.field === 'timing') {
    const timing = (content: TacticContent) => {
      const step = content.document.parties[field.party]?.steps.find(
        (each) => each.id === field.stepId,
      );
      return step?.kind === 'card' ? JSON.stringify(step.timing) : null;
    };
    return timing(sent) === timing(now);
  }
  if (field?.area === 'party' && field.field === 'clearTime') {
    // The same text at that place is refused the same way, whichever party holds it now.
    const time = (content: TacticContent) => content.document.parties[field.party]?.clearTime;
    return time(sent) === time(now);
  }
  if (error.reason === 'startHpRequired' && field?.area === 'party') {
    const party = now.document.parties[field.party];
    return party !== undefined && party.members.length > 0 && !hasStartHp(party);
  }
  if (field?.area !== 'member' || !field.spec) return true;
  const before = memberOf(sent, field);
  const after = memberOf(now, field);
  return (
    before?.studentId === after?.studentId &&
    readSpec(before?.spec, field.spec) === readSpec(after?.spec, field.spec)
  );
}

/**
 * "고칠 곳": the [live] rules, and of the server's [refused] errors, the spec values no live rule
 * says (their cells are in the growth table, direction.md 5.8 "성장 표") and the party clear times,
 * which no live rule checks (38.5).
 */
export function problemsOf(live: FieldError[], refused: FieldError[]): FieldError[] {
  const value = ({ field }: FieldError) =>
    field?.area === 'member' && field.spec ? `${field.party} ${field.slot} ${field.spec}` : null;
  const said = new Set(live.map(value));
  return [
    ...live,
    ...refused.filter(
      (each) =>
        (value(each) !== null && !said.has(value(each))) ||
        (each.field?.area === 'party' && each.field.field === 'clearTime'),
    ),
  ];
}

const COVER_NAMES: Record<Extract<EditorField, { area: 'cover' }>['field'], string> = {
  title: '제목',
  description: '설명',
  videoUrl: '참고 영상',
  score: '점수',
  seasonId: '시즌',
};

/** Where an error is, in words, for the error panel's list: "파티1 · 구성원". */
export function fieldPlace(field: EditorField | null, content: TacticContent): string {
  if (field === null) return '택틱';
  const party = (index: number) => {
    const found = content.document.parties[index];
    return partyName(found ?? {}, index);
  };
  switch (field.area) {
    case 'cover':
      return field.field === 'title' ? '제목' : `택틱 정보 · ${COVER_NAMES[field.field]}`;
    case 'boss':
      return '보스 조건';
    case 'document':
    case 'parties':
      return '택틱';
    case 'party':
      if (field.field === 'startHp') return `${party(field.party)} · 시작 체력`;
      if (field.field === 'clearTime') return `${party(field.party)} · 클리어 타임`;
      return party(field.party);
    case 'member':
      return `${party(field.party)} · 학생${field.field === 'spec' ? ' 스펙' : ''}`;
    case 'startSkills':
      return `${party(field.party)} · 시작 스킬`;
    case 'step':
    case 'block':
      return `${party(field.party)} · 카드`;
  }
}

/** The party an error is in, so the editor can show that party's tab first. */
export function fieldParty(field: EditorField | null): number | null {
  if (field === null) return null;
  return 'party' in field ? field.party : null;
}
