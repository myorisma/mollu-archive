import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { ForecastItem, Home } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { item, pickup, sampleForecast, student } from '../testing/forecastFixtures';

function stubFetch(
  items: ForecastItem[],
  campaigns: Home['campaigns'] = [],
  more: Record<string, () => Response> = {},
) {
  const home: Home = {
    birthdays: [],
    updateNews: { kr: [], jp: [] },
    mainStory: { kr: null, jp: null },
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns,
    openOffers: [],
    openOffersTotal: 0,
  };
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items })),
    '/api/v1/home': () => Response.json(home),
    ...more,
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

/** The text a screen reader reads: without what is aria-hidden, its elements apart. */
function readText(node: Node): string {
  if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  return [...node.childNodes]
    .map((child) => (child instanceof Element ? ` ${readText(child)} ` : readText(child)))
    .join('');
}

const said = (node: Node) => readText(node).replace(/\s+/g, ' ').trim();

const assault = {
  bossKey: 'test',
  bossName: '시험보스',
  terrain: 'indoor' as const,
  armorTypes: ['light' as const, 'heavy' as const],
  portraitUrl: null,
  lobbyBgUrl: null,
  portraitFace: { x: 50, y: 50, scale: 1 },
};

// 12월 22일 04:00 in Korea.
const END = '2026-12-21T19:00:00Z';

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

const panel = (name: string) => screen.findByRole('region', { name });

