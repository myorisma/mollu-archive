import { describe, expect, it } from 'vitest';
import { type CellMark, foundCounts, solve, type TreasureRound } from './treasure';

const MAX = { maxStates: 1_000_000 };

function round(rows: number, cols: number, items: TreasureRound['items'], rotate = false) {
  return { rows, cols, items, rotate };
}

/**
 * Lone rectangles of one item's marks in that item's shape: the found items, which a layout must
 * hold exactly there (written apart from the module).
 */
function foundRects(r: TreasureRound, marks: CellMark[]) {
  const id = new Map(
    marks.flatMap((m) => (m.kind === 'item' ? [[m.r * r.cols + m.c, m.id]] : [])) as [
      number,
      string,
    ][],
  );
  const done = new Set<number>();
  const out: string[] = [];
  for (const [start, which] of id) {
    if (done.has(start)) continue;
    const part = [start];
    done.add(start);
    for (let k = 0; k < part.length; k++) {
      const y = Math.floor(part[k] / r.cols);
      const x = part[k] % r.cols;
      for (const [ny, nx] of [
        [y - 1, x],
        [y + 1, x],
        [y, x - 1],
        [y, x + 1],
      ]) {
        const n = ny * r.cols + nx;
        if (
          ny >= 0 &&
          nx >= 0 &&
          ny < r.rows &&
          nx < r.cols &&
          !done.has(n) &&
          id.get(n) === which
        ) {
          done.add(n);
          part.push(n);
        }
      }
    }
    const ys = part.map((i) => Math.floor(i / r.cols));
    const xs = part.map((i) => i % r.cols);
    const h = Math.max(...ys) - Math.min(...ys) + 1;
    const w = Math.max(...xs) - Math.min(...xs) + 1;
    const it = r.items.find((q) => q.id === which);
    if (
      it &&
      part.length === w * h &&
      ((w === it.w && h === it.h) || (r.rotate && w === it.h && h === it.w))
    )
      out.push(`${which}:${part.sort((a, b) => a - b).join(',')}`);
  }
  return out;
}

/** A brute-force count, written apart from the module: every set of placements, by type. */
function brute(r: TreasureRound, marks: CellMark[]) {
  const shapes = r.items.map((it) => {
    const s = [[it.w, it.h]];
    if (r.rotate && it.w !== it.h) s.push([it.h, it.w]);
    const out: number[][] = [];
    for (const [w, h] of s)
      for (let y = 0; y + h <= r.rows; y++)
        for (let x = 0; x + w <= r.cols; x++) {
          const cells: number[] = [];
          for (let dy = 0; dy < h; dy++)
            for (let dx = 0; dx < w; dx++) cells.push((y + dy) * r.cols + x + dx);
          out.push(cells);
        }
    return out;
  });
  const owner: (string | null)[] = Array(r.rows * r.cols).fill(null);
  const cover = Array(r.rows * r.cols).fill(0);
  const coverBy: Record<string, number[]> = Object.fromEntries(
    r.items.map((it) => [it.id, Array(r.rows * r.cols).fill(0)]),
  );
  const rects = foundRects(r, marks);
  const placed: string[] = [];
  let total = 0;
  const ok = () =>
    marks.every((m) => {
      const o = owner[m.r * r.cols + m.c];
      return m.kind === 'empty' ? o === null : m.kind === 'hit' ? o !== null : o === m.id;
    });
  const go = (t: number, left: number, from: number) => {
    if (t === r.items.length) {
      if (ok() && rects.every((g) => placed.includes(g))) {
        total++;
        owner.forEach((o, i) => {
          if (o) {
            cover[i]++;
            coverBy[o][i]++;
          }
        });
      }
      return;
    }
    if (left === 0) return go(t + 1, r.items[t + 1]?.count ?? 0, 0);
    for (let p = from; p < shapes[t].length; p++) {
      const cells = shapes[t][p];
      if (cells.some((i) => owner[i] !== null)) continue;
      for (const i of cells) owner[i] = r.items[t].id;
      placed.push(`${r.items[t].id}:${[...cells].sort((a, b) => a - b).join(',')}`);
      go(t, left - 1, p + 1);
      placed.pop();
      for (const i of cells) owner[i] = null;
    }
  };
  go(0, r.items[0]?.count ?? 0, 0);
  return { total, cover, coverBy };
}

function flat(grid: number[][]) {
  return grid.flat();
}

