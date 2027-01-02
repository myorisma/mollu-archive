import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router';
import { fetchMainStory, type MainStory } from '../api';
import { useFace } from '../components/StudentFace';
import { SoonTag, Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { eventPath, eventTitle } from '../events';
import {
  chapterAnchor,
  chapterDates,
  halfLine,
  partAnchor,
  type StoryChapter,
  shownPart,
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
 * `/stories/main`, 메인 스토리 (spec 7, direction.md 91 to 91.4; beta): every entered chapter in
 * story order, one 부 at a time under the 「1부」 「2부」 tabs, whose choice is the address's `?part=`.
 * The chapter or half the address's hash names opens its 부 and gets the landing mark once the rows
 * are in, set and scrolled to here since `:target` does not follow a move inside the app.
 */
export function MainStoryPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();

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
  const partOf = useMemo(() => new Map(story ? anchorsOf(story) : []), [story]);
  const landed = targetOf(new Set(partOf.keys()), location.hash);
  const param = new URLSearchParams(location.search).get('part');
  const shown =
    story && shownPart(story, landed ? (partOf.get(landed) ?? null) : null, param, new Date());

  // The tab shown goes into the address (history replace, 91.4), so a shared link opens the same 부.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the address is read, not a trigger
  useEffect(() => {
    if (shown !== null && param !== String(shown))
      navigate({ search: `?part=${shown}`, hash: location.hash }, { replace: true });
  }, [shown, param]);

  // Back from an event page puts the page where it was, once the rows are in.
  useScrollPlace(story !== null);
  // The 부 shown before this move: Back or a typed hash to the other 부 still goes to its chapter.
  const lastShown = useRef<number | null>(null);

  // Each jump (a new location key) scrolls to its item, the same one twice included, and takes the
  // focus there, so Tab and a screen reader go on from it; the focus scrolls nothing again (91.2).
  // Pressing the menu item further down (a new entry with no hash) goes back to the top and the h1,
  // as /news does. Back and Forward to a place already scrolled keep it, except to a chapter of the
  // other 부, which goes to that chapter, not to where the reader was. A tab press or the `?part=`
  // written above (a replace) moves nothing, so the focus stays on the tab.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the trigger, the type is read for it
  useEffect(() => {
    const otherPart = lastShown.current !== null && lastShown.current !== shown;
    if (navigationType === 'REPLACE') return;
    if (navigationType === 'POP' && window.scrollY > 0 && !otherPart) return;
    if (landed) {
      const target = document.getElementById(landed);
      target?.scrollIntoView({ block: 'start' });
      target?.focus({ preventScroll: true });
    } else if (!location.hash && navigationType !== 'POP') {
      window.scrollTo(0, 0);
      heading.current?.focus();
    }
  }, [landed, location.key]);

  useEffect(() => {
    if (shown !== null) lastShown.current = shown;
  });

  // The mark's ease starts again on each jump: the marked item is drawn anew under this key. A
  // replace is no jump, and drawing the item anew would drop the focus it was just given.
  const jump = useRef(location.key);
  if (navigationType !== 'REPLACE') jump.current = location.key;
  const keyOf = (id: string) => (id === landed ? `${id} ${jump.current}` : id);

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
            <div className="ms-tabs">
              <TogglePlate
                radio="ms-part"
                role="radiogroup"
                aria-label="부"
                parts={story.parts.map((part) => ({
                  value: String(part.part),
                  label: `${part.part}부`,
                }))}
                isOn={(value) => value === String(shown)}
                // A press drops the hash and its mark, so the address never names a chapter of
                // another 부 (91.4).
                onPress={(value) => navigate({ search: `?part=${value}` }, { replace: true })}
              />
            </div>
            {story.parts
              .filter((part) => part.part === shown)
              .map((part) => (
                <section key={part.part} aria-labelledby={partAnchor(part.part)}>
                  <h2 id={partAnchor(part.part)} className="visually-hidden">
                    {part.part}부
                  </h2>
                  {part.volumes.map((volume) => (
                    <section key={volume.volume} className="ms-volume">
                      <VolumeHead volume={volume} />
                      <ol className="ms-rows">
                        {blocksOf(volume.chapters).map((rows) => {
                          const anchor = (half: StoryChapter['half']) =>
                            chapterAnchor({
                              part: part.part,
                              volume: volume.volume,
                              chapter: rows[0].chapter,
                              half,
                            });
                          return (
                            <ChapterBlock
                              key={keyOf(anchor(null))}
                              id={anchor(null)}
                              rows={rows}
                              landed={landed}
                              anchor={anchor}
                              keyOf={keyOf}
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

/** A 장's rows, in order: one, or one per half (91.4). */
function blocksOf(chapters: StoryChapter[]): StoryChapter[][] {
  const blocks: StoryChapter[][] = [];
  for (const chapter of chapters) {
    const last = blocks.at(-1);
    if (last && last[0].chapter === chapter.chapter) last.push(chapter);
    else blocks.push([chapter]);
  }
  return blocks;
}

/** Each landing anchor to its 부: a 장's block, and each half of a split 장 (91.4). */
function anchorsOf(story: MainStory): [string, number][] {
  return story.parts.flatMap((part) =>
    part.volumes.flatMap((volume) =>
      blocksOf(volume.chapters).flatMap((rows): [string, number][] => {
        const name = { part: part.part, volume: volume.volume, chapter: rows[0].chapter };
        return [
          [chapterAnchor(name), part.part],
          ...rows
            .filter((row) => row.half)
            .map((row): [string, number] => [
              chapterAnchor({ ...name, half: row.half }),
              part.part,
            ]),
        ];
      }),
    ),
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
      {span && <p className="ms-span">{span.text}</p>}
    </div>
  );
}

/**
 * One 장 (91.4): its head line (「1장」, 「예정」 for a chapter only in Japan, the title in quotes),
 * the Japanese original and the event links, then one row per half, each with its picture, its
 * 「전반 1~10화」 and its dates. A 장 without halves is that one row, its head inside. A prologue reads
 * 「프롤로그」 where a number goes, with no title that repeats it (91.3).
 */
function ChapterBlock({
  id,
  rows,
  landed,
  anchor,
  keyOf,
}: {
  id: string;
  rows: StoryChapter[];
  landed: string | null;
  anchor: (half: StoryChapter['half']) => string;
  keyOf: (id: string) => string;
}) {
  const first = rows[0];
  const label = first.chapter === 0 ? '프롤로그' : `${first.chapter}장`;
  const found = rows.map((row) => row.chapterTitle).find(Boolean);
  const title = first.chapter === 0 && found === '프롤로그' ? null : found;
  // The original only while Korea has none of the 장 (91.1).
  const original = rows.some((row) => row.kr)
    ? null
    : rows.map((row) => row.chapterTitleOriginal).find(Boolean);
  const soon = rows.every((row) => chapterDates(row).soon);
  const head = (
    <>
      <p className="ms-head">
        <span className="ms-name">{label}</span>
        {soon && (
          <>
            {' '}
            <SoonTag />
          </>
        )}
        {title && (
          <>
            {' '}
            <span className="ms-title">“{title}”</span>
          </>
        )}
      </p>
      {original && (
        <p className="ms-original" lang="ja">
          {original}
        </p>
      )}
      {first.events.length > 0 && (
        <ul className="ms-events">
          {first.events.map((event) => {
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
    </>
  );
  const whole = rows.length === 1 && !first.half;
  return (
    <li id={id} className="ms-chapter" tabIndex={-1} data-landed={id === landed ? '' : undefined}>
      {whole ? (
        <ChapterRow row={first}>{head}</ChapterRow>
      ) : (
        <>
          <div className="ms-text">{head}</div>
          {rows.map((row) => {
            const half = row.half ? anchor(row.half) : undefined;
            const line = halfLine(row);
            return (
              <ChapterRow
                key={half ? keyOf(half) : 'whole'}
                row={row}
                id={half}
                landed={half === landed}
              >
                {line && <p className="ms-half-line">{line}</p>}
              </ChapterRow>
            );
          })}
        </>
      )}
    </li>
  );
}

/**
 * A row (91.4): the picture, if any (no box without one), the words, then the two date columns,
 * 「한국 …」 and 「일본 …」.
 */
function ChapterRow({
  row,
  id,
  landed = false,
  children,
}: {
  row: StoryChapter;
  id?: string;
  landed?: boolean;
  children: ReactNode;
}) {
  const art = useFace(row.pictureUrl);
  const dates = chapterDates(row);
  return (
    <div
      id={id}
      className={row.pictureUrl ? 'ms-row has-art' : 'ms-row'}
      tabIndex={id ? -1 : undefined}
      data-landed={landed ? '' : undefined}
    >
      {/* A picture that fails keeps its room as the plate, so nothing under it moves (91.3). */}
      {row.pictureUrl && (
        <span className={art.src ? 'ms-art' : 'ms-art is-plate'}>
          {art.src && <img src={art.src} alt="" loading="lazy" onError={art.fail} />}
        </span>
      )}
      <div className="ms-text">{children}</div>
      <ul className="ms-dates">
        {dates.korea && <li className="is-kr">{dates.korea}</li>}
        {dates.japan && <li className="is-jp">{dates.japan}</li>}
      </ul>
    </div>
  );
}
