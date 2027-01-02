import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from 'react';

/** The keys of the tactic editor (direction.md 32.4), as the 단축키 list says them. */
const KEYS: { keys: string[][]; words: ReactNode }[] = [
  { keys: [['1'], ['6']], words: '고른 카드에 EX 넣기 (팔레트의 숫자)' },
  { keys: [['Esc']], words: '열린 카드 닫기' },
  { keys: [['Ctrl', 'Z']], words: '실행 취소' },
  {
    keys: [['Ctrl', 'Shift', 'Z']],
    words: (
      <>
        다시 실행 (<Combo keys={['Ctrl', 'Y']} />도 됨)
      </>
    ),
  },
  { keys: [['Ctrl', 'V']], words: '고른 카드에 그림 붙여넣기' },
];

function Combo({ keys }: { keys: string[] }) {
  return keys.map((key, index) => (
    <Fragment key={key}>
      {index > 0 && '+'}
      <kbd>{key}</kbd>
    </Fragment>
  ));
}

/** A small keyboard before the button's word. */
function KeysIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="tool-icon">
      <path
        d="M1.5 4h13v8h-13z M4 6.5h1 M7.5 6.5h1 M11 6.5h1 M5 9.5h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The 단축키 button of the editor head and its list (direction.md 32.8 "단축키", Q5 가). It opens
 * and closes like the rail's flyouts (SiteFrame.tsx useFlyout): a press toggles it; Esc on it (the
 * focus back to the button), a press outside it or the focus leaving it closes it.
 */
export function ShortcutsMenu() {
  const [open, setOpen] = useState(false);
  const owner = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    const box = owner.current;
    if (!open || !box) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body && !box.contains(focused)) return;
      event.preventDefault();
      button.current?.focus();
      setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!box.contains(event.target as Node)) setOpen(false);
    };
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !box.contains(next)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    box.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      box.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);

  return (
    <div className="keys-menu" ref={owner}>
      <button
        type="button"
        ref={button}
        className="popup-button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((now) => !now)}
      >
        <KeysIcon />
        단축키
      </button>
      <div id={listId} className="keys-menu-list" hidden={!open}>
        <p className="keys-menu-note">글자 칸에 쓰는 중에는 듣지 않습니다</p>
        <p className="keys-menu-head">택틱 수정</p>
        <dl>
          {KEYS.map(({ keys, words }) => (
            <div key={keys.join()}>
              <dt>
                {keys.map((combo, index) => (
                  <Fragment key={combo.join()}>
                    {index > 0 && '–'}
                    <Combo keys={combo} />
                  </Fragment>
                ))}
              </dt>
              <dd>{words}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