describe('the home 전투 콘텐츠 and 전술 대회 (direction.md 62.5, 62.7)', () => {
  it('links the running 총력전 and 대결전 slots to their filtered tactic list, named by the slot', async () => {
    stubFetch([
      item({ group: 'ongoing', kind: 'total_assault', endsAt: END, assault }),
      item({ group: 'ongoing', kind: 'grand_assault', endsAt: END, assault }),
    ]);
    render(<App />);

    const battle = await panel('전투 콘텐츠');
    const [total, grand] = within(battle).getAllByRole('link');
    expect(total.getAttribute('href')).toBe(
      '/tactics?boss=test&content=total_assault&terrain=indoor&armorType=light&armorType=heavy',
    );
    expect(grand.getAttribute('href')).toBe(
      '/tactics?boss=test&content=grand_assault&terrain=indoor',
    );
    expect(said(total.closest('li') as HTMLElement)).toMatch(
      /^2026\.12\.22 04:00까지 6일 남음 총력전 시험보스.* 택틱 보기$/,
    );
  });

  it("draws a 총력전 slot with the 미래시 card's armor chips and its high-difficulty attack chip", async () => {
    stubFetch([
      item({
        group: 'ongoing',
        kind: 'total_assault',
        endsAt: END,
        assault: { ...assault, armorTypes: ['special', 'light'], attackType: 'pierce' },
      }),
    ]);
    render(<App />);

    const slot = within(await panel('전투 콘텐츠')).getAllByRole('link')[0];
    const chips = [...slot.querySelectorAll('.ig-where .ig-type')];
    // Direction.md 64: the armors with the shield, the sub armor second, then the sword.
    expect(chips.map((chip) => said(chip))).toEqual([
      '방어 타입 특수',
      '부 방어 타입 경장',
      '공격 타입 관통 (인세인 이상)',
    ]);
    expect(chips.map((chip) => chip.className)).toEqual([
      'icon-name ig-type is-blue',
      'icon-name ig-type is-red',
      'icon-name ig-type is-amber',
    ]);
  });

  it('keeps every slot: a next item with its start, D-n and 예상, an empty one as 일정 없음', async () => {
    stubFetch([
      item({
        group: 'upcoming',
        kind: 'grand_assault',
        state: 'forecast',
        startsAt: '2026-12-28T15:00:00Z',
        assault,
      }),
    ]);
    render(<App />);

    const battle = await panel('전투 콘텐츠');
    const slots = within(battle).getAllByRole('listitem');
    expect(slots.map((slot) => said(slot).replace(/ 시험보스.*$/, ''))).toEqual([
      '총력전 일정 없음',
      '2026.12.29부터 D-13 대결전 예상',
      '종합전술시험 일정 없음',
      '제약해제결전 일정 없음',
    ]);
    // 총력전 and 대결전 are words in their kind ink (direction.md 88.7); the other kinds keep the
    // shared tag, info soft s (direction.md 69); 예상 stays a tag.
    const kind = (slot: HTMLElement) => slot.querySelector('.future-kind')?.firstElementChild;
    expect(slots.map((slot) => [kind(slot)?.className, kind(slot)?.textContent])).toEqual([
      ['kind-word k-total', '총력전'],
      ['kind-word k-grand', '대결전'],
      ['plate-tag is-info is-soft is-s is-plain', '종합전술시험'],
      ['plate-tag is-info is-soft is-s is-plain', '제약해제결전'],
    ]);
    expect(
      slots
        .slice(0, 2)
        .map((slot) => slot.querySelectorAll('.future-kind .plate-tag.is-info').length),
    ).toEqual([0, 0]);
    const tactical = await panel('전술 대회');
    // Design 81.2: one slot, the running season only.
    expect(within(tactical).getAllByRole('listitem').map(said)).toEqual(['전술 대회 일정 없음']);
  });

  it('tells a slot with no card from 일정 없음: what is known, what is missing', async () => {
    stubFetch([
      item({ group: 'upcoming', kind: 'total_assault', startsAt: '2026-12-28T15:00:00Z' }),
      item({
        group: 'upcoming',
        kind: 'grand_assault',
        state: 'forecast',
        assault: undefined,
      }),
    ]);
    render(<App />);

    const battle = await panel('전투 콘텐츠');
    const slots = within(battle).getAllByRole('listitem');
    expect(said(slots[0])).toBe('2026.12.29부터 D-13 총력전 보스 미정');
    expect(said(slots[1])).toBe('대결전 예상 보스 미정 한국 날짜 계산 전');
    expect(within(slots[0]).queryByRole('link')).toBeNull();
    expect(said(slots[3])).toBe('제약해제결전 일정 없음');
  });

  it('writes no date for a late forecast, only 예상', async () => {
    stubFetch([
      item({
        group: 'upcoming',
        kind: 'grand_assault',
        state: 'forecast',
        late: true,
        startsAt: '2026-12-10T02:00:00Z',
        assault,
      }),
    ]);
    render(<App />);

    const battle = await panel('전투 콘텐츠');
    expect(said(within(battle).getAllByRole('listitem')[1])).toMatch(/^대결전 예상 /);
  });

  // Design 81.2, spec 4.1: the running season only, always "다음 시즌까지", no next season.
  it('draws only the running 전술 대회 season, always until the next one', async () => {
    const season = (overrides: Partial<ForecastItem>, endForecast = false) =>
      item({
        kind: 'tactical_challenge',
        startsAt: '2026-09-08T02:00:00Z',
        tacticalChallenge: { season: 11, terrain: null, mapKey: null, mapUrl: null, endForecast },
        ...overrides,
      });
    for (const running of [
      season({ group: 'ongoing', endsAt: null }),
      season({ group: 'ongoing', endsAt: null, late: true }),
      season({ group: 'ongoing', endsAt: '2026-12-23T19:00:00Z' }),
      season({ group: 'ongoing', endsAt: '2026-12-24T02:00:00Z' }, true),
    ]) {
      stubFetch([
        running,
        season({ group: 'upcoming', state: 'forecast', startsAt: '2026-12-24T02:00:00Z' }),
      ]);
      render(<App />);
      const slots = within(await panel('전술 대회'))
        .getAllByRole('listitem')
        .map(said);
      expect(slots).toHaveLength(1);
      expect(slots[0]).toMatch(/^2026\.09\.08부터 다음 시즌까지 전술 대회 /);
      expect(slots[0]).toContain('시즌 11');
      expect(slots[0]).not.toMatch(/남음|오늘|늦어지고|예상|12월/);
      cleanup();
    }

    // No running season: the one slot is 일정 없음, even with a next one coming.
    stubFetch([season({ group: 'upcoming', startsAt: '2026-12-24T02:00:00Z' })]);
    render(<App />);
    expect(
      within(await panel('전술 대회'))
        .getAllByRole('listitem')
        .map(said),
    ).toEqual(['전술 대회 일정 없음']);
    expect(
      screen.getByRole('region', { name: '전술 대회' }).querySelector('.home-panel-note')
        ?.textContent,
    ).toBe('진행 중인 시즌');
  });

  // Design 81.2: a running season says its start; the no-map card stays as it was.
  describe('a running season with no map or no end', () => {
    const running = (
      arena: Partial<NonNullable<ForecastItem['tacticalChallenge']>>,
      startsAt: string | null,
    ) =>
      item({
        kind: 'tactical_challenge',
        group: 'ongoing',
        endsAt: null,
        startsAt,
        tacticalChallenge: {
          season: 11,
          terrain: null,
          mapKey: null,
          mapUrl: null,
          endForecast: false,
          ...arena,
        },
      });
    const slot = async () =>
      within(await panel('전술 대회')).getAllByRole('listitem')[0] as HTMLElement;

    it('says the start in one phrase with no map and no end', async () => {
      stubFetch([running({}, '2026-12-08T15:00:00Z')]);
      render(<App />);
      const li = await slot();
      expect(li.querySelector('.home-slot-date b')?.textContent).toBe(
        '2026.12.09부터 다음 시즌까지',
      );
      expect(li.querySelector('.future-kind')?.textContent).toBe('전술 대회');
    });

    it('says the start with a map and no end', async () => {
      stubFetch([running({ mapKey: 'm1', mapUrl: '/map.png' }, '2026-12-08T15:00:00Z')]);
      render(<App />);
      const li = await slot();
      expect(li.querySelector('.home-slot-date b')?.textContent).toBe(
        '2026.12.09부터 다음 시즌까지',
      );
      expect(li.querySelector('.future-kind')?.textContent).toBe('전술 대회');
    });

    // Design 81.2 "Map not known: the terrain only" (sheet 1, A).
    it('draws the terrain alone on its ground when the map is not known', async () => {
      stubFetch(
        [running({ terrain: 'street', mapUrl: '/obscured.png' }, '2026-12-08T15:00:00Z')],
        [],
        {
          '/api/v1/icons': () =>
            Response.json({
              terrain: { street: '/terrain/street.png' },
              type: {},
              class: {},
              role: {},
              tacticRole: {},
              card: {},
              common: {},
              block: {},
              button: {},
              spec: {},
              startSkill: {},
              comingSoon: {},
              gacha: {},
            }),
        },
      );
      render(<App />);
      const li = await slot();
      expect(li.querySelector('.ig-bg')?.className).toBe('ig-bg is-fallback is-street');
      expect(li.querySelector('.ig-meta')?.textContent).toBe('시가지');
      // The icon is a CSS mask on a span (GameIcons.tsx), not an <svg> or <img>.
      await waitFor(() =>
        expect(li.querySelector('.ig-meta .terrain-icon')?.getAttribute('style')).toContain(
          '/terrain/street.png',
        ),
      );
    });

    it('keeps the 「?」 map with neither a terrain nor a map', async () => {
      stubFetch([running({ mapUrl: '/obscured.png' }, '2026-12-08T15:00:00Z')]);
      render(<App />);
      const li = await slot();
      expect(li.querySelector('.ig-bg')?.getAttribute('style')).toContain('/obscured.png');
      expect(li.querySelector('.ig-meta')).toBeNull();
    });

    it('draws the map when there is a map key', async () => {
      stubFetch([
        running(
          { mapKey: 'Outdoor_01', terrain: 'outdoor', mapUrl: '/outdoor_01.png' },
          '2026-12-08T15:00:00Z',
        ),
      ]);
      render(<App />);
      const li = await slot();
      expect(li.querySelector('.ig-bg')?.getAttribute('style')).toContain('/outdoor_01.png');
      expect(li.querySelector('.ig-meta')?.textContent).toBe('야외');
    });

    it('says 진행 중 when the start is not known', async () => {
      stubFetch([running({}, null)]);
      render(<App />);
      const li = await slot();
      expect(li.querySelector('.home-slot-date b')?.textContent).toBe('진행 중');
    });
  });
});

