import { describe, expect, it } from 'vitest';
import { keepOrigin, statsBack, statsFrom, statsOrigin } from './statsOrigin';

// direction.md 88.19: 보스 통계's back link names the page of ours that opened it.
describe('the back link of 보스 통계', () => {
  const from = (pathname: string, search = '') => statsFrom({ pathname, search, key: 'k1' });

  it.each([
    ['/raids', '?content=total_assault', '시즌 정보', '/raids'],
    ['/bosses', '', '보스 정보', '/bosses'],
    ['/raids/binah', '?tab=rewards', '보스 정보', '/raids/binah'],
  ])('from %s%s reads 「‹ %s」 and opens %s as it was', (path, search, label, to) => {
    const back = statsBack(statsOrigin(from(path, search)));
    expect(back).toEqual({ label, path: to, entry: { path, search, key: 'k1' } });
  });

  it('reads 「‹ 시즌 정보」 to a bare /raids without a page of ours, or from another one', () => {
    const bare = { label: '시즌 정보', path: '/raids', entry: null };
    expect(statsBack(statsOrigin(null))).toEqual(bare);
    expect(statsBack(statsOrigin({ scrollOf: 'k0' }))).toEqual(bare);
    expect(statsBack(statsOrigin(from('/students')))).toEqual(bare);
  });

  it('hands the origin on, and nothing else', () => {
    expect(keepOrigin({ ...from('/bosses'), scrollOf: 'k0' })).toEqual(from('/bosses'));
    expect(keepOrigin(null)).toBeUndefined();
  });
});
