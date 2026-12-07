import { describe, expect, it } from 'vitest';
import { EDIT_BOSS } from '../../testing/editorFixtures';
import { bossPictures } from './preview';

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
    });
  });

  it('gives no pictures for a boss not in the list', () => {
    expect(bossPictures(undefined, 'insane', 'street')).toEqual({
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
    });
  });
});
