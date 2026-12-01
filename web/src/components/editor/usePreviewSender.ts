import { useEffect, useRef, useState } from 'react';
import type { PreviewData, PreviewMessage } from '../../tactic/editor/preview';

/**
 * The editor's end of the preview channel: it answers a window's request with [data], sends every
 * new [data], and says when the editor leaves, by the router (the unmount) or with the page
 * (`pagehide`: a closed tab, a reload, a header link). Gives the channel's id, new for each editor
 * screen. [data] must keep its identity while nothing changes.
 */
export function usePreviewSender(data: PreviewData): string {
  const [id] = useState(() => crypto.randomUUID());
  const channel = useRef<BroadcastChannel | null>(null);
  const latest = useRef(data);

  // Declared before the effect that sends: the channel is there when the first data goes.
  useEffect(() => {
    const opened = new BroadcastChannel(id);
    channel.current = opened;
    const send = (message: PreviewMessage) => opened.postMessage(message);
    const sendContent = () => send({ type: 'content', data: latest.current });
    opened.onmessage = (event: MessageEvent<PreviewMessage>) => {
      if (event.data.type === 'request') sendContent();
    };
    const leave = () => send({ type: 'closed' });
    // A page that the browser brings back from its back-forward cache is here again.
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) sendContent();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', back);
      leave();
      opened.close();
      channel.current = null;
    };
  }, [id]);

  useEffect(() => {
    latest.current = data;
    channel.current?.postMessage({ type: 'content', data } satisfies PreviewMessage);
  }, [data]);

  return id;
}
