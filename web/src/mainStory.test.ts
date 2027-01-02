import { describe, expect, it } from 'vitest';
import type { MainStory } from './api';
import {
  chapterAnchor,
  chapterDates,
  chapterLabel,
  halfLine,
  latestPart,
  mainStoryHref,
  mainStoryOpen,
  type StoryChapter,
  shownPart,
  targetOf,
  volumeSpan,
} from './mainStory';
import { SITE_NAV, type SiteNavGroup } from './siteNav';

const at = (day: string) => ({ startsAt: `${day}T02:00:00Z` });

function chapter(changes: Partial<StoryChapter> = {}): StoryChapter {
  return { chapter: 1, events: [], kr: at('2026-01-10'), jp: at('2025-06-01'), ...changes };
}

function story(volumes: [number, string, StoryChapter[]][]): MainStory {
  const parts = [...new Set(volumes.map(([part]) => part))];
  return {
    parts: parts.map((part) => ({
      part,
      volumes: volumes
        .filter(([each]) => each === part)
        .map(([, volume, chapters]) => ({ volume, chapters })),
    })),
  };
}

describe('the main story anchors (direction.md 91.1)', () => {
  it('writes a chapter as 「1장 전반」, 「1장 후반」 or 「2장」, and a prologue (0) not at all', () => {
    expect(chapterLabel({ chapter: 0, half: null })).toBe('');
    expect(chapterLabel({ chapter: 1, half: 'first' })).toBe('1장 전반');
    expect(chapterLabel({ chapter: 1, half: 'second' })).toBe('1장 후반');
    expect(chapterLabel({ chapter: 2, half: null })).toBe('2장');
  });

  it('names a chapter by 부, volume, number and half, and links to it', () => {
    expect(chapterAnchor({ part: 2, volume: 'Vol.2 시험 편', chapter: 1, half: 'first' })).toBe(
      'p2-Vol.2-시험-편-c1-first',
    );
    expect(chapterAnchor({ part: 1, volume: 'Ex. 시험 편', chapter: 3 })).toBe('p1-Ex.-시험-편-c3');
    expect(mainStoryHref({ part: 1, volume: 'Ex. 시험 편', chapter: 3 })).toBe(
      `/stories/main#${encodeURIComponent('p1-Ex.-시험-편-c3')}`,
    );
  });

  it('finds the hash: a half, or the 장 of a chapter linked without its half (91.4)', () => {
    const ids = new Set(['p2-Vol.1-c3', 'p2-Vol.1-c3-first', 'p2-Vol.1-c3-second']);
    expect(targetOf(ids, `#${encodeURIComponent('p2-Vol.1-c3-second')}`)).toBe(
      'p2-Vol.1-c3-second',
    );
    expect(targetOf(ids, '#p2-Vol.1-c3')).toBe('p2-Vol.1-c3');
    // No 부 heading is a target any more.
    expect(targetOf(ids, '#p2')).toBeNull();
    expect(targetOf(ids, '#nothing')).toBeNull();
    expect(targetOf(ids, '')).toBeNull();
    // A broken escape is no target, not a crash.
    expect(targetOf(ids, '#%E0%A4%A')).toBeNull();
  });
});

