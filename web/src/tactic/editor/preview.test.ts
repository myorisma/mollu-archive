import { describe, expect, it } from 'vitest';
import { EDIT_BOSS } from '../../testing/editorFixtures';
import { bossAttackType, bossPictures } from './preview';

describe('bossPictures', () => {
  it('falls back to the banner and its face when an Insane difficulty has no illustration', () => {
    const boss = {
      ...EDIT_BOSS,
      bannerUrl: '/images/banner.png',
      bannerFace: { x: 30, y: 40, scale: 1 },
      insaneUrl: null,
    };
    expect(bossPictures(boss, 'insane', 'street')).toEqual({
      portraitUrl: '/images/banner.png',
      lobbyBgUrl: null,
      portraitFace: { x: 30, y: 40, scale: 1 },
      attackType: null,
    });
  });

  it('gives no pictures for a boss not in the list', () => {
    expect(bossPictures(undefined, 'insane', 'street')).toEqual({
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
      attackType: null,
    });
  });
});

describe('bossAttackType (direction.md 64.2)', () => {
  const boss = { attackType: 'normal', attackTypeInsane: 'mystic' } as const;

  it('is the Insane value from Insane up and the other below', () => {
    expect(bossAttackType(boss, 'extreme')).toBe('normal');
    expect(bossAttackType(boss, 'insane')).toBe('mystic');
    expect(bossAttackType(boss, 'torment')).toBe('mystic');
    expect(bossAttackType(boss, 'lunatic')).toBe('mystic');
  });

  it('is null when unknown', () => {
    expect(bossAttackType(undefined, 'insane')).toBeNull();
    expect(bossAttackType({ attackType: null, attackTypeInsane: null }, 'normal')).toBeNull();
  });
});
