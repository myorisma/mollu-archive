import { Link } from 'react-router';
import type { Home, HomeBirthday, HomeUpdateNote } from '../api';
import { useFace } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import { homeBirthdays, mainStoryLines, updateNote } from '../forecast';
import { KIND_LABEL, NEWS, NEWS_PATH, NEWS_TITLE, newsDay, newsLine } from '../news';
import { HomePanel } from './HomeOngoing';

/**
 * 이번 달 생일 (design 62.4, home plan 4): the 미래시 list portraits, each with three lines: the
 * name, the date, the D-day ("오늘" on a strip). A past one keeps its third line empty so the rows
 * line up; nothing fades. Not a link until the 학생부 detail exists. No birthday draws no panel.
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

/**
 * 게임 업데이트 노트 (direction.md 50.5, 62.7, home plan 5.1): one entry per official notice, newest
 * first as the server sends them: its date, the maintenance window first, the lines built from the
 * facts entered, then the notice's link. From 60rem it takes the rest of the right stack and
 * scrolls inside, ending in a fade. No notice draws no panel.
 */
export function HomeNotes({ notes, now }: { notes: HomeUpdateNote[]; now: Date }) {
  if (notes.length === 0) return null;
  return (
    <HomePanel id="home-notes" title="게임 업데이트 노트" className="home-notes-panel">
      {/* A named region the keyboard can reach, so it scrolls by keys too (62.10). */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region takes focus to scroll by keys */}
      <section className="home-notes-scroll" tabIndex={0} aria-label="게임 업데이트 노트 목록">
        <ul className="home-notes">
          {notes.map((note) => {
            const view = updateNote(note, now);
            return (
              <li key={note.sourceUrl} className="home-note">
                <p className="home-note-date">{view.date}</p>
                {view.maintenance.map((line) => (
                  <p key={line} className="home-note-maintenance">
                    {line}
                  </p>
                ))}
                {view.lines.length > 0 && (
                  <ul className="home-note-lines">
                    {view.lines.map((line, index) => (
                      // Two entries may read the same; their place keeps them apart.
                      // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                )}
                <a
                  className="home-note-link"
                  href={note.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  공식 공지 ↗<span className="visually-hidden"> (새 탭)</span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    </HomePanel>
  );
}

/** The volume banner (design 62.8), decoration; nothing when it fails. */
function VolumeBanner({ src }: { src: string }) {
  const picture = useFace(src);
  if (picture.src === null) return null;
  return <img className="home-story-art" src={picture.src} alt="" onError={picture.fail} />;
}

/**
 * 메인 스토리 (design 62.8, spec 11.1): the Korean latest's volume banner (else the Japanese
 * latest's), then one line per region, 한국 first, one "한국 · 일본" line when both are the same
 * chapter: the name, the chapter title in quotes, the Japanese original, the date. Then the link to
 * the 메인 스토리 page. Neither region draws no panel.
 */
export function HomeMainStory({ story, now }: { story: Home['mainStory']; now: Date }) {
  const lines = mainStoryLines(story, now);
  if (lines.length === 0) return null;
  // The Japanese latest's picture only when Korea has no entry (62.8).
  const picture = story.kr ? story.kr.pictureUrl : story.jp?.pictureUrl;
  return (
    <HomePanel id="home-story" title="메인 스토리" className="home-story">
      {picture && <VolumeBanner src={picture} />}
      <ul className="home-story-lines">
        {lines.map((line) => (
          <li key={line.region}>
            <span className="home-story-region">{line.region}</span>
            <span className="home-story-text">
              <b title={line.name}>{line.name}</b>
              {line.title && (
                <span className="home-story-title" title={line.title}>
                  “{line.title}”
                </span>
              )}
              {line.original && (
                <span className="home-story-original" lang="ja" title={line.original}>
                  {line.original}
                </span>
              )}
              <small>
                <span>{line.date}</span> <span>{line.ago}</span>
              </small>
            </span>
          </li>
        ))}
      </ul>
      <Link className="home-story-link" to="/stories/main">
        메인 스토리 ›
      </Link>
    </HomePanel>
  );
}

/**
 * 공식 링크 (design 62.9): the user's fixed list of official addresses by country, text links only
 * (no logos), each opening a new tab. When an address changes, only this list changes.
 */
export const OFFICIAL_LINKS: { country: string; links: { name: string; href: string }[] }[] = [
  {
    country: '한국',
    links: [
      { name: 'X 블루 아카이브', href: 'https://x.com/KR_BlueArchive' },
      { name: 'X 카페 메모리얼', href: 'https://x.com/CAFE_MEMORIAL' },
      {
        name: 'YouTube 블루 아카이브',
        href: 'https://www.youtube.com/channel/UCj0iColXMAjPA92rH-AXVGQ',
      },
      { name: '넥슨 커뮤니티', href: 'https://forum.nexon.com/bluearchive/' },
      { name: '카페 메모리얼', href: 'https://www.bluearchivecafe.com/' },
    ],
  },
  {
    country: '일본',
    links: [
      { name: 'X 블루 아카이브', href: 'https://x.com/Blue_ArchiveJP' },
      { name: 'YouTube 블루 아카이브', href: 'https://www.youtube.com/@BlueArchive_JP' },
      { name: '공식 사이트', href: 'https://bluearchive.jp/' },
    ],
  },
];

/** The 공식 링크 panel (design 62.9): a `dl` by country, one line per link. */
export function HomeLinks() {
  return (
    <HomePanel id="home-links" title="공식 링크" className="home-links">
      <dl>
        {OFFICIAL_LINKS.map((group) => (
          <div key={group.country}>
            <dt>{group.country}</dt>
            <dd>
              {group.links.map((link) => (
                <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
                  {link.name}
                  <span className="home-link-mark" aria-hidden="true">
                    ↗
                  </span>
                  <span className="visually-hidden"> (새 탭)</span>
                </a>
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
              <time dateTime={entry.date}>{newsDay(entry.date)}</time>
              <span className="news-kind">{KIND_LABEL[entry.kind]}</span>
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
