import { Accessibility } from '@dnd-kit/dom';
import {
  DragDropProvider,
  type DragEndEvent,
  type DragMoveEvent,
  DragOverlay,
  type DragStartEvent,
  useDraggable,
} from '@dnd-kit/react';
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Student } from '../../api';
import type { FormStudent } from '../../recruitment';
import { indexAtPoint } from '../../tactic/editor/dnd/drop';
import { movePoint, releasePoint } from '../../tactic/editor/dnd/readDrop';
import { TacticNames } from '../../tactic/names';
import { copulaOf, objectOf } from '../../tactic/particles';
import { type PickChoice, StudentSearch } from '../editor/StudentPicker';
import { pressSensors } from '../editor/stepsDrag';
import { useIcons } from '../GameIcons';
import { useFace } from '../StudentFace';
import { PortraitName, PortraitPicture } from '../StudentPortrait';
import { Tag } from '../Tag';
import { FirstMark } from './FirstMark';
import { PickUpMark } from './RecordCard';

/** The status line before a name is typed (direction.md 94.1). */
export const PICKUP_STATUS = '이 배너의 픽업 학생이에요. 다른 학생은 이름을 적어 찾아요.';

/**
 * 모집 학생 목록's chosen list and picker (direction.md 94.1; 72.3 where 94 keeps it). Above, one
 * tile per copy in the order entered, with Pick Up! on the pickup copies and the New corner on a
 * student's front copy; a press on a tile takes that copy out, and a drag moves it (94.1, from
 * 2026-12-28: the editor's drag, never a removal). Below, the tactic editor's search (`StudentSearch`): before a name is typed it
 * shows this banner's pickups; Enter adds one copy and selects the query, so Enter again adds one
 * more. Shift+Tab goes into the tiles (one roving tabindex): ← → move, N toggles New, Delete or
 * Backspace takes that copy out, Tab goes back to the box; Enter there does nothing. A status line
 * names the last change. New on a student already in 내 학생 shows a notice that never blocks.
 */
