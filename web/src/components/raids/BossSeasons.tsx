import { useEffect, useRef, useState } from 'react';
import { CONTENT_LABELS, TERRAIN_LABELS } from '../../labels';
import {
  newestFirst,
  PAGE_SIZE,
  type RaidRow,
  type RunSpan,
  seasonDates,
  spanText,
} from '../../raids';
import { useGameButton } from '../GameButton';
import { TerrainIcon } from '../GameIcons';
import { SoonTag, Tag } from '../Tag';

/** "—" for the eye, "없음" for a screen reader (rules §12). */
function None() {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">없음</span>
    </>
  );
}

/**
 * The boss page's 시즌 (direction.md 88.6 "Boss page layout"): one dated list, newest Korean start
 * first (a forecast's counting), no group heads and no tactic link. Each row: 시즌 N and its state
 * Tag, 콘텐츠, 지형, the Japan run and the Korean run, 「예상」 after a forecast's. From 46.125rem
 * of the section a grid under a header row (the widest dates fit, also in the bordered forecast
 * row); below, three lines with visible 일본 and 한국 labels. 20 rows, then 더 보기 adds 20.
 */
export function BossSeasons({ rows, now }: { rows: readonly RaidRow[]; now: Date }) {
  const [shown, setShown] = useState(PAGE_SIZE);
  // After the last 더 보기 the button is gone: focus goes to the first newly shown row.
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (focusAt === null) return;
    (listRef.current?.children[focusAt] as HTMLElement | undefined)?.focus();
    setFocusAt(null);
  }, [focusAt]);
  const more = useGameButton('sub');
  const all = newestFirst(rows);
  const list = all.slice(0, shown);
  // The start's year always, the end's when it crosses a year (88.6).
  const text = (run: RunSpan) => spanText(run.startsAt, run.endsAt, now, true);
  return (
    <>
      <div className="raid-dated-head" aria-hidden="true">
        <span>시즌</span>
        <span>콘텐츠</span>
        <span>지형</span>
        <span>일본</span>
        <span>한국</span>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ol ref={listRef} className="raid-dated" role="list">
        {list.map((row) => {
          const { jp, kr } = seasonDates(row);
          return (
            <li
              key={row.season.id}
              tabIndex={-1}
              className={row.forecast ? 'raid-dated-row is-forecast' : 'raid-dated-row'}
            >
              <span className="raid-dated-season">
                <b>{row.display ? `시즌 ${row.display}` : <None />}</b>
                {row.state === 'now' && (
                  <Tag tone="good" look="soft" size="s">
                    진행 중
                  </Tag>
                )}
                {row.state === 'soon' && <SoonTag size="s" />}
              </span>
              <span className="raid-dated-kind">
                <Tag tone="info" look="soft" size="s">
                  {CONTENT_LABELS[row.season.content]}
                </Tag>
              </span>
              <span className="raid-dated-terrain">
                <TerrainIcon terrain={row.season.terrain} />
                {TERRAIN_LABELS[row.season.terrain]}
              </span>
              <span className="raid-dated-jp">
                <span className="raid-dated-label">일본</span>
                <span className="raid-dated-date">{jp ? text(jp) : <None />}</span>
              </span>
              <span className="raid-dated-kr">
                <span className="raid-dated-label">한국</span>
                <span className="raid-dated-date">{text(kr)}</span>
                {kr.kind === 'forecast' && <span className="raid-muted">예상</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {list.length < all.length && (
        <p className="raid-more">
          <button
            type="button"
            className={more.className}
            style={more.style}
            onClick={() => {
              setShown(shown + PAGE_SIZE);
              if (shown + PAGE_SIZE >= all.length) setFocusAt(shown);
            }}
          >
            더 보기
          </button>
          <span className="raid-count">
            {list.length} / {all.length}
          </span>
        </p>
      )}
    </>
  );
}
