import { Fragment, use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Difficulty } from '../../api';
import {
  barsText,
  type DifficultyStats,
  detailColumns,
  hasBossColumn,
  numberText,
  type StatRow,
  statRows,
} from '../../bossStats';
import { DIFFICULTY_GAME_WORDS, DIFFICULTY_LABELS } from '../../labels';
import { TableScroll } from '../TableScroll';
import { PairForm } from './BossShell';

/**
 * A difficulty as static text (direction.md 100): the English word for the eye, the Korean word
 * for a screen reader. In a [control] the English stays heard too, the Korean after it (100
 * "Controls").
 */
export function DifficultyWord({
  difficulty,
  control = false,
}: {
  difficulty: Difficulty;
  control?: boolean;
}) {
  return (
    <>
      <span lang="en" aria-hidden={control ? undefined : 'true'}>
        {DIFFICULTY_GAME_WORDS[difficulty]}
      </span>
      <span className="visually-hidden">{DIFFICULTY_LABELS[difficulty]}</span>
    </>
  );
}

/** "—" for the eye, "없음" for a screen reader (rules §12), here 「확인 안 됨」 (88.12). */
function Unknown({ word }: { word: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">{word}</span>
    </>
  );
}

/**
 * Whether [element]'s content box is at least [rem] wide, followed as it changes. False until
 * measured, and where there is no ResizeObserver. Measured again at once when the pair beside
 * 보스 스킬 stacks or unstacks ([PairForm]).
 */
