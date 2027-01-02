import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { EventDetail } from '../api';
import { PlayIcon } from '../components/icons';
import { useVideo, VideoPlayer } from '../components/tactic/VideoPlayer';
import { eventVideoHalves, REGION_WORD, watchUrl } from '../eventVideos';
import { EventArt } from './EventsPage';

/** The words in the list place while its video plays in the small player (90.8). */
const MINI_NOTE = '작은 플레이어에서 재생 중';

/**
 * The page's one video (90.8 "One player at a time"): the tactic page's player and its state, and
 * which plate it opened from. A press on another plate while one plays moves the player there.
 */
export function useEventVideo() {
  const video = useVideo();
  const [current, setCurrent] = useState<string | null>(null);
  // The pressed plate's place and its top on the screen, at a move to another plate.
  const kept = useRef<{ place: Element; top: number } | null>(null);
  // The open player closes as the new one opens: content above the pressed place may change
  // height, and where the browser does not hold the content (Safari) the place would jump.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each move to another plate
  useLayoutEffect(() => {
    const place = kept.current;
    kept.current = null;
    if (!place?.place.isConnected) return;
    const shift = place.place.getBoundingClientRect().top - place.top;
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
  }, [current]);
  // useVideo moves the focus only when the player opens or closes; a move to another plate keeps
  // it open, so the new player takes the focus here.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each move to another plate
  useEffect(() => {
    if (video.open) video.frame.current?.focus({ preventScroll: true });
  }, [current]);
  return {
    video,
    current,
    play: (key: string, pressed: Element) => {
      const place = pressed.closest('li') ?? pressed;
      if (video.open) kept.current = { place, top: place.getBoundingClientRect().top };
      setCurrent(key);
      if (!video.open) video.toggle();
    },
  };
}

export type EventVideo = ReturnType<typeof useEventVideo>;

/**
 * One plate and, once pressed, the player in its place (90.8): nothing of YouTube before the press.
 * [picture] is what the plate shows under its ▶ mark; a [title] makes it a text link instead, the
 * title on one line (a guide's 참고 영상, 90.8). [start] is the second the player starts at.
 */
export function Plate({
  playKey,
  videoId,
  name,
  picture,
  className,
  eventVideo,
  title,
  start = 0,
}: {
  playKey: string;
  videoId: string;
  name: string;
  picture: ReactNode;
  className: string;
  eventVideo: EventVideo;
  title?: string;
  start?: number;
}) {
  const { video, current, play } = eventVideo;
  const mine = current === playKey;
  // A plate that goes while its video plays (its card left with a 원본 | 복각 switch) closes the
  // player, so it never comes back playing without a press.
  const playing = useRef(false);
  playing.current = mine && video.open;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the plate goes
  useEffect(
    () => () => {
      if (playing.current) video.close();
    },
    [],
  );
  if (mine && video.open)
    return (
      <VideoPlayer
        youTube={{ id: videoId, start }}
        url={watchUrl(videoId)}
        video={video}
        miniNote={MINI_NOTE}
      />
    );
  // The last plate pressed gets the focus back when its player closes.
  const press = {
    ref: mine ? video.button : undefined,
    type: 'button' as const,
    className,
    'aria-expanded': false,
    onClick: (event: MouseEvent<HTMLButtonElement>) => play(playKey, event.currentTarget),
  };
  if (title)
    return (
      <button {...press} title={title}>
        {title}
      </button>
    );
  return (
    <button {...press}>
      {picture}
      {/* The ▶ alone in its 36px plate (90.8, user 2027-01-02): the whole plate is the press. */}
      <span className="read-play is-icon" aria-hidden="true">
        <PlayIcon />
      </span>
      {/* The name, "영상 재생: 한국 PV" (90.8), in words, not aria-label: an event with no
          picture shows its name card in the plate, which aria-label would not match. */}
      <span className="visually-hidden">영상 재생: {name}</span>
    </button>
  );
}

/**
 * 영상 (90.8): h2, then h3 한국 and h3 일본, each video the event's own picture with the play mark
 * and our label under it. One region empty: one line; no video at all: no block.
 */
export function EventVideos({ event, eventVideo }: { event: EventDetail; eventVideo: EventVideo }) {
  const halves = eventVideoHalves(event.eventId);
  if (!halves) return null;
  const { video, current } = eventVideo;
  return (
    <section className="ev-block is-first ev-videos" aria-labelledby="ev-videos-head">
      <h2 id="ev-videos-head">영상</h2>
      <div className="ev-video-halves">
        {(['kr', 'jp'] as const).map((region) => (
          <div key={region} className="ev-half">
            <h3>{REGION_WORD[region]}</h3>
            {halves[region].length === 0 ? (
              <p className="ev-none">아직 넣은 {REGION_WORD[region]} 공식 영상이 없어요.</p>
            ) : (
              <ul className="ev-video-list">
                {halves[region].map(({ videoId, label }) => {
                  const playKey = `${region}-${videoId}`;
                  const open = video.open && current === playKey;
                  return (
                    <li key={videoId} className={open ? 'ev-video is-open' : 'ev-video'}>
                      <Plate
                        playKey={playKey}
                        videoId={videoId}
                        name={`${REGION_WORD[region]} ${label}`}
                        picture={
                          // No picture: the plain plate, not the name card (design, 2026-12-27).
                          event.keyArtUrl || event.bannerUrl ? (
                            <EventArt event={event} />
                          ) : (
                            <span className="ev-art is-plain" />
                          )
                        }
                        className="ev-video-plate"
                        eventVideo={eventVideo}
                      />
                      <p className="ev-video-label">{label}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
