import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useSelectOnly } from './useSelectOnly';

/**
 * The site dropdown (direction.md 40.2): a pick from a list of words, in place of a native select
 * (40.4). A select-only combobox in the boss picker's family, with its keys (useSelectOnly): the
 * focus stays on the box, arrows on the closed box only open the list, and a pick commits on
 * Enter, Space, Tab or a press. [empty] is the first row, the value null ("전체", "제한 없음");
 * without it every row is a value.
 */
export function Dropdown<T extends string | number>({
  label,
  labelHidden = false,
  value,
  empty,
  options,
  onChange,
}: {
  label: string;
  labelHidden?: boolean;
  value: T | null;
  empty?: string;
  options: readonly { value: T; label: string }[];
  onChange: (value: T | null) => void;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const rows: readonly { value: T | null; label: string }[] =
    empty === undefined ? options : [{ value: null, label: empty }, ...options];
  const pickedIndex = Math.max(
    0,
    rows.findIndex((row) => row.value === value),
  );
  const optionId = (index: number) => `${id}-option-${index}`;
  const pick = (index: number) => {
    const row = rows[index];
    if (row === undefined) return false;
    if (row.value !== value) onChange(row.value);
    return true;
  };
  const { open, active, setActive, close, toggle, onKeyDown } = useSelectOnly({
    count: rows.length,
    pickedIndex,
    pick,
    nameAt: (index) => rows[index].label,
    optionId,
  });

  // The list aligns to the box's end when it would cross the viewport's end (40.2).
  const list = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  useLayoutEffect(() => {
    if (!open || !list.current) return;
    const box = list.current.parentElement?.getBoundingClientRect();
    if (box)
      setAtEnd(
        box.left + list.current.offsetWidth >
          document.documentElement.getBoundingClientRect().width,
      );
  }, [open]);

  return (
    <div className="mini-field dropdown">
      <span id={labelId} className={labelHidden ? 'visually-hidden' : undefined}>
        {label}
      </span>
      <div className="dropdown-anchor">
        <div
          role="combobox"
          tabIndex={0}
          aria-labelledby={labelId}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(active) : undefined}
          className={value === null ? 'dropdown-box' : 'dropdown-box is-set'}
          onClick={toggle}
          onKeyDown={onKeyDown}
          onBlur={close}
        >
          {rows[pickedIndex].label}
        </div>
        <div
          ref={list}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          className={atEnd ? 'dropdown-list is-end' : 'dropdown-list'}
          hidden={!open}
          // Keeps the focus on the box while a row is pressed.
          onMouseDown={(event) => event.preventDefault()}
        >
          {open
            ? rows.map((row, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox takes the keys
                <div
                  key={String(row.value)}
                  id={optionId(index)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === pickedIndex}
                  className={index === active ? 'dropdown-option is-active' : 'dropdown-option'}
                  // A move, not mouseenter: a list opening under a resting pointer keeps the
                  // keyboard's row.
                  onMouseMove={() => setActive(index)}
                  onClick={() => {
                    if (pick(index)) close();
                  }}
                >
                  {row.label}
                </div>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}
