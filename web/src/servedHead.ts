import type { DataRouter } from 'react-router';
import { tidyPath } from './navigation';

/** The site's name, the served title of no page in particular (index.html). */
const SITE = '몰루 아카이브';

/**
 * The server fills the head of index.html for the first page opened: its title and its canonical
 * link (plan 2026-12-31-search-opening, section 4). They belong to that page only. At the first
 * move to another path inside the app, the canonical link goes and the served title is the site's
 * name again, so a screen state with no title of its own (while loading, after a failure) never
 * shows the first page's, and a share menu never takes the first page's address.
 *
 * Call it before the first render: the head's one `<title>` then is the served one.
 */
export function forgetServedHeadOnLeave(
  router: Pick<DataRouter, 'subscribe' | 'state'>,
  head: HTMLHeadElement = document.head,
): () => void {
  const first = tidyPath(router.state.location.pathname);
  const served = head.querySelector('title');
  const unsubscribe = router.subscribe((state) => {
    if (tidyPath(state.location.pathname) === first) return;
    head.querySelector('link[rel="canonical"]')?.remove();
    if (served) served.textContent = SITE;
    unsubscribe();
  });
  return unsubscribe;
}
