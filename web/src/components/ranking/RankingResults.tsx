import { useId, useState } from 'react';
import type {
  MemberSpec,
  RankingComposition,
  RankingFewestWeapons,
  RankingParty,
  Season,
} from '../../api';
import { ARMOR_TYPE_LABELS } from '../../labels';
import {
  assistMark,
  boardOf,
  buildSpec,
  buildWords,
  fewestOpening,
  openingOrder,
  percent,
} from '../../rankingSearch';
import type { NamedStudent } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { RoleName } from '../GameIcons';
import { MiniCard, PreviewCard } from '../tactic/FormationCard';

const count = (value: number) => value.toLocaleString('ko-KR');

/** What the result cards read the students by. */
export type ResultNames = {
  student: (id: number) => NamedStudent;
  role: (id: number) => 'striker' | 'special';
};

type BoardMember = { id: number; assist: boolean; spec?: MemberSpec; words?: string };

/**
 * One party's board (88.14 "Parties"): `PartyPreview`'s small `fboard`, STRIKER and SPECIAL, without
 * the plate. Each small card says its name in `title` and to a screen reader, with 「조력자」 and, on
 * the fewest card, the build.
 */
function Board({ members, names }: { members: BoardMember[]; names: ResultNames }) {
  const { strikers, specials } = boardOf(
    members.map((member) => member.id),
    names.role,
  );
  const byId = new Map(members.map((member) => [member.id, member]));
  const lines = [
    { role: 'striker' as const, ids: strikers },
    { role: 'special' as const, ids: specials },
  ].filter((line) => line.ids.length > 0);
  return (
    <div className="fboard rank-board">
      {lines.map((line) => (
        <div key={line.role} className={`fgroup is-${line.role}`}>
          <p className="fgroup-head" aria-hidden="true">
            <RoleName role={line.role} />
          </p>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ul className="fcards" role="list">
            {line.ids.map((id, at) => {
              const member = byId.get(id) as BoardMember;
              const student = names.student(id);
              const name = [student.label, member.assist ? '조력자' : '', member.words ?? '']
                .filter(Boolean)
                .join(', ');
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: a clear may hold one student twice
                <li key={`${id}-${at}`} title={name}>
                  <PreviewCard
                    student={student}
                    assist={member.assist}
                    pick={null}
                    spec={member.spec}
                  />
                  <span className="visually-hidden">{name}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * 「시작 스킬 순서 · 클리어의 86.9%」 and the order as small cards, under its party when opened. One
 * clear (the fewest card, [clears] null) says no share.
 */
function Opening({
  party,
  clears,
  names,
}: {
  party: RankingParty;
  clears: number | null;
  names: ResultNames;
}) {
  const headId = useId();
  const order = openingOrder(party);
  if (order === null) return null;
  return (
    <div className="rank-opening">
      <p id={headId} className="rank-opening-head">
        {clears === null
          ? '시작 스킬 순서'
          : `시작 스킬 순서 · 클리어의 ${percent(party.openingClears, clears)}`}
      </p>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ol className="skill-row rank-skill-row" role="list" aria-labelledby={headId}>
        {order.map((id, at) => {
          const student = names.student(id);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the order is the key
            <li key={at} title={student.label}>
              <MiniCard student={student} pick={at} />
              <span className="visually-hidden">
                {at + 1}번 {student.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Parties({
  parties,
  open,
  clears,
  names,
}: {
  parties: { members: BoardMember[]; party?: RankingParty | null }[];
  open: boolean;
  clears: number | null;
  names: ResultNames;
}) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
    <ol className="rank-parties" role="list">
      {parties.map((each, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: parties have no other key
        <li key={at} className="rank-party">
          <span className="rank-party-label">{at + 1}파티</span>
          <Board members={each.members} names={names} />
          {open && each.party && (
            <div className="rank-party-open">
              <Opening party={each.party} clears={clears} names={names} />
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function FoldButton({ open, name, onPress }: { open: boolean; name: string; onPress: () => void }) {
  const word = open ? '접기' : '펼치기';
  return (
    <button
      type="button"
      className="text-action rank-item-toggle"
      aria-expanded={open}
      aria-label={`${name} ${word}`}
      onClick={onPress}
    >
      {word}
    </button>
  );
}

/** One set of parties that cleared (88.14 "편성 results"), folded at first. */
export function CompositionCard({
  place,
  composition,
  base,
  names,
}: {
  place: number;
  composition: RankingComposition;
  /** The clears of the count row: the share's base. */
  base: number;
  names: ResultNames;
}) {
  const [open, setOpen] = useState(false);
  const mark = assistMark(composition.parties);
  const hasOpening = composition.parties.some((party) => openingOrder(party) !== null);
  const borrowed = mark && mark.clears * 2 >= composition.clears ? mark : null;
  const parties = composition.parties.map((party, at) => {
    let marked = false;
    return {
      party,
      members: party.students.map((id) => {
        const assist = !marked && mark?.party === at && mark.studentId === id;
        if (assist) marked = true;
        return { id, assist };
      }),
    };
  });
  return (
    <li className="surface rank-item">
      <div className="rank-item-head">
        <span className="rank-item-place">{place}</span>
        <span className="rank-item-clears">클리어 {count(composition.clears)}개</span>
        <span className="rank-item-meta">
          <span>{percent(composition.clears, base)}</span>
          <span>{composition.parties.length}파티</span>
        </span>
        {(hasOpening || borrowed) && (
          <FoldButton open={open} name={`${place}번 편성`} onPress={() => setOpen(!open)} />
        )}
      </div>
      <Parties parties={parties} open={open} clears={composition.clears} names={names} />
      {open && borrowed && (
        <p className="filter-note rank-assist-note">
          클리어의 {percent(borrowed.clears, composition.clears)}가{' '}
          {objectOf(names.student(borrowed.studentId).name)} 조력자로 썼어요.
        </p>
      )}
    </li>
  );
}

/**
 * 「전용무기를 가장 적게 쓴 클리어」 (88.14): the first card without filters, each small card with its
 * star. A 대결전's rank is the season's, by the total score, and its score the armour type's own.
 */
export function FewestCard({
  fewest,
  content,
  armor,
  names,
}: {
  fewest: RankingFewestWeapons;
  content: Season['content'];
  armor: keyof typeof ARMOR_TYPE_LABELS | null;
  names: ResultNames;
}) {
  const rank = `${count(fewest.rank)}위`;
  // Two halves that each keep together: the line may wrap at its comma (88.14, 대결전 at 320).
  const [first, second] =
    content === 'grand_assault' && armor
      ? [`${rank} (합계)`, `${ARMOR_TYPE_LABELS[armor]} ${count(fewest.score)}점`]
      : [rank, `${count(fewest.score)}점`];
  const [open, setOpen] = useState(false);
  const parties = fewest.parties.map((party) => ({
    // Each member's place in the opening order; none in a row stored before it was kept.
    party: fewestOpening(party),
    members: party.map((member) => ({
      id: member.studentId,
      assist: member.assist,
      spec: buildSpec(member.build),
      words: buildWords(member.build),
    })),
  }));
  return (
    <li className="surface rank-item is-fewest">
      <div className="rank-item-head">
        <span className="rank-item-title">전용무기를 가장 적게 쓴 클리어</span>
        <span className="rank-item-meta">
          <span className="rank-item-rank">
            <span>{first},</span> <span>{second}</span>
          </span>
          <span>{fewest.parties.length}파티</span>
        </span>
        {parties.some((each) => each.party) && (
          <FoldButton
            open={open}
            name="전용무기를 가장 적게 쓴 클리어"
            onPress={() => setOpen(!open)}
          />
        )}
      </div>
      <Parties parties={parties} open={open} clears={null} names={names} />
    </li>
  );
}
