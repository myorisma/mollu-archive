import { describe, expect, it } from 'vitest';
import type { EventCurrency, MyStudent, StageReward, Student } from './api';
import { bonusAdded, bonusRates, isBonusReward, partySlots } from './eventBonus';

// 「이벤트 보너스 적용」 (spec 7; direction.md 90.9), on made-up currencies and students.

const currency = (
  itemId: number,
  order: number,
  bonuses: Record<number, number>,
): EventCurrency => ({
  itemId,
  order,
  name: null,
  region: 'global',
  list: 'first',
  students: Object.entries(bonuses).map(([id, bonusBp]) => ({ studentId: Number(id), bonusBp })),
});

type Known = Pick<Student, 'id' | 'role' | 'linkedStudentId'>;
const striker = (id: number, linkedStudentId: number | null = null): Known => ({
  id,
  role: 'striker',
  linkedStudentId,
});
const special = (id: number): Known => ({ id, role: 'special', linkedStudentId: null });

const mine = (...rows: [number, { star?: number; level?: number }?][]) =>
  new Map<number, MyStudent>(
    rows.map(([studentId, spec = {}]) => [
      studentId,
      { studentId, spec, updatedAt: '2026-12-01T00:00:00Z' },
    ]),
  );

const reward = (more: Partial<StageReward> = {}): StageReward => ({
  kind: 'item',
  itemId: 1,
  amount: 20,
  rewardType: 'default',
  ...more,
});

describe('bonusAdded (spec 7, 2)', () => {
  const rates = new Map([
    [1, 4500],
    [2, 1500],
  ]);

  it('rounds base × rate up once, on the sum', () => {
    expect(bonusAdded(reward({ amount: 20 }), rates)).toBe(9);
    // 7 × 15% = 1.05: up to 2.
    expect(bonusAdded(reward({ itemId: 2, amount: 7 }), rates)).toBe(2);
    // Three students of 5% each on 7: once on the sum (1.05 → 2), not per student (3 × 1).
    expect(bonusAdded(reward({ amount: 7 }), new Map([[1, 1500]]))).toBe(2);
  });

  it('adds nothing at a rate of 0', () => {
    expect(bonusAdded(reward(), new Map([[1, 0]]))).toBe(0);
  });
});

describe('isBonusReward (spec 7, 3)', () => {
  const ids = new Set([1]);

  it('takes a default reward of a page currency with one fixed amount', () => {
    expect(isBonusReward(reward(), ids)).toBe(true);
    expect(isBonusReward(reward({ amountMin: 20, amountMax: 20 }), ids)).toBe(true);
  });

  it('leaves out other items, first clear, ★3, ranges and random rewards', () => {
    expect(isBonusReward(reward({ itemId: 2 }), ids)).toBe(false);
    expect(isBonusReward(reward({ rewardType: 'first_clear' }), ids)).toBe(false);
    expect(isBonusReward(reward({ rewardType: 'three_star' }), ids)).toBe(false);
    expect(isBonusReward(reward({ amountMin: 10, amountMax: 30 }), ids)).toBe(false);
    expect(isBonusReward(reward({ kind: 'group', itemId: 1 }), ids)).toBe(false);
    // Only an item: another kind with the same ID is not the event currency.
    expect(isBonusReward(reward({ kind: 'currency', itemId: 1 }), ids)).toBe(false);
    expect(isBonusReward(reward({ kind: 'equipment', itemId: 1 }), ids)).toBe(false);
  });

  it('adds nothing to a reward it leaves out', () => {
    expect(bonusAdded(reward({ rewardType: 'first_clear' }), new Map([[1, 4500]]))).toBe(0);
  });
});

