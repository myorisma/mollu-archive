import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ToggleEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { useIcons } from '../GameIcons';
import { usePicture } from '../StudentFace';

/**
 * The star cell's radios in order (direction.md 27 "성급 star picker"): "1" to "5" the star, "w1" to
 * "w4" five stars and the unique weapon's star. The empty value "" has no radio of its own.
 */
const CHOICES: readonly { value: string; label: string; weapon: boolean }[] = [
  ...Array.from({ length: TACTIC_LIMITS.STAR_MAX - TACTIC_LIMITS.STAR_MIN + 1 }, (_, at) => {
    const star = TACTIC_LIMITS.STAR_MIN + at;
    return { value: String(star), label: `${star}성`, weapon: false };
  }),
  ...Array.from(
    { length: TACTIC_LIMITS.WEAPON_STAR_MAX - TACTIC_LIMITS.WEAPON_STAR_MIN + 1 },
    (_, at) => {
      const weapon = TACTIC_LIMITS.WEAPON_STAR_MIN + at;
      return { value: `w${weapon}`, label: `전무 ${weapon}`, weapon: true };
    },
  ),
];

/** Where the weapon's radios start: the second line. */
const FIRST_WEAPON = CHOICES.findIndex((choice) => choice.weapon);

/** Below this the cell is a chip that opens the picker in a popover (option S4). */
const PHONE = '(width < 37.5rem)';

type Levels = { stars: number; weapon: number };

/** How many gold and blue stars a value lights: "w3" is five and three. */
function levels(value: string): Levels {
  if (value.startsWith('w'))
    return { stars: TACTIC_LIMITS.STAR_MAX, weapon: Number(value.slice(1)) };
  return { stars: value === '' ? 0 : Number(value), weapon: 0 };
}

/** Whether the radio at [at] is lit by [shown]. */
function lights(shown: Levels, at: number): boolean {
  return at < FIRST_WEAPON ? at + 1 <= shown.stars : at - FIRST_WEAPON + 1 <= shown.weapon;
}

/** The value said in words, for the chip's name: "5성, 전무 3". Empty is nothing. */
function spoken(value: string): string {
  const { stars, weapon } = levels(value);
  if (stars === 0) return '';
  return weapon > 0 ? `${stars}성, 전무 ${weapon}` : `${stars}성`;
}

/** Follows the phone query; one subscription per cell, not one per render. jsdom has no matchMedia. */
function subscribePhone(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(PHONE);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function phoneNow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches;
}

/** Whether the window is a phone's, kept up with as it changes. */
function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, phoneNow, () => false);
}

/** The two star sprites as custom properties, each only while its picture is there and loads. */
export function useSprites() {
  const icons = useIcons();
  const star = usePicture(icons?.spec.star);
  const weapon = usePicture(icons?.spec.weaponStar);
  const style = {
    ...(star ? { '--sp-star': `url(${JSON.stringify(star)})` } : {}),
    ...(weapon ? { '--sp-weapon': `url(${JSON.stringify(weapon)})` } : {}),
  } as CSSProperties;
  return { star: star !== null, weapon: weapon !== null, style };
}

export type StarPickerProps = {
  /** The group's name: "에이미 성급". */
  label: string;
  /** '' or '1' to '5' or 'w1' to 'w4'. */
  value: string;
  /** Kept by "퍼펙트 적용": focusable and described, but nothing changes. */
  shut: boolean;
  invalid: boolean;
  describedBy?: string;
  /** The data-focus key ("고칠 곳" and a refused save's pointer). */
  focusKey: string;
  /** [move]: an arrow, Home or End moved the choice (a list filter replaces its address then). */
  onPick: (value: string, move?: boolean) => void;
};

/**
 * The 성장 표 star grade cell (direction.md 27 "성급 star picker"): 5 gold stars over 4 blue 전무
 * stars as a radio group, or below 37.5rem a chip with the value that opens the same group in a
 * popover. There is no radio for "none": the lit last star pressed again, or Delete or Backspace in
 * the group, empties the value.
 */
