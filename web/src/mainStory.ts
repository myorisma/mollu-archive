import type { MainStory, MainStoryChapter, MainStoryVolume } from './api';
import type { ChapterName } from './scheduleText';
import { SITE_NAV, type SiteNavGroup } from './siteNav';
import { dateRangeText, dateText } from './tactic/format';

// 메인 스토리 (`/stories/main`, direction.md 91, 91.4): the anchors of the page, its date lines and
// the 부 it opens on. Pure, so the tests check it by hand.

export const MAIN_STORY_PATH = '/stories/main';

/** A chapter as the page reads it. */
export type StoryChapter = MainStoryChapter;

/** A date line of a volume. */
export type DateLine = { text: string };

/**
 * Whether the page is open to everyone: its menu item is not 준비 중. It was held until the past
 * chapters were entered (plan 2026-12-28 6.1); the home and event pages link to it only while open.
 */
export function mainStoryOpen(groups: readonly SiteNavGroup[] = SITE_NAV): boolean {
  const item = groups.flatMap((group) => group.items).find((each) => each.href === MAIN_STORY_PATH);
  return item !== undefined && !item.comingSoon;
}

/**
 * 「1장 전반」: a chapter's number and half, as the page and the event page's link write it; empty for
 * a prologue, chapter 0, which has no 「장」 (91.2).
 */
export function chapterLabel(name: Pick<ChapterName, 'chapter' | 'half'>): string {
  if (name.chapter === 0) return '';
  const half = name.half === 'first' ? ' 전반' : name.half === 'second' ? ' 후반' : '';
  return `${name.chapter}장${half}`;
}

/** A 부's heading id. */
export const partAnchor = (part: number) => `p${part}`;

/** A chapter row's anchor: "p2-Vol.2-오디세이아-편-c1-first" (spaces as "-"). */
export function chapterAnchor(name: ChapterName): string {
  const volume = name.volume.trim().replace(/\s+/g, '-');
  return `p${name.part}-${volume}-c${name.chapter}${name.half ? `-${name.half}` : ''}`;
}

/** The page at a chapter (the home's rows, the event page's link). */
export function mainStoryHref(name: ChapterName): string {
  return `${MAIN_STORY_PATH}#${encodeURIComponent(chapterAnchor(name))}`;
}

/**
 * The anchor in [ids] the address's [hash] names; a chapter linked without its half (an event's
 * link) names its 장's block (91.4). Null for none.
 */
export function targetOf(ids: ReadonlySet<string>, hash: string): string | null {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  return ids.has(id) ? id : null;
}

/**
 * A row's two date columns (91.4, 102): [korea] 「한국 2026.12.08」, or for a chapter with no Korean
 * entry ([soon], 예정) 「한국 예상 …」 or 「한국 미정」; [japan] 「일본 2025.10.01」. Null for none.
 */
export function chapterDates(chapter: StoryChapter): {
  soon: boolean;
  korea: string | null;
  japan: string | null;
} {
  const soon = !chapter.kr && !!chapter.jp;
  let korea: string | null = null;
  if (chapter.kr) korea = `한국 ${dateText(chapter.kr.startsAt)}`;
  else if (soon)
    korea = chapter.krForecast ? `한국 예상 ${dateText(chapter.krForecast.startsAt)}` : '한국 미정';
  return { soon, korea, japan: chapter.jp ? `일본 ${dateText(chapter.jp.startsAt)}` : null };
}

/** A half's line (91.4): 「전반 1~10화」, or 「전반」 alone while its episodes are not known. */
export function halfLine(chapter: Pick<StoryChapter, 'half' | 'episodes'>): string {
  const half = chapter.half === 'first' ? '전반' : chapter.half === 'second' ? '후반' : '';
  const range = chapter.episodes;
  return range ? `${half} ${range.from}~${range.to}화` : half;
}

/**
 * A volume's span (91.1): 「한국 2025.01.23 ~ 2026.03.10」 of its Korean dates; 「일본 …」 when it
 * has none; no forecast.
 */
export function volumeSpan(volume: MainStoryVolume): DateLine | null {
  for (const [server, name] of [
    ['kr', '한국'],
    ['jp', '일본'],
  ] as const) {
    const dated = volume.chapters
      .flatMap((chapter) => {
        const date = chapter[server];
        return date ? [date.startsAt] : [];
      })
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    const first = dated.at(0);
    const last = dated.at(-1);
    if (!first || !last) continue;
    return { text: `${name} ${dateRangeText(first, last)}` };
  }
  return null;
}

/**
 * The 부 of the newest chapter out (91.4): the last one whose date has come, by its Korean date, or
 * its Japanese date while it is out only in Japan; a later one in story order wins a tie. Null when
 * none.
 */
export function latestPart(story: MainStory, now: Date): number | null {
  let best: { at: number; part: number } | null = null;
  for (const part of story.parts)
    for (const volume of part.volumes)
      for (const chapter of volume.chapters) {
        const at = [chapter.kr, chapter.jp]
          .map((date) => (date ? Date.parse(date.startsAt) : Number.NaN))
          .find((time) => time <= now.getTime());
        if (at === undefined || (best && at < best.at)) continue;
        best = { at, part: part.part };
      }
  return best?.part ?? null;
}

/**
 * The 부 the page shows (91.4), in this order: the one of the chapter the hash names ([landedPart]);
 * else [param] (`?part=`) when the page has that 부; else the newest chapter's; else the first.
 */
export function shownPart(
  story: MainStory,
  landedPart: number | null,
  param: string | null,
  now: Date,
): number | null {
  const parts = story.parts.map((part) => part.part);
  if (landedPart !== null) return landedPart;
  const asked = param !== null && /^\d+$/.test(param) ? Number(param) : null;
  if (asked !== null && parts.includes(asked)) return asked;
  return latestPart(story, now) ?? parts[0] ?? null;
}