function useWiderThan(element: HTMLElement | null, rem: number): boolean {
  const [wide, setWide] = useState(false);
  const { stacked, settled } = use(PairForm);
  // biome-ignore lint/correctness/useExhaustiveDependencies: [stacked] changes the width to measure
  useLayoutEffect(() => {
    if (!element || typeof ResizeObserver !== 'function') return;
    const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const measure = () => {
      const style = getComputedStyle(element);
      const content =
        element.clientWidth -
        Number.parseFloat(style.paddingInlineStart) -
        Number.parseFloat(style.paddingInlineEnd);
      setWide(content >= rem * root);
    };
    // Before the first paint, so a wide screen never draws the one table first.
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, rem, stacked]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: told once the form has changed
  useLayoutEffect(() => settled(), [wide]);
  return wide;
}

/**
 * Two tables go across only when each gets 28rem, with the 24px gap between (design on PR 557):
 * 2 × 28rem + 1.5rem of content. Below it, the one table.
 */
const TWO_ACROSS = 57.5;

/** The two halves of a list, the first `ceil(n / 2)` long (88.11). */
const halves = <T,>(list: readonly T[]): T[][] => {
  const cut = Math.ceil(list.length / 2);
  return [list.slice(0, cut), list.slice(cut)];
};

type Part = { stats: DifficultyStats; rows: StatRow[] };

/**
 * 능력치 (direction.md 88.11, 88.12): a row per difficulty (a row per enemy where it has several,
 * under a 보스 column), [picked]'s marked, then that difficulty's 상세 능력치. Where two 28rem
 * tables fit across ([TWO_ACROSS]) the tables go side by side, at most two across (a third wraps
 * to its own row; design on PR 557): halves for one boss, one per enemy for several. A boss whose enemies differ only by
 * terrain (페로로지라) is one boss: halves, each keeping its 보스 column. Not drawn without stats.
 */
export function BossStats({
  stats,
  picked,
}: {
  stats: readonly DifficultyStats[];
  picked: Difficulty | null;
}) {
  const [section, setSection] = useState<HTMLElement | null>(null);
  const wide = useWiderThan(section, TWO_ACROSS);
  if (stats.length === 0) return null;
  const parts: Part[] = stats.map((each) => ({ stats: each, rows: statRows(each) }));
  const several = hasBossColumn(stats);
  const chosen = stats.find((each) => each.difficulty === picked);

  const byEnemy = several && !stats.some((each) => each.enemies.some((enemy) => enemy.terrain));
  let tables: { title: string | null; parts: Part[]; who: boolean }[];
  if (!wide) tables = [{ title: null, parts, who: several }];
  else if (!byEnemy) {
    tables = halves(parts).map((half) => ({ title: null, parts: half, who: several }));
  } else {
    // One table per enemy, by its place in the difficulty (시로 then 쿠로, 88.11).
    const slots = Math.max(...parts.map((part) => part.rows.length));
    tables = Array.from({ length: slots }, (_, at) => {
      const own = parts.flatMap((part) => {
        const row = part.rows[at];
        return row ? [{ stats: part.stats, rows: [row] }] : [];
      });
      return { title: own[0]?.rows[0]?.who ?? `보스 ${at + 1}`, parts: own, who: false };
    });
  }

  return (
    <section ref={setSection} className="surface raid-stats" aria-labelledby="raid-stats-title">
      <h2 id="raid-stats-title">능력치</h2>
      <div className={wide ? 'raid-stat-pair' : undefined}>
        {tables.map((table, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: by place; the import does not promise distinct names.
          <div key={at} className="raid-stat-part">
            {table.title && <h3>{table.title}</h3>}
            <StatTable
              parts={table.parts}
              picked={picked}
              bossColumn={table.who}
              label={tables.length > 1 ? `난이도별 능력치 표 ${at + 1}` : '난이도별 능력치 표'}
            />
          </div>
        ))}
      </div>
      {chosen && <StatDetails stats={chosen} wide={wide} />}
    </section>
  );
}

/**
 * Whether the 보스 names leave the numbers no room in [table]'s scroll box (design on PR 557): the
 * column is drawn, and when its box scrolls, the names go to a line of their own above each
 * enemy's numbers; they come back once the box is as wide as the column needed.
 */
function useNamesAbove(table: HTMLTableElement | null, bossColumn: boolean): boolean {
  const [above, setAbove] = useState(false);
  const need = useRef(0);
  const { stacked, settled } = use(PairForm);
  // biome-ignore lint/correctness/useExhaustiveDependencies: [stacked] changes the box to measure
  useLayoutEffect(() => {
    const box = table?.parentElement;
    if (!bossColumn || !box || typeof ResizeObserver !== 'function') return;
    const measure = () => {
      if (!above && box.scrollWidth > box.clientWidth + 1) {
        need.current = box.scrollWidth;
        setAbove(true);
      } else if (above && box.clientWidth >= need.current) setAbove(false);
    };
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(box);
    // The table too: it can grow without the box changing (the fonts loading).
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, [table, bossColumn, above, stacked]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: told once the form has changed
  useLayoutEffect(() => settled(), [above]);
  // A measure taken in the fallback font is not the real one: measure again once the fonts load.
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => {
      if (live) setAbove(false);
    });
    return () => {
      live = false;
    };
  }, []);
  return bossColumn && above;
}

