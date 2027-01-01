import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Home } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';
import { HomeMainStory, StoryPicture } from './HomeMonth';

function stubFetch(changes: Partial<Home>) {
  const home: Home = {
    birthdays: [],
    updateNews: { kr: [], jp: [] },
    mainStory: { kr: null, jp: null },
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns: [],
    openOffers: [],
    openOffersTotal: 0,
    ...changes,
  };
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items: [] })),
    '/api/v1/home': () => Response.json(home),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const answer = answers[String(input)];
      if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
      return answer();
    }),
  );
}

/** An accessible name without its spaces: jsdom drops the space a hidden span starts with. */
const squeeze = (name: string) => name.replace(/\s/g, '');

const birthday = (id: number, day: number, name: string) => ({
  id,
  name,
  month: 12,
  day,
  collectionUrl: null,
  imageUrl: null,
});

type NewsItem = Home['updateNews']['kr'][number];
type Entry = NewsItem['entries'][number];

const NO_NAMES: NewsItem['names'] = { students: [], bosses: [], events: [], multiFloorRaids: [] };

function plain(title: string, noticeDate: string, path: string): NewsItem {
  return {
    title,
    noticeDate,
    sourceUrl: `https://example.com/${path}`,
    entries: [],
    names: NO_NAMES,
    faces: [],
  };
}

const NOTE_TITLE = '12/22(화) 가짜 업데이트 상세 안내';
// 12월 22일 11:00 ~ 15:00 in Korea, then the items; typed out of the kind order on purpose.
const AFTER = { startsAt: '2026-12-22T15:00+09:00', afterMaintenance: true } as const;
const UNTIL = '2027-01-05T10:59+09:00';
const NOTE_ENTRIES: Entry[] = [
  { kind: 'maintenance', startsAt: '2026-12-22T11:00+09:00', endsAt: '2026-12-22T15:00+09:00' },
  { kind: 'pickup', ...AFTER, endsAt: UNTIL, studentIds: [1], runType: 'first' },
  { kind: 'pickup', ...AFTER, endsAt: UNTIL, studentIds: [2, 3], runType: 'rerun' },
  {
    kind: 'main_story',
    ...AFTER,
    part: 2,
    volume: 'Vol.2 가짜 편',
    chapter: 1,
    half: 'second',
    chapterTitle: '가짜 부제',
  },
  { kind: 'event', ...AFTER, endsAt: UNTIL, eventId: 801, runType: 'rerun' },
  {
    kind: 'time_attack',
    ...AFTER,
    endsAt: '2026-12-29T03:59+09:00',
    dungeonType: 'shooting',
    terrain: 'outdoor',
    armorTypes: ['special'],
  },
  {
    kind: 'grand_assault',
    startsAt: '2026-12-29T11:00+09:00',
    endsAt: UNTIL,
    bossKey: 'fake',
    terrain: 'street',
    armorTypes: ['light', 'elastic'],
  },
  { kind: 'event', startsAt: '2026-12-29T11:00+09:00', eventId: 802, runType: 'permanent' },
];

