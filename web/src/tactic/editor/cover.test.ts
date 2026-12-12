import { describe, expect, it } from 'vitest';
import { readCost, readTimeRemaining, timeProblem } from './cover';

// Lenient timing values (design standard 48.1, 48.2): the table of what reads and what it stores.
const READS: readonly [string, string][] = [
  ['3:30', '03:30.000'],
  ['03:30.000', '03:30.000'],
  [' 3:30 ', '03:30.000'],
  ['３：３０', '03:30.000'],
  ['3:42,5', '03:42.500'],
  ['3:42.5', '03:42.500'],
  ['3 30', '03:30.000'],
  ['3   30', '03:30.000'],
  ['3분 30초', '03:30.000'],
  ['3분30초', '03:30.000'],
  ['3분', '03:00.000'],
  ['3 분 30 초', '03:30.000'],
  ['30 초', '00:30.000'],
  ['3.30.5', '03:30.500'],
  ['3:5', '03:05.000'],
  ['45초', '00:45.000'],
  ['90초', '01:30.000'],
  ['130초', '02:10.000'],
  ['130.5초', '02:10.500'],
  ['45', '00:45.000'],
  ['330', '03:30.000'],
  ['0330', '03:30.000'],
  ['1205', '12:05.000'],
  ['330.5', '03:30.500'],
  ['45.25', '00:45.250'],
  ['3.30', '00:03.300'],
  ['99:59.999', '99:59.999'],
  ['5999.999초', '99:59.999'],
];

const UNREADABLE = [
  '',
  '3:005',
  '3..5',
  '3:',
  ':30',
  '3:30:10',
  '3 30 5',
  '12345',
  '3:30.1234',
  '-3:30',
  '+3:30',
  '3:30분',
  'abc',
  '3시 30초',
  '6000초',
  '100:00',
];

const SECONDS_TOO_BIG = ['3:60', '60', '90', '3:75', '3 99'];

describe('readTimeRemaining', () => {
  it.each(READS)('reads %j as %s', (text, stored) => {
    expect(readTimeRemaining(text)).toBe(stored);
  });

  it.each(UNREADABLE)('does not read %j', (text) => {
    expect(readTimeRemaining(text)).toBeUndefined();
  });

  it.each(SECONDS_TOO_BIG)('does not read %j (seconds of 60 or more)', (text) => {
    expect(readTimeRemaining(text)).toBeUndefined();
  });
});

describe('timeProblem', () => {
  it.each(READS)('finds nothing wrong with %j', (text) => {
    expect(timeProblem(text)).toBeNull();
  });

  it.each(SECONDS_TOO_BIG)('says seconds of 60 or more for %j', (text) => {
    expect(timeProblem(text)).toBe('seconds');
  });

  it.each(UNREADABLE.filter((text) => text !== ''))('says unreadable for %j', (text) => {
    expect(timeProblem(text)).toBe('unreadable');
  });

  it('finds nothing wrong with an empty field', () => {
    expect(timeProblem('')).toBeNull();
  });
});

describe('readCost', () => {
  it.each([
    ['6.5', 6.5],
    ['6,5', 6.5],
    [' 6.5 ', 6.5],
    ['６．５', 6.5],
    ['12', 12],
  ])('reads %j as %d', (text, cost) => {
    expect(readCost(text)).toBe(cost);
  });

  it.each(['', 'abc', '6.1234', '-1'])('does not read %j', (text) => {
    expect(readCost(text)).toBeUndefined();
  });
});
