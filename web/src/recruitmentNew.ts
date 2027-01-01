// New in the record form (design standard 94.1, plan 7.3): one value per student and period, read by
// both lists, 나온 학생 and 천장 교환. Pure, so every sequence of edits can be walked in a test.
//
// The server stores New in two tables: on the record's pulled copies and on the period's exchanges,
// once per student and period. The form keeps both as they were stored and shows the student's New
// as one value. An edit of the student puts New on the copy 94.1 names (the front pulled copy, else
// the first exchange); a student nobody touched is sent as stored, wherever its New is. A change
// of period drops the exchange edits (94.1 "Changing the banner") and their New with them.

/** The New of the record's pulled copies by student, and of each period's exchanges by student. */
export type NewMarks = {
  pulled: ReadonlyMap<number, boolean>;
  /** By period: a pulled copy's New that an exchange removal there gave it, dropped with the edits. */
  local: ReadonlyMap<number, ReadonlyMap<number, boolean>>;
  exchanges: ReadonlyMap<number, ReadonlyMap<number, boolean>>;
  /** By period: the students whose New was pressed there, the exchange marks a change of period keeps. */
  pressed: ReadonlyMap<number, ReadonlySet<number>>;
};

type Tiles = readonly { id: number; isNew: boolean }[];

/** The form as it stands: the banner's period, the pulled copies, and that period's exchanges. */
export type NewView = {
  periodId: number;
  /** Every pulled copy's student, also while 학생은 적지 않기 hides them. */
  held: readonly number[];
  /** Off while 학생은 적지 않기 is on: the pulled copies are not saved then. */
  named: boolean;
  /** The period's exchange copies, as the form holds them. */
  exchanged: readonly number[];
};

export type NewAction =
  /** A pulled copy added; [fallback] is the New of a student new to both lists. */
  | { kind: 'addPulled'; studentId: number; fallback: boolean }
  | { kind: 'removePulled'; studentId: number }
  /** An exchange copy added; [fallback] as for a pulled one. */
  | { kind: 'addExchange'; studentId: number; fallback: boolean }
  | { kind: 'removeExchange'; studentId: number }
  | { kind: 'toggle'; studentId: number; isNew: boolean };

/** The marks as stored: the opened record's pulled copies, and each period's exchanges (front New). */
export function seedNew(
  pulled: readonly { studentId: number; isNew: boolean }[],
  exchanges: ReadonlyMap<number, Tiles>,
): NewMarks {
  const marks = new Map<number, boolean>();
  for (const each of pulled)
    marks.set(each.studentId, (marks.get(each.studentId) ?? false) || each.isNew);
  const periods = new Map([...exchanges].map(([periodId, tiles]) => [periodId, byStudent(tiles)]));
  return { pulled: marks, local: new Map(), exchanges: periods, pressed: new Map() };
}

/** A period's tiles by student: New when any copy has it (the list puts it on the first). */
function byStudent(tiles: Tiles): Map<number, boolean> {
  const period = new Map<number, boolean>();
  for (const tile of tiles) period.set(tile.id, (period.get(tile.id) ?? false) || tile.isNew);
  return period;
}

const count = (ids: readonly number[], studentId: number) =>
  ids.filter((id) => id === studentId).length;
const pulledOf = (marks: NewMarks, view: NewView, studentId: number) =>
  view.held.includes(studentId) &&
  (marks.local.get(view.periodId)?.get(studentId) ?? marks.pulled.get(studentId) ?? false);
const exchangeOf = (marks: NewMarks, view: NewView, studentId: number) =>
  view.exchanged.includes(studentId) &&
  (marks.exchanges.get(view.periodId)?.get(studentId) ?? false);

/** The student's one New in the form: on a pulled copy or on the period's exchange. */
export function newOf(marks: NewMarks, view: NewView, studentId: number): boolean {
  return pulledOf(marks, view, studentId) || exchangeOf(marks, view, studentId);
}