function StatTable({
  parts,
  picked,
  bossColumn,
  label,
}: {
  parts: readonly Part[];
  picked: Difficulty | null;
  bossColumn: boolean;
  label: string;
}) {
  const [element, setElement] = useState<HTMLTableElement | null>(null);
  const namesAbove = useNamesAbove(element, bossColumn);
  const column = bossColumn && !namesAbove;
  const table = (
    <table ref={setElement} className="raid-stat-table">
      <caption className="visually-hidden">난이도별 능력치</caption>
      <thead>
        <tr>
          <th scope="col">난이도</th>
          {column && (
            <th scope="col" className="stat-who">
              보스
            </th>
          )}
          <th scope="col" className="stat-level">
            레벨
          </th>
          <th scope="col">체력</th>
          <th scope="col">공격력</th>
          <th scope="col">방어력</th>
        </tr>
      </thead>
      {parts.map(({ stats, rows }) => (
        <tbody
          key={stats.difficulty}
          className={stats.difficulty === picked ? 'is-picked' : undefined}
        >
          {rows.map((row, at) => {
            const bars = barsText(row.enemy.hpBars);
            const span = rows.length * (namesAbove ? 2 : 1);
            const head = at === 0 && (
              <th scope={span > 1 ? 'rowgroup' : 'row'} rowSpan={span > 1 ? span : undefined}>
                <span className="stat-word">
                  <DifficultyWord difficulty={stats.difficulty} />
                </span>
                <span className="stat-level-line">레벨 {stats.level}</span>
                {stats.difficulty === picked && (
                  <span className="visually-hidden">, 고른 난이도</span>
                )}
              </th>
            );
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows by place; names may repeat.
              <Fragment key={at}>
                {namesAbove && (
                  <tr className="stat-name-row">
                    {head}
                    {/* 레벨, 체력, 공격력, 방어력. */}
                    <td className="stat-name" colSpan={4}>
                      <span title={row.who}>{row.who}</span>
                    </td>
                  </tr>
                )}
                <tr>
                  {!namesAbove && head}
                  {column && <td className="stat-who">{row.who}</td>}
                  <td className="stat-level">{stats.level}</td>
                  <td>
                    {numberText(row.enemy.hp)}
                    {bars && <span className="stat-bars"> ({bars})</span>}
                  </td>
                  <td>{numberText(row.enemy.attack)}</td>
                  <td>{numberText(row.enemy.defense)}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      ))}
    </table>
  );
  // Each table in its own scroll box, side by side too, as a safety net for a name or number
  // longer than a 28rem half (review r2, PR 557).
  return (
    <TableScroll className="raid-stat-scroll" label={label} sticky="thead th">
      {table}
    </TableScroll>
  );
}

/**
 * 「{WORD} 상세 능력치」 (88.12): one boss as a grid of cells, several as a table with a column
 * each: two halves side by side when [wide] and there are one or two columns, else one table (design
 * on PR 557). Not drawn while the details are missing.
 */
function StatDetails({ stats, wide }: { stats: DifficultyStats; wide: boolean }) {
  const columns = detailColumns(stats);
  if (!columns) return null;
  const title = (
    <h3 className="raid-detail-title">
      <DifficultyWord difficulty={stats.difficulty} /> 상세 능력치
    </h3>
  );
  const value = (cell: { value: string | null }) => cell.value ?? <Unknown word="확인 안 됨" />;
  const [only] = columns;
  if (columns.length === 1 && only)
    return (
      <div className="raid-details">
        {title}
        <dl className="raid-detail-grid">
          {only.cells.map((cell) => (
            <div key={cell.label}>
              <dt>{cell.label}</dt>
              <dd>{value(cell)}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  const rows = only?.cells.map((cell, at) => ({ label: cell.label, at })) ?? [];
  const table = (part: typeof rows) => (
    <table className="raid-stat-table raid-detail-table">
      <caption className="visually-hidden">상세 능력치</caption>
      <thead>
        <tr>
          <th scope="col">능력치</th>
          {columns.map((column, place) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: columns by place; names may repeat.
            <th key={place} scope="col">
              {column.who}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {part.map(({ label, at }) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            {columns.map((column, place) => {
              const cell = column.cells[at];
              // biome-ignore lint/suspicious/noArrayIndexKey: columns by place; names may repeat.
              return <td key={place}>{cell ? value(cell) : null}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="raid-details">
      {title}
      {/* Halves only for one or two enemies: three or more columns need the whole width. */}
      {wide && columns.length <= 2 ? (
        <div className="raid-stat-pair">
          {halves(rows).map((half, at) => (
            <TableScroll
              key={half[0]?.label ?? at}
              className="raid-stat-scroll"
              label={`상세 능력치 표 ${at + 1}`}
              sticky="thead th"
            >
              {table(half)}
            </TableScroll>
          ))}
        </div>
      ) : (
        <TableScroll className="raid-stat-scroll" label="상세 능력치 표" sticky="thead th">
          {table(rows)}
        </TableScroll>
      )}
    </div>
  );
}
