import type { MainStory, MainStoryChapter, MainStoryVolume } from './api';
import type { ChapterName } from './scheduleText';
import { SITE_NAV, type SiteNavGroup } from './siteNav';
import { dateRangeText, dateText } from './tactic/format';

// 메인 스토리 (`/stories/main`, direction.md 91, 91.1): the anchors of the page, its date lines and
// the 「최신 장으로」 target. Pure, so the tests check it by hand.

export const MAIN_STORY_PATH = '/stories/main';

/**
 * A chapter as the page reads it. shortcut: `jpDateUnofficial` (a Japanese date no official notice
 * gives; absent = official) is not in the generated types yet; the server field comes in the next
 * server PR, and this widening goes then.
 */
export type StoryChapter = MainStoryChapter & { jpDateUnofficial?: boolean };

/** A date line of a row; [unofficial] for a Japanese date no official notice gives (비공식). */
export type DateLine = { text: string; unofficial?: true };

/**
 * Whether the page is open to everyone: its menu item is no longer 준비 중. Until the past chapters
 * are entered it is held (plan 2026-12-28 6.1), and the home and event pages link to it only once
 * it opens.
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

/** A 부's anchor: its heading line. */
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
 * link) lands on its 전반. Null for none.
 */
export function targetOf(ids: ReadonlySet<string>, hash: string): string | null {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  if (!id) return null;
  if (ids.has(id)) return id;
  return ids.has(`${id}-first`) ? `${id}-first` : null;
}

/**
 * A row's date lines (91.1, 102): 「한국 2026.12.08」 and 「일본 2025.10.01」; a chapter with no
 * Korean entry is [soon] (예정) with 「한국 예상 …」 or 「한국 미정」 after its Japanese date.
 */
export function chapterDates(chapter: StoryChapter): { soon: boolean; lines: DateLine[] } {
  const lines: DateLine[] = [];
  if (chapter.kr) lines.push({ text: `한국 ${dateText(chapter.kr.startsAt)}` });
  if (chapter.jp)
    lines.push({
      text: `일본 ${dateText(chapter.jp.startsAt)}`,
      ...(chapter.jpDateUnofficial ? { unofficial: true as const } : {}),
    });
  const soon = !chapter.kr && !!chapter.jp;
  if (soon)
    lines.push({
      text: chapter.krForecast ? `한국 예상 ${dateText(chapter.krForecast.startsAt)}` : '한국 미정',
    });
  return { soon, lines };
}

/**
 * A volume's span (91.1): 「한국 2025.01.23 ~ 2026.03.10」 of its Korean dates; 「일본 …」 when it
 * has none, [unofficial] when either end is a Japanese date no official notice gives (91.2); no
 * forecast.
 */
export function volumeSpan(
  volume: Omit<MainStoryVolume, 'chapters'> & { chapters: StoryChapter[] },
): DateLine | null {
  for (const [server, name] of [
    ['kr', '한국'],
    ['jp', '일본'],
  ] as const) {
    const dated = volume.chapters
      .flatMap((chapter) => {
        const date = chapter[server];
        return date ? [{ at: date.startsAt, unofficial: chapter.jpDateUnofficial }] : [];
      })
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const first = dated.at(0);
    const last = dated.at(-1);
    if (!first || !last) continue;
    const text = `${name} ${dateRangeText(first.at, last.at)}`;
    return server === 'jp' && (first.unofficial || last.unofficial)
      ? { text, unofficial: true }
      : { text };
  }
  return null;
}

/**
 * 「최신 장으로」's chapter (91.1): the last one whose date has come, by its Korean date, or its
 * Japanese date while it is out only in Japan; a later one in story order wins a tie. Null when none.
 */
export function latestChapter(story: MainStory, now: Date): string | null {
  let best: { at: number; id: string } | null = null;
  for (const part of story.parts)
    for (const volume of part.volumes)
      for (const chapter of volume.chapters) {
        const at = [chapter.kr, chapter.jp]
          .map((date) => (date ? Date.parse(date.startsAt) : Number.NaN))
          .find((time) => time <= now.getTime());
        if (at === undefined || (best && at < best.at)) continue;
        best = { at, id: chapterAnchor({ ...chapter, part: part.part, volume: volume.volume }) };
      }
  return best?.id ?? null;
}
