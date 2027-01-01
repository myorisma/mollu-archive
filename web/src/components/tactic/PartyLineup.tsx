import type { Member, Party } from '../../api';
import { detailHref } from '../../studentDetail';
import { startHpText } from '../../tactic/format';
import { type TacticNames, UNKNOWN_STUDENT } from '../../tactic/names';
import { SLOTS, SPECIALS, STRIKERS } from '../../tactic/slots';
import { hasSpec, shownSpec } from '../../tactic/spec';
import { RoleName } from '../GameIcons';
import { FormationCard, FormMark, SkillRowRead } from './FormationCard';
import { SpecDetails } from './SpecDetails';

function inSlots(members: readonly Member[], slots: readonly Member['slot'][]): Member[] {
  return slots.flatMap((slot) => members.filter((member) => member.slot === slot));
}

/**
 * A party's members as formation cards (plan 3.2b, 3.5; direction.md 5.7, 5.8): strikers and
 * specials in their groups under the class lettering, then the "시작 스킬 순서" row, the start
 * health, and all the specs in a folded table at the end (5.7). A borrowed student's card has the
 * "A" badge, and a student with two forms the form mark beside the name. [index] numbers the
 * lines' ids, one party a panel.
 */
export function PartyLineup({
  party,
  index,
  names,
  linkNames = false,
}: {
  party: Party;
  index: number;
  names: TacticNames;
  /** The read screen links each card name to the student (68.4); the editor's preview does not. */
  linkNames?: boolean;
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
  const hpText = party.startHp ? startHpText(party.startHp) : null;

  return (
    <div className="party-lineup">
      {lines.length === 0 ? (
        <p className="party-empty">학생이 없습니다.</p>
      ) : (
        <>
          <div className="fboard">
            {lines.map((line) => (
              <div key={line.id} className={`fgroup is-${line.role}`}>
                <p id={line.id} className="fgroup-head">
                  <RoleName role={line.role} />
                </p>
                {/* WebKit drops the list role of a list styled `list-style: none` unless it is given. */}
                {/* biome-ignore lint/a11y/noRedundantRoles: needed for WebKit, see above */}
                <ul className="fcards" role="list" aria-labelledby={line.id}>
                  {line.members.map((member) => {
                    const student = names.student(member.studentId);
                    const at = party.startSkills.indexOf(member.studentId);
                    return (
                      <li key={member.slot}>
                        <FormationCard
                          student={student}
                          spec={shownSpec(member, student.hasUniqueItem)}
                          assist={member.assist}
                          pick={at >= 0 ? at : null}
                          nameHref={
                            !linkNames || student.name === UNKNOWN_STUDENT
                              ? undefined
                              : detailHref(student.id, 'stat')
                          }
                          form={
                            student.formNo === null ? undefined : (
                              <FormMark formNo={student.formNo} />
                            )
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <SkillRowRead startSkills={party.startSkills} student={(id) => names.student(id)} />
        </>
      )}
      {hpText && <p className="start-hp">시작 체력 {hpText}</p>}
      {party.members.some((member) =>
        hasSpec(shownSpec(member, names.student(member.studentId).hasUniqueItem)),
      ) && (
        <>
          <h3 className="visually-hidden">학생 상세 스펙</h3>
          <SpecDetails members={inSlots(party.members, SLOTS)} names={names} />
        </>
      )}
    </div>
  );
}