describe('bonusRates (spec 7, 1)', () => {
  // Currency 1: strikers 1–6 and specials 7–9; currency 2 only some of them.
  const currencies = [
    currency(101, 1, {
      1: 3000,
      2: 2500,
      3: 2000,
      4: 1500,
      5: 1000,
      6: 500,
      7: 2000,
      8: 1000,
      9: 500,
    }),
    currency(102, 2, { 5: 3000, 6: 3000, 9: 2000 }),
  ];
  const students = [1, 2, 3, 4, 5, 6].map((id) => striker(id)).concat([7, 8, 9].map(special));

  it('gives a guest each currency’s highest rate on its own, with 4 strikers and 2 specials', () => {
    const { basis, rates } = bonusRates(currencies, students, null);
    expect(basis).toBe('max');
    // 101: 30+25+20+15 + 20+10; 102: 30+30 + 20, from another party.
    expect(Object.fromEntries(rates)).toEqual({ 101: 12000, 102: 8000 });
  });

  it('gives a member with none of the bonus students the highest rates too', () => {
    const { basis, rates } = bonusRates(currencies, students, mine([42]));
    expect(basis).toBe('max');
    expect(rates.get(101)).toBe(12000);
  });

  it('gives a member each currency’s own best party of the owned students', () => {
    // Owned: strikers 1, 5, 6 and specials 8, 9.
    const { basis, rates } = bonusRates(currencies, students, mine([1], [5], [6], [8], [9]));
    expect(basis).toBe('party');
    // 101: all five; 102: only 5, 6 and 9 have a rate there.
    expect(Object.fromEntries(rates)).toEqual({ 101: 3000 + 1000 + 500 + 1000 + 500, 102: 8000 });
  });

  it('names each currency’s party by its rate, only students with a rate taking a slot', () => {
    const { party } = bonusRates(currencies, students, mine([1], [5], [6], [8], [9]));
    // 101: 5 and 8 tie at 10%, 5 first by its 30% of 102; 6 and 9 tie at 5%, 6 first by 30% to 20%.
    expect(party.get(101)).toEqual([1, 5, 8, 6, 9]);
    // 102: 1 and 8 have no rate there and take no slot.
    expect(party.get(102)).toEqual([5, 6, 9]);
    expect(bonusRates(currencies, students, null).party.size).toBe(0);
  });

  it('gives a member 0 for a currency none of the owned students raises', () => {
    const { basis, rates, party } = bonusRates(currencies, students, mine([1]));
    expect(basis).toBe('party');
    expect(Object.fromEntries(rates)).toEqual({ 101: 3000, 102: 0 });
    expect(party.get(102)).toEqual([]);
  });

  it('breaks ties by the other currencies, then star, then level, then lower ID', () => {
    // Three specials of 10% on currency 101 for two slots; which two shows in the party.
    const tied = [currency(101, 1, { 7: 1000, 8: 1000, 9: 1000 }), currency(102, 2, { 9: 500 })];
    const picked = (...rows: Parameters<typeof mine>) =>
      bonusRates(tied, students, mine(...rows)).party.get(101);
    // The higher rate of the other currencies first: 9, then the lower ID 7.
    expect(picked([7], [8], [9])).toEqual([9, 7]);
    const even = [currency(101, 1, { 7: 1000, 8: 1000, 9: 1000 })];
    const evenPicked = (...rows: Parameters<typeof mine>) =>
      bonusRates(even, students, mine(...rows)).party.get(101);
    // Nothing else known: the lower IDs, 7 and 8.
    expect(evenPicked([7], [8], [9])).toEqual([7, 8]);
    // A higher star: 9, then the lower ID 7.
    expect(evenPicked([7], [8], [9, { star: 5 }])).toEqual([9, 7]);
    // Same star: the higher level, a null level last: 9 (level 10), then 8 (star 3).
    expect(evenPicked([7], [8, { star: 3 }], [9, { star: 3, level: 10 }])).toEqual([9, 8]);
  });

  it('never places two 폼 of one student, keeping the first in the order', () => {
    const forms = [currency(101, 1, { 1: 3000, 2: 2500, 3: 100 })];
    const linked = [striker(1), striker(2, 1), striker(3)];
    expect(bonusRates(forms, linked, null).rates.get(101)).toBe(3100);
    expect(bonusRates(forms, linked, mine([1], [2], [3])).rates.get(101)).toBe(3100);
  });

  it('puts a currency’s party in its slots: 4 strikers, then 2 specials, an empty slot null', () => {
    const { party } = bonusRates(currencies, students, mine([1], [5], [6], [8], [9]));
    const slots = partySlots(party.get(102) ?? [], students);
    expect(slots.strikers.map((each) => each?.id ?? null)).toEqual([5, 6, null, null]);
    expect(slots.specials.map((each) => each?.id ?? null)).toEqual([9, null]);
    expect(partySlots([], students)).toEqual({
      strikers: [null, null, null, null],
      specials: [null, null],
    });
  });

  it('counts a student not out in Korea in the highest rates of a 「예상」 list', () => {
    const coming = { ...striker(50), releasedGlobal: false };
    const { basis, rates } = bonusRates(
      [currency(101, 1, { 1: 1000, 50: 4000 })],
      [...students, coming],
      null,
    );
    expect(basis).toBe('max');
    expect(rates.get(101)).toBe(5000);
  });

  it('skips a list student the student list lacks', () => {
    expect(
      bonusRates([currency(101, 1, { 1: 1000, 77: 5000 })], students, null).rates.get(101),
    ).toBe(1000);
  });
});
