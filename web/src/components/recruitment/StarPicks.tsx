import { type KeyboardEvent, useMemo, useRef, useState } from 'react';
import type { Student } from '../../api';
import type { FormStudent } from '../../recruitment';
import { TacticNames } from '../../tactic/names';
import { copulaOf, objectOf } from '../../tactic/particles';
import { type PickChoice, StudentSearch } from '../editor/StudentPicker';
import { useIcons } from '../GameIcons';
import { useFace } from '../StudentFace';
import { PortraitName, PortraitPicture } from '../StudentPortrait';
import { Tag } from '../Tag';
import { FirstMark } from './FirstMark';

/** The status line before a name is typed (direction.md 94.1). */
export const PICKUP_STATUS = '이 배너의 픽업 학생이에요. 다른 학생은 이름을 적어 찾아요.';

/**
 * 모집 학생 목록's chosen list and picker (direction.md 94.1; 72.3 where 94 keeps it). Above, one
 * tile per copy in the order entered, with the 픽업 mark and the New corner; a press on a tile takes
 * that copy out. Below, the tactic editor's search (`StudentSearch`): before a name is typed it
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

  const count = (n: number) => `${n}명`;

  function add(studentId: number) {
    if (full) return;
    onAdd(studentId);
    setSaid(`${objectOf(nameOf(studentId))} 넣었어요 · ${count(picks.length + 1)}`);
  }

  // The focus moves before the copy goes, so it never falls to the page (QA on PR 469). Tiles are
  // keyed by place: the tile at [index] stays and shows the next copy, so only the last place and
  // the last copy need a move, to the tile before or to the search box.
  function remove(index: number) {
    const id = picks[index].studentId;
    const tiles = list.current?.querySelectorAll<HTMLButtonElement>('.rr-tile') ?? [];
    if (picks.length === 1) searchBox.current?.querySelector('input')?.focus();
    else if (index === picks.length - 1) tiles[index - 1]?.focus();
    else tiles[index]?.focus();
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
      toggleNew(picks[index].studentId);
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
      <ul ref={list} className="rr-picks" aria-label="나온 학생">
        {picks.map((pick, index) => {
          const known = byId.get(pick.studentId);
          const name = nameOf(pick.studentId);
          // 초회 (spec 11.1): the first copy of this banner's pickup.
          const first =
            pick.kind === 'pickup' &&
            picks.findIndex((each) => each.studentId === pick.studentId) === index;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: one tile per copy; copies repeat a student
              key={index}
              className={pick.kind === 'pickup' ? 'rr-pick rr-spick-pickup' : 'rr-pick'}
            >
              {/* This banner's pickup keeps its mark here too (72.3). */}
              {pick.kind === 'pickup' && (
                <span className="rr-spick-tag" aria-hidden="true">
                  픽업
                </span>
              )}
              {first && <FirstMark silent />}
              <button
                type="button"
                className="rr-tile portrait portrait-list"
                tabIndex={index === at ? 0 : -1}
                onFocus={() => setCurrent(index)}
                onClick={() => remove(index)}
                onKeyDown={(event) => onTileKey(event, index)}
              >
                <PortraitPicture collectionUrl={known?.collectionUrl} imageUrl={known?.imageUrl} />
                <PortraitName name={name} silent />
                {/* One hidden block reads "{name} New 초회, 한 명 빼기": the visible name first (WCAG 2.5.3). */}
                <span className="visually-hidden">{`${name}${pick.isNew ? ' New' : ''}${first ? ' 초회' : ''}, 한 명 빼기`}</span>
              </button>
              {/* The keys toggle New on the tile (N), so the corner is the pointer's only. */}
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
            </li>
          );
        })}
        {picks.length === 0 && (
          <li className="rr-picks-empty">아래에서 이름을 찾아 Enter로 넣어요.</li>
        )}
      </ul>
      <p className="hint rr-picks-status" aria-live="polite">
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
            옮기기 · <kbd>N</kbd> New · <kbd>Delete</kbd> 빼기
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