describe('the home 캠페인 (direction.md 81.3)', () => {
  const campaign = (
    areas: Home['campaigns'][number]['areas'],
    multiplier: number,
    startsAt: string,
    endsAt: string,
  ) => ({ areas, multiplier, startsAt, endsAt });

  it('draws one dashed 일정 없음 card when nothing runs or comes next', async () => {
    stubFetch([]);
    render(<App />);
    const panelNode = await panel('캠페인');
    expect(panelNode.querySelector('.home-panel-note')?.textContent).toBe('보상 배수');
    expect(within(panelNode).queryAllByRole('listitem')).toEqual([]);
    expect(panelNode.querySelector('.home-slot-none')?.textContent).toBe('일정 없음');
  });

  it('draws a running campaign: the multiplier, the joined areas, the run and the time left', async () => {
    // 12월 13일 04:00 to 12월 20일 03:59 in Korea.
    stubFetch(
      [],
      [campaign(['bounty', 'scrimmage'], 3, '2026-12-12T19:00:00Z', '2026-12-19T18:59:00Z')],
    );
    render(<App />);
    const rows = within(await panel('캠페인')).getAllByRole('listitem');
    expect(rows.map(said)).toEqual(['3배 현상수배 · 학원교류회 2026.12.13 ~ 12.20 4일 남음']);
    expect(rows[0].querySelector('.home-camp-area')?.getAttribute('title')).toBe(
      '현상수배 · 학원교류회',
    );
    expect(within(rows[0]).queryByRole('link')).toBeNull();
  });

  it('writes one date for a campaign of one Korean day (102)', async () => {
    // 12월 22일 04:00 to 23:59 in Korea.
    stubFetch([], [campaign(['bounty'], 2, '2026-12-21T19:00:00Z', '2026-12-22T14:59:00Z')]);
    render(<App />);
    const row = within(await panel('캠페인')).getByRole('listitem');
    expect(row.querySelector('.home-camp-run')?.textContent).toBe('2026.12.22');
  });

  it('keeps the order of GET /home, at most 3 rows, "D-n" for the next and hours on the last day', async () => {
    stubFetch(
      [],
      [
        // Made-up end at 23:59 the same Korean day: hours left.
        campaign(['mission_hard'], 2, '2026-12-13T19:00:00Z', '2026-12-16T14:59:00Z'),
        campaign(['account_exp'], 2, '2026-12-12T19:00:00Z', '2026-12-20T18:59:00Z'),
        campaign(['mission_normal'], 3, '2026-12-21T19:00:00Z', '2026-12-26T18:59:00Z'),
        campaign(['commission'], 2, '2026-12-21T19:00:00Z', '2026-12-27T18:59:00Z'),
      ],
    );
    render(<App />);
    expect(
      within(await panel('캠페인'))
        .getAllByRole('listitem')
        .map(said),
    ).toEqual([
      '2배 임무(Hard) 2026.12.14 ~ 12.16 12시간 남음',
      '2배 계정 경험치 2026.12.13 ~ 12.21 5일 남음',
      '3배 임무(Normal) 2026.12.22 ~ 12.27 D-6',
    ]);
  });

  it('keeps its place with 불러오는 중 while GET /home loads, and leaves it out when it fails', async () => {
    const answer = (home: () => Promise<Response>) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url === '/api/v1/me') return notLoggedIn();
          if (url === '/api/v1/forecast') return Response.json(sampleForecast({ items: [] }));
          if (url === '/api/v1/home') return home();
          throw new TypeError(`Unexpected fetch: ${url}`);
        }),
      );
    answer(() => new Promise<Response>(() => {}));
    render(<App />);
    const loading = await panel('캠페인');
    const box = loading.querySelector('.home-slot-none');
    expect(box?.textContent).toBe('불러오는 중');
    expect(box?.getAttribute('aria-busy')).toBe('true');
    expect(within(loading).queryByText('일정 없음')).toBeNull();
    cleanup();

    answer(async () => new Response(null, { status: 500 }));
    render(<App />);
    await panel('전술 대회');
    await waitFor(() => expect(screen.queryByRole('region', { name: '캠페인' })).toBeNull());
  });

  it('sits beside 전술 대회 in the left column, after it', async () => {
    stubFetch([]);
    render(<App />);
    const tactical = await panel('전술 대회');
    const camp = await panel('캠페인');
    expect(tactical.parentElement).toBe(camp.parentElement);
    expect(tactical.nextElementSibling).toBe(camp);
  });
});

