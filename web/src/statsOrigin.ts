import { useLocation, useNavigate } from 'react-router';
import type { ListEntry } from './components/BackLink';
import { RAIDS_PATH } from './raids';

/**
 * The page of ours that opened 보스 통계 (direction.md 88.19): its path, its search and its history
 * entry's key (for the scroll place). It rides in the history entry's state, and every move on
 * `/stats` hands it on.
 */
export type StatsOrigin = { path: string } & ListEntry;

type Place = { pathname: string; search: string; key: string };

/** The entry state a link to `/stats` carries from the page at [place]. */
export function statsFrom({ pathname, search, key }: Place): { statsFrom: StatsOrigin } {
  return { statsFrom: { path: pathname, search, key } };
}

/** The origin in an entry's [state], or null when `/stats` was not opened from one of our pages. */
export function statsOrigin(state: unknown): StatsOrigin | null {
  return (state as { statsFrom?: StatsOrigin } | null)?.statsFrom ?? null;
}

/** The state that hands [state]'s origin on to the next entry on `/stats`; none without one. */
export function keepOrigin(state: unknown): { statsFrom: StatsOrigin } | undefined {
  const origin = statsOrigin(state);
  return origin ? { statsFrom: origin } : undefined;
}

/** A navigate on `/stats` that hands the entry's origin on to the next entry. */
export function useStatsNavigate(): (to: string, options?: { replace?: boolean }) => void {
  const navigate = useNavigate();
  const { state } = useLocation();
  return (to, options) => navigate(to, { ...options, state: keepOrigin(state) });
}

/**
 * The back link's words, path and entry: 「보스 정보」 from `/bosses` or a boss page, else
 * 「시즌 정보」, to `/raids` as it was when opened from there, and bare without an origin.
 */
export function statsBack(origin: StatsOrigin | null): {
  label: string;
  path: string;
  entry: ListEntry | null;
} {
  if (origin && (origin.path === '/bosses' || origin.path.startsWith(`${RAIDS_PATH}/`)))
    return { label: '보스 정보', path: origin.path, entry: origin };
  if (origin?.path === RAIDS_PATH) return { label: '시즌 정보', path: RAIDS_PATH, entry: origin };
  return { label: '시즌 정보', path: RAIDS_PATH, entry: null };
}
