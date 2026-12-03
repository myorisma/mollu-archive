import type { MyTacticPreview } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { RoleName } from '../GameIcons';
import { PreviewCard } from './FormationCard';

/**
 * `MyTacticPreviewMember.slot` numbers a party's six slots from 1 (spec 7 `GET /me/tactics`):
 * striker 1 to 4 are 1 to 4, special 1 and 2 are 5 and 6.
 */
const SLOT_COUNT = 6;
const STRIKER_SLOTS = 4;

type PreviewMember = MyTacticPreview['members'][number];

/** A slot's place from 0, strikers first, or -1 for a number that is no slot. */
export function slotIndex(slot: number): number {
  return Number.isInteger(slot) && slot >= 1 && slot <= SLOT_COUNT ? slot - 1 : -1;
}

/** The filled slots of party 1, strikers then specials, each in slot order. */
export function previewLines(members: readonly PreviewMember[]): {
  strikers: PreviewMember[];
  specials: PreviewMember[];
} {
  const placed = members
    .map((member) => ({ member, at: slotIndex(member.slot) }))
    .filter(({ at }) => at >= 0)
    .toSorted((a, b) => a.at - b.at);
  return {
    strikers: placed.filter(({ at }) => at < STRIKER_SLOTS).map(({ member }) => member),
    specials: placed.filter(({ at }) => at >= STRIKER_SLOTS).map(({ member }) => member),
  };
}

/**
 * The My tactics card's party 1 preview (direction.md 5.8 "Party 1 preview"): the read screen's
 * board of party 1 (only its filled slots) on a pale plate, the faces with their start skill glow
 * and the 조력자 badge, then "+N" for the other parties. With nobody in party 1, a box says so.
 * It sits inside the card's link, so the board is a picture only (no ids, no names of its own),
 * and one hidden line says who is in it.
 */
export function PartyPreview({
  preview,
  partyCount,
  names,
}: {
  preview: MyTacticPreview;
  partyCount: number;
  names: TacticNames;
}) {
  const { strikers, specials } = previewLines(preview.members);
  const more = Math.max(0, partyCount - 1);
  const lines = [
    { role: 'striker' as const, members: strikers },
    { role: 'special' as const, members: specials },
  ].filter((line) => line.members.length > 0);
  const spoken = [...strikers, ...specials]
    .map((member) => {
      const label = names.student(member.studentId).label;
      return member.assist ? `${label}(조력자)` : label;
    })
    .join(', ');

  return (
    <div className="mine-party">
      {lines.length === 0 ? (
        <p className="party-none">파티1에 아직 학생이 없습니다.</p>
      ) : (
        <>
          <div className="fboard" aria-hidden="true">
            {lines.map((line) => (
              <div key={line.role} className={`fgroup is-${line.role}`}>
                <p className="fgroup-head">
                  <RoleName role={line.role} />
                </p>
                <ul className="fcards">
                  {line.members.map((member) => {
                    const at = preview.startSkills.indexOf(member.studentId);
                    return (
                      <li key={member.slot}>
                        <PreviewCard
                          student={names.student(member.studentId)}
                          assist={member.assist}
                          pick={at >= 0 ? at : null}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <span className="visually-hidden">파티1 {spoken}</span>
        </>
      )}
      {more > 0 && (
        <span className="more-parties">
          <span aria-hidden="true">+{more}</span>
          <span className="visually-hidden">파티 {more}개 더</span>
        </span>
      )}
    </div>
  );
}