describe('solve', () => {
  it('a 1×3 board with one 1×2 item gives 50/100/50', () => {
    const res = solve(round(1, 3, [{ id: 'A', w: 2, h: 1, count: 1 }]), [], MAX);
    expect(res.status).toBe('ok');
    expect(res.total).toBe(2);
    expect(flat(res.chance)).toEqual([0.5, 1, 0.5]);
  });

  it('a mark removes the placements it rules out', () => {
    const res = solve(
      round(1, 3, [{ id: 'A', w: 2, h: 1, count: 1 }]),
      [{ r: 0, c: 0, kind: 'empty' }],
      MAX,
    );
    expect(res.total).toBe(1);
    expect(flat(res.chance)).toEqual([0, 1, 1]);
  });

  it('rotate on and off give different counts', () => {
    const items = [{ id: 'A', w: 2, h: 1, count: 1 }];
    expect(solve(round(2, 2, items, false), [], MAX).total).toBe(2);
    expect(solve(round(2, 2, items, true), [], MAX).total).toBe(4);
    // A square item does not count twice when it may turn.
    expect(solve(round(3, 3, [{ id: 'A', w: 2, h: 2, count: 1 }], true), [], MAX).total).toBe(4);
  });

  it('counts same-type items once per set (two 1×1 on 2×2 is C(4,2))', () => {
    expect(solve(round(2, 2, [{ id: 'A', w: 1, h: 1, count: 2 }]), [], MAX).total).toBe(6);
  });

  it('says inconsistent when no layout fits', () => {
    expect(solve(round(1, 1, [{ id: 'A', w: 2, h: 1, count: 1 }]), [], MAX).status).toBe(
      'inconsistent',
    );
    const r = round(1, 3, [{ id: 'A', w: 2, h: 1, count: 1 }]);
    expect(solve(r, [{ r: 0, c: 1, kind: 'empty' }], MAX).status).toBe('inconsistent');
  });

  it('every counted layout covers a hit mark', () => {
    const r = round(3, 3, [{ id: 'A', w: 1, h: 2, count: 1 }], true);
    const res = solve(r, [{ r: 0, c: 0, kind: 'hit' }], MAX);
    expect(res.total).toBe(2);
    expect(res.chance[0][0]).toBe(1);
  });

  it('an item mark fixes the cell to that item', () => {
    const r = round(1, 4, [
      { id: 'A', w: 2, h: 1, count: 1 },
      { id: 'B', w: 1, h: 1, count: 1 },
    ]);
    const res = solve(r, [{ r: 0, c: 0, kind: 'item', id: 'B' }], MAX);
    // B at 0, A at 1–2 or 2–3.
    expect(res.total).toBe(2);
    expect(flat(res.chanceByItem.B)).toEqual([1, 0, 0, 0]);
    expect(flat(res.chanceByItem.A)).toEqual([0, 0.5, 1, 0.5]);
  });

  it('per-type chances sum to the cell chance; chances sum to the treasure cells left', () => {
    const r = round(
      4,
      3,
      [
        { id: 'A', w: 2, h: 1, count: 2 },
        { id: 'B', w: 1, h: 1, count: 1 },
      ],
      true,
    );
    const marks: CellMark[] = [
      { r: 1, c: 1, kind: 'empty' },
      { r: 0, c: 0, kind: 'hit' },
    ];
    const res = solve(r, marks, MAX);
    let open = 0;
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 3; x++) {
        const s = res.chanceByItem.A[y][x] + res.chanceByItem.B[y][x];
        expect(s).toBeCloseTo(res.chance[y][x], 12);
        if (!marks.some((m) => m.r === y && m.c === x)) open += res.chance[y][x];
      }
    expect(open).toBeCloseTo(5 - 1, 10);
  });

  it('equals a brute-force count, per cell and per type, on random boards up to 4×4', () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let k = 0; k < 200; k++) {
      const rows = 1 + rand(4);
      const cols = 1 + rand(4);
      const kinds = 1 + rand(3);
      const items = Array.from({ length: kinds }, (_, t) => ({
        id: 'ABC'[t],
        w: 1 + rand(3),
        h: 1 + rand(2),
        count: 1 + rand(2),
      }));
      const r = round(rows, cols, items, rand(2) === 1);
      const marks: CellMark[] = [];
      for (let m = rand(6); m > 0; m--) {
        const y = rand(rows);
        const x = rand(cols);
        if (marks.some((q) => q.r === y && q.c === x)) continue;
        const pick = rand(3);
        marks.push(
          pick === 0
            ? { r: y, c: x, kind: 'empty' }
            : pick === 1
              ? { r: y, c: x, kind: 'hit' }
              : { r: y, c: x, kind: 'item', id: items[rand(kinds)].id },
        );
      }
      const want = brute(r, marks);
      const res = solve(r, marks, MAX);
      expect(res.total).toBe(want.total);
      if (want.total === 0) {
        expect(res.status).toBe('inconsistent');
        continue;
      }
      expect(res.status).toBe('ok');
      flat(res.chance).forEach((p, i) => {
        expect(p).toBeCloseTo(want.cover[i] / want.total, 12);
      });
      for (const it of items)
        flat(res.chanceByItem[it.id]).forEach((p, i) => {
          expect(p).toBeCloseTo(want.coverBy[it.id][i] / want.total, 12);
        });
    }
  });

  it('places a found item where it was marked, and counts only the ones left', () => {
    // A 1×2 ×2 on 1×5; cells 2 and 3 found as one A: the other A can only lie on cells 4–5.
    const r = round(1, 5, [{ id: 'A', w: 2, h: 1, count: 2 }]);
    const res = solve(
      r,
      [
        { r: 0, c: 1, kind: 'item', id: 'A' },
        { r: 0, c: 2, kind: 'item', id: 'A' },
      ],
      MAX,
    );
    expect(res.itemsLeft).toEqual({ A: 1 });
    expect(res.total).toBe(1);
    expect(flat(res.chance)).toEqual([0, 1, 1, 1, 1]);
    // The same as the brute force, rotated on a 2×3 board too.
    const r2 = round(2, 3, [{ id: 'A', w: 2, h: 1, count: 2 }], true);
    const marks: CellMark[] = [
      { r: 0, c: 0, kind: 'item', id: 'A' },
      { r: 0, c: 1, kind: 'item', id: 'A' },
    ];
    expect(solve(r2, marks, MAX).total).toBe(brute(r2, marks).total);
    expect(brute(r2, marks).total).toBe(3);
  });

  it('says inconsistent when more items are found than there are', () => {
    const r = round(1, 4, [{ id: 'A', w: 1, h: 1, count: 1 }]);
    const marks: CellMark[] = [
      { r: 0, c: 0, kind: 'item', id: 'A' },
      { r: 0, c: 2, kind: 'item', id: 'A' },
    ];
    expect(solve(r, marks, MAX).status).toBe('inconsistent');
  });

  it('answers a 9 × 9 board with four item types in time', () => {
    const r = round(
      9,
      9,
      [
        { id: 'A', w: 2, h: 3, count: 1 },
        { id: 'B', w: 2, h: 2, count: 2 },
        { id: 'C', w: 1, h: 2, count: 3 },
        { id: 'D', w: 1, h: 3, count: 2 },
      ],
      true,
    );
    const t0 = performance.now();
    const res = solve(r, [], MAX);
    const ms = performance.now() - t0;
    expect(['ok', 'tooBig']).toContain(res.status);
    expect(ms).toBeLessThan(1500);
  });

  it('answers a 9 × 5 board with three item types exactly and fast', () => {
    const r = round(
      9,
      5,
      [
        { id: 'A', w: 2, h: 3, count: 1 },
        { id: 'B', w: 2, h: 2, count: 2 },
        { id: 'C', w: 1, h: 2, count: 3 },
      ],
      true,
    );
    const t0 = performance.now();
    const res = solve(r, [], MAX);
    const ms = performance.now() - t0;
    expect(res.status).toBe('ok');
    expect(res.total).toBeGreaterThan(1e7);
    expect(Number.isSafeInteger(res.total)).toBe(true);
    // 300 ms on the dev PC (92.5); loose here, since tests share the CPU.
    expect(ms).toBeLessThan(1500);
    // The same board turned on its side counts the same.
    const side = solve(
      round(
        5,
        9,
        r.items.map((it) => ({ ...it, w: it.h, h: it.w })),
        true,
      ),
      [],
      MAX,
    );
    expect(side.total).toBe(res.total);
  });

  it('is tooBig past maxStates', () => {
    const r = round(
      9,
      5,
      [
        { id: 'A', w: 2, h: 3, count: 1 },
        { id: 'B', w: 2, h: 2, count: 2 },
      ],
      true,
    );
    const res = solve(r, [], { maxStates: 50 });
    expect(res.status).toBe('tooBig');
    expect(res.chance).toEqual([]);
  });

  it('is tooBig on a count past 2^53, never a wrong number', () => {
    // C(81, 40) layouts of forty 1×1 items is about 2e23.
    const res = solve(round(9, 9, [{ id: 'A', w: 1, h: 1, count: 40 }]), [], MAX);
    expect(res.status).toBe('tooBig');
  });
});

describe('foundCounts', () => {
  it('counts an item whose whole shape is marked with its id', () => {
    const items = [
      { id: 'A', w: 2, h: 1, count: 2 },
      { id: 'B', w: 1, h: 1, count: 1 },
    ];
    const marks: CellMark[] = [
      { r: 0, c: 0, kind: 'item', id: 'A' },
      { r: 0, c: 1, kind: 'item', id: 'A' },
      { r: 2, c: 0, kind: 'item', id: 'A' },
    ];
    expect(foundCounts({ rows: 3, cols: 3, items, rotate: false }, marks)).toEqual({ A: 1, B: 0 });
  });
});
