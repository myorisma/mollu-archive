import { describe, expect, it } from 'vitest';
import { homeBirthdays } from './forecast';

const birthday = (id: number, day: number, name = `학생${id}`) => ({
  id,
  name,
  month: 12,
  day,
  collectionUrl: null,
  imageUrl: null,
});

describe('이번 달 생일 (direction.md 50.5, home plan 4)', () => {
  // 12월 16일 12:00 in Korea.
  const now = new Date('2026-12-16T03:00:00Z');

  it('lists the month in calendar order by day then ID, past days kept in place', () => {
    const list = homeBirthdays(
      [birthday(5, 3), birthday(4, 19), birthday(3, 16), birthday(2, 19), birthday(1, 1)],
      now,
    );
    expect(list.map((each) => [each.id, each.mark, each.past])).toEqual([
      [1, '12월 1일', true],
      [5, '12월 3일', true],
      [3, '오늘', false],
      [2, 'D-3', false],
      [4, 'D-3', false],
    ]);
  });

  it('reads the day in Korea, not by the browser clock', () => {
    // 12월 16일 23:30 UTC is 12월 17일 08:30 in Korea.
    const late = new Date('2026-12-16T23:30:00Z');
    expect(
      homeBirthdays([birthday(1, 17), birthday(2, 16)], late).map((each) => each.mark),
    ).toEqual(['12월 16일', '오늘']);
  });
});
