import { moved } from './edit';

// The editor's names for its parties while it is open. The document has no party id (spec 6.3),
// and a party's place changes when one before it is removed or when parties are moved: what the
// screen holds for a party (its folded "학생 상세 스펙", its panel's own state) follows its key, not
// its place.

/** [keys] with one key for each of [count] parties: kept from the front, new ones at the end. */
export function fitPartyKeys(
  keys: readonly string[],
  count: number,
  mint: () => string,
): readonly string[] {
  if (keys.length === count) return keys;
  if (keys.length > count) return keys.slice(0, count);
  return [...keys, ...Array.from({ length: count - keys.length }, mint)];
}

/** The keys after the party at [index] is removed: the ones after it move up with their parties. */
export function removePartyKey(keys: readonly string[], index: number): readonly string[] {
  if (index < 0 || index >= keys.length) return keys;
  return keys.filter((_, at) => at !== index);
}

/** The keys after the party at [from] moves to [to], as `moveParty` moves the parties. */
export function movePartyKey(keys: readonly string[], from: number, to: number): readonly string[] {
  return moved(keys, from, to);
}
