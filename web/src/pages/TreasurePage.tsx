import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router';
import { type EventDetail, fetchEvent, fetchEvents } from '../api';
import { Dropdown } from '../components/Dropdown';
import { useGameButton } from '../components/GameButton';
import { IgField } from '../components/IgField';
import { usePicture } from '../components/StudentFace';
import { Tag } from '../components/Tag';
import { eventTitle, treasurePath } from '../events';
import { objectOf } from '../tactic/particles';
import { type CellMark, type SolveResult, solve } from '../treasure';
import {
  groupOf,
  lastRound,
  presetRound,
  roundLabel,
  TREASURE_PRESETS,
  type TreasurePreset,
  treasureWord,
} from '../treasurePresets';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * `/stories/events/{eventId}/treasure`, 보물찾기 시뮬레이터 (direction.md 92.2, 92.6): the visitor
 * picks an event with a preset and a round, whose preset sets the board and the treasures (never
 * typed), puts each treasure found on the board by its shape, marks the empty cells, and sees per
 * open cell the share of layouts that cover it; the highest cells are yellow with a ★. A treasure
 * may always lie turned. Nothing is saved. The requests: the event, for its name and its treasure
 * pictures (spec 8 `treasures`), and the event list, for the other events' names.
 */

const LETTERS = 'ABCD';
const MAX_STATES = 1_000_000;

type Item = {
  index: number;
  letter: string;
  word: string;
  /** Whether the preset names it; without a name the size is its word (861). */
  named: boolean;
  w: number;
  h: number;
  count: number;
  boardUrl: string | null;
  iconUrl: string | null;
};

/** A treasure put on the board: its item, its top-left cell and whether it lies turned. */
type Placed = { item: number; r: number; c: number; turned: boolean };
type Chosen = number | 'hit' | null;

/** A whole number in [0, max], else null. */
function whole(text: string, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n <= max ? n : null;
}

function place(r: number, c: number) {
  return `${r + 1}줄 ${c + 1}칸`;
}

function shapeOf(item: { w: number; h: number }, turned: boolean) {
  return turned ? { w: item.h, h: item.w } : { w: item.w, h: item.h };
}

/** 「방수 핸드폰 케이스, 3칸, 5줄 4칸부터 가로」 (92.6). */
function placedName(item: Item, p: Placed) {
  const { w, h } = shapeOf(item, p.turned);
  const way = w > h ? ' 가로' : w < h ? ' 세로' : '';
  return `${item.word}, ${w * h}칸, ${place(p.r, p.c)}부터${way}`;
}

