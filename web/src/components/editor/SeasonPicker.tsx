import { useId } from 'react';
import type { Season } from '../../api';
import { seasonPickParts } from '../../labels';
import { useSelectOnly } from '../useSelectOnly';

const NONE = '선택 안 함';

/**
 * The season tag's picker (direction.md 27 "Season picker"), in the boss picker's language
 * (direction.md 20) instead of the browser's select: a select-only combobox whose closed box shows
 * the pick, the season number large in --link italic ("S83"), the boss name, and a small line with
 * the Japanese number and the days ("일본 S86 · 2026.06.30 ~ 07.07"). The list is the boss list's
 * panel, "고르지 않음" first. The keys are the boss picker's (useSelectOnly).
 *
 * [seasons] are the rows after "고르지 않음"; [unfit] marks the ones that no longer fit the boss
 * conditions, which the row says.
 */
export function SeasonPicker({
  label,
  seasons,
  value,
  onChange,
  bossName,
  unfit,
  describedBy,
}: {
  label: string;
  seasons: readonly Season[];
  value: number | null;
  onChange: (id: number | null) => void;
  bossName: (season: Season) => string | undefined;
  unfit?: (season: Season) => boolean;
  describedBy?: string;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const rows: (Season | null)[] = [null, ...seasons];
  const picked = seasons.find((season) => season.id === value) ?? null;
  const pickedIndex = Math.max(
    0,
    rows.findIndex((row) => (row === null ? value === null : row.id === value)),
  );
  const optionId = (index: number) => `${id}-option-${index}`;

  const pick = (index: number) => {
    const row = rows[index];
    if (row === undefined) return false;
    onChange(row === null ? null : row.id);
    return true;
  };
  const { open, active, setActive, close, toggle, onKeyDown } = useSelectOnly({
    count: rows.length,
    pickedIndex,
    pick,
    nameAt: (index) => {
      const row = rows[index];
      return row ? seasonPickParts(row).number : NONE;
    },
    optionId,
  });

  return (
    <div className="boss-picker season-picker">
      <span className="boss-picker-label" id={labelId}>
        {label}
      </span>
      <div className="boss-picker-anchor">
        <div
          role="combobox"
          tabIndex={0}
          aria-labelledby={labelId}
          aria-describedby={describedBy}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(active) : undefined}
          className={picked ? 'boss-picker-box is-set' : 'boss-picker-box'}
          onClick={toggle}
          onKeyDown={onKeyDown}
          onBlur={close}
        >
          {picked ? (
            <SeasonRow season={picked} boss={bossName(picked)} unfit={unfit?.(picked) ?? false} />
          ) : (
            <span className="boss-row-name boss-picker-empty">{NONE}</span>
          )}
          <Chevron />
        </div>
        <div
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          className="boss-picker-list"
          hidden={!open}
          // Keeps the focus on the box while a row is pressed.
          onMouseDown={(event) => event.preventDefault()}
        >
          {open
            ? rows.map((row, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox takes the keys
                <div
                  key={row?.id ?? 'none'}
                  id={optionId(index)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={row === null ? value === null : row.id === value}
                  className={index === active ? 'boss-option is-active' : 'boss-option'}
                  // A move, not mouseenter: a list opening under a resting pointer keeps the
                  // keyboard's row.
                  onMouseMove={() => setActive(index)}
                  onClick={() => {
                    if (pick(index)) close();
                  }}
                >
                  {row === null ? (
                    <span className="boss-row-name season-none">{NONE}</span>
                  ) : (
                    <SeasonRow season={row} boss={bossName(row)} unfit={unfit?.(row) ?? false} />
                  )}
                </div>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}

/** A row's insides: the number large, then the boss name and the small line under it. */
function SeasonRow({
  season,
  boss,
  unfit,
}: {
  season: Season;
  boss: string | undefined;
  unfit: boolean;
}) {
  const { number, line } = seasonPickParts(season);
  return (
    <>
      <span className="season-number slant">{number}</span>{' '}
      <span className="season-text">
        <span className="boss-row-name">
          {boss ?? ''}
          {unfit && <span className="season-unfit"> (맞지 않음)</span>}
        </span>{' '}
        <span className="boss-row-tags">{line}</span>
      </span>
    </>
  );
}

/** The caret: a drawn chevron in the text's color, not "▼" (direction.md 27). */
function Chevron() {
  return (
    <span className="boss-picker-caret" aria-hidden="true">
      <svg className="season-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path
          d="M3.5 6l4.5 4.5L12.5 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
