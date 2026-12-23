/**
 * The 보물찾기 simulator's counter (direction.md 92.1): the exact number of layouts of a round's
 * items on its board that fit the marks, and per cell (and per item type) the share of those
 * layouts that cover it. Every layout weighs the same (assumption F8, spec 14 item 84).
 *
 * Method: a memoised profile (broken-line) scan. Cells are read row by row along the board's
 * short side; at each cell the state is the cells ahead already covered (a bit mask) and the
 * count left per item type. A free cell either stays empty or is the top-left cell of a new item.
 * `completions` counts the ways to finish from a state; a forward pass then adds
 * ways-to-reach × completions to each cell an item covers.
 */

export type TreasureItem = { id: string; w: number; h: number; count: number };
export type TreasureRound = {
  rows: number;
  cols: number;
  items: TreasureItem[];
  rotate: boolean;
  tickets?: number;
};
export type CellMark =
  | { r: number; c: number; kind: 'empty' }
  | { r: number; c: number; kind: 'hit' } // a treasure cell, shape unknown
  | { r: number; c: number; kind: 'item'; id: string };

export type SolveResult = {
  status: 'ok' | 'inconsistent' | 'tooBig';
  total: number;
  /** [row][col] share of layouts covering the cell; empty unless `ok`. */
  chance: number[][];
  chanceByItem: Record<string, number[][]>;
  itemsLeft: Record<string, number>;
  cellsLeft: number;
};

const MAX = Number.MAX_SAFE_INTEGER;
/** Mask bits kept in a 31-bit int, so `|`, `&` and `>>>` stay exact. */
const MASK_BITS = 30;

class TooBig extends Error {}

/**
 * The found items: each lone rectangle of cells marked with one id, of that item's shape, as cell
 * indexes (row * cols + col). The solver places them as they are.
 */
function foundGroups(round: TreasureRound, marks: CellMark[]): { id: string; cells: number[] }[] {
  const at = new Map<number, string>();
  for (const m of marks) if (m.kind === 'item') at.set(m.r * round.cols + m.c, m.id);
  const seen = new Set<number>();
  const out: { id: string; cells: number[] }[] = [];
  // shortcut: a found item is a lone rectangle of its marks; two found items of one type that
  // touch read as one unknown group (no item found, each cell only fixed to the type). Revisit if
  // users mark such boards.
  for (const [start, id] of at) {
    if (seen.has(start)) continue;
    const group: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const i = stack.pop() as number;
      group.push(i);
      const r = Math.floor(i / round.cols);
      const c = i % round.cols;
      for (const [nr, nc] of [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ]) {
        const n = nr * round.cols + nc;
        if (
          nr < 0 ||
          nc < 0 ||
          nr >= round.rows ||
          nc >= round.cols ||
          seen.has(n) ||
          at.get(n) !== id
        )
          continue;
        seen.add(n);
        stack.push(n);
      }
    }
    const rs = group.map((i) => Math.floor(i / round.cols));
    const cs = group.map((i) => i % round.cols);
    const h = Math.max(...rs) - Math.min(...rs) + 1;
    const w = Math.max(...cs) - Math.min(...cs) + 1;
    const it = round.items.find((x) => x.id === id);
    if (!it || group.length !== w * h) continue;
    if ((w === it.w && h === it.h) || (round.rotate && w === it.h && h === it.w))
      out.push({ id, cells: group });
  }
  return out;
}

/** Items whose whole shape is marked with their id, per type. */
export function foundCounts(round: TreasureRound, marks: CellMark[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of round.items) out[it.id] = 0;
  for (const g of foundGroups(round, marks)) out[g.id]++;
  return out;
}

