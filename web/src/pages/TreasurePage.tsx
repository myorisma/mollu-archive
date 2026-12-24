import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fetchEvents } from '../api';
import { Dropdown } from '../components/Dropdown';
import { useGameButton } from '../components/GameButton';
import { IgField } from '../components/IgField';
import { Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { eventTitle } from '../events';
import { type CellMark, type SolveResult, solve } from '../treasure';
import { groupLabel, presetRound, TREASURE_PRESETS, type TreasurePreset } from '../treasurePresets';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * 보물찾기 시뮬레이터 (direction.md 92.2, 92.3): the visitor picks an event and a group of rounds,
 * whose preset sets the board and the treasures (never typed), marks the opened cells, and sees
 * per open cell the share of layouts that cover it. A treasure may always lie turned. Nothing is
 * saved; the one request is the event list, for the events' names.
 */

/** Marks are kept by row * MAX_SIDE + column (the boards are at most 9 wide). */
const MAX_SIDE = 9;
const LETTERS = 'ABCD';
const MAX_STATES = 1_000_000;

type Mark = { kind: 'empty' } | { kind: 'hit' } | { kind: 'item'; key: number };

/** A whole number in [min, max], else null. */
function whole(text: string, max: number, min = 1): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

export function TreasurePage({
  presets = TREASURE_PRESETS,
}: {
  /** The tests give made-up presets. */
  presets?: TreasurePreset[];
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [eventId, setEventId] = useState<number | null>(presets[0]?.eventId ?? null);
  const [groupIndex, setGroupIndex] = useState(0);
  const [names, setNames] = useState<Map<number, string>>(new Map());
  const [tickets, setTickets] = useState('');
  const [marks, setMarks] = useState<Map<number, Mark>>(new Map());

  useEffect(() => {
    const controller = new AbortController();
    fetchEvents(controller.signal).then(
      ({ events }) => setNames(new Map(events.map((e) => [e.eventId, eventTitle(e)]))),
      () => {}, // The picker keeps "이벤트 {ID}".
    );
    return () => controller.abort();
  }, []);

  const preset = presets.find((p) => p.eventId === eventId) ?? null;
  const group = preset?.groups[groupIndex] ?? null;
  const round = preset && group ? presetRound(preset, group) : null;
  const ready: Ready[] = (group?.items ?? []).map((it, index) => ({
    key: index,
    index,
    letter: LETTERS[index],
    ...it,
  }));
  const board = round ? { C: round.cols, R: round.rows } : null;

  const live: CellMark[] = [];
  if (board)
    for (const [i, m] of marks) {
      const r = Math.floor(i / MAX_SIDE);
      const c = i % MAX_SIDE;
      if (r >= board.R || c >= board.C) continue;
      if (m.kind === 'item') live.push({ r, c, kind: 'item', id: String(m.key) });
      else live.push({ r, c, kind: m.kind });
    }
  const key = JSON.stringify([round, live]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: [key] carries round and live
  const result = useMemo(
    () => (round ? solve(round, live, { maxStates: MAX_STATES }) : null),
    [key],
  );

  const reset = useGameButton('sub', { small: true });

  function setMark(i: number, mark: Mark | null) {
    setMarks((old) => {
      const next = new Map(old);
      if (mark) next.set(i, mark);
      else next.delete(i);
      return next;
    });
  }

  /** Another board: the marks of the last one mean nothing on it. */
  function pickBoard(nextEvent: number | null, nextGroup: number) {
    setEventId(nextEvent);
    setGroupIndex(nextGroup);
    setMarks(new Map());
  }

  const ticketsTotal = whole(tickets, 999, 0);
  const opened = live.length;
  const said = board && result ? statusText(result, ready, ticketsTotal, opened) : null;
  const groups = preset?.groups ?? [];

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
        이벤트와 회차를 고르고 연 칸을 표시하면, 남은 칸마다 보물이 있을 확률을 보여 줍니다.
        저장하지 않습니다.
      </p>
      <p className="visually-hidden" role="status">
        {said ? [said.line, said.problem].filter(Boolean).join('. ') : ''}
      </p>
      <div className={board ? 'tr-cols' : 'tr-cols is-empty'}>
        <section className="surface tr-setup" aria-labelledby="tr-setup-title">
          <h2 id="tr-setup-title">판 설정</h2>
          <Dropdown
            label="이벤트"
            value={eventId}
            empty="고르지 않음"
            options={presets.map((p) => ({
              value: p.eventId,
              label: names.get(p.eventId) ?? eventTitle({ eventId: p.eventId, name: null }),
            }))}
            onChange={(value) => pickBoard(value, 0)}
          />
          {preset && (
            <>
              <h3 className="tr-h3" id="tr-round-title">
                회차
              </h3>
              <TogglePlate
                role="group"
                aria-labelledby="tr-round-title"
                parts={groups.map((g, index) => ({ value: String(index), label: groupLabel(g) }))}
                perRow={groups.length > 3 ? Math.ceil(groups.length / 2) : groups.length}
                isOn={(value) => value === String(groupIndex)}
                onPress={(value) => pickBoard(eventId, Number(value))}
              />
              <h3 className="tr-h3">보물</h3>
              <ul className="tr-items">
                {ready.map((it) => (
                  <li key={it.key} className="tr-item">
                    <Swatch index={it.index} letter={it.letter} />
                    <span className="tr-item-name">보물 {it.letter}</span>
                    <span className="tr-item-size">
                      {it.w}×{it.h}, {it.count}개
                    </span>
                  </li>
                ))}
              </ul>
              <p className="hint">
                판은 가로 {preset.cols}칸, 세로 {preset.rows}줄입니다. 보물은 돌려 놓일 수 있습니다.
              </p>
            </>
          )}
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
              표시한 칸만 지웁니다. 이벤트와 회차는 그대로입니다.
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
              <p className="tr-empty-line">이벤트를 고르면 여기에 판이 나타납니다.</p>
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
