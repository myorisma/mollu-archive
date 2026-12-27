import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useSelectOnly } from './useSelectOnly';

/**
 * The site dropdown (direction.md 40.2): a pick from a list of words, in place of a native select
 * (40.4). A select-only combobox in the boss picker's family, with its keys (useSelectOnly): the
 * focus stays on the box, arrows on the closed box only open the list, and a pick commits on
 * Enter, Space, Tab or a press. [empty] is the first row, the value null ("전체", "제한 없음");
 * without it every row is an option (the boss page's 시즌, 88.8). An option with [short] and [detail]
 * opts into a narrow form: under 19rem of field the box shows [short], and the row [short] over a
 * muted [detail]; the row's name stays [label]. [drawn] is drawn in place of [label] (a word in
 * English with its Korean hidden, direction.md 100); [label] stays the words for typing ahead.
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
  options: readonly {
    value: T;
    label: string;
    drawn?: ReactNode;
    short?: string;
    detail?: string;
  }[];
  onChange: (value: T | null) => void;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const rows: readonly {
    value: T | null;
    label: string;
    drawn?: ReactNode;
    short?: string;
    detail?: string;
  }[] = empty === undefined ? options : [{ value: null, label: empty }, ...options];
  const narrow = options.some((option) => option.short !== undefined);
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

  const { list, atEnd } = useListAtEnd(open);

  return (
    <div className={narrow ? 'mini-field dropdown has-short' : 'mini-field dropdown'}>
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
          {rows[pickedIndex].short === undefined ? (
            (rows[pickedIndex].drawn ?? rows[pickedIndex].label)
          ) : (
            <>
              <span className="dropdown-line is-full">{rows[pickedIndex].label}</span>
              <span className="dropdown-line is-short">{rows[pickedIndex].short}</span>
            </>
          )}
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
                  aria-label={row.short === undefined ? undefined : row.label}
                  className={index === active ? 'dropdown-option is-active' : 'dropdown-option'}
                  // A move, not mouseenter: a list opening under a resting pointer keeps the
                  // keyboard's row.
                  onMouseMove={() => setActive(index)}
                  onClick={() => {
                    if (pick(index)) close();
                  }}
                >
                  {row.short === undefined ? (
                    (row.drawn ?? row.label)
                  ) : (
                    <>
                      <span className="dropdown-line is-full">{row.label}</span>
                      <span className="dropdown-two">
                        <span className="dropdown-line">{row.short}</span>
                        <span className="dropdown-line dropdown-detail">{row.detail}</span>
                      </span>
                    </>
                  )}
                </div>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}

/** The list aligns to the box's end when it would cross the viewport's end (40.2). */
function useListAtEnd(open: boolean) {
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
  return { list, atEnd };
}

/**
 * The site dropdown's multi-pick mode (direction.md 82.6): a `listbox` with
 * `aria-multiselectable`, each row a toggle with its check at the left. The list stays open while
 * picking (useSelectOnly [keepOpen]); Esc, a press outside or the box again closes it. The closed box
 * reads "전체" with nothing picked, the one [name] with one, "{first} 외 {n}" with more. A row draws
 * its [label] (an icon and words), its [name] when left out; [title] is the full name of a short one.
 */
export function MultiDropdown<T extends string>({
  label,
  values,
  options,
  onChange,
}: {
  label: string;
  values: readonly T[];
  options: readonly { value: T; name: string; label?: ReactNode; title?: string }[];
  onChange: (values: T[]) => void;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const picked = options.filter((option) => values.includes(option.value));
  const words =
    picked.length === 0
      ? '전체'
      : picked.length === 1
        ? picked[0].name
        : `${picked[0].name} 외 ${picked.length - 1}`;
  const pick = (index: number) => {
    const option = options[index];
    if (option === undefined) return false;
    onChange(
      values.includes(option.value)
        ? values.filter((value) => value !== option.value)
        : options
            .filter((each) => each === option || values.includes(each.value))
            .map((each) => each.value),
    );
    return true;
  };
  const first = options.findIndex((option) => values.includes(option.value));
  const { open, active, setActive, close, toggle, onKeyDown } = useSelectOnly({
    count: options.length,
    pickedIndex: Math.max(0, first),
    pick,
    nameAt: (index) => options[index].name,
    optionId,
    keepOpen: true,
  });
  const { list, atEnd } = useListAtEnd(open);
  // In a scrolling panel (82.2) the list may open past the area's end: the area scrolls to show it
  // whole, after the active row was brought in.
  useEffect(() => {
    if (open) list.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, list]);

  return (
    <div className="mini-field dropdown is-multi">
      <span id={labelId}>{label}</span>
      <div className="dropdown-anchor">
        <div
          role="combobox"
          tabIndex={0}
          aria-labelledby={labelId}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(active) : undefined}
          className={picked.length === 0 ? 'dropdown-box' : 'dropdown-box is-set'}
          onClick={toggle}
          onKeyDown={onKeyDown}
          onBlur={close}
        >
          <span className="dropdown-words">{words}</span>
        </div>
        <div
          ref={list}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          aria-multiselectable="true"
          className={atEnd ? 'dropdown-list is-end' : 'dropdown-list'}
          hidden={!open}
          // Keeps the focus on the box while a row is pressed.
          onMouseDown={(event) => event.preventDefault()}
        >
          {open
            ? options.map((option, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox takes the keys
                <div
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={values.includes(option.value)}
                  title={option.title}
                  className={
                    index === active
                      ? 'dropdown-option is-multi is-active'
                      : 'dropdown-option is-multi'
                  }
                  onMouseMove={() => setActive(index)}
                  onClick={() => {
                    setActive(index);
                    pick(index);
                  }}
                >
                  {option.label ?? option.name}
                </div>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}