describe('the dates of a chapter row (direction.md 91.4, 102)', () => {
  it('writes Korea then Japan, and a Japan-only chapter as 예정 with its forecast or 미정 first', () => {
    expect(chapterDates(chapter())).toEqual({
      soon: false,
      korea: '한국 2026.01.10',
      japan: '일본 2025.06.01',
    });
    expect(chapterDates(chapter({ kr: null, krForecast: at('2027-01-20') }))).toEqual({
      soon: true,
      korea: '한국 예상 2027.01.20',
      japan: '일본 2025.06.01',
    });
    expect(chapterDates(chapter({ kr: null }))).toEqual({
      soon: true,
      korea: '한국 미정',
      japan: '일본 2025.06.01',
    });
    expect(chapterDates(chapter({ jp: null }))).toEqual({
      soon: false,
      korea: '한국 2026.01.10',
      japan: null,
    });
  });

  it('writes a half with its episodes, or the half alone while they are not known (91.4)', () => {
    expect(halfLine({ half: 'first', episodes: { from: 1, to: 10 } })).toBe('전반 1~10화');
    expect(halfLine({ half: 'second', episodes: { from: 11, to: 25 } })).toBe('후반 11~25화');
    expect(halfLine({ half: 'second', episodes: null })).toBe('후반');
  });

  it('spans a volume by its Korean dates, the end year only when it differs; Japan when only there', () => {
    const volume = (chapters: StoryChapter[]) => ({ volume: 'Vol.1', chapters });
    const span = (each: ReturnType<typeof volume>) => volumeSpan(each)?.text;
    expect(
      span(
        volume([chapter({ kr: at('2025-01-23') }), chapter({ chapter: 2, kr: at('2026-03-10') })]),
      ),
    ).toBe('한국 2025.01.23 ~ 2026.03.10');
    expect(
      span(
        volume([chapter({ kr: at('2026-01-23') }), chapter({ chapter: 2, kr: at('2026-03-10') })]),
      ),
    ).toBe('한국 2026.01.23 ~ 03.10');
    expect(span(volume([chapter()]))).toBe('한국 2026.01.10');
    expect(
      span(
        volume([chapter({ kr: null }), chapter({ chapter: 2, kr: null, jp: at('2025-09-01') })]),
      ),
    ).toBe('일본 2025.06.01 ~ 09.01');
    // A Japan-only chapter of a Korean volume adds no Japanese date to the span.
    expect(span(volume([chapter(), chapter({ chapter: 2, kr: null })]))).toBe('한국 2026.01.10');
  });
});

describe('the 부 the page opens on (direction.md 91.4)', () => {
  const now = new Date('2026-12-28T00:00:00Z');

  it('is the 부 of the last chapter whose date has come, Korean or else Japanese', () => {
    const page = story([
      [1, 'Vol.1', [chapter({ kr: at('2026-12-01') })]],
      [1, 'Vol.2', [chapter({ kr: null, jp: at('2026-12-15') })]],
      [
        2,
        'Vol.1',
        [
          chapter({ kr: at('2026-11-01') }),
          chapter({ chapter: 2, kr: null, jp: at('2026-12-10') }),
          // Announced in Korea for later, out in Japan on 12.20: its Japanese date counts.
          chapter({ chapter: 3, kr: at('2027-01-05'), jp: at('2026-12-20') }),
          // Still to come everywhere, only predicted in Korea: never counts.
          chapter({ chapter: 4, kr: null, jp: at('2027-02-01'), krForecast: at('2027-06-01') }),
        ],
      ],
    ]);
    expect(latestPart(page, now)).toBe(2);
    expect(
      latestPart(story([[1, 'Vol.1', [chapter({ kr: null, jp: at('2027-02-01') })]]]), now),
    ).toBeNull();
  });

  it('takes the later one in story order when two share a day', () => {
    const page = story([
      [1, 'Vol.1', [chapter({ kr: at('2026-01-10') })]],
      [2, 'Vol.1', [chapter({ kr: at('2026-01-10') })]],
    ]);
    expect(latestPart(page, now)).toBe(2);
  });

  it("opens the hash's 부, else ?part= when the page has it, else the newest, else the first", () => {
    const page = story([
      [1, 'Vol.1', [chapter({ kr: at('2026-01-10') })]],
      [2, 'Vol.1', [chapter({ kr: at('2026-02-10') })]],
    ]);
    expect(shownPart(page, 1, '2', now)).toBe(1);
    expect(shownPart(page, null, '1', now)).toBe(1);
    expect(shownPart(page, null, '3', now)).toBe(2);
    expect(shownPart(page, null, '1x', now)).toBe(2);
    expect(shownPart(page, null, null, now)).toBe(2);
    // Nothing out yet: the first 부.
    expect(shownPart(page, null, null, new Date('2025-01-01T00:00:00Z'))).toBe(1);
  });
});

describe('the hold (plan 2026-12-28 6.1)', () => {
  it('is open now, in beta, and closed whenever the menu item is 준비 중', () => {
    expect(mainStoryOpen()).toBe(true);
    const held: SiteNavGroup[] = SITE_NAV.map((group) => ({
      ...group,
      items: group.items.map((item) =>
        item.href === '/stories/main' ? { ...item, comingSoon: true, beta: undefined } : item,
      ),
    }));
    expect(mainStoryOpen(held)).toBe(false);
  });
});