export function TreasurePage({ preset }: { preset: TreasurePreset }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const navigate = useNavigate();
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [names, setNames] = useState<Map<number, string | null>>(new Map());
  const [round, setRound] = useState(1);
  const [tickets, setTickets] = useState('');
  const [marks, setMarks] = useState<Map<number, 'empty' | 'hit'>>(new Map());
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [turned, setTurned] = useState(false);
  /** What the last turn or refused placement said, for the live line; any other step clears it. */
  const [note, setNote] = useState('');
  /** Counts refusals, so the same refusal twice writes the live line anew and is read again. */
  const [refusals, setRefusals] = useState(0);
  const [chosen, pick] = useState<Chosen>(null);
  /** A new choice, a let-go included, clears the note, so the same words are read again. */
  function setChosen(next: Chosen) {
    pick(next);
    setNote('');
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchEvent(preset.eventId, controller.signal).then(
      (event) => setDetail(event),
      () => {}, // The name reads "이벤트 {ID}" and every treasure shows its letter.
    );
    fetchEvents(controller.signal).then(
      ({ events }) => setNames(new Map(events.map((e) => [e.eventId, e.name ?? null]))),
      () => {},
    );
    return () => controller.abort();
  }, [preset.eventId]);

  const nameOf = (eventId: number) =>
    eventTitle({
      eventId,
      name: detail?.eventId === eventId ? detail.name : (names.get(eventId) ?? null),
    });
  const name = nameOf(preset.eventId);
  // A preset outside the list (the tests' made-up ones) still names itself in the dropdown.
  const events = TREASURE_PRESETS.some((p) => p.eventId === preset.eventId)
    ? TREASURE_PRESETS
    : [preset, ...TREASURE_PRESETS];

  const last = lastRound(preset);
  const group = groupOf(preset, round);
  const items: Item[] = group.items.map((it, index) => {
    const picture = detail?.treasures?.find((t) => t.width === it.w && t.height === it.h);
    const word = treasureWord(preset, it);
    return {
      index,
      letter: LETTERS[index],
      word,
      named: preset.names?.[`${it.w}x${it.h}`] !== undefined,
      ...it,
      boardUrl: picture?.boardUrl ?? null,
      iconUrl: picture?.iconUrl ?? null,
    };
  });
  const placedOf = (index: number) => placed.filter((p) => p.item === index).length;

  // The solver sees the placed treasures as cells no other treasure covers, with their counts
  // taken off (so two touching treasures of one kind stay two).
  const base = presetRound(preset, group);
  const counted = {
    ...base,
    items: base.items.map((it, index) => ({ ...it, count: it.count - placedOf(index) })),
  };
  const owner = new Map<number, Placed>();
  for (const p of placed) {
    const { w, h } = shapeOf(items[p.item], p.turned);
    for (let r = p.r; r < p.r + h; r++)
      for (let c = p.c; c < p.c + w; c++) owner.set(r * preset.cols + c, p);
  }
  const live: CellMark[] = [];
  for (const [i, kind] of marks)
    live.push({ r: Math.floor(i / preset.cols), c: i % preset.cols, kind });
  for (const i of owner.keys())
    live.push({ r: Math.floor(i / preset.cols), c: i % preset.cols, kind: 'empty' });
  const key = JSON.stringify([counted, live]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: [key] carries the round and the marks
  const result = useMemo(() => solve(counted, live, { maxStates: MAX_STATES }), [key]);

  function clearBoard() {
    setMarks(new Map());
    setPlaced([]);
    setNote('');
  }

  /** Turns the chosen treasure, saying which way it now lies (a square one says nothing). */
  function turn() {
    const next = !turned;
    setTurned(next);
    const it = typeof chosen === 'number' ? items[chosen] : null;
    const shape = it && shapeOf(it, next);
    setNote(
      it && shape && shape.w !== shape.h
        ? `${it.word}, ${shape.w > shape.h ? '가로' : '세로'}`
        : '',
    );
  }

  function startRound(next: number) {
    setRound(next);
    clearBoard();
    setChosen(null);
    setTurned(false);
  }

  const next = useGameButton('sub', { small: true });
  const opened = marks.size + owner.size;
  const ticketsTotal = whole(tickets, 999);
  const said = statusText(result, ticketsTotal, opened);
  const best = bestCells(result, preset.rows, preset.cols, (i) => !marks.has(i) && !owner.has(i));
  const bestLine =
    best.cells.length > 0
      ? `가장 높은 칸 ${best.cells.length}곳: ${best.cells
          .map((i) => place(Math.floor(i / preset.cols), i % preset.cols))
          .join(', ')} (${best.pct}%)`
      : '';

  return (
    <div className="tr-page">
      <title>{`보물찾기 시뮬레이터 · ${name} · 몰루 아카이브`}</title>
      <div className="tr-title">
        <h1 ref={heading} tabIndex={-1}>
          보물찾기 시뮬레이터
        </h1>
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      <div className="tr-controls">
        <div className="tr-pick is-event">
          <Dropdown
            label="이벤트"
            value={preset.eventId}
            options={events.map((p) => {
              const label = nameOf(p.eventId);
              return { value: p.eventId, label, drawn: <FitName name={label} /> };
            })}
            onChange={(id) => {
              if (id !== null && id !== preset.eventId) navigate(treasurePath(id));
            }}
          />
        </div>
        <div className="tr-pick is-round">
          <Dropdown
            label="회차"
            value={round}
            options={Array.from({ length: last }, (_, k) => ({
              value: k + 1,
              label: roundLabel(preset, k + 1),
            }))}
            onChange={(r) => {
              if (r !== null) startRound(r);
            }}
          />
        </div>
        <button type="button" {...next} onClick={() => startRound(Math.min(last, round + 1))}>
          다음 회차 ›
        </button>
        <div className="tr-controls-end">
          <label className="tr-ticket" htmlFor="tr-tickets">
            티켓
          </label>
          <IgField
            id="tr-tickets"
            className="tr-num"
            inputMode="numeric"
            placeholder="선택"
            value={tickets}
            onChange={(e) => setTickets(e.target.value)}
          />
          <button type="button" className="text-action" onClick={clearBoard}>
            처음부터
          </button>
        </div>
      </div>
      <p className="visually-hidden" role="status">
        <span key={refusals}>
          {[said.line, said.problem, note, bestLine].filter(Boolean).join('. ')}
        </span>
      </p>
      <div className="tr-cols">
        <section className="surface tr-board-sec" aria-label="판">
          <div className="tr-head">
            {/* Each part whole on its line; at a narrow width the next part goes under (92.6). */}
            <p className="tr-status-line">
              {said.parts.map((part, k) => (
                <span key={part.split(' ')[1]}>
                  {k > 0 && ', '}
                  <span className="tr-status-part">{part}</span>
                </span>
              ))}
            </p>
            <p className="tr-assume">모든 배치가 같은 확률이라고 가정합니다.</p>
          </div>
          {said.problem && <p className="hint error">{said.problem}</p>}
          <Board
            preset={preset}
            items={items}
            marks={marks}
            placed={placed}
            owner={owner}
            result={result}
            best={best.cells}
            chosen={chosen}
            turned={turned}
            onMark={(i, mark) => {
              setNote('');
              setMarks((old) => {
                const nextMarks = new Map(old);
                if (mark) nextMarks.set(i, mark);
                else nextMarks.delete(i);
                return nextMarks;
              });
            }}
            onPlace={(p) => {
              // A treasure may go over the cells marked ?: it is what was found there.
              const { w, h } = shapeOf(items[p.item], p.turned);
              setMarks((old) => {
                const nextMarks = new Map(old);
                for (let r = p.r; r < p.r + h; r++)
                  for (let c = p.c; c < p.c + w; c++) nextMarks.delete(r * preset.cols + c);
                return nextMarks;
              });
              setPlaced((old) => [...old, p]);
              setNote('');
            }}
            onTakeOff={(p) => {
              setPlaced((old) => old.filter((o) => o !== p));
              setNote('');
            }}
            onRefuse={(r, c) => {
              setNote(`${place(r, c)}에는 놓을 수 없습니다`);
              setRefusals((n) => n + 1);
            }}
            onTurn={turn}
            onLetGo={() => setChosen(null)}
          />
          <Hint chosen={chosen} items={items} />
          <p className="tr-assume is-under">모든 배치가 같은 확률이라고 가정합니다.</p>
          <ul className="tr-legend">
            <li>
              <span className="tr-sw is-none" aria-hidden="true" />빈 칸
            </li>
            <li>
              <span className="tr-sw is-low" aria-hidden="true" />
              낮음
            </li>
            <li>
              <span className="tr-sw is-high" aria-hidden="true" />
              높음
            </li>
            <li>
              <span className="tr-sw is-best" aria-hidden="true" />
              가장 높은 칸
            </li>
          </ul>
        </section>
        <section className="surface tr-side" aria-labelledby="tr-side-title">
          <h2 id="tr-side-title">보물</h2>
          <ul className="tr-tiles">
            {items.map((it) => {
              const left = it.count - placedOf(it.index);
              const on = chosen === it.index;
              const size = `${it.w}×${it.h}`;
              return (
                <li
                  key={`${round}-${it.index}`}
                  className={`tr-tile${on ? ' is-on' : ''}${left === 0 ? ' is-done' : ''}`}
                >
                  <button
                    type="button"
                    className="tr-tile-main"
                    aria-pressed={on}
                    onClick={() => {
                      setChosen(on ? null : it.index);
                      if (!on) setTurned(false);
                    }}
                  >
                    <TileFace item={it} />
                    <span className="tr-tile-text">
                      {/* Without a name, its word (「3×2 보물」) in the name's place (92.6). */}
                      <span
                        className={`tr-tile-name${it.word.length >= 9 ? ' is-long' : ''}`}
                        title={it.word}
                      >
                        {it.word}
                      </span>{' '}
                      <span className="tr-tile-meta">
                        {it.named ? `${size} · ` : ''}남은 {left}/{it.count}개
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tr-turn"
                    aria-label={`${it.word} 돌리기`}
                    onClick={turn}
                  >
                    <span aria-hidden="true">↻</span>
                  </button>
                </li>
              );
            })}
            <li className={`tr-tile${chosen === 'hit' ? ' is-on' : ''}`}>
              <button
                type="button"
                className="tr-tile-main"
                aria-pressed={chosen === 'hit'}
                onClick={() => setChosen(chosen === 'hit' ? null : 'hit')}
              >
                <span className="tr-tile-face is-q" aria-hidden="true">
                  ?
                </span>
                <span className="tr-tile-text">
                  <span className="tr-tile-name">모양 모름</span>
                  <span className="tr-tile-meta">어느 보물인지 모를 때</span>
                </span>
              </button>
            </li>
          </ul>
          <p className="tr-plain">
            하나를 고르면 판에 모양째 놓입니다. 다시 누르면 고르기를 풉니다.
          </p>
        </section>
      </div>
    </div>
  );
}

