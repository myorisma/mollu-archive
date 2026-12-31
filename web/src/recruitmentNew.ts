// New in the record form (design standard 94.1, plan 7.3): one value per student and period, read by
// both lists, 나온 학생 and 천장 교환. Pure, so every sequence of edits can be walked in a test.
//
// The server stores New in two tables: on the record's pulled copies and on the period's exchanges,
// once per student and period. The form keeps both as they were stored and shows the student's New
// as one value. An edit of the student puts New on the copy 94.1 names (the front pulled copy, else
// the first exchange); a student nobody touched is sent as stored, wherever its New is.

/** The New of the record's pulled copies by student, and of each period's exchanges by student. */
export type NewMarks = {
  pulled: ReadonlyMap<number, boolean>;
  exchanges: ReadonlyMap<number, ReadonlyMap<number, boolean>>;
};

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
  exchanges: ReadonlyMap<number, readonly { id: number; isNew: boolean }[]>,
): NewMarks {
  const marks = new Map<number, boolean>();
  for (const each of pulled)
    marks.set(each.studentId, (marks.get(each.studentId) ?? false) || each.isNew);
  const periods = new Map<number, ReadonlyMap<number, boolean>>();
  for (const [periodId, tiles] of exchanges) {
    const period = new Map<number, boolean>();
    for (const tile of tiles) period.set(tile.id, (period.get(tile.id) ?? false) || tile.isNew);
    periods.set(periodId, period);
  }
  return { pulled: marks, exchanges: periods };
}

const count = (ids: readonly number[], studentId: number) =>
  ids.filter((id) => id === studentId).length;
const pulledOf = (marks: NewMarks, view: NewView, studentId: number) =>
  view.held.includes(studentId) && (marks.pulled.get(studentId) ?? false);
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
  const period = new Map(marks.exchanges.get(view.periodId) ?? []);
  const held = view.held.includes(studentId);
  const exchanged = view.exchanged.includes(studentId);
  const now = newOf(marks, view, studentId);
  switch (action.kind) {
    case 'addPulled':
      // The student's first pulled copy takes the exchange's New, or the default.
      if (held) return marks;
      pulled.set(studentId, exchanged ? now : action.fallback);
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
      // The last exchange gone: a pulled copy keeps the student's New.
      if (count(view.exchanged, studentId) !== 1) return marks;
      if (held) pulled.set(studentId, now);
      break;
    case 'toggle':
      // On: the front pulled copy takes it (94.1), else the exchange. Off: off on both.
      if (held) pulled.set(studentId, action.isNew);
      // The period keeps it too: its stored exchanges come back when a period change drops the edits.
      period.set(studentId, action.isNew && !(held && view.named));
      break;
  }
  return { pulled, exchanges: new Map(marks.exchanges).set(view.periodId, period) };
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
