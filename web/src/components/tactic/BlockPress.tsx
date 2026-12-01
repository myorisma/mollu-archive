import type { ReactNode } from 'react';

/** How the editor presses a block of the chosen card (direction.md 5.8 "블록"). */
export type BlockPress = { pressed: boolean; onPress: () => void; focusKey: string };

/**
 * What dragging adds to a block's item in the editor (direction.md 5.8 "끄는 중 모양과 놓일 자리"):
 * [itemRef] takes the item, [extra] goes inside it, and [state] says how it is drawn: carried (the
 * empty place where it is), away (carried and to land elsewhere) or settled (just dropped).
 */
export type BlockDrag = {
  itemRef: (element: Element | null) => void;
  state: 'carried' | 'away' | 'settled' | null;
  extra: ReactNode;
};

/** The attributes of a block's item for its [BlockDrag]. */
export function dragAttributes(drag?: BlockDrag) {
  if (!drag) return {};
  return {
    ref: drag.itemRef,
    'data-drag-source': drag.state === 'carried' || drag.state === 'away' || undefined,
    'data-away': drag.state === 'away' || undefined,
    'data-settled': drag.state === 'settled' || undefined,
  };
}

/**
 * A block's content, as it is on the read screen, or inside a button when the editor presses it:
 * the button's ::after covers the whole block (styles.css, .block-press), and the hidden texts
 * make its name ("EX 시로코, 대상 보스"). A button holds phrasing content only, which the
 * blocks are made of.
 */
export function BlockContent({ press, children }: { press?: BlockPress; children: ReactNode }) {
  if (!press) return <>{children}</>;
  return (
    <button
      type="button"
      className="block-press"
      aria-pressed={press.pressed}
      data-focus={press.focusKey}
      onClick={press.onPress}
    >
      {children}
    </button>
  );
}

/** The class of a block's item: its kind, and the editor's outline when it is the chosen one. */
export function blockClass(base: string, press?: BlockPress): string {
  return press?.pressed ? `${base} is-chosen` : base;
}
