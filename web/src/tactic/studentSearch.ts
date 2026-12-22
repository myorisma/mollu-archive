/**
 * The name search of the student picker (direction.md 5.8 "학생 고르기 창(검색)", "맞추는 법"과
 * "순서와 상한"). A name matches when the query is inside it, both without spaces, brackets and
 * "*" ("시로코수영복" finds "시로코(수영복)"). A Hangul initial consonant in the query stands for
 * any syllable that starts with it ("ㅅㄹㅋ" finds 시로코, "히ㄴ" finds 히나). When the query's
 * last syllable has a final consonant, that consonant is also tried as the next syllable's
 * initial: the input method shows "실" for a moment while "시로" is typed, and the results should
 * not blink out then.
 *
 * Step 11f (direction.md 22절): a costume student "호시노(수영복)" is also matched as
 * "수영복호시노", so the two words may come in either order, and every student is also found by
 * its aliases (`GET /students` `aliases`) the same way. The names that start with the query come
 * first, then the names that hold it (the swapped form too), then the students found by an alias
 * only, each part in 가나다 order.
 */

const SYLLABLE_FIRST = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const MEDIALS = 21;
const FINALS = 28;

/** The initial consonants in syllable order, as compatibility jamo (what a keyboard types). */
const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

/**
 * Each final consonant (1..27) as what stays in the syllable and what moves to the next one when
 * the syllable is split: a single final moves whole, a double one leaves its first half
 * ("닭" → "달" + "ㄱ"). The first number is the final index that stays.
 */
const FINAL_SPLITS: readonly (readonly [number, string])[] = [
  [0, ''],
  [0, 'ㄱ'],
  [0, 'ㄲ'],
  [1, 'ㅅ'],
  [0, 'ㄴ'],
  [4, 'ㅈ'],
  [4, 'ㅎ'],
  [0, 'ㄷ'],
  [0, 'ㄹ'],
  [8, 'ㄱ'],
  [8, 'ㅁ'],
  [8, 'ㅂ'],
  [8, 'ㅅ'],
  [8, 'ㅌ'],
  [8, 'ㅍ'],
  [8, 'ㅎ'],
  [0, 'ㅁ'],
  [0, 'ㅂ'],
  [17, 'ㅅ'],
  [0, 'ㅅ'],
  [0, 'ㅆ'],
  [0, 'ㅇ'],
  [0, 'ㅈ'],
  [0, 'ㅊ'],
  [0, 'ㅋ'],
  [0, 'ㅌ'],
  [0, 'ㅍ'],
  [0, 'ㅎ'],
];

/** The text as the search compares it: no spaces, brackets or "*", composed, lower case. */
export function searchText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\s()（）*]/g, '')
    .toLowerCase();
}

function syllableIndex(char: string): number | null {
  const code = char.charCodeAt(0);
  return code >= SYLLABLE_FIRST && code <= SYLLABLE_LAST ? code - SYLLABLE_FIRST : null;
}

/** Whether one character of the query stands for one character of the name. */
function charMatches(query: string, name: string): boolean {
  if (query === name) return true;
  const initial = INITIALS.indexOf(query);
  if (initial < 0) return false;
  const index = syllableIndex(name);
  return index !== null && Math.floor(index / (MEDIALS * FINALS)) === initial;
}

/** The query's variants: itself, and with its last syllable's final moved on, when it has one. */
function variants(query: string): string[] {
  const chars = Array.from(query);
  const last = chars.at(-1);
  const index = last === undefined ? null : syllableIndex(last);
  if (index === null || index % FINALS === 0) return [query];
  const [stays, moves] = FINAL_SPLITS[index % FINALS];
  const bare = String.fromCharCode(SYLLABLE_FIRST + index - (index % FINALS) + stays);
  return [query, [...chars.slice(0, -1), bare, moves].join('')];
}

/** Where [query] (already search text) first stands in [name] (search text), or -1. */
function find(name: readonly string[], query: readonly string[]): number {
  for (let start = 0; start + query.length <= name.length; start++) {
    if (query.every((char, at) => charMatches(char, name[start + at]))) return start;
  }
  return -1;
}

type Match = 'start' | 'inside' | null;

/** How [key] (already search text) matches [needle] (search text, not empty). */
function matchKey(key: string, needle: string): Match {
  const hay = Array.from(key);
  let best: Match = null;
  for (const each of variants(needle)) {
    const at = find(hay, Array.from(each));
    if (at === 0) return 'start';
    if (at > 0) best = 'inside';
  }
  return best;
}

