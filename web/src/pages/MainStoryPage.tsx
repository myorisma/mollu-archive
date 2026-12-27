import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  fetchMainStory,
  type MainStory,
  type MainStoryChapter,
  type MainStoryVolume,
} from '../api';
import { useFace } from '../components/StudentFace';
import { SoonTag, Tag } from '../components/Tag';
import { eventPath, eventTitle } from '../events';
import {
  chapterAnchor,
  chapterDates,
  chapterLabel,
  latestChapter,
  partAnchor,
  targetOf,
  volumeSpan,
} from '../mainStory';
import { useArrivalFocus } from '../useArrivalFocus';

type Answer = { status: 'loaded'; story: MainStory } | { status: 'failed' };

/**
 * `/stories/main`, 메인 스토리 (spec 7, direction.md 91 and 91.1; beta): every entered chapter in
 * story order, 1부 first, as the server sends it. A jump row under the h1, and the item the
 * address's hash names gets the landing mark once the rows are in, set and scrolled to here since
 * `:target` does not follow a move inside the app.
 */
export function MainStoryPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);
  const location = useLocation();

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    fetchMainStory(controller.signal)
      .then((story) => {
        if (!controller.signal.aborted) setAnswer({ status: 'loaded', story });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ status: 'failed' });
      });
    return () => controller.abort();
  }, [reloads]);

  const story = answer?.status === 'loaded' ? answer.story : null;
  const ids = useMemo(() => new Set(story ? anchorsOf(story) : []), [story]);
  const landed = targetOf(ids, location.hash);

  // Each jump (a new location key) scrolls to its item, the same one twice included.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the trigger
  useEffect(() => {
    if (landed) document.getElementById(landed)?.scrollIntoView({ block: 'start' });
  }, [landed, location.key]);

  // The mark's ease starts again on each jump: the marked item is drawn anew under this key.
  const keyOf = (id: string) => (id === landed ? `${id} ${location.key}` : id);

  return (
    <div className="ms">
      <title>메인 스토리 · 몰루 아카이브</title>
      <div className="ev-title">
        <h1 ref={heading} tabIndex={-1}>
          메인 스토리
        </h1>
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      {answer === null && <p role="status">불러오는 중입니다.</p>}
      {answer?.status === 'failed' && (
        <div className="list-failed">
          <p role="alert" className="error">
            메인 스토리를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
          <p>
            <button
              type="button"
              className="text-action"
              onClick={() => {
                // The pressed button goes with the panel: the focus waits on the h1 (rules §12).
                heading.current?.focus();
                setAnswer(null);
                setReloads((count) => count + 1);
              }}
            >
              다시 불러오기
            </button>
          </p>
        </div>
      )}
      {story &&
        (story.parts.length === 0 ? (
          <div className="list-empty">
            <p>아직 기록한 메인 스토리가 없습니다.</p>
          </div>
        ) : (
          <>
            <JumpRow story={story} />
            {story.parts.map((part) => (
              <section key={part.part} className="ms-part" aria-labelledby={partAnchor(part.part)}>
                <h2
                  key={keyOf(partAnchor(part.part))}
                  id={partAnchor(part.part)}
                  className="ms-part-head"
                  data-landed={partAnchor(part.part) === landed ? '' : undefined}
                >
                  {part.part}부
                </h2>
                {part.volumes.map((volume) => (
                  <section key={volume.volume} className="ms-volume">
                    <VolumeHead volume={volume} />
                    <ol className="ms-rows">
                      {volume.chapters.map((chapter) => {
                        const id = chapterAnchor({
                          ...chapter,
                          part: part.part,
                          volume: volume.volume,
                        });
                        return (
                          <ChapterRow
                            key={keyOf(id)}
                            id={id}
                            chapter={chapter}
                            landed={id === landed}
                          />
                        );
                      })}
                    </ol>
                  </section>
                ))}
              </section>
            ))}
          </>
        ))}
    </div>
  );
}

function anchorsOf(story: MainStory): string[] {
  return story.parts.flatMap((part) => [
    partAnchor(part.part),
    ...part.volumes.flatMap((volume) =>
      volume.chapters.map((chapter) =>
        chapterAnchor({ ...chapter, part: part.part, volume: volume.volume }),
      ),
    ),
  ]);
}

/** 「1부」, 「2부」 … and 「최신 장으로」 (91.1): anchor links in a wrapping row, not sticky. */
function JumpRow({ story }: { story: MainStory }) {
  const latest = latestChapter(story, new Date());
  return (
    <nav className="ms-jumps" aria-label="바로 가기">
      {story.parts.map((part) => (
        <Link key={part.part} to={{ hash: partAnchor(part.part) }}>
          {part.part}부
        </Link>
      ))}
      {latest && <Link to={{ hash: encodeURIComponent(latest) }}>최신 장으로</Link>}
    </nav>
  );
}

/** The banner whole, or the empty plate (the h3 names the volume), the h3, its original, its span. */
function VolumeHead({ volume }: { volume: MainStoryVolume }) {
  const banner = useFace(volume.bannerUrl);
  const span = volumeSpan(volume);
  return (
    <div className="ms-volume-head">
      <span className={banner.src ? 'ms-banner' : 'ms-banner is-plate'} aria-hidden="true">
        {banner.src && <img src={banner.src} alt="" onError={banner.fail} />}
      </span>
      <h3>{volume.volume}</h3>
      {volume.volumeOriginal && (
        <p className="ms-original" lang="ja">
          {volume.volumeOriginal}
        </p>
      )}
      {span && <p className="ms-span">{span}</p>}
    </div>
  );
}

/**
 * One chapter and half (91.1): the name, the title in quotes, the Japanese original (sent only
 * while Korea has none), one line per linked event; the dates in a column of their own; the key
 * art, if any, in the row's last column.
 */
function ChapterRow({
  id,
  chapter,
  landed,
}: {
  id: string;
  chapter: MainStoryChapter;
  landed: boolean;
}) {
  const art = useFace(chapter.pictureUrl);
  const dates = chapterDates(chapter);
  return (
    <li id={id} className="ms-row" data-landed={landed ? '' : undefined}>
      <div className="ms-text">
        <p className="ms-name-line">
          <span className="ms-name">{chapterLabel(chapter)}</span>
          {dates.soon && <SoonTag />}
        </p>
        {chapter.chapterTitle && <p className="ms-title">“{chapter.chapterTitle}”</p>}
        {chapter.chapterTitleOriginal && (
          <p className="ms-original" lang="ja">
            {chapter.chapterTitleOriginal}
          </p>
        )}
        {chapter.events.length > 0 && (
          <ul className="ms-events">
            {chapter.events.map((event) => {
              const text = `이벤트 스토리 · ${eventTitle(event)}`;
              return (
                <li key={event.eventId}>
                  <Link to={eventPath(event.eventId)} title={text}>
                    {text}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ul className="ms-dates">
        {dates.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <span className="ms-art">{art.src && <img src={art.src} alt="" onError={art.fail} />}</span>
    </li>
  );
}
