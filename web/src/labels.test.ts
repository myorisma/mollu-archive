import { describe, expect, it } from 'vitest';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  CONTENT_LABELS,
  DIFFICULTY_LABELS,
  seasonBossLabel,
  seasonDates,
  seasonLabel,
  seasonPickParts,
  TACTIC_ROLE_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from './labels';

describe('the labels', () => {
  it('name 분해 and draw it green, the color of 복합장갑 it pairs with (design standard 2.5)', () => {
    expect(BOSS_ATTACK_LABELS.chemical).toBe('분해');
    expect([BOSS_ATTACK_COLORS.chemical, TYPE_COLORS.composite]).toEqual(['green', 'green']);
  });

  it('name a merged season by the global number first and the Japanese one in brackets (spec 5)', () => {
    expect(seasonLabel({ jpDisplay: '94', globalDisplay: '91' })).toBe('S91 (일본 S94)');
    expect(seasonLabel({ jpDisplay: '39', globalDisplay: '39' })).toBe('S39');
    expect(seasonLabel({ jpDisplay: '94', globalDisplay: null })).toBe('일본 S94');
    expect(seasonLabel({ jpDisplay: null, globalDisplay: '12' })).toBe('S12');
    expect(seasonLabel({ jpDisplay: 'BETA', globalDisplay: null })).toBe('일본 BETA');
    expect(seasonLabel({ jpDisplay: null, globalDisplay: 'BETA' })).toBe('BETA');
  });

  it('name a season of the season list the same way, and with its boss', () => {
    const run = (display: string) => ({ display, startsAt: '', endsAt: '' });
    expect(seasonLabel({ jp: run('94'), global: run('91') })).toBe('S91 (일본 S94)');
    expect(seasonLabel({ jp: run('94'), global: null })).toBe('일본 S94');
    expect(seasonLabel({ jp: null, global: run('12') })).toBe('S12');
    expect(seasonBossLabel({ jpDisplay: '94', globalDisplay: '91' }, '비나')).toBe(
      'S91 (일본 S94) 비나',
    );
    expect(seasonBossLabel({ jpDisplay: '39', globalDisplay: '39' }, '비나')).toBe('S39 비나');
    expect(seasonBossLabel({ jpDisplay: '94', globalDisplay: null }, undefined)).toBe('일본 S94');
  });

  it('give the season picker number and small line, the days in Korea (direction.md 27)', () => {
    // 2026-06-29T15:00Z is 06.30 00:00 in Korea.
    expect(seasonDates({ startsAt: '2026-06-29T15:00:00Z', endsAt: '2026-07-07T10:59:00Z' })).toBe(
      '2026.06.30 ~ 07.07',
    );
    expect(seasonDates({ startsAt: '2024-12-31T02:00:00Z', endsAt: '2025-01-06T15:00:00Z' })).toBe(
      '2024.12.31 ~ 2025.01.07',
    );
    expect(seasonDates({ startsAt: '2026-06-29T15:00:00Z', endsAt: null })).toBe('2026.06.30 ~');
    const at = (display: string) => ({
      display,
      startsAt: '2026-06-30T02:00:00Z',
      endsAt: '2026-07-07T10:59:00Z',
    });
    expect(seasonPickParts({ global: at('83'), jp: at('86') })).toEqual({
      number: 'S83',
      line: '일본 S86 · 2026.06.30 ~ 07.07',
    });
    expect(seasonPickParts({ global: at('39'), jp: at('39') })).toEqual({
      number: 'S39',
      line: '2026.06.30 ~ 07.07',
    });
    expect(seasonPickParts({ global: at('12'), jp: null })).toEqual({
      number: 'S12',
      line: '2026.06.30 ~ 07.07',
    });
    expect(seasonPickParts({ global: null, jp: at('94') })).toEqual({
      number: 'S94',
      line: '일본 시즌 · 2026.06.30 ~ 07.07',
    });
  });

  it('name the five tactic roles', () => {
    expect(TACTIC_ROLE_LABELS).toEqual({
      dealer: '딜러',
      tanker: '탱커',
      healer: '힐러',
      supporter: '서포터',
      vehicle: '택티컬 서포트',
    });
  });

  it('name the difficulties from the lowest, as the game writes them in Korean', () => {
    expect(Object.values(DIFFICULTY_LABELS)).toEqual([
      '노멀',
      '하드',
      '베리하드',
      '하드코어',
      '익스트림',
      '인세인',
      '토먼트',
      '루나틱',
    ]);
  });

  it('name the contents, the terrains and the armor types', () => {
    expect(CONTENT_LABELS).toEqual({ total_assault: '총력전', grand_assault: '대결전' });
    expect(TERRAIN_LABELS).toEqual({ street: '시가지', outdoor: '야외', indoor: '실내' });
    expect(Object.values(ARMOR_TYPE_LABELS)).toEqual([
      '경장갑',
      '중장갑',
      '특수장갑',
      '탄력장갑',
      '복합장갑',
    ]);
  });
});
