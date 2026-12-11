import { type KeyboardEvent, useRef } from 'react';

/** The ids that join a party's tab and its panel; [index] counts from 0, the ids from 1. */
export const partyTabId = (index: number) => `party-tab-${index + 1}`;
export const partyPanelId = (index: number) => `party-panel-${index + 1}`;

/**
 * The party switch, the WAI-ARIA tabs pattern with automatic activation (plan step 7, section 5.1):
 * only the chosen tab is in the tab order, the arrows go to the next or the previous tab and wrap
 * at the ends, Home and End go to the first and the last, and the tab a key moves to is chosen.
 * The tab list takes its name from the heading [labelledBy] points at.
 */
export function PartyTabs({
  names,
  selected,
  onSelect,
  labelledBy,
}: {
  names: readonly string[];
  selected: number;
  onSelect: (index: number) => void;
  labelledBy: string;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = names.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = selected === last ? 0 : selected + 1;
        break;
      case 'ArrowLeft':
        next = selected === 0 ? last : selected - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    onSelect(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="party-tabs" role="tablist" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
      {names.map((name, index) => (
        <button
          // Parties have no id of their own; their place is what the tab stands for.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={index}
          ref={(tab) => {
            tabs.current[index] = tab;
          }}
          type="button"
          role="tab"
          id={partyTabId(index)}
          className="party-tab"
          // The editor moves the focus to a tab by this key (a new or a removed party).
          data-focus={`tab-${index}`}
          aria-selected={index === selected}
          aria-controls={partyPanelId(index)}
          tabIndex={index === selected ? 0 : -1}
          onClick={() => onSelect(index)}
        >
          {/* One line, cut with "…" and whole in the title (direction.md 4.4). */}
          <span className="party-tab-name" title={name}>
            {name}
          </span>
        </button>
      ))}
    </div>
  );
}
