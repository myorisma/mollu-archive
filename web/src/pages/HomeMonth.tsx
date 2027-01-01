import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { Home, HomeBirthday } from '../api';
import { ExternalIcon } from '../components/icons';
import { useFace } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import { ServerTag, Tag, type TagTone } from '../components/Tag';
import { homeBirthdays, mainStoryLines } from '../forecast';
import { MAIN_STORY_PATH, mainStoryHref, mainStoryOpen } from '../mainStory';
import { KIND_LABEL, KIND_TAG, NEWS, NEWS_PATH, NEWS_TITLE, newsLine } from '../news';
import { portraitHref } from '../studentDetail';
import { dateText } from '../tactic/format';
import { type NoteRow, noteBody, type UpdateNewsItem } from '../updateNote';
import { HomePanel } from './HomeOngoing';

/**
 * 이번 달 생일 (design 62.4, home plan 4): the 미래시 list portraits, each with three lines: the
 * name, the date, the D-day ("오늘" on a strip). A past one keeps its third line empty so the rows
 * line up; nothing fades. Each portrait, its lines too, links to the student (68.4). No birthday
 * draws no panel.
 */
export function HomeBirthdays({ birthdays, now }: { birthdays: HomeBirthday[]; now: Date }) {
  if (birthdays.length === 0) return null;
  return (
    <HomePanel
      id="home-birthdays"
      title="이번 달 생일"
      note={`${birthdays[0].month}월`}
      className="home-birthdays"
    >
      <StudentPortraits>
        {homeBirthdays(birthdays, now).map((birthday) => (
          <StudentPortrait
            key={birthday.id}
            name={birthday.name}
            collectionUrl={birthday.collectionUrl}
            imageUrl={birthday.imageUrl}
            size="list"
            to={portraitHref(birthday)}
            caption={
              <>
                <span className="birthday-date">
                  {birthday.month}월 {birthday.day}일
                </span>
                <span className={birthday.mark === '오늘' ? 'birthday-today' : 'birthday-dday'}>
                  {birthday.past ? '' : birthday.mark}
                </span>
              </>
            }
          />
        ))}
      </StudentPortraits>
    </HomePanel>
  );
}

/** The two servers of 업데이트 소식 (design 71.5): the tag tone, the official board, the titles' language. */
export const UPDATE_SERVERS = [
  {
    key: 'kr',
    label: '한국',
    board: 'https://forum.nexon.com/bluearchive/board_list?board=1076',
    lang: 'ko',
  },
  { key: 'jp', label: '일본', board: 'https://bluearchive.jp/news/newsJump', lang: 'ja' },
] as const;

/** The server tag (design 69, size s). */
function ServerName({ server }: { server: 'kr' | 'jp' }) {
  return (
    <ServerTag region={server} size="s">
      {server === 'kr' ? '한국' : '일본'}
    </ServerTag>
  );
}

/**
 * 업데이트 소식 (design 71.5, home update news plan 3.4): one block per server, 한국 then 일본: the
 * server tag and "공식 공지 게시판" to its official board, then up to three official notices, newest
 * first, each the date and the title as it is (two lines at most, then "…", the whole title in `title`
 * and the link's name), opening in a new tab. A server with none keeps its head and says so.
 * A Korean notice with schedule items under its address also opens into them (71.6), closed at
 * first (user 2026-12-23: "드롭다운 기본으로 모두 닫아놔").
 */
