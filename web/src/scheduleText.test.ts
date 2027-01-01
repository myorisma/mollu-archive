import { describe, expect, it } from 'vitest';
import type { ScheduleEntry, ScheduleNames } from './api';
import {
  COUPON_REASON_MESSAGES,
  entryText,
  errorLine,
  periodText,
  placeOf,
  timeText,
} from './scheduleText';

const NAMES: ScheduleNames = {
  students: [{ id: 10001, name: '시로코' }],
  bosses: [{ key: 'binah', name: '비나' }],
  events: [
    { id: 844, name: '테스트 이벤트' },
    { id: 845, name: null },
  ],
  multiFloorRaids: [{ id: 3, bossName: '층보스' }],
};

const START = '2026-01-02T15:00+09:00';
const END = '2026-01-16T10:59+09:00';

describe('placeOf', () => {
  it.each([
    ['', '초안 전체'],
    ['/sourceUrl', 'sourceUrl'],
    ['/entries', 'entries'],
    ['/entries/0', '항목 1'],
    ['/entries/2/studentIds/1', '항목 3 · studentIds[1]'],
    ['/entries/4/eventBound', '항목 5 · eventBound'],
    ['/coupons/0/rewards/1/amount', '쿠폰 1 · rewards[1].amount'],
    ['/gift', '접속 선물'],
    ['/gift/title', '접속 선물 · title'],
    ['/gift/rewards/0/amount', '접속 선물 · rewards[0].amount'],
  ])('%j reads as %s', (path, words) => {
    expect(placeOf(path)).toBe(words);
  });
});

describe('errorLine', () => {
  it('says where and why', () => {
    expect(errorLine({ reason: 'unknownStudent', path: '/entries/0/studentIds/0' })).toBe(
      '항목 1 · studentIds[0]: 없는 학생입니다.',
    );
  });

  it('tells how to clear a picture that is not an uploaded chapter key art', () => {
    expect(errorLine({ reason: 'unknownPicture', path: '/entries/0/pictureKey' })).toBe(
      '항목 1 · pictureKey: 올라간 장 그림이 아닙니다(예전 권 그림 포함). 초안에서 pictureKey 줄을 지우고 미리보기한 뒤 그림을 다시 골라 주세요.',
    );
  });

  it('says a coupon address only needs https, with no region', () => {
    expect(
      errorLine({ reason: 'invalidSourceUrl', path: '/sourceUrl' }, COUPON_REASON_MESSAGES),
    ).toBe('sourceUrl: 공지 주소는 https://로 시작해야 합니다.');
  });

  it('names the armor as 방어 타입', () => {
    expect(errorLine({ reason: 'detailsMismatch', path: '/entries/0' })).toBe(
      '항목 1: 기록에 있는 같은 번호와 종류·지형·방어 타입이 다릅니다.',
    );
  });
});

describe('timeText and periodText', () => {
  it('writes the Korean day from the text itself, with the weekday', () => {
    expect(timeText(START)).toBe('2026년 1월 2일 (금) 15:00');
    expect(timeText('2026-01-02T15:00:30+09:00')).toBe('2026년 1월 2일 (금) 15:00');
  });

  it('says "점검 후" and an open end', () => {
    const story: ScheduleEntry = {
      kind: 'main_story',
      startsAt: START,
      afterMaintenance: true,
      part: 2,
      volume: 'Vol.9',
      chapter: 1,
    };
    expect(periodText(story)).toBe('점검 후 2026년 1월 2일 (금) 15:00 ~ (종료 없음)');
    expect(periodText({ kind: 'other', startsAt: START, endsAt: END, label: 'x' })).toBe(
      '2026년 1월 2일 (금) 15:00 ~ 2026년 1월 16일 (금) 10:59',
    );
  });
});

