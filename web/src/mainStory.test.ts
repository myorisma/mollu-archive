import { describe, expect, it } from 'vitest';
import type { MainStory } from './api';
import {
  chapterAnchor,
  chapterDates,
  chapterLabel,
  latestChapter,
  mainStoryHref,
  mainStoryOpen,
  type StoryChapter,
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

  it('finds the hash, a 부, or the 전반 of a chapter linked without its half', () => {
    const ids = new Set(['p1', 'p2', 'p2-Vol.1-c3-first', 'p2-Vol.1-c3-second']);
    expect(targetOf(ids, `#${encodeURIComponent('p2-Vol.1-c3-second')}`)).toBe(
      'p2-Vol.1-c3-second',
    );
    expect(targetOf(ids, '#p2-Vol.1-c3')).toBe('p2-Vol.1-c3-first');
    expect(targetOf(ids, '#p1')).toBe('p1');
    expect(targetOf(ids, '#nothing')).toBeNull();
    expect(targetOf(ids, '')).toBeNull();
    // A broken escape is no target, not a crash.
    expect(targetOf(ids, '#%E0%A4%A')).toBeNull();
  });
});

describe('the dates of a chapter row (direction.md 91.1, 102)', () => {
  it('writes both servers, and a Japan-only chapter as 예정 with its forecast or 미정', () => {
    expect(chapterDates(chapter())).toEqual({
      soon: false,
      lines: [{ text: '한국 2026.01.10' }, { text: '일본 2025.06.01' }],
    });
    expect(chapterDates(chapter({ kr: null, krForecast: at('2027-01-20') }))).toEqual({
      soon: true,
      lines: [{ text: '일본 2025.06.01' }, { text: '한국 예상 2027.01.20' }],
    });
    expect(chapterDates(chapter({ kr: null }))).toEqual({
      soon: true,
      lines: [{ text: '일본 2025.06.01' }, { text: '한국 미정' }],
    });
    expect(chapterDates(chapter({ jp: null }))).toEqual({
      soon: false,
      lines: [{ text: '한국 2026.01.10' }],
    });
  });

  it('marks a Japanese date no official notice gives, and only that line', () => {
    expect(chapterDates(chapter({ jpDateUnofficial: true }))).toEqual({
      soon: false,
      lines: [{ text: '한국 2026.01.10' }, { text: '일본 2025.06.01', unofficial: true }],
    });
    // The flag without a Japanese date marks nothing.
    expect(chapterDates(chapter({ jp: null, jpDateUnofficial: true })).lines).toEqual([
      { text: '한국 2026.01.10' },
    ]);
  });

  it('tags a Japanese span whose end is unofficial, never a Korean one (91.2)', () => {
    const volume = (chapters: StoryChapter[]) => ({ volume: 'Vol.1', chapters });
    const japan = (unofficial: [boolean, boolean, boolean]) =>
      volume(
        unofficial.map((each, i) =>
          chapter({
            chapter: i + 1,
            kr: null,
            jp: at(`2025-0${i + 6}-01`),
            jpDateUnofficial: each,
          }),
        ),
      );
    expect(volumeSpan(japan([false, false, true]))).toEqual({
      text: '일본 2025.06.01 ~ 08.01',
      unofficial: true,
    });
    expect(volumeSpan(japan([true, false, false]))?.unofficial).toBe(true);
    // Only the two ends count.
    expect(volumeSpan(japan([false, true, false]))).toEqual({ text: '일본 2025.06.01 ~ 08.01' });
    expect(volumeSpan(volume([chapter({ jpDateUnofficial: true })]))).toEqual({
      text: '한국 2026.01.10',
    });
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

describe('「최신 장으로」 (direction.md 91.1)', () => {
  const now = new Date('2026-12-28T00:00:00Z');

  it('goes to the last chapter whose date has come, Korean or else Japanese', () => {
    const page = story([
      [1, 'Vol.1', [chapter({ kr: at('2026-12-01') })]],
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
    expect(latestChapter(page, now)).toBe('p2-Vol.1-c3');
    expect(
      latestChapter(story([[1, 'Vol.1', [chapter({ kr: null, jp: at('2027-02-01') })]]]), now),
    ).toBeNull();
  });

  it('takes the later one in story order when two share a day', () => {
    const page = story([
      [
        1,
        'Vol.1',
        [chapter({ kr: at('2026-01-10') }), chapter({ chapter: 2, kr: at('2026-01-10') })],
      ],
    ]);
    expect(latestChapter(page, now)).toBe('p1-Vol.1-c2');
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