export function solve(
  round: TreasureRound,
  marks: CellMark[],
  opts: { maxStates: number },
): SolveResult {
  const groups = foundGroups(round, marks);
  const found = foundCounts(round, marks);
  const itemsLeft: Record<string, number> = {};
  for (const it of round.items) itemsLeft[it.id] = Math.max(0, it.count - found[it.id]);
  const cellsLeft =
    round.rows * round.cols - new Set(marks.map((m) => m.r * round.cols + m.c)).size;
  const fail = (status: 'inconsistent' | 'tooBig', total = 0): SolveResult => ({
    status,
    total,
    chance: [],
    chanceByItem: {},
    itemsLeft,
    cellsLeft,
  });

  // Scan along the short side: turn the board when it is wider than tall.
  const turn = round.cols > round.rows;
  const R = turn ? round.cols : round.rows;
  const W = turn ? round.rows : round.cols;
  const N = R * W;
  if (round.items.some((it) => found[it.id] > it.count)) return fail('inconsistent');
  // The found items stand where they were marked; the counter places only the ones left.
  const items = round.items
    .map((it) => ({ ...it, count: it.count - found[it.id] }))
    .filter((it) => it.count > 0);
  const T = items.length;

  const scan = (r: number, c: number) => (turn ? c * W + r : r * W + c);
  // Mark per scanned cell: -1 none, -2 empty, -3 hit, -5 a found item's, else the item type index
  // (-4: an id with none left to place).
  const mark = new Int32Array(N).fill(-1);
  for (const m of marks) {
    const i = scan(m.r, m.c);
    mark[i] =
      m.kind === 'empty' ? -2 : m.kind === 'hit' ? -3 : items.findIndex((it) => it.id === m.id);
    if (mark[i] === -1) mark[i] = -4;
  }
  const foundAt = new Map<number, string>();
  for (const g of groups)
    for (const k of g.cells) {
      const i = scan(Math.floor(k / round.cols), k % round.cols);
      mark[i] = -5;
      foundAt.set(i, g.id);
    }
  /** A cell no new item has to cover. */
  const mayStayOpen = (i: number) => mark[i] === -1 || mark[i] === -2 || mark[i] === -5;

  // Shapes per type in scan space: [w, h, bit mask from its top-left cell, cell offsets].
  type Shape = { w: number; h: number; bits: number; cells: number[] };
  const shapes: Shape[][] = [];
  let span = 1;
  for (const it of items) {
    const sizes = [turn ? [it.h, it.w] : [it.w, it.h]];
    if (round.rotate && it.w !== it.h) sizes.push([sizes[0][1], sizes[0][0]]);
    const list: Shape[] = [];
    for (const [w, h] of sizes) {
      if (w > W || h > R) continue;
      const cells: number[] = [];
      for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) cells.push(dr * W + dc);
      span = Math.max(span, (h - 1) * W + w);
      list.push({ w, h, bits: 0, cells });
    }
    shapes.push(list);
  }
  if (span > MASK_BITS) return fail('tooBig');
  for (const list of shapes)
    for (const s of list) s.bits = s.cells.reduce((b, o) => b | (1 << o), 0);

  // Counts left, mixed radix; key per position = mask * radix + counts.
  const radixOf: number[] = [];
  let radix = 1;
  for (const it of items) {
    radixOf.push(radix);
    radix *= it.count + 1;
  }
  if (2 ** MASK_BITS * radix > MAX) return fail('tooBig');
  const full = items.reduce((k, it, t) => k + it.count * radixOf[t], 0);

  const memo: Map<number, number>[] = Array.from({ length: N + 1 }, () => new Map());
  let states = 0;

  /** Whether type t's shape fits with its top-left at cell i, given the covered mask. */
  const fits = (i: number, mask: number, t: number, s: Shape) => {
    if ((i % W) + s.w > W || Math.floor(i / W) + s.h > R || (mask & s.bits) !== 0) return false;
    for (const o of s.cells) {
      const m = mark[i + o];
      if (m === -2 || m === -4 || m === -5 || (m >= 0 && m !== t)) return false;
    }
    return true;
  };

  const completions = (i: number, mask: number, cnt: number): number => {
    if (i === N) return cnt === 0 ? 1 : 0;
    const key = mask * radix + cnt;
    const hit = memo[i].get(key);
    if (hit !== undefined) return hit;
    if (++states > opts.maxStates) throw new TooBig();
    let sum = 0;
    if (mask & 1) sum = completions(i + 1, mask >>> 1, cnt);
    else {
      if (mayStayOpen(i)) sum = completions(i + 1, mask >>> 1, cnt);
      for (let t = 0; t < T; t++) {
        if (Math.floor(cnt / radixOf[t]) % (items[t].count + 1) === 0) continue;
        for (const s of shapes[t]) {
          if (!fits(i, mask, t, s)) continue;
          sum += completions(i + 1, (mask | s.bits) >>> 1, cnt - radixOf[t]);
          if (sum > MAX) throw new TooBig();
        }
      }
    }
    memo[i].set(key, sum);
    return sum;
  };

  let total: number;
  try {
    total = completions(0, 0, full);
  } catch (e) {
    if (e instanceof TooBig) return fail('tooBig');
    throw e;
  }
  if (total === 0) return fail('inconsistent');

  const after = (i: number, key: number) =>
    i === N ? (key === 0 ? 1 : 0) : (memo[i].get(key) ?? 0);

  // Forward pass over the states that lead to a layout.
  const cover = items.map(() => new Float64Array(N));
  let layer = new Map<number, number>([[full, 1]]);
  for (let i = 0; i < N; i++) {
    const next = new Map<number, number>();
    const add = (key: number, ways: number) => {
      const v = (next.get(key) ?? 0) + ways;
      if (v > MAX) throw new Error('unreachable: ways past a safe total');
      next.set(key, v);
    };
    for (const [key, ways] of layer) {
      const mask = Math.floor(key / radix);
      const cnt = key % radix;
      if (mask & 1) {
        add((mask >>> 1) * radix + cnt, ways);
        continue;
      }
      if (mayStayOpen(i) && after(i + 1, (mask >>> 1) * radix + cnt) > 0)
        add((mask >>> 1) * radix + cnt, ways);
      for (let t = 0; t < T; t++) {
        if (Math.floor(cnt / radixOf[t]) % (items[t].count + 1) === 0) continue;
        for (const s of shapes[t]) {
          if (!fits(i, mask, t, s)) continue;
          const to = ((mask | s.bits) >>> 1) * radix + cnt - radixOf[t];
          const rest = after(i + 1, to);
          if (rest === 0) continue;
          // ways × rest ≤ total ≤ 2^53, so the product is exact.
          const n = ways * rest;
          for (const o of s.cells) cover[t][i + o] += n;
          add(to, ways);
        }
      }
    }
    layer = next;
  }

  const grid = (vals: (i: number) => number) =>
    Array.from({ length: round.rows }, (_, r) =>
      Array.from({ length: round.cols }, (_, c) => vals(scan(r, c))),
    );
  const chanceByItem: Record<string, number[][]> = {};
  for (const it of round.items) {
    const t = items.findIndex((x) => x.id === it.id);
    chanceByItem[it.id] = grid((i) =>
      foundAt.has(i) ? (foundAt.get(i) === it.id ? 1 : 0) : t < 0 ? 0 : cover[t][i] / total,
    );
  }
  const chance = grid((i) => (foundAt.has(i) ? 1 : cover.reduce((s, c) => s + c[i], 0) / total));
  return { status: 'ok', total, chance, chanceByItem, itemsLeft, cellsLeft };
}
