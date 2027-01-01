import { useEffect, useId, useRef, useState } from 'react';

/**
 * The open state of a "?" toggletip (direction.md 52.8, 70), page help and inline help alike: only a
 * press (a click, Enter or Space) toggles it; hover and focus open nothing (user 2026-12-23,
 * "호버가 아니라 클릭해야 열리도록"). Esc closes it and keeps the focus on the "?". A press
 * anywhere but the "?" and its bubble (the element with [id]) closes it, the row around them
 * included (user 2026-12-23, "닫는 범위가 이상함": the whole title row used to count as inside).
 */
export function useToggletip() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      // Used here, so a listener after this one (the error toast's) leaves it.
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    }
    function onPress(event: PointerEvent) {
      const target = event.target as Node;
      if (button.current?.contains(target) || document.getElementById(id)?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [open, id]);

  return { open, toggle: () => setOpen(!open), button, id };
}
