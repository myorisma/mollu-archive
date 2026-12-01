import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

// A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
const WEB = join(import.meta.dirname, '..');
const INDEX_HTML = readFileSync(join(WEB, 'index.html'), 'utf8');
const HEAD = /<head>([\s\S]*)<\/head>/.exec(INDEX_HTML)?.[1] ?? '';

const SITE = 'https://mollu-archive.app';
const DESCRIPTION = '블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브';

/** The content of the one meta tag with this property (og:*) or name. */
function meta(key: string): string | null {
  const tags = document.head.querySelectorAll(`meta[property="${key}"], meta[name="${key}"]`);
  expect(tags, key).toHaveLength(1);
  return tags[0].getAttribute('content');
}

/** Width and height from a PNG's header chunk, which comes first after the signature. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("index.html's link preview", () => {
  beforeAll(() => {
    document.head.innerHTML = HEAD;
  });

  it('names the site and says what it is', () => {
    expect(meta('og:type')).toBe('website');
    expect(meta('og:site_name')).toBe('몰루 아카이브');
    expect(meta('og:title')).toBe('몰루 아카이브');
    expect(meta('og:description')).toBe(DESCRIPTION);
    expect(meta('description')).toBe(DESCRIPTION);
    expect(meta('og:locale')).toBe('ko_KR');
    expect(meta('og:url')).toBe(`${SITE}/`);
  });

  it('shows the large card with the image in public/, at its real size', () => {
    expect(meta('twitter:card')).toBe('summary_large_image');
    const image = meta('og:image') ?? '';
    // Absolute and https: the services do not resolve a relative address.
    expect(image.startsWith(`${SITE}/`)).toBe(true);
    const file = readFileSync(join(WEB, 'public', image.slice(SITE.length)));
    const size = pngSize(file);

    expect(size).toEqual({ width: 1200, height: 630 });
    expect(meta('og:image:width')).toBe(String(size.width));
    expect(meta('og:image:height')).toBe(String(size.height));
    expect(meta('og:image:alt')).toBe('몰루 아카이브 로고');
  });
});
