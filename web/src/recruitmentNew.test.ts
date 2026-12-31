import { describe, expect, it } from 'vitest';
import { markNew, type NewMarks, type NewView, newOf, seedNew, sentNew } from './recruitmentNew';

// Two students in two periods of two banners each; the server keeps what the form sends.
const A = 1;
const B = 2;
const STUDENTS = [A, B];
const PERIOD_OF: Record<number, number> = { 1: 10, 2: 10, 3: 20, 4: 20 };
const SIBLING: Record<number, number> = { 1: 2, 2: 1, 3: 4, 4: 3 };
const OTHER: Record<number, number> = { 1: 3, 2: 3, 3: 1, 4: 1 };

type Row = { id: number; isNew: boolean };
type World = { bannerId: number; pulled: Row[]; exchanges: Map<number, Row[]> };
type Form = {
  bannerId: number;
  held: number[];
  copies: number[];
  /** The exchanges were changed here (the form's swaps). */
  edited: boolean;
  marks: NewMarks;
  /** The period each student's New was last turned off in, while it still counts. */
  off: Map<number, number>;
  touched: Set<number>;
  moved: boolean;
};

const STORED: [string, World][] = [
  ['New on the pulled copy', world([{ id: A, isNew: true }], [{ id: A, isNew: false }])],
  ['New on the exchange', world([{ id: A, isNew: false }], [{ id: A, isNew: true }])],
  ['no New', world([{ id: A, isNew: false }], [{ id: A, isNew: false }])],
];

function world(pulled: Row[], exchanges: Row[]): World {
  return {
    bannerId: 1,
    pulled,
    exchanges: new Map([
      [10, exchanges],
      [20, [{ id: B, isNew: true }]],
    ]),
  };
}

/** The tiles as the list gives them: New on a student's first exchange only. */
const tiles = (rows: readonly Row[]) =>
  rows.map((row, index) => ({
    ...row,
    isNew: row.isNew && rows.findIndex((each) => each.id === row.id) === index,
  }));

function open(stored: World): Form {
  return {
    bannerId: stored.bannerId,
    held: stored.pulled.map((row) => row.id),
    copies: (stored.exchanges.get(PERIOD_OF[stored.bannerId]) ?? []).map((row) => row.id),
    edited: false,
    marks: seedNew(
      stored.pulled.map((row) => ({ studentId: row.id, isNew: row.isNew })),
      new Map([...stored.exchanges].map(([period, rows]) => [period, tiles(rows)])),
    ),
    off: new Map(),
    touched: new Set(),
    moved: false,
  };
}

const viewOf = (form: Form): NewView => ({
  periodId: PERIOD_OF[form.bannerId],
  held: form.held,
  named: true,
  exchanged: form.copies,
});

/** The request's New and whether the exchanges go with it (sent when they differ from the stored). */
function request(form: Form, stored: World) {
  const view = viewOf(form);
  const sent = sentNew(form.marks, view);
  const exchanges = form.copies.map((id, index) => ({ id, isNew: sent.exchanges[index] }));
  const saved = tiles(stored.exchanges.get(view.periodId) ?? []);
  const send =
    form.edited ||
    exchanges.length !== saved.length ||
    exchanges.some(
      (each, index) => each.id !== saved[index].id || each.isNew !== saved[index].isNew,
    );
  const pulled = form.held.map((id, index) => ({
    id,
    isNew: sent.pulled(id) && form.held.indexOf(id) === index,
  }));
  return { pulled, exchanges, send };
}

function save(form: Form, stored: World): [Form, World] {
  const sent = request(form, stored);
  const exchanges = new Map(stored.exchanges);
  if (sent.send) exchanges.set(PERIOD_OF[form.bannerId], sent.exchanges);
  const next = { bannerId: form.bannerId, pulled: sent.pulled, exchanges };
  // The list comes again: the form's exchanges are the saved ones.
  return [{ ...form, edited: false, copies: sent.exchanges.map((each) => each.id) }, next];
}

/** The student's New in [period] as stored: on the record there, or on an exchange. */
const storedNew = (stored: World, period: number, studentId: number) =>
  (PERIOD_OF[stored.bannerId] === period &&
    stored.pulled.some((row) => row.id === studentId && row.isNew)) ||
  (stored.exchanges.get(period) ?? []).some((row) => row.id === studentId && row.isNew);

const newCount = (stored: World, period: number, studentId: number) =>
  (PERIOD_OF[stored.bannerId] === period
    ? stored.pulled.filter((row) => row.id === studentId && row.isNew).length
    : 0) +
  (stored.exchanges.get(period) ?? []).filter((row) => row.id === studentId && row.isNew).length;

type Step = { name: string; run: (form: Form, stored: World) => [Form, World] | null };

function act(
  form: Form,
  studentId: number,
  change: Partial<Form>,
  action: Parameters<typeof markNew>[2],
) {
  const touched = new Set(form.touched).add(studentId);
  return { ...form, ...change, touched, marks: markNew(form.marks, viewOf(form), action) };
}
const without = (ids: number[], at: number) => ids.filter((_, index) => index !== at);
const offFor = (form: Form, studentId: number, period: number | null) => {
  const off = new Map(form.off);
  if (period === null) off.delete(studentId);
  else off.set(studentId, period);
  return off;
};

