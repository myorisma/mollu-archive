import type { Party, StartHp, Timing } from '../api';

// How the read screen writes the values of a tactic (plan step 7, section 3.4).

/**
 * What the timing band shows: the cost as JavaScript writes the number (the JSON's 6.50 arrives as
 * 6.5, spec 6.3), the time remaining as it was typed, the word of the two kinds without a value
 * ("Auto", "즉시", plan step 8, section 3.7), nothing for no timing. The band draws them all alike,
 * slanted on the sky band: a number or a short tag (direction.md 3.4).
 */
export function timingText(timing: Timing): string | null {
  switch (timing.type) {
    case 'cost':
      return String(timing.value);
    case 'timeRemaining':
      return timing.value;
    // The two kinds of step 8 (spec 6.3, provisional until the editor has been tried).
    case 'auto':
      return 'Auto';
    case 'immediate':
      return '즉시';
    case 'none':
      return null;
  }
}

/** "mm:ss.SSS" as spec 6.5 allows it, read as minutes and (fractional) seconds. */
const TIME_REMAINING = /^(\d{2}):(\d{2}\.\d{3})$/;

/**
 * The band's name for a screen reader, one piece (direction.md 3.4, 5.5): the meaning first, then
 * the letters the band shows, so a person who presses by voice can say what they see (WCAG 2.5.3).
 * Milliseconds read as a fraction of a second: "01:29.500" is "1분 29.5초".
 */
export function timingLabel(timing: Timing): string {
  switch (timing.type) {
    case 'cost':
      return `코스트 ${String(timing.value)}`;
    case 'timeRemaining': {
      const match = TIME_REMAINING.exec(timing.value);
      if (!match) return `남은 시간 ${timing.value}`;
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const spoken =
        minutes === 0
          ? `${seconds}초`
          : seconds === 0
            ? `${minutes}분`
            : `${minutes}분 ${seconds}초`;
      return `남은 시간 ${spoken}, ${timing.value}`;
    }
    case 'auto':
      return 'Auto, 자동 전투에 맡김';
    case 'immediate':
      return '즉시, 앞 카드 바로 뒤';
    case 'none':
      return '시점 없음';
  }
}

/**
 * The boss's HP when the party goes in (spec 6.3): "111줄/1000만", or only the half that is
 * there ("111줄", "1000만"). Null when neither is.
 */
export function startHpText(hp: StartHp): string | null {
  const parts = [
    hp.bars == null ? null : `${hp.bars}줄`,
    hp.man == null ? null : `${hp.man}만`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join('/');
}

/** A party's default name by its place: the first party is "파티1" (plan 3.2d). */
export function defaultPartyName(index: number): string {
  return `파티${index + 1}`;
}

/** The party's own name, or its default name for one with none (or an empty one). */
export function partyName(party: Pick<Party, 'name'>, index: number): string {
  return party.name || defaultPartyName(index);
}

const DATE = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Seoul',
});

/**
 * A day by Korea's calendar, written with dots: "2026.11.28", the service's one day form
 * (direction.md 102). [withYear] false gives "11.28", for a row under a head that names the year.
 */
export function dateText(time: string | number, withYear = true): string {
  const parts = Object.fromEntries(
    DATE.formatToParts(new Date(time)).map((part) => [part.type, part.value]),
  );
  return `${withYear ? `${parts.year}.` : ''}${parts.month}.${parts.day}`;
}

/**
 * A period (direction.md 102): "2026.12.22 ~ 12.29", the end's year only when it differs
 * ("2026.12.29 ~ 2027.01.05"); one day for the same Korean day; "2026.12.22 ~" with no end.
 * [withYear] as [dateText], for the start.
 */
export function dateRangeText(
  start: string | number,
  end: string | number | null,
  withYear = true,
): string {
  const head = dateText(start, withYear);
  if (end === null) return `${head} ~`;
  const [from, to] = [dateText(start), dateText(end)];
  if (from === to) return head;
  return `${head} ~ ${dateText(end, from.slice(0, 4) !== to.slice(0, 4))}`;
}

const SEOUL_PARTS = new Intl.DateTimeFormat('en-US', {
  month: 'numeric',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Seoul',
});

function seoulParts(date: Date): Record<string, string> {
  return Object.fromEntries(SEOUL_PARTS.formatToParts(date).map((each) => [each.type, each.value]));
}

/** A short time in Korea, "12.14 14:30" (`M.D HH:mm`, the admin's report list, direction.md 59.2). */
export function shortClockText(iso: string): string {
  const at = seoulParts(new Date(iso));
  return `${at.month}.${at.day} ${at.hour}:${at.minute}`;
}

/** A day by Korea's calendar as month and day, "12.1" (design standard 59.4). */
export function monthDayText(iso: string): string {
  const at = seoulParts(new Date(iso));
  return `${at.month}.${at.day}`;
}

/**
 * A time of day as the editor writes it (direction.md 5.8): "14:05" for today, else with the day,
 * "11월 27일 14:05", and with the year first for another year, "2025년 11월 27일 14:05". Korea's
 * clock and days, as [dateText].
 */
export function clockText(iso: string, now: Date = new Date()): string {
  const at = seoulParts(new Date(iso));
  const today = seoulParts(now);
  const time = `${at.hour}:${at.minute}`;
  if (at.year !== today.year) return `${at.year}년 ${at.month}월 ${at.day}일 ${time}`;
  const sameDay = at.month === today.month && at.day === today.day;
  return sameDay ? time : `${at.month}월 ${at.day}일 ${time}`;
}

/**
 * The time in the editor's draft notice (direction.md 5.8 "Draft notice"): as [clockText], but
 * today is said, "오늘 19:33".
 */
export function noticeClockText(iso: string, now: Date = new Date()): string {
  const text = clockText(iso, now);
  return text.includes('일 ') ? text : `오늘 ${text}`;
}