export function StarPicker(props: StarPickerProps) {
  return usePhone() ? <StarChip {...props} /> : <StarGroup {...props} />;
}

type GroupProps = StarPickerProps & {
  /** In the phone's popover: a press closes it, and so do Enter and Escape. */
  onDone?: () => void;
};

/** The radio group itself, also a filter chip's grade (direction.md 40.7). */
export function StarGroup({
  label,
  value,
  shut,
  invalid,
  describedBy,
  focusKey,
  onPick,
  onDone,
}: GroupProps) {
  const sprites = useSprites();
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  // The radio with the focus keeps the tab stop while it has it, even when the value empties.
  const [focused, setFocused] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const checked = CHOICES.findIndex((choice) => choice.value === value);
  // With no value the tab stop is "1성" (no slot for none; AI proposal, direction.md 27).
  const tabStop = focused ?? Math.max(checked, 0);
  const lit = levels(value);
  const preview = hover === null || shut ? null : levels(CHOICES[hover].value);

  function moveTo(at: number) {
    onPick(CHOICES[at].value, true);
    radios.current[at]?.focus();
  }

  function press(at: number, event: MouseEvent<HTMLButtonElement>) {
    if (shut) {
      event.currentTarget.focus();
      return;
    }
    // A pointer's press on the lit last star empties; a key's press (detail 0) only picks, as a
    // radio does.
    const again = at === checked && event.detail > 0;
    onPick(again ? '' : CHOICES[at].value);
    onDone?.();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const at = Number((event.target as HTMLElement).dataset.at ?? tabStop);
    const last = CHOICES.length - 1;
    const to: Record<string, number> = {
      ArrowRight: at === last ? 0 : at + 1,
      ArrowDown: at === last ? 0 : at + 1,
      ArrowLeft: at === 0 ? last : at - 1,
      ArrowUp: at === 0 ? last : at - 1,
      Home: 0,
      End: last,
    };
    if (event.key === 'Escape' && onDone) {
      event.preventDefault();
      onDone();
      return;
    }
    if (event.key in to) {
      event.preventDefault();
      if (!shut) moveTo(to[event.key]);
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (!shut) onPick('');
      return;
    }
    if (event.key === 'Enter' && onDone) {
      event.preventDefault();
      if (!shut) onPick(CHOICES[at].value);
      onDone();
    }
  }

  const radio = (at: number) => {
    const choice = CHOICES[at];
    const on = lights(lit, at);
    const sprite = choice.weapon ? sprites.weapon : sprites.star;
    const className = [
      'star-pick-s',
      choice.weapon ? 'is-weapon' : 'is-star',
      sprite && 'is-sprite',
      on && 'is-on',
      preview && !on && lights(preview, at) && 'is-preview',
      preview && on && !lights(preview, at) && 'is-fading',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      // biome-ignore lint/a11y/useSemanticElements: a press on the checked star empties it, which a native radio cannot do
      <button
        key={choice.value}
        ref={(element) => {
          radios.current[at] = element;
        }}
        type="button"
        role="radio"
        className={className}
        aria-checked={at === checked}
        aria-label={choice.label}
        aria-disabled={shut || undefined}
        tabIndex={at === tabStop ? 0 : -1}
        data-at={at}
        data-focus={!onDone && at === tabStop ? focusKey : undefined}
        onClick={(event) => press(at, event)}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') setHover(at);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <i aria-hidden="true" />
      </button>
    );
  };

  return (
    <div
      role="radiogroup"
      className="star-pick"
      style={sprites.style}
      aria-label={label}
      aria-disabled={shut || undefined}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const at = (event.target as HTMLElement).dataset.at;
        if (at !== undefined) setFocused(Number(at));
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(null);
      }}
    >
      <span className="star-pick-line">
        {CHOICES.slice(0, FIRST_WEAPON).map((_, at) => radio(at))}
      </span>
      <span className="star-pick-line">
        {CHOICES.slice(FIRST_WEAPON).map((_, at) => radio(FIRST_WEAPON + at))}
      </span>
    </div>
  );
}