/** How [name] matches [query]: from its start, inside it, or not at all (an empty query too). */
export function matchName(name: string, query: string): Match {
  const needle = searchText(query);
  return needle === '' ? null : matchKey(searchText(name), needle);
}

/** What the search needs of a student: its name and, when it has any, its aliases. */
export type Searchable = { name: string; aliases?: readonly string[] };

/**
 * One text a student is found by, as search text: the name, the name with the costume first
 * ("수영복호시노" for "호시노(수영복)"), or an alias, which keeps how it is written for the row.
 */
export type SearchKey =
  | { kind: 'name'; text: string }
  | { kind: 'swapped'; text: string }
  | { kind: 'alias'; text: string; alias: string };

/** A costume student's name, "이름(옷 이름)", with both kinds of brackets. */
const COSTUME_NAME = /^(.+)[(（](.+)[)）]$/;

/** A costume student's name with the costume first, "수영복 호시노"; null for another name. */
export function costumeFirst(name: string): string | null {
  const costume = COSTUME_NAME.exec(name.trim());
  return costume ? `${costume[2]} ${costume[1]}` : null;
}

/**
 * The texts a student is found by, the one place to add more: its name, the swapped name of a
 * costume student, then its aliases. Keys that come out the same are kept once.
 */
export function searchKeys(student: Searchable): SearchKey[] {
  const name = searchText(student.name);
  const keys: SearchKey[] = [{ kind: 'name', text: name }];
  const seen = new Set([name]);
  const costume = costumeFirst(student.name);
  if (costume !== null) {
    const swapped = searchText(costume);
    if (swapped !== '' && !seen.has(swapped)) {
      keys.push({ kind: 'swapped', text: swapped });
      seen.add(swapped);
    }
  }
  for (const alias of student.aliases ?? []) {
    const text = searchText(alias);
    if (text === '' || seen.has(text)) continue;
    keys.push({ kind: 'alias', text, alias });
    seen.add(text);
  }
  return keys;
}

/**
 * How [student] matches [query], which orders it: its name from the start, its name somewhere
 * (the swapped name anywhere included), an alias only, or not at all.
 */
export type StudentMatch = 'start' | 'inside' | 'alias' | null;

export function matchStudent(student: Searchable, query: string): StudentMatch {
  const needle = searchText(query);
  if (needle === '') return null;
  let best: StudentMatch = null;
  for (const key of searchKeys(student)) {
    const match = matchKey(key.text, needle);
    if (match === null) continue;
    if (key.kind === 'name' && match === 'start') return 'start';
    if (key.kind !== 'alias') best = 'inside';
    else best = best ?? 'alias';
  }
  return best;
}

/**
 * The alias a row shows when [student] is found by an alias only (direction.md 22절 "맞은 별칭
 * 보이기"): of the aliases that match, one that starts with the query, then the shortest. Null
 * when the name matches, or nothing does.
 */
export function matchedAlias(student: Searchable, query: string): string | null {
  if (matchStudent(student, query) !== 'alias') return null;
  const needle = searchText(query);
  let best: { alias: string; start: boolean; length: number } | null = null;
  for (const key of searchKeys(student)) {
    if (key.kind !== 'alias') continue;
    const match = matchKey(key.text, needle);
    if (match === null) continue;
    const each = { alias: key.alias, start: match === 'start', length: key.text.length };
    if (
      best === null ||
      (each.start && !best.start) ||
      (each.start === best.start && each.length < best.length)
    ) {
      best = each;
    }
  }
  return best?.alias ?? null;
}

const collator = new Intl.Collator('ko');

/**
 * The [items] whose students ([studentOf]) match [query]: those whose name starts with it first,
 * then those whose name holds it, then those found by an alias only, each part in 가나다 order of
 * the name. An empty query (or one of spaces and brackets only) finds nothing.
 */
export function searchStudents<T>(
  items: readonly T[],
  query: string,
  studentOf: (item: T) => Searchable,
): T[] {
  const start: T[] = [];
  const inside: T[] = [];
  const alias: T[] = [];
  for (const item of items) {
    const match = matchStudent(studentOf(item), query);
    if (match === 'start') start.push(item);
    else if (match === 'inside') inside.push(item);
    else if (match === 'alias') alias.push(item);
  }
  const order = (a: T, b: T) => collator.compare(studentOf(a).name, studentOf(b).name);
  return [...start.sort(order), ...inside.sort(order), ...alias.sort(order)];
}

/** How many found students the picker draws (direction.md 5.8 "순서와 상한"). */
export const SEARCH_LIMIT = 20;
