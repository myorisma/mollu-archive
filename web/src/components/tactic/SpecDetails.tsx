import type { Member } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { type SpecRow, shownSpec, specRow } from '../../tactic/spec';
import { NumText } from '../NumText';
import { StudentName } from '../StudentName';
import { TableScroll } from '../TableScroll';
import { Tag } from '../Tag';
import { CardStar, shownStar } from './FormationCard';

/** The columns after the student's, in order; [order] names the parts of a joined one. */
const COLUMNS: readonly { key: keyof SpecRow; head: string; order?: string }[] = [
  { key: 'level', head: 'Lv' },
  { key: 'star', head: '성급' },
  { key: 'weapon', head: '전용무기 레벨' },
  { key: 'skills', head: '스킬', order: 'EX/기본/강화/서브' },
  { key: 'equipment', head: '장비' },
  { key: 'uniqueItem', head: '애용품' },
  { key: 'bond', head: '인연' },
  { key: 'potential', head: '능력 개방', order: '체력/공격/치유' },
];

/**
 * "구성원 스펙 자세히" (direction.md 5.7): every member of a party with all their spec values, folded
 * at first. A member with 퍼펙트 적용 has the tag "퍼펙트" after the name (direction.md 27). The
 * caller draws it only for a party with something written. The table scrolls sideways where it
 * does not fit, beside the student column, so its box takes the focus for the arrow keys.
 */
export function SpecDetails({
  members,
  names,
}: {
  members: readonly Member[];
  names: TacticNames;
}) {
  return (
    <details className="spec-details">
      <summary>학생 상세 스펙</summary>
      <TableScroll className="spec-table-wrap" label="학생 상세 스펙 표" sticky="thead th" line={2}>
        <table className="spec-table">
          <thead>
            <tr>
              <th scope="col">학생</th>
              {COLUMNS.map((column) => (
                <th key={column.key} scope="col">
                  {column.head}
                  {column.order && (
                    <>
                      {' '}
                      <span className="spec-order">{column.order}</span>
                    </>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const student = names.student(member.studentId);
              const spec = shownSpec(member, student.hasUniqueItem);
              const row = specRow(spec);
              return (
                <tr key={member.slot}>
                  <th scope="row">
                    <span className="start-skill-name">
                      <StudentName
                        name={student.name}
                        role={student.role}
                        formNo={student.formNo}
                      />
                    </span>
                    {/* 퍼펙트 적용 in the editor (spec 6.3 `perfect`): the shared tag (direction.md 69). */}
                    {member.perfect && (
                      <>
                        {' '}
                        <Tag tone="good" look="soft" size="s">
                          퍼펙트
                        </Tag>
                      </>
                    )}
                  </th>
                  {COLUMNS.map((column) => {
                    const value = row[column.key];
                    // The 성급 cell draws the 편성 card's one star, with no box behind it, and says both
                    // stars (direction.md 34.1, 38.1).
                    const star = column.key === 'star' && shownStar(spec) !== null;
                    return (
                      <td key={column.key}>
                        {/* A value of digits alone ("90", "T9 T8", "5/10/10/10") takes .num. */}
                        {star ? (
                          <>
                            <span className="spec-star">
                              <CardStar spec={spec} />
                            </span>
                            <span className="visually-hidden">{value}</span>
                          </>
                        ) : value !== null ? (
                          <NumText text={value} />
                        ) : (
                          <span className="spec-none">
                            <span aria-hidden="true">—</span>
                            <span className="visually-hidden">없음</span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </details>
  );
}
