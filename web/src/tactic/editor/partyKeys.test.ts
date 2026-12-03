import { describe, expect, it } from 'vitest';
import { fitPartyKeys, movePartyKey, removePartyKey } from './partyKeys';

describe('the party keys', () => {
  const mint = () => {
    let count = 0;
    return () => `new-${++count}`;
  };

  it('keep the keys from the front and mint the rest, or keep the same list', () => {
    const keys = ['a', 'b'];
    expect(fitPartyKeys(keys, 2, mint())).toBe(keys);
    expect(fitPartyKeys(keys, 4, mint())).toEqual(['a', 'b', 'new-1', 'new-2']);
    expect(fitPartyKeys(keys, 1, mint())).toEqual(['a']);
    expect(fitPartyKeys([], 0, mint())).toEqual([]);
  });

  it('move up after a removed party, and stay the same for a place out of range', () => {
    const keys = ['a', 'b', 'c'];
    expect(removePartyKey(keys, 0)).toEqual(['b', 'c']);
    expect(removePartyKey(keys, 1)).toEqual(['a', 'c']);
    expect(removePartyKey(keys, 3)).toBe(keys);
  });

  it('go with a moved party', () => {
    const keys = ['a', 'b', 'c'];
    expect(movePartyKey(keys, 2, 0)).toEqual(['c', 'a', 'b']);
    expect(movePartyKey(keys, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(movePartyKey(keys, 0, 3)).toBe(keys);
  });
});
