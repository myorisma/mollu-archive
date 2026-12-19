import { describe, expect, it } from 'vitest';
import type { HomeUpdateNote } from './api';
import { homeBirthdays, updateNote } from './forecast';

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

  it('puts the upcoming first by day then ID, today as 오늘, then the past by day', () => {
    const list = homeBirthdays(
      [birthday(5, 3), birthday(4, 19), birthday(3, 16), birthday(2, 19), birthday(1, 1)],
      now,
    );
    expect(list.map((each) => [each.id, each.mark, each.past])).toEqual([
      [3, '오늘', false],
      [2, 'D-3', false],
      [4, 'D-3', false],
      [1, '12월 1일', true],
      [5, '12월 3일', true],
    ]);
  });

  it('reads the day in Korea, not by the browser clock', () => {
    // 12월 16일 23:30 UTC is 12월 17일 08:30 in Korea.
    const late = new Date('2026-12-16T23:30:00Z');
    expect(
      homeBirthdays([birthday(1, 17), birthday(2, 16)], late).map((each) => each.mark),
    ).toEqual(['오늘', '12월 16일']);
  });
});

const names = {
  bosses: [{ key: 'peroro', name: '페로로지라' }],
  events: [{ id: 861, name: '시험 이벤트' }],
  multiFloorRaids: [{ id: 3, bossName: '시험레이드' }],
  students: [
    { id: 10, name: '가나' },
    { id: 11, name: '다라(수영복)' },
  ],
};

const note = (entries: HomeUpdateNote['entries']): HomeUpdateNote => ({
  noticeDate: '2026-12-08',
  sourceUrl: 'https://example.com/notice/1',
  names,
  entries,
});

const base = { startsAt: '2026-12-08T11:00:00+09:00', endsAt: '2026-12-22T03:59:00+09:00' };

describe('게임 업데이트 노트 (direction.md 50.5, home plan 5.1)', () => {
  const now = new Date('2026-12-16T03:00:00Z');

  it('puts the maintenance window first, then a line per entry with its names and period', () => {
    const view = updateNote(
      note([
        { ...base, kind: 'event', eventId: 861, runType: 'first' } as never,
        { ...base, kind: 'pickup', studentIds: [10, 11], runType: 'first' } as never,
        {
          kind: 'maintenance',
          startsAt: '2026-12-08T03:00:00+09:00',
          endsAt: '2026-12-08T08:00:00+09:00',
        } as never,
        { ...base, kind: 'total_assault', bossKey: 'peroro', terrain: 'indoor' } as never,
        { ...base, kind: 'other', label: '시험 행사' } as never,
      ]),
      now,
    );
    expect(view.date).toBe('12월 8일');
    expect(view.maintenance).toEqual(['점검 12월 8일 03:00 ~ 08:00']);
    expect(view.lines).toEqual([
      '이벤트 시험 이벤트 · 12월 8일 ~ 12월 22일',
      '픽업 가나, 다라(수영복) · 12월 8일 ~ 12월 22일',
      '총력전 페로로지라 실내 · 12월 8일 ~ 12월 22일',
      // 50.5: an 기타 entry is its own label, no kind word.
      '시험 행사 · 12월 8일 ~ 12월 22일',
    ]);
  });

  it('has no maintenance line for a notice without one, and says 부터 without an end', () => {
    const view = updateNote(
      note([
        {
          kind: 'main_story',
          part: 1,
          volume: 'Vol.F',
          chapter: 3,
          startsAt: '2026-12-08T11:00:00+09:00',
        } as never,
      ]),
      now,
    );
    expect(view.maintenance).toEqual([]);
    expect(view.lines).toEqual(['메인 스토리 1부 Vol.F 3장 · 12월 8일부터']);
  });
});