const NOTE_NEWS: NewsItem[] = [
  {
    ...plain(NOTE_TITLE, '2026-12-21', 'kr/3'),
    entries: NOTE_ENTRIES,
    names: {
      students: [
        { id: 1, name: '가짜학생가' },
        { id: 2, name: '가짜학생나' },
        { id: 3, name: '가짜학생다' },
      ],
      bosses: [{ key: 'fake', name: '가짜보스' }],
      events: [
        { id: 801, name: '가짜 여름 이벤트' },
        { id: 802, name: '가짜 상시 이벤트' },
      ],
      multiFloorRaids: [],
    },
    faces: [
      { id: 1, imageUrl: '/images/students/icon/1.webp' },
      { id: 2, imageUrl: null },
      { id: 3, imageUrl: null },
    ],
  },
  {
    ...plain('가짜 업데이트 공지', '2026-12-07', 'kr/2'),
    entries: [{ kind: 'other', startsAt: '2026-12-08T15:00+09:00', label: '가짜 항목' }],
  },
  plain('가짜 밸런스 패치 안내', '2026-12-05', 'kr/1'),
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 12월 16일 12:00 in Korea.
  vi.setSystemTime(new Date('2026-12-16T03:00:00Z'));
  openAt('/');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the home 이번 달 생일 and 업데이트 소식 (direction.md 62.4, 71.5)', () => {
  it('lists the birthdays in calendar order, each with its name, date and D-day, past ones in place', async () => {
    stubFetch({
      birthdays: [birthday(1, 3, '가나'), birthday(2, 19, '다라'), birthday(3, 16, '마바')],
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '이번 달 생일' });
    const items = within(block).getAllByRole('listitem');
    expect(items.map((each) => each.textContent)).toEqual([
      '가나12월 3일',
      '마바12월 16일오늘',
      '다라12월 19일D-3',
    ]);
    // Nothing fades (62.4): a past one keeps its empty third line.
    expect(block.querySelectorAll('.is-past')).toHaveLength(0);
    expect(items[0].querySelector('.birthday-dday')?.textContent).toBe('');
    expect(within(items[1]).getByText('오늘').className).toBe('birthday-today');
    // Each portrait, its date and D-day too, is one link to the student (68.4).
    expect(items.map((each) => each.querySelector('a')?.getAttribute('href'))).toEqual([
      '/students/1',
      '/students/3',
      '/students/2',
    ]);
    expect(within(block).getByRole('link', { name: /^다라/ }).textContent).toBe('다라12월 19일D-3');
  });

  it("shows each server's notices with the official title whole in its name, and the board link", async () => {
    const long = '(완료) 12/14(월) 임시점검 예정 안내 (12:30~14:30) (추가) 아주 긴 공식 공지 제목';
    stubFetch({
      updateNews: {
        kr: [
          plain('12/22(화) 업데이트 상세 안내', '2026-12-21', 'kr/2'),
          plain(long, '2026-12-14', 'kr/1'),
        ],
        jp: [plain('テストのお知らせ', '2026-12-08', 'jp/1')],
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    const korea = within(block).getByRole('region', { name: /^한국\s?서버$/ });
    const japan = within(block).getByRole('region', { name: /^일본\s?서버$/ });
    // 한국 then 일본.
    expect(korea.compareDocumentPosition(japan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(korea).getByRole('heading', { level: 4 }).textContent).toBe('한국 서버');

    const board = within(korea).getByRole('link', { name: /^공식 공지 게시판\s?\(새 탭\)$/ });
    expect(board.getAttribute('href')).toBe(
      'https://forum.nexon.com/bluearchive/board_list?board=1076',
    );
    expect(board.getAttribute('target')).toBe('_blank');
    // Both servers: "공식 공지 게시판" with the outside-link icon (user 2026-12-23).
    expect(board.querySelector('svg.external-icon')).not.toBeNull();
    expect(
      within(japan)
        .getByRole('link', { name: /^공식 공지 게시판\s?\(새 탭\)$/ })
        .getAttribute('href'),
    ).toBe('https://bluearchive.jp/news/newsJump');

    const lines = within(korea).getAllByRole('listitem');
    expect(lines.map((line) => line.querySelector('time')?.textContent)).toEqual([
      '2026.12.21',
      '2026.12.14',
    ]);
    // The whole official title in the link's name and its title, however it is cut on screen.
    const cutLink = within(lines[1]).getByRole('link', {
      name: (name) => squeeze(name) === squeeze(`${long} (새 탭)`),
    });
    expect(cutLink.getAttribute('title')).toBe(long);
    expect(cutLink.getAttribute('href')).toBe('https://example.com/kr/1');
    expect(cutLink.getAttribute('target')).toBe('_blank');
    expect(cutLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(cutLink.querySelector('svg.external-icon')).not.toBeNull();
    const jpLink = within(japan).getByRole('link', {
      name: (name) => squeeze(name) === 'テストのお知らせ(새탭)',
    });
    // Only the title is Japanese; the hidden " (새 탭)" stays in the page's Korean.
    expect(jpLink.getAttribute('lang')).toBeNull();
    expect(jpLink.querySelector('.home-updates-title')?.getAttribute('lang')).toBe('ja');
    expect(
      jpLink.querySelector('.visually-hidden')?.closest('[lang]')?.getAttribute('lang'),
    ).not.toBe('ja');
    expect(within(block).queryByText('아직 올린 공지가 없습니다.')).toBeNull();
  });

  it("keeps an empty server's head and board link, with one empty line", async () => {
    stubFetch({
      updateNews: {
        kr: [],
        jp: [plain('テスト', '2026-12-08', 'jp/1')],
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    const korea = within(block).getByRole('region', { name: /^한국\s?서버$/ });
    expect(within(korea).getByText('아직 올린 공지가 없습니다.')).toBeTruthy();
    expect(
      within(korea).getByRole('link', { name: /^공식 공지 게시판\s?\(새 탭\)$/ }),
    ).toBeTruthy();
    expect(within(korea).queryByRole('list')).toBeNull();
    const japan = within(block).getByRole('region', { name: /^일본\s?서버$/ });
    expect(within(japan).queryByText('아직 올린 공지가 없습니다.')).toBeNull();
  });

  it('draws 업데이트 소식 with both empty lines when neither server has a notice', async () => {
    stubFetch({});
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    expect(within(block).getAllByText('아직 올린 공지가 없습니다.')).toHaveLength(2);
    // 게임 업데이트 노트 is gone (design 71.1).
    expect(screen.queryByRole('heading', { name: '게임 업데이트 노트' })).toBeNull();
  });

  it('keeps every notice closed, links its title out, and opens it into its 점검 line and start groups by its own button', async () => {
    stubFetch({ updateNews: { kr: NOTE_NEWS, jp: [plain('テスト', '2026-12-08', 'jp/1')] } });
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    const korea = within(block).getByRole('region', { name: /^한국\s?서버$/ });
    const notes = [...korea.querySelectorAll<HTMLElement>('.home-note')];
    // Two notices with items; the plain one stays a title link.
    expect(notes).toHaveLength(2);
    // Every notice starts closed (user 2026-12-23: "드롭다운 기본으로 모두 닫아놔").
    const toggles = notes.map((note) => within(note).getByRole('button'));
    expect(toggles.map((toggle) => toggle.getAttribute('aria-expanded'))).toEqual([
      'false',
      'false',
    ]);
    const body = (note: Element) => note.querySelector('.home-note-body') as HTMLElement;
    expect(notes.map((note) => body(note).hidden)).toEqual([true, true]);
    expect(toggles[0].getAttribute('aria-controls')).toBe(body(notes[0]).id);
    expect(notes[0].querySelector('time')?.textContent).toBe('2026.12.21');
    // The title is the outside link, whole in its title and name (user 2026-12-23: "드롭다운
    // 있는 메뉴도 폰트를 누르면 아웃링크로 보내"); the toggle is the count and the chevron.
    const title = within(notes[0]).getByRole('link', {
      name: (name) => squeeze(name) === squeeze(`${NOTE_TITLE} (새 탭)`),
    });
    expect(title.getAttribute('href')).toBe(NOTE_NEWS[0].sourceUrl);
    expect(title.getAttribute('target')).toBe('_blank');
    expect(title.getAttribute('rel')).toBe('noopener noreferrer');
    expect(title.getAttribute('title')).toBe(NOTE_TITLE);
    expect(title.querySelector('svg.external-icon')).not.toBeNull();
    expect(toggles.map((toggle) => toggle.getAttribute('aria-label'))).toEqual([
      '항목 8개',
      '항목 1개',
    ]);
    expect(toggles[0].textContent).toBe('8개');

    fireEvent.click(toggles[0]);
    expect(toggles[0].getAttribute('aria-expanded')).toBe('true');
    expect(body(notes[0]).hidden).toBe(false);
    expect(body(notes[1]).hidden).toBe(true);

    expect(notes[0].querySelector('.home-note-maint')?.textContent).toBe(
      '점검2026.12.22 11:00 ~ 15:00',
    );
    const groups = [...notes[0].querySelectorAll('.home-note-group')];
    expect(groups.map((group) => group.querySelector('h5')?.textContent)).toEqual([
      '2026.12.22 점검 후부터',
      '2026.12.29 11:00부터',
    ]);
    const rows = (group: Element) =>
      [...group.querySelectorAll('.home-note-row')].map((row) =>
        [
          ...row.querySelectorAll(
            '.home-note-kind, .home-note-top .plate-tag, .home-note-until, .home-note-name, .home-note-face, .home-note-sub',
          ),
        ]
          .map((part) => part.textContent)
          .join('|'),
      );
    // The 미래시 kind order, not the order the admin typed them.
    expect(rows(groups[0])).toEqual([
      '이벤트|복각|~ 2027.01.05|가짜 여름 이벤트',
      '메인 스토리|2부 Vol.2 가짜 편 1장 후반|「가짜 부제」',
      '종합전술시험|~ 12.29|사격 시험|야외 · 특수',
      '픽업|신규|~ 2027.01.05|가짜학생가',
      '픽업|복각|~ 2027.01.05|가짜학생나|가짜학생다',
    ]);
    expect(rows(groups[1])).toEqual([
      '이벤트|상시|가짜 상시 이벤트',
      '대결전|~ 2027.01.05|가짜보스|시가지 · 경장 · 탄력',
    ]);
    // The kind is plain text (71.6); the only tag in a row is the run, soft s, no glyph: 신규 good,
    // 복각 archive, 상시 muted (direction.md 79.3).
    const tones = (group: Element) =>
      [...group.querySelectorAll('.home-note-top')].map((top) =>
        [...top.querySelectorAll('.plate-tag')].map((tag) => tag.className),
      );
    const tag = (tone: string) => `plate-tag is-${tone} is-soft is-s is-plain`;
    expect(tones(groups[0])).toEqual([[tag('archive')], [], [], [tag('good')], [tag('archive')]]);
    expect(tones(groups[1])).toEqual([[tag('muted')], []]);
    // A face chip: the picture is decoration, the name follows.
    const face = notes[0].querySelector('.home-note-face img') as HTMLImageElement;
    expect(face.getAttribute('alt')).toBe('');
    expect(face.getAttribute('src')).toBe('/images/students/icon/1.webp');
    // The body has no foot link now: the title goes to the notice (design 79.3).
    expect(within(notes[0]).getAllByRole('link')).toEqual([title]);

    // The notice without items: the 71.5 line, no count, no chevron.
    const lines = [...korea.querySelectorAll('.home-updates-lines > li')];
    expect(lines[2].querySelector('.home-note, button')).toBeNull();
    expect(
      within(lines[2] as HTMLElement)
        .getByRole('link')
        .getAttribute('href'),
    ).toBe(NOTE_NEWS[2].sourceUrl);
    // Japanese notices stay titles only.
    const japan = within(block).getByRole('region', { name: /^일본\s?서버$/ });
    expect(japan.querySelector('.home-note')).toBeNull();
  });

  it('keeps every notice closed after the last start too, and a second press closes it', async () => {
    // 12월 29일 11:00 in Korea: the last start.
    vi.setSystemTime(new Date('2026-12-29T02:00:00Z'));
    stubFetch({ updateNews: { kr: NOTE_NEWS, jp: [] } });
    render(<App />);
    const block = await screen.findByRole('region', { name: '업데이트 소식' });
    const toggles = within(block).getAllByRole('button', { name: /항목/ });
    expect(toggles.map((toggle) => toggle.getAttribute('aria-expanded'))).toEqual([
      'false',
      'false',
    ]);
    fireEvent.click(toggles[1]);
    expect(toggles[1].getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggles[1]);
    expect(toggles[1].getAttribute('aria-expanded')).toBe('false');
  });

  it('draws no 이번 달 생일 without a birthday', async () => {
    stubFetch({});
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/home', expect.anything()));
    expect(screen.queryByRole('heading', { name: '이번 달 생일' })).toBeNull();
  });
});

describe('the home 메인 스토리 and 공식 링크 (direction.md 71.4, 62.9)', () => {
  it('shows one row per server with its chapter plate, never the old volume banner, and 전체 보기', async () => {
    stubFetch({
      mainStory: {
        kr: {
          part: 2,
          volume: 'Vol.4 시험 편',
          chapter: 3,
          half: 'first',
          chapterTitle: '가짜 제목',
          startsAt: '2026-12-09T02:00:00Z',
          // A volume banner: not drawn on the home (design 71.4).
          pictureUrl: '/images/stories/main-volume/vol-4-abc.webp',
        },
        jp: {
          part: 2,
          volume: 'Ex. 시험 편',
          chapter: 4,
          volumeOriginal: '仮の編',
          startsAt: '2026-11-25T02:00:00Z',
          pictureUrl: null,
        },
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    const rows = within(block).getAllByRole('listitem');
    // The words (the plate is hidden from readers).
    expect(rows.map((each) => each.querySelector('.home-story-text')?.textContent)).toEqual([
      // A line the other server has stays reserved, empty and hidden (design 79.2).
      '한국2부 Vol.4 시험 편 3장 전반“가짜 제목”\u00a02026.12.09 업데이트 · 7일 전',
      '일본2부 Ex. 시험 편 4장\u00a0仮の編 第4章2026.11.25 업데이트 · 21일 전',
    ]);
    expect(rows[0].querySelector('.home-story-original')?.getAttribute('aria-hidden')).toBe('true');
    expect(rows[1].querySelector('.home-story-title')?.getAttribute('aria-hidden')).toBe('true');
    // Marked so the stacked forms can drop them (79.2, only side by side).
    expect(rows.map((each) => each.querySelector('.home-story-reserved')?.className)).toEqual([
      'home-story-original home-story-reserved',
      'home-story-title home-story-reserved',
    ]);
    expect(block.querySelector('img')).toBeNull();
    const plates = rows.map((each) => each.querySelector('.home-story-plate'));
    expect(plates.map((plate) => plate?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(
      plates.map((plate) => [
        plate?.querySelector('small')?.textContent,
        plate?.querySelector('b')?.textContent,
      ]),
    ).toEqual([
      ['2부 Vol.4', '3장 전반'],
      ['2부 Ex.', '4장'],
    ]);
    // The shared tag (direction.md 69): 한국 info, 일본 warn, soft, size s, no glyph.
    expect(
      rows.map((each) => each.querySelector('.home-story-tags .plate-tag')?.className),
    ).toEqual([
      'plate-tag is-info is-soft is-s is-plain',
      'plate-tag is-warn is-soft is-s is-plain',
    ]);
    expect(rows[1].querySelector('.home-story-original')?.getAttribute('lang')).toBe('ja');
    expect(rows[0].querySelector('.home-story-text b')?.getAttribute('title')).toBe(
      '2부 Vol.4 시험 편 3장 전반',
    );
    // /stories/main is open (beta): 「전체 보기」 and the rows link to it.
    expect(within(block).getByRole('link', { name: '전체 보기 ›' }).getAttribute('href')).toBe(
      '/stories/main',
    );
  });

  it('links nothing while the page is 준비 중', () => {
    const kr = { part: 2, volume: 'Vol.4 시험 편', chapter: 3, startsAt: '2026-12-09T02:00:00Z' };
    render(
      <MemoryRouter>
        <HomeMainStory
          story={{ kr, jp: null }}
          now={new Date('2026-12-28T00:00:00Z')}
          linked={false}
        />
      </MemoryRouter>,
    );
    const block = screen.getByRole('region', { name: '메인 스토리' });
    expect(within(block).queryAllByRole('link')).toHaveLength(0);
  });

  it('links 전체 보기 to the page and each row to its chapter once the page is open (91.1)', () => {
    const kr = {
      part: 2,
      volume: 'Vol.4 시험 편',
      chapter: 3,
      half: 'first' as const,
      chapterTitle: '아주 길게 이어지는 가짜 장 제목',
      startsAt: '2026-12-09T02:00:00Z',
    };
    const jp = { part: 2, volume: 'Ex. 시험 편', chapter: 4, startsAt: '2026-11-25T02:00:00Z' };
    render(
      <MemoryRouter>
        <HomeMainStory story={{ kr, jp }} now={new Date('2026-12-28T00:00:00Z')} linked />
      </MemoryRouter>,
    );
    const block = screen.getByRole('region', { name: '메인 스토리' });
    expect(within(block).getByRole('link', { name: '전체 보기 ›' }).getAttribute('href')).toBe(
      '/stories/main',
    );
    expect(
      within(block)
        .getAllByRole('listitem')
        .map((row) => within(row).getByRole('link').getAttribute('href')),
    ).toEqual([
      `/stories/main#${encodeURIComponent('p2-Vol.4-시험-편-c3-first')}`,
      `/stories/main#${encodeURIComponent('p2-Ex.-시험-편-c4')}`,
    ]);
    // The link covers the row, so its own title carries the whole name and title a cut line hides.
    expect(
      within(block)
        .getAllByRole('listitem')
        .map((row) => within(row).getByRole('link').getAttribute('title')),
    ).toEqual([
      '2부 Vol.4 시험 편 3장 전반 "아주 길게 이어지는 가짜 장 제목"',
      '2부 Ex. 시험 편 4장',
    ]);
  });

  it.each([
    [true, true, '2부 Ex. 시험 편 4장 "가짜 제목"\nEx. 試験編 第4章「仮の題」'],
    [true, false, '2부 Ex. 시험 편 4장 "가짜 제목"'],
    [false, true, '2부 Ex. 시험 편 4장\nEx. 試験編 第4章'],
    [false, false, '2부 Ex. 시험 편 4장'],
  ])(
    'titles the row link with its name, title %s and original %s (91.2)',
    (title, original, expected) => {
      const jp = {
        part: 2,
        volume: 'Ex. 시험 편',
        chapter: 4,
        startsAt: '2026-11-25T02:00:00Z',
        ...(title ? { chapterTitle: '가짜 제목' } : {}),
        ...(original
          ? { volumeOriginal: 'Ex. 試験編', ...(title ? { chapterTitleOriginal: '仮の題' } : {}) }
          : {}),
      };
      render(
        <MemoryRouter>
          <HomeMainStory story={{ kr: null, jp }} now={new Date('2026-12-28T00:00:00Z')} linked />
        </MemoryRouter>,
      );
      const block = screen.getByRole('region', { name: '메인 스토리' });
      const [row] = within(block).getAllByRole('listitem');
      expect(within(row).getByRole('link').getAttribute('title')).toBe(expected);
    },
  );

  it("draws each server's chapter key art from GET /home, and the plate for the other", async () => {
    stubFetch({
      mainStory: {
        kr: {
          part: 2,
          volume: 'Vol.4 시험 편',
          chapter: 3,
          startsAt: '2026-12-09T02:00:00Z',
          pictureUrl: '/images/stories/main-chapter/kr-p2-vol4-test-c3-0123456789ab.webp',
        },
        jp: {
          part: 2,
          volume: 'Ex. 시험 편',
          chapter: 4,
          startsAt: '2026-11-25T02:00:00Z',
          pictureUrl: null,
        },
      },
    });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    const rows = within(block).getAllByRole('listitem');
    expect(rows[0].querySelector('.home-story-pic img')?.getAttribute('src')).toBe(
      '/images/stories/main-chapter/kr-p2-vol4-test-c3-0123456789ab.webp',
    );
    expect(rows[0].querySelector('.home-story-plate')).toBeNull();
    expect(rows[1].querySelector('img')).toBeNull();
    expect(rows[1].querySelector('.home-story-plate b')?.textContent).toBe('4장');
  });

  it('draws the key art whole in its box, and the plate once it fails to load', () => {
    const chapter = {
      part: 1,
      volume: 'Vol.2 시험 편',
      chapter: 1,
      half: 'second' as const,
      startsAt: '2026-12-09T02:00:00Z',
    };
    const { container } = render(
      <StoryPicture chapter={chapter} pictureUrl="/images/stories/chapter/fake.webp" />,
    );
    const image = container.querySelector('.home-story-pic img') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('/images/stories/chapter/fake.webp');
    expect(image.getAttribute('alt')).toBe('');
    fireEvent.error(image);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.home-story-plate')?.textContent).toBe('1부 Vol.21장 후반');
  });

  it('writes a prologue on its plate without a chapter number', () => {
    const chapter = { part: 2, volume: '프롤로그', chapter: 0, startsAt: '2026-12-09T02:00:00Z' };
    const { container } = render(<StoryPicture chapter={chapter} />);
    const plate = container.querySelector('.home-story-plate');
    expect([
      plate?.querySelector('small')?.textContent,
      plate?.querySelector('b')?.textContent,
    ]).toEqual(['2부', '프롤로그']);
  });

  it('draws one row with both tags when both servers are on the same chapter', async () => {
    const chapter = {
      part: 2,
      volume: 'Vol.4 시험 편',
      chapter: 3,
      startsAt: '2026-12-09T02:00:00Z',
      pictureUrl: null,
    };
    stubFetch({ mainStory: { kr: chapter, jp: chapter } });
    render(<App />);
    const block = await screen.findByRole('region', { name: '메인 스토리' });
    const rows = within(block).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(
      [...rows[0].querySelectorAll('.home-story-tags .plate-tag')].map((tag) => tag.textContent),
    ).toEqual(['한국', '일본']);
  });

  it('draws no 메인 스토리 without a chapter, and always the eight official links in new tabs', async () => {
    stubFetch({});
    render(<App />);
    const links = await screen.findByRole('region', { name: '공식 링크' });
    expect(screen.queryByRole('region', { name: '메인 스토리' })).toBeNull();
    const all = within(links).getAllByRole('link');
    expect(all).toHaveLength(8);
    expect(all.every((each) => each.getAttribute('target') === '_blank')).toBe(true);
    // direction.md 51.2b: the external-link icon before the words, no trailing ↗.
    expect(all.every((each) => each.firstElementChild?.matches('svg.external-icon'))).toBe(true);
    expect([...links.querySelectorAll('dt')].map((each) => each.textContent)).toEqual([
      '한국',
      '일본',
    ]);
  });
});

describe('the home 공식 링크 by owner, with the official marks (direction.md 74)', () => {
  const MARKS = {
    xBlackUrl: 'https://cdn.example/brand/x-black-000000000000.png',
    xWhiteUrl: 'https://cdn.example/brand/x-white-000000000000.svg',
    youtubeUrl: 'https://cdn.example/brand/youtube-000000000000.png',
  };

  it('heads each country with its soft tag and groups the owners under it (74.4)', async () => {
    stubFetch({});
    render(<App />);
    const links = await screen.findByRole('region', { name: '공식 링크' });
    const groups = [...links.querySelectorAll('dl > div')].map((group) => ({
      tag: group.querySelector('dt > .plate-tag')?.className,
      country: group.querySelector('dt')?.textContent,
      owners: [...group.querySelectorAll('dd > .home-links-owner')].map(
        (owner) => owner.querySelector('.home-links-name')?.textContent,
      ),
    }));
    expect(groups).toEqual([
      {
        tag: 'plate-tag is-info is-soft is-s is-plain',
        country: '한국',
        owners: ['블루 아카이브', '카페 메모리얼'],
      },
      {
        tag: 'plate-tag is-warn is-soft is-s is-plain',
        country: '일본',
        owners: ['블루 아카이브'],
      },
    ]);
  });

  it('names each link by its owner and its visible word, in 74.1 order (74.4)', async () => {
    stubFetch({});
    render(<App />);
    const links = await screen.findByRole('region', { name: '공식 링크' });
    const owners = [...links.querySelectorAll('.home-links-owner')].map((owner) =>
      within(owner as HTMLElement)
        .getAllByRole('link')
        .map((link) => [
          link.getAttribute('aria-label'),
          link.textContent,
          link.getAttribute('href'),
        ]),
    );
    expect(owners).toEqual([
      [
        ['블루 아카이브 X (새 탭)', 'X', 'https://x.com/KR_BlueArchive'],
        [
          '블루 아카이브 유튜브 (새 탭)',
          '유튜브',
          'https://www.youtube.com/channel/UCj0iColXMAjPA92rH-AXVGQ',
        ],
        [
          '블루 아카이브 넥슨 커뮤니티 (새 탭)',
          '넥슨 커뮤니티',
          'https://forum.nexon.com/bluearchive/',
        ],
      ],
      [
        ['카페 메모리얼 X (새 탭)', 'X', 'https://x.com/CAFE_MEMORIAL'],
        ['카페 메모리얼 홈페이지 (새 탭)', '홈페이지', 'https://www.bluearchivecafe.com/'],
      ],
      [
        ['블루 아카이브 X (새 탭)', 'X', 'https://x.com/Blue_ArchiveJP'],
        ['블루 아카이브 유튜브 (새 탭)', '유튜브', 'https://www.youtube.com/@BlueArchive_JP'],
        ['블루 아카이브 공식 사이트 (새 탭)', '공식 사이트', 'https://bluearchive.jp/'],
      ],
    ]);
    // The visible word repeats in no title (74.2).
    expect(links.querySelector('a[title]')).toBeNull();
  });

  it('writes "X" and "유튜브" after the external-link icon while the addresses are null', async () => {
    stubFetch({});
    render(<App />);
    const links = await screen.findByRole('region', { name: '공식 링크' });
    expect(links.querySelector('img')).toBeNull();
    const x = within(links).getAllByRole('link', { name: '블루 아카이브 X (새 탭)' })[0];
    expect(x.textContent).toBe('X');
    expect(x.firstElementChild?.matches('svg.external-icon')).toBe(true);
    const youtube = within(links).getAllByRole('link', { name: '블루 아카이브 유튜브 (새 탭)' })[0];
    expect(youtube.textContent).toBe('유튜브');
  });

  it('draws the marks from the server addresses, the black and white X by theme, and falls back alone on an error', async () => {
    stubFetch({ officialMarks: MARKS });
    render(<App />);
    const links = await screen.findByRole('region', { name: '공식 링크' });
    const x = within(links).getAllByRole('link', { name: '블루 아카이브 X (새 탭)' })[0];
    await vi.waitFor(() => expect(x.querySelectorAll('img')).toHaveLength(2));
    const [black, white] = [...x.querySelectorAll('img')];
    expect(black.getAttribute('src')).toBe(MARKS.xBlackUrl);
    expect(black.closest('.is-light')).not.toBeNull();
    expect(white.getAttribute('src')).toBe(MARKS.xWhiteUrl);
    expect(white.closest('.is-dark')).not.toBeNull();
    expect(black.getAttribute('alt')).toBe('');
    expect(x.querySelector('svg.external-icon')).toBeNull();
    // The word stays beside the mark (74.4).
    expect(x.textContent).toBe('X');
    const youtube = within(links).getAllByRole('link', { name: '블루 아카이브 유튜브 (새 탭)' })[0];
    expect(youtube.querySelector('img')?.getAttribute('src')).toBe(MARKS.youtubeUrl);
    expect(youtube.textContent).toBe('유튜브');
    // The white X fails: only the dark-theme side turns into the icon, the black X stays.
    fireEvent.error(white);
    expect(x.querySelector('.is-dark svg.external-icon')).not.toBeNull();
    expect(x.querySelector('.is-light img')).not.toBeNull();
    expect(x.textContent).toBe('X');
    // The site links stay text links.
    expect(
      within(links)
        .getByRole('link', { name: '블루 아카이브 넥슨 커뮤니티 (새 탭)' })
        .querySelector('img'),
    ).toBeNull();
  });
});
