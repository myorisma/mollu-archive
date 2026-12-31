import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigationType } from 'react-router';
import { fetchMainStory, type MainStory } from '../api';
import { useFace } from '../components/StudentFace';
import { SoonTag, Tag } from '../components/Tag';
import { eventPath, eventTitle } from '../events';
import {
  chapterAnchor,
  chapterDates,
  chapterLabel,
  latestChapter,
  partAnchor,
  type StoryChapter,
  targetOf,
  volumeSpan,
} from '../mainStory';
import { useArrivalFocus } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';

/**
 * From this many characters a volume name is one size smaller (rules 6): the longest real one, 22,
 * fits at full size at 320.
 */
const LONG_VOLUME = 24;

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
  const navigationType = useNavigationType();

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

  // Back from an event page puts the page where it was, once the rows are in.
  useScrollPlace(story !== null);

  // Each jump (a new location key) scrolls to its item, the same one twice included, and takes the
  // focus there, so Tab and a screen reader go on from it; the focus scrolls nothing again (91.2).
  // Pressing the menu item further down (a new entry with no hash) goes back to the top and the h1,
  // as /news does. Back and Forward to a place already scrolled keep it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the trigger, the type is read for it
  useEffect(() => {
    if (navigationType === 'POP' && window.scrollY > 0) return;
    if (landed) {
      const target = document.getElementById(landed);
      target?.scrollIntoView({ block: 'start' });
      target?.focus({ preventScroll: true });
    } else if (!location.hash && navigationType !== 'POP') {
      window.scrollTo(0, 0);
      heading.current?.focus();
    }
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
            {hasUnofficial(story) && (
              <p className="ms-unofficial-note">
                <UnofficialTag />
                공식 공지에 없는 일본 날짜예요.
              </p>
            )}
            {story.parts.map((part) => (
              <section key={part.part} className="ms-part" aria-labelledby={partAnchor(part.part)}>
                <h2
                  key={keyOf(partAnchor(part.part))}
                  id={partAnchor(part.part)}
                  className="ms-part-head"
                  tabIndex={-1}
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

function hasUnofficial(story: MainStory): boolean {
  return story.parts.some((part) =>
    part.volumes.some((volume) =>
      volume.chapters.some((chapter: StoryChapter) => chapter.jpDateUnofficial && chapter.jp),
    ),
  );
}

/**
 * 「비공식」 after a Japanese date no official notice gives (91.2): the shared tag, read as 「비공식
 * 날짜」 by its hidden word, 6px after the date on the same line.
 */
function UnofficialTag() {
  return (
    <span className="ms-unofficial">
      <Tag tone="muted" look="soft" size="s">
        비공식<span className="visually-hidden"> 날짜</span>
      </Tag>
    </span>
  );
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

/**
 * The banner whole, the h3, its original, its span (91.3). A linked banner shows the plate while it
 * loads and once it fails; a volume with no banner has no plate at all and starts with its h3.
 */
function VolumeHead({ volume }: { volume: MainStory['parts'][number]['volumes'][number] }) {
  const banner = useFace(volume.bannerUrl);
  const [loaded, setLoaded] = useState(false);
  const span = volumeSpan(volume);
  return (
    <div className="ms-volume-head">
      {volume.bannerUrl && (
        <span
          className={banner.src && loaded ? 'ms-banner' : 'ms-banner is-plate'}
          aria-hidden="true"
        >
          {banner.src && (
            <img
              src={banner.src}
              alt=""
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={banner.fail}
            />
          )}
        </span>
      )}
      <h3
        className={[...volume.volume].length >= LONG_VOLUME ? 'is-long' : ''}
        title={volume.volume}
      >
        {volume.volume}
      </h3>
      {volume.volumeOriginal && (
        <p className="ms-original" lang="ja">
          {volume.volumeOriginal}
        </p>
      )}
      {span && (
        <p className="ms-span">
          {span.text}
          {span.unofficial && <UnofficialTag />}
        </p>
      )}
    </div>
  );
}

/**
 * One chapter and half (91.1): the name (「프롤로그」 for a prologue, 91.3), the title in quotes (none when
 * a prologue's title would repeat its volume's 「프롤로그」), the Japanese original (sent only
 * while Korea has none), one line per linked event; the dates in a column of their own; the key
 * art, if any, in the row's last column.
 */
function ChapterRow({
  id,
  chapter,
  landed,
}: {
  id: string;
  chapter: StoryChapter;
  landed: boolean;
}) {
  const art = useFace(chapter.pictureUrl);
  const dates = chapterDates(chapter);
  // A prologue reads 「프롤로그」 where a number goes (91.3), on this page only: the shared label
  // stays empty, as the event page writes it after the volume's own 「프롤로그」.
  const label = chapter.chapter === 0 ? '프롤로그' : chapterLabel(chapter);
  const title =
    chapter.chapter === 0 && chapter.chapterTitle === '프롤로그' ? null : chapter.chapterTitle;
  return (
    <li id={id} className="ms-row" tabIndex={-1} data-landed={landed ? '' : undefined}>
      <div className="ms-text">
        {(label || dates.soon) && (
          <p className="ms-name-line">
            {label && <span className="ms-name">{label}</span>}
            {dates.soon && <SoonTag />}
          </p>
        )}
        {title && <p className="ms-title">“{title}”</p>}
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
          <li key={line.text}>
            {line.text}
            {line.unofficial && <UnofficialTag />}
          </li>
        ))}
      </ul>
      <span className="ms-art">
        {art.src && <img src={art.src} alt="" loading="lazy" onError={art.fail} />}
      </span>
    </li>
  );
}