/** A picture as the box's ground (--pic), so it can be laid out and turned by the style file. */
const picStyle = (src: string) => ({ '--pic': `url(${JSON.stringify(src)})` }) as CSSProperties;

/** Where a treasure sits on the layer (the grid lines are 1-based). */
const boxStyle = (r: number, c: number, w: number, h: number) =>
  ({ '--r': r + 1, '--c': c + 1, '--w': w, '--h': h }) as CSSProperties;

/**
 * An event name in the event dropdown, the box and the list alike (92.6, rules 6): one step down
 * when it is wider than its room, measured by its drawn width; only when that still does not fit,
 * cut with 「…」 and the whole name in its title. It stays one line; a new width measures again.
 */
function FitName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [step, setStep] = useState(0);
  /** Bumped by a new width or the font arriving: measures again from the full size. */
  const [pass, setPass] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every step, pass and name measures again
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && step < 2 && el.scrollWidth > el.clientWidth) setStep(step + 1);
  }, [step, pass, name]);
  useEffect(() => {
    let live = true;
    const again = () => {
      if (!live) return;
      setStep(0);
      setPass((n) => n + 1);
    };
    window.addEventListener('resize', again);
    document.fonts?.ready.then(again);
    return () => {
      live = false;
      window.removeEventListener('resize', again);
    };
  }, []);
  return (
    <span
      ref={ref}
      className={['tr-fit', step > 0 && 'is-small', step > 1 && 'is-cut'].filter(Boolean).join(' ')}
      title={step > 1 ? name : undefined}
    >
      {name}
    </span>
  );
}