describe('entryText', () => {
  it.each<[ScheduleEntry, string]>([
    [
      { kind: 'main_story', startsAt: START, part: 1, volume: 'Vol.9', chapter: 1 },
      '1부 Vol.9 1장',
    ],
    [
      {
        kind: 'main_story',
        startsAt: START,
        part: 2,
        volume: 'Ex. 가짜 편',
        chapter: 2,
        half: 'second',
        chapterTitle: '가짜 제목',
      },
      '2부 Ex. 가짜 편 2장 후반 “가짜 제목”',
    ],
    [
      {
        kind: 'main_story',
        startsAt: START,
        part: 2,
        volume: 'Ex. 가짜 편',
        chapter: 3,
        volumeOriginal: 'Ex.「仮」編',
      },
      '2부 Ex. 가짜 편 3장 · Ex.「仮」編 第3章',
    ],
    [
      {
        kind: 'main_story',
        startsAt: START,
        part: 2,
        volume: 'Ex. 가짜 편',
        chapter: 3,
        chapterTitleOriginal: '仮の題',
      },
      '2부 Ex. 가짜 편 3장 · 第3章「仮の題」',
    ],
    // A prologue is chapter 0, written with no number (main story plan 3).
    [
      { kind: 'main_story', startsAt: START, part: 1, volume: '프롤로그', chapter: 0 },
      '1부 프롤로그',
    ],
    [
      {
        kind: 'main_story',
        startsAt: START,
        part: 2,
        volume: '프롤로그',
        chapter: 0,
        volumeOriginal: '仮の序章',
        chapterTitleOriginal: '仮の題',
      },
      '2부 프롤로그 · 仮の序章「仮の題」',
    ],
    [
      { kind: 'event', startsAt: START, endsAt: END, eventId: 844, runType: 'rerun' },
      '테스트 이벤트 (844) · 복각',
    ],
    [
      { kind: 'event', startsAt: START, endsAt: END, eventId: 845, runType: 'first' },
      '이벤트 845 (845)',
    ],
    [{ kind: 'event', startsAt: START, runType: 'permanent' }, '(이벤트 번호 없음) · 상시 개방'],
    [
      { kind: 'total_assault', startsAt: START, endsAt: END, bossKey: 'binah', terrain: 'outdoor' },
      '비나 · 야외',
    ],
    [
      {
        kind: 'grand_assault',
        startsAt: START,
        endsAt: END,
        bossKey: 'unknown',
        terrain: 'street',
        armorTypes: ['light', 'heavy'],
      },
      'unknown · 시가지 · 경장, 중장',
    ],
    [
      {
        kind: 'time_attack',
        startsAt: START,
        endsAt: END,
        dungeonType: 'escort',
        terrain: 'indoor',
        armorTypes: ['special'],
      },
      '호위 · 실내 · 특수 · 번호 없음',
    ],
    [
      {
        kind: 'multi_floor_raid',
        startsAt: START,
        endsAt: END,
        multiFloorRaidId: 3,
        terrain: 'outdoor',
        armorTypes: ['heavy'],
      },
      '층보스 · 야외 · 중장 · 번호 3',
    ],
    [
      {
        kind: 'pickup',
        startsAt: START,
        endsAt: END,
        studentIds: [10001, 99999],
        runType: 'rerun',
        eventBound: true,
      },
      '시로코, 학생 99999 · 복각 · 이벤트와 같이',
    ],
    [
      {
        kind: 'recollect',
        startsAt: START,
        endsAt: END,
        mode: 'encore',
        studentIds: [99999, 10001],
      },
      '앙코르 · 학생 99999, 시로코',
    ],
    [{ kind: 'other', startsAt: START, endsAt: END, label: '출석 이벤트' }, '출석 이벤트'],
    [
      {
        kind: 'campaign',
        startsAt: START,
        endsAt: END,
        areas: ['bounty', 'scrimmage'],
        multiplier: 3,
      },
      '현상수배 / 학원교류회 · 3배',
    ],
    [
      { kind: 'campaign', startsAt: START, endsAt: END, areas: ['mission_normal'], multiplier: 2 },
      '임무(Normal) · 2배',
    ],
  ])('%j', (entry, words) => {
    expect(entryText(entry, NAMES)).toBe(words);
  });
});
