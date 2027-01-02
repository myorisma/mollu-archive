import { describe, expect, it } from 'vitest';
import { conditionsFromSearch } from './conditions';

describe('conditionsFromSearch', () => {
  it('reads the conditions 보스 통계 writes, leaving out what is not a choice', () => {
    expect(
      conditionsFromSearch(
        '?boss=binah&content=grand_assault&terrain=street&armorType=light&difficulty=torment',
      ),
    ).toEqual({
      bossKey: 'binah',
      content: 'grand_assault',
      terrain: 'street',
      armorType: 'light',
      difficulty: 'torment',
    });
    expect(conditionsFromSearch('?content=x&terrain=moon&difficulty=easy')).toEqual({});
    expect(conditionsFromSearch('')).toEqual({});
  });
});