/** The small picture of a tile; with none, or once it fails, the letter in its place (92.6). */
function TileFace({ item }: { item: Item }) {
  const src = usePicture(item.iconUrl, 'background');
  return (
    <span className={src ? 'tr-tile-face' : 'tr-tile-face is-letter'} aria-hidden="true">
      {src ? <span className="tr-pic" style={picStyle(src)} /> : item.letter}
    </span>
  );
}

function Hint({ chosen, items }: { chosen: Chosen; items: Item[] }) {
  if (typeof chosen === 'number')
    return (
      <p className="tr-hint">
        {objectOf(items[chosen].word)} 놓을 곳을 누르세요.{' '}
        <span className="tr-fine">
          <kbd>R</kbd> 또는 ↻로 돌립니다.
        </span>
        <span className="tr-coarse">↻로 돌립니다.</span> 놓인 보물을 다시 누르면 뺍니다.
      </p>
    );
  if (chosen === 'hit')
    return <p className="tr-hint">보물이 나온 칸을 누르면 ?로 표시합니다. 다시 누르면 지웁니다.</p>;
  return (
    <p className="tr-hint">
      보물을 고르지 않고 칸을 누르면 빈 칸으로 표시합니다. 다시 누르면 지웁니다.
    </p>
  );
}

type Said = { parts: string[]; line: string; problem: string | null };

function statusText(result: SolveResult, tickets: number | null, opened: number): Said {
  const left = Object.values(result.itemsLeft).reduce((s, n) => s + n, 0);
  const parts = [`남은 보물 ${left}개`, `남은 칸 ${result.cellsLeft}개`];
  if (tickets !== null) parts.push(`남은 티켓 ${Math.max(0, tickets - opened)}장`);
  const problem =
    result.status === 'tooBig'
      ? '칸이나 보물이 너무 많아 계산할 수 없습니다.'
      : result.status === 'inconsistent'
        ? '배치할 수 없습니다. 입력을 확인해 주세요.'
        : null;
  return { parts, line: parts.join(', '), problem };
}

