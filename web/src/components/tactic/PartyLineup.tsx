import type { Member, Party } from '../../api';
import { splitStartSkills } from '../../tactic/editor/rules';
import { startHpText } from '../../tactic/format';
import type { TacticNames } from '../../tactic/names';
import { hasSpec, specSummary } from '../../tactic/spec';
import { RoleName } from '../GameIcons';
import { StudentChip } from '../StudentChip';
import { StudentName } from '../StudentName';
import { SpecDetails } from './SpecDetails';

const STRIKERS = ['striker1', 'striker2', 'striker3', 'striker4'] as const;
const SPECIALS = ['special1', 'special2'] as const;

/**
 * The start order in the two parts the editor has (plan step 8, section 3.5; direction.md 5.8):
 * the first three in hand at the start, the rest after. A part with no one is left out.
 */
function startParts(startSkills: readonly number[]): { label: string; ids: number[] }[] {
  const { inHand, next } = splitStartSkills(startSkills);
  return [
    { label: '시작할 때 손에', ids: inHand },
    { label: '다음 순서', ids: next },
  ].filter((part) => part.ids.length > 0);
}

function inSlots(members: readonly Member[], slots: readonly Member['slot'][]): Member[] {
  return slots.flatMap((slot) => members.filter((member) => member.slot === slot));
}

/**
 * A party's members as read-only chips, strikers and specials on their own lines, then the start
 * skills in their two parts and the start health (direction.md 5.5, 5.7, 5.8). A borrowed student
 * has the label "조력" at the chip's end. A member's star and unique weapon go under the chip, and
 * all the specs into a folded table at the end (5.7). [index] numbers the lines' ids, one party a
 * panel.
 */
export function PartyLineup({
  party,
  index,
  names,
}: {
  party: Party;
  index: number;
  names: TacticNames;
}) {
  const lines = [
    {
      role: 'striker' as const,
      id: `party-${index + 1}-strikers`,
      members: inSlots(party.members, STRIKERS),
    },
    {
      role: 'special' as const,
      id: `party-${index + 1}-specials`,
      members: inSlots(party.members, SPECIALS),
    },
  ].filter((line) => line.members.length > 0);

  return (
    <div className="party-lineup">
      {lines.length === 0 ? (
        <p className="party-empty">구성원이 없습니다.</p>
      ) : (
        lines.map((line) => (
          <div key={line.id} className="party-line">
            <span id={line.id} className="party-line-label">
              <RoleName role={line.role} />
            </span>
            {/* WebKit drops the list role of a list styled `list-style: none` unless it is given. */}
            {/* biome-ignore lint/a11y/noRedundantRoles: needed for WebKit, see above */}
            <ul className="student-list" role="list" aria-labelledby={line.id}>
              {line.members.map((member) => {
                const student = names.student(member.studentId);
                const summary = specSummary(member.spec);
                return (
                  <li key={member.slot}>
                    <StudentChip
                      student={student}
                      tacticRole={student.role}
                      badge={member.assist ? { text: '조력', spoken: '조력자' } : undefined}
                    />
                    {summary && (
                      <>
                        <span className="visually-hidden">, {summary.spoken}</span>
                        <span className="chip-spec" aria-hidden="true">
                          {summary.shown}
                        </span>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
      {party.startSkills.length > 0 && (
        <p className="start-skills">
          시작 스킬{' '}
          {startParts(party.startSkills).map((part, p) => (
            <span key={part.label} className="start-skills-part">
              {p > 0 && ' · '}
              {part.label}{' '}
              {part.ids.map((id, at) => {
                const student = names.student(id);
                return (
                  // A document saved before step 8 may start with one student twice.
                  // biome-ignore lint/suspicious/noArrayIndexKey: the order is the key
                  <span key={at}>
                    {at > 0 && ', '}
                    {/* The form number drawn alone and said as "폼 N" (direction.md 5.8). */}
                    <span className="start-skill-name">
                      <StudentName
                        name={student.name}
                        role={student.role}
                        formNo={student.formNo}
                      />
                    </span>
                  </span>
                );
              })}
            </span>
          ))}
        </p>
      )}
      {party.startHp && <p className="start-hp">시작 체력 {startHpText(party.startHp)}</p>}
      {party.members.some((member) => hasSpec(member.spec)) && (
        <SpecDetails members={inSlots(party.members, [...STRIKERS, ...SPECIALS])} names={names} />
      )}
    </div>
  );
}