describe('the home event hero (direction.md 62.2)', () => {
  const event = (pictures: Record<string, string | null>, name = '시험이벤트') =>
    item({
      group: 'ongoing',
      kind: 'event',
      startsAt: '2026-12-08T02:00:00Z',
      endsAt: END,
      event: { eventId: 900, name, runType: 'first', ...pictures },
    });

  it('draws no hero for a permanent event, which never ends (62.2)', async () => {
    stubFetch([
      item({
        group: 'ongoing',
        kind: 'event',
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: null,
        event: { eventId: 900, name: '시험이벤트', runType: 'permanent' },
      }),
    ]);
    render(<App />);

    await panel('전투 콘텐츠');
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('shows the key art whole with the text beside it', async () => {
    stubFetch([
      event({
        keyArtUrl: '/images/events/key-art/900.webp',
        mainUrl: '/images/events/main/900.webp',
      }),
    ]);
    render(<App />);

    const hero = await screen.findByRole('article');
    expect(hero.className).toBe('home-hero is-keyArt');
    expect(hero.querySelector('.home-hero-art img')?.getAttribute('src')).toBe(
      '/images/events/key-art/900.webp',
    );
    expect(said(hero)).toBe('이벤트 시험이벤트 2026.12.08 ~ 12.22 6일 남음');
    expect(hero.querySelector('.home-hero-tag .plate-tag')?.className).toBe(
      'plate-tag is-info is-soft is-s is-plain',
    );
  });

  it('falls back to the main picture with its logo, then the banner, then the text', async () => {
    stubFetch([
      event(
        {
          mainUrl: '/images/events/main/900.webp',
          logoUrl: '/images/events/logo/900.png',
          runType: 'rerun',
        },
        '가',
      ),
      event({ bannerUrl: '/images/events/banner/900.png' }, '나'),
      event({}, '다'),
    ]);
    render(<App />);

    await screen.findAllByRole('article');
    const [scene, banner, text] = screen.getAllByRole('article');
    expect(scene.className).toBe('home-hero is-scene');
    expect(scene.querySelector('.home-hero-logo')?.getAttribute('src')).toBe(
      '/images/events/logo/900.png',
    );
    // direction.md 77: the run as a small tag after 이벤트, not in the name.
    expect(said(scene)).toBe('이벤트 복각 가 2026.12.22까지 6일 남음');
    expect(scene.querySelector('.home-hero-name')?.textContent).toBe('가');
    const tags = (hero: Element) =>
      [...hero.querySelectorAll('.home-hero-tag .plate-tag')].map((each) => each.className);
    expect(tags(scene)).toEqual([
      'plate-tag is-info is-soft is-s is-plain',
      'plate-tag is-archive is-soft is-s is-plain',
    ]);
    expect(said(banner)).toMatch(/^이벤트 나 /);
    expect(tags(banner)).toEqual(['plate-tag is-info is-soft is-s is-plain']);
    expect(tags(text)).toEqual(['plate-tag is-info is-soft is-s is-plain']);
    expect(banner.className).toBe('home-hero is-banner');
    expect(text.className).toBe('home-hero is-text');
    expect(text.querySelector('img')).toBeNull();

    // A picture that fails gives way to the next one (here none: the text card).
    fireEvent.error(scene.querySelector('.home-hero-scene') as HTMLImageElement);
    expect(screen.getAllByRole('article')[0].className).toBe('home-hero is-text');
  });

  it("puts the maintenance line first, with its own entry's notice link", async () => {
    stubFetch([
      item({
        kind: 'maintenance',
        startsAt: '2026-12-17T18:00:00Z',
        endsAt: '2026-12-17T23:00:00Z',
        sourceUrl: 'https://forum.nexon.com/bluearchive/board_view?thread=9',
      }),
    ]);
    render(<App />);

    const block = await screen.findByRole('region', { name: /지금 진행 중/ });
    expect(within(block).getByRole('heading', { level: 2 }).textContent).toBe(
      '지금 진행 중 2026.12.16 기준',
    );
    const line = block.querySelector('.home-maintenance') as HTMLElement;
    expect(said(line)).toBe(
      '점검 D-2 2026.12.18 03:00 ~ 08:00 게임에 접속할 수 없습니다 공식 공지 (새 탭)',
    );
    expect(
      within(block)
        .getByRole('link', { name: /공식 공지/ })
        .getAttribute('href'),
    ).toBe('https://forum.nexon.com/bluearchive/board_view?thread=9');
  });

  it('draws the maintenance line without a link when its entry has no notice address', async () => {
    stubFetch([
      item({
        kind: 'maintenance',
        startsAt: '2026-12-17T18:00:00Z',
        endsAt: '2026-12-17T23:00:00Z',
      }),
    ]);
    render(<App />);
    const block = await screen.findByRole('region', { name: /지금 진행 중/ });
    expect(said(block.querySelector('.home-maintenance') as HTMLElement)).toBe(
      '점검 D-2 2026.12.18 03:00 ~ 08:00 게임에 접속할 수 없습니다',
    );
  });
});

describe('the home 픽업 학생 (direction.md 62.7)', () => {
  it('shows the running groups open with their event, and the next one folded', async () => {
    stubFetch([
      item({
        group: 'ongoing',
        kind: 'event',
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: END,
        event: { eventId: 900, name: '시험이벤트', runType: 'first' },
        pickups: [
          pickup({ endsAt: END, students: [student(1, '가나')] }),
          pickup({
            startsAt: '2026-12-22T02:00:00Z',
            endsAt: '2026-12-28T19:00:00Z',
            state: 'forecast',
            students: [student(2, '다라(수영복)')],
          }),
        ],
      }),
      item({
        group: 'ongoing',
        kind: 'pickup',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: '2026-12-17T02:00:00Z',
        students: [student(3, '마바')],
      }),
    ]);
    render(<App />);

    const pickups = await panel('픽업 학생');
    const groups = [...pickups.querySelectorAll('.home-pickups-now .home-pickup-line')].map(said);
    // By end, soonest first, whatever the forecast's order (spec 4.1).
    expect(groups).toEqual([
      '2026.12.15 ~ 12.17 · 1일 남음',
      '시험이벤트 픽업 2026.12.08 ~ 12.22 · 6일 남음',
    ]);
    const scroller = screen.getByRole('group', { name: '현재 픽업 목록' });
    expect(scroller.className).toBe('home-pickups-scroll');
    const next = pickups.querySelector('details') as HTMLDetailsElement;
    expect(next.open).toBe(false);
    expect(said(next.querySelector('summary') as HTMLElement)).toBe(
      '다음 모집 예정 예상 시험이벤트 픽업 2026.12.22부터 · D-6 다라 (수영복)',
    );
    // The portraits link to their students (68.4); the closed summary's chips do not, as a link
    // inside a summary would nest two presses.
    const hrefs = (box: Element) =>
      [...box.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(hrefs(scroller)).toEqual(['/students/3', '/students/1']);
    expect(hrefs(next.querySelector('summary') as HTMLElement)).toEqual([]);
    expect(hrefs(next)).toEqual(['/students/2']);
  });

  it('keeps a late forecast pickup as 다음 모집 예정 over the next month, with no countdown', async () => {
    // 12월 22일 11:01 in Korea: the forecast rerun was due at 11:00, no Korean notice yet.
    vi.setSystemTime(new Date('2026-12-22T02:01:00Z'));
    const run = (startsAt: string, endsAt: string, id: number, name: string) =>
      pickup({ state: 'forecast', startsAt, endsAt, students: [student(id, name)] });
    stubFetch([
      item({
        group: 'upcoming',
        kind: 'event',
        state: 'forecast',
        late: true,
        startsAt: '2026-12-22T02:00:00Z',
        endsAt: '2027-01-05T02:00:00Z',
        event: { eventId: 900, name: '시험이벤트', runType: 'rerun' },
        pickups: [
          { ...run('2026-12-22T02:00:00Z', '2027-01-05T02:00:00Z', 1, '가나'), late: true },
        ],
      }),
      item({
        group: 'upcoming',
        kind: 'event',
        state: 'forecast',
        startsAt: '2027-01-05T02:00:00Z',
        endsAt: '2027-01-19T02:00:00Z',
        event: { eventId: 901, name: '다음이벤트', runType: 'first' },
        pickups: [run('2027-01-05T02:00:00Z', '2027-01-19T02:00:00Z', 2, '다라')],
      }),
    ]);
    render(<App />);

    const pickups = await panel('픽업 학생');
    // direction.md 79.4: "예상" after the title is the shared tag, muted, soft, s.
    expect(pickups.querySelector('summary .home-pickups-title .plate-tag')?.className).toBe(
      'plate-tag is-muted is-soft is-s is-plain',
    );
    // direction.md 77: the run as a tag (m) after "{name} 픽업".
    expect(pickups.querySelector('summary .home-pickup-name .plate-tag')?.className).toBe(
      'plate-tag is-archive is-soft is-m is-plain',
    );
    // 62.7: the name and the tag share one row that does not wrap, so the name is cut first.
    const row = pickups.querySelector('summary .home-pickup-name');
    expect([...(row?.children ?? [])].map((each) => each.textContent)).toEqual([
      '시험이벤트 픽업',
      '복각',
    ]);
    expect(said(pickups.querySelector('summary') as HTMLElement)).toBe(
      '다음 모집 예정 예상 시험이벤트 픽업 복각 예상보다 늦어지고 있습니다 가나',
    );
  });

  it('makes the 현재 픽업 scroll a tab stop only while its groups overflow it sideways', async () => {
    // jsdom lays nothing out: the scroller's widths, and the observer that reports a resize.
    const size = { room: 300, content: 300 };
    const resized: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    const scrollerOnly = (value: () => number) =>
      function (this: HTMLElement) {
        return this.classList.contains('home-pickups-scroll') ? value() : 0;
      };
    const client = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(scrollerOnly(() => size.room));
    const scroll = vi
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(scrollerOnly(() => size.content));
    stubFetch([
      item({
        group: 'ongoing',
        kind: 'pickup',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: '2026-12-17T02:00:00Z',
        students: [student(3, '마바')],
      }),
    ]);
    render(<App />);
    await panel('픽업 학생');
    const scroller = screen.getByRole('group', { name: '현재 픽업 목록' });
    // One group that fits: nothing to scroll, so no tab stop.
    expect(scroller.hasAttribute('tabindex')).toBe(false);
    // A narrower window: the keyboard reaches the side scroll (axe scrollable-region-focusable).
    size.room = 200;
    act(() => {
      for (const callback of resized) callback();
    });
    expect(scroller.tabIndex).toBe(0);
    expect(scroller.getAttribute('tabindex')).toBe('0');
    client.mockRestore();
    scroll.mockRestore();
  });

  it('shades the side of the 현재 픽업 band with hidden portraits, following the scroll', async () => {
    // jsdom lays nothing out: the scroller's widths and how far it is scrolled.
    const size = { room: 300, content: 300, left: 0 };
    const resized: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    const scrollerOnly = (value: () => number) =>
      function (this: HTMLElement) {
        return this.classList.contains('home-pickups-scroll') ? value() : 0;
      };
    const spies = [
      vi
        .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockImplementation(scrollerOnly(() => size.room)),
      vi
        .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
        .mockImplementation(scrollerOnly(() => size.content)),
      vi
        .spyOn(Element.prototype, 'scrollLeft', 'get')
        .mockImplementation(scrollerOnly(() => size.left)),
    ];
    stubFetch([
      item({
        group: 'ongoing',
        kind: 'pickup',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: '2026-12-17T02:00:00Z',
        students: [student(3, '마바')],
      }),
    ]);
    render(<App />);
    await panel('픽업 학생');
    const scroller = screen.getByRole('group', { name: '현재 픽업 목록' });
    const cue = scroller.parentElement as HTMLElement;
    // Nothing overflows: no shade.
    expect(cue.className).toBe('home-pickups-cue');
    // A narrower window: the portraits past the end are hidden.
    size.room = 200;
    act(() => {
      for (const callback of resized) callback();
    });
    expect(cue.className).toBe('home-pickups-cue has-end');
    size.left = 50;
    fireEvent.scroll(scroller);
    expect(cue.className).toBe('home-pickups-cue has-start has-end');
    size.left = 100;
    fireEvent.scroll(scroller);
    expect(cue.className).toBe('home-pickups-cue has-start');
    // jsdom draws no scroll bar, so the shades run down to the box's foot.
    expect(cue.style.getPropertyValue('--bar')).toBe('0px');
    for (const spy of spies) spy.mockRestore();
  });

  it('draws no panel with no pickup running or next', async () => {
    stubFetch([]);
    render(<App />);
    await panel('전투 콘텐츠');
    expect(screen.queryByRole('region', { name: '픽업 학생' })).toBeNull();
  });
});