/** The open cells with the board's highest shown %, ties all (92.6 R1), and the highest chance. */
function bestCells(
  result: SolveResult,
  rows: number,
  cols: number,
  open: (i: number) => boolean,
): { cells: number[]; pct: number; max: number } {
  if (result.status !== 'ok') return { cells: [], pct: 0, max: 0 };
  let max = 0;
  let pct = 0;
  for (let i = 0; i < rows * cols; i++) {
    if (!open(i)) continue;
    const p = result.chance[Math.floor(i / cols)][i % cols];
    max = Math.max(max, p);
    pct = Math.max(pct, Math.round(p * 100));
  }
  if (pct === 0) return { cells: [], pct, max };
  const cells: number[] = [];
  for (let i = 0; i < rows * cols; i++)
    if (open(i) && Math.round(result.chance[Math.floor(i / cols)][i % cols] * 100) === pct)
      cells.push(i);
  return { cells, pct, max };
}

function Board({
  preset,
  items,
  marks,
  placed,
  owner,
  result,
  best,
  chosen,
  turned,
  onMark,
  onPlace,
  onTakeOff,
  onRefuse,
  onTurn,
  onLetGo,
}: {
  preset: TreasurePreset;
  items: Item[];
  marks: Map<number, 'empty' | 'hit'>;
  placed: Placed[];
  owner: Map<number, Placed>;
  result: SolveResult;
  best: number[];
  chosen: Chosen;
  turned: boolean;
  onMark: (i: number, mark: 'empty' | 'hit' | null) => void;
  onPlace: (p: Placed) => void;
  onTakeOff: (p: Placed) => void;
  onRefuse: (r: number, c: number) => void;
  onTurn: () => void;
  onLetGo: () => void;
}) {
  const { rows, cols } = preset;
  const [focus, setFocus] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  /** The pointer of the press under way, and the preview before it moved with the press. */
  const press = useRef<{ type: string; before: number | null }>({ type: '', before: null });
  const ok = result.status === 'ok';
  const item = typeof chosen === 'number' ? items[chosen] : null;
  const left = item ? item.count - placed.filter((p) => p.item === item.index).length : 0;
  const shape = item ? shapeOf(item, turned) : null;
  const previewing = item !== null && left > 0 && preview !== null && shape !== null;
  const max = ok
    ? Math.max(
        0,
        ...Array.from({ length: rows * cols }, (_, i) =>
          marks.has(i) || owner.has(i) ? 0 : result.chance[Math.floor(i / cols)][i % cols],
        ),
      )
    : 0;

  // A new choice (a new round lets the old one go) starts without a preview.
  const [shownFor, setShownFor] = useState(chosen);
  if (shownFor !== chosen) {
    setShownFor(chosen);
    setPreview(null);
  }

  // R turns the chosen treasure and Escape lets it go, wherever the focus is (92.6), not inside a
  // field, a list or a dialog, nor while a dialog is open, nor when something else took the key.
  // R is the letter r or ㄱ, or the R key when the layout writes no Latin letter there (a Korean
  // input source says "Process"; a Dvorak layout's p is not R). A held R turns once.
  const holding = chosen !== null;
  useEffect(() => {
    if (!holding) return;
    function onKey(e: globalThis.KeyboardEvent) {
      const target = e.target;
      const r =
        e.key === 'r' ||
        e.key === 'R' ||
        e.key === 'ㄱ' ||
        (e.code === 'KeyR' && !/^[a-z]$/i.test(e.key));
      if (!r && e.key !== 'Escape') return;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        document.querySelector('dialog[open]') ||
        (target instanceof Element &&
          target.closest('input, textarea, dialog, [role="combobox"], [role="listbox"]'))
      )
        return;
      if (r && e.repeat) return;
      e.preventDefault();
      if (r) onTurn();
      else {
        onLetGo();
        setPreview(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [holding, onTurn, onLetGo]);

  function fits(r: number, c: number, w: number, h: number) {
    if (r + h > rows || c + w > cols) return false;
    for (let y = r; y < r + h; y++)
      for (let x = c; x < c + w; x++) {
        const i = y * cols + x;
        if (marks.get(i) === 'empty' || owner.has(i)) return false;
      }
    return true;
  }

  function inside(anchor: number, i: number) {
    if (!shape) return false;
    const ar = Math.floor(anchor / cols);
    const ac = anchor % cols;
    const r = Math.floor(i / cols);
    const c = i % cols;
    return r >= ar && r < ar + shape.h && c >= ac && c < ac + shape.w;
  }

  function tryPlace(anchor: number) {
    if (!item || !shape || left === 0) return;
    const r = Math.floor(anchor / cols);
    const c = anchor % cols;
    if (!fits(r, c, shape.w, shape.h)) {
      onRefuse(r, c);
      return;
    }
    onPlace({ item: item.index, r, c, turned });
    setPreview(null);
  }

  function pressCell(e: MouseEvent, i: number) {
    const on = owner.get(i);
    if (on) {
      onTakeOff(on);
      return;
    }
    if (chosen === 'hit') {
      onMark(i, marks.get(i) === 'hit' ? null : 'hit');
      return;
    }
    if (item) {
      if (left === 0) return;
      // Touch and pen: the first tap shows the preview, a tap inside one that fits places it, any
      // other tap moves it (92.6).
      const touch = e.detail !== 0 && press.current.type !== 'mouse';
      if (touch) {
        const before = press.current.before;
        if (
          before !== null &&
          inside(before, i) &&
          shape &&
          fits(Math.floor(before / cols), before % cols, shape.w, shape.h)
        )
          tryPlace(before);
        else setPreview(i);
        return;
      }
      tryPlace(i);
      return;
    }
    onMark(i, marks.has(i) ? null : 'empty');
  }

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

  const at = Math.min(focus, rows * cols - 1);
  let box: { r: number; c: number; w: number; h: number; bad: boolean } | null = null;
  if (previewing && shape && preview !== null) {
    const r = Math.floor(preview / cols);
    const c = preview % cols;
    box = {
      r,
      c,
      w: Math.min(shape.w, cols - c),
      h: Math.min(shape.h, rows - r),
      bad: !fits(r, c, shape.w, shape.h),
    };
  }

  return (
    <div
      className="tr-board-wrap"
      style={{ '--cols': cols, '--rows': rows } as CSSProperties}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setPreview(null);
      }}
    >
      <div className="tr-board">
        {Array.from({ length: rows * cols }, (_, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const m = marks.get(i);
          const on = owner.get(i);
          const p = ok ? result.chance[r][c] : 0;
          const isBest = best.includes(i);
          let cls = 'tr-cell';
          let label = place(r, c);
          let face = null;
          if (on) {
            cls += ' is-under';
            label += `, ${placedName(items[on.item], on)}`;
          } else if (m === 'empty') {
            cls += ' is-empty';
            face = '—';
            label += ', 빈 칸';
          } else if (m === 'hit') {
            cls += ' is-hit';
            face = '?';
            label += ', 보물 (모양 모름)';
          } else if (ok) {
            const pct = Math.round(p * 100);
            cls += isBest ? ' is-open is-best' : ' is-open';
            face = (
              <>
                <span className="tr-pct">
                  {pct}
                  <small>%</small>
                </span>
                {isBest && (
                  <span className="tr-star" aria-hidden="true">
                    ★
                  </span>
                )}
              </>
            );
            label += `, ${pct}%${isBest ? ', 가장 높은 칸' : ''}`;
          }
          const tint = ok && !m && !on && max > 0 ? Math.round((p / max) * 24) : 0;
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
              aria-label={label}
              onFocus={() => {
                setFocus(i);
                if (item) setPreview(i);
              }}
              onPointerDown={(e) => {
                press.current = { type: e.pointerType, before: preview };
              }}
              onPointerEnter={(e: PointerEvent) => {
                if (e.pointerType === 'mouse' && item) setPreview(i);
              }}
              onKeyDown={(e) => move(e, i)}
              onClick={(e) => pressCell(e, i)}
            >
              {face}
            </button>
          );
        })}
      </div>
      <div className="tr-layer" aria-hidden="true">
        {placed.map((p) => {
          const it = items[p.item];
          const { w, h } = shapeOf(it, p.turned);
          return (
            <span
              key={`${p.item}-${p.r}-${p.c}`}
              className={`tr-placed${p.turned ? ' is-turned' : ''}`}
              style={boxStyle(p.r, p.c, w, h)}
            >
              <BoardPicture item={it} />
            </span>
          );
        })}
        {box && item && (
          <span
            className={`tr-ghost${box.bad ? ' is-bad' : ''}${turned ? ' is-turned' : ''}`}
            style={boxStyle(box.r, box.c, box.w, box.h)}
          >
            <BoardPicture item={item} />
          </span>
        )}
      </div>
    </div>
  );
}

/** The board picture, turned with its treasure by the box's class; with none, the letter. */
function BoardPicture({ item }: { item: Item }) {
  const src = usePicture(item.boardUrl, 'background');
  if (src) return <span className="tr-pic" style={picStyle(src)} />;
  return <span className="tr-letter">{item.letter}</span>;
}
