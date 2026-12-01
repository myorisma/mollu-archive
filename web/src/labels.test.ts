import { describe, expect, it } from 'vitest';
import {
  ARMOR_TYPE_LABELS,
  CONTENT_LABELS,
  DIFFICULTY_LABELS,
  seasonBossLabel,
  seasonLabel,
  TACTIC_ROLE_LABELS,
  TERRAIN_LABELS,
} from './labels';

describe('the labels', () => {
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
