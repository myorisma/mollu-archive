import { Fragment, type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import type {
  ArmorType,
  Member,
  MemberSpec,
  RankingClear,
  RankingComposition,
  RankingFewestWeapons,
  Season,
} from '../../api';
import { ARMOR_TYPE_LABELS } from '../../labels';
import type { NewTacticState } from '../../pages/NewTacticPage';
import { assistMark, boardOf, buildSpec, buildWords, percent } from '../../rankingSearch';
import type { NamedStudent } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { RoleName } from '../GameIcons';
import { PreviewCard } from '../tactic/FormationCard';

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

function Parties({ parties, names }: { parties: BoardMember[][]; names: ResultNames }) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
    <ol className="rank-parties" role="list">
      {parties.map((each, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: parties have no other key
        <li key={at} className="rank-party">
          <span className="rank-party-label">{at + 1}파티</span>
          <Board members={each} names={names} />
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

/** A clear's parties as the foot's links take them: each member with whether it was borrowed. */
export type HandedParty = { studentId: number; assist: boolean }[];

/**
 * One set of parties that cleared (88.14 "편성 results"), folded at first. Open, it says who was
 * borrowed most and ends with [foot], the two tactic links (88.17 "Composition items").
 */
export function CompositionCard({
  place,
  composition,
  base,
  names,
  foot,
}: {
  place: number;
  composition: RankingComposition;
  /** The clears of the count row: the share's base. */
  base: number;
  names: ResultNames;
  foot: (parties: HandedParty[]) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const mark = assistMark(composition.parties);
  const borrowed = mark && mark.clears * 2 >= composition.clears ? mark : null;
  const parties = composition.parties.map((party, at) => {
    let marked = false;
    return party.students.map((id) => {
      const assist = !marked && mark?.party === at && mark.studentId === id;
      if (assist) marked = true;
      return { id, assist };
    });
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
        <FoldButton open={open} name={`${place}번 편성`} onPress={() => setOpen(!open)} />
      </div>
      <Parties parties={parties} names={names} />
      {open && (
        <>
          {borrowed && (
            <p className="filter-note rank-assist-note">
              클리어의 {percent(borrowed.clears, composition.clears)}가{' '}
              {objectOf(names.student(borrowed.studentId).name)} 조력자로 썼어요.
            </p>
          )}
          {foot(parties.map((party) => party.map(({ id, assist }) => ({ studentId: id, assist }))))}
        </>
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
  armor: ArmorType | null;
  names: ResultNames;
}) {
  const rank = `${count(fewest.rank)}위`;
  // Two halves that each keep together: the line may wrap at its comma (88.14, 대결전 at 320).
  const [first, second] =
    content === 'grand_assault' && armor
      ? [`${rank} (합계)`, `${ARMOR_TYPE_LABELS[armor]} ${count(fewest.score)}점`]
      : [rank, `${count(fewest.score)}점`];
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
      </div>
      <Parties parties={fewest.parties.map(builtMembers)} names={names} />
    </li>
  );
}

const builtMembers = (party: readonly { studentId: number; build: string; assist: boolean }[]) =>
  party.map((member) => ({
    id: member.studentId,
    assist: member.assist,
    spec: buildSpec(member.build),
    words: buildWords(member.build),
  }));

/**
 * One record of 순위별 (88.17 "순위별 tab"): 「n위 · 경장 N점 · 총점 N점 · n파티」 (총력전 「n위 · N점 · n파티」),
 * the small boards with stars or 전용무기 and 「A」, and, open, the two tactic links.
 */
export function ClearCard({
  clear,
  armor,
  names,
  opened,
  foot,
}: {
  clear: RankingClear;
  armor: ArmorType | null;
  names: ResultNames;
  opened: boolean;
  foot: (parties: HandedParty[]) => ReactNode;
}) {
  const [open, setOpen] = useState(opened);
  const rank = `${count(clear.rank)}위`;
  const score = `${armor ? `${ARMOR_TYPE_LABELS[armor]} ` : ''}${count(clear.score)}점`;
  // Each part stays on one line with its 「·」 (105): on a phone the head breaks only after a 「·」.
  const parts = [
    rank,
    score,
    ...(clear.totalScore == null ? [] : [`총점 ${count(clear.totalScore)}점`]),
  ];
  return (
    <li className="surface rank-item is-clear">
      <div className="rank-item-head">
        {/* One wrapping line, so 「n파티」 always reads after the last score part (88.17). */}
        <span className="rank-item-line">
          <span className="rank-item-title">
            {parts.map((part, at) => (
              <Fragment key={part}>
                <span>
                  {part}
                  {at < parts.length - 1 && ' ·'}
                </span>
                {at < parts.length - 1 && ' '}
              </Fragment>
            ))}
          </span>
          <span className="rank-item-meta">
            <span>{clear.parties.length}파티</span>
          </span>
        </span>
        <FoldButton open={open} name={rank} onPress={() => setOpen(!open)} />
      </div>
      <Parties parties={clear.parties.map(builtMembers)} names={names} />
      {open &&
        foot(
          clear.parties.map((party) =>
            party.map(({ studentId, assist }) => ({ studentId, assist })),
          ),
        )}
    </li>
  );
}

/**
 * The foot of an open record or composition (88.17 "순위별 tab"): 「이 편성 택틱 찾기 ›」 (none past
 * 20 students) and 「이 편성으로 택틱 쓰기 ›」, which hands the parties over in the router's state.
 */
export function TacticLinks({
  find,
  write,
  parties,
}: {
  find: string | null;
  write: string;
  parties: Member[][];
}) {
  const state: NewTacticState = { parties };
  return (
    <p className="rank-item-foot">
      {find && (
        <Link className="text-action" to={find}>
          이 편성 택틱 찾기 ›
        </Link>
      )}
      <Link className="text-action" to={write} state={state}>
        이 편성으로 택틱 쓰기 ›
      </Link>
    </p>
  );
}
