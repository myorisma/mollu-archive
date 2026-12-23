import { type KeyboardEvent, useMemo, useRef, useState } from 'react';
import type { Student } from '../../api';
import { type FormStudent, groupCopies, type PickTile } from '../../recruitment';
import { copulaOf } from '../../tactic/particles';
import { searchStudents } from '../../tactic/studentSearch';
import { useIcons } from '../GameIcons';
import { IgField } from '../IgField';
import { useFace } from '../StudentFace';
import { PortraitName, PortraitPicture } from '../StudentPortrait';
import { PortraitCount } from './PortraitCount';

const FILTERS = ['전체', '이 배너 픽업', '최근 출시', '내 학생에 없음'] as const;
type Filter = (typeof FILTERS)[number];

/** How many the "최근 출시" chip keeps: the newest by release (AI pick). */
const RECENT = 12;

/**
 * 나온 ★3's chosen list and picker (direction.md 72.3; old-rule plan 6, 7.3): one tile per student
 * with ×n at the portrait's lower right; a press on it takes one copy away, its top-left corner
 * toggles New (N on the focused tile too). Under it the always-open picker: a press adds one copy,
 * up to the pulls. New on a student already in 내 학생 shows a notice that never blocks the save.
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
  onRemove: (studentId: number) => void;
  onNew: (studentId: number, isNew: boolean) => void;
  /** Students saved New on this record: owned since by its own add, so no notice on reopening. */
  savedNew?: readonly number[];
}) {
  const tiles = groupCopies(picks);
  const byId = useMemo(() => new Map(students.map((each) => [each.id, each])), [students]);
  // "그대로 두기": the owned student's notice goes until its New is turned off and on again.
  const [kept, setKept] = useState<ReadonlySet<number>>(() => new Set(savedNew));
  const conflicts = tiles.filter(
    (tile) => tile.isNew && owned.has(tile.studentId) && !kept.has(tile.studentId),
  );
  const toggleNew = (tile: PickTile) => {
    if (tile.isNew) {
      setKept((before) => new Set([...before].filter((id) => id !== tile.studentId)));
    }
    onNew(tile.studentId, !tile.isNew);
  };
  const nameOf = (id: number) => byId.get(id)?.name ?? '알 수 없는 학생';

  return (
    <>
      <ul className="rr-picks" aria-label="나온 학생">
        {tiles.map((tile) => {
          const known = byId.get(tile.studentId);
          const name = nameOf(tile.studentId);
          return (
            <li
              key={tile.studentId}
              className={tile.kind === 'pickup' ? 'rr-pick rr-spick-pickup' : 'rr-pick'}
            >
              {/* This banner's pickup keeps the picker's mark here too (72.3). */}
              {tile.kind === 'pickup' && (
                <span className="rr-spick-tag" aria-hidden="true">
                  픽업
                </span>
              )}
              <button
                type="button"
                className="rr-tile portrait portrait-list"
                onClick={() => onRemove(tile.studentId)}
                onKeyDown={(event) => {
                  if (event.key === 'n' || event.key === 'N') {
                    event.preventDefault();
                    toggleNew(tile);
                  }
                }}
              >
                <PortraitPicture collectionUrl={known?.collectionUrl} imageUrl={known?.imageUrl} />
                <PortraitName name={name} silent />
                {/* One hidden block reads "{name}, {n}명, 한 명 빼기": the visible name first (WCAG
                    2.5.3), no aria-label, no separator a browser would add between blocks. */}
                <span className="visually-hidden">
                  {tile.count >= 2 ? `${name}, ${tile.count}명, 한 명 빼기` : `${name}, 한 명 빼기`}
                </span>
                {tile.count >= 2 && <PortraitCount count={tile.count} />}
              </button>
              <button
                type="button"
                className={`rr-new-corner${tile.isNew ? ' is-on' : ''}`}
                aria-label={`${name} New 표시`}
                aria-pressed={tile.isNew}
                onClick={() => toggleNew(tile)}
              >
                {tile.isNew ? (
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
        {tiles.length === 0 && (
          <li className="rr-picks-empty">아래에서 학생을 누르면 여기에 들어와요.</li>
        )}
      </ul>
      {tiles.length > 0 && (
        <p className="hint rr-picks-hint">
          학생을 누르면 한 명 빠져요. 왼쪽 위 New 자리를 누르면 New가 켜지고 꺼져요.
        </p>
      )}
      {conflicts.map((tile) => (
        <div key={tile.studentId} className="rr-notice is-warn" role="status">
          <p>
            {copulaOf(nameOf(tile.studentId), '은', '는')} 이미 내 학생에 있어요. 그래도 New로
            둘까요?
          </p>
          <p className="rr-notice-actions">
            <button
              type="button"
              className="text-action is-compact"
              onClick={() => setKept((before) => new Set(before).add(tile.studentId))}
            >
              그대로 두기
            </button>
            <button
              type="button"
              className="text-action is-compact"
              onClick={() => onNew(tile.studentId, false)}
            >
              New 끄기
            </button>
          </p>
        </div>
      ))}
      <Picker
        students={students}
        tiles={tiles}
        owned={owned}
        pickupIds={pickupIds}
        limit={limit}
        chosen={picks.length}
        onAdd={onAdd}
      />
    </>
  );
}

/** The pickup "New" sticker (55.3), or its words on the slanted plate when the picture is missing. */
function NewSticker() {
  const sticker = useFace(useIcons()?.gacha?.new);
  return sticker.src ? (
    <img className="pickup-new" src={sticker.src} alt="" onError={sticker.fail} />
  ) : (
    <span className="pickup-new is-text slant" aria-hidden="true">
      New
    </span>
  );
}

function Picker({
  students,
  tiles,
  owned,
  pickupIds,
  limit,
  chosen,
  onAdd,
}: {
  students: readonly Student[];
  tiles: readonly PickTile[];
  owned: ReadonlySet<number>;
  pickupIds: readonly number[];
  limit: number;
  chosen: number;
  onAdd: (studentId: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('전체');
  const [active, setActive] = useState(0);
  const grid = useRef<HTMLUListElement>(null);
  const full = chosen >= limit;

  // This banner's pickups first, then the newest release first (direction.md 72.3).
  const ordered = useMemo(() => {
    const pickups = pickupIds
      .map((id) => students.find((each) => each.id === id))
      .filter((each): each is Student => each !== undefined);
    const rest = students
      .filter((each) => !pickupIds.includes(each.id))
      .sort((a, b) => (b.releasedOn ?? '').localeCompare(a.releasedOn ?? '') || b.id - a.id);
    return [...pickups, ...rest];
  }, [students, pickupIds]);

  const shown = useMemo(() => {
    let list: readonly Student[] = ordered;
    if (filter === '이 배너 픽업') list = list.filter((each) => pickupIds.includes(each.id));
    if (filter === '최근 출시') {
      list = [...list]
        .sort((a, b) => (b.releasedOn ?? '').localeCompare(a.releasedOn ?? ''))
        .slice(0, RECENT);
    }
    if (filter === '내 학생에 없음') list = list.filter((each) => !owned.has(each.id));
    if (query.trim() !== '') list = searchStudents(list, query, (each) => each);
    return list;
  }, [ordered, filter, query, pickupIds, owned]);

  const counts = new Map(tiles.map((tile) => [tile.studentId, tile.count]));
  const current = Math.min(active, Math.max(shown.length - 1, 0));

  // The arrow keys move along the grid; Enter or Space on a tile adds it (a button press).
  function onKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const buttons = [...(grid.current?.querySelectorAll<HTMLButtonElement>('.rr-tile') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    // Each li is the offsetParent, so offsetTop is the same for all: compare the drawn tops.
    const top = (each: HTMLElement) => Math.round(each.getBoundingClientRect().top);
    const first = buttons[0] ? top(buttons[0]) : 0;
    const perRow = Math.max(1, buttons.filter((each) => top(each) === first).length);
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -perRow,
      ArrowDown: perRow,
    };
    if (!(event.key in step)) return;
    event.preventDefault();
    const next = Math.min(Math.max(at + step[event.key], 0), buttons.length - 1);
    setActive(next);
    buttons[next]?.focus();
  }

  return (
    <div className="rr-picker-box">
      <div className="rr-spick-tools">
        <IgField
          search
          className="rr-spick-search"
          aria-label="학생 이름 찾기"
          placeholder="이름, 별칭, 초성 (예: ㅋㅋㄹ)"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => setQuery('')}
        />
        {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a form's fieldset */}
        <div className="rr-spick-chips" role="group" aria-label="학생 보기">
          {FILTERS.map((each) => (
            <button
              key={each}
              type="button"
              className={`rr-spick-chip${each === filter ? ' is-on' : ''}`}
              aria-pressed={each === filter}
              onClick={() => setFilter(each)}
            >
              {each}
            </button>
          ))}
        </div>
      </div>
      {full && (
        <p className="rr-spick-full" role="status">
          {limit === 0 ? '모집 횟수를 먼저 적어 주세요.' : `모집 횟수(${limit}회)만큼 골랐어요.`}
        </p>
      )}
      <ul ref={grid} className="rr-spick-grid" aria-label="★3 학생" onKeyDown={onKeyDown}>
        {shown.map((each, index) => {
          const pickup = filter !== '이 배너 픽업' && pickupIds.includes(each.id);
          const count = counts.get(each.id) ?? 0;
          return (
            <li key={each.id} className={pickup ? 'rr-spick-pickup' : undefined}>
              {pickup && (
                <span className="rr-spick-tag" aria-hidden="true">
                  픽업
                </span>
              )}
              <button
                type="button"
                className="rr-tile portrait portrait-list"
                aria-disabled={full || undefined}
                tabIndex={index === current ? 0 : -1}
                onFocus={() => setActive(index)}
                onClick={() => {
                  if (!full) onAdd(each.id);
                }}
              >
                <PortraitPicture collectionUrl={each.collectionUrl} imageUrl={each.imageUrl} />
                <PortraitName name={each.name} silent />
                <span className="visually-hidden">{`${each.name} 추가`}</span>
                {count >= 1 && <PortraitCount count={count} />}
                {owned.has(each.id) && (
                  <span className="rr-owned" aria-hidden="true">
                    내 학생
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="hint">
        키보드: 방향키로 옮기고 Enter로 넣어요. 위 목록에서 Enter는 한 명 빼기, N은 New 켜고
        끄기예요.
      </p>
    </div>
  );
}
