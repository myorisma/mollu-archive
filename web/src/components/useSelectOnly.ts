import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

/** How long the letters typed to find a row are kept together (direction.md 20). */
const TYPE_AHEAD_MS = 500;

/**
 * The keys and the open state of a select-only combobox (WAI-ARIA: a box and a `listbox`, the
 * focus staying on the box and `aria-activedescendant` naming the row), shared by the boss picker
 * (direction.md 20) and the season picker (direction.md 27). [count] rows, [pickedIndex] the row of
 * the value now, [pick] picks a row and says whether it could (an off row cannot), [nameAt] is a
 * row's words for typing ahead, and [optionId] a row's element id, kept in sight in the list's own
 * scroll.
 *
 * Keys: ↓ ↑ Enter Space open at the pick, Home End open at the ends, a letter opens at the next
 * row that starts with it; open, ↓ ↑ Home End move, letters jump, Enter or Space picks and closes,
 * Alt+↑ picks and closes, Esc closes, Tab picks the row it is on and moves on. With [keepOpen] (the
 * multi-pick list, direction.md 82.6) Enter and Space toggle the row and the list stays; Alt+↑, Esc
 * and Tab close it with no pick.
 */
export function useSelectOnly({
  count,
  pickedIndex,
  pick,
  nameAt,
  optionId,
  keepOpen = false,
}: {
  count: number;
  pickedIndex: number;
  pick: (index: number) => boolean;
  nameAt: (index: number) => string;
  optionId: (index: number) => string;
  keepOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });

  // optionId is a new function each render; the id it gives is not.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see the line above
  useEffect(() => {
    if (open) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const openAt = (index: number) => {
    setActive(Math.min(Math.max(index, 0), count - 1));
    setOpen(true);
  };
  const close = () => setOpen(false);
  const toggle = () => (open ? close() : openAt(pickedIndex));

  /** The next row after [from] whose words start with the letters typed so far. */
  const findTyped = (letter: string, from: number) => {
    const now = Date.now();
    const again = now - typed.current.at < TYPE_AHEAD_MS;
    typed.current = { text: again ? typed.current.text + letter : letter, at: now };
    const text = typed.current.text.toLocaleLowerCase('ko');
    const start = again ? from : from + 1;
    for (let step = 0; step < count; step += 1) {
      const index = (start + step) % count;
      if (nameAt(index).toLocaleLowerCase('ko').startsWith(text)) return index;
    }
    return null;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const { key } = event;
    const letter = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        openAt(pickedIndex);
      } else if (key === 'Home') {
        event.preventDefault();
        openAt(0);
      } else if (key === 'End') {
        event.preventDefault();
        openAt(count - 1);
      } else if (letter) {
        openAt(findTyped(key, pickedIndex) ?? pickedIndex);
      }
      return;
    }
    switch (key) {
      case 'ArrowDown':
        event.preventDefault();
        if (event.altKey) break;
        setActive((at) => Math.min(at + 1, count - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (event.altKey) {
          if (!keepOpen) pick(active);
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
        setActive(count - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (pick(active) && !keepOpen) close();
        break;
      case 'Escape':
        event.preventDefault();
        // The multi-pick list sits in a panel that Esc also closes: this Esc is the list's only.
        if (keepOpen) event.stopPropagation();
        close();
        break;
      case 'Tab':
        if (!keepOpen) pick(active);
        close();
        break;
      default:
        if (letter) {
          const found = findTyped(key, active);
          if (found !== null) setActive(found);
        }
    }
  };

  return { open, active, setActive, openAt, close, toggle, onKeyDown };
}
