import { describe, expect, it } from 'vitest';
import { playerUrl, youTubeVideo } from './youtube';

const ID = 'dQw4w9WgXcQ';

describe('youTubeVideo', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://youtube.com/shorts/${ID}/`,
    `https://www.youtube.com/live/${ID}`,
    `https://m.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/embed/${ID}`,
    `https://WWW.YOUTUBE.COM/watch?v=${ID}`,
  ])('reads %s', (url) => {
    expect(youTubeVideo(url)).toEqual({ id: ID, start: 0 });
  });

  it.each([
    // Not YouTube, or not one of its listed hosts.
    `https://example.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtube.com.example.com/watch?v=${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtu.be/${ID}`,
    // Not a listed path.
    'https://www.youtube.com/',
    `https://www.youtube.com/watch/${ID}`,
    `https://www.youtube.com/v/${ID}`,
    `https://www.youtube.com/channel/${ID}`,
    `https://www.youtube.com/shorts/${ID}/more`,
    `https://youtu.be/${ID}/more`,
    'https://www.youtube.com/watch',
    // Ids of another length or with other letters.
    'https://www.youtube.com/watch?v=dQw4w9WgXc',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQQ',
    'https://youtu.be/dQw4w9WgX%3D',
    'https://www.youtube.com/watch?v=dQw4w9WgX.Q',
    'https://www.youtube.com/watch?v=e2e-editor',
    // Not http(s), or with a user or a port.
    `ftp://youtu.be/${ID}`,
    `javascript://youtu.be/${ID}`,
    `https://user@youtu.be/${ID}`,
    `https://youtu.be:8443/${ID}`,
    // Not an address at all.
    'youtu.be/dQw4w9WgXcQ',
    '',
  ])('does not read %s', (url) => {
    expect(youTubeVideo(url)).toBeNull();
  });

  it.each([
    ['t=90', 90],
    ['t=90s', 90],
    ['t=1m30s', 90],
    ['t=1h2m3s', 3723],
    ['t=2m', 120],
    ['start=45', 45],
    ['t=0', 0],
    ['t=abc', 0],
    ['t=-5', 0],
    ['t=1.5', 0],
    ['t=', 0],
  ])('reads the start of %s', (query, start) => {
    expect(youTubeVideo(`https://www.youtube.com/watch?v=${ID}&${query}`)?.start).toBe(start);
    expect(youTubeVideo(`https://youtu.be/${ID}?${query}`)?.start).toBe(start);
  });

  it('takes t before start', () => {
    expect(youTubeVideo(`https://youtu.be/${ID}?start=10&t=20`)?.start).toBe(20);
  });
});

describe('playerUrl', () => {
  it('is the youtube-nocookie player, playing at once', () => {
    expect(playerUrl({ id: ID, start: 0 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1`,
    );
  });

  it('starts where the address said', () => {
    expect(playerUrl({ id: ID, start: 90 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&start=90`,
    );
  });
});
