import type { EventCurrency, MyStudent, StageReward, Student } from './api';
import { sameStudentOf } from './tactic/editor/rules';

// 「이벤트 보너스 적용」 on a stage's rewards (spec 7; direction.md 90.9) and the 이벤트 스토리 party
// rule it stands on (spec 7, rules 1–8). Pure, so the tests check it by hand.

/**
 * Rate per currency, per 10,000, by item ID; [basis] names the tag over them; [party] is each
 * currency's 내 최고 파티, its student IDs in order by item ID (direction.md 90.4), empty for the
 * highest rates.
 */
export type BonusRates = {
  basis: 'party' | 'max';
  rates: Map<number, number>;
  party: ReadonlyMap<number, readonly number[]>;
};

// Only default rewards: a first clear reward is given as written, with no bonus (user, 2026-12-27).
const BONUS_REWARD_TYPES: readonly StageReward['rewardType'][] = ['default'];

/** A reward the bonus raises (spec 7, 3): a page currency item, a bonus type, one fixed amount. */
export function isBonusReward(reward: StageReward, currencies: { has(id: number): boolean }) {
  const ranged =
    reward.amountMin != null && reward.amountMax != null && reward.amountMin !== reward.amountMax;
  return (
    reward.kind === 'item' &&
    !ranged &&
    BONUS_REWARD_TYPES.includes(reward.rewardType) &&
    currencies.has(reward.itemId)
  );
}

/** The added amount (spec 7, 2): base × rate rounded up once, in whole numbers; 0 for none. */
export function bonusAdded(reward: StageReward, rates: ReadonlyMap<number, number>): number {
  if (!isBonusReward(reward, rates)) return 0;
  return Math.ceil((reward.amount * (rates.get(reward.itemId) ?? 0)) / 10000);
}

type Candidate = {
  id: number;
  role: Student['role'];
  star: number;
  level: number;
  bonus: (itemId: number) => number;
};

/**
 * One party (spec 7, rules 2–4 and 8): by [score] high to low, ties by [other] high to low, then
 * star, level (unknown last) and the lower ID; 4 strikers and 2 specials, never two 폼 of one student.
 */
function party(
  candidates: readonly Candidate[],
  score: (each: Candidate) => number,
  other: (each: Candidate) => number,
  same: (id: number) => number,
): Candidate[] {
  const order = [...candidates].sort(
    (a, b) =>
      score(b) - score(a) ||
      other(b) - other(a) ||
      b.star - a.star ||
      b.level - a.level ||
      a.id - b.id,
  );
  const slots = { striker: 4, special: 2 };
  const placed = new Set<number>();
  return order.filter((each) => {
    if (slots[each.role] === 0 || placed.has(same(each.id))) return false;
    slots[each.role] -= 1;
    placed.add(same(each.id));
    return true;
  });
}

/**
 * The rate of each currency (spec 7 「이벤트 보너스 적용」, 1): a member who owns a bonus student of
 * [currencies] gets, per currency, the total of their own best party for it (rules 2–4 and 6, from
 * 2027-01-03), so one run may not give every rate at once; a guest ([owned] null) or a member
 * with none of them gets each currency's highest rate on its own, over every student of the list.
 */
export function bonusRates(
  currencies: readonly EventCurrency[],
  students: readonly Pick<Student, 'id' | 'role' | 'linkedStudentId'>[],
  owned: ReadonlyMap<number, MyStudent> | null,
): BonusRates {
  const bonuses = new Map<number, Map<number, number>>();
  for (const currency of currencies)
    for (const { studentId, bonusBp } of currency.students) {
      const row = bonuses.get(studentId) ?? new Map<number, number>();
      row.set(currency.itemId, bonusBp);
      bonuses.set(studentId, row);
    }
  const roles = new Map(students.map((student) => [student.id, student.role]));
  const same = sameStudentOf(students);
  const total = (each: Candidate) => currencies.reduce((sum, c) => sum + each.bonus(c.itemId), 0);
  const sum = (members: Candidate[], itemId: number) =>
    members.reduce((acc, each) => acc + each.bonus(itemId), 0);
  // A list student the student list lacks has no known role, so it cannot take a slot.
  const candidates = [...bonuses].flatMap(([id, row]): Candidate[] => {
    const role = roles.get(id);
    const spec = owned?.get(id)?.spec;
    return role
      ? [
          {
            id,
            role,
            star: spec?.star ?? -1,
            level: spec?.level ?? -1,
            bonus: (itemId) => row.get(itemId) ?? 0,
          },
        ]
      : [];
  });
  const mine = candidates.filter((each) => owned?.has(each.id));
  if (mine.length > 0) {
    // Only a student with a rate for the currency takes a slot (spec 7, from 2027-01-03).
    const best = new Map(
      currencies.map((c) => [
        c.itemId,
        party(
          mine.filter((each) => each.bonus(c.itemId) > 0),
          (each) => each.bonus(c.itemId),
          (each) => total(each) - each.bonus(c.itemId),
          same,
        ),
      ]),
    );
    return {
      basis: 'party',
      rates: new Map([...best].map(([itemId, members]) => [itemId, sum(members, itemId)])),
      party: new Map(
        [...best].map(([itemId, members]) => [itemId, members.map((each) => each.id)]),
      ),
    };
  }
  return {
    basis: 'max',
    party: new Map(),
    rates: new Map(
      currencies.map((c) => {
        const best = party(
          candidates,
          (each) => each.bonus(c.itemId),
          (each) => total(each) - each.bonus(c.itemId),
          same,
        );
        return [c.itemId, sum(best, c.itemId)];
      }),
    ),
  };
}

/** A 내 최고 파티's six slots (90.4): 4 strikers, then 2 specials, null for an empty one. */
export function partySlots<S extends Pick<Student, 'id' | 'role'>>(
  party: readonly number[],
  students: readonly S[],
) {
  const byId = new Map(students.map((student) => [student.id, student]));
  const members = party.flatMap((id) => byId.get(id) ?? []);
  const slots = (role: Student['role'], size: number) => {
    const placed = members.filter((each) => each.role === role);
    return Array.from({ length: size }, (_, index) => placed[index] ?? null);
  };
  return { strikers: slots('striker', 4), specials: slots('special', 2) };
}