export function StarPicks({
  students,
  picks,
  owned,
  pickupIds,
  limit,
  onAdd,
  onRemove,
  onNew,
  onMove,
  savedNew = [],
}: {
  /** The picker's ★3 students, one per linked pair. */
  students: readonly Student[];
  picks: readonly FormStudent[];
  owned: ReadonlySet<number>;
  pickupIds: readonly number[];
  /** The banner's pulls (N): no more copies than that. */
  limit: number;
  onAdd: (studentId: number) => void;
  /** Takes the copy at [index] of [picks] out. */
  onRemove: (index: number) => void;
  onNew: (studentId: number, isNew: boolean) => void;
  /** Moves the copy at [from] to [to] of [picks]. */
  onMove: (from: number, to: number) => void;
  /** Students saved New on this record: owned since by its own add, so no notice on reopening. */
  savedNew?: readonly number[];
}) {
  const byId = useMemo(() => new Map(students.map((each) => [each.id, each])), [students]);
  const names = useMemo(() => new TacticNames(students, []), [students]);
  const [query, setQuery] = useState('');
  // "그대로 두기": the owned student's notice goes until its New is turned off and on again.
  const [kept, setKept] = useState<ReadonlySet<number>>(() => new Set(savedNew));
  const [said, setSaid] = useState('');
  // The roving tile.
  const [current, setCurrent] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);
  const full = picks.length >= limit;
  const nameOf = (id: number) => byId.get(id)?.name ?? '알 수 없는 학생';
  const newOf = (id: number) => picks.some((each) => each.studentId === id && each.isNew);
  const conflicts = [...new Set(picks.map((each) => each.studentId))].filter(
    (id) => newOf(id) && owned.has(id) && !kept.has(id),
  );
  const at = Math.min(current, Math.max(picks.length - 1, 0));
  // Each copy's key, so the carried tile keeps its element as it moves through the list.
  const keys = useRef({ next: 0, ids: [] as number[] }).current;
  while (keys.ids.length < picks.length) keys.ids.push(keys.next++);
  keys.ids.length = picks.length;
  // A pointer press that ended a drag is not a press (a drag never removes), however late its click
  // comes; the next pointer down clears it. A click from the keys (detail 0) always counts.
  const dragged = useRef(false);
  // The carried copy (its index in [picks]) and the place it would land, read from the pointer.
  const [carry, setCarried] = useState<{ from: number; to: number } | null>(null);
  // What the drag handlers read: they may run before React draws again.
  const carried = useRef(carry);
  const setCarry = (next: { from: number; to: number } | null) => {
    carried.current = next;
    setCarried(next);
  };
  // The copy just dropped, which settles in (4.7).
  const [settled, setSettled] = useState<number | null>(null);
  // The pointer of the last move handled, to tell a release where it was from one past it.
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  // The place of the copy just dropped, which takes the focus back: it was hidden while carried.
  const [refocus, setRefocus] = useState<number | null>(null);
  useEffect(() => {
    if (refocus === null) return;
    list.current
      ?.querySelectorAll<HTMLButtonElement>(':scope > .rr-pick > .rr-tile')
      [refocus]?.focus();
    setRefocus(null);
  }, [refocus]);

  const count = (n: number) => `${n}명`;
  /** Whether the copy at [index] is its student's front-most one. */
  const frontOf = (index: number) =>
    picks.findIndex((each) => each.studentId === picks[index].studentId) === index;

  function started(event: DragStartEvent) {
    dragged.current = true;
    const from = (event.operation.source?.data as { index: number } | undefined)?.index;
    if (from !== undefined) setCarry({ from, to: from });
  }

  /**
   * The place under the pointer among the other tiles, read from the screen as the editor's blocks
   * do (readDrop): after every tile whose middle is before the point. Over the carried tile's own
   * place it stays, which moving would only make jump; off the list it stays too.
   */
  function follow(event: DragMoveEvent) {
    const now = carried.current;
    lastPoint.current = movePoint(event);
    if (now !== null) setCarry({ ...now, to: placeAt(lastPoint.current, now) });
  }

  function placeAt(point: { x: number; y: number }, { from, to }: { from: number; to: number }) {
    if (!list.current) return to;
    const box = list.current.getBoundingClientRect();
    if (point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom) {
      return to;
    }
    const items = [...list.current.querySelectorAll<HTMLElement>(':scope > .rr-pick')];
    // By its key, not by its look: the carried tile may not be drawn as its place yet.
    const own = items.find((item) => item.dataset.pick === String(keys.ids[from]));
    const ownBox = own?.getBoundingClientRect();
    if (
      ownBox &&
      point.x >= ownBox.left &&
      point.x <= ownBox.right &&
      point.y >= ownBox.top &&
      point.y <= ownBox.bottom
    ) {
      return to;
    }
    const boxes = items.filter((item) => item !== own).map((item) => item.getBoundingClientRect());
    return indexAtPoint(boxes, point);
  }

  function moved(event: DragEndEvent) {
    dragged.current = true;
    const place = carried.current;
    if (place === null) return;
    // The library drops a move still waiting at the release (readDrop): read where it was let go.
    const at = event.canceled ? null : releasePoint(event);
    const { from } = place;
    const still = at && at.x === lastPoint.current?.x && at.y === lastPoint.current?.y;
    const to = event.canceled ? from : at && !still ? placeAt(at, place) : place.to;
    setCarry(null);
    setSettled(keys.ids[from]);
    setRefocus(to);
    if (from === to) return;
    const [key] = keys.ids.splice(from, 1);
    keys.ids.splice(to, 0, key);
    setCurrent(to);
    onMove(from, to);
    setSaid(
      `${objectOf(nameOf(picks[from].studentId))} ${to + 1}번째로 옮겼어요 · ${count(picks.length)}`,
    );
  }

  function add(studentId: number) {
    if (full) return;
    onAdd(studentId);
    setSaid(`${objectOf(nameOf(studentId))} 넣었어요 · ${count(picks.length + 1)}`);
  }

  // The focus moves before the copy goes, so it never falls to the page (QA on PR 469): to the next
  // tile, the one before for the last, or the search box for the only one.
  function remove(index: number) {
    // Not while a tile is carried: the drawn order still counts it.
    if (carried.current !== null) return;
    const id = picks[index].studentId;
    const tiles = list.current?.querySelectorAll<HTMLButtonElement>('.rr-tile') ?? [];
    if (picks.length === 1) searchBox.current?.querySelector('input')?.focus();
    else if (index === picks.length - 1) tiles[index - 1]?.focus();
    else tiles[index + 1]?.focus();
    keys.ids.splice(index, 1);
    // Never below 0: after the last copy the next one added is the Tab stop again (review R4-F1).
    setCurrent(Math.max(0, Math.min(index, picks.length - 2)));
    onRemove(index);
    setSaid(`${objectOf(nameOf(id))} 뺐어요 · ${count(picks.length - 1)}`);
  }

  function toggleNew(studentId: number) {
    const on = !newOf(studentId);
    if (!on) setKept((before) => new Set([...before].filter((id) => id !== studentId)));
    onNew(studentId, on);
    const why = !on && owned.has(studentId) ? ' (이미 있던 학생)' : '';
    setSaid(
      `${nameOf(studentId)} New를 ${on ? '켰어요' : '껐어요'}${why} · ${count(picks.length)}`,
    );
  }

  function onTileKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    if (event.key in step) {
      event.preventDefault();
      const next = Math.min(Math.max(index + step[event.key], 0), picks.length - 1);
      setCurrent(next);
      list.current?.querySelectorAll<HTMLButtonElement>('.rr-tile')[next]?.focus();
    } else if (event.key === 'n' || event.key === 'N') {
      event.preventDefault();
      // New is the front copy's (94.1, 2026-12-28): N on a later copy does nothing.
      if (frontOf(index)) toggleNew(picks[index].studentId);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(index);
    } else if (event.key === 'Enter' || event.key === ' ') {
      // A key press never takes a student out: only Delete does (94.1, AI pick).
      event.preventDefault();
    }
  }

  // This banner's pickups first, then the newest release first (72.3 "Which students").
  const choices = useMemo<PickChoice[]>(() => {
    const pickups = pickupIds
      .map((id) => byId.get(id))
      .filter((each): each is Student => each !== undefined);
    const rest = students
      .filter((each) => !pickupIds.includes(each.id))
      .sort((a, b) => (b.releasedOn ?? '').localeCompare(a.releasedOn ?? '') || b.id - a.id);
    return [...pickups, ...rest].map((student) => ({ student }));
  }, [students, pickupIds, byId]);
  const idle = choices.filter((each) => pickupIds.includes(each.student.id));

  return (
    <>
      <DragDropProvider
        plugins={PICK_PLUGINS}
        onDragStart={started}
        onDragMove={follow}
        onDragEnd={moved}
      >
        <ul ref={list} className="rr-picks" aria-label="나온 학생">
          {carriedOrder(picks.length, carry).map((index) => {
            const pick = picks[index];
            const known = byId.get(pick.studentId);
            const name = nameOf(pick.studentId);
            // New and 초회 (spec 11.1: the banner's pickup) are the front copy's (94.1, 2026-12-28).
            const front = frontOf(index);
            const first = pick.kind === 'pickup' && front;
            return (
              <PickTile
                key={keys.ids[index]}
                id={keys.ids[index]}
                index={index}
                className={pick.kind === 'pickup' ? 'rr-pick rr-spick-pickup' : 'rr-pick'}
                carried={carry?.from === index}
                settled={settled === keys.ids[index]}
                onSettled={() => setSettled(null)}
              >
                {first && <FirstMark silent />}
                <button
                  type="button"
                  className="rr-tile portrait portrait-list"
                  tabIndex={index === at ? 0 : -1}
                  onFocus={() => setCurrent(index)}
                  onPointerDown={() => {
                    dragged.current = false;
                  }}
                  onClick={(event) => {
                    if (event.detail === 0 || !dragged.current) remove(index);
                  }}
                  onKeyDown={(event) => onTileKey(event, index)}
                >
                  <PortraitPicture
                    collectionUrl={known?.collectionUrl}
                    imageUrl={known?.imageUrl}
                  />
                  <PortraitName name={name} silent />
                  {/* One hidden block reads "{name} New 초회, 한 명 빼기": the visible name first (WCAG 2.5.3). */}
                  <span className="visually-hidden">{`${name}${front && pick.isNew ? ' New' : ''}${first ? ' 초회' : ''}, 한 명 빼기`}</span>
                </button>
                {/* Pick Up! as on the record card (72.3, 2026-12-28), silent: the button reads the name. */}
                {pick.kind === 'pickup' && <PickUpMark silent />}
                {/* The keys toggle New on the tile (N), so the corner is the pointer's only. */}
                {front && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className={`rr-new-corner${pick.isNew ? ' is-on' : ''}`}
                    aria-label={`${name} New 표시`}
                    aria-pressed={pick.isNew}
                    onClick={() => toggleNew(pick.studentId)}
                  >
                    {pick.isNew ? (
                      <NewSticker />
                    ) : (
                      <span className="rr-new-slot" aria-hidden="true">
                        New
                      </span>
                    )}
                  </button>
                )}
              </PickTile>
            );
          })}
          {picks.length === 0 && (
            <li className="rr-picks-empty">아래에서 이름을 찾아 Enter로 넣어요.</li>
          )}
        </ul>
        <DragOverlay dropAnimation={null}>
          {(source) => {
            const pick = picks[(source.data as { index: number }).index];
            const known = pick && byId.get(pick.studentId);
            return pick ? (
              <ul className="rr-pick-copy" aria-hidden="true">
                <li className="rr-pick">
                  <span className="rr-tile portrait portrait-list">
                    <PortraitPicture
                      collectionUrl={known?.collectionUrl}
                      imageUrl={known?.imageUrl}
                    />
                    <PortraitName name={nameOf(pick.studentId)} silent />
                  </span>
                </li>
              </ul>
            ) : null;
          }}
        </DragOverlay>
      </DragDropProvider>
      {picks.length >= 2 && <p className="hint rr-picks-drag">끌어서 옮깁니다.</p>}
      {/* Adds in a row show no line: the pick shows, the words are for screen readers (65.5). */}
      <p className="visually-hidden rr-picks-status" aria-live="polite">
        {said}
      </p>
      <div ref={searchBox} className="rr-picker-box">
        <StudentSearch
          choices={choices}
          toNamed={(student) => names.student(student.id)}
          query={query}
          onQuery={setQuery}
          onPress={(choice) => {
            add(choice.student.id);
            // Typing replaces the query, and Enter again adds one more copy (94.1).
            const box = document.activeElement;
            if (box instanceof HTMLInputElement) box.select();
          }}
          onKeys={(event) => {
            if (event.key !== 'Escape' || query === '') return false;
            event.preventDefault();
            setQuery('');
            return true;
          }}
          idle={{ choices: idle, status: PICKUP_STATUS }}
          status={
            full
              ? limit === 0
                ? '모집 횟수를 먼저 적어 주세요.'
                : `모집 횟수(${limit}회)만큼 골랐어요.`
              : undefined
          }
          rowEnd={(choice) =>
            pickupIds.includes(choice.student.id) ? (
              <span className="rr-row-pickup">
                <Tag tone="info" look="soft" size="s">
                  이 배너 픽업
                </Tag>
              </span>
            ) : null
          }
        />
        <p className="add-keys rr-keys">
          <span>
            <span className="add-key-set">
              <kbd>↑</kbd>
              <kbd>↓</kbd>
            </span>
            고르기
          </span>
          <span>
            <kbd>Enter</kbd>
            넣기 · 한 번 더 누르면 한 명 더
          </span>
          <span>
            <span className="add-key-set">
              <kbd>Shift</kbd>+<kbd>Tab</kbd>
            </span>
            나온 학생으로:
            <span className="add-key-set">
              <kbd>←</kbd>
              <kbd>→</kbd>
            </span>
            칸 이동 · <kbd>N</kbd> New · <kbd>Delete</kbd> 빼기
          </span>
        </p>
      </div>
      {conflicts.map((id) => (
        <div key={id} className="rr-notice is-warn" role="status">
          <p>{copulaOf(nameOf(id), '은', '는')} 이미 내 학생에 있어요. 그래도 New로 둘까요?</p>
          <p className="rr-notice-actions">
            <button
              type="button"
              className="text-action is-compact"
              onClick={() => setKept((before) => new Set(before).add(id))}
            >
              그대로 두기
            </button>
            <button type="button" className="text-action is-compact" onClick={() => toggleNew(id)}>
              New 끄기
            </button>
          </p>
        </div>
      ))}
    </>
  );
}

