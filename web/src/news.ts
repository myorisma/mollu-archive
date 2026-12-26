/**
 * 몰루 아카이브 소식 (home plan 5.2, spec 7): our notices and patch notes, one JSON file per entry
 * under `content/news/`, bundled by the build (no request). The file name without `.json` is the
 * entry's anchor on `/news`.
 */
export const NEWS_PATH = '/news';
export const NEWS_TITLE = '몰루 아카이브 소식';

/** A headed list: a patch note's fixed groups, or a notice's own (`groups`, after its body). */
type NewsGroup = { name: string; lines: string[] };

type NewsFile =
  | { kind: 'notice' | 'update'; date: string; title: string; body: string[]; groups?: NewsGroup[] }
  | {
      kind: 'patch';
      date: string;
      title: string;
      added?: string[];
      changed?: string[];
      fixed?: string[];
    };

export type NewsEntry = NewsFile & { id: string };

/** A patch note's groups in their order (5.2); an empty group is left out. */
export const PATCH_GROUPS = [
  ['added', '새로 생긴 것'],
  ['changed', '바뀐 것'],
  ['fixed', '고친 것'],
] as const;

export function patchGroups(entry: NewsEntry): NewsGroup[] {
  if (entry.kind !== 'patch') return [];
  return PATCH_GROUPS.map(([key, name]) => ({ name, lines: entry[key] ?? [] })).filter(
    (group) => group.lines.length > 0,
  );
}

/** The home line's text (design 50.5): a notice's title, a patch note's group counts. */
export function newsLine(entry: NewsEntry): string {
  if (entry.kind !== 'patch') return entry.title;
  return patchGroups(entry)
    .map((group) => `${group.name} ${group.lines.length}`)
    .join(' · ');
}

export const KIND_LABEL = { notice: '공지', update: '업데이트', patch: '패치 노트' } as const;

/** The kind tag's props (direction.md 69): 업데이트 info with the up glyph, the rest muted, all soft s. */
export const KIND_TAG = {
  notice: { tone: 'muted' },
  patch: { tone: 'muted' },
  update: { tone: 'info', glyph: 'up' },
} as const;

/** "12월 19일" from "2026-12-19". */
export function newsDay(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}월 ${day}일`;
}

/** The files by path, newest date first; on the same date the later file name first. */
export function sortNews(files: Record<string, NewsFile>): NewsEntry[] {
  return Object.entries(files)
    .map(([path, file]) => ({
      ...file,
      id: path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

export const NEWS = sortNews(
  import.meta.glob<NewsFile>('./content/news/*.json', { eager: true, import: 'default' }),
);