/** Puts the popover under the chip (over it when there is no room below), inside the screen edge. */
function placeUnder(button: HTMLElement | null, box: HTMLElement | null) {
  if (!button || !box) return;
  const edge = 8;
  const at = button.getBoundingClientRect();
  const left = Math.max(
    edge,
    Math.min(
      at.left,
      document.documentElement.getBoundingClientRect().width - box.offsetWidth - edge,
    ),
  );
  let top = at.bottom + 4;
  if (top + box.offsetHeight > window.innerHeight - edge && at.top - box.offsetHeight - 4 >= edge) {
    top = at.top - box.offsetHeight - 4;
  }
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
}

const popoverWorks = () =>
  typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

/**
 * The phone's chip (option S4): the value as star icons and digits, "–" when empty, and a press
 * opens the same radio group in a popover. The Popover API puts it in the top layer, out of the
 * table scroller's clip; it is placed under the chip and kept inside the screen edge.
 */
function StarChip(props: StarPickerProps) {
  const { label, value, shut, invalid, describedBy, focusKey } = props;
  const sprites = useSprites();
  const popId = useId();
  const chip = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { stars, weapon } = levels(value);
  const native = popoverWorks();

  const place = () => placeUnder(chip.current, pop.current);

  // Opened: placed before it is painted, the focus on the checked star (or 1성), and kept under the
  // chip while the page or the table scrolls.
  useLayoutEffect(() => {
    if (!open) return;
    const follow = () => placeUnder(chip.current, pop.current);
    follow();
    pop.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus();
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);
  function close() {
    if (native && pop.current?.matches(':popover-open')) pop.current.hidePopover();
    setOpen(false);
    chip.current?.focus();
  }

  return (
    <>
      <button
        ref={chip}
        type="button"
        className="star-chip"
        style={sprites.style}
        data-focus={focusKey}
        aria-expanded={shut ? undefined : open}
        aria-controls={shut ? undefined : popId}
        aria-disabled={shut || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        // The browser opens and closes it, and keeps the chip out of the outside press that closes.
        popoverTarget={native && !shut ? popId : undefined}
        onClick={() => {
          if (!native && !shut) setOpen((now) => !now);
        }}
      >
        {/* Not an aria-label: axe holds that against the drawn digits, which it reads as one word. */}
        <span className="visually-hidden">{[label, spoken(value)].filter(Boolean).join(' ')}</span>
        {stars === 0 ? (
          <span className="star-chip-none" aria-hidden="true">
            –
          </span>
        ) : (
          <span className="star-chip-value" aria-hidden="true">
            <i className={sprites.star ? 'star-chip-i is-star is-sprite' : 'star-chip-i is-star'} />
            <b>{stars}</b>
            {weapon > 0 && (
              <>
                <i
                  className={
                    sprites.weapon ? 'star-chip-i is-weapon is-sprite' : 'star-chip-i is-weapon'
                  }
                />
                <b>{weapon}</b>
              </>
            )}
          </span>
        )}
        <span className="star-chip-caret" aria-hidden="true" />
      </button>
      {!shut && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the popover's own toggle events, and the focus leaving it
        <div
          ref={pop}
          id={popId}
          className="star-pop"
          popover={native ? 'auto' : undefined}
          hidden={!native && !open}
          onBeforeToggle={(event: ToggleEvent<HTMLDivElement>) => {
            if (event.newState === 'open') place();
          }}
          onToggle={(event: ToggleEvent<HTMLDivElement>) => setOpen(event.newState === 'open')}
          onBlur={(event) => {
            const to = event.relatedTarget as Node | null;
            if (open && to !== null && !event.currentTarget.contains(to) && to !== chip.current) {
              if (native) event.currentTarget.hidePopover();
              setOpen(false);
            }
          }}
        >
          {open && <StarGroup {...props} onDone={close} />}
        </div>
      )}
    </>
  );
}
