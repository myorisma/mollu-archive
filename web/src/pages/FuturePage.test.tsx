import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Forecast } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { item, pickup, sampleForecast, student } from '../testing/forecastFixtures';

type Answer = () => Response | Promise<Response>;

function stubFetch(forecast: Answer, more: Record<string, Answer> = {}) {
  const answers: Record<string, Answer> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': forecast,
    ...more,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[String(input)];
    if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
    return answer();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const json = (forecast: Forecast) => () => Response.json(forecast);

beforeEach(() => {
  // The dates are written against this year (direction.md 5.14).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T03:00:00Z'));
  openAt('/future');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  openAt('/');
});

/** The text of [node] a screen reader reads: without what is aria-hidden. */
function readText(node: Node): string {
  if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  return [...node.childNodes].map(readText).join('');
}

/** Each row of a group as the screen reader reads it, one string a row. */
function rows(name: string): string[] {
  const section = screen.getByRole('region', { name });
  return within(section)
    .getAllByRole('listitem')
    .filter((each) => each.parentElement?.classList.contains('future-list'))
    .map((each) => readText(each).replace(/\s+/g, ' ').trim());
}

describe('the 미래시 screen (direction.md 5.14)', () => {
  it('has its title, intro and status lines, open to everyone', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);

    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('미래시');
    // The intro is behind a "?" beside the title (direction.md 52.8): closed at first, out of
    // the DOM, and the button names it and points at it.
    const help = within(main).getByRole('button', { name: '미래시 도움말' });
    expect(help.getAttribute('aria-expanded')).toBe('false');
    expect(main.querySelector('.future-help')).toBeNull();
    expect(help.closest('.future-title')?.querySelector('h1')?.textContent).toBe('미래시');
    expect(
      await within(main).findByText(
        '마지막 갱신 2026년 12월 4일 06:10 · 일본 기록을 모으는 중(2026년 11월 30일부터)',
      ),
    ).toBeTruthy();
    expect(document.title).toBe('미래시 · 몰루 아카이브');
    // The menu item is the page's own now, not the 준비 중 page.
    expect(within(main).queryByText('이 화면은 준비 중입니다.')).toBeNull();
  });

  it('opens the intro with one tap and keeps it open (QA of PR 255)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    const main = screen.getByRole('main');
    const help = within(main).getByRole('button', { name: '미래시 도움말' });
    // A touch tap: down, up, then the focus and the click.
    fireEvent.pointerDown(help, { pointerType: 'touch' });
    fireEvent.pointerUp(help, { pointerType: 'touch' });
    act(() => help.focus());
    fireEvent.click(help);
    expect(main.querySelector('.future-help')).not.toBeNull();
  });

  it('opens the intro on a click only, not on hover (user 2026-12-23)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    const main = screen.getByRole('main');
    const help = within(main).getByRole('button', { name: '미래시 도움말' });
    const note = () => main.querySelector<HTMLElement>('.future-help');

    // A mouse resting on the "?" opens nothing.
    fireEvent.pointerEnter(help, { pointerType: 'mouse' });
    fireEvent.pointerOver(help, { pointerType: 'mouse' });
    expect(note()).toBeNull();
    expect(help.getAttribute('aria-expanded')).toBe('false');
    // A click opens it; leaving does not close it; a second click does.
    fireEvent.pointerDown(help, { pointerType: 'mouse' });
    fireEvent.click(help);
    expect(note()).not.toBeNull();
    fireEvent.pointerLeave(help.closest('.future-title') as HTMLElement, { pointerType: 'mouse' });
    expect(note()).not.toBeNull();
    fireEvent.pointerDown(help, { pointerType: 'mouse' });
    fireEvent.click(help);
    expect(note()).toBeNull();
  });

  it('closes the intro on a press anywhere but the "?" and the bubble, the title too (2026-12-23)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    const main = screen.getByRole('main');
    const help = within(main).getByRole('button', { name: '미래시 도움말' });
    const note = () => main.querySelector<HTMLElement>('.future-help');

    fireEvent.click(help);
    // A press inside the bubble keeps it (its words can be selected).
    fireEvent.pointerDown(note() as HTMLElement, { pointerType: 'mouse' });
    expect(note()).not.toBeNull();
    // The h1 and the rest of the title row are outside it: the old rule kept the bubble open there.
    fireEvent.pointerDown(within(main).getByRole('heading', { level: 1 }), {
      pointerType: 'mouse',
    });
    expect(note()).toBeNull();
    fireEvent.click(help);
    fireEvent.pointerDown(help.closest('.future-title') as HTMLElement, { pointerType: 'mouse' });
    expect(note()).toBeNull();
  });

  it('opens nothing on focus alone: Enter or Space toggles it, as a toggletip (QA of PR 255)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    const main = screen.getByRole('main');
    const help = within(main).getByRole('button', { name: '미래시 도움말' });
    const note = () => main.querySelector<HTMLElement>('.future-help');
    act(() => help.focus());
    expect(note()).toBeNull();
    // Enter and Space press a button: its click.
    fireEvent.click(help);
    expect(note()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(note()).toBeNull();
    expect(document.activeElement).toBe(help);
    fireEvent.click(help);
    fireEvent.click(help);
    expect(note()).toBeNull();
  });

  it('opens the intro on a press, and closes it (52.8)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    const main = screen.getByRole('main');
    const help = within(main).getByRole('button', { name: '미래시 도움말' });
    const note = () => main.querySelector<HTMLElement>('.future-help');

    // The bubble: a note the button controls, one paragraph per sentence, the words unchanged and
    // "1~3주 어긋날" kept together.
    fireEvent.click(help);
    expect(help.getAttribute('aria-expanded')).toBe('true');
    expect(note()?.getAttribute('role')).toBe('note');
    expect(help.getAttribute('aria-controls')).toBe(note()?.id);
    expect([...(note()?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      '한국 서버의 예상 일정입니다.',
      '"확정"은 공지나 게임에 이미 나온 일정이고, "예상"은 일본 일정으로 계산한 날짜라 1~3주 어긋날 수 있습니다.',
      '이벤트 기간 및 상세 내용은 상이할 수 있습니다.',
    ]);
    expect(note()?.querySelector('.future-intro-keep')?.textContent).toBe('1~3주 어긋날');

    // A tap: leaving does not close it; a second press closes it, and so does a press outside.
    fireEvent.pointerLeave(help.closest('.future-title') as HTMLElement, { pointerType: 'touch' });
    expect(note()).not.toBeNull();
    fireEvent.pointerDown(help, { pointerType: 'touch' });
    fireEvent.click(help);
    expect(note()).toBeNull();
    fireEvent.pointerDown(help, { pointerType: 'touch' });
    fireEvent.click(help);
    expect(note()).not.toBeNull();
    fireEvent.pointerDown(document.body, { pointerType: 'touch' });
    expect(note()).toBeNull();
  });

  it('draws 진행 중 and the month heads, each row read as date, kind, state, name, pickups, note', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    expect(screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent)).toEqual([
      '8주 일정',
      '진행 중',
      '2026년 12월',
      '2027년 1월',
    ]);
    expect(rows('진행 중')).toEqual([
      '2026.11.24 ~ 12.084일 남음이벤트확정복각시험 이벤트 하나Pick Up!시험학생가복각시험학생나(아르바이트)복각 한정',
      '2026.12.01 ~ 12.084일 남음제약해제결전확정시험보스가야외 방어 타입 경장',
      '2026.11.24부터메인 스토리확정1부 Vol.5 3장',
    ]);
    expect(rows('2026년 12월')).toEqual([
      '12.01 ~ 12.08예상보다 늦어지고 있습니다일본 09.02총력전예상다음 총력전시험보스나시가지 방어 타입 특수부 방어 타입 경장이 보스 택틱 보기',
      '12.08 ~ 12.22D-4점검 후이벤트확정시험 이벤트 둘픽업 ~12.15Pick Up!학생 91004신규시험학생다아카이브',
      '12.08 ~ 12.22D-4점검 후픽업확정Pick Up!시험학생라복각',
      '12.10 ~ 12.24D-6점검 후대결전확정다음 대결전시험보스다시가지 방어 타입 경장방어 타입 중장이 보스 택틱 보기',
      '12.18 ~ 2027.01.01D-14일본 09.23이벤트예상이벤트 9003Pick Up!시험학생마신규',
    ]);
    expect(rows('2027년 1월')).toEqual([
      '01.05 ~ 01.19D-32일본 2026.09.30픽업예상Pick Up!시험학생바신규',
      '01.21까지종합전술시험예상호위 시험 · 사격 시험일본에만 나와 한국 날짜를 아직 계산하지 못했습니다.',
      '01.21까지픽업예상Pick Up!시험학생사신규시험학생아신규일본에만 나와 한국 날짜를 아직 계산하지 못했습니다.',
    ]);
    expect(screen.getByText('종합전술시험: 일정 확인 중')).toBeTruthy();
    // No 날짜 미정 group any more (plan 4.3).
    expect(screen.queryByRole('region', { name: '날짜 미정' })).toBeNull();
  });

  it('links each pickup portrait to its student, but not one the base data lacks (68.4)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const known = screen.getByRole('link', { name: /^시험학생다/ });
    expect(known.getAttribute('href')).toBe('/students/91003');
    expect(known.closest('li')?.className).toContain('portrait');
    const unknown = screen.getByText('학생 91004').closest('li') as HTMLElement;
    expect(unknown.querySelector('a')).toBeNull();
  });

  it('marks only confirmed rows with the 확정 badge; a forecast has the 예상 tag', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    // The kind word is the shared tag, info soft s, no glyph (direction.md 69); 총력전 and 대결전
    // are their kind word instead (direction.md 88.7).
    expect(
      container.querySelectorAll(
        '.future-kind > .plate-tag:first-child, .future-kind > .kind-word:first-child',
      ),
    ).toHaveLength(container.querySelectorAll('.future-row').length);
    for (const tag of container.querySelectorAll('.future-kind > .plate-tag:first-child'))
      expect(tag.className).toBe('plate-tag is-info is-soft is-s is-plain');
    // The shared tag (direction.md 69): 확정 is good, soft, size s, with the check glyph.
    const confirmed = [...container.querySelectorAll('.future-kind .plate-tag.is-good')];
    expect(confirmed).toHaveLength(6);
    expect(confirmed[0].className).toBe('plate-tag is-good is-soft is-s');
    expect(confirmed[0].textContent).toBe('확정');
    expect(confirmed[0].querySelector('.plate-tag-icon svg')).not.toBeNull();
    const forecasts = [...container.querySelectorAll('.future-row.is-forecast')];
    expect(forecasts).toHaveLength(5);
    for (const row of forecasts) {
      // 80.3: the shared tag, soft, muted, s, read once.
      expect(row.querySelector('.future-kind .plate-tag.is-muted')?.className).toBe(
        'plate-tag is-muted is-soft is-s is-plain',
      );
      expect(row.querySelector('.future-kind')?.textContent?.match(/예상/g)).toHaveLength(1);
      expect(row.querySelector('.plate-tag.is-good')).toBeNull();
    }
    expect(container.querySelector('.future-date time')?.getAttribute('datetime')).toBe(
      '2026-11-24T02:00:00Z',
    );
  });

  it('draws the banner only for an event that has one, after the kind line, and drops it when it fails', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const banners = [...container.querySelectorAll('.future-banner')];
    expect(banners.map((each) => each.getAttribute('src'))).toEqual([
      '/images/events/banner/9001.webp',
    ]);
    expect(banners[0].getAttribute('alt')).toBe('');
    // 43.5 item 3: stacked inside the content, kind line first, then the banner, then the name.
    const main = banners[0].closest('.future-main');
    expect([...(main?.children ?? [])].map((each) => each.className)).toEqual([
      'future-kind',
      'future-banner',
      'future-name',
      'future-pickups',
    ]);
    fireEvent.error(banners[0]);
    expect(container.querySelector('.future-banner')).toBeNull();
  });

  // direction.md 77: the run is a small soft tag in the kind row, after 확정; a first run has none.
  it("puts an event's run as a tag in its kind row, not in its name", async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const kinds = [...container.querySelectorAll('.future-row.k-event .future-kind')];
    const rerun = kinds.find((each) => each.textContent?.includes('복각'));
    expect([...(rerun?.children ?? [])].map((each) => each.textContent)).toEqual([
      '이벤트',
      '확정',
      '복각',
    ]);
    expect(rerun?.lastElementChild?.className).toBe('plate-tag is-archive is-soft is-s is-plain');
    const name = rerun?.parentElement?.querySelector('.future-name');
    expect(name?.textContent).toBe('시험 이벤트 하나');
    expect(kinds.filter((each) => each.querySelector('.plate-tag.is-archive'))).toHaveLength(1);
  });

  // 43.5 item 6: an event's free student is a tile before its pickups, the band saying 배포.
  it("draws an event's free students first in its student line, banded 배포 with the run", async () => {
    const forecast = sampleForecast();
    forecast.items[0] = {
      ...forecast.items[0],
      welfareStudents: [student(91, '배포학생', { runType: 'rerun', kind: 'welfare' })],
    };
    const only = item({
      kind: 'event',
      startsAt: '2027-01-20T02:00:00Z',
      endsAt: '2027-02-03T02:00:00Z',
      event: {
        eventId: 9009,
        runType: 'first',
        name: '배포만 있는 이벤트',
        bannerUrl: null,
        enterUrl: null,
      },
      welfareStudents: [student(92, '배포학생둘', { kind: 'welfare' })],
    });
    forecast.items.push(only);
    stubFetch(json(forecast));
    render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const first = rows('진행 중')[0];
    expect(first).toContain('배포학생복각 배포시험학생가');
    expect(rows('2027년 1월').find((row) => row.includes('배포만 있는 이벤트'))).toContain(
      '배포학생둘신규 배포',
    );
  });

  // Design standard 55: one zone per row, labelled "Pick Up!", 신규 first with a silent "New".
  describe('the pickup zone', () => {
    const icons = (gacha: { pickup?: string | null; new?: string | null }) => () =>
      Response.json({
        terrain: {},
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
        gacha,
      });

    function mixedRow(): Forecast {
      const forecast = sampleForecast();
      forecast.items.push(
        item({
          kind: 'event',
          startsAt: '2027-01-20T02:00:00Z',
          endsAt: '2027-02-03T02:00:00Z',
          event: {
            eventId: 9010,
            runType: 'first',
            name: '픽업 시험 이벤트',
            bannerUrl: null,
            enterUrl: null,
          },
          pickups: [
            pickup({
              startsAt: '2027-01-20T02:00:00Z',
              endsAt: '2027-02-03T02:00:00Z',
              students: [
                student(81, '복각학생', { runType: 'rerun', kind: 'limited' }),
                student(82, '신규학생', { runType: 'first', kind: 'limited' }),
              ],
            }),
          ],
        }),
      );
      return forecast;
    }

    function zoneOf(name: string): HTMLElement {
      const row = screen
        .getAllByRole('listitem')
        .find(
          (each) =>
            each.parentElement?.classList.contains('future-list') &&
            each.textContent?.includes(name),
        );
      const zone = row?.querySelector('.future-pickups');
      if (!(zone instanceof HTMLElement)) throw new Error(`no pickup zone in the row of ${name}`);
      return zone;
    }

    it('labels the zone with the Pick Up! picture and puts 신규 first with the New sticker', async () => {
      stubFetch(json(mixedRow()), {
        '/api/v1/icons': icons({
          pickup: '/images/ui/gacha/pickup.png',
          new: '/images/ui/gacha/new.png',
        }),
      });
      render(<App />);
      await screen.findByRole('region', { name: '진행 중' });

      const zone = zoneOf('픽업 시험 이벤트');
      const tab = await within(zone).findByRole('img', { name: 'Pick Up!' });
      expect(tab.getAttribute('src')).toBe('/images/ui/gacha/pickup.png');
      // The label comes before the list.
      expect(zone.firstElementChild).toBe(tab);
      const students = [...zone.querySelectorAll('.portrait')];
      expect(students.map((each) => each.querySelector('.portrait-base')?.textContent)).toEqual([
        '신규학생',
        '복각학생',
      ]);
      const sticker = students[0].querySelector('.pickup-new');
      expect(sticker?.getAttribute('src')).toBe('/images/ui/gacha/new.png');
      expect(sticker?.getAttribute('alt')).toBe('');
      expect(sticker?.getAttribute('aria-hidden')).toBe('true');
      expect(students[1].querySelector('.pickup-new')).toBeNull();
      // Read: the label, then each student and band; the sticker says nothing.
      expect(readText(zone).replace(/\s+/g, ' ').trim()).toBe('신규학생신규 한정복각학생복각 한정');
      expect(tab.getAttribute('alt')).toBe('Pick Up!');
    });

    it('draws text in their places without the pictures', async () => {
      stubFetch(json(mixedRow()), { '/api/v1/icons': icons({ pickup: null, new: null }) });
      render(<App />);
      await screen.findByRole('region', { name: '진행 중' });

      const zone = zoneOf('픽업 시험 이벤트');
      const tab = zone.querySelector('.pickup-tab');
      expect(tab?.tagName).toBe('SPAN');
      expect(tab?.textContent).toBe('Pick Up!');
      expect(tab?.classList.contains('pickup-word')).toBe(true);
      expect(zone.firstElementChild).toBe(tab);
      const sticker = zone.querySelector('.portrait .pickup-new');
      expect(sticker?.tagName).toBe('SPAN');
      expect(sticker?.textContent).toBe('New');
      expect(sticker?.getAttribute('aria-hidden')).toBe('true');
      expect(readText(zone).replace(/\s+/g, ' ').trim()).toBe(
        'Pick Up!신규학생신규 한정복각학생복각 한정',
      );
    });

    // 101: each portrait wears the rim of the student's 모집 유형, as the band word says.
    it("puts the student's kind rim on each pickup portrait", async () => {
      stubFetch(json(mixedRow()));
      render(<App />);
      await screen.findByRole('region', { name: '진행 중' });

      const students = [...zoneOf('픽업 시험 이벤트').querySelectorAll('.portrait')];
      expect(students.map((each) => each.className)).toEqual([
        'portrait portrait-list is-rim-limited',
        'portrait portrait-list is-rim-limited',
      ]);
    });
  });

  // 43.5 item 1: no tactic counts anywhere, so the page asks the tactic list nothing.
  it('links each assault row to its boss tactics with no count, and asks for no count', async () => {
    const fetchMock = stubFetch(json(sampleForecast()));
    render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const links = screen.getAllByRole('link', { name: '이 보스 택틱 보기' });
    // The link asks for the row's own content: a 대결전 row is not a 총력전 list. A 총력전 carries
    // every type the forecast gives, in the toggles' order; a 대결전 none (전체; direction.md 50.4).
    expect(links.map((each) => each.getAttribute('href'))).toEqual([
      '/tactics?boss=test&content=total_assault&armorType=light&armorType=special',
      '/tactics?boss=test2&content=grand_assault',
    ]);
    for (const link of links) expect(link.classList.contains('text-action')).toBe(true);
    expect(screen.queryByText(/택틱 \d+개/)).toBeNull();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).startsWith('/api/v1/tactics')),
    ).toBe(false);
  });

  it('badges the next Total and Grand Assault in their own rows; no head line, no panel cards', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    // The shared tag (direction.md 69): "다음 ○○" is info, soft, size s, with the arrow-up glyph.
    const badges = [
      ...container.querySelectorAll('.future-kind .plate-tag.is-info:not(.is-plain)'),
    ];
    expect(badges.map((each) => each.textContent)).toEqual(['다음 총력전', '다음 대결전']);
    expect(badges.map((each) => each.className)).toEqual([
      'plate-tag is-info is-soft is-s',
      'plate-tag is-info is-soft is-s',
    ]);
    expect(badges[0].querySelector('.plate-tag-icon svg')).not.toBeNull();
    expect(badges[0].closest('.future-row')?.classList.contains('k-total')).toBe(true);
    expect(badges[1].closest('.future-row')?.classList.contains('k-grand')).toBe(true);
    expect(container.querySelector('.future-band-head')).toBeNull();
    expect(container.querySelector('.future-next')).toBeNull();
    expect(screen.queryByRole('complementary', { name: '지금과 다음' })).toBeNull();
  });

  // 52.1–52.3: the My tactics card's band, a data place; the terrain gradient without pictures.
  // direction.md 88.7: 총력전 and 대결전 are words in their kind ink, not tags; the other kinds keep
  // their tag.
  it('names a Total or Grand Assault row with a plain word in its ink, the other kinds with a tag', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const words = [...container.querySelectorAll('.future-row .future-kind .kind-word')];
    expect(words.map((each) => [each.className, each.textContent])).toEqual([
      ['kind-word k-total', '총력전'],
      ['kind-word k-grand', '대결전'],
    ]);
    const tags = [...container.querySelectorAll('.future-row .future-kind .plate-tag')].map(
      (tag) => tag.textContent,
    );
    expect(tags).not.toContain('총력전');
    expect(tags).not.toContain('대결전');
    expect(tags).toContain('이벤트');
  });

  it('draws each boss row as a card: its pictures or the gradient, the season, terrain and types', async () => {
    const forecast = sampleForecast();
    const assault = forecast.items.find((each) => each.kind === 'total_assault')?.assault;
    if (!assault) throw new Error('the sample has no 총력전');
    assault.season = 88;
    stubFetch(json(forecast));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const cards = [...container.querySelectorAll('.future-card')];
    expect(cards).toHaveLength(3);
    const [floor, withPictures, without] = cards;
    for (const card of cards) {
      expect(card.querySelector('.ig-art')?.getAttribute('aria-hidden')).toBe('true');
    }
    // The 제약해제결전 boss has no pictures here: its terrain's gradient, its name faint.
    expect(floor.querySelector('img')).toBeNull();
    expect(floor.querySelector('.ig-bg')?.className).toBe('ig-bg is-fallback is-outdoor');
    expect(floor.querySelector('.ig-text')?.textContent).toBe('시험보스가야외 방어 타입 경장');
    // Line 1 the name and the season, line 2 the terrain first, then the types.
    expect(withPictures.querySelector('.ig-top')?.textContent).toBe('시험보스나시즌 88');
    expect(withPictures.querySelector('.ig-meta')?.textContent).toBe(
      '시가지 방어 타입 특수부 방어 타입 경장',
    );
    const boss = withPictures.querySelector('img.ig-boss') as HTMLImageElement;
    expect(boss.getAttribute('src')).toBe('/images/bosses/banner/test.png');
    expect(boss.getAttribute('alt')).toBe('');
    expect(boss.style.getPropertyValue('--fx')).toBe('40');
    expect((withPictures.querySelector('.ig-bg') as HTMLElement).style.backgroundImage).toBe(
      'url("/images/bosses/lobby-bg/test/street.png")',
    );
    // No season: no chip.
    expect(without.querySelector('.future-season')).toBeNull();
    expect(without.querySelector('.ig-bg')?.className).toBe('ig-bg is-fallback is-street');
    // A picture that fails falls back too.
    fireEvent.error(boss);
    expect(withPictures.querySelector('img.ig-boss')).toBeNull();
  });

  // 52.1, 52.3: the drill's Korean name, its enemy art, its rule icons read by name; no stand-in.
  it('draws a drill as a card with its enemy art and rule icons', async () => {
    const forecast = sampleForecast();
    forecast.items.push(
      item({
        group: 'ongoing',
        kind: 'time_attack',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-08T02:00:00Z',
        timeAttack: {
          timeAttackId: 50,
          dungeonType: 'destruction',
          terrain: 'indoor',
          armorTypes: ['heavy'],
          season: 50,
          artUrl: '/images/raids/drill-enemy/destruction.png',
          rules: [
            { name: '가짜 규칙가', iconUrl: '/images/raids/timeattack-rule/a.png' },
            { name: '가짜 규칙나', iconUrl: null },
          ],
        },
      }),
    );
    stubFetch(json(forecast));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const card = container.querySelector('.future-card.is-drill') as HTMLElement;
    expect(card.querySelector('.ig-top')?.textContent).toBe('돌파 시험시즌 50');
    expect(card.querySelector('img.ig-boss')?.getAttribute('src')).toBe(
      '/images/raids/drill-enemy/destruction.png',
    );
    const rules = within(card).getAllByRole('img');
    expect(rules.map((rule) => rule.getAttribute('aria-label'))).toEqual([
      '가짜 규칙가',
      '가짜 규칙나',
    ]);
    expect(rules[0].getAttribute('title')).toBe('가짜 규칙가');
    expect(container.querySelector('.future-drill-icon')).toBeNull();
  });

  // Plan 5 (user 2026-12-22 "미래시에는 빼자. 홈에서 보이니까"): no 전술 대회 row, card or bar on
  // the 미래시; the forecast still carries the seasons, and the home's 전술 대회 panel draws them.
  it('draws no 전술 대회 season, while the home still shows it', async () => {
    const season = (group: 'ongoing' | 'upcoming', number: number, startsAt: string) =>
      item({
        group,
        kind: 'tactical_challenge',
        startsAt,
        endsAt: null,
        tacticalChallenge: {
          season: number,
          mapKey: 'Outdoor_02',
          terrain: 'outdoor',
          mapUrl: null,
          endForecast: false,
        },
      });
    const forecast = sampleForecast();
    forecast.items.push(
      season('ongoing', 12, '2026-12-01T02:00:00Z'),
      season('upcoming', 13, '2026-12-15T02:00:00Z'),
    );
    const home = {
      birthdays: [],
      updateNews: { kr: [], jp: [] },
      mainStory: { kr: null, jp: null },
      campaigns: [],
      openOffers: [],
      openOffersTotal: 0,
    };
    stubFetch(json(forecast), { '/api/v1/home': () => Response.json(home) });
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    expect(container.querySelector('.future-card.is-arena')).toBeNull();
    expect(screen.queryAllByText(/전술 대회/)).toHaveLength(0);
    expect(screen.queryAllByText('다음 시즌까지')).toHaveLength(0);
    const bars = [...container.querySelectorAll('.future-bar')].map((bar) => bar.textContent);
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.some((text) => text?.includes('전술 대회'))).toBe(false);

    cleanup();
    openAt('/');
    render(<App />);
    const panel = await screen.findByRole('region', { name: '전술 대회' });
    // The running season only (design 81.2).
    const slots = within(panel).getAllByRole('listitem');
    expect(slots).toHaveLength(1);
    expect(slots[0].textContent).toContain('시즌 12');
  });

  // Spec 4.1 (user 2026-12-15 "1"): the home has the maintenance line, so the 미래시 draws no
  // maintenance row and no bar; the forecast still carries the items.
  it('draws no row and no bar for a maintenance window', async () => {
    const forecast = sampleForecast();
    forecast.items.push(
      item({
        group: 'ongoing',
        kind: 'maintenance',
        startsAt: '2026-12-04T00:00:00Z',
        endsAt: '2026-12-04T05:00:00Z',
      }),
      item({
        group: 'upcoming',
        kind: 'maintenance',
        startsAt: '2026-12-18T18:00:00Z',
        endsAt: '2026-12-18T23:00:00Z',
      }),
    );
    stubFetch(json(forecast));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    // "점검 후" on other rows stays; no row is the kind 점검.
    expect(screen.queryAllByText('점검', { exact: true })).toHaveLength(0);
    const bars = [...container.querySelectorAll('.future-bar')].map((bar) => bar.textContent);
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.some((text) => text?.includes('(점검'))).toBe(false);
  });

  it('shows the empty line when the only items are maintenance windows', async () => {
    const forecast = sampleForecast({ hiddenKinds: [] });
    forecast.items = [
      item({
        group: 'upcoming',
        kind: 'maintenance',
        startsAt: '2026-12-18T18:00:00Z',
        endsAt: '2026-12-18T23:00:00Z',
      }),
    ];
    stubFetch(json(forecast));
    render(<App />);
    expect(await screen.findByText('아직 보여 줄 일정이 없습니다.')).toBeTruthy();
  });

  it('draws one 8-week timeline above the list: its span, a keyboard stop (43.5 item 5)', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);

    const band = await screen.findByRole('region', { name: '8주 일정' });
    expect(container.querySelector('.future-tl-span')?.textContent).toBe('2026.11.30 ~ 2027.01.24');
    // Before the list, and the only timeline: no panel.
    const list = container.querySelector('.future-rows') as HTMLElement;
    expect(band.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll('.future-htl')).toHaveLength(1);
    expect(container.querySelector('.future-panel')).toBeNull();
    expect(
      [...band.querySelectorAll('.future-week-heads > span')].map((head) => head.textContent),
    ).toEqual([
      '11월11.30',
      '12월12.07',
      '12.14',
      '12.21',
      '12.28',
      '2027년01.04',
      '01.11',
      '01.18',
    ]);
    expect(band.tabIndex).toBe(0);
    // Each bar says its kind and dates in text, so the colour is not the only carrier.
    const bars = [...band.querySelectorAll('.future-bar')];
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(bar.textContent).toMatch(
        /\([^,()]+, \d{4}년 \d+월 \d+일( ~ (\d{4}년 )?\d+월 \d+일|부터)\)$/,
      );
    }
    // It began before the span: drawn from the first day, a hidden "‹" first, the real dates kept.
    expect(bars[0].textContent).toBe(
      '‹ 시험 이벤트 하나 (이벤트 복각, 2026년 11월 24일 ~ 12월 8일)',
    );
    expect(bars[0].className).toContain('is-before');
    expect(bars[0].querySelector('.future-bar-label > [aria-hidden="true"]')?.textContent).toBe(
      '‹ ',
    );
  });

  it('names the six lanes, the 모집 one empty, and keeps a pickup out of the timeline but in the list (2026-12-23, 2026-12-25)', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);

    const band = await screen.findByRole('region', { name: '8주 일정' });
    expect([...band.querySelectorAll('.future-lane-name')].map((name) => name.textContent)).toEqual(
      ['이벤트', '모집', '메인 스토리', '총력전·대결전', '종합전술시험', '제약해제결전'],
    );
    // No run in the 8 weeks: the 모집 lane still shows, empty (design's sheet, option 2).
    expect(band.querySelectorAll('.future-lane')[1].querySelector('.future-bar')).toBeNull();
    expect(band.querySelector('.future-bar.k-pickup')).toBeNull();
    expect(band.textContent).not.toContain('시험학생라');
    const list = container.querySelector('.future-rows') as HTMLElement;
    expect(list.querySelector('.future-row.k-pickup')?.textContent).toContain('시험학생라');
  });

  // Plan 4.8 and design's 리콜렉트 sheet: a run is its own row titled from its mode, tagged 픽업,
  // with the note and its candidates in the notice's order, each band the kind alone; and one bar
  // in the 8주 일정's 모집 lane (user 2026-12-25 "「모집」 줄 추가").
  it('draws a 리콜렉트 run as its own row and one bar in the 모집 lane', async () => {
    const forecast = sampleForecast();
    forecast.items = [
      item({
        kind: 'recollect',
        state: 'forecast',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: '2026-12-22T01:59:00Z',
        recollect: { mode: 'recollect' },
        students: [
          student(95, '후보학생나', { runType: 'rerun', kind: 'limited' }),
          student(94, '후보학생가', { runType: 'rerun', kind: 'fes' }),
        ],
      }),
    ];
    stubFetch(json(forecast));
    const { container } = render(<App />);

    const band = await screen.findByRole('region', { name: '8주 일정' });
    const row = container.querySelector('.future-rows .future-row.k-pickup') as HTMLElement;
    expect(row.querySelector('.future-kind')?.textContent).toContain('픽업');
    expect(row.querySelector('.future-name')?.textContent).toBe('리콜렉트 모집');
    expect(row.textContent).toContain('이 중 한 명을 골라 픽업합니다.');
    const portraits = [...row.querySelectorAll('.portrait')];
    expect(portraits.map((each) => each.textContent)).toEqual([
      expect.stringContaining('후보학생나'),
      expect.stringContaining('후보학생가'),
    ]);
    expect(portraits[0].textContent).toContain('한정');
    expect(portraits[1].textContent).toContain('페스');
    expect(row.textContent).not.toContain('복각');
    const lanes = band.querySelectorAll('.future-lane');
    const bars = lanes[1].querySelectorAll('.future-bar');
    expect(bars).toHaveLength(1);
    expect(bars[0].classList.contains('k-pickup')).toBe(true);
    expect(bars[0].classList.contains('is-forecast')).toBe(true);
    expect(bars[0].textContent).toContain('리콜렉트 모집');
    expect(
      [...lanes]
        .filter((lane) => lane !== lanes[1])
        .some((lane) => lane.querySelector('.future-bar')),
    ).toBe(false);
  });

  it('draws a main story as a mark read as its name and release day (2026-12-22)', async () => {
    const forecast = sampleForecast();
    forecast.items.push(
      item({
        group: 'upcoming',
        kind: 'main_story',
        startsAt: '2027-01-08T02:00:00Z',
        mainStory: { part: 2, volume: 'Vol.9 시험 편', chapter: 3, half: 'second' },
      }),
    );
    stubFetch(json(forecast));
    render(<App />);

    const band = await screen.findByRole('region', { name: '8주 일정' });
    // One mark: the sample's other main story came out before the span.
    const marks = band.querySelectorAll('.future-mark');
    expect(marks).toHaveLength(1);
    expect(band.querySelector('.future-bar.k-other')?.textContent ?? '').not.toContain('Vol.');
    const [mark] = marks;
    expect(mark.querySelector('.visually-hidden')?.textContent).toBe(
      '2부 Vol.9 시험 편 3장 후반, 2027년 1월 8일 공개',
    );
    const name = mark.querySelector('.future-mark-label');
    expect(name?.getAttribute('aria-hidden')).toBe('true');
    expect(name?.textContent).toBe('2부 Vol.9 시험 편 3장 후반');
  });

  it('says "아직 보여 줄 일정이 없습니다." with nothing to show, and draws no group', async () => {
    stubFetch(json(sampleForecast({ items: [], hiddenKinds: [] })));
    render(<App />);

    expect(await screen.findByText('아직 보여 줄 일정이 없습니다.')).toBeTruthy();
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
  });

  it('draws the hidden-kind lines alone', async () => {
    stubFetch(json(sampleForecast({ items: [], lastImportAt: null })));
    render(<App />);

    expect(await screen.findByText('종합전술시험: 일정 확인 중')).toBeTruthy();
    // No import applied the schedule yet: no status line.
    expect(screen.queryByText(/마지막 갱신/)).toBeNull();
  });

  it('says it is loading, then on a failure says so and loads again on request', async () => {
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? new Response('', { status: 500 }) : Response.json(sampleForecast()),
    );
    render(<App />);

    expect(within(screen.getByRole('main')).getByRole('status').textContent).toBe(
      '불러오는 중입니다.',
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      '미래시를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));

    expect(await screen.findByRole('region', { name: '진행 중' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([input]) => String(input) === '/api/v1/forecast'),
    ).toHaveLength(2);
  });
});