export function HomeUpdates({ news }: { news: Home['updateNews'] }) {
  return (
    <HomePanel id="home-updates" title="업데이트 소식" className="home-updates">
      <div className="home-updates-cols">
        {UPDATE_SERVERS.map((server) => {
          const notices = news[server.key];
          const headId = `home-updates-${server.key}`;
          return (
            <section key={server.key} className="home-updates-server" aria-labelledby={headId}>
              <div className="home-updates-head">
                <h4 id={headId}>
                  <ServerName server={server.key} />
                  <span className="visually-hidden"> 서버</span>
                </h4>
                <a
                  className="home-updates-board"
                  href={server.board}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalIcon />
                  공식 공지 게시판<span className="visually-hidden"> (새 탭)</span>
                </a>
              </div>
              {notices.length === 0 ? (
                <p className="home-updates-empty">아직 올린 공지가 없습니다.</p>
              ) : (
                <ul className="home-updates-lines">
                  {notices.map((notice) =>
                    server.key === 'kr' && notice.entries.length > 0 ? (
                      <li key={notice.sourceUrl} className="home-note-line">
                        <UpdateNote notice={notice} />
                      </li>
                    ) : (
                      <li key={notice.sourceUrl}>
                        <time dateTime={notice.noticeDate}>{dateText(notice.noticeDate)}</time>
                        <a
                          href={notice.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={notice.title}
                        >
                          <span className="home-updates-title" lang={server.lang}>
                            {notice.title}
                          </span>
                          <ExternalIcon />
                          <span className="visually-hidden"> (새 탭)</span>
                        </a>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </HomePanel>
  );
}

/**
 * A Korean notice with items (71.6): the date, the official title as the link to the notice (a new
 * tab, whole in `title` and in the name, as on a plain line), then its own toggle, "{n}개" and a
 * chevron (user 2026-12-23: "드롭다운 있는 메뉴도 폰트를 누르면 아웃링크로 보내"); open, the 점검
 * line and the items grouped under their start (design 79.3). Closed on load.
 */
function UpdateNote({ notice }: { notice: UpdateNewsItem }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const body = noteBody(notice);
  return (
    <div className="home-note">
      <div className="home-note-head">
        <time dateTime={notice.noticeDate}>{dateText(notice.noticeDate)}</time>
        <a
          className="home-note-title"
          href={notice.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={notice.title}
        >
          <span className="home-updates-title">{notice.title}</span>
          <ExternalIcon />
          <span className="visually-hidden"> (새 탭)</span>
        </a>
        <button
          type="button"
          className="link-button home-note-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`항목 ${notice.entries.length}개`}
          onClick={() => setOpen((was) => !was)}
        >
          <span className="home-note-count">{notice.entries.length}개</span>
        </button>
      </div>
      <div id={bodyId} className="home-note-body" hidden={!open}>
        {body.maintenance.map((window) => (
          <p key={`${window.start}~${window.end}`} className="home-note-maint">
            <span className="home-note-maint-k">점검</span>
            {/* Each side one piece: a narrow line breaks only after "~" (direction.md 102). */}
            <b>
              <span className="nowrap">{window.start}</span>
              {window.end && (
                <>
                  {' ~ '}
                  <span className="nowrap">{window.end}</span>
                </>
              )}
            </b>
          </p>
        ))}
        {body.groups.map((group) => (
          <section key={group.key} className="home-note-group">
            <h5>{group.heading}</h5>
            <ul className="home-note-rows">
              {group.rows.map((row) => (
                <UpdateNoteRow key={row.key} row={row} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** The run tag's tone (design 79.3): 신규 good, 복각 archive, 상시 muted. */
const RUN_TONES: Record<string, TagTone> = { 신규: 'good', 복각: 'archive', 상시: 'muted' };

function UpdateNoteRow({ row }: { row: NoteRow }) {
  return (
    <li className={`home-note-row k-${row.tone}`}>
      <span className="home-note-top">
        {/* The kind is plain text; the run is the row's only tag (design 79.3). */}
        <span className="home-note-kind">{row.word}</span>
        {row.run && (
          <Tag tone={RUN_TONES[row.run] ?? 'muted'} look="soft" size="s">
            {row.run}
          </Tag>
        )}
        {row.until && <span className="home-note-until">{row.until}</span>}
      </span>
      {row.name && (
        <span className="home-note-name" title={row.name}>
          {row.name}
        </span>
      )}
      {row.students.length > 0 && (
        <span className="home-note-faces">
          {row.students.map((student) => (
            <NoteFace key={student.id} name={student.name} imageUrl={student.imageUrl} />
          ))}
        </span>
      )}
      {row.sub && <span className="home-note-sub">{row.sub}</span>}
    </li>
  );
}

/** A pickup's face chip: a 24px round face (the --mist circle when missing) and the name. */
function NoteFace({ name, imageUrl }: { name: string; imageUrl: string | null }) {
  const face = useFace(imageUrl);
  return (
    <span className="home-note-face">
      {face.src ? (
        <img src={face.src} alt="" width={24} height={24} onError={face.fail} />
      ) : (
        <span className="home-note-noface" />
      )}
      {name}
    </span>
  );
}

type Chapter = NonNullable<Home['mainStory']['kr']>;

/**
 * A row's picture (design 71.4): the chapter's key art in a 16:9 box, whole (`object-fit:
 * contain`), decoration. With none, or one that fails, a 16:9 plate: "{N}부 {volume's first word}"
 * small over "{N}장" and its half large, so the row keeps its height; a prologue (chapter 0) has
 * "{N}부" over its volume, 「프롤로그」 (main story plan 3). [pictureUrl] is the chapter
 * key art only; the old volume banners are never drawn on the home (they wait for a story page).
 */
export function StoryPicture({ chapter, pictureUrl }: { chapter: Chapter; pictureUrl?: string }) {
  const picture = useFace(pictureUrl);
  if (picture.src !== null)
    return (
      <span className="home-story-pic">
        <img src={picture.src} alt="" onError={picture.fail} />
      </span>
    );
  const half = chapter.half === 'first' ? ' 전반' : chapter.half === 'second' ? ' 후반' : '';
  const prologue = chapter.chapter === 0;
  return (
    <span className="home-story-pic home-story-plate" aria-hidden="true">
      <small>
        {prologue ? `${chapter.part}부` : `${chapter.part}부 ${chapter.volume.split(' ')[0]}`}
      </small>
      <b>{prologue ? `${chapter.volume}${half}` : `${chapter.chapter}장${half}`}</b>
    </span>
  );
}

/** [url] when it is a chapter key art (`stories/main-chapter/`), never an old volume banner. */
function chapterKeyArt(url: string | null | undefined): string | undefined {
  return url?.includes('/stories/main-chapter/') ? url : undefined;
}

/**
 * 메인 스토리 (design 71.4, 91.1, spec 11.1): "전체 보기 ›" to the page, and each row a link to its
 * chapter there, only once the page is open ([linked]; none while it is 준비 중); then one row per server, 한국 first: its picture, the server tag, the name, the chapter title in quotes,
 * the Japanese original and the date. One row with both tags and the Korean picture when both are
 * the same chapter. The picture is the row's `pictureUrl` when it is chapter key art
 * (`stories/main-chapter/`, spec 11.1), else the plate. Neither region draws no panel.
 */

export function HomeMainStory({
  story,
  now,
  linked = mainStoryOpen(),
}: {
  story: Home['mainStory'];
  now: Date;
  linked?: boolean;
}) {
  const lines = mainStoryLines(story, now);
  if (lines.length === 0) return null;
  // A line one server lacks stays reserved, empty, so both date lines sit level (design 79.2); only
  // while the two items sit side by side (home.css hides .home-story-reserved when they stack).
  const reserveTitle = lines.some((line) => line.title);
  const reserveOriginal = lines.some((line) => line.original);
  return (
    <HomePanel
      id="home-story"
      title="메인 스토리"
      note={linked && <Link to={MAIN_STORY_PATH}>전체 보기 ›</Link>}
      className="home-story"
    >
      <ul className="home-story-rows">
        {lines.map((line) => {
          const servers: ('kr' | 'jp')[] =
            line.region === '한국' ? ['kr'] : line.region === '일본' ? ['jp'] : ['kr', 'jp'];
          // The row's own entry; a shared chapter is the Korean one, as mainStoryLines writes it.
          const chapter = (servers[0] === 'kr' ? story.kr : story.jp) as Chapter;
          return (
            <li key={line.region} className="home-story-row">
              <StoryPicture chapter={chapter} pictureUrl={chapterKeyArt(chapter.pictureUrl)} />
              <span className="home-story-text">
                <span className="home-story-tags">
                  {servers.map((server) => (
                    <ServerName key={server} server={server} />
                  ))}
                </span>
                <b title={line.name}>
                  {linked ? (
                    // The whole row presses it (main-story.css), the name is its words; covering the
                    // row, its title carries the whole name, title and original a cut line hides.
                    <Link
                      className="home-story-link"
                      to={mainStoryHref(chapter)}
                      title={[
                        line.title ? `${line.name} "${line.title}"` : line.name,
                        line.original,
                      ]
                        .filter(Boolean)
                        .join('\n')}
                    >
                      {line.name}
                    </Link>
                  ) : (
                    line.name
                  )}
                </b>
                {line.title ? (
                  <span className="home-story-title" title={line.title}>
                    “{line.title}”
                  </span>
                ) : (
                  reserveTitle && (
                    <span className="home-story-title home-story-reserved" aria-hidden="true">
                      {'\u00a0'}
                    </span>
                  )
                )}
                {line.original ? (
                  <span className="home-story-original" lang="ja" title={line.original}>
                    {line.original}
                  </span>
                ) : (
                  reserveOriginal && (
                    <span className="home-story-original home-story-reserved" aria-hidden="true">
                      {'\u00a0'}
                    </span>
                  )
                )}
                <small>
                  <span>{line.date}</span> · <span>{line.ago}</span>
                </small>
              </span>
            </li>
          );
        })}
      </ul>
    </HomePanel>
  );
}

type OfficialOwner = { owner: string; x?: string; youtube?: string; site: [string, string] };

/**
 * 공식 링크 (design 62.9, 74): the user's fixed list of official addresses by country, one entry
 * per owner: its X, its YouTube channel, then its site. When an address changes, only this list
 * changes.
 */
export const OFFICIAL_LINKS: { country: string; owners: OfficialOwner[] }[] = [
  {
    country: '한국',
    owners: [
      {
        owner: '블루 아카이브',
        x: 'https://x.com/KR_BlueArchive',
        youtube: 'https://www.youtube.com/channel/UCj0iColXMAjPA92rH-AXVGQ',
        site: ['넥슨 커뮤니티', 'https://forum.nexon.com/bluearchive/'],
      },
      {
        owner: '카페 메모리얼',
        x: 'https://x.com/CAFE_MEMORIAL',
        site: ['홈페이지', 'https://www.bluearchivecafe.com/'],
      },
    ],
  },
  {
    country: '일본',
    owners: [
      {
        owner: '블루 아카이브',
        x: 'https://x.com/Blue_ArchiveJP',
        youtube: 'https://www.youtube.com/@BlueArchive_JP',
        site: ['공식 사이트', 'https://bluearchive.jp/'],
      },
    ],
  },
];

type Marks = Home['officialMarks'];

/** A mark as the owner's file at [url], or the external-link icon (74.2 fallback). */
function MarkImage({ url }: { url: string | null | undefined }) {
  const mark = useFace(url);
  return mark.src !== null ? (
    <img src={mark.src} alt="" aria-hidden="true" onError={mark.fail} />
  ) : (
    <ExternalIcon />
  );
}

/**
 * A mark link (74.2, 74.4): the mark, then its word, named "{owner} {word} (새 탭)". The X has a
 * black file for the light theme and a white one for the dark; each side falls back to the
 * external-link icon on its own; with neither file, one icon.
 */
function MarkLink({
  href,
  owner,
  word,
  kind,
  urls,
}: {
  href: string;
  owner: string;
  word: string;
  kind: 'x' | 'youtube';
  urls: (string | null | undefined)[];
}) {
  return (
    <a
      className={`home-links-mark is-${kind}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${owner} ${word} (새 탭)`}
    >
      {urls.every((url) => url == null) ? (
        <ExternalIcon />
      ) : urls.length === 1 ? (
        <MarkImage url={urls[0]} />
      ) : (
        <>
          <span className="is-light">
            <MarkImage url={urls[0]} />
          </span>
          <span className="is-dark">
            <MarkImage url={urls[1]} />
          </span>
        </>
      )}
      {word}
    </a>
  );
}

/**
 * The 공식 링크 panel (design 74.4, 74.5): a `dl` by country, one soft block each, the country's
 * tag heading its owners, each owner's name then its links: X and YouTube with their words beside
 * the marks, then its site. The mark addresses come from `GET /home`; while they are null (or the
 * home failed) each mark is the external-link icon.
 */
export function HomeLinks({ marks }: { marks?: Marks }) {
  return (
    <HomePanel id="home-links" title="공식 링크" className="home-links">
      <dl>
        {OFFICIAL_LINKS.map((group) => (
          <div key={group.country}>
            <dt>
              <Tag tone={group.country === '한국' ? 'info' : 'warn'} look="soft" size="s">
                {group.country}
              </Tag>
            </dt>
            <dd>
              {group.owners.map((owner) => (
                <div key={owner.site[1]} className="home-links-owner">
                  <span className="home-links-name">{owner.owner}</span>
                  <span className="home-links-row">
                    {owner.x && (
                      <MarkLink
                        href={owner.x}
                        owner={owner.owner}
                        word="X"
                        kind="x"
                        urls={[marks?.xBlackUrl, marks?.xWhiteUrl]}
                      />
                    )}
                    {owner.youtube && (
                      <MarkLink
                        href={owner.youtube}
                        owner={owner.owner}
                        word="유튜브"
                        kind="youtube"
                        urls={[marks?.youtubeUrl]}
                      />
                    )}
                    <a
                      href={owner.site[1]}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${owner.owner} ${owner.site[0]} (새 탭)`}
                    >
                      <ExternalIcon />
                      {owner.site[0]}
                    </a>
                  </span>
                </div>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </HomePanel>
  );
}

/**
 * 몰루 아카이브 소식 (design 50.5, 62.7): the latest three entries, one line each: the date, the
 * kind tag, then a link to the entry on `/news` (a notice's title, a patch note's group counts);
 * "전체 보기 ›" at the top right. No entry draws no panel.
 */
export function HomeNews() {
  if (NEWS.length === 0) return null;
  return (
    <HomePanel
      id="home-news"
      title={NEWS_TITLE}
      note={<Link to={NEWS_PATH}>전체 보기 ›</Link>}
      className="home-news"
    >
      <ul className="home-news-lines">
        {NEWS.slice(0, 3).map((entry) => {
          const line = newsLine(entry);
          return (
            <li key={entry.id}>
              <time dateTime={entry.date}>{dateText(entry.date)}</time>
              <Tag look="soft" size="s" {...KIND_TAG[entry.kind]}>
                {KIND_LABEL[entry.kind]}
              </Tag>
              <Link to={`${NEWS_PATH}#${entry.id}`} title={line}>
                {line}
              </Link>
            </li>
          );
        })}
      </ul>
    </HomePanel>
  );
}
