// The reference video's player (plan step 11, section 7.2; direction.md 5.10 "참고 영상 재생 창").
// Only an address read as YouTube's gets "참고 영상" (the read screen head), and the player is youtube-nocookie's, made
// only after the press: before it nothing goes to YouTube.

/** A YouTube video the player can show: its id and where it starts, in seconds (0: the start). */
export type YouTubeVideo = { id: string; start: number };

/** The hosts of youtube.com, with "www." and "m." (plan 7.2). */
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

/** The paths of youtube.com whose next segment is the id. */
const ID_PATHS = new Set(['shorts', 'live', 'embed']);

/** A video id: 11 of these letters, nothing else (plan 7.2). */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** A start time: plain seconds ("90", "90s") or hours, minutes and seconds ("1h2m3s", "1m30s"). */
const START = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/;

/** The start in whole seconds, 0 for none or one that does not read. */
function startSeconds(value: string | null): number {
  if (!value) return 0;
  const parts = START.exec(value);
  if (!parts) return 0;
  const [, hours = '0', minutes = '0', seconds = '0'] = parts;
  const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return Number.isSafeInteger(total) ? total : 0;
}

/**
 * The video of [url] when it is one of the addresses plan 7.2 lists: `youtube.com/watch?v=`,
 * `youtu.be/`, `youtube.com/shorts/`, `youtube.com/live/` and `youtube.com/embed/` (http or
 * https, youtube.com also with "www." and "m."), with an id of 11 letters. `t` or `start` gives
 * the start. Anything else is null: the screen then shows the link alone.
 */
export function youTubeVideo(url: string): YouTubeVideo | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase();
  // An empty segment at the end is a trailing slash.
  const segments = parsed.pathname.split('/').slice(1);
  if (segments.at(-1) === '' && segments.length > 1) segments.pop();

  let id: string | null = null;
  if (host === 'youtu.be') {
    if (segments.length === 1) id = segments[0];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments.length === 1 && segments[0] === 'watch') id = parsed.searchParams.get('v');
    else if (segments.length === 2 && ID_PATHS.has(segments[0])) id = segments[1];
  }
  if (id === null || !VIDEO_ID.test(id)) return null;
  const start = startSeconds(parsed.searchParams.get('t') ?? parsed.searchParams.get('start'));
  return { id, start };
}

/** The player's address: youtube-nocookie's, playing at once (one press plays, plan 7.2). */
export function playerUrl(video: YouTubeVideo): string {
  const query = new URLSearchParams({ autoplay: '1' });
  if (video.start > 0) query.set('start', String(video.start));
  return `https://www.youtube-nocookie.com/embed/${video.id}?${query}`;
}
