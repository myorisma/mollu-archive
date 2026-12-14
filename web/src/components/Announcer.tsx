import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

const AnnounceContext = createContext<((text: string) => void) | null>(null);

/**
 * A page's one live region: always there and empty at first, so a screen reader hears what is put
 * in it (a status inserted already filled may be heard or not). The same words again are a new
 * announcement: the region is emptied and they come back on the next frame, as the editor's.
 */
export function Announcer({ children }: { children: ReactNode }) {
  const [text, setText] = useState('');
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const announce = useCallback((next: string) => {
    cancelAnimationFrame(frame.current);
    setText('');
    frame.current = requestAnimationFrame(() => setText(next));
  }, []);
  return (
    <AnnounceContext value={announce}>
      {children}
      <p className="visually-hidden" aria-live="polite">
        {text}
      </p>
    </AnnounceContext>
  );
}

/** Says [text] through the [Announcer] above. */
export function useAnnounce(): (text: string) => void {
  const announce = use(AnnounceContext);
  if (!announce) throw new Error('useAnnounce needs an Announcer above it');
  return announce;
}