const STEPS: Step[] = [
  ...STUDENTS.flatMap((id): Step[] => [
    {
      name: `add pulled ${id}`,
      run: (form, stored) => [
        act(
          form,
          id,
          { held: [...form.held, id], off: offFor(form, id, null) },
          { kind: 'addPulled', studentId: id, fallback: true },
        ),
        stored,
      ],
    },
    {
      name: `remove pulled ${id}`,
      run: (form, stored) =>
        form.held.includes(id)
          ? [
              act(
                form,
                id,
                { held: without(form.held, form.held.lastIndexOf(id)) },
                { kind: 'removePulled', studentId: id },
              ),
              stored,
            ]
          : null,
    },
    {
      name: `add exchange ${id}`,
      run: (form, stored) => [
        act(
          form,
          id,
          { copies: [...form.copies, id], edited: true, off: offFor(form, id, null) },
          { kind: 'addExchange', studentId: id, fallback: !form.copies.includes(id) },
        ),
        stored,
      ],
    },
    {
      name: `remove exchange ${id}`,
      run: (form, stored) =>
        form.copies.includes(id)
          ? [
              act(
                form,
                id,
                { copies: without(form.copies, form.copies.indexOf(id)), edited: true },
                { kind: 'removeExchange', studentId: id },
              ),
              stored,
            ]
          : null,
    },
    {
      name: `toggle ${id}`,
      run: (form, stored) => {
        if (!form.held.includes(id) && !form.copies.includes(id)) return null;
        const isNew = !newOf(form.marks, viewOf(form), id);
        const period = PERIOD_OF[form.bannerId];
        // The corner of a pulled student is in 나온 학생; else it is the exchange's (its swaps).
        const edited = form.edited || !form.held.includes(id);
        return [
          act(
            form,
            id,
            { edited, off: offFor(form, id, isNew ? null : period) },
            { kind: 'toggle', studentId: id, isNew },
          ),
          stored,
        ];
      },
    },
  ]),
  {
    name: 'banner of the same period',
    run: (form, stored) => [{ ...form, bannerId: SIBLING[form.bannerId] }, stored],
  },
  {
    name: 'banner of the other period',
    // The form's exchange edits go (the line under the banner says so); the period's stored come.
    run: (form, stored) => {
      const bannerId = OTHER[form.bannerId];
      const copies = (stored.exchanges.get(PERIOD_OF[bannerId]) ?? []).map((row) => row.id);
      return [{ ...form, bannerId, copies, edited: false, moved: true }, stored];
    },
  },
  { name: 'save', run: save },
  // The list again, the edits kept: nothing in the form changes.
  { name: 'reload', run: (form, stored) => [{ ...form }, stored] },
];

function check(form: Form, stored: World, initial: World, path: string[]) {
  const where = path.join(' > ');
  const view = viewOf(form);
  const period = view.periodId;
  const sent = request(form, stored);
  for (const id of STUDENTS) {
    // At most one copy per student and period carries New, in the request and in what is stored.
    const inRequest =
      sent.pulled.filter((row) => row.id === id && row.isNew).length +
      (sent.send
        ? sent.exchanges.filter((row) => row.id === id && row.isNew).length
        : tiles(stored.exchanges.get(period) ?? []).filter((row) => row.id === id && row.isNew)
            .length);
    expect(inRequest, `${where}: ${id} New twice in the request`).toBeLessThanOrEqual(1);
    for (const each of [10, 20]) {
      expect(
        newCount(stored, each, id),
        `${where}: ${id} New twice in ${each}`,
      ).toBeLessThanOrEqual(1);
    }
    // A New turned off stays off in that period.
    if (form.off.get(id) === period) {
      expect(newOf(form.marks, view, id), `${where}: ${id} came back on`).toBe(false);
      expect(
        sent.pulled.some((row) => row.id === id && row.isNew) ||
          (sent.send && sent.exchanges.some((row) => row.id === id && row.isNew)),
        `${where}: ${id} sent on`,
      ).toBe(false);
    }
    // Untouched, with the record kept in its period: the student's New is as stored at the start.
    if (!form.touched.has(id) && !form.moved) {
      for (const each of [10, 20]) {
        expect(storedNew(stored, each, id), `${where}: untouched ${id} in ${each}`).toBe(
          storedNew(initial, each, id),
        );
      }
    }
  }
  // A period the record never stood in keeps its exchanges as stored.
  if (!form.moved)
    expect(stored.exchanges.get(20), `${where}: period 20`).toEqual(initial.exchanges.get(20));
  // Saving twice is saving once.
  const [once, first] = save(form, stored);
  const [, twice] = save(once, first);
  expect(twice, `${where}: a second save changed it`).toEqual(first);
}

function walk(form: Form, stored: World, initial: World, path: string[], depth: number): number {
  check(form, stored, initial, path);
  if (depth === 0) return 1;
  let runs = 1;
  for (const step of STEPS) {
    const next = step.run(form, stored);
    if (next) runs += walk(next[0], next[1], initial, [...path, step.name], depth - 1);
  }
  return runs;
}

describe('New in the record form, one per student and period (94.1)', () => {
  it.each(STORED)('opens "%s" with nothing to save and every mark as stored', (_, stored) => {
    const form = open(stored);
    const sent = request(form, stored);
    expect(sent.send).toBe(false);
    expect(sent.pulled).toEqual(stored.pulled);
    // Each New shown was stored on this record's period, so none asks again (StarPicks' savedNew).
    for (const id of STUDENTS) {
      if (newOf(form.marks, viewOf(form), id)) expect(storedNew(stored, 10, id)).toBe(true);
    }
  });

  it.each(STORED)(
    'keeps every rule through every sequence of up to 4 edits from "%s"',
    (_, stored) => {
      const runs = walk(open(stored), stored, stored, [], 4);
      expect(runs).toBeGreaterThan(10_000);
    },
  );
});
