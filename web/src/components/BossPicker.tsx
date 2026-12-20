import { useId, useState } from 'react';
import type { Boss } from '../api';
import { CONTENT_LABELS } from '../labels';
import { useSelectOnly } from './useSelectOnly';

/** What a boss's row says under its name besides the contents: why it cannot be picked. */
export type BossOff = (boss: Boss) => string | null;

/**
 * The boss picker (step 11e, direction.md 20): a select-only combobox (WAI-ARIA, a box and a
 * `listbox`) whose rows are boss banners. A native `<select>` cannot hold a picture. The closed box
 * is the picked boss's row on the plate with the line chevron at its end (51.2c); the list opens
 * right under it. Each row is the boss's name (Bold) with its contents under it, on a paper-to-mist
 * gradient, and the banner at the right end filling the row's height. A boss without a banner (none
 * uploaded, taken down, or failed to load) keeps the gradient and the name and the same height. The
 * banner is `alt=""`: the name is next to it and is the option's name.
 *
 * Keyboard (focus stays on the box, `aria-activedescendant` names the row): ↓ ↑ Enter Space open;
 * then ↓ ↑ Home End move, letters jump to the next name that starts with them, Enter or Space picks
 * and closes, Esc closes, Tab picks the row it is on and moves on. Off rows can be reached but not
 * picked. Used by the new tactic screen, the editor's boss conditions, the list filter and, later,
 * the statistics filter.
 *
 * [empty] is the words of no pick: "보스 선택" before a pick, or "전체" in a filter. With
 * [emptyOption] the empty pick is a row of the list too (a filter's "전체"), picked with null.
 */
export function BossPicker({
  label,
  bosses,
  value,
  onChange,
  empty,
  emptyOption = false,
  off,
  className,
  disabled = false,
  error = null,
}: {
  label: string;
  bosses: readonly Boss[];
  value: string | null;
  onChange: (key: string | null) => void;
  empty: string;
  emptyOption?: boolean;
  off?: BossOff;
  className?: string;
  /** Not yet usable (the list filter while its bosses load): focusable, opens nothing. */
  disabled?: boolean;
  /** What is wrong with the pick (none made where one is needed), under the box (51.4). */
  error?: string | null;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());

  // The rows: "전체" first in a filter, then every boss.
  const rows: (Boss | null)[] = [...(emptyOption ? [null] : []), ...bosses];
  const picked = bosses.find((boss) => boss.key === value) ?? null;
  const pickedIndex = Math.max(
    0,
    rows.findIndex((row) => (row === null ? value === null : row.key === value)),
  );
  const optionId = (index: number) => `${id}-option-${index}`;
  const isOff = (row: Boss | null) => row !== null && off?.(row) != null;

  const banner = (boss: Boss) =>
    boss.bannerUrl && !failed.has(boss.bannerUrl) ? boss.bannerUrl : null;
  const markFailed = (url: string) =>
    setFailed((before) => (before.has(url) ? before : new Set(before).add(url)));

  const pick = (index: number) => {
    const row = rows[index];
    if (row === undefined || isOff(row)) return false;
    onChange(row === null ? null : row.key);
    return true;
  };
  const { open, active, setActive, close, toggle, onKeyDown } = useSelectOnly({
    count: rows.length,
    pickedIndex,
    pick,
    nameAt: (index) => rows[index]?.name ?? empty,
    optionId,
  });

  return (
    <div className={['boss-picker', className].filter(Boolean).join(' ')}>
      <span className="boss-picker-label" id={labelId}>
        {label}
      </span>
      <div className="boss-picker-anchor">
        <div
          role="combobox"
          tabIndex={0}
          aria-labelledby={labelId}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(active) : undefined}
          aria-disabled={disabled || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={picked ? 'boss-picker-box is-set' : 'boss-picker-box'}
          onClick={disabled ? undefined : toggle}
          onKeyDown={disabled ? undefined : onKeyDown}
          onBlur={close}
        >
          {picked ? (
            <BossRow boss={picked} banner={banner(picked)} onBannerError={markFailed} />
          ) : (
            <span className="boss-row-name boss-picker-empty">{empty}</span>
          )}
          <span className="boss-picker-caret" aria-hidden="true" />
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
            ? rows.map((row, index) => {
                const rowOff = row === null ? null : (off?.(row) ?? null);
                const selected = row === null ? value === null : row.key === value;
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the combobox's (aria-activedescendant), the focus never leaves it
                  <div
                    key={row?.key ?? ''}
                    id={optionId(index)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={selected}
                    aria-disabled={rowOff ? true : undefined}
                    aria-describedby={row === null ? undefined : `${optionId(index)}-tags`}
                    className={[
                      'boss-option',
                      index === active ? 'is-active' : '',
                      rowOff ? 'is-off' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    // A move, not mouseenter: a list opening under a resting pointer keeps the
                    // keyboard's row.
                    onMouseMove={() => setActive(index)}
                    onClick={() => {
                      if (pick(index)) close();
                    }}
                  >
                    {row === null ? (
                      <span className="boss-row-name">{empty}</span>
                    ) : (
                      <BossRow
                        boss={row}
                        banner={banner(row)}
                        onBannerError={markFailed}
                        note={rowOff}
                        tagsId={`${optionId(index)}-tags`}
                      />
                    )}
                  </div>
                );
              })
            : null}
        </div>
      </div>
      {error && (
        <p id={errorId} className="hint error">
          {error}
        </p>
      )}
    </div>
  );
}

/** One row's insides: the name, the contents (and why it is off) under it, the banner at the end. */
function BossRow({
  boss,
  banner,
  onBannerError,
  note = null,
  tagsId,
}: {
  boss: Boss;
  banner: string | null;
  onBannerError: (url: string) => void;
  note?: string | null;
  /**
   * The tags' id: the option names itself by its content without them (they are hidden from it)
   * and points at them as its description.
   */
  tagsId?: string;
}) {
  const contents = [
    boss.supportsTotalAssault ? CONTENT_LABELS.total_assault : null,
    boss.supportsGrandAssault ? CONTENT_LABELS.grand_assault : null,
  ].filter((each) => each !== null);
  return (
    <>
      <span className="boss-row-text">
        <span className="boss-row-name">{boss.name}</span>
        <span className="boss-row-tags" id={tagsId} aria-hidden={tagsId ? true : undefined}>
          {[...contents, ...(note ? [note] : [])].join(' · ')}
        </span>
      </span>
      {banner ? (
        <img
          className="boss-row-banner"
          src={banner}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => onBannerError(banner)}
        />
      ) : null}
    </>
  );
}