/** The marks after [action], read against [view] as it was before it. */
export function markNew(marks: NewMarks, view: NewView, action: NewAction): NewMarks {
  const { studentId } = action;
  const pulled = new Map(marks.pulled);
  const local = new Map(marks.local.get(view.periodId) ?? []);
  const period = new Map(marks.exchanges.get(view.periodId) ?? []);
  let pressed = marks.pressed;
  const held = view.held.includes(studentId);
  const exchanged = view.exchanged.includes(studentId);
  const now = newOf(marks, view, studentId);
  switch (action.kind) {
    case 'addPulled':
      // The student's first pulled copy takes the exchange's New, or the default.
      if (held) return marks;
      pulled.set(studentId, exchanged ? now : action.fallback);
      local.delete(studentId);
      break;
    case 'removePulled':
      // The last pulled copy gone: the exchange keeps the student's New.
      if (count(view.held, studentId) !== 1) return marks;
      if (exchanged) period.set(studentId, now);
      break;
    case 'addExchange':
      // A pulled copy holds the student's New; else the new exchange starts with the default.
      if (exchanged) return marks;
      period.set(studentId, held ? false : action.fallback);
      break;
    case 'removeExchange':
      // The last exchange gone: a pulled copy keeps the student's New, in this period only, as
      // the removal is one of its exchange edits (review r6 minor 1).
      if (count(view.exchanged, studentId) !== 1) return marks;
      if (held) local.set(studentId, now);
      break;
    case 'toggle':
      // On: the front pulled copy takes it (94.1), else the exchange. Off: off on both.
      if (held) {
        pulled.set(studentId, action.isNew);
        local.delete(studentId);
      }
      period.set(studentId, action.isNew && !(held && view.named));
      pressed = new Map(pressed).set(
        view.periodId,
        new Set(pressed.get(view.periodId)).add(studentId),
      );
      break;
  }
  return {
    pulled,
    local: new Map(marks.local).set(view.periodId, local),
    exchanges: new Map(marks.exchanges).set(view.periodId, period),
    pressed,
  };
}

/**
 * The banner moved into another period: the exchange edits of [periodIds] (the one left and the
 * one entered) are dropped (94.1 "Changing the banner"), so their exchanges have the New of
 * [stored] again, except a student still pulled whose New was pressed there (review r6 fix 1): an
 * exchange edit's own mark (addExchange's off) goes with the edit (review r7 minor).
 */
export function changePeriod(
  marks: NewMarks,
  held: readonly number[],
  periodIds: readonly number[],
  stored: ReadonlyMap<number, Tiles>,
): NewMarks {
  const local = new Map(marks.local);
  const exchanges = new Map(marks.exchanges);
  for (const periodId of periodIds) {
    local.delete(periodId);
    const period = byStudent(stored.get(periodId) ?? []);
    for (const [studentId, isNew] of marks.exchanges.get(periodId) ?? [])
      if (held.includes(studentId) && marks.pressed.get(periodId)?.has(studentId))
        period.set(studentId, isNew);
    exchanges.set(periodId, period);
  }
  return { ...marks, local, exchanges };
}

/** Saved in [periodId] and staying: the New an exchange removal gave a pulled copy is stored now. */
export function keepSaved(marks: NewMarks, periodId: number): NewMarks {
  const local = marks.local.get(periodId);
  if (!local?.size) return marks;
  const others = new Map(marks.local);
  others.delete(periodId);
  return { ...marks, pulled: new Map([...marks.pulled, ...local]), local: others };
}

/** The list again after a save in [periodId]: that period's exchanges have the New it lists. */
export function relisted(marks: NewMarks, periodId: number, tiles: Tiles): NewMarks {
  return { ...marks, exchanges: new Map(marks.exchanges).set(periodId, byStudent(tiles)) };
}

/** What the save sends: the pulled copies' New by student, and each exchange copy's New. */
export function sentNew(
  marks: NewMarks,
  view: NewView,
): { pulled: (studentId: number) => boolean; exchanges: boolean[] } {
  return {
    pulled: (studentId) => pulledOf(marks, view, studentId),
    exchanges: view.exchanged.map((studentId, index) => {
      if (view.exchanged.indexOf(studentId) !== index) return false;
      const own = exchangeOf(marks, view, studentId);
      const onPulled = pulledOf(marks, view, studentId);
      // Saved, the pulled copies carry New; unnamed, they are not saved, so the exchange takes it.
      return view.named && view.held.includes(studentId) ? own && !onPulled : own || onPulled;
    }),
  };
}