/**
 * The drag of the chosen tiles, as the editor's blocks (5.8): the tile stays in the list as the
 * place where it would land, a copy follows the pointer. No spoken drag texts: after a drop the
 * status line says where the copy went.
 */
const PICK_PLUGINS = (defaults: typeof import('@dnd-kit/dom').defaultPreset.plugins) =>
  defaults.filter((plugin) => plugin !== Accessibility);

/** The indices of [length] copies in the order drawn: the carried one at its place. */
function carriedOrder(length: number, carry: { from: number; to: number } | null): number[] {
  const order = Array.from({ length }, (_, index) => index);
  if (carry === null) return order;
  order.splice(carry.from, 1);
  order.splice(carry.to, 0, carry.from);
  return order;
}

/** A press on the New corner never starts a drag. */
const PICK_SENSORS = pressSensors('.rr-new-corner');

/** A chosen tile as a place in the list, dragged by its whole tile. */
function PickTile({
  id,
  index,
  className,
  carried,
  settled,
  onSettled,
  children,
}: {
  id: number;
  index: number;
  className: string;
  /** Carried: drawn as the place where it would land. */
  carried: boolean;
  /** Just dropped: settles in. */
  settled: boolean;
  onSettled: () => void;
  children: ReactNode;
}) {
  // The library writes its ARIA onto the handle: one no one meets, so the tile's button keeps its own.
  const { ref, handleRef } = useDraggable({ id, data: { index }, sensors: PICK_SENSORS });
  return (
    <li
      ref={ref}
      className={className}
      data-pick={id}
      data-drag-source={carried || undefined}
      data-settled={settled || undefined}
      onAnimationEnd={onSettled}
    >
      {children}
      <span ref={handleRef} hidden aria-hidden="true" />
    </li>
  );
}

/** The pickup "New" sticker (55.3), or its words on the slanted plate when the picture is missing. */
export function NewSticker() {
  const sticker = useFace(useIcons()?.gacha?.new);
  return sticker.src ? (
    <img className="pickup-new" src={sticker.src} alt="" onError={sticker.fail} />
  ) : (
    <span className="pickup-new is-text slant" aria-hidden="true">
      New
    </span>
  );
}
