import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useGameButton } from '../components/GameButton';
import { IgField } from '../components/IgField';
import { Tag } from '../components/Tag';
import { type CellMark, type SolveResult, solve, type TreasureRound } from '../treasure';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * 보물찾기 시뮬레이터, the manual board (direction.md 92.3): the visitor types the board and the
 * items, marks the opened cells, and sees per open cell the share of layouts that cover it.
 * Nothing is saved and nothing is fetched.
 */

/** Board sides 1–9 (AI pick: the rounds seen are 9 × 5; 92.5 checks the fit up to 9 columns). */
const MAX_SIDE = 9;
/** Four item kinds, one per tag tone with a white letter (AI pick: the rounds seen have three). */
const MAX_ITEMS = 4;
const LETTERS = 'ABCD';
const MAX_STATES = 1_000_000;

type ItemRow = { key: number; w: string; h: string; count: string };
type Mark = { kind: 'empty' } | { kind: 'hit' } | { kind: 'item'; key: number };

/** A whole number in [min, max], else null. */
function whole(text: string, max: number, min = 1): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

/** Typed but not a number in range: the field shows its error. */
function wrong(text: string, max: number, min = 1) {
  return text.trim() !== '' && whole(text, max, min) === null;
}

export function TreasurePage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const colsField = useRef<HTMLInputElement>(null);
  const [cols, setCols] = useState('');
  const [rows, setRows] = useState('');
  const [items, setItems] = useState<ItemRow[]>([]);
  const [nextKey, setNextKey] = useState(0);
  const [rotate, setRotate] = useState(false);
  const [tickets, setTickets] = useState('');
  const [marks, setMarks] = useState<Map<number, Mark>>(new Map());

  const C = whole(cols, MAX_SIDE);
  const R = whole(rows, MAX_SIDE);
  const ready = items
    .map((it, index) => ({
      key: it.key,
      index,
      letter: LETTERS[index],
      w: whole(it.w, MAX_SIDE),
      h: whole(it.h, MAX_SIDE),
      count: whole(it.count, 99),
    }))
    .filter((it): it is Ready => Boolean(it.w && it.h && it.count));
  const board = C && R && ready.length > 0 ? { C, R } : null;

  const round: TreasureRound | null = board && {
    rows: board.R,
    cols: board.C,
    rotate,
    items: ready.map((it) => ({ id: String(it.key), w: it.w, h: it.h, count: it.count })),
  };
  // Marks outside the board or on a removed item are left out, not dropped, so they come back.
  const live: CellMark[] = [];
  if (board)
    for (const [i, m] of marks) {
      const r = Math.floor(i / MAX_SIDE);
      const c = i % MAX_SIDE;
      if (r >= board.R || c >= board.C) continue;
      if (m.kind === 'item') {
        if (ready.some((it) => it.key === m.key))
          live.push({ r, c, kind: 'item', id: String(m.key) });
      } else live.push({ r, c, kind: m.kind });
    }
  const key = JSON.stringify([round, live]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: [key] carries round and live
  const result = useMemo(
    () => (round ? solve(round, live, { maxStates: MAX_STATES }) : null),
    [key],
  );

  const reset = useGameButton('sub', { small: true });
  const add = useGameButton('sub', { small: true, className: 'tr-add' });

  function setMark(i: number, mark: Mark | null) {
    setMarks((old) => {
      const next = new Map(old);
      if (mark) next.set(i, mark);
      else next.delete(i);
      return next;
    });
  }

  const ticketsTotal = whole(tickets, 999, 0);
  const opened = live.length;
  const sizeWrong = wrong(cols, MAX_SIDE) || wrong(rows, MAX_SIDE);
  const said = board && result ? statusText(result, ready, ticketsTotal, opened) : null;

  return (
    <div className="tr-page">
      <title>보물찾기 시뮬레이터 · 몰루 아카이브</title>
      <div className="tr-title">
        <h1 ref={heading} tabIndex={-1}>
          보물찾기 시뮬레이터
        </h1>
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      <p className="tr-lead">
        판 크기와 보물을 적고 연 칸을 표시하면, 남은 칸마다 보물이 있을 확률을 보여 줍니다. 저장하지
        않습니다.
      </p>
      <p className="visually-hidden" role="status">
        {said ? [said.line, said.problem].filter(Boolean).join('. ') : ''}
      </p>
      <div className={board ? 'tr-cols' : 'tr-cols is-empty'}>
        <section className="surface tr-setup" aria-labelledby="tr-setup-title">
          <h2 id="tr-setup-title">판 설정</h2>
          <div className="tr-size">
            <NumField
              id="tr-cols"
              label="가로"
              value={cols}
              onChange={setCols}
              placeholder="칸 수"
              inputRef={colsField}
              invalid={wrong(cols, MAX_SIDE)}
              describedBy="tr-size-hint"
            />
            <span className="tr-times" aria-hidden="true">
              ×
            </span>
            <NumField
              id="tr-rows"
              label="세로"
              value={rows}
              onChange={setRows}
              placeholder="줄 수"
              invalid={wrong(rows, MAX_SIDE)}
              describedBy="tr-size-hint"
            />
          </div>
          <p className={sizeWrong ? 'hint error' : 'hint'} id="tr-size-hint">
            가로와 세로는 1에서 {MAX_SIDE}까지의 숫자로 적어 주세요.
          </p>
          <h3 className="tr-h3">보물</h3>
          {items.length === 0 ? (
            <p className="hint tr-none">아직 보물이 없습니다. 크기와 개수를 적어 추가해 주세요.</p>
          ) : (
            <ul className="tr-items">
              {items.map((it, index) => {
                const letter = LETTERS[index];
                const bad = wrong(it.w, MAX_SIDE) || wrong(it.h, MAX_SIDE) || wrong(it.count, 99);
                const hint = `tr-item-hint-${it.key}`;
                const edit = (patch: Partial<ItemRow>) =>
                  setItems((old) => old.map((x) => (x.key === it.key ? { ...x, ...patch } : x)));
                return (
                  <li key={it.key} className="tr-item">
                    <div className="tr-item-head">
                      <Swatch index={index} letter={letter} />
                      <span className="tr-item-name">보물 {letter}</span>
                      <button
                        type="button"
                        className="text-action tr-remove"
                        aria-label={`보물 ${letter} 빼기`}
                        onClick={() => setItems((old) => old.filter((x) => x.key !== it.key))}
                      >
                        빼기
                      </button>
                    </div>
                    <div className="tr-size">
                      <NumField
                        id={`tr-w-${it.key}`}
                        label="가로"
                        value={it.w}
                        onChange={(w) => edit({ w })}
                        named={`보물 ${letter} 가로`}
                        invalid={wrong(it.w, MAX_SIDE)}
                        describedBy={bad ? hint : undefined}
                      />
                      <span className="tr-times" aria-hidden="true">
                        ×
                      </span>
                      <NumField
                        id={`tr-h-${it.key}`}
                        label="세로"
                        value={it.h}
                        onChange={(h) => edit({ h })}
                        named={`보물 ${letter} 세로`}
                        invalid={wrong(it.h, MAX_SIDE)}
                        describedBy={bad ? hint : undefined}
                      />
                      <NumField
                        id={`tr-n-${it.key}`}
                        label="개수"
                        value={it.count}
                        onChange={(count) => edit({ count })}
                        named={`보물 ${letter} 개수`}
                        invalid={wrong(it.count, 99)}
                        describedBy={bad ? hint : undefined}
                      />
                    </div>
                    {bad && (
                      <p className="hint error" id={hint}>
                        가로와 세로는 1에서 {MAX_SIDE}까지, 개수는 1에서 99까지의 숫자로 적어
                        주세요.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {items.length < MAX_ITEMS && (
            <button
              type="button"
              {...add}
              onClick={() => {
                setItems((old) => [...old, { key: nextKey, w: '', h: '', count: '1' }]);
                setNextKey((k) => k + 1);
              }}
            >
              + 보물 추가
            </button>
          )}
          <label className="check tr-rotate">
            <input type="checkbox" checked={rotate} onChange={(e) => setRotate(e.target.checked)} />
            보물을 돌려 놓을 수 있음
          </label>
          <div className="field tr-tickets">
            <label htmlFor="tr-tickets">티켓 (선택)</label>
            <IgField
              id="tr-tickets"
              className="tr-num is-wide"
              inputMode="numeric"
              value={tickets}
              onChange={(e) => setTickets(e.target.value)}
              aria-describedby="tr-tickets-hint"
            />
            <p className="hint" id="tr-tickets-hint">
              칸을 하나 열 때마다 남은 티켓이 1장 줄어듭니다.
            </p>
          </div>
          <div className="tr-reset">
            <button
              type="button"
              {...reset}
              onClick={() => setMarks(new Map())}
              aria-describedby="tr-reset-hint"
            >
              처음부터
            </button>
            <p className="hint" id="tr-reset-hint">
              표시한 칸만 지웁니다. 설정은 그대로입니다.
            </p>
          </div>
        </section>
        <section className="surface tr-board-sec" aria-labelledby="tr-board-title">
          <h2 id="tr-board-title">판</h2>
          {board && round && result ? (
            <>
              {said && <Status said={said} />}
              <Board
                rows={board.R}
                cols={board.C}
                marks={marks}
                items={ready}
                result={result}
                setMark={setMark}
              />
              <p className="hint tr-board-hint">
                칸을 누르면 빈 칸인지, 어떤 보물인지 고를 수 있습니다.
              </p>
              <Legend items={ready} />
            </>
          ) : (
            <div className="tr-empty">
              <p className="tr-empty-line">판 크기와 보물을 적으면 여기에 판이 나타납니다.</p>
              <p className="hint">가로, 세로, 보물 하나씩만 적어도 확률을 볼 수 있습니다.</p>
              <button
                type="button"
                className="text-action"
                onClick={() => colsField.current?.focus()}
              >
                판 크기 적기
              </button>
            </div>
          )}
          <p className="tr-assume">모든 배치가 같은 확률이라고 가정합니다.</p>
        </section>
        {board && result && (
          <section className="surface tr-side" aria-labelledby="tr-side-title">
            <h2 id="tr-side-title">남은 것</h2>
            {said && <Status said={said} />}
            {result.status === 'ok' && (
              <Best
                result={result}
                items={ready}
                open={(r, c) => !live.some((m) => m.r === r && m.c === c)}
              />
            )}
            <Legend items={ready} />
          </section>
        )}
      </div>
    </div>
  );
}

function NumField({
  id,
  label,
  value,
  onChange,
  placeholder,
  named,
  inputRef,
  invalid,
  describedBy,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** The full name where the visible label is short ("보물 A 가로"). */
  named?: string;
  inputRef?: Ref<HTMLInputElement>;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <IgField
        ref={inputRef}
        id={id}
        className="tr-num"
        inputMode="numeric"
        value={value}
        placeholder={placeholder}
        aria-label={named}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Swatch({ index, letter, small }: { index: number; letter: string; small?: boolean }) {
  return (
    <span className={`tr-swatch is-k${index}${small ? ' is-small' : ''}`} aria-hidden="true">
      {letter}
    </span>
  );
}

/** An item typed in full; [index] is its row in the setup, which picks its colour. */
type Ready = { key: number; index: number; letter: string; w: number; h: number; count: number };
type Said = { line: string; problem: string | null };

function statusText(
  result: SolveResult,
  items: Ready[],
  tickets: number | null,
  opened: number,
): Said {
  const left = items.reduce((s, it) => s + (result.itemsLeft[String(it.key)] ?? 0), 0);
  const parts = [`남은 보물 ${left}개`, `남은 칸 ${result.cellsLeft}개`];
  if (tickets !== null) parts.push(`남은 티켓 ${Math.max(0, tickets - opened)}장`);
  const problem =
    result.status === 'tooBig'
      ? '칸이나 보물이 너무 많아 계산할 수 없습니다.'
      : result.status === 'inconsistent'
        ? '배치할 수 없습니다. 입력을 확인해 주세요.'
        : null;
  return { line: parts.join(', '), problem };
}

/** The status as shown; the page's one hidden role="status" line reads it out. */
function Status({ said }: { said: Said }) {
  return (
    <div className="tr-status">
      <p className="tr-status-line">{said.line}</p>
      {said.problem && <p className="hint error">{said.problem}</p>}
    </div>
  );
}

function Legend({ items }: { items: Ready[] }) {
  return (
    <ul className="tr-legend">
      {items.map((it) => (
        <li key={it.key}>
          <Swatch index={it.index} letter={it.letter} small />
          보물 {it.letter} {it.w}×{it.h}
        </li>
      ))}
      <li>
        <span className="tr-swatch is-q is-small" aria-hidden="true">
          ?
        </span>
        모양 모름
      </li>
      <li>
        <span className="tr-swatch is-none is-small" aria-hidden="true">
          —
        </span>
        빈 칸
      </li>
      <li>
        <span className="tr-top-sample" aria-hidden="true" />
        추천
      </li>
      <li>
        낮음 <span className="tr-scale" aria-hidden="true" /> 높음
      </li>
    </ul>
  );
}

function place(r: number, c: number) {
  return `${r + 1}줄 ${c + 1}칸`;
}

/** Per item, the open cell most likely to hold it. */
function Best({
  result,
  items,
  open,
}: {
  result: SolveResult;
  items: Ready[];
  /** Whether the cell is not marked yet. */
  open: (r: number, c: number) => boolean;
}) {
  return (
    <>
      <h3 className="tr-h3">보물별로 가장 높은 칸</h3>
      <ul className="tr-best">
        {items.map((it) => {
          const grid = result.chanceByItem[String(it.key)];
          let b: { r: number; c: number; p: number } | null = null;
          for (const [r, row] of (grid ?? []).entries())
            for (const [c, p] of row.entries())
              if (p > 0 && open(r, c) && (!b || p > b.p)) b = { r, c, p };
          return (
            <li key={it.key}>
              <Swatch index={it.index} letter={it.letter} small />
              <span className="tr-best-name">보물 {it.letter}</span>
              <span className="tr-best-at">{b ? place(b.r, b.c) : '—'}</span>
              <span className="tr-best-p">{b ? `${Math.round(b.p * 100)}%` : ''}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Board({
  rows,
  cols,
  marks,
  items,
  result,
  setMark,
}: {
  rows: number;
  cols: number;
  marks: Map<number, Mark>;
  items: Ready[];
  result: SolveResult;
  setMark: (i: number, mark: Mark | null) => void;
}) {
  const [focus, setFocus] = useState(0);
  const [menu, setMenu] = useState<number | null>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);
  const ok = result.status === 'ok';
  const markAt = (r: number, c: number) => {
    const m = marks.get(r * MAX_SIDE + c);
    return m?.kind === 'item' && !items.some((it) => it.key === m.key) ? undefined : m;
  };

  // The top open cell (its % is highest; the fill scales to it).
  let top: { r: number; c: number; p: number } | null = null;
  if (ok)
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const p = result.chance[r][c];
        if (!markAt(r, c) && p > 0 && (!top || p > top.p)) top = { r, c, p };
      }
  const max = (top as { p: number } | null)?.p ?? 0;

  const at = Math.min(focus, rows * cols - 1);

  useEffect(() => {
    if (menu !== null) menuRef.current?.querySelector('button')?.focus();
  }, [menu]);

  function move(e: KeyboardEvent, i: number) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const to =
      e.key === 'ArrowRight'
        ? r * cols + Math.min(cols - 1, c + 1)
        : e.key === 'ArrowLeft'
          ? r * cols + Math.max(0, c - 1)
          : e.key === 'ArrowDown'
            ? Math.min(rows - 1, r + 1) * cols + c
            : e.key === 'ArrowUp'
              ? Math.max(0, r - 1) * cols + c
              : null;
    if (to === null) return;
    e.preventDefault();
    setFocus(to);
    cells.current[to]?.focus();
  }

  function pick(mark: Mark | null) {
    if (menu === null) return;
    setMark(Math.floor(menu / cols) * MAX_SIDE + (menu % cols), mark);
    close(menu);
  }

  function close(i: number) {
    setMenu(null);
    cells.current[i]?.focus();
  }

  const menuCell = menu !== null ? { r: Math.floor(menu / cols), c: menu % cols } : null;

  return (
    <div className="tr-board-wrap" style={{ '--cols': cols, '--rows': rows } as CSSProperties}>
      <div className="tr-board">
        {Array.from({ length: rows * cols }, (_, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const m = markAt(r, c);
          const p = ok ? result.chance[r][c] : 0;
          const isTop = !m && top?.r === r && top?.c === c;
          const index = m?.kind === 'item' ? items.findIndex((it) => it.key === m.key) : -1;
          let cls = 'tr-cell';
          let face: ReactNode = null;
          let name = place(r, c);
          if (m?.kind === 'empty') {
            cls += ' is-empty';
            face = '—';
            name += ', 빈 칸';
          } else if (m?.kind === 'hit') {
            cls += ' is-hit';
            face = '?';
            name += ', 보물 (모양 모름)';
          } else if (m?.kind === 'item') {
            cls += ` is-item is-k${items[index].index}`;
            face = items[index].letter;
            name += `, 보물 ${items[index].letter}`;
          } else if (ok) {
            const pct = Math.round(p * 100);
            cls += isTop ? ' is-open is-top' : ' is-open';
            face = (
              <>
                <span className="tr-pct">
                  {pct}
                  <small>%</small>
                </span>
                {isTop && <span className="tr-top-word">추천</span>}
              </>
            );
            name += `, ${pct}%${isTop ? ', 추천' : ''}`;
          }
          if (menu === i) cls += ' is-menu';
          const tint = ok && !m && max > 0 ? Math.round((p / max) * 24) : 0;
          return (
            <button
              key={place(r, c)}
              type="button"
              ref={(el) => {
                cells.current[i] = el;
              }}
              className={cls}
              style={{ '--tint': `${tint}%` } as CSSProperties}
              tabIndex={i === at ? 0 : -1}
              aria-label={name}
              aria-haspopup="menu"
              aria-expanded={menu === i}
              onFocus={() => setFocus(i)}
              onKeyDown={(e) => move(e, i)}
              onClick={() => setMenu(menu === i ? null : i)}
            >
              <span className="tr-face">{face}</span>
            </button>
          );
        })}
      </div>
      {menu !== null && menuCell && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={place(menuCell.r, menuCell.c)}
          className="tr-menu"
          style={{ '--r': menuCell.r, '--c': menuCell.c } as CSSProperties}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close(menu);
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const list = [...(menuRef.current?.querySelectorAll('button') ?? [])];
              const k = list.indexOf(document.activeElement as HTMLButtonElement);
              list[(k + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
            }
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setMenu(null);
          }}
        >
          <p className="tr-menu-title" aria-hidden="true">
            {place(menuCell.r, menuCell.c)}
          </p>
          <MenuItem onPick={() => pick({ kind: 'empty' })}>
            <span className="tr-swatch is-none is-small" aria-hidden="true">
              —
            </span>
            빈 칸
          </MenuItem>
          <MenuItem onPick={() => pick({ kind: 'hit' })}>
            <span className="tr-swatch is-q is-small" aria-hidden="true">
              ?
            </span>
            보물 (모양 모름)
          </MenuItem>
          {items.map((it) => (
            <MenuItem key={it.key} onPick={() => pick({ kind: 'item', key: it.key })}>
              <Swatch index={it.index} letter={it.letter} small />
              보물 {it.letter}
            </MenuItem>
          ))}
          <MenuItem clear off={!markAt(menuCell.r, menuCell.c)} onPick={() => pick(null)}>
            지우기
          </MenuItem>
        </div>
      )}
    </div>
  );
}

function MenuItem({
  children,
  onPick,
  clear,
  off,
}: {
  children: ReactNode;
  onPick: () => void;
  clear?: boolean;
  off?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={clear ? 'tr-menu-item is-clear' : 'tr-menu-item'}
      aria-disabled={off || undefined}
      onClick={() => {
        if (!off) onPick();
      }}
    >
      {children}
    </button>
  );
}
