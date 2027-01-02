import { RoleName } from '../components/GameIcons';
import { PreviewCard } from '../components/tactic/FormationCard';
import type { NamedStudent } from '../tactic/names';

/** A filled slot: the student and what a screen reader says for it (「{name}, +15%」). */
export type BoardSlot = { student: NamedStudent; words: string } | null;

/**
 * A party on the formation board (direction.md 5.8, 90.4), as 통계 검색 draws it: STRIKER 4 and
 * SPECIAL 2 on one row, nothing on the cards, each named in `title` and in hidden [words], an empty
 * slot the formation's EMPTY plate. Not links. It fills its box and never clips (the zoom follows
 * the box). [id] names the two lists' heads.
 */
export function PartyBoard({
  id,
  strikers,
  specials,
}: {
  id: string;
  strikers: readonly BoardSlot[];
  specials: readonly BoardSlot[];
}) {
  return (
    <div className="ev-board-box">
      <div className="fboard ev-board">
        {(
          [
            ['striker', strikers],
            ['special', specials],
          ] as const
        ).map(([role, slots]) => (
          <div key={role} className={`fgroup is-${role}`}>
            <p id={`${id}-${role}`} className="fgroup-head">
              <RoleName role={role} />
            </p>
            {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
            <ul className="fcards" role="list" aria-labelledby={`${id}-${role}`}>
              {slots.map((slot, index) =>
                slot ? (
                  <li key={slot.student.id} title={slot.student.label}>
                    <PreviewCard student={slot.student} assist={false} pick={null} />
                    <span className="visually-hidden">{slot.words}</span>
                  </li>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: empty slots have nothing else to tell them apart
                  <li key={`empty-${index}`}>
                    <span className="fcard-empty">
                      <span className="fcard-empty-box" aria-hidden="true">
                        <span className="num" lang="en">
                          EMPTY
                        </span>
                      </span>
                      <span className="visually-hidden">빈 자리</span>
                    </span>
                  </li>
                ),
              )}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
