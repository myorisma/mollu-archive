import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import type { Boss } from '../api';
import { CONTENT_LABELS } from '../labels';

/** What a boss's row says under its name besides the contents: why it cannot be picked. */
export type BossOff = (boss: Boss) => string | null;

/** How long the letters typed to find a boss are kept together (direction.md 20). */
const TYPE_AHEAD_MS = 500;

/**
 * The boss picker (step 11e, direction.md 20): a select-only combobox (WAI-ARIA, a box and a
 * `listbox`) whose rows are boss banners. A native `<select>` cannot hold a picture. The closed box
 * is the picked boss's row with ▾ at its end; the list opens right under it. Each row is the boss's
 * name (Bold) with its contents under it, on a paper-to-mist gradient, and the banner at the right
 * end filling the row's height. A boss without a banner (none uploaded, taken down, or failed to
 * load) keeps the gradient and the name and the same height. The banner is `alt=""`: the name is
 * next to it and is the option's name.
 *
 * Keyboard (focus stays on the box, `aria-activedescendant` names the row): ↓ ↑ Enter Space open;
 * then ↓ ↑ Home End move, letters jump to the next name that starts with them, Enter or Space picks
 * and closes, Esc closes, Tab picks the row it is on and moves on. Off rows can be reached but not
 * picked. Used by the new tactic screen, the editor's boss conditions, the list filter and, later,
 * the statistics filter.
 *
 * [empty] is the words of no pick: "보스 고르기" before a pick, or "전체" in a filter. With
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
}: {
  label: string;
  bosses: readonly Boss[];
  value: string | null;
  onChange: (key: string | null) => void;
  empty: string;
  emptyOption?: boolean;
  off?: BossOff;
  className?: string;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const typed = useRef({ text: '', at: 0 });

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

  // The row the keys are on stays in sight in the list's own scroll.
  useEffect(() => {
    if (open)
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, id]);

  const openAt = (index: number) => {
    setActive(Math.min(Math.max(index, 0), rows.length - 1));
    setOpen(true);
  };
  const pick = (index: number) => {
    const row = rows[index];
    if (row === undefined || isOff(row)) return false;
    onChange(row === null ? null : row.key);
    return true;
  };
  const close = () => setOpen(false);

  /** The next row after [from] whose name starts with the letters typed so far. */
  const findTyped = (letter: string, from: number) => {
    const now = Date.now();
    const again = now - typed.current.at < TYPE_AHEAD_MS;
    typed.current = { text: again ? typed.current.text + letter : letter, at: now };
    const text = typed.current.text.toLocaleLowerCase('ko');
    const start = again ? from : from + 1;
    for (let step = 0; step < rows.length; step += 1) {
      const index = (start + step) % rows.length;
      const row = rows[index];
      const name = row === null ? empty : row.name;
      if (name.toLocaleLowerCase('ko').startsWith(text)) return index;
    }
    return null;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        openAt(pickedIndex);
      } else if (key === 'Home') {
        event.preventDefault();
        openAt(0);
      } else if (key === 'End') {
        event.preventDefault();
        openAt(rows.length - 1);
      } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const found = findTyped(key, pickedIndex);
        openAt(found ?? pickedIndex);
      }
      return;
    }
    switch (key) {
      case 'ArrowDown':
        event.preventDefault();
        if (event.altKey) break;
        setActive((at) => Math.min(at + 1, rows.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (event.altKey) {
          pick(active);
          close();
        } else {
          setActive((at) => Math.max(at - 1, 0));
        }
        break;
      case 'Home':
        event.preventDefault();
        setActive(0);
        break;
      case 'End':
        event.preventDefault();
        setActive(rows.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (pick(active)) close();
        break;
      case 'Escape':
        event.preventDefault();
        close();
        break;
      case 'Tab':
        pick(active);
        close();
        break;
      default:
        if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const found = findTyped(key, active);
          if (found !== null) setActive(found);
        }
    }
  };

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
          className={picked ? 'boss-picker-box is-set' : 'boss-picker-box'}
          onClick={() => (open ? close() : openAt(pickedIndex))}
          onKeyDown={onKeyDown}
          onBlur={close}
        >
          {picked ? (
            <BossRow boss={picked} banner={banner(picked)} onBannerError={markFailed} />
          ) : (
            <span className="boss-row-name boss-picker-empty">{empty}</span>
          )}
          <span className="boss-picker-caret" aria-hidden="true">
            ▾
          </span>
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
                    onMouseEnter={() => setActive(index)}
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
